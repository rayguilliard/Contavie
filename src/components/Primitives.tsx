import { useEffect, useRef, useState, type ReactNode } from "react";
import { ContactRound, X } from "lucide-react";
import type { Account, Person } from "../../shared/types";
import { contactPhotoSrc, displayName } from "../../shared/types";
export function Brand() {
  return (
    <div className="brand">
      <img
        className="brand-logo"
        src="/brand/contavie-logo.svg"
        alt="Contavie"
        width="644"
        height="175"
      />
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
export function avatarInitials(name: string) {
  return name
    .normalize("NFC")
    .split(/\s+/u)
    .map((part) => part.match(/\p{L}/u)?.[0] || "")
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase("de-DE");
}
export function Avatar({
  person,
  large = false,
  accountId,
}: {
  person: Person;
  large?: boolean;
  accountId?: string;
}) {
  const name = displayName(person);
  const initials = avatarInitials(name);
  const src = accountId ? contactPhotoSrc({ accountId, person }) : "";
  const [failedSource, setFailedSource] = useState("");
  const showPhoto = !!src && src !== failedSource;
  const palette = ["sage", "lavender", "peach", "blue", "rose"];
  return (
    <span
      aria-hidden="true"
      className={`avatar ${large ? "large" : ""} ${palette[(name.charCodeAt(0) || 0) % palette.length]} ${showPhoto ? "has-photo" : ""}`}
    >
      {showPhoto ? <img src={src} alt="" loading={large ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSource(src)} /> : initials || <ContactRound size={large ? 36 : 20} />}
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
