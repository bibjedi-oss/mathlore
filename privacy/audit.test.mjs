import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import {trackChat,audit} from './audit.mjs';
test('only approved answers persist, once per request; old files expire', t=>{
  const dir=mkdtempSync(join(tmpdir(),'archi-log-'));
  process.env.PRIVACY_LOG_DIR=dir;
  t.after(()=>{delete process.env.PRIVACY_LOG_DIR;rmSync(dir,{recursive:true,force:true})});
  writeFileSync(join(dir,'2001-01-01.jsonl'),'old');
  for(const status of [200,422,503]){
    const req={body:{messages:[{content:"secret"}]}};
    const res=Object.assign(new EventEmitter(),{set(){},statusCode:status});
    trackChat(req,res);
    req.privacyLog.answer=status===200?'а) 43/7':'secret';
    res.emit('finish');res.emit('close');
  }
  audit('image','personal_data',{answer:'secret'});
  assert.equal(readdirSync(dir).length,1);
  const file=join(dir,readdirSync(dir)[0]);
  const data=readFileSync(file,'utf8');
  assert.doesNotMatch(data,/secret/);
  const rows=data.trim().split('\n').map(l=>JSON.parse(l));
  assert.equal(rows.length,4);
  assert.equal(rows[0].answer,'а) 43/7');
  if(process.platform!=='win32')assert.equal(statSync(file).mode&511,384);
});
