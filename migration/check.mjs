// docker compose exec -T app node --input-type=module < check.mjs
import {createPrivateDatabase} from './privacy/ru-db.mjs';
import {createClient} from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import {randomUUID} from 'node:crypto';
const db=createPrivateDatabase(createClient);
const base='http://127.0.0.1:3000';
const email=randomUUID()+'@example.invalid', password=randomUUID();
function check(ok,label){if(!ok)throw Error(label); console.log('OK',label)}
for(const path of ['/health','/app','/vendor/katex/katex.min.js','/vendor/katex/katex.min.css','/vendor/katex/contrib/auto-render.min.js','/mathlore-assets/map.webp',...[1,2,3,4,7,8,9].map(n=>'/mathlore-assets/bg-'+n+(n<5?'.webp':'.jpg'))]){
 const res=await fetch(base+path,{redirect:'error'});
 check(res.ok && (await res.arrayBuffer()).byteLength>0,path)
}
const anon=await fetch('http://db-api:3000/tasks?limit=0');
check([401,403].includes(anon.status),'anonymous DB requests blocked');
const result=await db.from('tasks').select('*',{head:true,count:'exact'});
check(!result.error && result.count>0,'database read');
const login=p=>fetch(base+'/api/auth/parent-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:p})});
const inserted=await db.from('parents').insert({name:'Test',email,password_hash:await bcrypt.hash(password,10),token_balance:0}).select('id').single();
check(!inserted.error,'synthetic account');
try{
 check((await login('wrong')).status===401,'wrong password rejected');
 const r=await login(password);const {token}=await r.json();check(r.ok && token,'login');
 const children=await fetch(base+'/api/parent/children',{headers:{authorization:'Bearer '+token}});
 const data=await children.json();check(children.ok && Array.isArray(data)&&data.length===0,'new account sees no children');
}finally{
 const deleted=await db.from('parents').delete({count:'exact'}).eq('id',inserted.data.id).eq('email',email);
 check(!deleted.error && deleted.count===1,'test account removed');
}
