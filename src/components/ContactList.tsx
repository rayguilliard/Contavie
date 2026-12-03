import { Plus, Search, RefreshCw, ArrowRightLeft, Tag } from "lucide-react";
import type { Account, Contact } from "../../shared/types";
import { contactKey, displayName } from "../../shared/types";
import { Avatar, Dot } from "./Primitives";
export function ContactList({
  contacts,
  marked, toggleMarked, markVisible, clearMarked, markedCount, moveMarked, assignLabels, removeLabels, labelsDisabled, labelMoveDisabled, labelCount, moveLabel, bulkDisabled, labelsDisabledReason, bulkDisabledReason, openProgress,
  accounts,
  selectedLabel,
  showLabelMove,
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
  marked: Set<string>; toggleMarked: (contact: Contact) => void; markVisible: () => void; clearMarked: () => void;
  markedCount: number; moveMarked: () => void; assignLabels: () => void; removeLabels: () => void; labelsDisabled: boolean; labelCount: number; labelMoveDisabled: boolean; moveLabel: () => void; bulkDisabled: boolean;
  labelsDisabledReason: string; bulkDisabledReason: string; openProgress?: () => void;
  accounts: Account[];
  selectedLabel: string;
  showLabelMove: boolean;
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

        <div className="selection-toolbar">
          <label className="select-visible"><input type="checkbox" aria-label="Alle sichtbaren Kontakte markieren" checked={!!contacts.length && contacts.every((c) => marked.has(contactKey(c)))} ref={(el) => { if (el) el.indeterminate = contacts.some((c) => marked.has(contactKey(c))) && !contacts.every((c) => marked.has(contactKey(c))); }} onChange={markVisible} disabled={loading || !contacts.length} />Alle Treffer markieren</label>
          {markedCount ? <><span role="status">{markedCount} ausgewählt</span><button className="text-button" onClick={clearMarked}>Auswahl aufheben</button><button className="secondary" onClick={assignLabels} disabled={labelsDisabled} title={labelsDisabledReason || undefined} aria-describedby={labelsDisabledReason ? "selection-action-hints" : undefined}><Tag size={16} />Label zuweisen</button><button className="secondary" onClick={removeLabels} disabled={labelsDisabled} title={labelsDisabledReason || undefined} aria-describedby={labelsDisabledReason ? "selection-action-hints" : undefined}><Tag size={16} />Label entfernen</button><button className="secondary" onClick={moveMarked} disabled={bulkDisabled} title={bulkDisabledReason || undefined} aria-describedby={bulkDisabledReason ? "selection-action-hints" : undefined}><ArrowRightLeft size={16} />Ausgewählte verschieben</button></> : null}
          {showLabelMove ? <button className="secondary move-label-button" onClick={moveLabel} disabled={bulkDisabled || !labelCount || labelMoveDisabled} title={bulkDisabledReason || (labelMoveDisabled ? "Zum Verschieben bitte zuerst ein Ursprungskonto auswählen" : !labelCount ? "Das Label enthält keine Kontakte" : "Alle Kontakte dieses Labels verschieben")} aria-describedby={bulkDisabledReason || labelMoveDisabled || !labelCount ? "selection-action-hints" : undefined}><ArrowRightLeft size={16} />Ganzes Label verschieben ({labelCount})</button> : null}
        </div>
        {(markedCount || showLabelMove) && (labelsDisabledReason || bulkDisabledReason || (showLabelMove && (labelMoveDisabled || !labelCount))) ? <div className="selection-action-hints" id="selection-action-hints" role="status">
          {markedCount && labelsDisabledReason ? <p><strong>Labelaktionen:</strong> {labelsDisabledReason}</p> : null}
          {bulkDisabledReason ? <p><strong>Verschieben:</strong> {bulkDisabledReason}</p> : showLabelMove && labelMoveDisabled ? <p>Zum Verschieben des ganzen Labels zuerst ein Ursprungskonto auswählen.</p> : showLabelMove && !labelCount ? <p>Dieses Label enthält keine verschiebbaren Kontakte.</p> : null}
          {openProgress ? <button className="text-button" onClick={openProgress}>Fortschritt der Sammelverschiebung öffnen</button> : null}
        </div> : null}
      </header>
      <div className="people-list" aria-busy={loading}>
        {loading && !contacts.length ? (
          <p className="list-empty" role="status">
            Kontakte werden geladen …
          </p>
        ) : !contacts.length ? (
          <p className="list-empty">
            {query || selectedLabel
              ? "Keine passenden Kontakte."
              : disabled
                ? "Verbinde dein erstes Google-Konto, um deine Kontakte zu sehen."
                : "Hier sind noch keine Kontakte."}
          </p>
        ) : (
          contacts.map((c) => {
            const a = accounts.find((a) => a.id === c.accountId);
            return (
              <div className={`person-entry ${marked.has(contactKey(c)) ? "marked" : ""}`} key={contactKey(c)}>
              <input className="contact-mark" type="checkbox" aria-label={`${displayName(c.person)} markieren`} checked={marked.has(contactKey(c))} onChange={() => toggleMarked(c)} disabled={loading} />
              <button
                className={`person-row ${selected === contactKey(c) ? "selected" : ""}`}
                onClick={() => select(c)}
                aria-pressed={selected === contactKey(c)}
              >
                <Avatar person={c.person} accountId={c.accountId} />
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
              </div>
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
