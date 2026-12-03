import {
  Camera,
  ArrowLeft,
  ArrowRightLeft,
  Pencil,
  Mail,
  Phone,
  MapPin,
  CalendarDays,
  FileText,
  ExternalLink,
  Trash2,
  ContactRound,
  Tag,
} from "lucide-react";
import type { ReactNode } from "react";
import type { Account, Contact, ContactLabel } from "../../shared/types";
import { contactPhoto, displayName, hasLabel, labelKey } from "../../shared/types";
import { ContactProfiles } from "./ContactProfiles";
import { AccountLabel, Avatar } from "./Primitives";
function Row({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="detail-row">
      <div className="detail-label">
        {icon}
        <span>{label}</span>
      </div>
      <div className="detail-value">{children}</div>
    </div>
  );
}
function typeLabel(type?: string) {
  return (
    (
      {
        home: "Privat",
        work: "Arbeit",
        mobile: "Mobil",
        other: "Sonstige",
      } as Record<string, string>
    )[type || ""] ||
    type ||
    ""
  );
}
function birthdayText(date?: { day?: number; month?: number; year?: number }) {
  if (!date) return "";
  if (date.day && date.month)
    return `${date.day}. ${new Intl.DateTimeFormat("de-DE", { month: "long" }).format(new Date(2000, date.month - 1, 1))}${date.year ? ` ${date.year}` : ""}`;
  return [date.month ? `Monat ${date.month}` : "", date.year]
    .filter(Boolean)
    .join(" · ");
}
export function ContactDetail({
  contact,
  account,
  labels,
  manageLabels,
  managePhoto,
  manageProfiles,
  removeLabels,
  labelsBusy,
  edit,
  move,
  canMove,
  remove,
  back,
  connect,
}: {
  contact?: Contact;
  account?: Account;
  labels: ContactLabel[];
  manageLabels: () => void;
  managePhoto: () => void;
  manageProfiles: () => void;
  removeLabels: () => void;
  labelsBusy: boolean;
  edit: () => void;
  move: () => void;
  canMove: boolean;
  remove: () => void;
  back: () => void;
  connect: () => void;
}) {
  if (!contact)
    return (
      <section className="detail-pane detail-empty">
        <ContactRound size={48} strokeWidth={1.2} />
        <h2>Deine Kontakte. Ein Ort.</h2>
        <p>
          Wähle einen Kontakt aus der Liste oder verbinde ein weiteres
          Google-Konto.
        </p>
        <button className="secondary" onClick={connect}>
          Google-Konto verbinden
        </button>
      </section>
    );
  const p = contact.person,
    org = p.organizations?.[0],
    contactLabels = labels.filter((label) => hasLabel(contact, label));
  return (
    <section className="detail-pane">
      <div className="detail-toolbar">
        <button className="secondary mobile-back" onClick={back}>
          <ArrowLeft size={18} />
          Zurück
        </button>
        <button className="secondary" onClick={move} disabled={!canMove} title={canMove ? "In anderes Google-Konto verschieben" : "Verbinde ein weiteres Google-Konto"}>
          <ArrowRightLeft size={18} />Verschieben
        </button>
        <button className="primary" onClick={edit}>
          <Pencil size={19} />
          Bearbeiten
        </button>
      </div>
      <div className="detail-scroll">
        <div className="person-hero">
          <Avatar person={p} accountId={contact.accountId} large />
          <div>
            <h2>{displayName(p)}</h2>
            {org ? (
              <p className="organization">
                {[org.title, org.name].filter(Boolean).join(" · ")}
              </p>
            ) : null}
            <AccountLabel account={account} />
            <button className="text-button photo-action" onClick={managePhoto} disabled={labelsBusy}><Camera size={16} />{contactPhoto(p) ? "Foto ändern" : "Foto hinzufügen"}</button>
          </div>
        </div>
        <ContactProfiles contact={contact} manage={manageProfiles} disabled={labelsBusy} />
        <div className="detail-fields">
          <Row icon={<Tag />} label="Labels">
            <div className="contact-labels">{contactLabels.length ? contactLabels.map((label) => (
              <span className="contact-label-chip" key={labelKey(label)}>{label.name}</span>
            )) : <span className="muted">Keine Labels</span>}</div>
            <button className="text-button manage-labels" onClick={manageLabels} disabled={labelsBusy}><Tag size={16} />Labels verwalten</button>
            <button className="text-button manage-labels" onClick={removeLabels} disabled={labelsBusy || !contactLabels.length}><Tag size={16} />Label vom Kontakt entfernen</button>
          </Row>
          {p.emailAddresses?.length ? (
            <Row icon={<Mail />} label="E-Mail">
              {p.emailAddresses.map((v, i) => (
                <div className="value-item" key={i}>
                  <a href={`mailto:${encodeURIComponent(v.value || "")}`}>
                    {v.value}
                  </a>
                  {p.emailAddresses!.length > 1 ? (
                    <small>{typeLabel(v.type)}</small>
                  ) : null}
                </div>
              ))}
            </Row>
          ) : null}
          {p.phoneNumbers?.length ? (
            <Row icon={<Phone />} label="Telefon">
              {p.phoneNumbers.map((v, i) => (
                <div className="value-item" key={i}>
                  <a
                    href={`tel:${(v.value || "").replace(/[^+0-9*#;,]/g, "")}`}
                  >
                    {v.value}
                  </a>
                  {p.phoneNumbers!.length > 1 ? (
                    <small>{typeLabel(v.type)}</small>
                  ) : null}
                </div>
              ))}
            </Row>
          ) : null}
          {p.addresses?.length ? (
            <Row icon={<MapPin />} label="Adresse">
              {p.addresses.map((a, i) => (
                <div className="value-item address" key={i}>
                  {a.formattedValue ||
                    [
                      a.streetAddress,
                      [a.postalCode, a.city].filter(Boolean).join(" "),
                      a.region,
                      a.country,
                    ]
                      .filter(Boolean)
                      .join("\n")}
                </div>
              ))}
            </Row>
          ) : null}
          {p.birthdays?.length ? (
            <Row icon={<CalendarDays />} label="Geburtstag">
              {birthdayText(p.birthdays[0].date) || p.birthdays[0].text}
            </Row>
          ) : null}
          {p.biographies?.length ? (
            <Row icon={<FileText />} label="Notizen">
              <span className="notes">{p.biographies[0].value}</span>
            </Row>
          ) : null}
          {!p.emailAddresses?.length &&
          !p.phoneNumbers?.length &&
          !p.addresses?.length &&
          !p.biographies?.length ? (
            <p className="muted">
              Weitere Kontaktdaten kannst du über „Bearbeiten“ ergänzen.
            </p>
          ) : null}
        </div>
      </div>
      <footer className="detail-footer">
        <a
          href={`https://contacts.google.com/?authuser=${encodeURIComponent(account?.email || "")}`}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={19} />
          Google Contacts öffnen
        </a>
        <button
          className="icon-button danger"
          aria-label="Kontakt löschen"
          title="Kontakt löschen"
          onClick={remove}
        >
          <Trash2 size={19} />
        </button>
      </footer>
    </section>
  );
}
