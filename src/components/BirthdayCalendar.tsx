import { useEffect, useMemo, useState } from "react";
import { Cake, ChevronLeft, ChevronRight, RefreshCw, Search, X } from "lucide-react";
import { contactKey, displayName, type Account, type Contact } from "../../shared/types";
import { birthdaysInMonth, calendarTime, contactBirthdays, daysInMonth, shiftMonth, todayInBerlin, upcomingBirthdays, type BirthdayOccurrence } from "../birthdays";
import { Avatar, Dot } from "./Primitives";

const monthFormat = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", timeZone: "UTC" });
const weekdays = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export function BirthdayCalendar({ contacts, accounts, accountId, chooseAccount, query, setQuery, openContact, refresh, loading, incomplete }: {
  contacts: Contact[]; accounts: Account[]; accountId: string; chooseAccount: (id: string) => void;
  query: string; setQuery: (query: string) => void; openContact: (contact: Contact) => void;
  refresh: () => void; loading: boolean; incomplete: boolean;
}) {
  const [today, setToday] = useState(() => todayInBerlin());
  const [month, setMonth] = useState(() => ({ year: today.year, month: today.month }));
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [upcomingLimit, setUpcomingLimit] = useState(8);
  useEffect(() => {
    const update = () => { const next = todayInBerlin(); setToday((old) => old.year === next.year && old.month === next.month && old.day === next.day ? old : next); };
    const timer = window.setInterval(update, 60_000); document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);
  const birthdays = useMemo(() => contactBirthdays(contacts), [contacts]);
  const upcoming = useMemo(() => upcomingBirthdays(birthdays, today), [birthdays, today]);
  const monthly = useMemo(() => birthdaysInMonth(birthdays, month.year, month.month, today), [birthdays, month, today]);
  const byDay = useMemo(() => {
    const map = new Map<number, BirthdayOccurrence[]>();
    for (const birthday of monthly) { const list = map.get(birthday.date.day) || []; list.push(birthday); map.set(birthday.date.day, list); }
    return map;
  }, [monthly]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const birthdayContactKeys = useMemo(() => new Set(birthdays.map((b) => contactKey(b.contact))), [birthdays]);
  const birthdayContactCount = birthdayContactKeys.size;
  const notScheduled = contacts.filter((c) => c.person.birthdays?.length && !birthdayContactKeys.has(contactKey(c))).length;
  const firstDay = (new Date(calendarTime({ ...month, day: 1 })).getUTCDay() + 6) % 7;
  const visible = selectedDay ? byDay.get(selectedDay) || [] : monthly;
  const monthTitle = monthFormat.format(calendarTime({ ...month, day: 1 }));
  function navigate(amount: number) { setMonth((previous) => shiftMonth(previous, amount)); setSelectedDay(null); }
  function row(birthday: BirthdayOccurrence, soon = false) {
    const account = accountMap.get(birthday.contact.accountId);
    return <li key={birthday.key}>
      <button className="birthday-person" onClick={() => openContact(birthday.contact)}>
        <Avatar person={birthday.contact.person} accountId={birthday.contact.accountId} />
        <span className="birthday-person-copy"><strong>{displayName(birthday.contact.person)}</strong><small>{dayFormat.format(calendarTime(birthday.date))}{birthday.leapAdjusted ? " (geboren am 29. Februar)" : ""}{birthday.age !== undefined ? ` · ${birthday.age}. Geburtstag` : " · Geburtsjahr unbekannt"}</small><small className="birthday-account">{account ? <><Dot color={account.color} />{account.name} · {account.email}</> : "Konto nicht verfügbar"}</small></span>
        {soon ? <span className={`birthday-distance ${birthday.daysAway === 0 ? "today" : ""}`}>{birthday.daysAway === 0 ? "Heute" : birthday.daysAway === 1 ? "Morgen" : `In ${birthday.daysAway} Tagen`}</span> : null}
      </button>
    </li>;
  }
  return <section className="birthday-calendar" aria-label="Geburtstagskalender" aria-busy={loading}>
    <header className="birthday-header"><div><h1><Cake aria-hidden="true" />Geburtstage</h1><p>{loading ? "Geburtstage werden geladen …" : `${birthdayContactCount} ${birthdayContactCount === 1 ? "Kontakt" : "Kontakte"} mit Geburtstag${incomplete ? " · unvollständig geladen" : ""}`}</p></div><button className="icon-button" aria-label="Geburtstage aktualisieren" title="Aktualisieren" disabled={loading} onClick={refresh}><RefreshCw size={21} /></button></header>
    <div className="birthday-filters"><label>Google-Konto<select value={accountId} onChange={(e) => chooseAccount(e.target.value)}><option value="">Alle Google-Konten</option>{accounts.map((a) => <option value={a.id} key={a.id}>{a.name} · {a.email}</option>)}</select></label><label>Suche<span className="birthday-search"><Search size={18} aria-hidden="true" /><input aria-label="Geburtstagskontakte durchsuchen" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, E-Mail, Telefon …" />{query ? <button className="icon-button" aria-label="Geburtstagssuche löschen" onClick={() => setQuery("")}><X size={16} /></button> : null}</span></label></div>
    {incomplete ? <p className="error" role="status">Der Kalender zeigt nur die erfolgreich geladenen Kontakte. Bitte den Kontofehler oben beheben und aktualisieren.</p> : null}
    <div className="birthday-layout"><div className="birthday-month-panel"><div className="birthday-month-toolbar"><h2 aria-live="polite">{monthTitle}</h2><div><button className="secondary" onClick={() => { setMonth({ year: today.year, month: today.month }); setSelectedDay(null); }}>Heute</button><button className="icon-button" aria-label="Vorheriger Monat" onClick={() => navigate(-1)} disabled={month.year <= 1 && month.month === 1}><ChevronLeft /></button><button className="icon-button" aria-label="Nächster Monat" onClick={() => navigate(1)} disabled={month.year >= 9999 && month.month === 12}><ChevronRight /></button></div></div>
      <div className="birthday-weekdays" aria-hidden="true">{weekdays.map((d) => <span key={d}>{d}</span>)}</div>
      <ol className="birthday-month-grid" aria-label={monthTitle}>
        {Array.from({ length: firstDay }, (_, i) => <li className="birthday-blank" key={`blank-${i}`} aria-hidden="true" />)}
        {Array.from({ length: daysInMonth(month.year, month.month) }, (_, i) => {
          const day = i + 1, entries = byDay.get(day) || [], isToday = today.year === month.year && today.month === month.month && today.day === day;
          return <li key={day} className={`birthday-day ${isToday ? "is-today" : ""} ${selectedDay === day ? "is-selected" : ""}`}><button className="birthday-day-select" aria-label={`${dayFormat.format(calendarTime({ ...month, day }))}: ${entries.length} ${entries.length === 1 ? "Geburtstag" : "Geburtstage"}${isToday ? ", heute" : ""}`} aria-pressed={selectedDay === day} aria-current={isToday ? "date" : undefined} onClick={() => setSelectedDay((old) => old === day ? null : day)}><span>{day}</span>{entries.length ? <span className="birthday-day-count">{entries.length}</span> : null}</button><div className="birthday-day-contacts">{entries.slice(0, 2).map((b) => <button key={b.key} onClick={() => openContact(b.contact)} title={displayName(b.contact.person)}><Dot color={accountMap.get(b.contact.accountId)?.color || "#63716b"} /><span>{displayName(b.contact.person)}</span></button>)}{entries.length > 2 ? <span className="muted birthday-more">+{entries.length - 2} weitere</span> : null}</div></li>;
        })}
      </ol>
      <div className="birthday-agenda-heading"><h3>{selectedDay ? `${selectedDay}. ${monthTitle}` : `Im ${monthTitle}`} <span className="muted">({visible.length})</span></h3>{selectedDay ? <button className="text-button" onClick={() => setSelectedDay(null)}>Ganzer Monat</button> : null}</div>
      {loading ? <p role="status" className="muted">Geburtstage werden geladen …</p> : visible.length ? <ul className="birthday-agenda">{visible.map((b) => row(b))}</ul> : <p className="birthday-empty">{selectedDay ? "An diesem Tag sind keine Geburtstage eingetragen." : "In diesem Monat sind keine passenden Geburtstage eingetragen."}</p>}
    </div><aside className="birthday-upcoming" aria-label="Nächste Geburtstage"><h2>Nächste Geburtstage</h2><p className="muted">Ab heute · unabhängig vom angezeigten Monat</p>{loading ? <p role="status">Geburtstage werden geladen …</p> : upcoming.length ? <><ul className="birthday-agenda">{upcoming.slice(0, upcomingLimit).map((b) => row(b, true))}</ul>{upcoming.length > upcomingLimit ? <button className="secondary birthday-show-more" onClick={() => setUpcomingLimit((n) => n + 12)}>Weitere Geburtstage anzeigen ({upcoming.length - upcomingLimit})</button> : null}</> : <p className="birthday-empty">{accounts.length ? "Keine Kontakte mit auswertbarem Geburtstag gefunden." : "Verbinde ein Google-Konto, um Geburtstage zu sehen."}</p>}</aside></div>
    <footer className="birthday-footnote">Geburtstage aus Google Contacts · Zeitzone Europe/Berlin. Einträge ohne Geburtsjahr erscheinen ohne Alter. Der 29. Februar wird in Jahren ohne Schalttag am 28. Februar angezeigt.{notScheduled ? ` ${notScheduled} ${notScheduled === 1 ? "Kontakt hat" : "Kontakte haben"} nur unvollständige oder nicht auswertbare Geburtstagsangaben und können nicht eingeordnet werden.` : ""}</footer>
  </section>;
}
