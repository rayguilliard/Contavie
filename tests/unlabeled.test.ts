import {test} from 'node:test';
import assert from 'node:assert/strict';
import {contactsWithoutLabels,UNLABELED_FILTER} from '../src/label-filter.ts';
import {groupLabels,type Contact,type ContactLabel} from '../shared/types.ts';
const person=(accountId:string,id:string,groups:string[]=[]):Contact=>({accountId,person:{resourceName:`people/${id}`,memberships:groups.map(g=>({contactGroupMembership:{contactGroupResourceName:`contactGroups/${g}`}}))}});
const labels:ContactLabel[]=[{accountId:'a',resourceName:'contactGroups/family',name:'Familie'},{accountId:'b',resourceName:'contactGroups/work',name:'Familie'},{accountId:'a',resourceName:'contactGroups/unlabeled',name:'Ohne Label'}];
test('without-label ignores system groups but excludes any known custom label, including an actual label with that name',()=>{
 const empty=person('a','empty'),star=person('a','star',['myContacts','starred']),family=person('a','family',['myContacts','family']),actualName=person('a','actual',['unlabeled']);
 assert.deepEqual(contactsWithoutLabels([empty,star,family,actualName],labels),[empty,star]);
 assert.ok(groupLabels(labels).every(v=>v.key!==UNLABELED_FILTER));
});
test('without-label scopes by account and matches resource membership only within that account',()=>{
 const otherResource=person('b','same',['family']),labeled=person('a','same',['family']),otherEmpty=person('b','empty');
 assert.deepEqual(contactsWithoutLabels([otherResource,labeled,otherEmpty],labels),[otherResource,otherEmpty]);
 assert.deepEqual(contactsWithoutLabels([otherResource,labeled,otherEmpty],labels,'a'),[]);
 assert.deepEqual(contactsWithoutLabels([otherResource,labeled,otherEmpty],labels,'b'),[otherResource,otherEmpty]);
});
test('label assignment and removal immediately change the derived filter without mutating contacts',()=>{
 const contact=person('a','sample',['myContacts']);assert.equal(contactsWithoutLabels([contact],labels).length,1);
 const assigned=person('a','sample',['myContacts','family']);assert.equal(contactsWithoutLabels([assigned],labels).length,0);
 assert.equal(contactsWithoutLabels([contact],labels).length,1);assert.equal(contact.person.memberships?.length,1);
});
