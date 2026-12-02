import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { OAuth2Client } from "google-auth-library";
import { assignBulkLabel } from "../server/bulk-labels.ts";
import { demoProvider } from "../server/demo.ts";
import { Vault } from "../server/vault.ts";
import { ApiError, hashPassword } from "../server/security.ts";
import { GoogleProvider } from "../server/provider.ts";
import { createApp } from "../server/app.ts";
import { contactKey, groupLabels, hasLabelView, version, type Person } from "../shared/types.ts";
function fixture() {
  const vault = new Vault("/unused", randomBytes(32), true), provider = demoProvider(vault);
  return { vault, provider, id: "demo-private", label: "contactGroups/empty" };
}
test("bulk label assignment changes selected contacts only and preserves other fields, labels and account isolation", async () => {
  const f = fixture(), before = await f.provider.list(f.id), other = await f.provider.list("demo-work"), refs = before.slice(0,2).map((p) => ({resourceName:p.resourceName,etag:version(p)}));
  const result = await assignBulkLabel(f.provider, f.id, f.label, refs);
  assert.ok(result.every((r) => r.status === "assigned"));
  const after = await f.provider.list(f.id);
  for (let i=0;i<after.length;i++) {
    assert.deepEqual(after[i].names,before[i].names); assert.deepEqual(after[i].addresses,before[i].addresses); assert.deepEqual(after[i].phoneNumbers,before[i].phoneNumbers);
    assert.ok(after[i].memberships!.some((m) => m.contactGroupMembership?.contactGroupResourceName === "contactGroups/family"));
    assert.equal(after[i].memberships!.some((m) => m.contactGroupMembership?.contactGroupResourceName === f.label), i<2);
  }
  assert.deepEqual(await f.provider.list("demo-work"),other);
  const again=await assignBulkLabel(f.provider,f.id,f.label,refs); assert.ok(again.every((r)=>r.status==="assigned"));
  assert.equal((await f.provider.list(f.id))[0].memberships!.filter((m)=>m.contactGroupMembership?.contactGroupResourceName===f.label).length,1);
});
test("bulk assignment reports stale and missing contacts, rejects unknown/system labels and duplicate identities", async () => {
  const f=fixture(), before=await f.provider.list(f.id), ref={resourceName:before[0].resourceName,etag:"stale"};
  const result=await assignBulkLabel(f.provider,f.id,f.label,[ref,{resourceName:"people/missing",etag:"v1"}]);
  assert.ok(result.every((r)=>r.status==="failed")); assert.deepEqual(await f.provider.list(f.id),before);
  await assert.rejects(assignBulkLabel(f.provider,f.id,"contactGroups/starred",[ref]),(e:unknown)=>e instanceof ApiError&&e.status===400);
  await assert.rejects(assignBulkLabel(f.provider,f.id,"contactGroups/unknown",[ref]),(e:unknown)=>e instanceof ApiError&&e.status===400);
  await assert.rejects(assignBulkLabel(f.provider,f.id,f.label,[ref,ref]),(e:unknown)=>e instanceof ApiError&&e.status===400);
});
test("uncertain addition is verified after lost reply; partial failures can be retried without repeating successes", async () => {
  const f=fixture(), before=await f.provider.list(f.id), refs=before.slice(0,2).map((p)=>({resourceName:p.resourceName,etag:version(p)})), set=f.provider.setLabel;
  let calls=0;
  f.provider.setLabel=async(...args)=>{calls++;if(calls===2)throw new Error("private provider failure");const person=await set(...args);throw new Error("lost reply");};
  const first=await assignBulkLabel(f.provider,f.id,f.label,refs);
  assert.deepEqual(first.map((r)=>r.status),["assigned","failed"]); assert.ok(!JSON.stringify(first).includes("private provider failure"));
  f.provider.setLabel=set;
  const second=await assignBulkLabel(f.provider,f.id,f.label,refs);
  assert.ok(second.every((r)=>r.status==="assigned"));
});
test("batch additions are capped at 1000 and Google partial failures are not reported as success", async () => {
  const f=fixture();
  const data:Person[]=Array.from({length:1002},(_,i)=>({resourceName:`people/fake${i}`,metadata:{sources:[{type:"CONTACT",etag:"v1"}]},memberships:[]}));
  f.provider.list=async()=>structuredClone(data);
  const chunks:number[]=[];
  f.provider.addLabelMembers=async(_id,label,resources)=>{chunks.push(resources.length);for(const r of resources)if(r!=="people/fake1")data.find(p=>p.resourceName===r)!.memberships!.push({contactGroupMembership:{contactGroupResourceName:label}});return resources.includes("people/fake1")?["people/fake1"]:[];};
  const result=await assignBulkLabel(f.provider,f.id,f.label,data.map((p)=>({resourceName:p.resourceName,etag:"v1"})));
  assert.deepEqual(chunks,[1000,2]); assert.equal(result.filter((r)=>r.status==="assigned").length,1001); assert.equal(result[1].status,"failed");
});
test("a failed readback keeps unconfirmed results open instead of claiming success", async () => {
  const f=fixture(), list=f.provider.list, before=await list(f.id);let reads=0;
  f.provider.list=async(id)=>{if(++reads>1)throw new Error("verification down");return list(id);};
  const result=await assignBulkLabel(f.provider,f.id,f.label,[{resourceName:before[0].resourceName,etag:version(before[0])}]);
  assert.equal(result[0].status,"failed"); assert.match(result[0].message!,/Rückprüfung/);
});
test("Google bulk members mutation sends additions only in the selected account", async()=>{
  const original=OAuth2Client.prototype.request,f=fixture();f.vault.accounts[0].tokens={access_token:"fake-private"};let seen:any;
  OAuth2Client.prototype.request=async function(this:OAuth2Client,options:any):Promise<any>{seen={...options,token:this.credentials.access_token};return {data:{notFoundResourceNames:["people/gone"]}};} as typeof original;
  try{const google=new GoogleProvider(f.vault,"client","secret","http://localhost/callback");assert.deepEqual(await google.addLabelMembers(f.id,f.label,["people/a","people/gone"]),["people/gone"]);assert.equal(seen.token,"fake-private");assert.equal(seen.method,"POST");assert.deepEqual(seen.data,{resourceNamesToAdd:["people/a","people/gone"]});assert.ok(seen.url.endsWith("contactGroups/empty/members:modify"));}
  finally{OAuth2Client.prototype.request=original;}
});
test("label views merge equal names and counts by origin without mixing resource identities",()=>{
  const labels=[{accountId:"a",resourceName:"contactGroups/same",name:"Dakini"},{accountId:"b",resourceName:"contactGroups/same",name:"Dakini"},{accountId:"b",resourceName:"contactGroups/other",name:"Familie"}];
  const views=groupLabels(labels);assert.equal(views.length,2);assert.equal(views[0].name,"Dakini");assert.equal(views[0].labels.length,2);
  assert.equal(groupLabels(labels,"a")[0].labels.length,1);
  for(const id of ["a","b"])assert.ok(hasLabelView({accountId:id,person:{resourceName:"people/x",memberships:[{contactGroupMembership:{contactGroupResourceName:"contactGroups/same"}}]}},views[0]));
  assert.ok(!hasLabelView({accountId:"c",person:{resourceName:"people/x",memberships:[{contactGroupMembership:{contactGroupResourceName:"contactGroups/same"}}]}},views[0]));
  assert.notEqual(contactKey({accountId:"a",resourceName:"people/x"}),contactKey({accountId:"b",resourceName:"people/x"}));
  assert.equal(groupLabels([...labels,labels[0]])[0].labels.length,2);
});
test("bulk label HTTP API enforces login, CSRF, account scope, strict schema and confirmation",async()=>{
  const f=fixture(),dir=mkdtempSync(join(tmpdir(),"contavie-bulk-label-http-"));
  const config={appUrl:"http://localhost:3080",host:"127.0.0.1",port:3080,dataDir:dir,key:randomBytes(32),passwordHash:hashPassword("bulk-label-demo"),googleClientId:"",googleClientSecret:"",demo:false,production:false};
  const {app}=createApp(config,{vault:f.vault,provider:f.provider}),server=app.listen(0,"127.0.0.1");await once(server,"listening");
  const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;let cookie="",csrf="";
  const call=(path:string,body:unknown,token=csrf)=>fetch(base+path,{method:"POST",headers:{Cookie:cookie,Origin:config.appUrl,"Content-Type":"application/json","X-CSRF-Token":token},body:JSON.stringify(body)});
  const path=`/api/accounts/${f.id}/contacts/labels`,body={labelResourceName:f.label,confirmed:true,contacts:[{resourceName:"people/demo0",etag:"v1"}]};
  try{
    assert.equal((await call(path,body)).status,403);
    const login=await call("/api/login",{password:"bulk-label-demo"});cookie=login.headers.get("set-cookie")!.split(";")[0];csrf=(await login.json()).csrf;
    assert.equal((await call(path,body,"bad")).status,403);
    for(const invalid of [{...body,confirmed:false},{...body,contacts:[]},{...body,extra:true},{...body,contacts:[{resourceName:"people/demo0",etag:"v1",accountId:"demo-work"}]}])assert.equal((await call(path,invalid)).status,400);
    assert.equal((await call("/api/accounts/missing/contacts/labels",body)).status,404);
    const result=await call(path,body);assert.equal(result.status,200);assert.equal((await result.json()).results[0].status,"assigned");
    assert.ok(!(await f.provider.list("demo-work"))[0].memberships!.some(m=>m.contactGroupMembership?.contactGroupResourceName===f.label));
    const latest=(await f.provider.list(f.id))[0];
    const removal=await call(path,{...body,assigned:false,contacts:[{resourceName:latest.resourceName,etag:version(latest)}]});
    assert.equal(removal.status,200);assert.equal((await removal.json()).results[0].status,"removed");
    assert.equal((await call(path,{...body,assigned:"false"})).status,400);

  }finally{server.close();await once(server,"close");rmSync(dir,{recursive:true,force:true});}
});
