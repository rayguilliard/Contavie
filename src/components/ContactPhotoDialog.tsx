import { useRef, useState, type ChangeEvent } from "react";
import { Camera, Trash2 } from "lucide-react";
import type { Account, Contact } from "../../shared/types";
import { contactPhoto, displayName, version } from "../../shared/types";
import { api } from "../api";
import { AccountLabel, Avatar, Dialog, ErrorMessage } from "./Primitives";

async function preparePhoto(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Bitte ein JPEG-, PNG- oder WebP-Bild auswählen.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Das ausgewählte Bild darf höchstens 10 MiB groß sein.");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000) throw new Error("Bitte ein Bild mit höchstens 40 Megapixeln auswählen.");
    const side = Math.min(bitmap.width, bitmap.height), size = Math.min(side, 1024);
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = size;
    const context = canvas.getContext("2d"); if (!context) throw new Error("Die Bildvorschau ist in diesem Browser nicht verfügbar.");
    context.fillStyle = "#ffffff"; context.fillRect(0, 0, size, size);
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    const preview = canvas.toDataURL("image/jpeg", 0.88), bytes = preview.split(",")[1];
    if (!bytes || bytes.length > 2796204) throw new Error("Das Bild ist nach der Vorbereitung noch zu groß. Bitte ein kleineres Bild auswählen.");
    return { preview, bytes };
  } finally { bitmap.close(); }
}
export function ContactPhotoDialog({ contact, account, close, changed, reload }: {
  contact: Contact; account?: Account; close: () => void; changed: (contact: Contact) => void; reload: () => void;
}) {
  const [draft, setDraft] = useState<{ preview: string; bytes: string } | null>(null);
  const [busy, setBusy] = useState(false), [processing, setProcessing] = useState(false), [error, setError] = useState(""), [removing, setRemoving] = useState(false);
  const inFlight = useRef(false), selection = useRef(0);
  const hasPhoto = !!contactPhoto(contact.person);
  const url = `/api/accounts/${encodeURIComponent(contact.accountId)}/contacts/${encodeURIComponent(contact.person.resourceName.slice(7))}/photo`;
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = "";
    if (!file || inFlight.current) return;
    const request = ++selection.current; setProcessing(true); setError(""); setRemoving(false); setDraft(null);
    try { const prepared = await preparePhoto(file); if (request === selection.current) setDraft(prepared); }
    catch (e) { if (request === selection.current) setError(e instanceof Error && e.name !== "InvalidStateError" ? e.message : "Das Bild konnte nicht geöffnet werden. Bitte eine andere Datei auswählen."); }
    finally { if (request === selection.current) setProcessing(false); }
  }
  async function save(remove = false) {
    if (inFlight.current || processing || (!remove && !draft)) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const updated = await api<Contact>(url, { method: remove ? "DELETE" : "PUT", body: { etag: version(contact.person), ...(remove ? { confirmed: true } : { photoBytes: draft!.bytes }) } });
      changed(updated);
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const closeDialog = () => { if (!inFlight.current) { selection.current++; close(); } };
  return <Dialog title="Kontaktfoto" close={closeDialog}>
    <p><strong>{displayName(contact.person)}</strong></p><AccountLabel account={account} />
    <div className="photo-preview" aria-label="Fotovorschau">{draft ? <img src={draft.preview} alt="Vorschau des neuen Kontaktfotos" /> : <Avatar person={contact.person} accountId={contact.accountId} large />}</div>
    <label>Bild auswählen<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void choose(e)} disabled={busy || processing} /></label>
    <p className="muted">JPEG, PNG oder WebP bis 10 MiB. Das Bild wird mittig quadratisch zugeschnitten. Erst „Bei Google speichern“ übernimmt die Vorschau in dieses Konto.</p>
    {processing ? <p role="status">Bildvorschau wird vorbereitet …</p> : null}
    <ErrorMessage>{error}</ErrorMessage>
    {removing ? <div className="disconnect-confirm"><p>Das Kontaktfoto in <strong>{account?.email}</strong> entfernen? Die Änderung wird mit verbundenen Geräten synchronisiert. Die übrigen Kontaktdaten bleiben erhalten.</p><div className="form-actions"><button className="secondary" disabled={busy} onClick={() => setRemoving(false)}>Behalten</button><button className="danger-button" disabled={busy || !!error} onClick={() => void save(true)}>Foto entfernen bestätigen</button></div></div> : null}
    <div className="form-actions">
      {hasPhoto && !removing ? <button className="text-button danger" disabled={busy || processing} onClick={() => { setRemoving(true); setDraft(null); }}><Trash2 size={17} />Foto entfernen</button> : null}
      {error ? <button className="secondary" disabled={busy} onClick={() => { closeDialog(); reload(); }}>Schließen und aktualisieren</button> : <button className="secondary" disabled={busy} onClick={closeDialog}>Abbrechen</button>}
      {!removing ? <button className="primary" disabled={!draft || busy || processing || !!error} onClick={() => void save()}><Camera size={17} />{busy ? "Wird gespeichert …" : "Bei Google speichern"}</button> : null}
    </div>
  </Dialog>;
}
