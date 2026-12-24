from pathlib import Path
import subprocess as sp,sys,tempfile,shutil
rev=sys.argv[1]
def git(r):
    return sp.check_output(['git','show',r+':server.js']).decode()
assert Path('server.js').read_text()==git('d814bea59e')
srv=git(rev)
a=Path('public/app.js').read_text()
assert 'title="${c}"' in a
a=a.replace('title="${c}"',r"""title="${String(c).replaceAll("&","&amp;").replaceAll('"',"&quot;")}""" + '"')
def node(body,check=False):
    sp.run(['docker','exec','-i','migration-app-1','node','--input-type=module']+(['--check'] if check else []),input=body,text=True,check=True)
node(a,True)
node(srv,True)
node("""
import {createPrivateDatabase} from './privacy/ru-db.mjs';
import {createClient} from '@supabase/supabase-js';
import {verify,sign,generateKeyPairSync,createPublicKey} from 'node:crypto';
import assert from 'node:assert/strict';
const db=createPrivateDatabase(createClient);
const {error}=await db.from('tutor_plan_items').select('material').limit(0);
assert(!error,error?.code);
const {privateKey, publicKey}=generateKeyPairSync('ed25519');
process.env.FILTER_VERIFY_KEY=publicKey.export({format:'der',type:'spki'}).toString('base64');
const fields=['Дроби','Числитель\\nЗнаменатель','1/2+1/3','1/2+1/4\\n2/3+1/3'].map(content=>({content,proof:sign(null,Buffer.from(content),privateKey).toString('base64url')}));
"""+srv[srv.index('function readMaterial'):srv.index('app.get("/api/child/assigned"')]+"""
const m=readMaterial(fields);
assert.equal(m.concepts.length,2);
assert.equal(m.homework.length,2);
assert.equal(m.example,'1/2+1/3');
fields[2].content='changed';
assert.equal(readMaterial(fields),null);
assert.equal(readMaterial(fields.slice(1)),null);
const filters={};
const supabase={from(table){return {select(){return this},eq(k,v){filters[table+k]=v;return this},single(){return {data:{tutor_id:'t'}}},not(){return this},order(){return {data:[]}}}}};
await assigned({id:'c',parentId:'p'},'lesson-1');
assert.deepEqual(filters,{parentsid:'p',tutor_plan_itemschild_id:'c',tutor_plan_itemstutor_id:'t',tutor_plan_itemstopic_id:'lesson-1'});
console.log('DB, signatures, materials and assignment scope OK');
""")
src={'server.js':srv,'public/app.js':a}
for path in ['public/index.html','public/sw.js']:
    src[path]=Path(path).read_text().replace('app.js?v=35','app.js?v=36').replace('archimath-v19','archimath-v20')
backup=Path(tempfile.mkdtemp(dir='/opt',prefix='lesson-test-'))
for path in src: shutil.copy2(path,backup)
for path,v in src.items(): Path(path).write_text(v)
print('READY')
