import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { incidentId, sealIncidentContext, openIncidentContext, makeIncident, verifyIncident, forwardIncident } from './incidents.mjs';
import { anonymousTelegramMessage, sendTelegramNotice, createIncidentService, installPrivacyNotifications } from './notifications.mjs';

const pair = generateKeyPairSync('ed25519');
const privateKey = pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
const publicKey = pair.publicKey.export({format:'der',type:'spki'}).toString('base64');
const childId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const secret = 'test-context-key-only';
function fixture(label, status = 'blocked') {
  const ticket = sign(null,Buffer.from(label),pair.privateKey).toString('base64url');
  const context = sealIncidentContext({id:incidentId(ticket),childId,section:'chat',topicId:'7a1-1',expires:Date.now()+60000},secret);
  return makeIncident({ticket,context},{status,reason:status==='blocked'?'contact_details':'uncertain_content'},'image',privateKey);
}
function memoryStore() {
  const rows = new Map();
  return {
    rows,
    async record(row) { if(rows.has(row.id))return false; rows.set(row.id,{...row,notification_attempts:0}); return true; },
    async due() { return [...rows.values()].filter(r=>r.notification_state==='pending').map(r=>({...r})); },
    async claim(row) { const r=rows.get(row.id); if(r.notification_state!=='pending')return false; r.notification_state='sending';r.notification_attempts++;return true; },
    async finish(id,attempts,result) { const r=rows.get(id);r.notification_state=result.ok?'sent':'pending';r.notification_error=result.code||null; }
  };
}

test('signed receipts authenticate decisions, bind opaque attribution, and cannot be reused as text proofs',()=>{
  const receipt=fixture('original');
  assert.ok(verifyIncident(receipt,publicKey));
  assert.equal(receipt.event.context.includes(childId),false);
  assert.equal(Buffer.from(receipt.event.context,'base64url').includes(Buffer.from(childId)),false);
  assert.deepEqual(openIncidentContext(receipt.event.context,receipt.event.id,secret),{childId,section:'chat',topicId:'7a1-1'});
  assert.equal(openIncidentContext(receipt.event.context,'0'.repeat(64),secret),null);
  assert.equal(openIncidentContext(receipt.event.context,receipt.event.id,'wrong'),null);
  assert.equal(verifyIncident({...receipt,event:{...receipt.event,kind:'text'}},publicKey),null);
  assert.equal(verifyIncident({...receipt,event:{...receipt.event,original:'private material'}},publicKey),null);
  assert.equal(verifyIncident({...receipt,signature:sign(null,Buffer.from(JSON.stringify(receipt.event)),pair.privateKey).toString('base64url')},publicKey),null);
  assert.equal(verifyIncident(receipt,publicKey,Date.now()+700000),null);
});

test('callback receipts store metadata once and notify only confirmed blocks without learner data',async()=>{
  const store=memoryStore();let sent=0;
  const service=createIncidentService({store,publicKey,contextSecret:secret,telegramToken:'123456:test-token',telegramChatId:'1000',send:async args=>{assert.deepEqual(Object.keys(args).sort(),['chatId','token']);sent++;return{ok:true};}});
  const receipt=fixture('dedup');
  assert.equal((await service.receive(receipt)).code,202);
  assert.equal((await service.receive(receipt)).code,200);
  const row=store.rows.get(receipt.event.id);
  assert.equal(row.child_id,childId);assert.equal(row.section,'chat');assert.equal(row.topic_id,'7a1-1');
  assert.equal(Object.keys(row).some(k=>['text','image','payload','context','signature'].includes(k)),false);
  await Promise.all([service.deliverPending(),service.deliverPending()]);assert.equal(sent,1);assert.equal(row.notification_state,'sent');
  await service.receive(fixture('ambiguous','review'));await service.deliverPending();assert.equal(sent,1);
  assert.equal((await service.receive({...receipt,signature:'x'.repeat(86)})).code,400);
});

test('attribution cannot be substituted between different incident receipts',async()=>{
  const first=fixture('first'),second=fixture('second');
  const mixed=makeIncident({ticket:sign(null,Buffer.from('second'),pair.privateKey).toString('base64url'),context:first.event.context},{status:'blocked'},'text',privateKey);
  assert.equal(mixed.event.id,second.event.id);
  const store=memoryStore();await createIncidentService({store,publicKey,contextSecret:secret}).receive(mixed);
  assert.equal(store.rows.get(mixed.event.id).child_id,null);
});

