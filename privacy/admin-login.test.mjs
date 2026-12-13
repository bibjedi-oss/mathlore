import {adminLogin} from './admin-login.mjs';
import {scryptSync} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
test('admin login checks password, limits attempts and fails closed',async()=>{
 const email='admin@example.invalid',password='synthetic password';
 const salt=Buffer.alloc(16);
 const hash=scryptSync(password,salt,64,{N:65536,r:8,p:1,maxmem:128*1024*1024});
 const env={ADMIN_EMAIL:email,ADMIN_SCRYPT:salt.toString('hex')+':'+hash.toString('hex')};
 const login=adminLogin(()=> 'test-token',env);
 const check=async body=>{
   let code=200;
   const data=await login({body},{set(){},status(n){code=n;return this},json(x){return x}});
   if(code!==200)assert(!data.token);
   else assert.equal(data.token,'test-token');
   return code;
 };
 assert.equal(await check({email,password}),200);
 assert.equal(await check({email,password:[]}),401);
 assert.equal(await check({email:'other',password}),401);
 for(let i=0;i<9;i++)assert.equal(await check({email,password:'wrong'}),401);
 assert.equal(await check({email,password}),429);
 delete env.ADMIN_SCRYPT;
 assert.equal(await check({email,password}),503);
});
