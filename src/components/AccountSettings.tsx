import { useState } from "react";
import { Plus, Unplug } from "lucide-react";
import type { Account } from "../../shared/types";
import { api } from "../api";
import { Dialog, Dot, ErrorMessage } from "./Primitives";
function AccountItem({
  account,
  changed,
  removed,
}: {
  account: Account;
  changed: (a: Account[]) => void;
  removed: (id: string) => void;
}) {
  const [name, setName] = useState(account.name),
    [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function rename() {
    setBusy(true);
    setError("");
    try {
      changed(
        await api<Account[]>(`/api/accounts/${account.id}`, {
          method: "PATCH",
          body: { name },
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function disconnect() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/accounts/${account.id}`, { method: "DELETE", body: {} });
      removed(account.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settings-account">
      <div className="settings-email">
        <Dot color={account.color} />
        <strong>{account.email}</strong>
      </div>
      <label>
        Anzeigename
        <div className="repeat-row">
          <input
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className="secondary"
            disabled={busy || !name.trim() || name === account.name}
            onClick={rename}
          >
            Speichern
          </button>
        </div>
      </label>
      {confirm ? (
        <div className="disconnect-confirm">
          <p>
            Verbindung zu {account.email} entfernen? Die Kontakte bei Google
            bleiben erhalten. Den Google-Zugriff kannst du zusätzlich in deinem
            Google-Konto widerrufen.
          </p>
          <div className="form-actions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Abbrechen
            </button>
            <button
              className="danger-button"
              disabled={busy}
              onClick={disconnect}
            >
              Verbindung entfernen
            </button>
          </div>
        </div>
      ) : (
        <button
          className="text-button danger"
          disabled={busy}
          onClick={() => setConfirm(true)}
        >
          <Unplug size={16} />
          Verbindung entfernen
        </button>
      )}
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  );
}
export function AccountSettings({
  accounts,
  close,
  changed,
  removed,
  connect,
  configured,
  demo,
}: {
  accounts: Account[];
  close: () => void;
  changed: (a: Account[]) => void;
  removed: (id: string) => void;
  connect: () => void;
  configured: boolean;
  demo: boolean;
}) {
  return (
    <Dialog title="Google-Konten" close={close}>
      <p className="muted settings-intro">
        Verbinde deine Konten und gib ihnen einen passenden Namen. Jeder Kontakt
        bleibt in seinem ursprünglichen Konto.
      </p>
      {demo ? (
        <div className="notice">
          Demo mit Beispieldaten. Eine Verbindung zu Google ist hier
          deaktiviert.
        </div>
      ) : !configured ? (
        <div className="notice">
          Die Google-Anbindung ist noch nicht eingerichtet. Hinterlege die
          OAuth-Client-ID und das Client-Secret nach der Einrichtungsanleitung.
        </div>
      ) : null}
      {accounts.map((a) => (
        <AccountItem
          key={a.id}
          account={a}
          changed={changed}
          removed={removed}
        />
      ))}
      <button className="primary" onClick={connect}>
        <Plus size={18} />
        Google-Konto verbinden
      </button>
    </Dialog>
  );
}
