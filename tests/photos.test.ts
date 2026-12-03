import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {deflateSync,crc32} from 'node:zlib';
import {OAuth2Client} from 'google-auth-library';
import {Vault} from '../server/vault.ts';
import {demoProvider} from '../server/demo.ts';
import {GoogleProvider} from '../server/provider.ts';
import {createApp} from '../server/app.ts';
import {ApiError,hashPassword} from '../server/security.ts';
import {decodePhotoUpload,fetchContactPhoto,MAX_PHOTO_BYTES} from '../server/photos.ts';
import {contactPhoto,contactPhotoSrc,version,type Person} from '../shared/types.ts';
// Synthetic single-pixel PNG, no real contact image.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+z8AAAAASUVORK5CYII=','base64');
const fixture=()=>{const vault=new Vault('/unused',randomBytes(32),true);return{vault,provider:demoProvider(vault)};};
test('photo selection ignores defaults and profile sources; same-origin image identities include account and revision',()=>{
 const p:Person={resourceName:'people/same',photos:[{url:'https://lh3.googleusercontent.com/default',default:true},{url:'https://lh3.googleusercontent.com/profile',metadata:{source:{type:'PROFILE'}}}]};
 assert.equal(contactPhoto(p),undefined);assert.equal(contactPhotoSrc({accountId:'a',person:p}),'');
 p.photos!.push({url:'https://lh3.googleusercontent.com/private-picture',metadata:{source:{type:'CONTACT'}}});
 const a=contactPhotoSrc({accountId:'a',person:p}),b=contactPhotoSrc({accountId:'b',person:p});assert.notEqual(a,b);assert.ok(a.startsWith('/api/accounts/a/contacts/same/photo?v='));assert.ok(!a.includes('googleusercontent'));
 assert.notEqual(a,contactPhotoSrc({accountId:'a',person:{...p,etag:'changed'}}));
});
test('uploads accept canonical bounded JPEG/PNG bytes and reject data URLs, SVG, WebP uploads, invalid encoding and oversized bodies',()=>{
 assert.deepEqual(decodePhotoUpload(png.toString('base64')),png);
 for(const bad of ['', 'data:image/png;base64,'+png.toString('base64'),'<svg/>',png.toString('base64')+'!','AAAA',Buffer.alloc(MAX_PHOTO_BYTES+1).toString('base64')])assert.throws(()=>decodePhotoUpload(bad));
});
test('photo download rejects unsafe URLs and never attaches OAuth or follows redirects; validates type and limits bytes',async()=>{
 const original=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url,options)=>{calls++;assert.equal(new URL(String(url)).hostname,'lh3.googleusercontent.com');assert.equal(options?.headers,undefined);assert.equal(options?.redirect,'error');return new Response(png,{headers:{'content-type':'image/png'}});};
 try{
  for(const url of ['http://lh3.googleusercontent.com/a','https://googleusercontent.com.evil.example/a','https://127.0.0.1/a','https://u:p@lh3.googleusercontent.com/a','https://lh3.googleusercontent.com:444/a'])await assert.rejects(fetchContactPhoto(url));
  assert.equal(calls,0);assert.deepEqual((await fetchContactPhoto('https://lh3.googleusercontent.com/photo')).bytes,png);
  globalThis.fetch=async()=>new Response('<html/>',{headers:{'content-type':'image/png'}});await assert.rejects(fetchContactPhoto('https://lh3.googleusercontent.com/bad'));
  globalThis.fetch=async()=>new Response(Buffer.alloc(10*1024*1024+1),{headers:{'content-type':'image/png'}});await assert.rejects(fetchContactPhoto('https://lh3.googleusercontent.com/large'),(e:unknown)=>e instanceof ApiError&&e.status===413);
 }finally{globalThis.fetch=original;}
});
test('Google photo changes check fresh source ETag, send only photo bytes, use correct delete query, and require confirmation',async()=>{
 const {vault}=fixture(),original=OAuth2Client.prototype.request,calls:any[]=[];
 const base:Person={resourceName:'people/one',metadata:{sources:[{type:'CONTACT',etag:'one'}]},names:[{givenName:'Synthetic'}],phoneNumbers:[{value:'+491234'}],memberships:[{contactGroupMembership:{contactGroupResourceName:'contactGroups/family'}}]};
 let current=structuredClone(base);
 OAuth2Client.prototype.request=async function(options:any):Promise<any>{calls.push(options);if(options.url.endsWith(':updateContactPhoto')){assert.deepEqual(Object.keys(options.data).sort(),['personFields','photoBytes','sources']);current={...current,metadata:{sources:[{type:'CONTACT',etag:'two'}]},photos:[{url:'https://lh3.googleusercontent.com/updated',metadata:{source:{type:'CONTACT'}}}]};return{data:{person:structuredClone(current)}};}if(options.url.endsWith(':deleteContactPhoto')){assert.equal(options.method,'DELETE');assert.equal(options.data,undefined);assert.ok(options.params.personFields.includes('photos'));current={...current,photos:[],metadata:{sources:[{type:'CONTACT',etag:'three'}]}};return{data:{person:structuredClone(current)}};}return{data:structuredClone(current)};}as typeof original;
 try{
  const p=new GoogleProvider(vault,'client','secret','http://localhost/callback');await assert.rejects(p.updatePhoto('demo-private',base.resourceName,'stale',png),(e:unknown)=>e instanceof ApiError&&e.status===409);assert.equal(calls.length,1);
  const added=await p.updatePhoto('demo-private',base.resourceName,'one',png);assert.ok(contactPhoto(added));assert.deepEqual(added.names,base.names);assert.deepEqual(added.phoneNumbers,base.phoneNumbers);assert.deepEqual(added.memberships,base.memberships);
  const removed=await p.updatePhoto('demo-private',base.resourceName,'two',null);assert.equal(contactPhoto(removed),undefined);assert.deepEqual(removed.phoneNumbers,base.phoneNumbers);
 }finally{OAuth2Client.prototype.request=original;}
});
test('unconfirmed Google write never claims a successful photo update',async()=>{
 const {vault}=fixture(),original=OAuth2Client.prototype.request;
 OAuth2Client.prototype.request=async function():Promise<any>{return{data:{resourceName:'people/one',metadata:{sources:[{type:'CONTACT',etag:'one'}]}}};}as typeof original;
 try{await assert.rejects(new GoogleProvider(vault,'client','secret','http://localhost/callback').updatePhoto('demo-private','people/one','one',png),(e:unknown)=>e instanceof ApiError&&e.status===502);}finally{OAuth2Client.prototype.request=original;}
});
test('photo HTTP routes enforce login, CSRF, account scope, formats, explicit delete confirmation and protect other fields',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'photos-api-')),{vault,provider}=fixture();
 const config={appUrl:'http://localhost:3080',host:'127.0.0.1',port:3080,dataDir:dir,key:randomBytes(32),passwordHash:hashPassword('test-password'),googleClientId:'',googleClientSecret:'',demo:false,production:false};
 const {app}=createApp(config,{vault,provider}),server=app.listen(0,'127.0.0.1');await once(server,'listening');const base=`http://127.0.0.1:${(server.address()as any).port}`;let cookie='',csrf='';
 const request=(path:string,method='GET',body?:unknown,extra:Record<string,string>={})=>fetch(base+path,{method,headers:{Origin:config.appUrl,Cookie:cookie,...(body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf}),...extra},body:body===undefined?undefined:JSON.stringify(body)});
 try{
  const before=await provider.list('demo-private'),other=await provider.list('demo-work'),p=before[0],path=`/api/accounts/demo-private/contacts/${p.resourceName.slice(7)}/photo`;
  assert.equal((await request(path)).status,401);
  const login=await request('/api/login','POST',{password:'test-password'});cookie=login.headers.get('set-cookie')!.split(';')[0];csrf=(await login.json()).csrf;
  assert.equal((await request(path)).status,404);assert.equal((await request(path,'PUT',{etag:version(p),photoBytes:png.toString('base64')},{'X-CSRF-Token':''})).status,403);
  assert.equal((await request(path,'PUT',{etag:version(p),photoBytes:'bad'})).status,400);
  assert.equal((await request(path,'PUT',{etag:'stale',photoBytes:png.toString('base64')})).status,409);
  const upload=await request(path,'PUT',{etag:version(p),photoBytes:png.toString('base64')});assert.equal(upload.status,200);let updated=(await upload.json()).person;
  assert.deepEqual(updated.names,p.names);assert.deepEqual(updated.phoneNumbers,p.phoneNumbers);assert.deepEqual(updated.memberships,p.memberships);
  const image=await request(path);assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');assert.match(image.headers.get('cache-control')!,/no-store/);assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
  const chunk=(type:string,data:Buffer)=>{const head=Buffer.from(type),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([head,data])));return Buffer.concat([size,head,data,crc]);};
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(512,0);ihdr.writeUInt32BE(512,4);ihdr[8]=8;ihdr[9]=2;
  const pixels=Buffer.concat(Array.from({length:512},()=>Buffer.concat([Buffer.from([0]),randomBytes(512*3)])));
  const large=Buffer.concat([png.subarray(0,8),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);assert.ok(large.length>256*1024&&large.length<MAX_PHOTO_BYTES);
  const largerUpload=await request(path,'PUT',{etag:version(updated),photoBytes:large.toString('base64')});assert.equal(largerUpload.status,200);updated=(await largerUpload.json()).person;
  assert.equal((await request(path.replace('demo-private','demo-work'))).status,404);
  assert.equal((await request(path,'DELETE',{etag:version(updated)})).status,400);
  assert.equal((await request(path,'DELETE',{etag:version(updated),confirmed:true})).status,200);assert.equal((await request(path)).status,404);
  assert.deepEqual(await provider.list('demo-work'),other);assert.equal((await provider.list('demo-private')).length,before.length);
 }finally{await new Promise<void>(r=>server.close(()=>r()));rmSync(dir,{recursive:true,force:true});}
});


test('photo metadata from list avoids extra People calls and concurrent list/detail downloads are coalesced',async()=>{
 const {vault}=fixture(),original=OAuth2Client.prototype.request,originalFetch=globalThis.fetch;let requests=0,downloads=0;
 OAuth2Client.prototype.request=async function(options:any):Promise<any>{requests++;assert.ok(options.url.endsWith('/connections'));return{data:{connections:[{resourceName:'people/one',photos:[{url:'https://lh3.googleusercontent.com/one',metadata:{source:{type:'CONTACT'}}}]}]}};}as typeof original;
 globalThis.fetch=async()=>{downloads++;await new Promise(r=>setTimeout(r,5));return new Response(png,{headers:{'content-type':'image/png'}});};
 try{const p=new GoogleProvider(vault,'client','secret','http://localhost/callback');await p.list('demo-private');const result=await Promise.all([p.readPhoto('demo-private','people/one'),p.readPhoto('demo-private','people/one')]);assert.equal(requests,1);assert.equal(downloads,1);assert.deepEqual(result[0].bytes,png);}finally{OAuth2Client.prototype.request=original;globalThis.fetch=originalFetch;}
});
