import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OAuth2Client } from "google-auth-library";
import { normalizeProfileUrl, profileHref, profileValues, mergeProfileUrls, validateProfileChanges, whatsappPhones, whatsappLink } from "../shared/profile-links.ts";
import { version, type Person } from "../shared/types.ts";
import { Vault } from "../server/vault.ts";
import { demoProvider } from "../server/demo.ts";
import { GoogleProvider } from "../server/provider.ts";
import { createApp } from "../server/app.ts";
import { ApiError, hashPassword } from "../server/security.ts";
import { transferData, verifyTransfer } from "../server/transfer-data.ts";
const immich = "https://photos.example.com/people/12345678-1234-4234-8234-123456789abc";
const fixture = () => { const vault = new Vault("/unused", randomBytes(32), true); return { vault, provider: demoProvider(vault) }; };

test("profile links validate HTTPS and service destinations and remove social tracking without enabling redirects or script URLs", () => {
  assert.equal(normalizeProfileUrl("immich", immich + "/"), immich);
  assert.equal(normalizeProfileUrl("facebook", "facebook.com/test.person?ref=tracking#bio"), "https://www.facebook.com/test.person");
  assert.equal(normalizeProfileUrl("facebook", "https://m.facebook.com/profile.php?id=123&ref=tracking"), "https://www.facebook.com/profile.php?id=123");
  assert.equal(normalizeProfileUrl("linkedin", "https://de.linkedin.com/in/synthetic?tracking=1"), "https://www.linkedin.com/in/synthetic");
  for (const bad of ["javascript:alert(1)", "data:text/html,test", "http://www.facebook.com/synthetic", "https://u:p@facebook.com/synthetic", "https://facebook.com.evil.example/synthetic", "https://www.facebook.com/l.php?u=https://example.com", "https://facebook.com/groups/123", "https://facebook.com:444/synthetic", "https://facebook.com/a\nb"]) assert.throws(() => normalizeProfileUrl("facebook", bad));
  assert.throws(() => normalizeProfileUrl("linkedin", "https://www.linkedin.com/company/synthetic"));
  assert.throws(() => normalizeProfileUrl("immich", immich + "?token=secret"));
  assert.equal(profileHref("facebook", "javascript:alert(1)"), undefined);
});
test("WhatsApp uses current international phone numbers, deduplicates canonical numbers and never guesses a local country code", () => {
  const person: Person = { resourceName: "people/test", phoneNumbers: [{ value: "0171 1234567", canonicalForm: "+491711234567" }, { value: "+49 (171) 1234567" }, { value: "0044 2012345678" }, { value: "12345" }] };
  const phones = whatsappPhones(person); assert.equal(phones.length, 2); assert.equal(whatsappLink(person), undefined);
  person.urls = [{ value: phones[1].url, type: "contavie:whatsapp" }]; assert.equal(whatsappLink(person), "https://wa.me/442012345678");
  person.phoneNumbers = [{ value: "+491711234567" }]; assert.equal(whatsappLink(person), undefined);
  person.urls = []; assert.equal(whatsappLink(person), "https://wa.me/491711234567");
  assert.throws(() => validateProfileChanges(person, { whatsapp: ["https://wa.me/442012345678"] }));
  assert.throws(() => normalizeProfileUrl("whatsapp", "https://wa.me/491711234567?text=send"));
});
test("profile edits preserve unrelated websites, untouched profile services, contact fields and every supplied removal", () => {
  const person: Person = { resourceName: "people/test", names: [{ givenName: "Synthetic" }], urls: [{ value: "https://example.com/work", type: "work", metadata: { primary: true } }, { value: "https://www.facebook.com/old" }, { value: immich, type: "contavie:immich" }, { value: "https://www.linkedin.com/in/keep", type: "contavie:linkedin" }] };
  const before = structuredClone(person), urls = mergeProfileUrls(person, { facebook: ["https://facebook.com/new?tracking=1"], immich: [] });
  assert.deepEqual(person, before);
  assert.deepEqual(urls, [{ value: "https://example.com/work", type: "work" }, { value: "https://www.linkedin.com/in/keep", type: "contavie:linkedin" }, { value: "https://www.facebook.com/new", type: "contavie:facebook" }]);
  assert.deepEqual(profileValues({ ...person, urls }).immich, []);
  assert.throws(() => mergeProfileUrls(person, { immich: Array(11).fill(immich) }));
});
test("Google profile writes check current ETags and patch URLs only, preserve websites and reject unconfirmed responses", async () => {
  const { vault } = fixture(), original = OAuth2Client.prototype.request, calls: any[] = [];
  let current: Person = { resourceName: "people/same", metadata: { sources: [{ type: "CONTACT", etag: "one" }] }, names: [{ givenName: "Synthetic" }], urls: [{ value: "https://example.com/keep", type: "work" }], phoneNumbers: [{ value: "+491711234567" }] };
  OAuth2Client.prototype.request = async function(options: any): Promise<any> { calls.push(options); if (options.method === "PATCH") { assert.equal(options.params.updatePersonFields, "urls"); assert.deepEqual(Object.keys(options.data).sort(), ["etag", "metadata", "resourceName", "urls"]); current = { ...current, urls: options.data.urls, metadata: { sources: [{ type: "CONTACT", etag: "two" }] } }; } return { data: structuredClone(current) }; } as typeof original;
  try {
    const provider = new GoogleProvider(vault, "client", "secret", "http://localhost/callback");
    await assert.rejects(provider.updateProfileLinks("demo-private", current.resourceName, "stale", { immich: [immich] }), (e: unknown) => e instanceof ApiError && e.status === 409);
    assert.equal(calls.filter((c) => c.method === "PATCH").length, 0);
    const updated = await provider.updateProfileLinks("demo-private", current.resourceName, "one", { immich: [immich] });
    assert.equal(updated.urls?.length, 2); assert.equal(updated.names?.[0].givenName, "Synthetic"); assert.equal(updated.phoneNumbers?.[0].value, "+491711234567");
    await provider.updateProfileLinks("demo-private", current.resourceName, "two", { immich: [immich] }); assert.equal(calls.filter((c) => c.method === "PATCH").length, 1);
    OAuth2Client.prototype.request = async function(): Promise<any> { return { data: structuredClone(current) }; } as typeof original;
    await assert.rejects(provider.updateProfileLinks("demo-private", current.resourceName, "two", { immich: [] }), (e: unknown) => e instanceof ApiError && e.status === 502);
  } finally { OAuth2Client.prototype.request = original; }
});
test("profile URLs remain in cross-account transfer payloads and verification catches a lost association", () => {
  const person: Person = { resourceName: "people/source", urls: [{ value: immich, type: "contavie:immich" }, { value: "https://www.facebook.com/synthetic", type: "contavie:facebook" }] };
  const payload = transferData(person); assert.deepEqual(payload.urls, person.urls);
  verifyTransfer(payload, { resourceName: "people/target", urls: person.urls });
  assert.throws(() => verifyTransfer(payload, { resourceName: "people/target", urls: [] }));
});
test("profile HTTP API enforces login, CSRF, account identity, strict schemas and ETags while retaining other account and contact data", async () => {
  const dir = mkdtempSync(join(tmpdir(), "profiles-api-")), { vault, provider } = fixture();
  const config = { appUrl: "http://localhost:3080", host: "127.0.0.1", port: 3080, dataDir: dir, key: randomBytes(32), passwordHash: hashPassword("test-password"), googleClientId: "", googleClientSecret: "", demo: false, production: false };
  const { app } = createApp(config, { vault, provider }), server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as any).port}`; let cookie = "", csrf = "";
  const request = (path: string, method = "PATCH", body?: unknown, extra: Record<string, string> = {}) => fetch(base + path, { method, headers: { Origin: config.appUrl, Cookie: cookie, ...(body ? { "Content-Type": "application/json", "X-CSRF-Token": csrf } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  try {
    const before = (await provider.list("demo-private"))[0], other = await provider.list("demo-work"), path = `/api/accounts/demo-private/contacts/${before.resourceName.slice(7)}/profile-links`, body = { etag: version(before), changes: { immich: [immich] } };
    assert.equal((await request(path, "PATCH", body)).status, 403);
    const login = await request("/api/login", "POST", { password: "test-password" }); cookie = login.headers.get("set-cookie")!.split(";")[0]; csrf = (await login.json()).csrf;
    assert.equal((await request(path, "PATCH", body, { "X-CSRF-Token": "" })).status, 403);
    assert.equal((await request(path, "PATCH", { ...body, changes: { unknown: [] } })).status, 400);
    assert.equal((await request(path, "PATCH", { ...body, changes: {} })).status, 400);
    assert.equal((await request(path, "PATCH", { ...body, etag: "stale" })).status, 409);
    assert.equal((await request(path, "PATCH", { ...body, changes: { facebook: ["javascript:alert(1)"] } })).status, 400);
    assert.equal((await request(path.replace("demo-private", "demo-work"), "PATCH", body)).status, 404);
    const write = await request(path, "PATCH", body); assert.equal(write.status, 200); const updated = (await write.json()).person;
    assert.deepEqual(updated.names, before.names); assert.deepEqual(updated.phoneNumbers, before.phoneNumbers); assert.deepEqual(updated.memberships, before.memberships);
    assert.equal(profileValues(updated).immich[0], immich); assert.deepEqual(await provider.list("demo-work"), other);
    const remove = await request(path, "PATCH", { etag: version(updated), changes: { immich: [] } }); assert.equal(remove.status, 200); assert.deepEqual(profileValues((await remove.json()).person).immich, []);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); rmSync(dir, { recursive: true, force: true }); }
});