test('Telegram gets a fixed anonymous message; network errors never reveal credentials',async()=>{
  const result=await sendTelegramNotice({token:'123456:test-token',chatId:'1000',request:async(url,options)=>{
    assert.equal(url,'https://api.telegram.org/bot123456:test-token/sendMessage');
    assert.deepEqual(JSON.parse(options.body),{chat_id:'1000',text:anonymousTelegramMessage,protect_content:true});
    assert.equal(options.redirect,'error');return Response.json({ok:true,result:{message_id:1}});
  }});assert.deepEqual(result,{ok:true});
  assert.deepEqual(await sendTelegramNotice({token:'123456:test-token',chatId:'1000',request:async()=>{throw Error('URL contains credentials')}}),{ok:false,code:'network_error'});
  assert.deepEqual(await sendTelegramNotice({token:'123456:test-token',chatId:'1000',request:async()=>Response.json({ok:false,parameters:{retry_after:30}},{status:429})}),{ok:false,code:'rate_limited',retryAfter:30});
});

test('unconfigured Telegram keeps a durable pending event and unavailable callback still returns a receipt',async()=>{
  const store=memoryStore();const service=createIncidentService({store,publicKey,contextSecret:secret,telegramToken:'',telegramChatId:'',send:async()=>{throw Error('must not send')}});
  const receipt=fixture('no-bot');await service.receive(receipt);await service.deliverPending();
  assert.equal(store.rows.get(receipt.event.id).notification_state,'pending');
  assert.equal(await forwardIncident(receipt,async()=>{throw Error('offline')}),false);
  assert.equal(await forwardIncident(receipt,async(url,options)=>{assert.equal(JSON.stringify(JSON.parse(options.body)).includes('original text'),false);return new Response(null,{status:202})}),true);
});

test('a crashed final delivery is marked failed after its lease expires instead of retrying forever',async()=>{
  let completed=false;
  const store={due:async()=>[{id:'c'.repeat(64),notification_attempts:6,notification_state:'sending'}],finish:async(id,attempts,result)=>{assert.equal(attempts,6);assert.equal(result.code,'delivery_interrupted');completed=true;},claim:async()=>{throw Error('must not claim')}};
  await createIncidentService({store,publicKey,telegramToken:'123456:test-token',telegramChatId:'1000',send:async()=>{throw Error('must not send')}}).deliverPending();
  assert.equal(completed,true);
});

test('admin incident listing and retry both require the existing admin authentication middleware',()=>{
  const registered=[];const auth=()=>{};
  const app={post:(...args)=>registered.push(args),get:(...args)=>registered.push(args)};
  installPrivacyNotifications(app,{db:{},requireAdmin:auth});
  for(const path of ['/api/admin/privacy-events','/api/admin/privacy-events/:id/retry']) assert.equal(registered.find(r=>r[0]===path)[1],auth);
});

test('browser sends login only to its own ticket endpoint and forwards only a receipt on blocking',async()=>{
  const calls=[];const receipt=fixture('browser');
  const context=vm.createContext({crypto:globalThis.crypto,TextEncoder,fetch:async(url,options)=>{
    calls.push({url,headers:options.headers,body:JSON.parse(options.body)});
    if(url==='/api/privacy-ticket')return Response.json({endpoint:'https://functions.yandexcloud.net/test',expires:Date.now()+60000,ticket:'stub',context:'opaque'});
    if(url.startsWith('https://functions.'))return Response.json({status:'blocked',incident:receipt},{status:422});
    if(url==='/api/privacy-events')return Response.json({accepted:true},{status:202});
    throw Error('A blocked message must never reach chat');
  }});
  const client=vm.runInContext(readFileSync(new URL('../public/privacy-filter.js',import.meta.url),'utf8')+'\nprivacyFilter',context);
  client.configure({getHeaders:()=>({Authorization:'Bearer test-login'}),getContext:()=>({section:'chat',topicId:'7a1-1'})});
  await assert.rejects(client.post('/api/chat',{body:JSON.stringify({messages:[{role:'user',content:'private-fixture@example.invalid'}]})}));
  assert.equal(calls[0].headers.Authorization,'Bearer test-login');
  assert.deepEqual(Object.keys(calls[0].body).sort(),['digest','section','topicId']);
  assert.equal(calls[1].headers.Authorization,undefined);
  assert.equal(calls[1].body.context,'opaque');
  assert.equal(calls[2].url,'/api/privacy-events');
  assert.equal(JSON.stringify(calls[2].body).includes('private-fixture@example.invalid'),false);
});
