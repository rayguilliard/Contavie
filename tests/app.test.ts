import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { createApp } from "../server/app.ts";
import {
  hashPassword,
  checkPassword,
  seal,
  unseal,
  AccountQueue,
  ApiError,
} from "../server/security.ts";
import { Vault } from "../server/vault.ts";
import { loadConfig } from "../server/config.ts";
import {
  cleanChanges,
  GoogleProvider,
  type ContactsProvider,
} from "../server/provider.ts";
import { OAuth2Client } from "google-auth-library";
import type { Config } from "../server/config.ts";
import type { Person } from "../shared/types.ts";

test("encrypted vault, wrong-key rejection, atomic persistence and no token in public output", () => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-vault-")),
    key = randomBytes(32);
  try {
    const vault = new Vault(dir, key);
    vault.accounts = [
      {
        id: "a",
        name: "A",
        email: "a@example.com",
        color: "#123456",
        tokens: { refresh_token: "sensitive-refresh-token" },
      },
    ];
    vault.save();
    assert.ok(
      !readFileSync(join(dir, "accounts.enc"), "utf8").includes(
        "sensitive-refresh-token",
      ),
    );
    assert.equal(
      new Vault(dir, key).get("a")?.tokens.refresh_token,
      "sensitive-refresh-token",
    );
    assert.ok(
      !JSON.stringify(vault.publicAccounts()).includes("refresh_token"),
    );
    assert.throws(() => new Vault(dir, randomBytes(32)));
    const blob = JSON.parse(seal({ test: 1 }, key));
    blob.data = Buffer.from("tampered").toString("base64");
    assert.throws(() => unseal(JSON.stringify(blob), key));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("password hash and safe config reject insecure deployment and exposed demo", () => {
  const passwordHash = hashPassword("unit-test-password");
  assert.equal(checkPassword("unit-test-password", passwordHash), true);
  assert.equal(checkPassword("wrong", passwordHash), false);
  const env = {
    APP_PASSWORD_HASH: passwordHash,
    ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  assert.throws(() =>
    loadConfig({ ...env, APP_URL: "http://contacts.example.com" }),
  );
  assert.throws(() =>
    loadConfig({
      ...env,
      APP_URL: "https://contacts.example.com",
      DEMO_MODE: "true",
      HOST: "0.0.0.0",
    }),
  );
});
test("writes serialize per account, recover from errors and allow independent accounts", async () => {
  const q = new AccountQueue(),
    order: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const a = q.run("a", async () => {
    order.push("a1");
    await gate;
    throw new Error("expected");
  });
  const b = q.run("a", async () => {
    order.push("a2");
  });
  await q.run("b", async () => {
    order.push("b1");
  });
  assert.deepEqual(order, ["a1", "b1"]);
  release();
  await assert.rejects(a);
  await b;
  assert.deepEqual(order, ["a1", "b1", "a2"]);
});
test("updates only selected fields, preserves additional values and uses source ETag", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-google-")),
    vault = new Vault(dir, randomBytes(32));
  vault.accounts = [
    {
      id: "a",
      email: "a@example.com",
      name: "A",
      color: "#123456",
      tokens: {},
    },
  ];
  const original: Person = {
    resourceName: "people/123",
    etag: "top",
    metadata: { sources: [{ type: "CONTACT", etag: "contact-version" }] },
    names: [{ givenName: "Anna", familyName: "Becker", middleName: "Maria" }],
    emailAddresses: [
      { value: "first@example.com" },
      { value: "second@example.com" },
    ],
    userDefined: [{ key: "Keep", value: "preserved" }],
  };
  const requests: Record<string, any>[] = [];
  t.mock.method(
    OAuth2Client.prototype,
    "request",
    async (options: Record<string, any>) => {
      requests.push(options);
      return { data: structuredClone(original) };
    },
  );
  try {
    const provider = new GoogleProvider(
      vault,
      "id",
      "secret",
      "https://example.com/callback",
    );
    await provider.update("a", "people/123", "contact-version", {
      names: [{ ...original.names![0], givenName: "Anja" }],
    });
    assert.equal(requests[1].params.updatePersonFields, "names");
    assert.equal(requests[1].data.names[0].middleName, "Maria");
    assert.equal(requests[1].data.metadata.sources[0].etag, "contact-version");
    assert.equal(requests[1].data.emailAddresses, undefined);
    assert.equal(requests[1].data.userDefined, undefined);
    await assert.rejects(
      provider.update("a", "people/123", "stale", { names: [] }),
      (e: unknown) => e instanceof ApiError && e.status === 409,
    );
    assert.equal(requests.length, 3, "no PATCH for stale contact");
    await assert.rejects(provider.delete("a", "people/123", "stale"));
    assert.equal(requests.length, 4, "no DELETE for stale contact");
    assert.deepEqual(
      cleanChanges({
        names: [
          { givenName: "A", displayName: "readonly", middleName: "Keep" },
        ],
      }),
      { names: [{ givenName: "A", middleName: "Keep" }] },
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("authenticated API isolates accounts and enforces CSRF, validation, callback state and partial failures", async () => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-api-"));
  const config: Config = {
    appUrl: "http://localhost:3080",
    host: "127.0.0.1",
    port: 3080,
    dataDir: dir,
    key: randomBytes(32),
    passwordHash: hashPassword("unit-test-password"),
    googleClientId: "client",
    googleClientSecret: "secret",
    demo: false,
    production: false,
  };
  const vault = new Vault(dir, config.key);
  vault.accounts = ["a", "b"].map((id) => ({
    id,
    name: id,
    email: `${id}@example.com`,
    color: "#123456",
    tokens: { refresh_token: "private" },
  }));
  const writes: string[] = [];
  const labelWrites: unknown[] = [];
  const provider: ContactsProvider = {
    createLabel: async (id, name) => {
      if (name === "Existing") throw new ApiError(409, "Label existiert bereits.");
      labelWrites.push({ accountId: id, name });
      return { accountId: id, resourceName: "contactGroups/new", name };
    },
    setLabel: async (id, resource, labelResource, assigned, etag) => {
      labelWrites.push({ accountId: id, resource, labelResource, assigned, etag });
      return { resourceName: resource, metadata: { sources: [{ type: "CONTACT", etag: "v2" }] }, memberships: assigned ? [{ contactGroupMembership: { contactGroupResourceName: labelResource } }] : [] };
    },
    listLabels: async (id) => {
      if (id === "b") throw new Error("private label error");
      return [{ accountId: id, resourceName: "contactGroups/shared", name: "Family" }];
    },
    list: async (id) => {
      if (id === "b") throw new Error("secret=should-never-leak");
      return [
        {
          resourceName: "people/same",
          names: [{ givenName: id }],
          metadata: { sources: [{ type: "CONTACT", etag: "v1" }] },
        },
      ];
    },
    create: async (id, c) => {
      writes.push(id);
      return { ...c, resourceName: "people/new" };
    },
    update: async (id, r, _etag, c) => {
      writes.push(id);
      return { ...c, resourceName: r };
    },
    delete: async (id) => {
      writes.push(id);
    },
  };
  const { app } = createApp(config, { vault, provider }),
    server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let cookie = "",
    csrf = "";
  async function call(
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return fetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        Cookie: cookie,
        Origin: config.appUrl,
        ...(body === undefined
          ? {}
          : { "Content-Type": "application/json", "X-CSRF-Token": csrf }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  try {
    assert.equal((await call("/api/accounts")).status, 401);
    assert.equal((await call("/api/labels")).status, 401);
    assert.equal((await call("/healthz")).status, 200);
    assert.equal(
      (await call("/api/login", "POST", { password: "wrong" })).status,
      401,
    );
    const login = await call("/api/login", "POST", {
      password: "unit-test-password",
    });
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie")!.split(";")[0];
    csrf = (await login.json()).csrf;
    assert.ok(login.headers.get("set-cookie")!.includes("HttpOnly"));
    const accounts = await (await call("/api/accounts")).json();
    assert.equal(accounts.length, 2);
    assert.ok(!JSON.stringify(accounts).includes("private"));
    assert.equal(
      (
        await call(
          "/api/accounts/a/contacts",
          "POST",
          { names: [{ givenName: "Test" }] },
          { "X-CSRF-Token": "wrong" },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "/api/accounts/a/contacts",
          "POST",
          { names: [{ givenName: "Test" }] },
          { Origin: "https://evil.example" },
        )
      ).status,
      403,
    );
    assert.equal(
      (await call("/api/accounts/missing/contacts", "POST", { names: [] }))
        .status,
      404,
    );
    assert.equal(
      (await call("/api/accounts/a/contacts", "POST", { arbitraryField: [] }))
        .status,
      400,
    );
    assert.equal(
      (
        await call("/api/accounts/a/contacts", "POST", {
          birthdays: [{ date: { day: 31, month: 2 } }],
        })
      ).status,
      400,
    );
    const created = await call("/api/accounts/b/contacts", "POST", {
      names: [{ givenName: "Test" }],
    });
    assert.equal(created.status, 201);
    assert.equal((await created.json()).accountId, "b");
    assert.deepEqual(writes, ["b"]);
    const labels = await (await call("/api/labels")).json();
    assert.equal(labels.labels.length, 1);
    assert.equal(labels.labels[0].accountId, "a");
    assert.equal(labels.failures[0].accountId, "b");
    assert.ok(!JSON.stringify(labels).includes("private label error"));
    assert.equal((await call("/api/accounts/a/labels", "POST", { name: "Test" }, { "X-CSRF-Token": "wrong" })).status, 403);
    assert.equal((await call("/api/accounts/a/labels", "POST", { name: "Test" }, { Origin: "https://evil.example" })).status, 403);
    assert.equal((await call("/api/accounts/missing/labels", "POST", { name: "Test" })).status, 404);
    for (const body of [{ name: "   " }, { name: "x".repeat(201) }, { name: "Test", accountId: "b" }])
      assert.equal((await call("/api/accounts/a/labels", "POST", body)).status, 400);
    const madeLabel = await call("/api/accounts/b/labels", "POST", { name: "  New Label  " });
    assert.equal(madeLabel.status, 201);
    assert.deepEqual(await madeLabel.json(), { accountId: "b", resourceName: "contactGroups/new", name: "New Label" });
    assert.equal((await call("/api/accounts/a/labels", "POST", { name: "Existing" })).status, 409);
    const memberPath = "/api/accounts/a/contacts/same/labels/new";
    const memberBody = { assigned: true, etag: "v1" };
    assert.equal((await call(memberPath, "POST", memberBody, { "X-CSRF-Token": "wrong" })).status, 403);
    assert.equal((await call(memberPath, "POST", { ...memberBody, assigned: "true" })).status, 400);
    assert.equal((await call(memberPath, "POST", { assigned: true })).status, 400);
    assert.equal((await call("/api/accounts/missing/contacts/same/labels/new", "POST", memberBody)).status, 404);
    assert.equal((await call("/api/accounts/a/contacts/same/labels/%2E%2E%2Fstarred", "POST", memberBody)).status, 400);
    const assigned = await call(memberPath, "POST", memberBody);
    assert.equal(assigned.status, 200);
    assert.equal((await assigned.json()).accountId, "a");
    assert.equal((await call(memberPath, "POST", { assigned: false, etag: "v2" })).status, 200);
    assert.deepEqual(labelWrites, [
      { accountId: "b", name: "New Label" },
      { accountId: "a", resource: "people/same", labelResource: "contactGroups/new", assigned: true, etag: "v1" },
      { accountId: "a", resource: "people/same", labelResource: "contactGroups/new", assigned: false, etag: "v2" },
    ]);
    const contacts = await (await call("/api/contacts")).json();
    assert.equal(contacts.contacts.length, 1);
    assert.equal(contacts.contacts[0].accountId, "a");
    assert.equal(contacts.failures[0].accountId, "b");
    assert.ok(!JSON.stringify(contacts).includes("should-never-leak"));
    const authorization = await (
      await call("/api/oauth/start", "POST", {})
    ).json();
    const url = new URL(authorization.url);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(url.searchParams.get("prompt")!.includes("select_account"));
    assert.ok(url.searchParams.get("nonce"));
    const callback = await call("/oauth/callback?state=wrong&code=anything");
    assert.equal(callback.headers.get("location"), "/?oauth=invalid");
    const denied = await call(
      "/oauth/callback?state=" +
        url.searchParams.get("state") +
        "&error=access_denied",
    );
    assert.equal(denied.headers.get("location"), "/?oauth=cancelled");
    const replay = await call(
      "/oauth/callback?state=" +
        url.searchParams.get("state") +
        "&error=access_denied",
    );
    assert.equal(replay.headers.get("location"), "/?oauth=invalid");
    await call("/api/accounts/a", "DELETE", {});
    assert.equal(vault.get("a"), undefined);
    assert.equal(
      writes.length,
      1,
      "disconnect does not delete Google contacts",
    );
    await call("/api/logout", "POST", {});
    assert.equal((await call("/api/accounts")).status, 401);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(dir, { recursive: true });
  }
});

test("Google pagination reads all pages without mixing account credentials", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-pages-")),
    vault = new Vault(dir, randomBytes(32));
  vault.accounts = ["a", "b"].map((id) => ({
    id,
    email: `${id}@example.com`,
    name: id,
    color: "#123456",
    tokens: { access_token: `token-${id}`, expiry_date: Date.now() + 999999 },
  }));
  const seen: string[] = [];
  t.mock.method(
    OAuth2Client.prototype,
    "request",
    async function (this: OAuth2Client, options: Record<string, any>) {
      const id = this.credentials.access_token!;
      seen.push(`${id}:${options.params.pageToken || "first"}`);
      return {
        data: {
          connections: [
            { resourceName: `people/${options.params.pageToken || "first"}` },
          ],
          nextPageToken: options.params.pageToken ? undefined : "next",
        },
      };
    },
  );
  try {
    const provider = new GoogleProvider(
      vault,
      "id",
      "secret",
      "https://example.com/callback",
    );
    const [a, b] = await Promise.all([provider.list("a"), provider.list("b")]);
    assert.equal(a.length, 2);
    assert.equal(b.length, 2);
    assert.deepEqual(seen.sort(), [
      "token-a:first",
      "token-a:next",
      "token-b:first",
      "token-b:next",
    ]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("OAuth connects multiple accounts, reconnects by Google subject, and rejects missing scope or nonce", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-oauth-"));
  const config: Config = {
    appUrl: "http://localhost:3080",
    host: "127.0.0.1",
    port: 3080,
    dataDir: dir,
    key: randomBytes(32),
    passwordHash: hashPassword("unit-test-password"),
    googleClientId: "client",
    googleClientSecret: "secret",
    demo: false,
    production: false,
  };
  const vault = new Vault(dir, config.key),
    { app } = createApp(config, { vault });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let cookie = "",
    csrf = "",
    nonce = "",
    granted = true,
    badNonce = false,
    subject = "account-a",
    refresh = true;
  t.mock.method(OAuth2Client.prototype, "getToken", async () => ({
    tokens: {
      access_token: "access",
      id_token: "id",
      ...(refresh ? { refresh_token: `refresh-${subject}` } : {}),
    },
  }));
  t.mock.method(OAuth2Client.prototype, "verifyIdToken", async () => ({
    getPayload: () => ({
      sub: subject,
      email: `${subject}@example.com`,
      email_verified: true,
      nonce: badNonce ? "wrong" : nonce,
    }),
  }));
  t.mock.method(OAuth2Client.prototype, "getTokenInfo", async () => ({
    scopes: granted ? ["https://www.googleapis.com/auth/contacts"] : ["openid"],
  }));
  async function link() {
    const start = await fetch(base + "/api/oauth/start", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: config.appUrl,
        "Content-Type": "application/json",
        "X-CSRF-Token": csrf,
      },
      body: "{}",
    });
    const u = new URL((await start.json()).url);
    nonce = u.searchParams.get("nonce")!;
    return fetch(
      base +
        "/oauth/callback?code=mock-code&state=" +
        u.searchParams.get("state"),
      { redirect: "manual", headers: { Cookie: cookie } },
    );
  }
  try {
    const login = await fetch(base + "/api/login", {
      method: "POST",
      headers: { Origin: config.appUrl, "Content-Type": "application/json" },
      body: JSON.stringify({ password: "unit-test-password" }),
    });
    cookie = login.headers.get("set-cookie")!.split(";")[0];
    csrf = (await login.json()).csrf;
    assert.equal((await link()).headers.get("location"), "/?oauth=connected");
    subject = "account-b";
    assert.equal((await link()).headers.get("location"), "/?oauth=connected");
    assert.equal(vault.accounts.length, 2);
    assert.equal(
      vault.get("account-a")?.tokens.refresh_token,
      "refresh-account-a",
    );
    refresh = false;
    assert.equal((await link()).headers.get("location"), "/?oauth=connected");
    assert.equal(vault.accounts.length, 2);
    assert.equal(
      vault.get("account-b")?.tokens.refresh_token,
      "refresh-account-b",
    );
    subject = "account-c";
    granted = false;
    assert.equal((await link()).headers.get("location"), "/?oauth=scope");
    assert.equal(vault.get(subject), undefined);
    granted = true;
    badNonce = true;
    assert.equal((await link()).headers.get("location"), "/?oauth=failed");
    assert.equal(vault.get(subject), undefined);
    assert.equal(new Vault(dir, config.key).accounts.length, 2);
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(dir, { recursive: true });
  }
});

test("Google labels paginate per account, omit system/deleted groups and keep equal resource IDs separate", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-labels-"));
  const vault = new Vault(dir, randomBytes(32));
  vault.accounts = ["a", "b"].map((id) => ({ id, name: id, email: `${id}@example.com`, color: "#123456", tokens: { access_token: id } }));
  const seen: string[] = [];
  t.mock.method(OAuth2Client.prototype, "request", async function(this: OAuth2Client, options: Record<string, any>) {
    assert.equal(options.url, "https://people.googleapis.com/v1/contactGroups");
    assert.equal(options.method, undefined, "labels only use GET");
    seen.push(`${this.credentials.access_token}:${options.params.pageToken || "first"}`);
    return { data: options.params.pageToken ? { contactGroups: [
      { resourceName: "contactGroups/empty", name: "Empty", groupType: "USER_CONTACT_GROUP" },
    ] } : { contactGroups: [
      { resourceName: "contactGroups/shared", name: "Family", groupType: "USER_CONTACT_GROUP" },
      { resourceName: "contactGroups/starred", name: "Starred", groupType: "SYSTEM_CONTACT_GROUP" },
      { resourceName: "contactGroups/deleted", name: "Deleted", groupType: "USER_CONTACT_GROUP", metadata: { deleted: true } },
    ], nextPageToken: "next" } };
  });
  try {
    const provider = new GoogleProvider(vault, "id", "secret", "https://example.com/callback");
    const [a, b] = await Promise.all([provider.listLabels("a"), provider.listLabels("b")]);
    assert.deepEqual(a.map((l) => l.name), ["Empty", "Family"]);
    assert.deepEqual(b.map((l) => l.name), ["Empty", "Family"]);
    assert.deepEqual(seen.sort(), ["a:first", "a:next", "b:first", "b:next"]);
    const { hasLabel, labelKey } = await import("../shared/types.ts");
    const contact = { accountId: "a", person: { resourceName: "people/1", memberships: [{ contactGroupMembership: { contactGroupResourceName: "contactGroups/shared" } }] } };
    assert(hasLabel(contact, a[1]));
    assert(!hasLabel(contact, b[1]));
    assert.notEqual(labelKey(a[1]), labelKey(b[1]));
    assert(!hasLabel({ accountId: "a", person: { resourceName: "people/no-label" } }, a[1]));
  } finally { rmSync(dir, { recursive: true }); }
});

test("Google label creation and single membership deltas preserve other fields, reject stale/system groups and honor partial failures", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "contacts-label-write-")), vault = new Vault(dir, randomBytes(32));
  vault.accounts = ["a", "b"].map((id) => ({ id, name: id, email: `${id}@example.com`, color: "#123456", tokens: { access_token: id } }));
  const people = new Map<string, Person>(["a", "b"].map((id) => [id, {
    resourceName: "people/same", metadata: { sources: [{ type: "CONTACT", etag: "v1" }] },
    names: [{ givenName: id }], userDefined: [{ key: "keep", value: "unchanged" }],
    memberships: ["contactGroups/starred", "contactGroups/other"].map((contactGroupResourceName) => ({ contactGroupMembership: { contactGroupResourceName } })),
  }]));
  const writes: { account: string; url: string; data: any }[] = [];
  let failure: "" | "missing" | "last" = "", counter = 1;
  t.mock.method(OAuth2Client.prototype, "request", async function(this: OAuth2Client, options: Record<string, any>) {
    const id = this.credentials.access_token!;
    assert.ok(id === "a" || id === "b");
    if (options.url.endsWith("/contactGroups") && options.method === "POST") {
      if (options.data.contactGroup.name === "Existing") throw { response: { status: 409 } };
      writes.push({ account: id, url: options.url, data: options.data });
      return { data: { resourceName: "contactGroups/shared", name: options.data.contactGroup.name } };
    }
    if (options.url.endsWith("/members:modify")) {
      assert.equal(options.method, "POST");
      writes.push({ account: id, url: options.url, data: options.data });
      if (failure === "missing") return { data: { notFoundResourceNames: ["people/same"] } };
      if (failure === "last") return { data: { canNotRemoveLastContactGroupResourceNames: ["people/same"] } };
      const person = people.get(id)!;
      const resource = "contactGroups/shared";
      person.memberships = person.memberships!.filter((m) => m.contactGroupMembership?.contactGroupResourceName !== resource);
      if (options.data.resourceNamesToAdd) person.memberships.push({ contactGroupMembership: { contactGroupResourceName: resource } });
      person.metadata = { sources: [{ type: "CONTACT", etag: `v${++counter}` }] };
      return { data: {} };
    }
    if (options.url.includes("/contactGroups/")) return { data: { groupType: options.url.endsWith("/starred") ? "SYSTEM_CONTACT_GROUP" : "USER_CONTACT_GROUP" } };
    assert.equal(options.method, undefined, "no contact PATCH or DELETE for labels");
    assert.ok(options.params.personFields.includes("memberships"));
    return { data: structuredClone(people.get(id)) };
  });
  try {
    const provider = new GoogleProvider(vault, "id", "secret", "https://example.com/callback");
    assert.deepEqual(await provider.createLabel("b", "Friends"), { accountId: "b", resourceName: "contactGroups/shared", name: "Friends" });
    await assert.rejects(provider.createLabel("a", "Existing"), (e: unknown) => e instanceof ApiError && e.status === 409);
    const added = await provider.setLabel("a", "people/same", "contactGroups/shared", true, "v1");
    assert.equal(added.memberships!.length, 3);
    assert.deepEqual(added.userDefined, [{ key: "keep", value: "unchanged" }]);
    assert.equal(people.get("b")!.memberships!.length, 2);
    assert.deepEqual(writes[1].data, { resourceNamesToAdd: ["people/same"] });
    await provider.setLabel("a", "people/same", "contactGroups/shared", true, "v2");
    assert.equal(writes.length, 2, "idempotent assignment does not write");
    const removed = await provider.setLabel("a", "people/same", "contactGroups/shared", false, "v2");
    assert.deepEqual(removed.memberships!.map((m) => m.contactGroupMembership!.contactGroupResourceName), ["contactGroups/starred", "contactGroups/other"]);
    assert.deepEqual(writes[2].data, { resourceNamesToRemove: ["people/same"] });
    assert.deepEqual(removed.userDefined, added.userDefined);
    await assert.rejects(provider.setLabel("a", "people/same", "contactGroups/shared", true, "stale"), (e: unknown) => e instanceof ApiError && e.status === 409);
    await assert.rejects(provider.setLabel("a", "people/same", "contactGroups/starred", false, "v3"), (e: unknown) => e instanceof ApiError && e.status === 400);
    assert.equal(writes.length, 3, "no writes for stale contacts or system groups");
    failure = "missing";
    await assert.rejects(provider.setLabel("b", "people/same", "contactGroups/shared", true, "v1"), (e: unknown) => e instanceof ApiError && e.status === 404);
    failure = "";
    await provider.setLabel("b", "people/same", "contactGroups/shared", true, "v1");
    failure = "last";
    await assert.rejects(provider.setLabel("b", "people/same", "contactGroups/shared", false, "v4"), (e: unknown) => e instanceof ApiError && e.status === 409);
    assert.equal(writes.at(-1)!.account, "b");
  } finally { rmSync(dir, { recursive: true }); }
});
