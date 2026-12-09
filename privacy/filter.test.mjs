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
    mode='down';assert.equal((await screen(photo)).statusCode,503);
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
  assert.equal(calls.filter(c=>c.url.startsWith('https:')).length,1);
  assert.equal(calls.filter(c=>c.url.startsWith('/') && JSON.stringify(c.body).includes(image.data)).length,0);
  assert.deepEqual(calls.at(-1).body.pages,[{content:'2x=4',proof:'test-signature'}]);
});
