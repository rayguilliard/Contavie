import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRightLeft } from "lucide-react";
import type { Account, Contact, MoveResult } from "../../shared/types";
import { displayName, version } from "../../shared/types";
import { api } from "../api";
import { Dialog, ErrorMessage } from "./Primitives";

export function MoveContactDialog({ contact, accounts, close, moved }: {
  contact: Contact; accounts: Account[]; close: () => void; moved: (result: MoveResult) => void;
}) {
  const targets = accounts.filter((a) => a.id !== contact.accountId);
  const source = accounts.find((a) => a.id === contact.accountId);
  const [target, setTarget] = useState(targets[0]?.id || ""), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [checking, setChecking] = useState(true), [started, setStarted] = useState(false), [error, setError] = useState("");
  const inFlight = useRef(false);
  const url = `/api/accounts/${encodeURIComponent(contact.accountId)}/contacts/${encodeURIComponent(contact.person.resourceName.slice(7))}/move`;
  useEffect(() => {
    const controller = new AbortController();
    api<{ targetAccountId?: string }>(url, { signal: controller.signal }).then((pending) => {
      if (pending.targetAccountId) { setTarget(pending.targetAccountId); setStarted(true); }
    }).catch((e) => { if (e.name !== "AbortError") setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [url]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || !confirmed || !target || checking) return;
    inFlight.current = true; setBusy(true); setStarted(true); setError("");
    try {
      const result = await api<MoveResult>(url, { method: "POST", body: { targetAccountId: target, etag: version(contact.person), confirmed: true } });
      if (result.status === "moved") moved(result);
      else setError(result.message);
    } catch (e) { setError(`${(e as Error).message} Bei einem Verbindungsabbruch „Erneut prüfen“ verwenden; der Vorgang wird ohne zweite Zielkopie fortgesetzt.`); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <Dialog title="Kontakt verschieben" close={() => { if (!inFlight.current) close(); }}>
    <form onSubmit={submit}>
      <p><strong>{displayName(contact.person)}</strong></p>
      <p className="move-source"><span className="muted">Von</span><br /><strong>{source?.email}</strong></p>
      <label>In dieses Google-Konto<select value={target} onChange={(e) => { setTarget(e.target.value); setConfirmed(false); }} disabled={busy || checking || started} required>
        {targets.map((a) => <option value={a.id} key={a.id}>{a.name} · {a.email}</option>)}
      </select></label>
      <p className="muted">Kontaktdaten, Foto und Labels werden ins Zielkonto übernommen. Gleichnamige Labels werden verwendet, fehlende angelegt. Vorhandene Kontakte im Ziel werden nicht zusammengeführt.</p>
      <label className="move-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy || checking} />
        <span>Nach bestätigter Kopie aus <strong>{source?.email}</strong> entfernen. Das gilt auch für synchronisierte Geräte.</span>
      </label>
      {started && !error && !busy ? <p className="muted">Eine frühere Verschiebung ist noch offen. „Erneut prüfen“ setzt sie mit demselben Ziel fort.</p> : null}
      {busy ? <p className="muted" role="status">Zielkopie wird geprüft, anschließend wird der Ursprung entfernt …</p> : null}
      <ErrorMessage>{error}</ErrorMessage>
      <div className="form-actions">
        <button type="button" className="secondary" onClick={close} disabled={busy}>Schließen</button>
        <button className="primary" disabled={busy || checking || !confirmed || !target}><ArrowRightLeft size={17} />{busy ? "Wird verschoben …" : started ? "Erneut prüfen" : "Jetzt verschieben"}</button>
      </div>
    </form>
  </Dialog>;
}
