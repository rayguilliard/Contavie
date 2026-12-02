import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {OAuth2Client} from 'google-auth-library';
import {demoProvider} from '../server/demo.ts';
import {Vault} from '../server/vault.ts';
import {updateBulkLabel} from '../server/bulk-labels.ts';
import {GoogleProvider} from '../server/provider.ts';
import {version} from '../shared/types.ts';
function fixture(){const vault=new Vault('/unused',randomBytes(32),true);return{vault,provider:demoProvider(vault),id:'demo-private',label:'contactGroups/family'};}
test('bulk removal removes the chosen membership from selected contacts only and retains all contacts, fields and other memberships',async()=>{
 const f=fixture(),before=await f.provider.list(f.id),other=await f.provider.list('demo-work');
 const refs=before.slice(0,2).map(p=>({resourceName:p.resourceName,etag:version(p)}));
 const result=await updateBulkLabel(f.provider,f.id,f.label,refs,false);assert.ok(result.every(r=>r.status==='removed'));
 const after=await f.provider.list(f.id);assert.equal(after.length,before.length);
 for(let i=0;i<after.length;i++){assert.deepEqual(after[i].names,before[i].names);assert.deepEqual(after[i].addresses,before[i].addresses);assert.deepEqual(after[i].phoneNumbers,before[i].phoneNumbers);assert.equal(after[i].memberships!.some(m=>m.contactGroupMembership?.contactGroupResourceName===f.label),i>=2);}
 assert.ok(after[0].memberships!.some(m=>m.contactGroupMembership?.contactGroupResourceName==='contactGroups/starred'));
 assert.deepEqual(await f.provider.list('demo-work'),other);assert.equal((await f.provider.listLabels(f.id)).length,2);
 const again=await updateBulkLabel(f.provider,f.id,f.label,refs,false);assert.ok(again.every(r=>r.status==='removed'));
});
test('single contact removal through existing provider retains other labels and checks fresh versions',async()=>{
 const f=fixture(),before=await f.provider.list(f.id),p=before[0];
 const out=await f.provider.setLabel(f.id,p.resourceName,f.label,false,version(p));
 assert.ok(!out.memberships!.some(m=>m.contactGroupMembership?.contactGroupResourceName===f.label));
 assert.ok(out.memberships!.some(m=>m.contactGroupMembership?.contactGroupResourceName==='contactGroups/starred'));
 await assert.rejects(f.provider.setLabel(f.id,p.resourceName,'contactGroups/empty',false,'stale'));
});
test('removal conflicts are skipped but already absent labels are idempotent even with older etags',async()=>{
 const f=fixture(),people=await f.provider.list(f.id);
 const blocked=await updateBulkLabel(f.provider,f.id,f.label,[{resourceName:people[0].resourceName,etag:'old'}],false);assert.equal(blocked[0].status,'failed');
 const absent=await updateBulkLabel(f.provider,f.id,'contactGroups/empty',[{resourceName:people[0].resourceName,etag:'old'}],false);assert.equal(absent[0].status,'removed');
 assert.deepEqual(await f.provider.list(f.id),people);
});
test('Google protected-last-group and missing-member failures remain per-contact failures while others are removed',async()=>{
 const f=fixture(),list=f.provider.list;let removed=new Set<string>();
 f.provider.removeLabelMembers=async(_id,_group,resources)=>{removed=new Set(resources.slice(2));return{missing:[resources[0]],protected:[resources[1]]};};
 f.provider.list=async id=>(await list(id)).map(p=>removed.has(p.resourceName)?{...p,memberships:p.memberships?.filter(m=>m.contactGroupMembership?.contactGroupResourceName!==f.label)}:p);
 const refs=(await list(f.id)).map(p=>({resourceName:p.resourceName,etag:version(p)}));
 const result=await updateBulkLabel(f.provider,f.id,f.label,refs,false);assert.deepEqual(result.map(r=>r.status),['failed','failed','removed','removed']);assert.match(result[1].message!,/letzten Kontaktgruppe/);
});
test('lost removal replies are resolved by readback without deleting a contact or another label',async()=>{
 const f=fixture(),set=f.provider.setLabel,p=(await f.provider.list(f.id))[0];
 f.provider.setLabel=async(...args)=>{await set(...args);throw new Error('lost private reply');};
 const result=await updateBulkLabel(f.provider,f.id,f.label,[{resourceName:p.resourceName,etag:version(p)}],false);assert.equal(result[0].status,'removed');assert.equal((await f.provider.list(f.id)).length,4);
});
test('Google removal sends only resourceNamesToRemove and exposes partial failures for verification',async()=>{
 const f=fixture(),original=OAuth2Client.prototype.request;let seen:any;
 OAuth2Client.prototype.request=async function(this:OAuth2Client,options:any):Promise<any>{seen=options;return{data:{notFoundResourceNames:['people/a'],canNotRemoveLastContactGroupResourceNames:['people/b']}};} as typeof original;
 try{const p=new GoogleProvider(f.vault,'client','secret','http://localhost/callback');const result=await p.removeLabelMembers(f.id,f.label,['people/a','people/b']);assert.deepEqual(seen.data,{resourceNamesToRemove:['people/a','people/b']});assert.equal(seen.method,'POST');assert.deepEqual(result,{missing:['people/a'],protected:['people/b']});}finally{OAuth2Client.prototype.request=original;}
});
