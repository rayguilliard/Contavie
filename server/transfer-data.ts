import { ApiError } from "./security.ts";
import type { Person } from "../shared/types.ts";

// Google People API discovery schema: writable properties of every supported
// contact field. Output metadata and account-specific resource IDs never cross.
const writable: Record<string, string[]> = {
  "addresses": [
    "formattedValue",
    "poBox",
    "country",
    "type",
    "streetAddress",
    "city",
    "postalCode",
    "countryCode",
    "extendedAddress",
    "region"
  ],
  "biographies": [
    "contentType",
    "value"
  ],
  "birthdays": [
    "date",
    "text"
  ],
  "calendarUrls": [
    "type",
    "url"
  ],
  "clientData": [
    "value",
    "key"
  ],
  "emailAddresses": [
    "displayName",
    "type",
    "value"
  ],
  "events": [
    "date",
    "type"
  ],
  "externalIds": [
    "type",
    "value"
  ],
  "genders": [
    "value",
    "addressMeAs"
  ],
  "imClients": [
    "username",
    "type",
    "protocol"
  ],
  "interests": [
    "value"
  ],
  "locales": [
    "value"
  ],
  "locations": [
    "value",
    "deskCode",
    "floorSection",
    "floor",
    "current",
    "buildingId",
    "type"
  ],
  "miscKeywords": [
    "value",
    "type"
  ],
  "names": [
    "phoneticHonorificSuffix",
    "phoneticHonorificPrefix",
    "phoneticFamilyName",
    "unstructuredName",
    "phoneticMiddleName",
    "honorificSuffix",
    "givenName",
    "honorificPrefix",
    "familyName",
    "phoneticFullName",
    "phoneticGivenName",
    "middleName"
  ],
  "nicknames": [
    "value",
    "type"
  ],
  "occupations": [
    "value"
  ],
  "organizations": [
    "location",
    "department",
    "fullTimeEquivalentMillipercent",
    "domain",
    "current",
    "phoneticName",
    "startDate",
    "symbol",
    "type",
    "title",
    "endDate",
    "name",
    "costCenter",
    "jobDescription"
  ],
  "phoneNumbers": [
    "value",
    "type"
  ],
  "relations": [
    "person",
    "type"
  ],
  "sipAddresses": [
    "value",
    "type"
  ],
  "skills": [
    "value"
  ],
  "urls": [
    "value",
    "type"
  ],
  "userDefined": [
    "key",
    "value"
  ]
};
export const transferFields = [...Object.keys(writable), "metadata", "memberships", "photos"].join(",");
export type TransferData = Record<string, unknown>;
export const markerKey = "contavie.move";
export function transferData(person: Person): TransferData {
  const result: TransferData = {};
  for (const [field, allowed] of Object.entries(writable)) {
    const entries = person[field];
    if (!Array.isArray(entries) || !entries.length) continue;
    result[field] = entries.map((entry: Record<string, unknown>) => {
      const out: Record<string, unknown> = {};
      for (const key of allowed) if (entry[key] !== undefined && entry[key] !== "") out[key] = structuredClone(entry[key]);
      return out;
    }).filter((entry) => Object.keys(entry).length);
  }
  // clientData belongs to the user too. Reserve only our own old operation ID.
  if (Array.isArray(result.clientData))
    result.clientData = result.clientData.filter((entry) => entry.key !== markerKey);
  return result;
}
function sameValue(expected: unknown, actual: unknown): boolean {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return !expected.length;
    const remaining = [...actual];
    return expected.every((entry) => {
      const index = remaining.findIndex((other) => sameValue(entry, other));
      if (index < 0) return false;
      remaining.splice(index, 1); return true;
    });
  }
  if (expected && typeof expected === "object")
    return !!actual && typeof actual === "object" && Object.entries(expected).every(([key, value]) => sameValue(value, (actual as Record<string, unknown>)[key]));
  // Google omits zero date components and false default flags in responses.
  return expected === actual || ((expected === 0 || expected === false || expected === "") && actual === undefined);
}
export function verifyTransfer(expected: TransferData, actual: Person) {
  if (!sameValue(expected, actual))
    throw new ApiError(409, "Die Zielkopie ist noch nicht vollständig bestätigt oder wurde geändert. Der Ursprung bleibt erhalten.");
}
export function photoURL(person: Person): string | undefined {
  return person.photos?.find((photo) => !photo.default)?.url;
}
