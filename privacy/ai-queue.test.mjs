import test from 'node:test';
import assert from 'node:assert/strict';
import {makeQueue} from './ai-queue.mjs';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const ok=i=>({ok:true,status:200,json:async()=>i});
const limit=(seconds='0')=>({status:429,headers:{get:()=>seconds}});
test('50 callers receive their own results, two throttled, shared cooldown',async()=>{
 const run=makeQueue({spacing:2,parallel:4});
 let peak=0,active=0,calls=0;
 const start=Date.now();
 const ids=Array.from({length:50},(_,i)=>i);
 const got=await Promise.all(ids.map(i=>run(async()=>{
   const n=++calls;
   peak=Math.max(peak,++active);
   await delay(12);active--;
   return n===8||n===9?limit():ok(i);
 })));
 assert.deepEqual(got,ids);
 assert.equal(calls,52);assert(peak<=4);assert(Date.now()-start>=1000);
});
test('bounded backlog and timeout never execute stale work',async()=>{
 const run=makeQueue({parallel:1,capacity:1,waitMs:40,spacing:0});
 let calls=0;
 const first=run(async()=>{await delay(80);return ok(1)});
 const second=run(()=>{calls++;return ok(2)});
 await assert.rejects(run(()=>ok(3)),{code:'AI_BUSY'});
 await assert.rejects(second,{code:'AI_BUSY'});
 await first;assert.equal(calls,0);
 assert.equal(await run(()=>ok(4)),4);
});
test('do not replay other failures or ignore long Retry-After',async()=>{
 const run=makeQueue({spacing:0});let calls=0;
 await assert.rejects(run(()=>{calls++;return {status:401,ok:false}}),/401/);
 await assert.rejects(run(()=>{calls++;return limit('120')}),{code:'AI_BUSY'});
 assert.equal(calls,2);
});
test('stop after two retries',async()=>{
 let count=0;
 await assert.rejects(makeQueue()(()=>{count++;return limit()}),{code:'AI_BUSY'});
 assert.equal(count,3);
});
