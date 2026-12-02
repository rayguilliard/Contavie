import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectionActionState} from '../src/action-state.ts';
import type {BatchMove,Contact} from '../shared/types.ts';
const contact=(accountId:string,resourceName:string):Contact=>({accountId,person:{resourceName}});
const batch:BatchMove={id:'batch',createdAt:'2026-12-02',targetAccountId:'b',status:'paused',items:[{accountId:'a',resourceName:'people/pending',etag:'one',name:'Synthetic pending',status:'pending'},{accountId:'a',resourceName:'people/done',etag:'two',name:'Synthetic done',status:'moved'}]};
const state=(contacts:Contact[],b:BatchMove|undefined=batch)=>selectionActionState({contacts,batch:b,loading:false,labelFailures:[],accountCount:2,labelAccounts:[]});
test('paused move leaves unrelated and already finished contacts available for bulk labels but blocks a second move',()=>{
 for(const c of [contact('a','people/other'),contact('b','people/pending'),contact('a','people/done')]){const result=state([c]);assert.equal(result.labelsReason,'');assert.match(result.moveReason,/pausiert/);}
});
test('pending, blocked and running items in a paused move block the entire matching selection by account and resource',()=>{
 for(const status of ['pending','blocked','running'] as const){const b={...batch,items:[{...batch.items[0],status}]};const result=state([contact('b','people/other'),contact('a','people/pending')],b);assert.match(result.labelsReason,/Auswahl enthält Kontakte/);assert.match(result.moveReason,/pausiert/);}
});
test('running batches pause bulk labels and completed or cancelled batches release both actions',()=>{
 assert.match(state([contact('a','people/other')],{...batch,status:'running'}).labelsReason,/läuft/);
 for(const status of ['done','cancelled']as const){assert.deepEqual(state([contact('a','people/pending')],{...batch,status}),{labelsReason:'',moveReason:''});}
});
test('loading, account-specific label failures and missing target account retain actionable reasons',()=>{
 const args={contacts:[contact('a','people/other')],loading:false,labelFailures:[],accountCount:2,labelAccounts:['a']};
 assert.match(selectionActionState({...args,loading:true}).labelsReason,/aktualisiert/);
 const other=selectionActionState({...args,labelFailures:[{accountId:'b',message:'failed'}]});assert.equal(other.labelsReason,'');assert.equal(other.moveReason,'');
 const failed=selectionActionState({...args,labelFailures:[{accountId:'a',message:'failed'}]});assert.match(failed.labelsReason,/geladen/);assert.match(failed.moveReason,/geladen/);
 assert.match(selectionActionState({...args,accountCount:1}).moveReason,/zweites Google-Konto/);
});
