import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { OAuth2Client } from "google-auth-library";
import { createApp } from "../server/app.ts";
import { demoProvider } from "../server/demo.ts";
import { ContactMover, MoveJournal } from "../server/moves.ts";
import { Vault } from "../server/vault.ts";
import { AccountQueue, ApiError, hashPassword } from "../server/security.ts";
import { GoogleProvider } from "../server/provider.ts";
import { transferData, verifyTransfer } from "../server/transfer-data.ts";
import { version, type Person } from "../shared/types.ts";

async function fixture() {
  const vault = new Vault("/unused", randomBytes(32), true), provider = demoProvider(vault);
  const source = "demo-private", target = "demo-work", resource = "people/demo0";
  const newLabel = await provider.createLabel(source, "Verein");
  await provider.setLabel(source, resource, newLabel.resourceName, true, "v1");
  const read = provider.transfer!.read;
  provider.transfer!.read = async (id, r) => {
    const p = await read(id, r);
    if (id === source && r === resource) Object.assign(p, {
      urls: [{ value: "https://example.com", type: "work", formattedType: "Arbeit" }],
      userDefined: [{ key: "Mitgliedsnummer", value: "TEST-42" }],
      events: [{ date: { year: 2000, month: 3, day: 4 }, type: "anniversary" }],
      nicknames: [{ value: "Anni" }],
      emailAddresses: [{ value: "anna@example.com", displayName: "Anna privat", metadata: { primary: true } }],
      photos: [{ url: "https://test.googleusercontent.com/photo", default: false }],
    });
    return p;
  };
  const etag = version(await provider.transfer!.read(source, resource));
  const journal = new MoveJournal("/unused", randomBytes(32), true);
  return { provider, vault, journal, source, target, resource, etag, mover: new ContactMover(provider, journal) };
}

test("move copies extended fields, photo, favorite and labels, verifies before deleting, and is idempotent", async () => {
  const f = await fixture();
  const events: string[] = [], originalCreate = f.provider.transfer!.create, originalPhoto = f.provider.transfer!.photo, originalDelete = f.provider.delete;
  f.provider.transfer!.create = async (...args) => { events.push("copy"); return originalCreate(...args); };
  f.provider.transfer!.photo = async (...args) => { events.push("photo"); return originalPhoto(...args); };
  f.provider.delete = async (...args) => { events.push("delete"); return originalDelete(...args); };
  const result = await f.mover.move(f.source, f.resource, f.target, f.etag);
  assert.equal(result.status, "moved");
  assert.deepEqual(events, ["copy", "photo", "delete"]);
  const p = result.contact!.person;
  assert.deepEqual(p.urls, [{ value: "https://example.com", type: "work" }]);
  assert.deepEqual(p.userDefined, [{ key: "Mitgliedsnummer", value: "TEST-42" }]);
  assert.equal(p.emailAddresses![0].displayName, "Anna privat");
  assert.equal(p.emailAddresses![0].metadata, undefined);
  assert.ok(p.photos?.some((p) => !p.default));
  assert.ok(p.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === "contactGroups/starred"));
  assert.equal((await f.provider.listLabels(f.target)).filter((l) => l.name === "Familie").length, 1);
  const verein = (await f.provider.listLabels(f.target)).find((l) => l.name === "Verein")!;
  assert.ok(p.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === verein.resourceName));
  assert.equal((await f.provider.list(f.source)).length, 3);
  assert.equal((await f.provider.list(f.target)).length, 5);
  assert.equal((await f.mover.move(f.source, f.resource, f.target, f.etag)).status, "moved");
  assert.deepEqual(events, ["copy", "photo", "delete"]);
});

