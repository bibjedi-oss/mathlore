import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import test from 'node:test';
import {installPrivacyFilter} from './render.mjs';
import {handler} from './index.mjs';

test('only the checked text passes from a browser request to chat and session storage', async () => {
  const origin = 'https://mathlore.onrender.com';
  const pair = generateKeyPairSync('ed25519');
  Object.assign(process.env,{
    FILTER_TICKET_SIGN_KEY:pair.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),
    FILTER_TICKET_VERIFY_KEY:pair.publicKey.export({type:'spki',format:'der'}).toString('base64'),
    FILTER_SIGNING_KEY:pair.privateKey.export({type:'pkcs8',format:'der'}).toString('base64'),
    FILTER_VERIFY_KEY:pair.publicKey.export({type:'spki',format:'der'}).toString('base64'),
    FILTER_URL:'https://functions.yandexcloud.net/test',FILTER_ORIGINS:origin,
    JWT_SECRET:'test-only',ARCHI_FILTER_FOLDER_ID:'test'
  });
  const routes = new Map();
  installPrivacyFilter({post:(path,fn)=>routes.set(path,fn)});
  function call(path,body) {
    const res={statusCode:200,set(){},json(value){this.value=value;},status(code){this.statusCode=code;return this;},sendStatus(code){this.statusCode=code;}};
    const req={ip:'test',body};
    routes.get(path)(req,res,()=>{res.forwarded=req.body;});
    return res;
  }
  const original = globalThis.fetch;
  let mode='allow';
  try {
    globalThis.fetch=async(url,options)=>{
      const data=JSON.parse(options.body);
      if (url === 'https://mathlore.onrender.com/api/privacy-events') {
        assert.equal(JSON.stringify(data).includes('person@example.com'),false);
        return Response.json({accepted:true},{status:202});
      }
      assert.equal(options.headers.Authorization,'Bearer test-token');
      if (mode==='down') return new Response(null,{status:429});
      if (url.includes('/ocr/')) return Response.json({result:{textAnnotation:{fullText:'2x=4'}}});
      return Response.json({result:{alternatives:[{status:'ALTERNATIVE_STATUS_FINAL',message:{text:mode==='allow'?'ALLOW':'REVIEW'}}]}});
    };
    async function screen(item,tamper=false) {
      const payload=JSON.stringify(item);
      const digest=createHash('sha256').update(payload).digest('hex');
      const ticket=call('/api/privacy-ticket',{digest}).value;
      return handler({httpMethod:'POST',headers:{origin},body:JSON.stringify({...ticket,payload:tamper?'{}':payload})},{token:{access_token:'test-token'}});
    }
    const photo = {text:'',image:{data:'eA==',mimeType:'image/png'}};
    const checked=JSON.parse((await screen(photo)).body);
    assert.equal(checked.text,'2x=4');
    const msg={role:'user',content:checked.text,proof:checked.proof};
    for (const path of ['/api/chat','/api/demo','/api/sessions']) {
      assert.deepEqual(call(path,{messages:[msg]}).forwarded.messages,[{role:'user',content:'2x=4'}]);
      assert.equal(call(path,{messages:[{...msg,content:'changed'}]}).statusCode,422);
      assert.equal(call(path,{messages:[{role:'user',content:'unverified'}]}).statusCode,422);
    }
    assert.deepEqual(call('/api/child/oge-diagnostic',{pages:[msg]}).forwarded,{pages:['2x=4']});
    assert.equal(call('/api/chat',{messages:[{...msg,image:true}]}).forwarded.hasVerifiedImage,true);
    assert.equal(call('/api/chat',{messages:[{...msg,image:true},msg]}).forwarded.hasVerifiedImage,false);
    assert.equal((await screen({text:'hi'},true)).statusCode,403);
    const largePhoto={text:'',image:{mimeType:'image/jpeg',data:Buffer.alloc(4*1024*1024,120).toString('base64')}};
    assert.equal((await screen(largePhoto)).statusCode,200);
    assert.equal((await screen({text:'',image:{...largePhoto.image,data:'AAAA\nAAA'}})).statusCode,400);
    largePhoto.image.data=Buffer.alloc(4*1024*1024+1,120).toString('base64');
    assert.equal((await screen(largePhoto)).statusCode,413);
    assert.equal((await screen({text:'person@example.com'})).statusCode,422);
    mode='review';assert.equal((await screen({text:'hi'})).statusCode,422);
    for (const text of ['а) 43/7', 'a) 43/7', '−2,5', '4', 'Начни.', 'Готов к следующему заданию.']) {
      const review = await screen({text});
      assert.equal(review.statusCode,422);
      assert.equal(JSON.parse(review.body).proof,undefined);
    }
    mode='allow';
    const fraction = 'а) 43/7';
    const {proof} = JSON.parse((await screen({text:fraction})).body);
    const turn = {role:'user',content:fraction,proof};
    assert.equal(call('/api/chat',{messages:[turn]}).forwarded.messages[0].content,fraction);
    assert.equal(call('/api/chat',{messages:[{...turn,content:fraction+'1'}]}).statusCode,422);
    for(const text of [fraction+' person@example.org',fraction+' 8 900 000 00 00'])
      assert.equal((await screen({text})).statusCode,422);
    mode='down';
    assert.equal((await screen({text:fraction})).statusCode,503);
    assert.equal((await screen(photo)).statusCode,503);
  } finally {globalThis.fetch=original;}
});
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('browser sends original photos only to the Russian function and reuses its decision',async()=>{
  const calls=[];
  const context=vm.createContext({crypto:globalThis.crypto,TextEncoder,fetch:async(url,opts)=>{
    calls.push({url,body:JSON.parse(opts.body)});
    if(url==='/api/privacy-ticket')return Response.json({endpoint:'https://functions.yandexcloud.net/test',expires:1,ticket:'stub'});
    if(url.startsWith('https://functions.'))return Response.json({text:'2x=4',proof:'test-signature'});
    return Response.json({ok:true});
  }});
  const client=vm.runInContext(readFileSync(new URL('../public/privacy-filter.js',import.meta.url),'utf8')+'\nprivacyFilter',context);
  const image={data:'PRIVATE_TEST_IMAGE',mimeType:'image/png'};
  const msg=await client.check({image});
  for(const path of ['/api/chat','/api/sessions','/api/demo'])
    await client.post(path,{body:JSON.stringify({messages:[{role:'user',content:msg.content}]})});
  await client.post('/api/child/oge-diagnostic',{body:JSON.stringify({images:[{data:image.data,mediaType:image.mimeType}]})});
  // Chat consumes the preflight; a new demo submission needs a fresh verdict.
  assert.equal(calls.filter(c=>c.url.startsWith('https:')).length,2);
  assert.equal(calls.filter(c=>c.url.startsWith('https:') && JSON.stringify(c.body).includes(image.data)).length,1);
  assert.equal(calls.filter(c=>c.url.startsWith('/') && JSON.stringify(c.body).includes(image.data)).length,0);
  assert.deepEqual(calls.at(-1).body.pages,[{content:'2x=4',proof:'test-signature'}]);
});

