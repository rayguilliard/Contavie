import { useRef, useState, type FormEvent } from "react";
import { ArrowRightLeft, Pause, Play } from "lucide-react";
import type { Account, BatchMove, Contact, ContactLabel } from "../../shared/types";
import { displayName, version } from "../../shared/types";
import { api } from "../api";
import { Dialog, ErrorMessage } from "./Primitives";
export type BulkIntent = { contacts: Contact[]; label?: ContactLabel };
export function BulkMoveDialog({ intent, batch, accounts, close, changed }: {
  intent: BulkIntent | null; batch?: BatchMove; accounts: Account[]; close: () => void; changed: (batch: BatchMove) => void;
}) {
  const sources = [...new Set(intent?.contacts.map((c) => c.accountId) || [])];
  const targets = accounts.filter((a) => !sources.includes(a.id));
  const [target, setTarget] = useState(targets[0]?.id || ""), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [started, setStarted] = useState(false);
  const requestId = useRef(crypto.randomUUID()), inFlight = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (!intent || inFlight.current || !confirmed || !target) return;
    inFlight.current = true; setBusy(true); setError(""); setStarted(true);
    try {
      changed(await api<BatchMove>("/api/move-batches", { method: "POST", signal: AbortSignal.timeout(60_000), body: {
        requestId: requestId.current, targetAccountId: target, confirmed: true,
        contacts: intent.contacts.map((c) => ({ accountId: c.accountId, resourceName: c.person.resourceName, etag: version(c.person) })),
        ...(intent.label ? { label: { accountId: intent.label.accountId, resourceName: intent.label.resourceName, name: intent.label.name } } : {}),
      } }));
    } catch (e) { setError(`${(e as Error).message} Ein erneuter Versuch verwendet dieselbe Vorgangskennung.`); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function action(name: "pause" | "resume" | "cancel") {
    if (!batch || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try { changed(await api<BatchMove>(`/api/move-batches/${batch.id}/${name}`, { method: "POST", body: {} })); }
    catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const moved = batch?.items.filter((i) => i.status === "moved").length || 0;
  const blocked = batch?.items.filter((i) => i.status === "blocked") || [];
  return <Dialog title={batch ? "Fortschritt der Verschiebung" : intent?.label ? `Label „${intent.label.name}“ verschieben` : "Ausgewählte Kontakte verschieben"} close={() => { if (!inFlight.current) close(); }}>
    {batch ? <>
      <p><strong>{moved} von {batch.items.length} Kontakten verschoben</strong><br /><span className="muted">Ziel: {accounts.find((a) => a.id === batch.targetAccountId)?.email || "Nicht mehr verbunden"}</span></p>
      <progress className="batch-progress" value={moved} max={batch.items.length} aria-label="Verschobene Kontakte" />
      <p role="status">{batch.status === "done" ? "Alle Kontakte wurden verschoben." : batch.status === "cancelled" ? "Restliche Verschiebung abgebrochen. Bereits verschobene Kontakte bleiben im Ziel." : batch.status === "paused" ? "Pausiert. Du kannst den gespeicherten Vorgang fortsetzen." : "Die Kontakte werden nacheinander verschoben. Du kannst dieses Fenster schließen; der Vorgang läuft weiter."}</p>
      {batch.items.find((i) => i.status === "running") ? <p className="muted">Gerade: {batch.items.find((i) => i.status === "running")!.name}</p> : null}
      {blocked.map((item) => <div className="error" role="alert" key={`${item.accountId}:${item.resourceName}`}><strong>{item.name}</strong><br />{item.message}</div>)}
      <p className="muted">Nach einem Dienstneustart bleibt der Vorgang pausiert. „Fortsetzen“ prüft offene Kontakte erneut; bestätigte Übertragungen werden übersprungen.</p>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="form-actions batch-actions">
        <button className="secondary" onClick={close} disabled={busy}>Schließen</button>
        {batch.status === "running" ? <button className="secondary" onClick={() => void action("pause")} disabled={busy}><Pause size={16} />Nach aktuellem Kontakt pausieren</button> : null}
        {batch.status === "paused" ? <>
          <button className="text-button" onClick={() => void action("cancel")} disabled={busy}>Rest abbrechen</button>
          <button className="primary" onClick={() => void action("resume")} disabled={busy}><Play size={16} />Fortsetzen / erneut prüfen</button>
        </> : null}
      </div>
    </> : intent ? <form onSubmit={submit}>
      <p><strong>{intent.contacts.length} Kontakte</strong>{intent.label ? <> aus dem gesamten Label <strong>„{intent.label.name}“</strong></> : " ausgewählt"}.</p>
      <p className="muted">Von: {sources.map((id) => accounts.find((a) => a.id === id)?.email).join(", ")}</p>
      {intent.label ? <p className="muted">Alle zugeordneten Kontakte sind enthalten, unabhängig von der Suche. Das Label bleibt im Ursprung bestehen.</p> : null}
      <label>In dieses Google-Konto<select required value={target} onChange={(e) => { setTarget(e.target.value); setConfirmed(false); }} disabled={busy || started}>
        {targets.map((a) => <option value={a.id} key={a.id}>{a.name} · {a.email}</option>)}
      </select></label>
      {!targets.length ? <ErrorMessage>Bitte Kontakte aus einem Ursprungskonto markieren oder ein weiteres Zielkonto verbinden.</ErrorMessage> : null}
      <p className="muted">Kontaktdaten, Fotos und alle Labels werden übernommen. Gleichnamige Labels werden verwendet, fehlende angelegt. Bestehende Zielkontakte werden nicht zusammengeführt.</p>
      <details className="batch-preview"><summary>Enthaltene Kontakte ansehen ({intent.contacts.length})</summary><ul>{intent.contacts.slice(0,100).map((c) => <li key={`${c.accountId}:${c.person.resourceName}`}>{displayName(c.person)}</li>)}</ul>{intent.contacts.length > 100 ? <p>… und {intent.contacts.length - 100} weitere.</p> : null}</details>
      <label className="move-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy} /><span>Diese <strong>{intent.contacts.length} Kontakte</strong> nach einzeln geprüfter Zielkopie aus den Ursprungskonten entfernen, auch auf synchronisierten Geräten.</span></label>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="form-actions"><button type="button" className="secondary" onClick={close} disabled={busy}>Abbrechen</button><button className="primary" disabled={busy || !confirmed || !target || !targets.length}><ArrowRightLeft size={17} />{busy ? "Wird vorbereitet …" : `${intent.contacts.length} Kontakte verschieben`}</button></div>
    </form> : null}
  </Dialog>;
}
