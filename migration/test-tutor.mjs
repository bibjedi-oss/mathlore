// Run from the application container with node --input-type=module on stdin.
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import {createPrivateDatabase} from './privacy/ru-db.mjs';
import {createClient} from '@supabase/supabase-js';
const db=createPrivateDatabase(createClient);
const email='tutor-'+randomBytes(4).toString('hex')+'@example.invalid';
const password=randomBytes(18).toString('base64url');
const {data,error}=await db.from('tutors').insert({email,password_hash:await bcrypt.hash(password,10),name:'Тестовый репетитор',token_balance:0}).select('id').single();
if(error) throw Error(error.code);
console.log('Created:', email);
const post=await fetch('http://127.0.0.1:3000/api/auth/tutor-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
if(post.ok){
 const {token}=await post.json();
 const me=await fetch('http://127.0.0.1:3000/api/tutor/me',{headers:{authorization:'Bearer '+token}});
 console.log('Login OK, tutor profile HTTP',me.status);
} else console.log('Login HTTP',post.status);
console.log('Password:',password);
