import { useState, type FormEvent } from "react";
import { Brand, ErrorMessage } from "./Primitives";
import { api, setCsrf, type Session } from "../api";
export function Login({
  onLogin,
  demo,
}: {
  onLogin: (s: Session) => void;
  demo: boolean;
}) {
  const [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const s = await api<Session>("/api/login", {
        method: "POST",
        body: { password },
      });
      setCsrf(s.csrf || "");
      setPassword("");
      onLogin(s);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <div className="login-box">
        <Brand />
        <h1>Willkommen zurück.</h1>
        <p>Deine Kontakte aus allen verbundenen Google-Konten.</p>
        {demo ? (
          <p className="demo-label">
            Demo mit Beispieldaten · Keine Google-Verbindung
          </p>
        ) : null}
        <form onSubmit={submit}>
          <label>
            App-Passwort
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <ErrorMessage>{error}</ErrorMessage>
          <button className="primary" disabled={busy}>
            {busy ? "Anmelden …" : "Anmelden"}
          </button>
        </form>
      </div>
    </main>
  );
}
