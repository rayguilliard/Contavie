import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { Vault } from '../server/vault.ts';
import { demoProvider } from '../server/demo.ts';
import { GoogleProvider } from '../server/provider.ts';
import { createApp } from '../server/app.ts';
import { hashPassword, ApiError } from '../server/security.ts';
import { version } from '../shared/types.ts';
const fixture = () => { const vault = new Vault('/unused', randomBytes(32), true); return { vault, provider: demoProvider(vault) }; };

test('empty label deletion is account-qualified and leaves all contacts and the other account label untouched', async () => {
  const { provider } = fixture();
  const before = await provider.list('demo-private'), other = await provider.list('demo-work');
  await provider.deleteEmptyLabel!('demo-private', 'contactGroups/empty');
  assert.ok(!(await provider.listLabels('demo-private')).some(l => l.resourceName === 'contactGroups/empty'));
  assert.ok((await provider.listLabels('demo-work')).some(l => l.resourceName === 'contactGroups/empty'));
  assert.deepEqual(await provider.list('demo-private'), before); assert.deepEqual(await provider.list('demo-work'), other);
});
test('a label populated after an empty UI snapshot is rejected using current membership', async () => {
  const { provider } = fixture(), p = (await provider.list('demo-private'))[0];
  await provider.setLabel('demo-private', p.resourceName, 'contactGroups/empty', true, version(p));
  const before = await provider.list('demo-private');
  await assert.rejects(provider.deleteEmptyLabel!('demo-private', 'contactGroups/empty'), (e: unknown) => e instanceof ApiError && e.status === 409);
  await assert.rejects(provider.deleteEmptyLabel!('demo-private', 'contactGroups/unknown'));
  assert.deepEqual(await provider.list('demo-private'), before);
});
test('Google checks memberCount and members before a bodyless delete with deleteContacts explicitly false', async () => {
  const { vault } = fixture(), seen: any[] = [], original = OAuth2Client.prototype.request;
  OAuth2Client.prototype.request = async function(this: OAuth2Client, options: any): Promise<any> {
    seen.push({ ...options, token: this.credentials.access_token });
    return { data: options.method === 'DELETE' || options.url.endsWith('/connections') ? {} : { resourceName: 'contactGroups/empty', groupType: 'USER_CONTACT_GROUP', memberCount: 0 } };
  } as typeof original;
  try {
    vault.get('demo-private')!.tokens = { access_token: 'private-test-token' };
    await new GoogleProvider(vault, 'client', 'secret', 'http://localhost/callback').deleteEmptyLabel('demo-private', 'contactGroups/empty');
    assert.equal(seen.length, 3); assert.equal(seen[0].params.maxMembers, 1); assert.match(seen[0].params.groupFields, /memberCount/);
    assert.equal(seen[2].method, 'DELETE'); assert.deepEqual(seen[2].params, { deleteContacts: false }); assert.equal(seen[2].data, undefined);
    assert.ok(seen.every(s => s.token === 'private-test-token'));
  } finally { OAuth2Client.prototype.request = original; }
});
test('Google refuses nonempty, system, tombstone, mismatched and malformed counts without sending DELETE', async () => {
  const { vault } = fixture(), original = OAuth2Client.prototype.request;
  let response: any, writes = 0;
  OAuth2Client.prototype.request = async function(_options: any): Promise<any> { if (_options.method === 'DELETE') writes++; return { data: response }; } as typeof original;
  try {
    const provider = new GoogleProvider(vault, 'client', 'secret', 'http://localhost/callback');
    for (const change of [{memberCount:1}, {memberResourceNames:['people/a']}, {groupType:'SYSTEM_CONTACT_GROUP'}, {metadata:{deleted:true}}, {resourceName:'contactGroups/other'}, {memberCount:NaN}, {memberCount:-1}]) {
      response = { resourceName: 'contactGroups/empty', groupType: 'USER_CONTACT_GROUP', memberCount: 0, ...change };
      await assert.rejects(provider.deleteEmptyLabel('demo-private', 'contactGroups/empty'));
    }
    assert.equal(writes, 0);
  } finally { OAuth2Client.prototype.request = original; }
});
test('label DELETE requires authentication, CSRF, explicit confirmation, valid account and rejects occupied groups', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'empty-labels-api-')), { vault, provider } = fixture();
  const config = { appUrl:'http://localhost:3080', host:'127.0.0.1', port:3080, dataDir:dir, key:randomBytes(32), passwordHash:hashPassword('test-password'), googleClientId:'', googleClientSecret:'', demo:false, production:false };
  const { app } = createApp(config, { vault, provider }); const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as any).port}`; let cookie = '', csrf = '';
  const request = (path: string, method='DELETE', body: unknown={confirmed:true}, extra: Record<string,string>={}) => fetch(base+path, {method, headers:{Origin:config.appUrl, Cookie:cookie, 'Content-Type':'application/json', 'X-CSRF-Token':csrf, ...extra},body:JSON.stringify(body)});
  const path = '/api/accounts/demo-private/labels/empty';
  try {
    assert.equal((await request(path)).status,403);
    const login = await request('/api/login','POST',{password:'test-password'}); cookie=login.headers.get('set-cookie')!.split(';')[0]; csrf=(await login.json()).csrf;
    assert.equal((await request(path, 'DELETE', {confirmed:true}, {'X-CSRF-Token':''})).status,403);
    assert.equal((await request(path, 'DELETE', {confirmed:true}, {Origin:'https://other.invalid'})).status,403);
    for (const body of [{}, {confirmed:false}, {confirmed:true,deleteContacts:true}]) assert.equal((await request(path,'DELETE',body)).status,400);
    assert.equal((await request('/api/accounts/unknown/labels/empty')).status,404);
    assert.equal((await request('/api/accounts/demo-private/labels/family')).status,409);
    assert.equal((await request(path)).status,200);
    assert.equal((await provider.list('demo-private')).length,4);
    assert.ok((await provider.listLabels('demo-work')).some(l=>l.resourceName==='contactGroups/empty'));
    assert.equal((await request(path)).status,404);
  } finally { await new Promise<void>(r=>server.close(()=>r())); rmSync(dir,{recursive:true,force:true}); }
});


test('omitted zero group count still scans every contact page and blocks lagging counters with a member on page two', async () => {
  const { vault } = fixture(), original = OAuth2Client.prototype.request; let writes=0, populated=true; const pages: any[]=[];
  OAuth2Client.prototype.request = async function(options: any): Promise<any> {
    if(options.method==='DELETE'){writes++;return{data:{}};}
    if(options.url.endsWith('/connections')){
      pages.push(options.params);
      return {data: options.params.pageToken ? {connections:populated?[{resourceName:'people/late',memberships:[{contactGroupMembership:{contactGroupResourceName:'contactGroups/empty'}}]}]:[]} : {connections:[{resourceName:'people/other'}],nextPageToken:'two'}};
    }
    return {data:{resourceName:'contactGroups/empty',groupType:'USER_CONTACT_GROUP'}};
  } as typeof original;
  try{
    const p=new GoogleProvider(vault,'client','secret','http://localhost/callback');
    await assert.rejects(p.deleteEmptyLabel('demo-private','contactGroups/empty'),(e:unknown)=>e instanceof ApiError&&e.status===409);assert.equal(writes,0);
    populated=false;await p.deleteEmptyLabel('demo-private','contactGroups/empty');assert.equal(writes,1);
    assert.deepEqual(pages.map(p=>p.pageToken),[undefined,'two',undefined,'two']);assert.ok(pages.every(p=>p.personFields==='memberships'));
  }finally{OAuth2Client.prototype.request=original;}
});
