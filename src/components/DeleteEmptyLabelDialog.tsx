import { useRef, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import type { Account, ContactLabel } from "../../shared/types";
import { labelKey } from "../../shared/types";
import { api } from "../api";
import { Dialog, Dot, ErrorMessage } from "./Primitives";

export function DeleteEmptyLabelDialog({ labels, accounts, close, deleted, reload }: {
  labels: ContactLabel[]; accounts: Account[]; close: () => void;
  deleted: (label: ContactLabel) => void; reload: () => void;
}) {
  const [selected, setSelected] = useState(labelKey(labels[0]));
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const inFlight = useRef(false);
  const label = labels.find((l) => labelKey(l) === selected);
  const account = accounts.find((a) => a.id === label?.accountId);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current || !label) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      await api(`/api/accounts/${encodeURIComponent(label.accountId)}/labels/${encodeURIComponent(label.resourceName.slice(14))}`, { method: "DELETE", body: { confirmed: true } });
      deleted(label);
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <Dialog title="Leeres Label löschen" close={() => { if (!inFlight.current) close(); }}>
    <form onSubmit={submit}>
      <p>Das Label <strong>{label?.name}</strong> wird im gewählten Google-Konto gelöscht.</p>
      <label>Google-Konto<select value={selected} onChange={(e) => setSelected(e.target.value)} disabled={busy || !!error}>
        {labels.map((l) => <option key={labelKey(l)} value={labelKey(l)}>{accounts.find((a) => a.id === l.accountId)?.email || l.accountId}</option>)}
      </select></label>
      {account ? <p className="empty-label-origin"><Dot color={account.color} />{account.email}</p> : null}
      <p className="muted">Google wird vor dem Löschen erneut auf Mitglieder geprüft. Kontakte bleiben erhalten. Gleichnamige Labels anderer Konten bleiben bestehen.</p>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="form-actions">
        {error ? <button type="button" className="secondary" onClick={() => { close(); reload(); }}>Schließen und aktualisieren</button> : <button type="button" className="secondary" onClick={close} disabled={busy}>Abbrechen</button>}
        <button className="danger" disabled={busy || !label || !!error}><Trash2 size={17} />{busy ? "Wird gelöscht …" : "Leeres Label bei Google löschen"}</button>
      </div>
    </form>
  </Dialog>;
}
