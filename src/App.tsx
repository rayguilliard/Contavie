import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Account, Contact, ContactFailure, ContactLabel, MoveResult, BatchMove, BulkLabelItem } from "../shared/types";
import { contactPhoto, contactKey, displayName, favorite, version, labelKey, hasLabel, groupLabels, hasLabelView } from "../shared/types";
import { contactsWithoutLabels, UNLABELED_FILTER } from "./label-filter";
import { selectionActionState } from "./action-state";
import { useAutoDismiss } from "./useAutoDismiss";
import { api, setCsrf, type Session } from "./api";
import { Sidebar } from "./components/Sidebar";
import { BirthdayCalendar } from "./components/BirthdayCalendar";
import { ContactList } from "./components/ContactList";
import { ContactDetail } from "./components/ContactDetail";
import { BulkLabelDialog } from "./components/BulkLabelDialog";
import { BulkMoveDialog, type BulkIntent } from "./components/BulkMoveDialog";
import { MoveContactDialog } from "./components/MoveContactDialog";
import { ContactProfilesDialog } from "./components/ContactProfiles";
import { ContactPhotoDialog } from "./components/ContactPhotoDialog";
import { ContactEditor } from "./components/ContactEditor";
import { AccountSettings } from "./components/AccountSettings";
import { Login } from "./components/Login";
import { DeleteEmptyLabelDialog } from "./components/DeleteEmptyLabelDialog";
import { CreateLabelDialog, ContactLabelsDialog } from "./components/LabelDialogs";
import { Dialog, ErrorMessage } from "./components/Primitives";

