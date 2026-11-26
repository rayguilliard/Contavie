import { OAuth2Client } from "google-auth-library";
import { ApiError } from "./security.ts";
import type { Vault } from "./vault.ts";
import {
  editableFields,
  version,
  type Changes,
  type Person,
} from "../shared/types.ts";

export const fields =
  "metadata,names,emailAddresses,phoneNumbers,addresses,birthdays,biographies,organizations,memberships,photos";
export interface ContactsProvider {
  list(accountId: string): Promise<Person[]>;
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
      people.push(...(r.data.connections ?? []));
      pageToken = r.data.nextPageToken;
    } while (pageToken);
    return people;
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
