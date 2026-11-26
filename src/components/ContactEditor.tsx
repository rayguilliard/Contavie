import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import type {
  Account,
  Changes,
  Contact,
  EditableField,
  Person,
  Value,
  Address,
} from "../../shared/types";
import { version } from "../../shared/types";
import { api } from "../api";
import { Dialog, ErrorMessage, AccountLabel } from "./Primitives";

function TypeSelect({
  value,
  change,
}: {
  value?: string;
  change: (s: string) => void;
}) {
  const choices = ["home", "work", "mobile", "other"];
  return (
    <select
      aria-label="Typ"
      value={value || "other"}
      onChange={(e) => change(e.target.value)}
    >
      {!choices.includes(value || "other") ? (
        <option value={value}>{value}</option>
      ) : null}
      <option value="home">Privat</option>
      <option value="work">Arbeit</option>
      <option value="mobile">Mobil</option>
      <option value="other">Sonstige</option>
    </select>
  );
}
export function ContactEditor({
  contact,
  accounts,
  initialAccount,
  close,
  saved,
}: {
  contact?: Contact;
  accounts: Account[];
  initialAccount: string;
  close: () => void;
  saved: (c: Contact) => void;
}) {
  const [draft, setDraft] = useState<Person>(() =>
    structuredClone(contact?.person || { resourceName: "" }),
  );
  const [dirty, setDirty] = useState<Set<EditableField>>(new Set());
  const [accountId, setAccountId] = useState(
    contact?.accountId || initialAccount || accounts[0]?.id || "",
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirmClose, setConfirmClose] = useState(false);
  function change<K extends EditableField>(key: K, value: Person[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setDirty((s) => new Set([...s, key]));
  }
  function closeEditor() {
    if (busy) return;
    if (dirty.size && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    close();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!dirty.size) {
      close();
      return;
    }
    const bd = draft.birthdays?.[0]?.date;
    if (dirty.has("birthdays") && bd && !!bd.day !== !!bd.month) {
      setError("Bitte Tag und Monat gemeinsam angeben. Das Jahr ist optional.");
      return;
    }
    const changes = Object.fromEntries(
      [...dirty].map((k) => [k, draft[k] || []]),
    ) as Changes;
    const name = draft.names?.[0];
    if (
      !contact &&
      !name?.givenName?.trim() &&
      !name?.familyName?.trim() &&
      !draft.emailAddresses?.length &&
      !draft.phoneNumbers?.length
    ) {
      setError(
        "Bitte mindestens einen Namen, eine E-Mail-Adresse oder Telefonnummer eingeben.",
      );
      return;
    }
    setBusy(true);
    try {
      const path = `/api/accounts/${encodeURIComponent(accountId)}/contacts`;
      const result = contact
        ? await api<Contact>(
            `${path}/${encodeURIComponent(contact.person.resourceName.slice(7))}`,
            {
              method: "PATCH",
              body: { etag: version(contact.person), changes },
            },
          )
        : await api<Contact>(path, { method: "POST", body: changes });
      saved(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function values(field: "emailAddresses" | "phoneNumbers", title: string) {
    const items = draft[field] || [];
    const update = (i: number, patch: Partial<Value>) =>
      change(
        field,
        items.map((v, j) => (i === j ? { ...v, ...patch } : v)),
      );
    return (
      <section className="form-section">
        <h3>{title}</h3>
        {items.map((v, i) => (
          <div className="repeat-row" key={i}>
            <label className="grow">
              <span className="sr-only">
                {title} {i + 1}
              </span>
              <input
                type={field === "emailAddresses" ? "email" : "tel"}
                required
                aria-label={`${title} ${i + 1}`}
                value={v.value || ""}
                onChange={(e) => update(i, { value: e.target.value })}
              />
            </label>
            <TypeSelect value={v.type} change={(type) => update(i, { type })} />
            <button
              type="button"
              className="icon-button danger"
              aria-label={`${title} ${i + 1} entfernen`}
              onClick={() =>
                change(
                  field,
                  items.filter((_, j) => j !== i),
                )
              }
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}
        <button
          className="text-button"
          type="button"
          onClick={() =>
            change(field, [
              ...items,
              { value: "", type: field === "phoneNumbers" ? "mobile" : "home" },
            ])
          }
        >
          <Plus size={16} />
          {title} hinzufügen
        </button>
      </section>
    );
  }
  const name = draft.names?.[0] || {},
    orgs = draft.organizations || [],
    org = orgs[0] || {};
  function updateOrg(patch: object) {
    change("organizations", [{ ...org, ...patch }, ...orgs.slice(1)]);
  }
  return (
    <Dialog
      title={contact ? "Kontakt bearbeiten" : "Kontakt anlegen"}
      close={closeEditor}
      wide
    >
      <form className="editor" onSubmit={submit}>
        <fieldset disabled={busy}>
          {contact ? (
            <div className="source-note">
              <AccountLabel
                account={accounts.find((a) => a.id === accountId)}
              />
            </div>
          ) : (
            <label>
              Speichern in Google-Konto
              <select
                required
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.email}
                  </option>
                ))}
              </select>
            </label>
          )}
          <section className="form-section">
            <div className="form-grid">
              <label>
                Vorname
                <input
                  autoFocus
                  value={name.givenName || ""}
                  onChange={(e) =>
                    change("names", [{ ...name, givenName: e.target.value }])
                  }
                />
              </label>
              <label>
                Nachname
                <input
                  value={name.familyName || ""}
                  onChange={(e) =>
                    change("names", [{ ...name, familyName: e.target.value }])
                  }
                />
              </label>
              <label>
                Firma
                <input
                  value={org.name || ""}
                  onChange={(e) => updateOrg({ name: e.target.value })}
                />
              </label>
              <label>
                Position
                <input
                  value={org.title || ""}
                  onChange={(e) => updateOrg({ title: e.target.value })}
                />
              </label>
            </div>
          </section>
          {values("emailAddresses", "E-Mail")}
          {values("phoneNumbers", "Telefon")}
          <section className="form-section">
            <h3>Adressen</h3>
            {(draft.addresses || []).map((a, i) => {
              function updateAddress(patch: Partial<Address>) {
                change(
                  "addresses",
                  draft.addresses!.map((v, j) =>
                    j === i ? { ...v, ...patch } : v,
                  ),
                );
              }
              return (
                <div className="address-editor" key={i}>
                  <div className="repeat-row">
                    <TypeSelect
                      value={a.type}
                      change={(type) => updateAddress({ type })}
                    />
                    <button
                      type="button"
                      className="icon-button danger"
                      aria-label={`Adresse ${i + 1} entfernen`}
                      onClick={() =>
                        change(
                          "addresses",
                          draft.addresses!.filter((_, j) => j !== i),
                        )
                      }
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                  <label>
                    Straße und Hausnummer
                    <input
                      value={a.streetAddress || ""}
                      onChange={(e) =>
                        updateAddress({ streetAddress: e.target.value })
                      }
                    />
                  </label>
                  <div className="form-grid">
                    <label>
                      Postleitzahl
                      <input
                        value={a.postalCode || ""}
                        onChange={(e) =>
                          updateAddress({ postalCode: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Ort
                      <input
                        value={a.city || ""}
                        onChange={(e) =>
                          updateAddress({ city: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Bundesland / Region
                      <input
                        value={a.region || ""}
                        onChange={(e) =>
                          updateAddress({ region: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Land
                      <input
                        value={a.country || ""}
                        onChange={(e) =>
                          updateAddress({
                            country: e.target.value,
                            countryCode: undefined,
                          })
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}
            <button
              type="button"
              className="text-button"
              onClick={() =>
                change("addresses", [
                  ...(draft.addresses || []),
                  { type: "home", streetAddress: "" },
                ])
              }
            >
              <Plus size={16} />
              Adresse hinzufügen
            </button>
          </section>
          <section className="form-section">
            <h3>Geburtstag</h3>
            <div className="birthday-grid">
              {(["day", "month", "year"] as const).map((key, i) => (
                <label key={key}>
                  {["Tag", "Monat", "Jahr (optional)"][i]}
                  <input
                    type="number"
                    min="1"
                    max={key === "day" ? 31 : key === "month" ? 12 : 9999}
                    value={draft.birthdays?.[0]?.date?.[key] || ""}
                    onChange={(e) => {
                      const date = {
                        ...draft.birthdays?.[0]?.date,
                        [key]: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                      };
                      change(
                        "birthdays",
                        Object.values(date).some(Boolean) ? [{ date }] : [],
                      );
                    }}
                  />
                </label>
              ))}
            </div>
            {draft.birthdays?.[0]?.text ? (
              <p className="muted">
                Bisherige Freitextangabe: {draft.birthdays[0].text}
              </p>
            ) : null}
          </section>
          <section className="form-section">
            <label>
              Notizen
              <textarea
                rows={4}
                value={draft.biographies?.[0]?.value || ""}
                onChange={(e) =>
                  change(
                    "biographies",
                    e.target.value
                      ? [{ value: e.target.value, contentType: "TEXT_PLAIN" }]
                      : [],
                  )
                }
              />
            </label>
          </section>
        </fieldset>
        <ErrorMessage>{error}</ErrorMessage>
        {confirmClose ? (
          <div className="discard-confirm" role="alert">
            <p>Ungespeicherte Änderungen verwerfen?</p>
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmClose(false)}
            >
              Weiter bearbeiten
            </button>
            <button type="button" className="danger-button" onClick={close}>
              Verwerfen
            </button>
          </div>
        ) : null}
        <footer className="form-actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={closeEditor}
          >
            Abbrechen
          </button>
          <button className="primary" disabled={busy || !accountId}>
            {busy ? "Speichern …" : "Speichern"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
