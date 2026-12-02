import { ApiError, publicError } from "./security.ts";
import type { ContactsProvider } from "./provider.ts";
import { version, type BulkLabelItem, type LabelContactRef, type Person } from "../shared/types.ts";

/** Add or remove one label only; never replace the contact's full memberships or fields.
 * Run under the application's account queue. Repeated changes are idempotent.
 */
export async function updateBulkLabel(provider: ContactsProvider, accountId: string, label: string, refs: LabelContactRef[], assigned = true): Promise<BulkLabelItem[]> {
  if (new Set(refs.map((r) => r.resourceName)).size !== refs.length) throw new ApiError(400, "Die Auswahl enthält doppelte Kontakte.");
  if (!(await provider.listLabels(accountId)).some((l) => l.resourceName === label))
    throw new ApiError(400, "Bitte ein benutzerdefiniertes Label dieses Google-Kontos wählen.");
  const initial = new Map((await provider.list(accountId)).map((p) => [p.resourceName, p]));
  const present = (p: Person) => p.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === label) ?? false;
  const errors = new Map<string, string>();
  const eligible = refs.filter((ref) => {
    const person = initial.get(ref.resourceName);
    if (!person) errors.set(ref.resourceName, "Kontakt nicht mehr vorhanden. Bitte aktualisieren.");
    // Already satisfied also covers a retry after a lost successful reply.
    else if (present(person) !== assigned && version(person) !== ref.etag) errors.set(ref.resourceName, "Kontakt wurde inzwischen geändert. Bitte die aktualisierte Auswahl prüfen und erneut zuweisen.");
    return !!person && !errors.has(ref.resourceName) && present(person) !== assigned;
  });
  let mutationError = "Die Labelzuordnung ist noch nicht bestätigt. Bitte erneut prüfen.";
  try {
    if ((assigned && provider.addLabelMembers) || (!assigned && provider.removeLabelMembers)) {
      for (let offset = 0; offset < eligible.length; offset += 1000) {
        const resources = eligible.slice(offset, offset + 1000).map((r) => r.resourceName);
        const result = assigned ? { missing: await provider.addLabelMembers!(accountId, label, resources), protected: [] } : await provider.removeLabelMembers!(accountId, label, resources);
        for (const resource of result.missing) errors.set(resource, "Google hat diesen Kontakt nicht gefunden. Bitte aktualisieren.");
        for (const resource of result.protected) errors.set(resource, "Google erlaubt das Entfernen dieser letzten Kontaktgruppe nicht. Bitte in Google Contacts prüfen.");
      }
    } else {
      for (const ref of eligible) {
        try { await provider.setLabel(accountId, ref.resourceName, label, assigned, ref.etag); }
        catch (error) { mutationError = publicError(error).message; }
      }
    }
  } catch (error) { mutationError = publicError(error).message; }
  // Read back even after an uncertain write. A timeout is not proof of failure.
  let verified: typeof initial | undefined;
  try { verified = new Map((await provider.list(accountId)).map((p) => [p.resourceName, p])); }
  catch { mutationError = "Die Rückprüfung ist fehlgeschlagen. Bitte erneut prüfen; bereits gespeicherte Zuordnungen bleiben erhalten."; }
  return refs.map((ref) => {
    const person = verified?.get(ref.resourceName), error = errors.get(ref.resourceName);
    const confirmed = !error && !!person && present(person) === assigned;
    return { accountId, resourceName: ref.resourceName, status: confirmed ? (assigned ? "assigned" : "removed") : "failed",
      ...(person ? { contact: { accountId, person } } : {}),
      ...(confirmed ? {} : { message: error || mutationError }),
    };
  });
}

// Compatibility for callers using the original assignment-only name.
export { updateBulkLabel as assignBulkLabel };
