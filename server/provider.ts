import { mergeProfileUrls, validateProfileChanges, profileChangesConfirmed, type ProfileChanges } from "../shared/profile-links.ts";
import { OAuth2Client } from "google-auth-library";
import { transferFields, type TransferData, markerKey } from "./transfer-data.ts";
import { fetchContactPhoto, type PhotoBytes } from "./photos.ts";
import { ApiError } from "./security.ts";
import type { Vault } from "./vault.ts";
import {
  contactPhoto,
  editableFields,
  version,
  type Changes,
  type Person,
  type ContactLabel,
} from "../shared/types.ts";

export const fields =
  "metadata,names,emailAddresses,phoneNumbers,addresses,birthdays,biographies,organizations,memberships,photos,urls";
export interface ContactTransferProvider {
  read(accountId: string, resource: string): Promise<Person>;
  create(accountId: string, data: TransferData): Promise<Person>;
  find(accountId: string, operationId: string): Promise<Person[]>;
  photo(accountId: string, resource: string, url: string): Promise<void>;
}
export interface ContactsProvider {
  updateProfileLinks?(accountId: string, resource: string, etag: string, changes: ProfileChanges): Promise<Person>;
  readPhoto?(accountId: string, resource: string): Promise<PhotoBytes>;
  updatePhoto?(accountId: string, resource: string, etag: string, bytes: Buffer | null): Promise<Person>;
  deleteEmptyLabel?(accountId: string, labelResource: string): Promise<void>;
  removeLabelMembers?(accountId: string, labelResource: string, resources: string[]): Promise<{ missing: string[]; protected: string[] }>;
  addLabelMembers?(accountId: string, labelResource: string, resources: string[]): Promise<string[]>;
  transfer?: ContactTransferProvider;
  list(accountId: string): Promise<Person[]>;
  listLabels(accountId: string): Promise<ContactLabel[]>;
  createLabel(accountId: string, name: string): Promise<ContactLabel>;
  setLabel(accountId: string, resource: string, labelResource: string, assigned: boolean, etag: string): Promise<Person>;
  create(accountId: string, changes: Changes): Promise<Person>;
  update(
    accountId: string,
    resource: string,
    etag: string,
    changes: Changes,
  ): Promise<Person>;
  delete(accountId: string, resource: string, etag: string): Promise<void>;
}
export function cleanChanges(changes: Changes): Changes {
  const copy = structuredClone(changes);
  const readonly = new Set([
    "metadata",
    "formattedType",
    "formattedValue",
    "displayName",
    "displayNameLastFirst",
    "phoneticFullName",
  ]);
  for (const field of editableFields) {
    const entries = copy[field] as Record<string, unknown>[] | undefined;
    if (!entries) continue;
    for (const entry of entries)
      for (const key of Object.keys(entry))
        if (readonly.has(key)) delete entry[key];
  }
  return copy;
}
export class GoogleProvider implements ContactsProvider {
  private photoSources = new Map<string, { url: string; until: number }>();
  private photoRequests = new Map<string, Promise<PhotoBytes>>();
  private rememberPhoto(id: string, person: Person) {
    const key = `${id}:${person.resourceName}`, url = contactPhoto(person)?.url;
    if (url) {
      this.photoSources.delete(key);
      this.photoSources.set(key, { url, until: Date.now() + 5 * 60_000 });
      if (this.photoSources.size > 5000) this.photoSources.delete(this.photoSources.keys().next().value!);
    } else this.photoSources.delete(key);
  }
  async readPhoto(id: string, resource: string): Promise<PhotoBytes> {
    if (!this.vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    const key = `${id}:${resource}`;
    let source = this.photoSources.get(key);
    if (!source || source.until < Date.now()) {
      await this.get(id, resource); source = this.photoSources.get(key);
    }
    if (!source) throw new ApiError(404, "Kein Kontaktfoto vorhanden.");
    // Coalesce the list/detail requests. Do not retain downloaded photos on disk.
    let pending = this.photoRequests.get(source.url);
    if (!pending) {
      const url = source.url;
      pending = fetchContactPhoto(url).finally(() => this.photoRequests.delete(url));
      this.photoRequests.set(url, pending);
    }
    return pending;
  }
  async updatePhoto(id: string, resource: string, etag: string, bytes: Buffer | null) {
    const latest = await this.get(id, resource);
    if (!etag || version(latest) !== etag) throw new ApiError(409, "Der Kontakt wurde inzwischen geändert. Bitte aktualisieren und das Foto erneut prüfen.");
    if (!bytes && !contactPhoto(latest)) return latest;
    const client = this.client(id);
    const response = await client.request<{ person?: Person }>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${resource}:${bytes ? "updateContactPhoto" : "deleteContactPhoto"}`,
      method: bytes ? "PATCH" : "DELETE",
      ...(bytes ? { data: { photoBytes: bytes.toString("base64"), personFields: fields, sources: ["READ_SOURCE_TYPE_CONTACT"] } } : { params: { personFields: fields, sources: ["READ_SOURCE_TYPE_CONTACT"] } }),
    });
    const updated = response.data.person?.resourceName === resource ? response.data.person : await this.get(id, resource);
    this.rememberPhoto(id, updated);
    if (!!contactPhoto(updated) !== !!bytes) throw new ApiError(502, "Google hat die Fotoänderung noch nicht bestätigt. Bitte aktualisieren, bevor Du es erneut versuchst.");
    return updated;
  }
  async updateProfileLinks(id: string, resource: string, etag: string, changes: ProfileChanges) {
    const latest = await this.get(id, resource);
    if (!etag || version(latest) !== etag) throw new ApiError(409, "Der Kontakt wurde inzwischen geändert. Bitte aktualisieren und die Verknüpfungen erneut prüfen.");
    let normalized: ProfileChanges, urls: Person["urls"];
    try { normalized = validateProfileChanges(latest, changes); urls = mergeProfileUrls(latest, normalized); }
    catch (error) { throw new ApiError(400, (error as Error).message); }
    if (profileChangesConfirmed(latest, normalized)) return latest;
    const response = await this.client(id).request<Person>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${resource}:updateContact`, method: "PATCH",
      params: { updatePersonFields: "urls", personFields: fields, sources: "READ_SOURCE_TYPE_CONTACT" },
      data: { resourceName: resource, etag: latest.etag, metadata: latest.metadata, urls },
    });
    const updated = response.data.resourceName === resource ? response.data : await this.get(id, resource);
    if (!profileChangesConfirmed(updated, normalized)) throw new ApiError(502, "Google hat die Verknüpfungen noch nicht bestätigt. Bitte aktualisieren, bevor Du es erneut versuchst.");
    return updated;
  }
  constructor(
    private vault: Vault,
    private clientId: string,
    private secret: string,
    private redirect: string,
  ) {}
  private client(id: string) {
    const a = this.vault.get(id);
    if (!a) throw new ApiError(404, "Dieses Konto ist nicht verbunden.");
    const client = new OAuth2Client(this.clientId, this.secret, this.redirect);
    client.setCredentials(a.tokens);
    client.on("tokens", (tokens) => {
      const current = this.vault.get(id);
      if (current) {
        current.tokens = { ...current.tokens, ...tokens };
        this.vault.save();
      }
    });
    return client;
  }
  private async get(id: string, resource: string) {
    const r = await this.client(id).request<Person>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${resource}`,
      params: { personFields: fields, sources: "READ_SOURCE_TYPE_CONTACT" },
    });
    this.rememberPhoto(id, r.data);
    return r.data;
  }
  async list(id: string) {
    const client = this.client(id),
      people: Person[] = [];
    let pageToken: string | undefined;
    do {
      const r = await client.request<{
        connections?: Person[];
        nextPageToken?: string;
      }>({
        timeout: 20_000,
        url: "https://people.googleapis.com/v1/people/me/connections",
        params: {
          personFields: fields,
          pageSize: 1000,
          sources: "READ_SOURCE_TYPE_CONTACT",
          pageToken,
        },
      });
      for (const person of r.data.connections ?? []) this.rememberPhoto(id, person);
      people.push(...(r.data.connections ?? []));
      pageToken = r.data.nextPageToken;
    } while (pageToken);
    return people;
  }
  async listLabels(id: string): Promise<ContactLabel[]> {
    const client = this.client(id), labels: ContactLabel[] = [];
    let pageToken: string | undefined;
    do {
      const r = await client.request<{
        contactGroups?: { resourceName?: string; name?: string; groupType?: string; metadata?: { deleted?: boolean } }[];
        nextPageToken?: string;
      }>({
        timeout: 20_000,
        url: "https://people.googleapis.com/v1/contactGroups",
        params: { pageSize: 1000, groupFields: "name,groupType,metadata", pageToken },
      });
      for (const group of r.data.contactGroups ?? []) {
        if (group.groupType === "USER_CONTACT_GROUP" && !group.metadata?.deleted && group.resourceName && group.name)
          labels.push({ accountId: id, resourceName: group.resourceName, name: group.name });
      }
      pageToken = r.data.nextPageToken;
    } while (pageToken);
    return labels.sort((a, b) => a.name.localeCompare(b.name, "de"));
  }
  async createLabel(id: string, name: string): Promise<ContactLabel> {
    try {
      const r = await this.client(id).request<{ resourceName?: string; name?: string }>({
        timeout: 20_000,
        url: "https://people.googleapis.com/v1/contactGroups",
        method: "POST",
        data: { contactGroup: { name }, readGroupFields: "name,groupType" },
      });
      if (!r.data.resourceName || !r.data.name) throw new ApiError(502, "Google hat das neue Label nicht bestätigt. Bitte aktualisieren.");
      return { accountId: id, resourceName: r.data.resourceName, name: r.data.name };
    } catch (error) {
      if ((error as { response?: { status?: number } })?.response?.status === 409)
        throw new ApiError(409, "Ein Label mit diesem Namen existiert bereits in diesem Konto.");
      throw error;
    }
  }
  async deleteEmptyLabel(id: string, labelResource: string) {
    const client = this.client(id);
    // Never trust the UI's cached membership count. Check Google in the account queue.
    const { data: group } = await client.request<{
      resourceName?: string; groupType?: string; metadata?: { deleted?: boolean };
      memberCount?: number; memberResourceNames?: string[];
    }>({
      timeout: 20_000, url: `https://people.googleapis.com/v1/${labelResource}`,
      params: { groupFields: "name,groupType,metadata,memberCount", maxMembers: 1 },
    });
    if (group.resourceName !== labelResource || group.groupType !== "USER_CONTACT_GROUP" || group.metadata?.deleted)
      throw new ApiError(400, "Bitte ein vorhandenes benutzerdefiniertes Label dieses Kontos auswählen.");
    if ((group.memberCount ?? 0) > 0 || group.memberResourceNames?.length)
      throw new ApiError(409, "Das Label enthält inzwischen Kontakte und wurde nicht gelöscht. Bitte aktualisieren.");
    // Google omits memberCount for zero (ProtoJSON default). Reject malformed counts.
    if (group.memberCount !== undefined && (!Number.isSafeInteger(group.memberCount) || group.memberCount < 0))
      throw new ApiError(502, "Google hat nicht bestätigt, dass das Label leer ist. Bitte aktualisieren.");
    // Group counters can lag recent writes. Independently scan every contact membership.
    let pageToken: string | undefined;
    do {
      const { data } = await client.request<{ connections?: Person[]; nextPageToken?: string }>({
        timeout: 20_000, url: "https://people.googleapis.com/v1/people/me/connections",
        params: { personFields: "memberships", sources: "READ_SOURCE_TYPE_CONTACT", pageSize: 1000, pageToken },
      });
      if (data.connections?.some((p) => p.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === labelResource)))
        throw new ApiError(409, "Das Label enthält inzwischen Kontakte und wurde nicht gelöscht. Bitte aktualisieren.");
      pageToken = data.nextPageToken;
    } while (pageToken);
    // Google offers no atomic empty-group condition. Even in an external race, never delete contacts.
    await client.request({ timeout: 20_000, url: `https://people.googleapis.com/v1/${labelResource}`,
      method: "DELETE", params: { deleteContacts: false } });
  }
  async addLabelMembers(id: string, labelResource: string, resources: string[]) {
    if (!resources.length || resources.length > 1000) throw new ApiError(400, "Ungültige Anzahl für die Labelzuweisung.");
    const r = await this.client(id).request<{ notFoundResourceNames?: string[] }>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${labelResource}/members:modify`, method: "POST",
      data: { resourceNamesToAdd: resources },
    });
    return r.data.notFoundResourceNames || [];
  }
  async removeLabelMembers(id: string, labelResource: string, resources: string[]) {
    if (!resources.length || resources.length > 1000) throw new ApiError(400, "Ungültige Anzahl für die Labeländerung.");
    const r = await this.client(id).request<{ notFoundResourceNames?: string[]; canNotRemoveLastContactGroupResourceNames?: string[] }>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${labelResource}/members:modify`, method: "POST",
      data: { resourceNamesToRemove: resources },
    });
    return { missing: r.data.notFoundResourceNames || [], protected: r.data.canNotRemoveLastContactGroupResourceNames || [] };
  }
  async setLabel(id: string, resource: string, labelResource: string, assigned: boolean, etag: string) {
    const client = this.client(id);
    const group = await client.request<{ groupType?: string; metadata?: { deleted?: boolean } }>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${labelResource}`,
      params: { groupFields: "groupType,metadata", maxMembers: 0 },
    });
    if (group.data.groupType !== "USER_CONTACT_GROUP" || group.data.metadata?.deleted)
      throw new ApiError(400, "Bitte ein benutzerdefiniertes Label dieses Google-Kontos auswählen.");
    const latest = await this.get(id, resource);
    if (!etag || version(latest) !== etag)
      throw new ApiError(409, "Der Kontakt wurde inzwischen geändert. Bitte aktualisieren und die Labelzuordnung erneut prüfen.");
    const present = latest.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === labelResource) ?? false;
    if (present === assigned) return latest;
    // Change one membership only. Never replace the person's full memberships.
    const result = await client.request<{ notFoundResourceNames?: string[]; canNotRemoveLastContactGroupResourceNames?: string[] }>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${labelResource}/members:modify`,
      method: "POST",
      data: assigned ? { resourceNamesToAdd: [resource] } : { resourceNamesToRemove: [resource] },
    });
    if (result.data.notFoundResourceNames?.length)
      throw new ApiError(404, "Google hat den Kontakt nicht gefunden. Bitte aktualisieren.");
    if (result.data.canNotRemoveLastContactGroupResourceNames?.length)
      throw new ApiError(409, "Google erlaubt das Entfernen dieser letzten Kontaktgruppe nicht. Bitte in Google Contacts prüfen.");
    return this.get(id, resource);
  }
  async create(id: string, changes: Changes) {
    const r = await this.client(id).request<Person>({
      timeout: 20_000,
      url: "https://people.googleapis.com/v1/people:createContact",
      method: "POST",
      params: { personFields: fields, sources: "READ_SOURCE_TYPE_CONTACT" },
      data: cleanChanges(changes),
    });
    return r.data;
  }
  async update(id: string, resource: string, etag: string, changes: Changes) {
    const latest = await this.get(id, resource);
    if (!etag || version(latest) !== etag)
      throw new ApiError(
        409,
        "Der Kontakt wurde inzwischen geändert. Bitte neu laden und die Änderungen erneut prüfen.",
      );
    const r = await this.client(id).request<Person>({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${resource}:updateContact`,
      method: "PATCH",
      params: {
        updatePersonFields: Object.keys(changes).join(","),
        personFields: fields,
        sources: "READ_SOURCE_TYPE_CONTACT",
      },
      data: {
        resourceName: resource,
        etag: latest.etag,
        metadata: latest.metadata,
        ...cleanChanges(changes),
      },
    });
    return r.data;
  }
  readonly transfer: ContactTransferProvider = {
    read: async (id, resource) => {
      const r = await this.client(id).request<Person>({ timeout: 20_000,
        url: `https://people.googleapis.com/v1/${resource}`,
        params: { personFields: transferFields, sources: "READ_SOURCE_TYPE_CONTACT" },
      });
      return r.data;
    },
    create: async (id, data) => {
      const r = await this.client(id).request<Person>({ timeout: 20_000,
        url: "https://people.googleapis.com/v1/people:createContact", method: "POST",
        // Never automatically replay a contact creation after an uncertain reply.
        retry: false,
        params: { personFields: transferFields, sources: "READ_SOURCE_TYPE_CONTACT" }, data,
      });
      return r.data;
    },
    find: async (id, operationId) => {
      const found: Person[] = [];
      let pageToken: string | undefined;
      do {
        const r = await this.client(id).request<{ connections?: Person[]; nextPageToken?: string }>({ timeout: 20_000,
          url: "https://people.googleapis.com/v1/people/me/connections",
          params: { personFields: transferFields, sources: "READ_SOURCE_TYPE_CONTACT", pageSize: 1000, pageToken },
        });
        found.push(...(r.data.connections || []).filter((p) => (p.clientData as { key?: string; value?: string }[] | undefined)?.some((v) => v.key === markerKey && v.value === operationId)));
        pageToken = r.data.nextPageToken;
      } while (pageToken);
      return found;
    },
    photo: async (id, resource, url) => {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".googleusercontent.com") || parsed.port || parsed.username || parsed.password)
        throw new ApiError(409, "Das Kontaktfoto kann nicht sicher übernommen werden. Der Ursprung bleibt erhalten.");
      // No OAuth credentials are sent to photo URLs; redirects are not followed.
      const response = await fetch(parsed, { redirect: "error", signal: AbortSignal.timeout(20_000) });
      if (!response.ok || !/^image\/(jpeg|png)(;|$)/i.test(response.headers.get("content-type") || ""))
        throw new ApiError(502, "Das Kontaktfoto konnte nicht geladen werden. Der Ursprung bleibt erhalten.");
      const reader = response.body?.getReader();
      if (!reader) throw new ApiError(502, "Das Kontaktfoto ist leer.");
      const chunks: Uint8Array[] = []; let length = 0;
      try {
        while (true) {
          const { value, done } = await reader.read(); if (done) break;
          length += value.length;
          if (length > 10 * 1024 * 1024) throw new ApiError(413, "Das Kontaktfoto ist zu groß. Der Ursprung bleibt erhalten.");
          chunks.push(value);
        }
      } finally { await reader.cancel(); }
      if (!length) throw new ApiError(502, "Das Kontaktfoto ist leer.");
      await this.client(id).request({ timeout: 20_000,
        url: `https://people.googleapis.com/v1/${resource}:updateContactPhoto`, method: "PATCH",
        data: { photoBytes: Buffer.concat(chunks).toString("base64"), personFields: "photos", sources: ["READ_SOURCE_TYPE_CONTACT"] },
      });
    },
  };
  async delete(id: string, resource: string, etag: string) {
    const latest = await this.get(id, resource);
    if (!etag || version(latest) !== etag)
      throw new ApiError(
        409,
        "Der Kontakt wurde inzwischen geändert. Bitte vor dem Löschen neu laden.",
      );
    // People API deleteContact has no conditional ETag parameter. A small race
    // between this fresh read and delete is unavoidable; documented in README.
    await this.client(id).request({
      timeout: 20_000,
      url: `https://people.googleapis.com/v1/${resource}:deleteContact`,
      method: "DELETE",
    });
  }
}
