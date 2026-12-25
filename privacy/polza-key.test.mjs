import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {installPolzaKey} from './polza-key.mjs';

const key='fake-test-token-123';
const success={ok:true,json:async()=>({choices:[{message:{content:'4'}}],usage:{prompt_tokens:12,completion_tokens:1}})};
function setup(env,request){
  let handler;
  const admin=()=>{};
  installPolzaKey({post(path,guard,fn){
    assert.equal(path,'/api/admin/polza-key');
    assert.equal(guard,admin);
    handler=fn;
  }},admin,{env,request});
  return async (value=key, model=undefined)=>{
    const res={code:200,set(){},status(code){this.code=code;return this},json(data){
      assert.ok(!JSON.stringify(data).includes(key));
      return this.code;
    }};
    return handler({is:()=>true,body:{key:value,model}},res);
  };
}
test('Polza: check, persist and reload, keep previous key on rejection',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'polza-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const env={POLZA_KEY_DIR:dir};
  let calls=0;
  const send=setup(env,async(url,o)=>{
    calls++;
    assert.equal(url,'https://polza.ai/api/v1/chat/completions');
    assert.equal(o.redirect,'error');
    assert.equal(o.headers.Authorization,'Bearer '+key);
    assert.ok(!o.body.includes(key));
    assert.equal(JSON.parse(o.body).messages.length,1);
    return success;
  });
  assert.equal(await send('bad'),400);
  assert.equal(await send(key,'unknown'),400);
  assert.equal(calls,0);
  assert.equal(await send(),200);
  assert.equal(env.POLZA_API_KEY,key);
  if(process.platform!=='win32') assert.equal(statSync(join(dir,'polza.key')).mode&511,384);
  for(const [result,code] of [[{status:401},400],[{status:402},400],[{status:429},429],[{ok:true,json:async()=>({})},502]]){
    assert.equal(await setup(env,async()=>result)(key+'2'),code);
    assert.equal(env.POLZA_API_KEY,key);
  }
  delete env.POLZA_API_KEY;
  setup(env);
  assert.equal(env.POLZA_API_KEY,key);
  assert.equal(await setup({POLZA_KEY_DIR:join(dir,'missing')},async()=>success)(),503);
  assert.equal(await setup({})(),503);
});
