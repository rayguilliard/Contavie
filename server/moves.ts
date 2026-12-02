import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ApiError, publicError, seal, unseal } from "./security.ts";
import { markerKey, photoURL, transferData, verifyTransfer, type TransferData } from "./transfer-data.ts";
import type { ContactsProvider } from "./provider.ts";
import { version, type MoveResult, type Person } from "../shared/types.ts";

type Move = {
  id: string; source: string; resource: string; target: string; etag: string;
  stage: "prepared" | "creating" | "copied" | "deleting" | "done";
  data: TransferData; photo?: string; photoApplied?: boolean; verifiedPhoto?: string; targetResource?: string;
};
/** Separate encrypted journal: compatible with the existing accounts.enc vault.
 * Persist before non-idempotent Google writes. Keep the operation marker on the
 * target to recover an interrupted create without creating another copy.
 */
export class MoveJournal {
  readonly records: Move[];
  private file: string;
  constructor(private dir: string, private key: Buffer, private memory = false) {
    this.file = join(dir, "moves.enc");
    if (!memory) mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.records = !memory && existsSync(this.file) ? unseal<Move[]>(readFileSync(this.file, "utf8"), key) : [];
  }
  save() {
    if (this.memory) return;
    const temporary = `${this.file}.tmp`;
    writeFileSync(temporary, seal(this.records, this.key), { mode: 0o600 });
    chmodSync(temporary, 0o600);
    const fd = openSync(temporary, "r");
    try { fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, this.file);
    const dirfd = openSync(this.dir, "r");
    try { fsyncSync(dirfd); } finally { closeSync(dirfd); }
  }
}
function groups(person: Person) {
  return person.memberships?.flatMap((m) => m.contactGroupMembership?.contactGroupResourceName || []) || [];
}
function absent(error: unknown) { return publicError(error).status === 404; }

