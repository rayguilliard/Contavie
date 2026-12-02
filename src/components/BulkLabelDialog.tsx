import { useMemo, useRef, useState, type FormEvent } from "react";
import { Tag } from "lucide-react";
import type { Account, BulkLabelItem, Contact, ContactLabel } from "../../shared/types";
import { contactKey, displayName, version } from "../../shared/types";
import { api } from "../api";
import { Dialog, ErrorMessage } from "./Primitives";
const newLabel = "__new_label__";
export function BulkLabelDialog({ contacts: initial, accounts, labels, close, changed, created, finished, assigned: assign = true }: {
  assigned?: boolean; contacts: Contact[]; accounts: Account[]; labels: ContactLabel[]; close: () => void;
  changed: (results: BulkLabelItem[]) => void; finished: (assigned: number, total: number) => void; created: (label: ContactLabel) => void;
}) {
  const [contacts, setContacts] = useState(initial), [results, setResults] = useState<Record<string, BulkLabelItem>>({});
  const [choices, setChoices] = useState<Record<string, string>>({}), [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [started, setStarted] = useState(false);
  const inFlight = useRef(false);
  const groups = useMemo(() => [...new Set(contacts.map((c) => c.accountId))].map((id) => ({ id, contacts: contacts.filter((c) => c.accountId === id), account: accounts.find((a) => a.id === id) })), [contacts, accounts]);
  const successStatus = assign ? "assigned" : "removed";
  const assigned = Object.values(results).filter((r) => r.status === successStatus).length;
  const affected = assign ? contacts : contacts.filter((c) => !!choices[c.accountId]);
  const failed = Object.values(results).filter((r) => r.status === "failed");
  const complete = affected.length > 0 && assigned === affected.length;
  const valid = assign ? groups.every(({ id }) => choices[id] && (choices[id] !== newLabel || names[id]?.trim())) : groups.some(({id}) => !!choices[id]);
  function record(items: BulkLabelItem[]) {
    setResults((previous) => ({ ...previous, ...Object.fromEntries(items.map((item) => [contactKey(item), item])) }));
    const updates = new Map(items.flatMap((item) => item.contact ? [[contactKey(item.contact), item.contact] as const] : []));
    setContacts((previous) => previous.map((c) => updates.get(contactKey(c)) || c));
    changed(items);
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (inFlight.current || !valid || complete) return;
    inFlight.current = true; setBusy(true); setStarted(true);
    // Accounts are independent; the backend serializes writes within each one.
    const outcomes = await Promise.all(groups.map(async ({ id, contacts: accountContacts }) => {
      const remaining = accountContacts.filter((c) => results[contactKey(c)]?.status !== successStatus);
      if (!remaining.length || (!assign && !choices[id])) return [];
      try {
        let labelResource = choices[id];
        if (assign && labelResource === newLabel) {
          const name = names[id].trim();
          let label = labels.find((l) => l.accountId === id && l.name === name);
          if (!label) {
            try { label = await api<ContactLabel>(`/api/accounts/${encodeURIComponent(id)}/labels`, { method: "POST", body: { name } }); }
            catch (error) {
              // Creation may have succeeded before an interrupted response.
              const current = await api<{ labels: ContactLabel[] }>("/api/labels");
              label = current.labels.find((l) => l.accountId === id && l.name === name);
              if (!label) throw error;
            }
          }
          labelResource = label.resourceName; created(label);
          setChoices((previous) => ({ ...previous, [id]: labelResource }));
        }
        const response = await api<{ results: BulkLabelItem[] }>(`/api/accounts/${encodeURIComponent(id)}/contacts/labels`, {
          method: "POST", signal: AbortSignal.timeout(85_000), body: { labelResourceName: labelResource, confirmed: true, assigned: assign,
            contacts: remaining.map((c) => ({ resourceName: c.person.resourceName, etag: version(c.person) })),
          },
        });
        record(response.results); return response.results;
      } catch (error) {
        const failed: BulkLabelItem[] = remaining.map((c) => ({ accountId: id, resourceName: c.person.resourceName, status: "failed", message: `${(error as Error).message} Bitte erneut prüfen; bereits gespeicherte Zuordnungen bleiben erhalten.` }));
        record(failed); return failed;
      }
    }));
    const summary = { ...results, ...Object.fromEntries(outcomes.flat().map((item) => [contactKey(item), item])) };
    finished(Object.values(summary).filter((item) => item.status === successStatus).length, affected.length);
    inFlight.current = false; setBusy(false);
  }
  return <Dialog title={assign ? "Label für ausgewählte Kontakte" : contacts.length === 1 ? "Label vom Kontakt entfernen" : "Label von ausgewählten Kontakten entfernen"} close={() => { if (!inFlight.current) close(); }}>
    <form onSubmit={submit}>
      <p><strong>{contacts.length} Kontakte ausgewählt</strong>{assigned ? <> · {assigned} bestätigt</> : null}</p>
      <p className="muted">{assign ? "Die gesamte Markierung wird verwendet, auch außerhalb der aktuellen Suche. Bestehende Labels bleiben erhalten." : "Nur die gewählte Zuordnung wird entfernt. Kontakte, andere Labels und die Labeldefinition bleiben erhalten. Konten ohne Labelauswahl werden übersprungen."}</p>
      {groups.map(({ id, account, contacts: accountContacts }) => <fieldset className="bulk-label-account" key={id} disabled={busy || started}>
        <legend>{account?.email || "Nicht mehr verbunden"} · {accountContacts.length} {accountContacts.length === 1 ? "Kontakt" : "Kontakte"}</legend>
        <label>{assign ? "Label für" : "Zu entfernendes Label für"} {account?.name || "dieses Konto"}<select value={choices[id] || ""} onChange={(e) => setChoices((previous) => ({ ...previous, [id]: e.target.value }))} required={assign}>
          <option value="" disabled={assign}>{assign ? "Label auswählen …" : "Für dieses Konto nichts ändern"}</option>
          {labels.filter((l) => l.accountId === id).map((l) => <option key={l.resourceName} value={l.resourceName}>{l.name}</option>)}
          {assign ? <option value={newLabel}>Neues Label anlegen …</option> : null}
        </select></label>
        {choices[id] === newLabel ? <label>Neuer Labelname für {account?.name || "dieses Konto"}<input value={names[id] || ""} onChange={(e) => setNames((previous) => ({ ...previous, [id]: e.target.value }))} maxLength={200} required /></label> : null}
      </fieldset>)}
      <details className="batch-preview"><summary>Auswahl ansehen ({contacts.length})</summary><ul>{contacts.slice(0,100).map((c) => <li key={contactKey(c)}>{displayName(c.person)}</li>)}</ul>{contacts.length > 100 ? <p>… und {contacts.length - 100} weitere.</p> : null}</details>
      {busy ? <p role="status">{assign ? "Labels werden zugewiesen" : "Zuordnungen werden entfernt"} und bei Google geprüft … {assigned} / {affected.length} bestätigt</p> : null}
      {complete ? <p className="notice" role="status">{assign ? `Das gewählte Label ist bei allen ${affected.length} Kontakten bestätigt.` : `Die Labelzuordnung ist bei ${affected.length} ${affected.length === 1 ? "Kontakt" : "Kontakten"} entfernt.`}</p> : null}
      {failed.length ? <div className="bulk-label-failures"><ErrorMessage>{failed.length} Zuordnungen sind noch offen. Prüfe die Hinweise und versuche es erneut.</ErrorMessage>{failed.map((item) => <p key={contactKey(item)}><strong>{displayName(contacts.find((c) => contactKey(c) === contactKey(item))!.person)}</strong><br />{item.message}</p>)}</div> : null}
      <div className="form-actions batch-actions">
        <button type="button" className="secondary" onClick={close} disabled={busy}>{complete ? "Fertig" : "Schließen"}</button>
        {!complete ? <button className="primary" disabled={busy || !valid}><Tag size={17} />{busy ? "Wird gespeichert …" : started ? "Offene erneut prüfen" : assign ? "Allen Label zuweisen" : "Gewählte Zuordnungen entfernen"}</button> : null}
      </div>
    </form>
  </Dialog>;
}
