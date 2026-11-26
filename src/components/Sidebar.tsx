import { UsersRound, Star, Plus, Settings, LogOut } from "lucide-react";
import { Brand, Dot } from "./Primitives";
import type { Account } from "../../shared/types";
export function Sidebar({
  accounts,
  selected,
  favorites,
  choose,
  connect,
  settings,
  logout,
  demo,
}: {
  accounts: Account[];
  selected: string;
  favorites: boolean;
  choose: (id: string, favorites?: boolean) => void;
  connect: () => void;
  settings: () => void;
  logout: () => void;
  demo: boolean;
}) {
  return (
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Kontaktfilter" className="main-nav">
        <button
          className={!selected && !favorites ? "active" : ""}
          onClick={() => choose("")}
        >
          <UsersRound />
          Alle Kontakte
        </button>
        <button
          className={favorites ? "active" : ""}
          onClick={() => choose("", true)}
        >
          <Star />
          Favoriten
        </button>
      </nav>
      <div className="accounts-nav">
        <h2>Google-Konten</h2>
        {accounts.length ? (
          accounts.map((a) => (
            <button
              key={a.id}
              className={
                selected === a.id ? "active account-nav" : "account-nav"
              }
              onClick={() => choose(a.id)}
              title={a.email}
            >
              <Dot color={a.color} />
              <span>
                <strong>{a.name}</strong>
                <small>{a.email}</small>
              </span>
            </button>
          ))
        ) : (
          <p className="muted empty-nav">Noch kein Konto verbunden.</p>
        )}
      </div>
      <div className="sidebar-bottom">
        <button onClick={connect}>
          <Plus />
          Konto verbinden
        </button>
        <button onClick={settings}>
          <Settings />
          Einstellungen
        </button>
        <button onClick={logout}>
          <LogOut />
          Abmelden
        </button>
        {demo ? <p className="demo-label">Demo · Nur Beispieldaten</p> : null}
      </div>
    </aside>
  );
}
