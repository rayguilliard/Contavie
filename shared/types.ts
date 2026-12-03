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
  urls?: Value[];
  photos?: { url?: string; default?: boolean; metadata?: { source?: { type?: string }; primary?: boolean } }[];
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
export interface ContactLabel {
  accountId: string;
  resourceName: string;
  name: string;
}
export function labelKey(label: ContactLabel) {
  return `${label.accountId}:${label.resourceName}`;
}
export function hasLabel(contact: Contact, label: ContactLabel) {
  return contact.accountId === label.accountId && !!contact.person.memberships?.some(
    (m) => m.contactGroupMembership?.contactGroupResourceName === label.resourceName,
  );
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
export function contactKey(c: Contact | { accountId: string; resourceName: string }) {
  return `${c.accountId}:${"person" in c ? c.person.resourceName : c.resourceName}`;
}

export interface MoveResult {
  status: "moved" | "pending";
  contact?: Contact;
  message: string;
}

export interface ContactRef { accountId: string; resourceName: string; etag: string }
export interface BatchRequest {
  requestId: string; targetAccountId: string; contacts: ContactRef[];
  label?: { accountId: string; resourceName: string; name: string };
  confirmed: true;
}
export interface BatchMove {
  id: string; targetAccountId: string; createdAt: string;
  label?: BatchRequest["label"];
  status: "running" | "paused" | "done" | "cancelled";
  items: (ContactRef & { name: string; status: "pending" | "running" | "moved" | "blocked"; message?: string })[];
}

export interface LabelContactRef { resourceName: string; etag: string }
export interface BulkLabelItem {
  accountId: string; resourceName: string; status: "assigned" | "removed" | "failed";
  contact?: Contact; message?: string;
}

export interface LabelView { key: string; name: string; labels: ContactLabel[] }
export function groupLabels(labels: ContactLabel[], accountId = ""): LabelView[] {
  const groups = new Map<string, LabelView>();
  for (const label of labels) {
    if (accountId && label.accountId !== accountId) continue;
    const name = label.name.normalize("NFC"), key = `label-name:${JSON.stringify(name)}`;
    const view = groups.get(key) || { key, name, labels: [] };
    if (!view.labels.some((existing) => labelKey(existing) === labelKey(label))) view.labels.push(label);
    groups.set(key, view);
  }
  return [...groups.values()].sort((a,b) => a.name.localeCompare(b.name, "de"));
}
export function hasLabelView(contact: Contact, view: LabelView) { return view.labels.some((label) => hasLabel(contact, label)); }


export function contactPhoto(person: Person) {
  const available = person.photos?.filter((p) => !p.default && !!p.url);
  return available?.find((p) => p.metadata?.source?.type === "CONTACT") || available?.find((p) => !p.metadata?.source?.type);
}
export function contactPhotoSrc(contact: Contact) {
  const photo = contactPhoto(contact.person);
  if (!photo?.url) return "";
  // Only a cache revision, never an authorization token or an external image URL.
  let hash = 2166136261;
  for (const c of photo.url + version(contact.person)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return `/api/accounts/${encodeURIComponent(contact.accountId)}/contacts/${encodeURIComponent(contact.person.resourceName.slice(7))}/photo?v=${(hash >>> 0).toString(16)}`;
}
