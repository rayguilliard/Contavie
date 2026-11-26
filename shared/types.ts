export interface Value {
  value?: string;
  type?: string;
  formattedType?: string;
  metadata?: unknown;
  [key: string]: unknown;
}
export interface Name {
  displayName?: string;
  givenName?: string;
  familyName?: string;
  honorificPrefix?: string;
  honorificSuffix?: string;
  middleName?: string;
  [key: string]: unknown;
}
export interface Address {
  streetAddress?: string;
  city?: string;
  postalCode?: string;
  region?: string;
  country?: string;
  countryCode?: string;
  type?: string;
  formattedValue?: string;
  [key: string]: unknown;
}
export interface Birthday {
  date?: { day?: number; month?: number; year?: number };
  text?: string;
  [key: string]: unknown;
}
export interface Person {
  resourceName: string;
  etag?: string;
  metadata?: {
    sources?: {
      type?: string;
      id?: string;
      etag?: string;
      [key: string]: unknown;
    }[];
  };
  names?: Name[];
  emailAddresses?: Value[];
  phoneNumbers?: Value[];
  addresses?: Address[];
  birthdays?: Birthday[];
  biographies?: (Value & { contentType?: string })[];
  organizations?: { name?: string; title?: string; [key: string]: unknown }[];
  memberships?: {
    contactGroupMembership?: { contactGroupResourceName?: string };
  }[];
  photos?: { url?: string; default?: boolean }[];
  [key: string]: unknown;
}
export interface Account {
  id: string;
  email: string;
  name: string;
  color: string;
}
export interface Contact {
  accountId: string;
  person: Person;
}
export interface ContactFailure {
  accountId: string;
  message: string;
}
export const editableFields = [
  "names",
  "emailAddresses",
  "phoneNumbers",
  "addresses",
  "birthdays",
  "biographies",
  "organizations",
] as const;
export type EditableField = (typeof editableFields)[number];
export type Changes = Partial<Pick<Person, EditableField>>;
export function version(person: Person) {
  return (
    person.metadata?.sources?.find((s) => s.type === "CONTACT")?.etag ||
    person.etag ||
    ""
  );
}
export function displayName(person: Person) {
  const n = person.names?.[0];
  return (
    n?.displayName ||
    [n?.givenName, n?.familyName].filter(Boolean).join(" ") ||
    person.emailAddresses?.[0]?.value ||
    person.phoneNumbers?.[0]?.value ||
    "Ohne Namen"
  );
}
export function favorite(person: Person) {
  return (
    person.memberships?.some(
      (m) =>
        m.contactGroupMembership?.contactGroupResourceName ===
        "contactGroups/starred",
    ) ?? false
  );
}
export function contactKey(c: Contact) {
  return `${c.accountId}:${c.person.resourceName}`;
}
