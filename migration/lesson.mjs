import {createPrivateDatabase} from './privacy/ru-db.mjs';
import {createClient} from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import {randomUUID,createHash} from 'node:crypto';
const db=createPrivateDatabase(createClient),base='http://127.0.0.1:3000/api/',password=randomUUID(),email=randomUUID()+'@example.invalid',name='Test'+randomUUID().slice(0,8);
const post=async(path,body,token)=>{
 const r=await fetch(path.startsWith('https:')?path:base+path,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:process.env.APP_URL,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
 console.log(path.split('/').pop(),r.status);if(!r.ok)throw Error('request failed');return r.json()
};
async function message(role,text){
 const payload=JSON.stringify({text});
 const {ticket,expires}=await post('privacy-ticket',{digest:createHash('sha256').update(payload).digest('hex')});
 const {proof,text:content}=await post(process.env.FILTER_URL,{ticket,expires,payload});
 if(content!==text||!proof)throw Error('missing proof');return {role,content,proof}
}
const password_hash=await bcrypt.hash(password,10);
async function insert(table,obj){
 const r=await db.from(table).insert(obj).select('id').single();
 if(r.error)throw Error(table+' '+r.error.code);return r.data.id
}
const pid=await insert('parents',{email,name:'Test',password_hash,token_balance:100000});
let cid;
try{
 cid=await insert('children',{name,password_hash,parent_id:pid});
 const p=(await post('auth/parent-login',{email,password})).token;
 const c=(await post('auth/child-login',{childName:name,password})).token;
 const messages=[await message('user','Я сложил 17 и 25 и получил 42. Правильно?')];
 const topic='Сложение',topicId='test-addition';
 const {reply}=await post('chat',{messages,topic,topicId,phase:'theory',noTextbook:true},c);
 if(!reply?.trim())throw Error('empty reply');
 console.log('reply',reply.slice(0,100));
 messages.push(await message('assistant',reply));
 const {id}=await post('sessions',{messages,topicId,topicLabel:topic,phase:'theory'},c);
 const saved=await fetch(base+'sessions/'+topicId,{headers:{Authorization:'Bearer '+c}});
 if(!saved.ok)throw Error('resume failed');
 const row=await saved.json();
 if(row.phase!=='theory'||row.messages.length!==messages.length||row.messages.some((m,i)=>m.role!==messages[i].role||m.content!==messages[i].content||Object.keys(m).length!==2))throw Error('history mismatch');
 const again=await post('sessions',{messages,topicId,topicLabel:topic,phase:'done'},c);
 if(!id||again.id!==id)throw Error('duplicate lesson');
 console.log('resume and update OK');
 const {summary}=await post('parent/session/'+id+'/summary',{},p);
 if(!summary?.startsWith('Пока недостаточно ответов ученика'))throw Error('unexpected short report');
 console.log('summary',summary.slice(0,140));
}finally{
 for(const [table,k,v] of [['topic_sessions','child_id',cid],['children','id',cid],['parents','id',pid]]){
 if(!v)continue;
 const r=await db.from(table).delete({count:'exact'}).eq(k,v);
 console.log('cleanup',table,r.error?.code||r.count);
 if(r.error||r.count!==1)process.exitCode=1;
 }
}
