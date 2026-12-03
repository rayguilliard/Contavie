import { mergeProfileUrls } from "../shared/profile-links.ts";
import { ApiError } from "./security.ts";
import { version, type Changes, type Person, type ContactLabel } from "../shared/types.ts";
import type { ContactsProvider } from "./provider.ts";
import type { Vault } from "./vault.ts";
export function demoProvider(vault: Vault): ContactsProvider {
  vault.accounts = [
    {
      id: "demo-private",
      name: "Privat",
      email: "anna@example.com",
      color: "#27705b",
      tokens: {},
    },
    {
      id: "demo-work",
      name: "Arbeit",
      email: "anna@firma.example",
      color: "#377cc6",
      tokens: {},
    },
  ];
  const names = [
    "Anna Becker",
    "Thomas Lindner",
    "Maria Schulte",
    "Jonas Fischer",
    "Claudia Keller",
    "Markus Weber",
    "Sarah Hoffmann",
    "Daniel Hartmann",
  ];
  const data = new Map<string, Person[]>();
  for (const a of vault.accounts)
    data.set(
      a.id,
      names.flatMap((name, i) =>
        i % 2 === (a.id === "demo-private" ? 0 : 1)
          ? [
              {
                resourceName: `people/demo${i}`,
                etag: "v1",
                metadata: { sources: [{ type: "CONTACT", etag: "v1" }] },
                names: [
                  {
                    givenName: name.split(" ")[0],
                    familyName: name.split(" ")[1],
                    displayName: name,
                  },
                ],
                emailAddresses: [
                  {
                    value: `${name.toLowerCase().replace(" ", ".")}@example.com`,
                    type: "home",
                  },
                ],
                phoneNumbers: [{ value: "+49 151 23456789", type: "mobile" }],
                addresses: [
                  {
                    streetAddress: "Kastanienallee 14",
                    city: "Berlin",
                    postalCode: "10435",
                    country: "Deutschland",
                    type: "home",
                  },
                ],
                birthdays: [{ date: { day: 17, month: 4, year: 1990 } }],
                organizations: [
                  { title: "Produktdesignerin", name: "Studio Nord" },
                ],
                biographies: [
                  {
                    value:
                      "Arbeitet bei Studio Nord in Berlin. Interesse an Produktdesign, Usability und nachhaltigen digitalen Produkten.",
                    contentType: "TEXT_PLAIN",
                  },
                ],
                memberships: [
                  { contactGroupMembership: { contactGroupResourceName: "contactGroups/family" } },
                  ...(i === 0
                    ? [
                        {
                          contactGroupMembership: {
                            contactGroupResourceName: "contactGroups/starred",
                          },
                        },
                      ]
                    : []),
                ],
              },
            ]
          : [],
      ),
    );
  function find(id: string, resource: string, etag: string) {
    const p = data.get(id)?.find((p) => p.resourceName === resource);
    if (!p) throw new ApiError(404, "Kontakt nicht gefunden.");
    if (version(p) !== etag)
      throw new ApiError(
        409,
        "Der Kontakt wurde inzwischen geändert. Bitte neu laden.",
      );
    return p;
  }
  const labels = new Map<string, ContactLabel[]>(vault.accounts.map(({ id }) => [id, [
    { accountId: id, resourceName: "contactGroups/family", name: "Familie" },
    { accountId: id, resourceName: "contactGroups/empty", name: "Ohne Mitglieder" },
  ]]));
  return {
    transfer: {
      read: async (id, resource) => {
        const p = data.get(id)?.find((p) => p.resourceName === resource);
        if (!p) throw new ApiError(404, "Kontakt nicht gefunden.");
        return structuredClone(p);
      },
      create: async (id, values) => {
        const p: Person = { ...structuredClone(values), resourceName: `people/${crypto.randomUUID()}`, metadata: { sources: [{ type: "CONTACT", etag: crypto.randomUUID() }] } };
        if (p.names) p.names = p.names.map((n) => ({ ...n, displayName: [n.givenName, n.familyName].filter(Boolean).join(" ") }));
        data.set(id, [...(data.get(id) || []), p]); return structuredClone(p);
      },
      find: async (id, operation) => structuredClone((data.get(id) || []).filter((p) => (p.clientData as { key?: string; value?: string }[] | undefined)?.some((v) => v.key === "contavie.move" && v.value === operation))),
      photo: async (id, resource, url) => {
        const p = data.get(id)!.find((p) => p.resourceName === resource)!;
        p.photos = [{ url, default: false }];
        p.metadata = { sources: [{ type: "CONTACT", etag: crypto.randomUUID() }] };
      },
    },
    updateProfileLinks: async (id, resource, etag, changes) => {
      const person = find(id, resource, etag);
      try { person.urls = mergeProfileUrls(person, changes); } catch (error) { throw new ApiError(400, (error as Error).message); }
      person.metadata = { sources: [{ type: "CONTACT", etag: crypto.randomUUID() }] };
      return structuredClone(person);
    },
    readPhoto: async (id, resource) => {
      const person = data.get(id)?.find((p) => p.resourceName === resource);
      if (!person) throw new ApiError(404, "Kontakt nicht gefunden.");
      const url = person.photos?.find((p) => !p.default)?.url;
      const match = url?.match(/^data:(image\/(?:jpeg|png));base64,(.+)$/);
      if (!match) throw new ApiError(404, "Kein Kontaktfoto vorhanden.");
      return { bytes: Buffer.from(match[2], "base64"), contentType: match[1] };
    },
    updatePhoto: async (id, resource, etag, bytes) => {
      const person = find(id, resource, etag);
      person.photos = bytes ? [{ url: `data:${bytes[0] === 137 ? "image/png" : "image/jpeg"};base64,${bytes.toString("base64")}`, default: false, metadata: { source: { type: "CONTACT" } } }] : [];
      person.metadata = { sources: [{ type: "CONTACT", etag: crypto.randomUUID() }] };
      return structuredClone(person);
    },
    list: async (id) => structuredClone(data.get(id) || []),
    listLabels: async (id) => structuredClone(labels.get(id) || []),
    createLabel: async (id, name) => {
      if (labels.get(id)?.some((l) => l.name === name)) throw new ApiError(409, "Ein Label mit diesem Namen existiert bereits in diesem Konto.");
      const label = { accountId: id, resourceName: `contactGroups/${crypto.randomUUID()}`, name };
      labels.set(id, [...(labels.get(id) || []), label]);
      return structuredClone(label);
    },
    deleteEmptyLabel: async (id, resource) => {
      if (!labels.get(id)?.some((l) => l.resourceName === resource)) throw new ApiError(404, "Label nicht gefunden.");
      if (data.get(id)?.some((p) => p.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === resource)))
        throw new ApiError(409, "Das Label enthält inzwischen Kontakte und wurde nicht gelöscht. Bitte aktualisieren.");
      labels.set(id, labels.get(id)!.filter((l) => l.resourceName !== resource));
    },
    setLabel: async (id, resource, labelResource, assigned, etag) => {
      const p = find(id, resource, etag);
      if (!labels.get(id)?.some((l) => l.resourceName === labelResource)) throw new ApiError(404, "Label nicht gefunden.");
      const memberships = (p.memberships || []).filter((m) => m.contactGroupMembership?.contactGroupResourceName !== labelResource);
      if (assigned) memberships.push({ contactGroupMembership: { contactGroupResourceName: labelResource } });
      p.memberships = memberships;
      p.metadata = { sources: [{ type: "CONTACT", etag: crypto.randomUUID() }] };
      return structuredClone(p);
    },
    create: async (id, changes) => {
      const p: Person = {
        ...changes,
        resourceName: `people/${crypto.randomUUID()}`,
        metadata: { sources: [{ type: "CONTACT", etag: "v1" }] },
      };
      data.set(id, [...(data.get(id) || []), p]);
      return structuredClone(p);
    },
    update: async (id, resource, etag, changes: Changes) => {
      const p = find(id, resource, etag);
      Object.assign(p, changes);
      if (changes.names)
        p.names = changes.names.map((n) => ({
          ...n,
          displayName: [n.givenName, n.familyName].filter(Boolean).join(" "),
        }));
      p.metadata = {
        sources: [{ type: "CONTACT", etag: crypto.randomUUID() }],
      };
      return structuredClone(p);
    },
    delete: async (id, resource, etag) => {
      find(id, resource, etag);
      data.set(
        id,
        data.get(id)!.filter((p) => p.resourceName !== resource),
      );
    },
  };
}
