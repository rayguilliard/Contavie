import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Account, Contact, ContactFailure } from "../shared/types";
import { contactKey, displayName, favorite, version } from "../shared/types";
import { api, setCsrf, type Session } from "./api";
import { Sidebar } from "./components/Sidebar";
import { ContactList } from "./components/ContactList";
import { ContactDetail } from "./components/ContactDetail";
import { ContactEditor } from "./components/ContactEditor";
import { AccountSettings } from "./components/AccountSettings";
import { Login } from "./components/Login";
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
    [failures, setFailures] = useState<ContactFailure[]>([]);
  const [accountId, setAccountId] = useState(""),
    [favorites, setFavorites] = useState(false),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState("");
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [settings, setSettings] = useState(false),
    [editor, setEditor] = useState<"new" | "edit" | null>(null),
    [deleting, setDeleting] = useState<Contact | null>(null),
    [deleteBusy, setDeleteBusy] = useState(false),
    [deleteError, setDeleteError] = useState(""),
    [mobileDetail, setMobileDetail] = useState(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    const generation = ++request.current;
    setLoading(true);
    setError("");
    try {
      const [a, c] = await Promise.all([
        api<Account[]>("/api/accounts"),
        api<{ contacts: Contact[]; failures: ContactFailure[] }>(
          "/api/contacts",
        ),
      ]);
      if (generation !== request.current) return;
      setAccounts(a);
      setContacts(c.contacts);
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
      );
      history.replaceState(null, "", "/");
    }
    return () => {
      request.current++;
    };
  }, [load]);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("de-DE");
    return contacts
      .filter(
        (c) =>
          (!accountId || c.accountId === accountId) &&
          (!favorites || favorite(c.person)) &&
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
  }, [contacts, accountId, favorites, query]);
  const current =
    filtered.find((c) => contactKey(c) === selected) || filtered[0];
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
  function disconnected(id: string) {
    request.current++;
    setAccounts((list) => list.filter((a) => a.id !== id));
    setContacts((list) => list.filter((c) => c.accountId !== id));
    setFailures((list) => list.filter((f) => f.accountId !== id));
    if (accountId === id) setAccountId("");
    setLoading(false);
  }
  return (
    <div className={`workspace ${mobileDetail ? "show-detail" : ""}`}>
      <Sidebar
        accounts={accounts}
        selected={accountId}
        favorites={favorites}
        choose={(id, f = false) => {
          setAccountId(id);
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
          {notice ? (
            <div className="notice" role="status">
              {notice}
              <button
                aria-label="Hinweis schließen"
                onClick={() => setNotice("")}
              >
                ×
              </button>
            </div>
          ) : null}
          {error ? <ErrorMessage>{error}</ErrorMessage> : null}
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
        <div className="panes">
          <ContactList
            contacts={filtered}
            accounts={accounts}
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
              favorites
                ? "Favoriten aus allen Konten"
                : accounts.find((a) => a.id === accountId)?.name ||
                  "Alle Google-Konten"
            }
            disabled={!accounts.length}
          />
          <ContactDetail
            contact={current}
            account={accounts.find((a) => a.id === current?.accountId)}
            edit={() => setEditor("edit")}
            remove={() => {
              setDeleteError("");
              setDeleting(current || null);
            }}
            back={() => setMobileDetail(false)}
            connect={connect}
          />
        </div>
      </main>
      {settings ? (
        <AccountSettings
          accounts={accounts}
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
