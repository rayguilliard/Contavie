import { Plus, Search, RefreshCw } from "lucide-react";
import type { Account, Contact } from "../../shared/types";
import { contactKey, displayName } from "../../shared/types";
import { Avatar, Dot } from "./Primitives";
export function ContactList({
  contacts,
  accounts,
  query,
  setQuery,
  selected,
  select,
  create,
  refresh,
  loading,
  subtitle,
  disabled,
}: {
  contacts: Contact[];
  accounts: Account[];
  query: string;
  setQuery: (s: string) => void;
  selected: string;
  select: (c: Contact) => void;
  create: () => void;
  refresh: () => void;
  loading: boolean;
  subtitle: string;
  disabled: boolean;
}) {
  return (
    <section className="contact-list" aria-label="Kontaktliste">
      <header className="list-header">
        <div className="list-title">
          <div>
            <h1>Kontakte</h1>
            <p>{subtitle}</p>
          </div>
          <button className="primary" onClick={create} disabled={disabled}>
            <Plus size={19} />
            <span>Kontakt anlegen</span>
          </button>
        </div>
        <div className="search-row">
          <label className="search">
            <Search size={20} />
            <input
              aria-label="Kontakte durchsuchen"
              placeholder="Kontakte durchsuchen"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            className="icon-button refresh"
            aria-label="Kontakte aktualisieren"
            title="Aktualisieren"
            disabled={loading}
            onClick={refresh}
          >
            <RefreshCw size={19} className={loading ? "spin" : ""} />
          </button>
        </div>
      </header>
      <div className="people-list" aria-busy={loading}>
        {loading && !contacts.length ? (
          <p className="list-empty" role="status">
            Kontakte werden geladen …
          </p>
        ) : !contacts.length ? (
          <p className="list-empty">
            {query
              ? "Keine passenden Kontakte."
              : disabled
                ? "Verbinde dein erstes Google-Konto, um deine Kontakte zu sehen."
                : "Hier sind noch keine Kontakte."}
          </p>
        ) : (
          contacts.map((c) => {
            const a = accounts.find((a) => a.id === c.accountId);
            return (
              <button
                key={contactKey(c)}
                className={`person-row ${selected === contactKey(c) ? "selected" : ""}`}
                onClick={() => select(c)}
                aria-pressed={selected === contactKey(c)}
              >
                <Avatar person={c.person} />
                <span className="person-summary">
                  <strong>{displayName(c.person)}</strong>
                  <span>
                    {c.person.emailAddresses?.[0]?.value ||
                      c.person.phoneNumbers?.[0]?.value ||
                      a?.email}
                  </span>
                </span>
                <span
                  className="row-account"
                  title={a?.email}
                  aria-label={`Google-Konto: ${a?.email}`}
                >
                  <Dot color={a?.color || "#64716c"} />
                </span>
              </button>
            );
          })
        )}
      </div>
      <footer className="list-footer">
        {contacts.length.toLocaleString("de-DE")} Kontakte
      </footer>
    </section>
  );
}
