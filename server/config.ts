import { resolve } from "node:path";
export interface Config {
  appUrl: string;
  host: string;
  port: number;
  dataDir: string;
  key: Buffer;
  passwordHash: string;
  googleClientId: string;
  googleClientSecret: string;
  demo: boolean;
  production: boolean;
}
export function loadConfig(env = process.env): Config {
  const url = new URL(env.APP_URL || "http://localhost:3080");
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error("APP_URL muss eine Basisadresse ohne Pfad sein.");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
    throw new Error("APP_URL benötigt HTTPS (außer localhost).");
  const demo = env.DEMO_MODE === "true";
  const host = env.HOST || "127.0.0.1";
  if (demo && (!loopback || !["127.0.0.1", "::1", "localhost"].includes(host)))
    throw new Error("Demo nur lokal auf Loopback erlaubt.");
  const key = Buffer.from(env.ENCRYPTION_KEY || "", "base64");
  if (key.length !== 32)
    throw new Error(
      "ENCRYPTION_KEY fehlt oder ungültig. Zuerst npm run setup ausführen.",
    );
  if (!/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(env.APP_PASSWORD_HASH || ""))
    throw new Error("APP_PASSWORD_HASH fehlt. Zuerst npm run setup ausführen.");
  const port = Number(env.PORT || "3080");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT ungültig.");
  return {
    appUrl: url.origin,
    host,
    port,
    dataDir: resolve(env.DATA_DIR || "./data"),
    key,
    passwordHash: env.APP_PASSWORD_HASH!,
    googleClientId: env.GOOGLE_CLIENT_ID || "",
    googleClientSecret: env.GOOGLE_CLIENT_SECRET || "",
    demo,
    production: env.NODE_ENV === "production",
  };
}
