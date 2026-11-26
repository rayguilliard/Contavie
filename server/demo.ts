import { ApiError } from "./security.ts";
import { version, type Changes, type Person } from "../shared/types.ts";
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
                memberships:
                  i === 0
                    ? [
                        {
                          contactGroupMembership: {
                            contactGroupResourceName: "contactGroups/starred",
                          },
                        },
                      ]
                    : [],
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
  return {
    list: async (id) => structuredClone(data.get(id) || []),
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
