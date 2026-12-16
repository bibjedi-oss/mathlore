import {createPrivateDatabase} from './privacy/ru-db.mjs';
import {createClient} from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import {randomUUID,sign,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
if(!process.env.LOAD_TEST_KEY)throw Error('Requires disposable rehearsal stack');
const db=createPrivateDatabase(createClient), password=randomUUID(), password_hash=await bcrypt.hash(password,10);
const users=Array.from({length:50},(_,i)=>({id:randomUUID(),name:'Bench'+i,balance:10000+i}));
async function seed(table,rows){
 const {error}=await db.from(table).insert(rows);if(error)throw Error(table+error.code);
}
await seed('parents',users.map(u=>({id:u.id,name:u.name,email:u.id+'@example.invalid',token_balance:u.balance,password_hash})));
await seed('children',users.map(u=>({name:u.name,parent_id:u.id,password_hash})));
async function api(u,path,body){
 const r=await fetch('http://127.0.0.1:3000/api/'+path,{method:body?'POST':'GET',headers:{Origin:process.env.APP_URL,'Content-Type':'application/json',...(u.token?{Authorization:'Bearer '+u.token}:{})},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('http'+r.status);return r.json();
}
async function wave(label,fn){
 const times=[],errors={};
 await Promise.all(users.map(async u=>{
 const t=performance.now();
 try{await fn(u);times.push(Math.round(performance.now()-t))}
 catch(e){const code=e.code||e.message.slice(0,20);errors[code]=(errors[code]||0)+1}
 }));
 times.sort((a,b)=>a-b);
 console.log(label,times.length,'ms median/p95/max',times[24],times[47],times.at(-1),errors);
 if(times.length!==50)throw Error('failed wave');
}
await wave('login',async u=>{u.token=(await api(u,'auth/child-login',{childName:u.name,password})).token;assert(u.token)});
await wave('balance',async u=>assert.equal((await api(u,'child/balance')).tokenBalance,u.balance));
const key=Buffer.from(process.env.LOAD_TEST_KEY,'base64').toString();
for(const u of users){
 u.messages=Array.from({length:20},(_,i)=>{
 const content='17 + 25 = 42. '+u.balance+' + '+i;
 return {role:i%2?'assistant':'user',content,proof:sign(null,Buffer.from(content),key).toString('base64url')};
 });
}
for(let n=1;n<=3;n++){
 await wave('ticket'+n,async u=>assert((await api(u,'privacy-ticket',{digest:createHash('sha256').update(u.name).digest('hex')})).ticket));
 await wave('save'+n,async u=>{
 const {id}=await api(u,'sessions',{topicId:'bench',topicLabel:'Math',phase:n===3?'done':'theory',messages:u.messages});
 assert(id);if(u.lesson)assert.equal(id,u.lesson);u.lesson=id;
 });
 await wave('resume'+n,async u=>{
 const saved=await api(u,'sessions/bench');
 assert.equal(saved.phase,n===3?'done':'theory');
 assert.deepEqual(saved.messages,u.messages.map(({role,content})=>({role,content})));
 });
}
assert.equal(new Set(users.map(u=>u.lesson)).size,50);
console.log('PASS 550 requests, 50 isolated lessons');
