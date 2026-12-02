import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AccountQueue, ApiError, digest, publicError, seal, unseal } from "./security.ts";
import { ContactMover } from "./moves.ts";
import type { ContactsProvider } from "./provider.ts";
import { contactKey, displayName, hasLabel, version, type BatchMove, type BatchRequest, type Person } from "../shared/types.ts";

type StoredBatch = BatchMove & { fingerprint: string; pauseRequested: boolean; cancelRequested?: boolean };
export class BatchStore {
  records: StoredBatch[];
  private file: string;
  constructor(private dir: string, private key: Buffer, private memory = false) {
    this.file = join(dir, "move-batches.enc");
    if (!memory) mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.records = !memory && existsSync(this.file) ? unseal<StoredBatch[]>(readFileSync(this.file, "utf8"), key) : [];
    // Never start more deletions merely because the service restarted.
    let changed = false;
    for (const batch of this.records) if (batch.status === "running") {
      batch.status = "paused"; batch.pauseRequested = false;
      for (const item of batch.items) if (item.status === "running") item.status = "pending";
      changed = true;
    }
    if (changed) this.save();
  }
  save() {
    if (this.memory) return;
    const temporary = this.file + ".tmp";
    writeFileSync(temporary, seal(this.records, this.key), { mode: 0o600 }); chmodSync(temporary, 0o600);
    const fd = openSync(temporary, "r"); try { fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temporary, this.file);
    const dirfd = openSync(this.dir, "r"); try { fsyncSync(dirfd); } finally { closeSync(dirfd); }
  }
}
export class BatchMover {
  private running = new Map<string, Promise<void>>();
  constructor(private store: BatchStore, private provider: ContactsProvider, private mover: ContactMover, private queue: AccountQueue, private connected: (id: string) => boolean) {}
  private get(id: string) {
    const batch = this.store.records.find((b) => b.id === id);
    if (!batch) throw new ApiError(404, "Verschiebevorgang nicht gefunden.");
    return batch;
  }
  list(): BatchMove[] {
    return this.store.records.filter((b, i, all) => !["done", "cancelled"].includes(b.status) || i >= all.length - 10).map(({ fingerprint: _f, pauseRequested: _p, ...batch }) => structuredClone(batch));
  }
  async create(request: BatchRequest): Promise<BatchMove> {
    return this.queue.run("__batch_create__", async () => {
      const fingerprint = digest(JSON.stringify(request));
      const old = this.store.records.find((b) => b.id === request.requestId);
      if (old) {
        if (old.fingerprint !== fingerprint) throw new ApiError(409, "Diese Bestätigung gehört zu einer anderen Auswahl. Bitte den Dialog neu öffnen.");
        return this.public(old);
      }
      if (this.store.records.some((b) => !["done", "cancelled"].includes(b.status))) throw new ApiError(409, "Es gibt bereits eine offene Sammelverschiebung. Bitte zuerst deren Fortschritt öffnen.");
      const keys = new Set(request.contacts.map(contactKey));
      if (keys.size !== request.contacts.length) throw new ApiError(400, "Die Auswahl enthält doppelte Kontakte.");
      const ids = [...new Set(request.contacts.map((c) => c.accountId))];
      if (ids.includes(request.targetAccountId)) throw new ApiError(400, "Das Zielkonto darf nicht in der Ursprungsauswahl enthalten sein. Bitte nach Konto filtern.");
      if (![...ids, request.targetAccountId].every(this.connected)) throw new ApiError(404, "Ein beteiligtes Google-Konto ist nicht mehr verbunden.");
      const batch = await this.queue.runMany([...ids, request.targetAccountId], async () => {
        if (![...ids, request.targetAccountId].every(this.connected)) throw new ApiError(404, "Ein Google-Konto wurde inzwischen getrennt.");
        const snapshots = new Map<string, Person[]>();
        for (const id of ids) snapshots.set(id, await this.provider.list(id));
        if (request.label) {
          const label = (await this.provider.listLabels(request.label.accountId)).find((l) => l.resourceName === request.label!.resourceName);
          if (!label || ids.length !== 1 || ids[0] !== label.accountId) throw new ApiError(400, "Bitte ein Label des Ursprungskontos auswählen.");
          const members = snapshots.get(label.accountId)!.filter((person) => hasLabel({ accountId: label.accountId, person }, label));
          if (members.length !== keys.size || members.some((person) => !keys.has(contactKey({ accountId: label.accountId, person }))))
            throw new ApiError(409, "Die Kontakte des Labels haben sich geändert. Bitte aktualisieren und die Anzahl erneut bestätigen.");
        }
        const items = request.contacts.map((ref) => {
          const person = snapshots.get(ref.accountId)!.find((p) => p.resourceName === ref.resourceName);
          if (!person || version(person) !== ref.etag) throw new ApiError(409, "Ein ausgewählter Kontakt wurde geändert oder entfernt. Bitte aktualisieren und erneut auswählen.");
          return { ...ref, name: displayName(person), status: "pending" as const };
        });
        const batch: StoredBatch = { id: request.requestId, targetAccountId: request.targetAccountId, label: request.label, createdAt: new Date().toISOString(), status: "running", pauseRequested: false, fingerprint, items };
        this.store.records.push(batch); this.store.save(); return batch;
      });
      this.launch(batch);
      return this.public(batch);
    });
  }
  private public(batch: StoredBatch): BatchMove { const { fingerprint: _f, pauseRequested: _p, ...result } = batch; return structuredClone(result); }
  pause(id: string) {
    const batch = this.get(id);
    if (batch.status === "running") { batch.pauseRequested = true; this.store.save(); }
    return this.public(batch);
  }
  cancel(id: string) {
    const batch = this.get(id);
    if (batch.status === "running") { batch.cancelRequested = true; batch.pauseRequested = true; }
    else if (batch.status === "paused") batch.status = "cancelled";
    this.store.save(); return this.public(batch);
  }
  resume(id: string) {
    const batch = this.get(id);
    if (["done", "cancelled"].includes(batch.status) || this.running.has(id)) return this.public(batch);
    for (const item of batch.items) if (item.status === "blocked") { item.status = "pending"; delete item.message; }
    batch.status = "running"; batch.pauseRequested = false; this.store.save(); this.launch(batch); return this.public(batch);
  }
  async idle() { await Promise.all(this.running.values()); }
  private launch(batch: StoredBatch) {
    const work = this.run(batch).catch(() => {
      // A storage failure stops the batch; no private exception is logged.
      batch.status = "paused";
    }).finally(() => this.running.delete(batch.id));
    this.running.set(batch.id, work);
  }
  private async run(batch: StoredBatch) {
    for (const item of batch.items) {
      if (item.status === "moved") continue;
      if (batch.pauseRequested) { batch.status = batch.cancelRequested ? "cancelled" : "paused"; this.store.save(); return; }
      item.status = "running"; this.store.save();
      try {
        const result = await this.queue.runMany([item.accountId, batch.targetAccountId], async () => {
          if (!this.connected(item.accountId) || !this.connected(batch.targetAccountId)) throw new ApiError(404, "Ein beteiligtes Google-Konto wurde getrennt.");
          return this.mover.move(item.accountId, item.resourceName, batch.targetAccountId, item.etag);
        });
        item.status = result.status === "moved" ? "moved" : "blocked";
        item.message = result.message;
      } catch (error) { item.status = "blocked"; item.message = publicError(error).message; }
      if (item.status === "blocked") { batch.status = batch.cancelRequested ? "cancelled" : "paused"; this.store.save(); return; }
      this.store.save();
    }
    batch.status = "done"; batch.pauseRequested = false; this.store.save();
  }
}