export class ContactMover {
  constructor(private provider: ContactsProvider, private journal: MoveJournal) {}
  pending(source: string, resource: string) {
    const record = this.journal.records.find((r) => r.source === source && r.resource === resource && r.stage !== "done");
    return record ? { targetAccountId: record.target } : {};
  }
  async move(source: string, resource: string, target: string, etag: string): Promise<MoveResult> {
    if (source === target) throw new ApiError(400, "Bitte ein anderes Zielkonto auswählen.");
    const transfer = this.provider.transfer;
    if (!transfer) throw new ApiError(503, "Verschieben ist mit dieser Verbindung nicht verfügbar.");
    let record = this.journal.records.find((r) => r.source === source && r.resource === resource && (r.stage !== "done" || r.etag === etag));
    if (record && (record.target !== target || record.etag !== etag))
      throw new ApiError(409, "Für diesen Kontakt gibt es bereits eine offene Verschiebung. Bitte Ursprung und Ziel in Google Contacts prüfen; keine weitere Kopie wurde angelegt.");
    if (!record) {
      const person = await transfer.read(source, resource);
      if (!etag || version(person) !== etag) throw new ApiError(409, "Der Kontakt wurde inzwischen geändert. Bitte aktualisieren und erneut prüfen.");
      const sources = person.metadata?.sources?.filter((s) => s.type === "CONTACT");
      if (sources?.length !== 1) throw new ApiError(409, "Die Google-Kontaktquelle ist nicht eindeutig. Bitte diesen Kontakt in Google Contacts prüfen.");
      const memberships = groups(person);
      const sourceLabels = await this.provider.listLabels(source);
      if (memberships.some((g) => !["contactGroups/myContacts", "contactGroups/starred"].includes(g) && !sourceLabels.some((l) => l.resourceName === g)))
        throw new ApiError(409, "Eine Kontaktgruppe kann nicht sicher übernommen werden. Bitte die Labels in Google Contacts prüfen.");
      const targetLabels = await this.provider.listLabels(target);
      const mapped = ["contactGroups/myContacts"];
      if (memberships.includes("contactGroups/starred")) mapped.push("contactGroups/starred");
      for (const label of sourceLabels.filter((l) => memberships.includes(l.resourceName))) {
        let destination = targetLabels.find((l) => l.name === label.name);
        if (!destination) {
          try { destination = await this.provider.createLabel(target, label.name); }
          catch (error) {
            if (publicError(error).status !== 409) throw error;
            destination = (await this.provider.listLabels(target)).find((l) => l.name === label.name);
            if (!destination) throw error;
          }
          targetLabels.push(destination);
        }
        mapped.push(destination.resourceName);
      }
      const id = randomUUID(), data = transferData(person);
      data.clientData = [...(data.clientData as unknown[] || []), { key: markerKey, value: id }];
      data.memberships = [...new Set(mapped)].map((g) => ({ contactGroupMembership: { contactGroupResourceName: g } }));
      record = { id, source, resource, target, etag, stage: "prepared", data, photo: photoURL(person) };
      this.journal.records.push(record); this.journal.save();
    }
    const move = record;
    if (move.stage === "done") {
      let person: Person | undefined;
      try { person = await transfer.read(target, move.targetResource!); } catch (error) { if (!absent(error)) throw error; }
      return { status: "moved", contact: person ? { accountId: target, person } : undefined, message: "Kontakt bereits verschoben." };
    }
    try {
      if (move.stage === "prepared") {
        // A fresh source check also covers label creation taking a while.
        const latest = await transfer.read(source, resource);
        if (version(latest) !== etag) throw new ApiError(409, "Der Ursprung wurde inzwischen geändert. Bitte beide Konten prüfen.");
        move.stage = "creating"; this.journal.save();
        const created = await transfer.create(target, move.data);
        if (!/^people\/[a-zA-Z0-9_-]{1,200}$/.test(created.resourceName)) throw new ApiError(502, "Google hat die Zielkopie nicht bestätigt.");
        move.targetResource = created.resourceName;
        move.stage = "copied"; this.journal.save();
      } else if (move.stage === "creating") {
        const found = await transfer.find(target, move.id);
        if (found.length !== 1)
          throw new ApiError(409, "Die vorige Erstellung ist noch nicht eindeutig bestätigt. Bitte später erneut prüfen oder die Konten in Google Contacts vergleichen. Contavie legt keine zweite Kopie an.");
        move.targetResource = found[0].resourceName;
        move.stage = "copied"; this.journal.save();
      }
      let copied = await transfer.read(target, move.targetResource!);
      verifyTransfer(move.data, copied);
      if (move.photo && !move.photoApplied) {
        await transfer.photo(target, move.targetResource!, move.photo);
        copied = await transfer.read(target, move.targetResource!);
        if (!photoURL(copied)) throw new ApiError(502, "Das Foto der Zielkopie wurde noch nicht bestätigt.");
        move.photoApplied = true; move.verifiedPhoto = photoURL(copied); this.journal.save();
      }
      // Always verify again on recovery, including after a lost delete reply.
      verifyTransfer(move.data, copied);
      if (move.photo && (!photoURL(copied) || photoURL(copied) !== move.verifiedPhoto)) throw new ApiError(409, "Das Foto der Zielkopie fehlt oder wurde geändert. Der Ursprung bleibt erhalten.");
      let original: Person | undefined;
      try { original = await transfer.read(source, resource); }
      catch (error) { if (move.stage !== "deleting" || !absent(error)) throw error; }
      if (original) {
        if (version(original) !== etag) throw new ApiError(409, "Der Ursprung wurde inzwischen geändert. Bitte beide Konten prüfen; der Ursprung wurde nicht gelöscht.");
        move.stage = "deleting"; this.journal.save();
        // Provider checks source ETag once more immediately before deletion.
        await this.provider.delete(source, resource, etag);
      }
      move.stage = "done";
      this.journal.save();
      return { status: "moved", contact: { accountId: target, person: copied }, message: "Kontakt ins Zielkonto verschoben. Labels wurden übernommen." };
    } catch (error) {
      return { status: "pending", message: `Verschiebung noch offen. ${publicError(error).message} Mit „Erneut prüfen“ wird derselbe Vorgang fortgesetzt. Bitte die Zielkopie bis dahin nicht bearbeiten.` };
    }
  }
}
