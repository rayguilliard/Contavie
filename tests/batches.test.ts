import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { BatchMover, BatchStore } from "../server/batches.ts";
import { ContactMover, MoveJournal } from "../server/moves.ts";
import { demoProvider } from "../server/demo.ts";
import { Vault } from "../server/vault.ts";
import { AccountQueue, ApiError, hashPassword } from "../server/security.ts";
import { createApp } from "../server/app.ts";
import { version, type BatchRequest } from "../shared/types.ts";
async function fixture(dir = "/unused", key = randomBytes(32)) {
  const vault = new Vault("/unused", key, true), provider = demoProvider(vault), queue = new AccountQueue();
  const source = "demo-private", target = "demo-work";
  const store = new BatchStore(dir, key, dir === "/unused");
  const mover = new ContactMover(provider, new MoveJournal(dir, key, dir === "/unused"));
  const batches = new BatchMover(store, provider, mover, queue, (id) => !!vault.get(id));
  const people = await provider.list(source);
  const request: BatchRequest = { requestId: randomUUID(), targetAccountId: target, contacts: people.map((p) => ({ accountId: source, resourceName: p.resourceName, etag: version(p) })), confirmed: true };
  return { vault, provider, queue, source, target, key, store, mover, batches, request };
}
test("batch moves exact selection, serializes writes, preserves labels, and repeated confirmation cannot duplicate copies", async () => {
  const f = await fixture();
  const request = { ...f.request, contacts: f.request.contacts.slice(0, 2) };
  await Promise.all([f.batches.create(request), f.batches.create(request)]);
  await f.batches.idle();
  const batch = f.batches.list()[0];
  assert.equal(batch.status, "done"); assert.equal(batch.items.length, 2); assert.ok(batch.items.every((i) => i.status === "moved"));
  assert.equal((await f.provider.list(f.source)).length, 2); assert.equal((await f.provider.list(f.target)).length, 6);
  await f.batches.create(request); await f.batches.idle();
  assert.equal((await f.provider.list(f.target)).length, 6);
  await assert.rejects(f.batches.create({ ...request, targetAccountId: f.source }), (e: unknown) => e instanceof ApiError && e.status === 409);
});
test("whole-label move validates complete membership and stale versions before any writes", async () => {
  const f = await fixture(), label = { accountId: f.source, resourceName: "contactGroups/family", name: "Familie" };
  await assert.rejects(f.batches.create({ ...f.request, contacts: f.request.contacts.slice(0, 1), label }), /Labels haben sich geändert/);
  await assert.rejects(f.batches.create({ ...f.request, contacts: f.request.contacts.map((c, i) => i ? c : { ...c, etag: "stale" }), label }), /geändert oder entfernt/);
  assert.equal((await f.provider.list(f.target)).length, 4);
  await f.batches.create({ ...f.request, label }); await f.batches.idle();
  assert.equal((await f.provider.list(f.source)).length, 0); assert.equal((await f.provider.list(f.target)).length, 8);
  assert.equal((await f.provider.listLabels(f.source)).filter((l) => l.name === "Familie").length, 1);
  assert.equal((await f.provider.listLabels(f.target)).filter((l) => l.name === "Familie").length, 1);
});
test("uncertain Google reply pauses at the failing item; resume uses the existing copy and skips completed contacts", async () => {
  const f = await fixture(), create = f.provider.transfer!.create;
  let creates = 0;
  f.provider.transfer!.create = async (...args) => { creates++; const p = await create(...args); if (creates === 2) throw new Error("lost reply; private details"); return p; };
  await f.batches.create(f.request); await f.batches.idle();
  let batch = f.batches.list()[0];
  assert.equal(batch.status, "paused"); assert.deepEqual(batch.items.map((i) => i.status), ["moved", "blocked", "pending", "pending"]);
  assert.ok(!JSON.stringify(batch).includes("private details"));
  f.batches.resume(batch.id); await f.batches.idle(); batch = f.batches.list()[0];
  assert.equal(batch.status, "done"); assert.equal(creates, 4); assert.equal((await f.provider.list(f.target)).length, 8);
});
test("pause completes current contact, cancel retains remaining source contacts, and a new batch is allowed", async () => {
  const f = await fixture(), create = f.provider.transfer!.create;
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => { release = r; }), inCreate = new Promise<void>((r) => { entered = r; });
  f.provider.transfer!.create = async (...args) => { entered(); await gate; return create(...args); };
  const batch = await f.batches.create(f.request); await inCreate;
  f.batches.pause(batch.id); release(); await f.batches.idle();
  assert.equal(f.batches.list()[0].status, "paused"); assert.equal(f.batches.list()[0].items.filter((i) => i.status === "moved").length, 1);
  f.batches.cancel(batch.id); assert.equal(f.batches.list()[0].status, "cancelled");
  assert.equal((await f.provider.list(f.source)).length, 3);
  await f.batches.create({ ...f.request, requestId: randomUUID(), contacts: f.request.contacts.slice(1) }); await f.batches.idle();
  assert.equal((await f.provider.list(f.source)).length, 0);
});
test("encrypted batch journal recovers a running item as paused, preserves identities and rejects wrong keys", async () => {
  const dir = mkdtempSync(join(tmpdir(), "contavie-batch-"));
  try {
    const f = await fixture(dir), created = await f.batches.create(f.request); await f.batches.idle();
    const stored = f.store.records[0]; stored.status = "running"; stored.items[2].status = "running"; stored.items[3].status = "pending"; f.store.save();
    const text = readFileSync(join(dir, "move-batches.enc"), "utf8"); assert.ok(!text.includes("Anna") && !text.includes(f.source));
    assert.equal(statSync(join(dir, "move-batches.enc")).mode & 0o777, 0o600);
    assert.throws(() => new BatchStore(dir, randomBytes(32)));
    const next = new BatchStore(dir, f.key); assert.equal(next.records[0].status, "paused"); assert.equal(next.records[0].items[2].status, "pending");
    const resumed = new BatchMover(next, f.provider, new ContactMover(f.provider, new MoveJournal(dir, f.key)), f.queue, () => true);
    resumed.resume(created.id); await resumed.idle();
    assert.equal(resumed.list()[0].status, "done"); assert.equal((await f.provider.list(f.target)).length, 8);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("batch API enforces login, CSRF, explicit confirmation, schema and destination boundaries", async () => {
  const f = await fixture(), dir = mkdtempSync(join(tmpdir(), "contavie-batch-http-"));
  const config = { appUrl: "http://localhost:3080", host: "127.0.0.1", port: 3080, dataDir: dir, key: f.key, passwordHash: hashPassword("batch-demo"), googleClientId: "", googleClientSecret: "", demo: false, production: false };
  const { app } = createApp(config, { vault: f.vault, provider: f.provider }), server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  let cookie = "", csrf = "";
  const call = (path: string, body?: unknown, token = csrf) => fetch(base+path, { method: body ? "POST" : "GET", headers: { Cookie: cookie, Origin: config.appUrl, "Content-Type": "application/json", "X-CSRF-Token": token }, body: body ? JSON.stringify(body) : undefined });
  try {
    assert.equal((await call("/api/move-batches")).status, 401);
    const login = await call("/api/login", { password: "batch-demo" }); cookie = login.headers.get("set-cookie")!.split(";")[0]; csrf = (await login.json()).csrf;
    assert.equal((await call("/api/move-batches", f.request, "bad")).status, 403);
    for (const body of [{ ...f.request, confirmed: false }, { ...f.request, contacts: [] }, { ...f.request, extra: true }, { ...f.request, targetAccountId: f.source }, { ...f.request, contacts: [f.request.contacts[0], f.request.contacts[0]] }]) assert.equal((await call("/api/move-batches", body)).status, 400);
    assert.equal((await call("/api/move-batches", { ...f.request, targetAccountId: "absent" })).status, 404);
    const result = await call("/api/move-batches", f.request); assert.equal(result.status, 202);
    let data: any[] = [];
    for (let i=0;i<30;i++) { data = await (await call("/api/move-batches")).json(); if (data[0]?.status === "done") break; await new Promise((r) => setTimeout(r, 5)); }
    assert.equal(data[0].status, "done"); assert.equal(data[0].fingerprint, undefined);
  } finally { server.close(); await once(server,"close"); rmSync(dir, { recursive: true, force: true }); }
});
