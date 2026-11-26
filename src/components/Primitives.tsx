import { useEffect, useRef, type ReactNode } from "react";
import { ContactRound, X } from "lucide-react";
import type { Account, Person } from "../../shared/types";
import { displayName } from "../../shared/types";
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <ContactRound size={31} strokeWidth={1.6} />
      </span>
      <div>
        <strong>Ray.Land</strong>
        <span>Kontakte</span>
      </div>
    </div>
  );
}
export function Dot({ color }: { color: string }) {
  return (
    <span
      className="dot"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    />
  );
}
export function Avatar({
  person,
  large = false,
}: {
  person: Person;
  large?: boolean;
}) {
  const name = displayName(person);
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
  const palette = ["sage", "lavender", "peach", "blue", "rose"];
  return (
    <span
      aria-hidden="true"
      className={`avatar ${large ? "large" : ""} ${palette[(name.charCodeAt(0) || 0) % palette.length]}`}
    >
      {initials}
    </span>
  );
}
export function AccountLabel({ account }: { account?: Account }) {
  return account ? (
    <span className="account-label">
      <Dot color={account.color} />
      <span>
        {account.name} <span className="muted">· {account.email}</span>
      </span>
    </span>
  ) : null;
}
export function Dialog({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-heading">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" aria-label="Schließen" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function ErrorMessage({ children }: { children?: ReactNode }) {
  return children ? (
    <div className="error" role="alert">
      {children}
    </div>
  ) : null;
}