export default function App() {
  const [session, setSession] = useState<Session | null>(null),
    [bootError, setBootError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api<Session>("/api/session", { signal: controller.signal })
      .then((s) => {
        setSession(s);
        setCsrf(s.csrf || "");
      })
      .catch((e) => {
        if (e.name !== "AbortError") setBootError(e.message);
      });
    return () => controller.abort();
  }, []);
  if (bootError)
    return (
      <main className="login-page">
        <div className="login-box">
          <h1>Verbindung fehlgeschlagen</h1>
          <ErrorMessage>{bootError}</ErrorMessage>
          <button className="primary" onClick={() => location.reload()}>
            Erneut versuchen
          </button>
        </div>
      </main>
    );
  if (!session)
    return (
      <main className="loading-screen" role="status">
        Kontakte werden geladen …
      </main>
    );
  if (!session.authenticated)
    return <Login onLogin={setSession} demo={session.demo} />;
  return (
    <Workspace
      session={session}
      logout={() => {
        setCsrf("");
        setSession({ authenticated: false, demo: session.demo });
      }}
    />
  );
}
function Workspace({
  session,
  logout,
}: {
  session: Session;
  logout: () => void;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]),
    [contacts, setContacts] = useState<Contact[]>([]),
    [labels, setLabels] = useState<ContactLabel[]>([]),
    [labelFailures, setLabelFailures] = useState<ContactFailure[]>([]),
    [selectedLabel, setSelectedLabel] = useState(""),
    [failures, setFailures] = useState<ContactFailure[]>([]);
  const [accountId, setAccountId] = useState(""),
    [favorites, setFavorites] = useState(false),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState("");
  const [view, setView] = useState<"contacts" | "birthdays">("contacts");
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [settings, setSettings] = useState(false),
    [creatingLabel, setCreatingLabel] = useState(false),
    [deletingLabels, setDeletingLabels] = useState<ContactLabel[] | null>(null),
    [managingLabels, setManagingLabels] = useState<Contact | null>(null),
    [managingProfiles, setManagingProfiles] = useState<Contact | null>(null),
    [managingPhoto, setManagingPhoto] = useState<Contact | null>(null),
    [editor, setEditor] = useState<"new" | "edit" | null>(null),
    [marked, setMarked] = useState<Set<string>>(() => new Set()),
    [removeLabels, setRemoveLabels] = useState(false),
    [labelSelection, setLabelSelection] = useState<Contact[] | null>(null),
    [bulkIntent, setBulkIntent] = useState<BulkIntent | null>(null),
    [batchId, setBatchId] = useState(""),
    [batches, setBatches] = useState<BatchMove[]>([]),
    [moving, setMoving] = useState<Contact | null>(null),
    [deleting, setDeleting] = useState<Contact | null>(null),
    [deleteBusy, setDeleteBusy] = useState(false),
    [deleteError, setDeleteError] = useState(""),
    [mobileDetail, setMobileDetail] = useState(false);
  const feedback = useAutoDismiss<string>();
  const completion = useAutoDismiss<BatchMove>();
  const { value: notice, show: setNotice } = feedback;
  const request = useRef(0);
  const load = useCallback(async () => {
    const generation = ++request.current;
    setLoading(true);
    setError("");
    try {
      const [a, c, l] = await Promise.all([
        api<Account[]>("/api/accounts"),
        api<{ contacts: Contact[]; failures: ContactFailure[] }>(
          "/api/contacts",
        ),
        api<{ labels: ContactLabel[]; failures: ContactFailure[] }>("/api/labels")
          .catch(() => ({ labels: [], failures: [{ accountId: "", message: "Labels konnten nicht geladen werden. Bitte aktualisieren." }] })),
      ]);
      if (generation !== request.current) return;
      setAccounts(a);
      setContacts(c.contacts);
      setLabels(l.labels);
      setLabelFailures(l.failures);
      setSelectedLabel((key) => key === UNLABELED_FILTER || groupLabels(l.labels).some((view) => view.key === key) ? key : "");
      setFailures(c.failures);
    } catch (e) {
      if (generation === request.current) setError((e as Error).message);
    } finally {
      if (generation === request.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const params = new URLSearchParams(location.search),
      state = params.get("oauth");
    if (state) {
      setNotice(
        (
          {
            connected: "Google-Konto verbunden.",
            cancelled: "Verbindung abgebrochen.",
            scope: "Bitte den Zugriff auf Kontakte bei Google erlauben.",
            invalid:
              "Die Verbindungsanfrage ist abgelaufen. Bitte erneut starten.",
            failed:
              "Google-Konto konnte nicht verbunden werden. Bitte die Google-Konfiguration prüfen und erneut versuchen.",
          } as Record<string, string>
        )[state] || "",
        state !== "connected" && state !== "cancelled",
      );
      history.replaceState(null, "", "/");
    }
    return () => {
      request.current++;
    };
  }, [load, setNotice]);
  const labelViews = useMemo(() => groupLabels(labels, accountId), [labels, accountId]);
  const activeLabelView = labelViews.find((view) => view.key === selectedLabel);
  const withoutLabels = selectedLabel === UNLABELED_FILTER;
  const unlabeledUnavailable = !!error || [...failures, ...labelFailures].some((f) => !accountId || !f.accountId || f.accountId === accountId);
  const unlabeled = useMemo(() => unlabeledUnavailable ? [] : contactsWithoutLabels(contacts, labels, accountId), [contacts, labels, accountId, unlabeledUnavailable]);
  const unlabeledKeys = useMemo(() => new Set(unlabeled.map(contactKey)), [unlabeled]);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("de-DE");
    return contacts
      .filter(
        (c) =>
          (!accountId || c.accountId === accountId) &&
          (!favorites || favorite(c.person)) &&
          (!selectedLabel || (withoutLabels ? unlabeledKeys.has(contactKey(c)) : !!activeLabelView && hasLabelView(c, activeLabelView))) &&
          (!q ||
            JSON.stringify([
              c.person.names,
              c.person.emailAddresses,
              c.person.phoneNumbers,
              c.person.addresses,
              c.person.organizations,
              c.person.biographies,
            ])
              .toLocaleLowerCase("de-DE")
              .includes(q)),
      )
      .sort((a, b) =>
        displayName(a.person).localeCompare(displayName(b.person), "de"),
      );
  }, [contacts, accountId, favorites, query, activeLabelView, selectedLabel, withoutLabels, unlabeledKeys]);
  const labelCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of contacts) {
      const resources = new Set(c.person.memberships?.map((m) => m.contactGroupMembership?.contactGroupResourceName).filter(Boolean));
      for (const resource of resources) {
        const key = `${c.accountId}:${resource}`;
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    return counts;
  }, [contacts]);
  const markedContacts = useMemo(() => contacts.filter((c) => marked.has(contactKey(c))), [contacts, marked]);
  const labelContacts = useMemo(() => activeLabelView ? contacts.filter((c) => hasLabelView(c, activeLabelView)) : [], [contacts, activeLabelView]);
  const openBatch = batches.find((b) => b.status === "running" || b.status === "paused");
  const actionState = selectionActionState({ loading, contacts: markedContacts, labelFailures, batch: openBatch, accountCount: accounts.length, labelAccounts: activeLabelView?.labels.map((l) => l.accountId) || [] });
  const batchSnapshot = useRef<BatchMove[]>([]);
  const updateBatches = useCallback((next: BatchMove[]) => {
    const refresh = next.some((b) => b.status !== "running" && batchSnapshot.current.some((old) => old.id === b.id && (old.status !== b.status || old.items.filter((i) => i.status === "moved").length !== b.items.filter((i) => i.status === "moved").length)));
    const finished = next.slice().reverse().find((b) => (b.status === "done" || b.status === "cancelled") && batchSnapshot.current.some((old) => old.id === b.id && old.status !== b.status));
    if (next.some((b) => b.status === "running" || b.status === "paused")) completion.dismiss();
    else if (finished) completion.show(finished);
    batchSnapshot.current = next; setBatches(next);
    if (refresh) { void load(); }
  }, [load, completion.show, completion.dismiss]);
  useEffect(() => {
    let stopped = false;
    api<BatchMove[]>("/api/move-batches").then((next) => { if (!stopped) updateBatches(next); }).catch(() => {});
    return () => { stopped = true; };
  }, [updateBatches]);
  useEffect(() => {
    if (!batches.some((b) => b.status === "running" || b.status === "paused")) return;
    const controller = new AbortController();
    const timer = setTimeout(() => { api<BatchMove[]>("/api/move-batches", { signal: controller.signal }).then(updateBatches).catch((e) => { if (e.name !== "AbortError") { setError("Fortschritt konnte nicht geladen werden. Die Verbindung wird erneut geprüft; der Vorgang bleibt gespeichert."); setBatches((previous) => [...previous]); } }); }, batches.some((b) => b.status === "running") ? 1200 : 3000);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [batches, updateBatches]);
  const current =
    filtered.find((c) => contactKey(c) === selected) || filtered[0];
  function labelCreated(label: ContactLabel) {
    request.current++;
    setLoading(false);
    setLabels((list) => [...list.filter((l) => labelKey(l) !== labelKey(label)), label]);
    setLabelFailures((list) => list.filter((f) => f.accountId !== label.accountId));
    setCreatingLabel(false);
    setNotice("Label bei Google angelegt.");
  }
  function emptyLabelDeleted(label: ContactLabel) {
    request.current++;
    setLoading(false);
    const remaining = labels.filter((l) => labelKey(l) !== labelKey(label));
    setLabels((list) => list.filter((l) => labelKey(l) !== labelKey(label)));
    setSelectedLabel((key) => key === UNLABELED_FILTER || groupLabels(remaining, accountId).some((v) => v.key === key) ? key : "");
    setDeletingLabels(null);
    setNotice("Leeres Label bei Google gelöscht.");
  }
  function labelMembershipChanged(contact: Contact) {
    request.current++;
    setLoading(false);
    setContacts((list) => list.map((c) => contactKey(c) === contactKey(contact) ? contact : c));
    setNotice("Labelzuordnung bei Google gespeichert.");
  }
  function bulkLabelsChanged(results: BulkLabelItem[]) {
    request.current++; setLoading(false);
    const updates = new Map(results.flatMap((r) => r.contact ? [[contactKey(r.contact), r.contact] as const] : []));
    setContacts((previous) => previous.map((c) => updates.get(contactKey(c)) || c));
    const assigned = new Set(results.filter((r) => r.status === "assigned" || r.status === "removed").map(contactKey));
    setMarked((previous) => new Set([...previous].filter((key) => !assigned.has(key))));

  }
  async function connect() {
    setError("");
    try {
      const { url } = await api<{ url: string }>("/api/oauth/start", {
        method: "POST",
        body: {},
      });
      location.assign(url);
    } catch (e) {
      setError((e as Error).message);
      setSettings(false);
    }
  }
  function saved(c: Contact) {
    request.current++;
    setLoading(false);
    setContacts((list) => [
      ...list.filter((item) => contactKey(item) !== contactKey(c)),
      c,
    ]);
    setSelected(contactKey(c));
    setAccountId("");
    setSelectedLabel("");
    setFavorites(false);
    setQuery("");
    setEditor(null);
    setMobileDetail(true);
    setNotice("Kontakt gespeichert.");
  }
  async function remove() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await api(
        `/api/accounts/${deleting.accountId}/contacts/${encodeURIComponent(deleting.person.resourceName.slice(7))}`,
        { method: "DELETE", body: { etag: version(deleting.person) } },
      );
      request.current++;
      setLoading(false);
      setContacts((list) =>
        list.filter((c) => contactKey(c) !== contactKey(deleting)),
      );
      setDeleting(null);
      setNotice("Kontakt gelöscht.");
    } catch (e) {
      setDeleteError((e as Error).message);
    } finally {
      setDeleteBusy(false);
    }
  }
  async function signOut() {
    try {
      await api("/api/logout", { method: "POST", body: {} });
      logout();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function moved(result: MoveResult) {
    if (!moving) return;
    request.current++;
    setContacts((list) => [...list.filter((c) => contactKey(c) !== contactKey(moving) && (!result.contact || contactKey(c) !== contactKey(result.contact))), ...(result.contact ? [result.contact] : [])]);
    setAccountId(result.contact?.accountId || "");
    setSelected(result.contact ? contactKey(result.contact) : "");
    setQuery(""); setFavorites(false); setSelectedLabel("");
    setMoving(null); setLoading(false); setNotice(result.message, result.status !== "moved");
    // A fresh read also brings newly created labels into the navigator.
    void load();
  }
  function disconnected(id: string) {
    request.current++;
    setAccounts((list) => list.filter((a) => a.id !== id));
    setContacts((list) => list.filter((c) => c.accountId !== id));
    setFailures((list) => list.filter((f) => f.accountId !== id));
    setLabels((list) => list.filter((l) => l.accountId !== id));
    setLabelFailures((list) => list.filter((f) => f.accountId !== id));
    setSelectedLabel("");
    if (accountId === id) setAccountId("");
    setLoading(false);
  }
  return (
    <div className={`workspace ${mobileDetail ? "show-detail" : ""}`}>
      <Sidebar
        accounts={accounts}
        labelViews={labelViews}
        labelCounts={labelCounts}
        unlabeledCount={unlabeledUnavailable ? undefined : unlabeled.length}
        unlabeledDisabled={loading || unlabeledUnavailable}
        selected={accountId}
        selectedLabel={selectedLabel}
        loading={loading}
        createLabel={() => setCreatingLabel(true)}
        deleteLabel={setDeletingLabels}
        deleteLabelsDisabled={loading || !!failures.length || !!labelFailures.length || !!error}
        chooseLabel={(label) => {
          setView("contacts");
          setMarked(new Set());
          setSelectedLabel(label || "");
          setFavorites(false);
          setQuery("");
          setSelected("");
          setMobileDetail(false);
        }}
        birthdays={view === "birthdays"}
        showBirthdays={() => { setView("birthdays"); setFavorites(false); setSelectedLabel(""); setQuery(""); setMarked(new Set()); setMobileDetail(false); }}
        favorites={favorites}
        choose={(id, f = false) => {
          if (!id || f) setView("contacts");
          setMarked(new Set());
          setAccountId(id);
          setSelectedLabel((key) => id && !f && key === UNLABELED_FILTER ? key : "");
          setFavorites(f);
          setSelected("");
          setMobileDetail(false);
        }}
        connect={connect}
        settings={() => setSettings(true)}
        logout={signOut}
        demo={session.demo}
      />
      <main className="workspace-main">
        <div className="messages">
          {openBatch ? <div className="notice batch-notice" role="status"><span>Sammelverschiebung {openBatch.status === "running" ? "läuft" : "pausiert"}: {openBatch.items.filter((i) => i.status === "moved").length} / {openBatch.items.length}</span><button className="text-button" onClick={() => { setBulkIntent(null); setBatchId(openBatch.id); }}>Fortschritt öffnen</button></div> : null}
          {!openBatch && completion.value ? <div className="notice batch-notice" role="status" {...completion.interaction}><span>Letzte Sammelverschiebung: {completion.value.items.filter((i) => i.status === "moved").length} / {completion.value.items.length} Kontakte{completion.value.status === "cancelled" ? " · Rest abgebrochen" : " · abgeschlossen"}</span><button className="text-button" onClick={() => { setBulkIntent(null); setBatchId(completion.value!.id); }}>Ergebnis ansehen</button><button className="icon-button" aria-label="Abschlussmeldung schließen" onClick={completion.dismiss}>×</button></div> : null}
          {notice ? (
            <div className="notice" role="status" {...feedback.interaction}>
              {notice}
              <button
                aria-label="Hinweis schließen"
                onClick={feedback.dismiss}
              >
                ×
              </button>
            </div>
          ) : null}
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
          {labelFailures.map((f) => (
            <div className="notice" role="status" key={`labels:${f.accountId}`}>
              {accounts.find((a) => a.id === f.accountId)?.email ? `${accounts.find((a) => a.id === f.accountId)!.email}: ` : ""}
              {f.message}
            </div>
          ))}
          {failures.map((f) => (
            <div className="error" role="alert" key={f.accountId}>
              <strong>
                {accounts.find((a) => a.id === f.accountId)?.email}
              </strong>
              : {f.message}{" "}
              <button className="text-button" onClick={connect}>
                Erneut verbinden
              </button>
            </div>
          ))}
          {!session.googleConfigured && !session.demo ? (
            <div className="notice">
              Google-Anbindung noch nicht eingerichtet.{" "}
              <button className="text-button" onClick={() => setSettings(true)}>
                Einrichtung ansehen
              </button>
            </div>
          ) : null}
        </div>
        {view === "birthdays" ? <BirthdayCalendar contacts={filtered} accounts={accounts} accountId={accountId} chooseAccount={setAccountId} query={query} setQuery={setQuery} openContact={(contact) => { setSelected(contactKey(contact)); setView("contacts"); setMobileDetail(true); }} refresh={load} loading={loading} incomplete={!!error || failures.some((f) => !accountId || !f.accountId || f.accountId === accountId)} /> : <div className="panes">
          <ContactList
            contacts={filtered}
            marked={marked}
            markedCount={markedContacts.length}
            toggleMarked={(c) => setMarked((previous) => { const next = new Set(previous); const key = contactKey(c); if (next.has(key)) next.delete(key); else next.add(key); return next; })}
            markVisible={() => setMarked((previous) => { const next = new Set(previous), all = filtered.every((c) => next.has(contactKey(c))); for (const c of filtered) { if (all) next.delete(contactKey(c)); else next.add(contactKey(c)); } return next; })}
            clearMarked={() => setMarked(new Set())}
            assignLabels={() => { setRemoveLabels(false); setLabelSelection(markedContacts); }}
            removeLabels={() => { setRemoveLabels(true); setLabelSelection(markedContacts); }}
            labelsDisabled={!!actionState.labelsReason}
            labelsDisabledReason={actionState.labelsReason}
            bulkDisabledReason={actionState.moveReason}
            openProgress={openBatch ? () => { setBulkIntent(null); setBatchId(openBatch.id); } : undefined}
            moveMarked={() => { setBatchId(""); setBulkIntent({ contacts: markedContacts }); }}
            labelCount={labelContacts.length}
            moveLabel={() => { if (activeLabelView?.labels.length === 1) { setBatchId(""); setBulkIntent({ contacts: labelContacts, label: activeLabelView.labels[0] }); } }}
            labelMoveDisabled={(activeLabelView?.labels.length || 0) > 1}
            bulkDisabled={!!actionState.moveReason}
            accounts={accounts}
            selectedLabel={selectedLabel}
            showLabelMove={!!activeLabelView}
            query={query}
            setQuery={setQuery}
            selected={current ? contactKey(current) : ""}
            select={(c) => {
              setSelected(contactKey(c));
              setMobileDetail(true);
            }}
            create={() => setEditor("new")}
            refresh={load}
            loading={loading}
            subtitle={
              selectedLabel
                ? `${withoutLabels ? "Ohne Label" : activeLabelView?.name || "Label"} · ${accounts.find((a) => a.id === accountId)?.name || "Alle Google-Konten"}`
                : favorites
                ? "Favoriten aus allen Konten"
                : accounts.find((a) => a.id === accountId)?.name ||
                  "Alle Google-Konten"
            }
            disabled={!accounts.length}
          />
          <ContactDetail
            contact={current}
            labels={labels}
            labelsBusy={loading}
            removeLabels={() => { if (current) { setRemoveLabels(true); setLabelSelection([current]); } }}
            manageLabels={() => setManagingLabels(current || null)}
            manageProfiles={() => setManagingProfiles(current || null)}
            managePhoto={() => setManagingPhoto(current || null)}
            account={accounts.find((a) => a.id === current?.accountId)}
            edit={() => setEditor("edit")}
            move={() => setMoving(current || null)}
            canMove={accounts.length > 1 && !loading}
            remove={() => {
              setDeleteError("");
              setDeleting(current || null);
            }}
            back={() => setMobileDetail(false)}
            connect={connect}
          />
        </div>}
      </main>
      {labelSelection ? <BulkLabelDialog assigned={!removeLabels} contacts={labelSelection} accounts={accounts} labels={labels} close={() => setLabelSelection(null)} changed={bulkLabelsChanged} created={labelCreated} finished={(assigned, total) => setNotice(removeLabels ? `Labelzuordnung bei ${assigned} von ${total} Kontakten entfernt.` : `Label bei ${assigned} von ${total} ausgewählten Kontakten bestätigt.`, assigned !== total)} /> : null}
      {bulkIntent || batchId ? <BulkMoveDialog key={batchId || "preview"} intent={bulkIntent} batch={batches.find((b) => b.id === batchId)} accounts={accounts} close={() => { setBulkIntent(null); setBatchId(""); }} changed={(batch) => { updateBatches([...batchSnapshot.current.filter((b) => b.id !== batch.id), batch]); setBulkIntent(null); setBatchId(batch.id); }} /> : null}
      {moving ? <MoveContactDialog contact={moving} accounts={accounts} close={() => setMoving(null)} moved={moved} /> : null}
      {deletingLabels ? <DeleteEmptyLabelDialog labels={deletingLabels} accounts={accounts} close={() => setDeletingLabels(null)} deleted={emptyLabelDeleted} reload={load} /> : null}
      {creatingLabel ? <CreateLabelDialog accounts={accounts} initialAccount={accountId} close={() => setCreatingLabel(false)} created={labelCreated} /> : null}
      {managingProfiles ? <ContactProfilesDialog key={contactKey(managingProfiles)} contact={managingProfiles} account={accounts.find((a) => a.id === managingProfiles.accountId)} close={() => setManagingProfiles(null)} reload={load} changed={(contact) => { request.current++; setLoading(false); setContacts((list) => list.map((c) => contactKey(c) === contactKey(contact) ? contact : c)); setManagingProfiles(null); setNotice("Verknüpfungen bei Google gespeichert."); }} /> : null}
      {managingPhoto ? <ContactPhotoDialog key={contactKey(managingPhoto)} contact={managingPhoto} account={accounts.find((a) => a.id === managingPhoto.accountId)} close={() => setManagingPhoto(null)} reload={load} changed={(contact) => { request.current++; setLoading(false); setContacts((list) => list.map((c) => contactKey(c) === contactKey(contact) ? contact : c)); setManagingPhoto(null); setNotice(contactPhoto(contact.person) ? "Kontaktfoto bei Google gespeichert." : "Kontaktfoto bei Google entfernt."); }} /> : null}
      {managingLabels ? <ContactLabelsDialog contact={managingLabels} account={accounts.find((a) => a.id === managingLabels.accountId)} labels={labels} close={() => setManagingLabels(null)} changed={labelMembershipChanged} reload={load} /> : null}
      {settings ? (
        <AccountSettings
          accounts={accounts}
          batches={batches}
          openBatch={(id) => { setSettings(false); setBulkIntent(null); setBatchId(id); }}
          close={() => setSettings(false)}
          changed={setAccounts}
          removed={disconnected}
          connect={connect}
          configured={!!session.googleConfigured}
          demo={session.demo}
        />
      ) : null}
      {editor ? (
        <ContactEditor
          contact={editor === "edit" ? current : undefined}
          accounts={accounts}
          initialAccount={accountId}
          close={() => setEditor(null)}
          saved={saved}
        />
      ) : null}
      {deleting ? (
        <Dialog
          title="Kontakt löschen?"
          close={() => {
            if (!deleteBusy) setDeleting(null);
          }}
        >
          <p>
            <strong>{displayName(deleting.person)}</strong> wird aus dem
            Google-Konto{" "}
            <strong>
              {accounts.find((a) => a.id === deleting.accountId)?.email}
            </strong>{" "}
            gelöscht.
          </p>
          <p className="muted">
            Die Änderung gilt auch für die Geräte, die mit diesem Google-Konto
            synchronisieren.
          </p>
          <ErrorMessage>{deleteError}</ErrorMessage>
          <div className="form-actions">
            <button
              className="secondary"
              disabled={deleteBusy}
              onClick={() => setDeleting(null)}
            >
              Abbrechen
            </button>
            <button
              className="danger-button"
              disabled={deleteBusy}
              onClick={remove}
            >
              {deleteBusy ? "Löschen …" : "Bei Google löschen"}
            </button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
