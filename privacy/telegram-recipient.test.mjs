import assert from 'node:assert/strict';
import test from 'node:test';
import { createTelegramRecipientResolver } from './telegram-recipient.mjs';

function database(value) {
  const saved=[];
  return { saved, from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:value?{value:JSON.stringify(value)}:null,error:null})})}),upsert:async row=>{saved.push(row);return{error:null};}}) };
}
const token='123456:fake-test-token';
test('private recipient is bound only to the configured Telegram username and only from /start',async()=>{
  const db=database();let calls=0;
  const resolve=createTelegramRecipientResolver({db,token,username:'@bibikin',request:async(url)=>{
    calls++;
    if(url.endsWith('/getWebhookInfo'))return Response.json({ok:true,result:{url:''}});
    return Response.json({ok:true,result:[
      {message:{chat:{type:'private',id:10},from:{id:10,is_bot:false,username:'someone_else'},text:'/start'}},
      {message:{chat:{type:'group',id:20},from:{id:20,is_bot:false,username:'bibikin'},text:'/start'}},
      {message:{chat:{type:'private',id:30},from:{id:30,is_bot:false,username:'bibikin'},text:'not a start'}},
      {message:{chat:{type:'private',id:40},from:{id:40,is_bot:false,username:'bibikin'},text:'/start'}}
    ]});
  }});
  assert.equal(await resolve(),'40');assert.equal(await resolve(),'40');assert.equal(calls,2);
  assert.equal(db.saved.length,1);assert.deepEqual(JSON.parse(db.saved[0].value),{username:'bibikin',chatId:'40'});
  assert.equal(JSON.stringify(db.saved).includes('not a start'),false);assert.equal(JSON.stringify(db.saved).includes(token),false);
});
test('the verified recipient survives restart without another Telegram request',async()=>{
  const resolve=createTelegramRecipientResolver({db:database({username:'bibikin',chatId:'40'}),token,username:'bibikin',request:async()=>{throw Error('must not fetch')}});
  assert.equal(await resolve(),'40');
});
test('existing webhooks and mismatched private senders are not overridden',async()=>{
  const db=database();
  const blocked=createTelegramRecipientResolver({db,token,username:'bibikin',request:async()=>Response.json({ok:true,result:{url:'https://existing.example.invalid'}})});
  assert.equal(await blocked(),null);assert.equal(db.saved.length,0);
  const mismatch=createTelegramRecipientResolver({db,token,username:'bibikin',request:async url=>Response.json({ok:true,result:url.endsWith('/getWebhookInfo')?{url:''}:[{message:{chat:{type:'private',id:20},from:{id:10,is_bot:false,username:'bibikin'},text:'/start'}}]})});
  assert.equal(await mismatch(),null);assert.equal(db.saved.length,0);
});
