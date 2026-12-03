import { UsersRound, Cake, Star, Plus, Settings, LogOut, Tag, Tags, Trash2 } from "lucide-react";
import { Brand, Dot } from "./Primitives";
import type { Account, LabelView, ContactLabel } from "../../shared/types";
import { UNLABELED_FILTER } from "../label-filter";
import { labelKey } from "../../shared/types";
export function Sidebar({ accounts, labelViews, labelCounts, unlabeledCount, unlabeledDisabled, selected, selectedLabel, favorites, birthdays, showBirthdays, choose, chooseLabel, createLabel, deleteLabel, deleteLabelsDisabled, connect, settings, logout, demo, loading }: {
  accounts: Account[];
  labelViews: LabelView[];
  labelCounts: Record<string, number>;
  unlabeledCount?: number;
  unlabeledDisabled: boolean;
  selected: string;
  selectedLabel: string;
  favorites: boolean;
  birthdays: boolean;
  showBirthdays: () => void;
  choose: (id: string, favorites?: boolean) => void;
  chooseLabel: (key?: string) => void;
  createLabel: () => void;
  deleteLabel: (emptyLabels: ContactLabel[]) => void;
  deleteLabelsDisabled: boolean;
  connect: () => void;
  settings: () => void;
  logout: () => void;
  demo: boolean;
  loading: boolean;
}) {
  return <aside className="sidebar">
    <Brand />
    <nav aria-label="Kontaktfilter" className="main-nav">
      <button className={!birthdays && !selected && !favorites && !selectedLabel ? "active" : ""} onClick={() => choose("")}><UsersRound />Alle Kontakte</button>
      <button className={!birthdays && favorites ? "active" : ""} onClick={() => choose("", true)}><Star />Favoriten</button>
      <button className={birthdays ? "active" : ""} aria-current={birthdays ? "page" : undefined} onClick={showBirthdays}><Cake />Geburtstage</button>
    </nav>
    <div className="sidebar-navigation-scroll">
      <div className="accounts-nav">
        <h2>Google-Konten</h2>
        {accounts.length ? accounts.map((a) => <button key={a.id} className={selected === a.id ? "active account-nav" : "account-nav"} onClick={() => choose(a.id)} title={a.email}>
          <Dot color={a.color} /><span><strong>{a.name}</strong><small>{a.email}</small></span>
        </button>) : <p className="muted empty-nav">Noch kein Konto verbunden.</p>}
      </div>
      <nav className="labels-nav" aria-label="Google-Labels">
        <div className="labels-nav-heading"><h2>Labels</h2><button className="icon-button" aria-label="Label anlegen" title="Label anlegen" onClick={createLabel} disabled={!accounts.length || loading}><Plus size={18} /></button></div>
        <button className={`label-nav ${selectedLabel || birthdays ? "" : "active"}`} onClick={() => chooseLabel()}><Tag size={17} /><span>Alle Labels</span></button>
        <button className={`label-nav ${selectedLabel === UNLABELED_FILTER ? "active" : ""}`} aria-label="Ohne Label" aria-pressed={selectedLabel === UNLABELED_FILTER} onClick={() => chooseLabel(UNLABELED_FILTER)} disabled={unlabeledDisabled} title={unlabeledDisabled ? "Kontakte und Labels müssen vollständig geladen sein" : "Kontakte ohne benutzerdefiniertes Google-Label"}><Tags size={17} /><span>Ohne Label</span><small>{loading ? "…" : unlabeledCount ?? "—"}</small></button>
        <div className="label-account-group combined-labels">
          {labelViews.length ? labelViews.map((view) => {
            const origins = accounts.filter((a) => view.labels.some((label) => label.accountId === a.id));
            const count = view.labels.reduce((total, label) => total + (labelCounts[labelKey(label)] || 0), 0);
            const emptyLabels = view.labels.filter((l) => !(labelCounts[labelKey(l)] || 0));
            return <div className="label-nav-row" key={view.key}><button className={`label-nav ${selectedLabel === view.key ? "active" : ""}`} aria-label={`${view.name} · ${origins.map((a) => a.email).join(", ")}`} aria-pressed={selectedLabel === view.key} title={origins.map((a) => `${a.email}: ${view.labels.filter((l) => l.accountId === a.id).reduce((sum,l) => sum + (labelCounts[labelKey(l)] || 0),0)}`).join(" · ")} onClick={() => chooseLabel(view.key)}>
              <Tag size={16} /><span>{view.name}</span>
              <span className="label-origins">{origins.map((a) => <span key={a.id} aria-label={`Google-Konto: ${a.email}`} title={a.email}><Dot color={a.color} /></span>)}</span>
              <small>{count}</small>
            </button>
              {emptyLabels.length ? <button className="icon-button label-delete" aria-label={`Leeres Label löschen: ${view.name}`} title="Leeres Label löschen" disabled={deleteLabelsDisabled} onClick={() => deleteLabel(emptyLabels)}><Trash2 size={15} /></button> : null}
            </div>;
          }) : <p className="muted empty-labels">{loading ? "Labels werden geladen …" : "Noch keine Labels."}</p>}
        </div>
      </nav>
    </div>
    <div className="sidebar-bottom">
      <button onClick={connect}><Plus />Konto verbinden</button>
      <button onClick={settings}><Settings />Einstellungen</button>
      <button onClick={logout}><LogOut />Abmelden</button>
      {demo ? <p className="demo-label">Demo · Nur Beispieldaten</p> : null}
    </div>
  </aside>;
}
