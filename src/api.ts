let csrf = "";
export function setCsrf(value: string) {
  csrf = value;
}
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const r = await fetch(path, {
    method: options.method || "GET",
    signal: options.signal,
    credentials: "same-origin",
    headers:
      options.body === undefined
        ? {}
        : { "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok)
    throw new Error(
      data.error || "Die Anfrage ist fehlgeschlagen. Bitte erneut versuchen.",
    );
  return data as T;
}
export type Session = {
  authenticated: boolean;
  csrf?: string;
  googleConfigured?: boolean;
  demo: boolean;
};
