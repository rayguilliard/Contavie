import { useRef, useState, type FormEvent } from "react";
import { Plus, Tag } from "lucide-react";
import type { Account, Contact, ContactLabel } from "../../shared/types";
import { displayName, hasLabel, labelKey, version } from "../../shared/types";
import { api } from "../api";
import { Dialog, ErrorMessage } from "./Primitives";

export function CreateLabelDialog({ accounts, initialAccount, close, created }: {
  accounts: Account[]; initialAccount: string; close: () => void; created: (label: ContactLabel) => void;
}) {
  const [accountId, setAccountId] = useState(initialAccount || accounts[0]?.id || "");
  const [name, setName] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const inFlight = useRef(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const label = await api<ContactLabel>(`/api/accounts/${encodeURIComponent(accountId)}/labels`, { method: "POST", body: { name: name.trim() } });
      created(label);
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <Dialog title="Label anlegen" close={() => { if (!inFlight.current) close(); }}>
    <form onSubmit={submit}>
      <label>Google-Konto<select value={accountId} onChange={(e) => setAccountId(e.target.value)} disabled={busy} required>
        {accounts.map((a) => <option value={a.id} key={a.id}>{a.name} · {a.email}</option>)}
      </select></label>
      <label>Labelname<input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={200} required disabled={busy} /></label>
      <p className="muted">Das Label wird direkt im ausgewählten Google-Konto angelegt.</p>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="form-actions">
        <button type="button" className="secondary" onClick={close} disabled={busy}>Abbrechen</button>
        <button className="primary" disabled={busy || !accountId || !name.trim()}><Plus size={17} />{busy ? "Wird angelegt …" : "Bei Google anlegen"}</button>
      </div>
    </form>
  </Dialog>;
}

export function ContactLabelsDialog({ contact: initialContact, account, labels, close, changed, reload }: {
  contact: Contact; account?: Account; labels: ContactLabel[]; close: () => void; changed: (contact: Contact) => void; reload: () => void;
}) {
  const [contact, setContact] = useState(initialContact), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const inFlight = useRef(false);
  const available = labels.filter((l) => l.accountId === contact.accountId);
  async function toggle(label: ContactLabel, assigned: boolean) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const updated = await api<Contact>(`/api/accounts/${encodeURIComponent(contact.accountId)}/contacts/${encodeURIComponent(contact.person.resourceName.slice(7))}/labels/${encodeURIComponent(label.resourceName.slice(14))}`, {
        method: "POST", body: { assigned, etag: version(contact.person) },
      });
      setContact(updated); changed(updated);
    } catch (e) { setError((e as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <Dialog title="Labels verwalten" close={() => { if (!inFlight.current) close(); }}>
    <p className="label-contact-name"><strong>{displayName(contact.person)}</strong><br /><span className="muted">{account?.email}</span></p>
    <p className="muted">Häkchen zuweisen oder entfernen. Jede Änderung wird direkt bei Google gespeichert.</p>
    <div className="label-assignment-list" aria-busy={busy}>
      {available.length ? available.map((label) => <label className="label-assignment" key={labelKey(label)}>
        <input type="checkbox" checked={hasLabel(contact, label)} onChange={(e) => void toggle(label, e.target.checked)} disabled={busy || !!error} />
        <Tag size={17} aria-hidden="true" /><span>{label.name}</span>
      </label>) : <p className="muted">In diesem Konto gibt es noch keine Labels. Lege links unter „Labels“ ein neues Label an.</p>}
    </div>
    {busy ? <p className="muted" role="status">Labelzuordnung wird gespeichert …</p> : null}
    <ErrorMessage>{error}</ErrorMessage>
    <div className="form-actions">
      {error ? <button className="secondary" onClick={() => { close(); reload(); }}>Schließen und aktualisieren</button> : null}
      <button className="primary" onClick={close} disabled={busy}>Fertig</button>
    </div>
  </Dialog>;
}