test("uncertain create is recovered after an encrypted-journal restart without another copy", async () => {
  const f = await fixture(), dir = mkdtempSync(join(tmpdir(), "contavie-move-")), key = randomBytes(32);
  try {
    const original = f.provider.transfer!.create;
    let creates = 0;
    f.provider.transfer!.create = async (...args) => { creates++; await original(...args); throw new Error("lost Google reply: private"); };
    const first = await new ContactMover(f.provider, new MoveJournal(dir, key)).move(f.source, f.resource, f.target, f.etag);
    assert.equal(first.status, "pending");
    assert.ok(!first.message.includes("private"));
    assert.equal((await f.provider.list(f.source)).length, 4);
    const encrypted = readFileSync(join(dir, "moves.enc"), "utf8");
    assert.ok(!encrypted.includes("Mitgliedsnummer") && !encrypted.includes("TEST-42"));
    assert.equal(statSync(join(dir, "moves.enc")).mode & 0o777, 0o600);
    assert.throws(() => new MoveJournal(dir, randomBytes(32)));
    const resumed = new ContactMover(f.provider, new MoveJournal(dir, key));
    assert.deepEqual(resumed.pending(f.source, f.resource), { targetAccountId: f.target });
    assert.equal((await resumed.move(f.source, f.resource, f.target, f.etag)).status, "moved");
    assert.equal(creates, 1);
    assert.equal((await f.provider.list(f.target)).length, 5);
    assert.deepEqual(resumed.pending(f.source, f.resource), {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("unconfirmed creation with no visible marker never blindly retries or deletes the source", async () => {
  const f = await fixture(); let creates = 0, deletes = 0;
  f.provider.transfer!.create = async () => { creates++; throw new Error("timeout"); };
  f.provider.delete = async () => { deletes++; };
  assert.equal((await f.mover.move(f.source, f.resource, f.target, f.etag)).status, "pending");
  assert.equal((await f.mover.move(f.source, f.resource, f.target, f.etag)).status, "pending");
  assert.equal(creates, 1); assert.equal(deletes, 0);
  await assert.rejects(f.mover.move(f.source, f.resource, "other", f.etag), (e: unknown) => e instanceof ApiError && e.status === 409);
});

test("missing target data, failed photo, source conflict and changed target all retain source", async (t) => {
  for (const mode of ["missing-data", "photo", "source-conflict", "target-conflict"]) await t.test(mode, async () => {
    const f = await fixture(); let deletes = 0;
    f.provider.delete = async () => { deletes++; };
    const create = f.provider.transfer!.create, read = f.provider.transfer!.read;
    let created = false;
    f.provider.transfer!.create = async (...args) => { const p = await create(...args); created = true; return p; };
    f.provider.transfer!.read = async (id, resource) => {
      const p = await read(id, resource);
      if (id === f.target && mode === "missing-data") delete p.userDefined;
      if (id === f.target && mode === "target-conflict") p.emailAddresses = [{ value: "edited@example.com" }];
      if (id === f.source && created && mode === "source-conflict") p.metadata!.sources![0].etag = "newer";
      return p;
    };
    if (mode === "photo") f.provider.transfer!.photo = async () => { throw new Error("photo unavailable"); };
    const result = await f.mover.move(f.source, f.resource, f.target, f.etag);
    assert.equal(result.status, "pending"); assert.equal(deletes, 0);
    assert.equal((await f.provider.list(f.source)).length, 4);
    assert.equal((await f.provider.list(f.target)).length, 5);
    assert.equal((await f.mover.move(f.source, f.resource, f.target, f.etag)).status, "pending");
    assert.equal((await f.provider.list(f.target)).length, 5);
  });
});

test("lost delete reply completes safely on retry; stale source and same account are rejected before copy", async () => {
  const f = await fixture();
  await assert.rejects(f.mover.move(f.source, f.resource, f.source, f.etag), (e: unknown) => e instanceof ApiError && e.status === 400);
  await assert.rejects(f.mover.move(f.source, f.resource, f.target, "stale"), (e: unknown) => e instanceof ApiError && e.status === 409);
  assert.equal((await f.provider.list(f.target)).length, 4);
  const original = f.provider.delete; let deletes = 0;
  f.provider.delete = async (...args) => { deletes++; await original(...args); throw new Error("lost delete reply"); };
  assert.equal((await f.mover.move(f.source, f.resource, f.target, f.etag)).status, "pending");
  assert.equal((await f.mover.move(f.source, f.resource, f.target, f.etag)).status, "moved");
  assert.equal(deletes, 1);
});

test("opposite account moves and ordinary writes serialize without deadlock", async () => {
  const q = new AccountQueue(), active = new Set<string>(); let count = 0;
  const work = (ids: string[]) => async () => {
    ids.forEach((id) => { assert.ok(!active.has(id)); active.add(id); });
    await new Promise((resolve) => setTimeout(resolve, 5)); count++;
    ids.forEach((id) => active.delete(id));
  };
  await Promise.all([q.runMany(["b", "a"], work(["b", "a"])), q.runMany(["a", "b"], work(["a", "b"])), q.run("b", work(["b"]))]);
  assert.equal(count, 3);
});

test("move API requires login, CSRF, explicit confirmation and a connected different target", async () => {
  const f = await fixture(), dir = mkdtempSync(join(tmpdir(), "contavie-move-api-"));
  const config = { appUrl: "http://localhost:3080", host: "127.0.0.1", port: 3080, dataDir: dir, key: randomBytes(32), passwordHash: hashPassword("demo-test"), googleClientId: "", googleClientSecret: "", demo: false, production: false };
  const { app } = createApp(config, { provider: f.provider, vault: f.vault }), server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let cookie = "", csrf = "";
  const call = (path: string, body?: unknown, token = csrf) => fetch(base + path, { method: body ? "POST" : "GET", headers: { Origin: config.appUrl, Cookie: cookie, "Content-Type": "application/json", "X-CSRF-Token": token }, body: body ? JSON.stringify(body) : undefined });
  const path = `/api/accounts/${f.source}/contacts/demo0/move`, body = { targetAccountId: f.target, etag: f.etag, confirmed: true };
  try {
    assert.equal((await call(path)).status, 401);
    const login = await call("/api/login", { password: "demo-test" });
    cookie = login.headers.get("set-cookie")!.split(";")[0]; csrf = (await login.json()).csrf;
    assert.equal((await call(path, body, "bad")).status, 403);
    assert.equal((await call(path, { ...body, confirmed: false })).status, 400);
    assert.equal((await call(path, { ...body, targetAccountId: "missing" })).status, 404);
    assert.equal((await call(path, { ...body, targetAccountId: f.source })).status, 400);
    assert.equal((await call(path, { ...body, unexpected: true })).status, 400);
    assert.deepEqual(await (await call(path)).json(), {});
    const result = await call(path, body);
    assert.equal(result.status, 200); assert.equal((await result.json()).status, "moved");
    assert.equal((await f.provider.list(f.source)).length, 3);
  } finally { server.close(); await once(server, "close"); rmSync(dir, { recursive: true, force: true }); }
});

test("Google transfer uses extended contact-only mask, raw copy payload, no creation replay, and rejects unsafe photo URLs", async () => {
  const originalFetch = globalThis.fetch;
  const original = OAuth2Client.prototype.request, vault = new Vault("/unused", randomBytes(32), true);
  vault.accounts = ["a", "b"].map((id) => ({ id, name: id, email: `${id}@example.com`, color: "#123456", tokens: { access_token: id } }));
  const calls: Record<string, any>[] = [];
  OAuth2Client.prototype.request = async function (this: OAuth2Client, options: any): Promise<any> {
    calls.push({ ...options, account: this.credentials.access_token });
    if (options.url.endsWith("connections")) return { data: { connections: [{ resourceName: "people/copied", clientData: [{ key: "contavie.move", value: "op" }] }] } };
    return { data: { resourceName: "people/copy" } };
  } as typeof original;
  try {
    const provider = new GoogleProvider(vault, "client", "secret", "http://localhost/callback");
    await provider.transfer.read("a", "people/source");
    assert.equal(calls[0].params.sources, "READ_SOURCE_TYPE_CONTACT");
    assert.ok(calls[0].params.personFields.includes("userDefined") && calls[0].params.personFields.includes("urls"));
    const data = { urls: [{ value: "https://example.com" }], clientData: [{ key: "contavie.move", value: "op" }] };
    await provider.transfer.create("b", data);
    assert.deepEqual(calls[1].data, data); assert.equal(calls[1].retry, false); assert.equal(calls[1].account, "b");
    assert.equal((await provider.transfer.find("b", "op")).length, 1);
    assert.equal((await provider.transfer.find("b", "different")).length, 0);
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    globalThis.fetch = async (url, options) => {
      assert.equal(new URL(String(url)).hostname, "test.googleusercontent.com");
      assert.equal(options?.redirect, "error");
      assert.equal(options?.headers, undefined);
      return new Response(png, { headers: { "content-type": "image/png" } });
    };
    await provider.transfer.photo("b", "people/copy", "https://test.googleusercontent.com/photo");
    const photoCall = calls.find((c) => c.url.endsWith(":updateContactPhoto"))!;
    assert.equal(photoCall.method, "PATCH"); assert.equal(photoCall.data.photoBytes, png.toString("base64"));
    assert.deepEqual(photoCall.data.sources, ["READ_SOURCE_TYPE_CONTACT"]);
    for (const url of ["http://test.googleusercontent.com/a", "https://googleusercontent.com.evil.example/a", "https://127.0.0.1/a", "https://user:pass@test.googleusercontent.com/a"])
      await assert.rejects(provider.transfer.photo("b", "people/copy", url), (e: unknown) => e instanceof ApiError && e.status === 409);
  } finally { OAuth2Client.prototype.request = original; globalThis.fetch = originalFetch; }
});

test("verification tolerates Google formatting and ordering but rejects missing duplicate values", () => {
  const p = { resourceName: "people/a", names: [{ givenName: "Anna", displayName: "Anna" }], phoneNumbers: [{ value: "123", canonicalForm: "+49123", type: "mobile" }], birthdays: [{ date: { year: 0, month: 5, day: 4 } }] } as Person;
  const data = transferData(p);
  const actual = { ...p, birthdays: [{ date: { month: 5, day: 4 } }] };
  verifyTransfer(data, actual);
  assert.throws(() => verifyTransfer({ phoneNumbers: [{ value: "123" }, { value: "123" }] }, actual));
});
