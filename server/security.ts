import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function checkPassword(password: string, encoded: string) {
  const [method, salt, hash] = encoded.split(":");
  if (
    method !== "scrypt" ||
    !/^[a-f0-9]{32}$/.test(salt ?? "") ||
    !/^[a-f0-9]{128}$/.test(hash ?? "")
  )
    return false;
  return timingSafeEqual(
    scryptSync(password, salt, 64),
    Buffer.from(hash, "hex"),
  );
}
export function randomToken() {
  return randomBytes(32).toString("base64url");
}
export function digest(s: string) {
  return createHash("sha256").update(s).digest("hex");
}
export function seal(data: unknown, key: Buffer) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key, iv);
  const bytes = Buffer.concat([
    cipher.update(JSON.stringify(data), "utf8"),
    cipher.final(),
  ]);
  return JSON.stringify({
    v: 1,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    data: bytes.toString("base64"),
  });
}
export function unseal<T>(text: string, key: Buffer): T {
  const blob = JSON.parse(text);
  if (blob.v !== 1) throw new Error("Unbekanntes Tresorformat");
  const cipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(blob.iv, "base64"),
  );
  cipher.setAuthTag(Buffer.from(blob.tag, "base64"));
  return JSON.parse(
    Buffer.concat([
      cipher.update(Buffer.from(blob.data, "base64")),
      cipher.final(),
    ]).toString(),
  );
}
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function publicError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const e = error as {
    response?: { status?: number; data?: { error?: string | { status?: string } } };
    code?: string;
  };
  const status = e?.response?.status;
  const detail = e?.response?.data?.error;
  if (typeof detail === "object" && detail.status === "FAILED_PRECONDITION")
    return new ApiError(
      409,
      "Der Kontakt wurde inzwischen geändert. Bitte neu laden und die Änderungen erneut prüfen.",
    );
  if (status === 401 || e?.code === "invalid_grant" || detail === "invalid_grant")
    return new ApiError(401, "Bitte dieses Google-Konto erneut verbinden.");
  if (status === 403)
    return new ApiError(
      403,
      "Google hat den Zugriff verweigert. Bitte People API und Kontaktberechtigung prüfen.",
    );
  if (status === 404)
    return new ApiError(
      404,
      "Der Kontakt ist nicht mehr vorhanden. Bitte aktualisieren.",
    );
  if (status === 429)
    return new ApiError(
      429,
      "Google begrenzt gerade die Anfragen. Bitte später erneut versuchen.",
    );
  return new ApiError(
    502,
    "Die Anfrage konnte nicht abgeschlossen werden. Bitte erneut versuchen.",
  );
}
/** Mutation queues are independent per Google account. */
export class AccountQueue {
  private pending = new Map<string, Promise<unknown>>();
  runMany<T>(ids: string[], work: () => Promise<T>): Promise<T> {
    const ordered = [...new Set(ids)].sort();
    const acquire = (index: number): Promise<T> => index === ordered.length ? work() : this.run(ordered[index], () => acquire(index + 1));
    return acquire(0);
  }
  run<T>(id: string, work: () => Promise<T>): Promise<T> {
    const next = (this.pending.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(work);
    this.pending.set(id, next);
    void next
      .finally(() => {
        if (this.pending.get(id) === next) this.pending.delete(id);
      })
      .catch(() => {});
    return next;
  }
}
