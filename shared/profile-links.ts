import type { Person, Value } from "./types.ts";

export const profileServices = ["immich", "facebook", "linkedin", "whatsapp"] as const;
export type ProfileService = (typeof profileServices)[number];
export type ProfileValues = Record<ProfileService, string[]>;
export type ProfileChanges = Partial<ProfileValues>;
export const profileNames: Record<ProfileService, string> = { immich: "Immich", facebook: "Facebook", linkedin: "LinkedIn", whatsapp: "WhatsApp" };
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function normalizeProfileUrl(service: ProfileService, input: string): string {
  const raw = input.trim();
  if (!raw || raw.length > 2048 || /[\u0000-\u0020\u007f\\]/u.test(raw)) throw new Error(`${profileNames[service]}: Bitte eine gültige Profiladresse eingeben.`);
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`); }
  catch { throw new Error(`${profileNames[service]}: Die Adresse ist ungültig.`); }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error(`${profileNames[service]}: Nur HTTPS-Adressen ohne Zugangsdaten sind erlaubt.`);
  const host = url.hostname.toLowerCase();
  if (service === "immich") {
    if (!new RegExp(`^/people/${uuid}/?$`, "i").test(url.pathname) || url.search || url.hash) throw new Error("Immich: Bitte die Adresse einer Person aus Immich kopieren (…/people/Personen-ID).");
    url.pathname = url.pathname.replace(/\/$/, "");
  } else {
    if (url.port) throw new Error(`${profileNames[service]}: Diese Adresse wird nicht unterstützt.`);
    if (service === "facebook") {
      if (!["facebook.com", "www.facebook.com", "m.facebook.com"].includes(host)) throw new Error("Facebook: Bitte eine Adresse auf facebook.com eingeben.");
      const path = url.pathname.replace(/\/$/, "");
      if (path === "/profile.php" && /^\d+$/.test(url.searchParams.get("id") || "")) {
        const id = url.searchParams.get("id")!; url.search = ""; url.searchParams.set("id", id);
      } else {
        if (!( /^\/[a-z0-9._-]+$/i.test(path) && !/^\/(?:profile\.php|login|logout|groups|events|watch|share|sharer|l\.php|dialog|recover|settings|help|marketplace)$/i.test(path)) && !/^\/people\/[^/]+\/\d+$/i.test(path)) throw new Error("Facebook: Bitte eine direkte Profiladresse eingeben.");
        url.search = "";
      }
      url.hostname = "www.facebook.com";
    } else if (service === "linkedin") {
      if (!(host === "linkedin.com" || host.endsWith(".linkedin.com")) || !/^\/in\/[^/]+\/?$/.test(url.pathname)) throw new Error("LinkedIn: Bitte eine persönliche Profiladresse eingeben (linkedin.com/in/…).");
      url.hostname = "www.linkedin.com"; url.search = "";
    } else {
      if (host !== "wa.me" || !/^\/[1-9]\d{6,14}$/.test(url.pathname) || url.search || url.hash) throw new Error("WhatsApp: Bitte eine internationale Telefonnummer dieses Kontakts auswählen.");
    }
    url.hash = "";
  }
  return url.toString();
}
export function profileHref(service: ProfileService, input: string): string | undefined {
  try { return normalizeProfileUrl(service, input); } catch { return undefined; }
}
export function profileService(entry: Value): ProfileService | undefined {
  const type = entry.type?.toLowerCase();
  const managed = profileServices.find((service) => type === `contavie:${service}`);
  return managed || profileServices.find((service) => !!entry.value && !!profileHref(service, entry.value));
}
export function profileValues(person: Person): ProfileValues {
  const result: ProfileValues = { immich: [], facebook: [], linkedin: [], whatsapp: [] };
  for (const entry of person.urls || []) {
    const service = profileService(entry);
    if (service && entry.value) result[service].push(entry.value);
  }
  return result;
}
export function whatsappPhones(person: Person) {
  const phones = new Map<string, { url: string; label: string }>();
  for (const entry of person.phoneNumbers || []) {
    const input = typeof entry.canonicalForm === "string" && entry.canonicalForm.trim() ? entry.canonicalForm : entry.value || "";
    const number = input.replace(/[\s().-]/g, "");
    const digits = number.startsWith("+") ? number.slice(1) : number.startsWith("00") ? number.slice(2) : "";
    if (!/^[1-9]\d{6,14}$/.test(digits)) continue;
    const url = `https://wa.me/${digits}`;
    if (!phones.has(url)) phones.set(url, { url, label: entry.value || input });
  }
  return [...phones.values()];
}
export function whatsappLink(person: Person): string | undefined {
  const phones = whatsappPhones(person), saved = profileValues(person).whatsapp;
  if (saved.length) return phones.find((p) => p.url === profileHref("whatsapp", saved[0]))?.url;
  return phones.length === 1 ? phones[0].url : undefined;
}
export function validateProfileChanges(person: Person, changes: ProfileChanges): ProfileChanges {
  const normalized: ProfileChanges = {};
  for (const service of profileServices) {
    if (changes[service] === undefined) continue;
    const values = changes[service]!;
    if (values.length > (service === "whatsapp" ? 1 : 10)) throw new Error(`${profileNames[service]}: Zu viele Verknüpfungen.`);
    normalized[service] = [...new Set(values.map((value) => normalizeProfileUrl(service, value)))];
    if (service === "whatsapp" && normalized.whatsapp!.some((url) => !whatsappPhones(person).some((p) => p.url === url))) throw new Error("Die gewählte WhatsApp-Nummer gehört nicht mehr zu diesem Kontakt. Bitte aktualisieren.");
  }
  return normalized;
}
export function mergeProfileUrls(person: Person, changes: ProfileChanges): Value[] {
  const normalized = validateProfileChanges(person, changes);
  const changed = new Set(Object.keys(normalized));
  const urls: Value[] = (person.urls || []).filter((entry) => !changed.has(profileService(entry) || "")).map((entry) => ({ value: entry.value || "", ...(entry.type ? { type: entry.type } : {}) }));
  for (const service of profileServices) for (const value of normalized[service] || []) urls.push({ value, type: `contavie:${service}` });
  if (urls.length > 100) throw new Error("Der Kontakt hat zu viele Website-Adressen.");
  return urls;
}
export function profileChangesConfirmed(person: Person, changes: ProfileChanges) {
  const actual = profileValues(person);
  return profileServices.every((service) => changes[service] === undefined || JSON.stringify([...new Set(actual[service].map((v) => profileHref(service, v)))].sort()) === JSON.stringify([...new Set(changes[service])].sort()));
}
