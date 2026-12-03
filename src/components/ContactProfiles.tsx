import { useRef, useState, type FormEvent } from "react";
import { Facebook, Images, Linkedin, Link2, MessageCircle, Plus, Trash2 } from "lucide-react";
import type { Account, Contact } from "../../shared/types";
import { displayName, version } from "../../shared/types";
import { profileNames, profileHref, profileValues, validateProfileChanges, whatsappLink, whatsappPhones, type ProfileChanges, type ProfileService } from "../../shared/profile-links";
import { api } from "../api";
import { AccountLabel, Dialog, ErrorMessage } from "./Primitives";

const icons = { immich: Images, facebook: Facebook, linkedin: Linkedin, whatsapp: MessageCircle };
const editable = ["immich", "facebook", "linkedin"] as const;
export function ContactProfiles({ contact, manage, disabled }: { contact: Contact; manage: () => void; disabled: boolean }) {
  const values = profileValues(contact.person), whatsapp = whatsappLink(contact.person), phones = whatsappPhones(contact.person);
  const links = editable.flatMap((service) => values[service].flatMap((value, i) => { const url = profileHref(service, value); return url ? [{ service, url, i }] : []; }));
  return <section className="contact-profiles" aria-label="Kontaktverknüpfungen"><div className="profile-heading"><h3><Link2 size={18} />Verknüpfungen</h3><button className="text-button" onClick={manage} disabled={disabled}>Verknüpfungen bearbeiten</button></div>
    <div className="profile-shortcuts">{whatsapp ? <a className="secondary profile-open" href={whatsapp} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><MessageCircle size={17} />WhatsApp öffnen</a> : <button className="secondary" onClick={manage} disabled={disabled}><MessageCircle size={17} />{phones.length > 1 ? "WhatsApp-Nummer wählen" : "WhatsApp einrichten"}</button>}
      {links.map(({ service, url, i }) => { const Icon = icons[service]; return <a className="secondary profile-open" key={`${service}:${i}`} href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><Icon size={17} />{profileNames[service]}{values[service].length > 1 ? ` ${i + 1}` : ""} öffnen</a>; })}
    </div>{!links.length ? <p className="muted">Immich-Person, Facebook- oder LinkedIn-Profil hinzufügen.</p> : null}
  </section>;
}
export function ContactProfilesDialog({ contact, account, close, changed, reload }: { contact: Contact; account?: Account; close: () => void; changed: (contact: Contact) => void; reload: () => void }) {
  const [initial] = useState(() => profileValues(contact.person));
  const [draft, setDraft] = useState(() => structuredClone(initial));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const inFlight = useRef(false), phones = whatsappPhones(contact.person);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  function setUrls(service: ProfileService, values: string[]) { setDraft((old) => ({ ...old, [service]: values })); setError(""); }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (inFlight.current || !dirty) return;
    setError("");
    let changes: ProfileChanges;
    try { changes = validateProfileChanges(contact.person, Object.fromEntries([...editable, "whatsapp" as const].filter((s) => JSON.stringify(draft[s]) !== JSON.stringify(initial[s])).map((s) => [s, draft[s].map((v) => v.trim()).filter(Boolean)]))); }
    catch (e) { setError((e as Error).message); return; }
    inFlight.current = true; setBusy(true);
    try {
      const updated = await api<Contact>(`/api/accounts/${encodeURIComponent(contact.accountId)}/contacts/${encodeURIComponent(contact.person.resourceName.slice(7))}/profile-links`, { method: "PATCH", body: { etag: version(contact.person), changes } });
      changed(updated);
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const dismiss = () => { if (!inFlight.current) close(); };
  return <Dialog title="Verknüpfungen bearbeiten" close={dismiss}><form onSubmit={submit}>
    <p><strong>{displayName(contact.person)}</strong></p><AccountLabel account={account} />
    <p className="muted">Die Adressen werden als Websites in diesem Google-Kontakt gespeichert. Andere Websites und Kontaktfelder bleiben erhalten.</p>
    {editable.map((service) => { const Icon = icons[service], values = draft[service]; return <fieldset className="profile-editor-group" key={service} disabled={busy}><legend><Icon size={18} />{profileNames[service]}</legend>
      {(values.length ? values : [""]).map((value, index) => <div className="profile-input-row" key={index}><label className="profile-url-label">{profileNames[service]}-Profil{values.length > 1 ? ` ${index + 1}` : ""}<input type="text" inputMode="url" autoComplete="off" value={value} maxLength={2048} placeholder={service === "immich" ? "https://dein-immich.example/people/…" : service === "facebook" ? "https://www.facebook.com/…" : "https://www.linkedin.com/in/…"} onChange={(e) => { const next = values.length ? [...values] : [""]; next[index] = e.target.value; setUrls(service, next); }} /></label><button className="icon-button" type="button" aria-label={`${profileNames[service]}-Verknüpfung ${index + 1} entfernen`} disabled={!value && values.length <= 1} onClick={() => setUrls(service, values.filter((_, i) => i !== index))}><Trash2 size={17} /></button></div>)}
      {service === "immich" ? <p className="muted">In Immich die Person öffnen und ihre vollständige Adresse aus der Adressleiste kopieren.</p> : null}
      <button className="text-button" type="button" disabled={values.length >= 10} onClick={() => setUrls(service, [...(values.length ? values : [""]), ""])}><Plus size={16} />Weitere {profileNames[service]}-Verknüpfung</button>
    </fieldset>; })}
    <label>WhatsApp-Nummer<select value={draft.whatsapp[0] || ""} disabled={busy} onChange={(e) => setUrls("whatsapp", e.target.value ? [e.target.value] : [])}>
      <option value="">{phones.length === 1 ? `Automatisch: ${phones[0].label}` : "Keine bevorzugte Nummer"}</option>
      {draft.whatsapp[0] && !phones.some((p) => p.url === draft.whatsapp[0]) ? <option value={draft.whatsapp[0]}>Gespeicherte Nummer nicht mehr im Kontakt – bitte neu wählen</option> : null}
      {phones.map((p) => <option value={p.url} key={p.url}>{p.label}</option>)}
    </select></label><p className="muted">{phones.length ? "Der Link öffnet einen Chat. Ob die Nummer WhatsApp nutzt, wird erst bei WhatsApp geprüft." : "Keine internationale Nummer vorhanden. Ergänze sie zuerst unter Kontakt bearbeiten, zum Beispiel mit +49."}</p>
    <ErrorMessage>{error}</ErrorMessage><div className="form-actions">{error ? <button className="secondary" type="button" disabled={busy} onClick={() => { dismiss(); reload(); }}>Schließen und aktualisieren</button> : <button className="secondary" type="button" disabled={busy} onClick={dismiss}>Abbrechen</button>}<button className="primary" disabled={busy || !dirty}>{busy ? "Wird gespeichert …" : "Bei Google speichern"}</button></div>
  </form></Dialog>;
}