import { screenMessage } from './filter.mjs';

test('even a short answer or lesson command requires final Yandex ALLOW', async () => {
  for (const text of ['а) 43/7','a) 43/7','4','−3/2','Начни.','Начинаем финальный тест.','а) 43/7 Меня зовут Ира']) {
    for (const verdict of ['ALLOW','REVIEW','BLOCK','UNKNOWN','PARTIAL','DOWN']) {
      let calls=0;
      const request=async (url,options)=>{
        calls++;
        assert.equal(JSON.parse(options.body).messages[1].text,text);
        if (verdict==='DOWN') return new Response(null,{status:503});
        return Response.json({result:{alternatives:[{
          status:verdict==='PARTIAL'?'ALTERNATIVE_STATUS_TRUNCATED':'ALTERNATIVE_STATUS_FINAL',
          message:{text:verdict==='PARTIAL'?'ALLOW':verdict}
        }]}});
      };
      const result=screenMessage({text},{iamToken:'test',folderId:'test',request});
      if(verdict==='DOWN') await assert.rejects(result,/HTTP 503/);
      else assert.equal((await result).status,verdict==='ALLOW'?'allowed':verdict==='BLOCK'?'blocked':'review');
      assert.equal(calls,1);
    }
  }
});

test('repeating an answer requires a fresh verdict even after a successful send', async () => {
  let checks=0, sent=0;
  const context=vm.createContext({crypto:globalThis.crypto,TextEncoder,fetch:async url=>{
    if(url==='/api/privacy-ticket') return Response.json({endpoint:'https://functions.yandexcloud.net/test',expires:1,ticket:'stub'});
    if(url.startsWith('https:')) return ++checks===1
      ? Response.json({text:'а) 43/7',proof:'fixture'})
      : Response.json({status:'blocked'},{status:422});
    sent++;
    return Response.json({});
  }});
  const client=vm.runInContext(readFileSync(new URL('../public/privacy-filter.js',import.meta.url),'utf8')+'\nprivacyFilter',context);
  const post=()=>client.post('/api/chat',{body:JSON.stringify({messages:[{role:'user',content:'а) 43/7'}]})});
  await client.check({text:'а) 43/7'});
  await post();
  await assert.rejects(post(),/персональные данные/);
  assert.equal(checks,2);
  assert.equal(sent,1);
});
