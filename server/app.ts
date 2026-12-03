import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { OAuth2Client, CodeChallengeMethod } from "google-auth-library";
import { z } from "zod";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import type { Config } from "./config.ts";
import { Vault, type StoredAccount } from "./vault.ts";
import {
  AccountQueue,
  ApiError,
  checkPassword,
  digest,
  publicError,
  randomToken,
} from "./security.ts";
import { GoogleProvider, type ContactsProvider } from "./provider.ts";
import { decodePhotoUpload } from "./photos.ts";
import { updateBulkLabel } from "./bulk-labels.ts";
import { BatchMover, BatchStore } from "./batches.ts";
import { ContactMover, MoveJournal } from "./moves.ts";
import type { Changes } from "../shared/types.ts";

const contactFields = z
  .object({
    names: z
      .array(
        z
          .object({
            givenName: z.string().max(1000).optional(),
            familyName: z.string().max(1000).optional(),
          })
          .passthrough(),
      )
      .max(1)
      .optional(),
    emailAddresses: z
      .array(
        z
          .object({
            value: z.string().max(1000),
            type: z.string().max(100).optional(),
          })
          .passthrough(),
      )
      .max(100)
      .optional(),
    phoneNumbers: z
      .array(
        z
          .object({
            value: z.string().max(1000),
            type: z.string().max(100).optional(),
          })
          .passthrough(),
      )
      .max(100)
      .optional(),
    addresses: z
      .array(
        z
          .object({
            streetAddress: z.string().max(5000).optional(),
            city: z.string().max(1000).optional(),
            postalCode: z.string().max(100).optional(),
            region: z.string().max(1000).optional(),
            country: z.string().max(1000).optional(),
            type: z.string().max(100).optional(),
          })
          .passthrough(),
      )
      .max(100)
      .optional(),
    birthdays: z
      .array(
        z
          .object({
            date: z
              .object({
                day: z.number().int().min(1).max(31).optional(),
                month: z.number().int().min(1).max(12).optional(),
                year: z.number().int().min(1).max(9999).optional(),
              })
              .refine((d) => {
                if (!!d.day !== !!d.month) return false;
                if (!d.day || !d.month) return true;
                const date = new Date(0);
                date.setUTCFullYear(d.year || 2000, d.month - 1, d.day);
                return (
                  date.getUTCMonth() === d.month - 1 &&
                  date.getUTCDate() === d.day
                );
              })
              .optional(),
            text: z.string().max(1000).optional(),
          })
          .passthrough(),
      )
      .max(1)
      .optional(),
    biographies: z
      .array(
        z
          .object({
            value: z.string().max(50000),
            contentType: z.string().optional(),
          })
          .passthrough(),
      )
      .max(1)
      .optional(),
    organizations: z
      .array(
        z
          .object({
            name: z.string().max(1000).optional(),
            title: z.string().max(1000).optional(),
          })
          .passthrough(),
      )
      .max(100)
      .optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Keine Änderungen");
const resourceId = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);
type Session = { csrf: string; expires: number };
type Pending = {
  session: string;
  verifier: string;
  nonce: string;
  expires: number;
};
const colors = [
  "#27705b",
  "#377cc6",
  "#995c9c",
  "#b57536",
  "#537f95",
  "#817535",
];

export function createApp(
  config: Config,
  overrides: { provider?: ContactsProvider; vault?: Vault } = {},
) {
  const app = express(),
    vault = overrides.vault || new Vault(config.dataDir, config.key, config.demo);
  const provider =
    overrides.provider ||
    new GoogleProvider(
      vault,
      config.googleClientId,
      config.googleClientSecret,
      `${config.appUrl}/oauth/callback`,
    );
  const mover = new ContactMover(provider, new MoveJournal(config.dataDir, config.key, config.demo));
  const sessions = new Map<string, Session>(),
    pending = new Map<string, Pending>(),
    queue = new AccountQueue();
  const batches = new BatchMover(new BatchStore(config.dataDir, config.key, config.demo), provider, mover, queue, (id) => !!vault.get(id));
  const secure = config.appUrl.startsWith("https:");
  const cookieName = secure ? "__Host-rayland" : "rayland";
  const oauth = () =>
    new OAuth2Client(
      config.googleClientId,
      config.googleClientSecret,
      `${config.appUrl}/oauth/callback`,
    );
  const configured = Boolean(
    config.googleClientId && config.googleClientSecret,
  );
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            ...(config.production ? [] : ["'unsafe-inline'"]),
          ],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: [
            "'self'",
            ...(config.production
              ? []
              : ["ws://localhost:*", "ws://127.0.0.1:*"]),
          ],
          formAction: ["'self'"],
          upgradeInsecureRequests: secure ? [] : null,
        },
      },
      strictTransportSecurity: secure ? undefined : false,
    }),
  );
  app.get("/healthz", (_req, res) => res.json({ status: "ok" }));
  app.use("/api/accounts/:id/contacts/:contactId/photo", express.json({ limit: "3mb" }));
  app.use(express.json({ limit: "256kb" }));
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/oauth/"))
      res.set("Cache-Control", "no-store");
    for (const [id, s] of sessions)
      if (s.expires < Date.now()) sessions.delete(id);
    for (const [id, s] of pending)
      if (s.expires < Date.now()) pending.delete(id);
    const cookie = req.headers.cookie
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${cookieName}=`))
      ?.slice(cookieName.length + 1);
    const key =
      cookie && /^[a-zA-Z0-9_-]{43}$/.test(cookie) ? digest(cookie) : "";
    res.locals.sessionKey = key;
    res.locals.session = sessions.get(key);
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      if (req.headers.origin !== config.appUrl || !req.is("application/json"))
        return next(
          new ApiError(403, "Anfrage abgewiesen. Bitte die Seite neu laden."),
        );
      if (
        req.path !== "/api/login" &&
        (!res.locals.session ||
          req.headers["x-csrf-token"] !== res.locals.session.csrf)
      )
        return next(new ApiError(403, "Sitzung ungültig. Bitte neu anmelden."));
    }
    next();
  });
  app.get("/api/session", (_req, res) => {
    const s = res.locals.session as Session | undefined;
    res.json({
      authenticated: !!s,
      csrf: s?.csrf,
      googleConfigured: s ? configured : undefined,
      demo: config.demo,
    });
  });
  app.post(
    "/api/login",
    rateLimit({
      windowMs: 15 * 60_000,
      limit: 10,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: {
        error:
          "Zu viele Anmeldeversuche. Bitte in 15 Minuten erneut versuchen.",
      },
    }),
    (req, res) => {
      const password = z.string().max(1000).parse(req.body?.password);
      if (!checkPassword(password, config.passwordHash))
        throw new ApiError(401, "Das Passwort ist nicht richtig.");
      sessions.delete(res.locals.sessionKey);
      const token = randomToken(),
        s = { csrf: randomToken(), expires: Date.now() + 12 * 60 * 60_000 };
      sessions.set(digest(token), s);
      res.cookie(cookieName, token, {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
        maxAge: 12 * 60 * 60_000,
      });
      res.json({
        authenticated: true,
        csrf: s.csrf,
        googleConfigured: configured,
        demo: config.demo,
      });
    },
  );
  app.use(["/api", "/oauth"], (_req, res, next) => {
    if (!res.locals.session) return next(new ApiError(401, "Bitte anmelden."));
    next();
  });
  app.post("/api/logout", (_req, res) => {
    sessions.delete(res.locals.sessionKey);
    res.clearCookie(cookieName, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
    });
    res.json({ ok: true });
  });
  app.get("/api/accounts", (_req, res) => res.json(vault.publicAccounts()));
  app.patch("/api/accounts/:id", (req, res) => {
    const a = vault.get(resourceId.parse(req.params.id));
    if (!a) throw new ApiError(404, "Konto nicht gefunden.");
    a.name = z.string().trim().min(1).max(80).parse(req.body?.name);
    vault.save();
    res.json(vault.publicAccounts());
  });
  app.delete("/api/accounts/:id", async (req, res) => {
    const id = resourceId.parse(req.params.id);
    await queue.run(id, async () => {
      if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
      vault.accounts = vault.accounts.filter((a) => a.id !== id);
      vault.save();
    });
    // Disconnect removes the local grant only; revoking Google's project-wide
    // grant could also affect a subsequent re-link in another session.
    res.json({ ok: true });
  });
  app.post("/api/oauth/start", async (_req, res) => {
    if (config.demo)
      throw new ApiError(
        400,
        "Google-Verbindungen sind im Demo-Modus deaktiviert.",
      );
    if (!configured)
      throw new ApiError(
        503,
        "Die Google-Anbindung ist noch nicht konfiguriert. Siehe Einrichtungsanleitung.",
      );
    const state = randomToken(),
      verifier = randomToken(),
      nonce = randomToken();
    pending.set(digest(state), {
      session: res.locals.sessionKey,
      verifier,
      nonce,
      expires: Date.now() + 10 * 60_000,
    });
    const url = oauth().generateAuthUrl({
      access_type: "offline",
      prompt: "consent select_account",
      scope: [
        "openid",
        "email",
        "profile",
        "https://www.googleapis.com/auth/contacts",
      ],
      state,
      nonce,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: CodeChallengeMethod.S256,
    });
    res.json({ url });
  });
  app.get("/oauth/callback", async (req, res) => {
    const key =
      typeof req.query.state === "string" ? digest(req.query.state) : "";
    const transaction = pending.get(key);
    pending.delete(key);
    if (
      !transaction ||
      transaction.expires < Date.now() ||
      transaction.session !== res.locals.sessionKey
    )
      return res.redirect("/?oauth=invalid");
    if (req.query.error) return res.redirect("/?oauth=cancelled");
    if (typeof req.query.code !== "string")
      return res.redirect("/?oauth=failed");
    try {
      const client = oauth();
      const { tokens } = await client.getToken({
        code: req.query.code,
        codeVerifier: transaction.verifier,
      });
      if (!tokens.id_token) throw new Error("Missing identity");
      const ticket = await client.verifyIdToken({
        idToken: tokens.id_token,
        audience: config.googleClientId,
      });
      const identity = ticket.getPayload();
      if (
        !identity?.sub ||
        !identity.email ||
        !identity.email_verified ||
        identity.nonce !== transaction.nonce
      )
        throw new Error("Identity rejected");
      client.setCredentials(tokens);
      const grant = await client.getTokenInfo(tokens.access_token!);
      if (!grant.scopes.includes("https://www.googleapis.com/auth/contacts"))
        return res.redirect("/?oauth=scope");
      await queue.run(identity.sub, async () => {
        const old = vault.get(identity.sub);
        if (!tokens.refresh_token && !old?.tokens.refresh_token)
          throw new Error("Missing refresh token");
        const account: StoredAccount = {
          id: identity.sub,
          email: identity.email!,
          name: old?.name || identity.name || identity.email!,
          color: old?.color || colors[vault.accounts.length % colors.length],
          tokens: {
            ...old?.tokens,
            ...tokens,
            refresh_token: tokens.refresh_token || old?.tokens.refresh_token,
          },
        };
        vault.accounts = [
          ...vault.accounts.filter((a) => a.id !== account.id),
          account,
        ];
        vault.save();
      });
      res.redirect("/?oauth=connected");
    } catch {
      res.redirect("/?oauth=failed");
    }
  });
  app.get("/api/labels", async (_req, res) => {
    const result = await Promise.all(vault.accounts.map(async ({ id }) => {
      try {
        return { labels: await provider.listLabels(id), failures: [] };
      } catch {
        return { labels: [], failures: [{ accountId: id, message: "Labels konnten nicht geladen werden. Bitte aktualisieren." }] };
      }
    }));
    res.json({ labels: result.flatMap((r) => r.labels), failures: result.flatMap((r) => r.failures) });
  });
  app.post("/api/accounts/:id/labels", async (req, res) => {
    const id = resourceId.parse(req.params.id);
    const { name } = z.object({ name: z.string().trim().min(1).max(200) }).strict().parse(req.body);
    if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    const label = await queue.run(id, () => provider.createLabel(id, name));
    res.status(201).json(label);
  });
  app.delete("/api/accounts/:id/labels/:labelId", async (req, res) => {
    const id = resourceId.parse(req.params.id), label = resourceId.parse(req.params.labelId);
    z.object({ confirmed: z.literal(true) }).strict().parse(req.body);
    await queue.run(id, async () => {
      if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
      if (!provider.deleteEmptyLabel) throw new ApiError(503, "Label-Löschen ist derzeit nicht verfügbar.");
      await provider.deleteEmptyLabel(id, `contactGroups/${label}`);
    });
    res.json({ deleted: true });
  });
  app.post("/api/accounts/:id/contacts/:contactId/labels/:labelId", async (req, res) => {
    const id = resourceId.parse(req.params.id), contact = resourceId.parse(req.params.contactId), label = resourceId.parse(req.params.labelId);
    const body = z.object({ assigned: z.boolean(), etag: z.string().min(1).max(1000) }).strict().parse(req.body);
    if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    const person = await queue.run(id, () => provider.setLabel(id, `people/${contact}`, `contactGroups/${label}`, body.assigned, body.etag));
    res.json({ accountId: id, person });
  });
  app.get("/api/contacts", async (req, res) => {
    const ids =
      typeof req.query.accountId === "string"
        ? [resourceId.parse(req.query.accountId)]
        : vault.accounts.map((a) => a.id);
    const result = await Promise.all(
      ids.map(async (accountId) => {
        if (!vault.get(accountId))
          throw new ApiError(404, "Konto nicht gefunden.");
        try {
          return { accountId, people: await provider.list(accountId) };
        } catch (e) {
          return { accountId, error: publicError(e).message };
        }
      }),
    );
    res.json({
      contacts: result.flatMap((r) =>
        (r.people || []).map((person) => ({ accountId: r.accountId, person })),
      ),
      failures: result
        .filter((r) => r.error)
        .map((r) => ({ accountId: r.accountId, message: r.error })),
    });
  });
  app.post("/api/accounts/:id/contacts", async (req, res) => {
    const id = resourceId.parse(req.params.id),
      changes = contactFields.parse(req.body) as Changes;
    if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    const person = await queue.run(id, () => provider.create(id, changes));
    res.status(201).json({ accountId: id, person });
  });
  app.post("/api/accounts/:id/contacts/labels", async (req, res) => {
    const id = resourceId.parse(req.params.id);
    const body = z.object({
      labelResourceName: z.string().regex(/^contactGroups\/[a-zA-Z0-9_-]{1,200}$/), confirmed: z.literal(true), assigned: z.boolean().default(true),
      contacts: z.array(z.object({ resourceName: z.string().regex(/^people\/[a-zA-Z0-9_-]{1,200}$/), etag: z.string().min(1).max(1000) }).strict()).min(1).max(2000),
    }).strict().parse(req.body);
    const result = await queue.run(id, async () => {
      if (!vault.get(id)) throw new ApiError(404, "Google-Konto nicht verbunden.");
      return updateBulkLabel(provider, id, body.labelResourceName, body.contacts, body.assigned);
    });
    res.json({ results: result });
  });
  app.get("/api/move-batches", (_req, res) => res.json(batches.list()));
  app.post("/api/move-batches", async (req, res) => {
    const body = z.object({
      requestId: z.string().uuid(), targetAccountId: resourceId, confirmed: z.literal(true),
      contacts: z.array(z.object({ accountId: resourceId, resourceName: z.string().regex(/^people\/[a-zA-Z0-9_-]{1,200}$/), etag: z.string().min(1).max(1000) }).strict()).min(1).max(2000),
      label: z.object({ accountId: resourceId, resourceName: z.string().regex(/^contactGroups\/[a-zA-Z0-9_-]{1,200}$/), name: z.string().min(1).max(200) }).strict().optional(),
    }).strict().parse(req.body);
    res.status(202).json(await batches.create(body));
  });
  app.post("/api/move-batches/:id/:action", (req, res) => {
    const id = z.string().uuid().parse(req.params.id), action = z.enum(["pause", "resume", "cancel"]).parse(req.params.action);
    z.object({}).strict().parse(req.body);
    res.json(action === "pause" ? batches.pause(id) : action === "cancel" ? batches.cancel(id) : batches.resume(id));
  });
  app.get("/api/accounts/:id/contacts/:contactId/move", (req, res) => {
    const id = resourceId.parse(req.params.id), contact = resourceId.parse(req.params.contactId);
    if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    res.json(mover.pending(id, `people/${contact}`));
  });
  app.post("/api/accounts/:id/contacts/:contactId/move", async (req, res) => {
    const id = resourceId.parse(req.params.id), contact = resourceId.parse(req.params.contactId);
    const body = z.object({ targetAccountId: resourceId, etag: z.string().min(1).max(1000), confirmed: z.literal(true) }).strict().parse(req.body);
    if (!vault.get(id) || !vault.get(body.targetAccountId)) throw new ApiError(404, "Ursprungs- oder Zielkonto ist nicht verbunden.");
    const result = await queue.runMany([id, body.targetAccountId], async () => {
      if (!vault.get(id) || !vault.get(body.targetAccountId)) throw new ApiError(404, "Ursprungs- oder Zielkonto ist nicht verbunden.");
      return mover.move(id, `people/${contact}`, body.targetAccountId, body.etag);
    });
    res.json(result);
  });
  app.patch("/api/accounts/:id/contacts/:contactId/profile-links", async (req, res) => {
    const id = resourceId.parse(req.params.id), contact = resourceId.parse(req.params.contactId);
    const links = z.array(z.string().min(1).max(2048)).max(10);
    const body = z.object({ etag: z.string().min(1).max(1000), changes: z.object({ immich: links.optional(), facebook: links.optional(), linkedin: links.optional(), whatsapp: links.max(1).optional() }).strict().refine((value) => Object.keys(value).length > 0, "Keine Änderungen") }).strict().parse(req.body);
    const person = await queue.run(id, async () => {
      if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
      if (!provider.updateProfileLinks) throw new ApiError(503, "Profilverknüpfungen sind derzeit nicht verfügbar.");
      return provider.updateProfileLinks(id, `people/${contact}`, body.etag, body.changes);
    });
    res.json({ accountId: id, person });
  });
  app.get("/api/accounts/:id/contacts/:contactId/photo", async (req, res) => {
    const id = resourceId.parse(req.params.id), contact = resourceId.parse(req.params.contactId);
    if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    if (!provider.readPhoto) throw new ApiError(503, "Kontaktfotos sind derzeit nicht verfügbar.");
    const photo = await provider.readPhoto(id, `people/${contact}`);
    res.set({ "Content-Type": photo.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }).send(photo.bytes);
  });
  app.put("/api/accounts/:id/contacts/:contactId/photo", async (req, res) => {
    const id = resourceId.parse(req.params.id), contact = resourceId.parse(req.params.contactId);
    const body = z.object({ etag: z.string().min(1).max(1000), photoBytes: z.string().min(1).max(2796204) }).strict().parse(req.body);
    const bytes = decodePhotoUpload(body.photoBytes);
    const person = await queue.run(id, async () => {
      if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
      if (!provider.updatePhoto) throw new ApiError(503, "Fotobearbeitung ist derzeit nicht verfügbar.");
      return provider.updatePhoto(id, `people/${contact}`, body.etag, bytes);
    });
    res.json({ accountId: id, person });
  });
  app.delete("/api/accounts/:id/contacts/:contactId/photo", async (req, res) => {
    const id = resourceId.parse(req.params.id), contact = resourceId.parse(req.params.contactId);
    const body = z.object({ etag: z.string().min(1).max(1000), confirmed: z.literal(true) }).strict().parse(req.body);
    const person = await queue.run(id, async () => {
      if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
      if (!provider.updatePhoto) throw new ApiError(503, "Fotobearbeitung ist derzeit nicht verfügbar.");
      return provider.updatePhoto(id, `people/${contact}`, body.etag, null);
    });
    res.json({ accountId: id, person });
  });
  app.patch("/api/accounts/:id/contacts/:contactId", async (req, res) => {
    const id = resourceId.parse(req.params.id),
      contact = resourceId.parse(req.params.contactId);
    const body = z
      .object({ etag: z.string().min(1).max(1000), changes: contactFields })
      .strict()
      .parse(req.body);
    if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    const person = await queue.run(id, () =>
      provider.update(
        id,
        `people/${contact}`,
        body.etag,
        body.changes as Changes,
      ),
    );
    res.json({ accountId: id, person });
  });
  app.delete("/api/accounts/:id/contacts/:contactId", async (req, res) => {
    const id = resourceId.parse(req.params.id),
      contact = resourceId.parse(req.params.contactId),
      etag = z.string().min(1).max(1000).parse(req.body?.etag);
    if (!vault.get(id)) throw new ApiError(404, "Konto nicht gefunden.");
    await queue.run(id, () => provider.delete(id, `people/${contact}`, etag));
    res.json({ ok: true });
  });
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "Nicht gefunden." }),
  );
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (
        err instanceof z.ZodError ||
        (err as { type?: string })?.type === "entity.parse.failed"
      )
        return res.status(400).json({ error: "Bitte die Eingaben prüfen." });
      if ((err as { type?: string })?.type === "entity.too.large")
        return res.status(413).json({ error: "Die Eingabe ist zu groß." });
      const e = publicError(err);
      res.status(e.status).json({ error: e.message });
    },
  );
  if (config.production) {
    app.use(express.static(resolve("dist"), { index: false }));
    app.get("/{*path}", (_req, res) =>
      res.sendFile(resolve("dist/index.html")),
    );
  }
  return { app, vault, provider };
}
