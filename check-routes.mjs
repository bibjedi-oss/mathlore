import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import * as ru from "./privacy/ru-ai.mjs";
import * as lesson from "./privacy/lesson.mjs";
import {ReportPrivacyError} from "./privacy/report.mjs";
import {runInNewContext} from "node:vm";
const src=readFileSync("server.js","utf8");
function part(a,b){const i=src.indexOf(a),j=src.indexOf(b,i);assert(i>=0&&j>i);return src.slice(i,j)}
const code=[part("const MODELS =", "const supabase ="),part("let currentModel =", "// Курс токенов"),part("function buildMotivationalPrompt", "const DEMO_SYSTEM"),part('app.post("/api/chat"', "// ── Admin"),part('app.get("/api/admin/model"', "// ── Tutor auth")].join("\n");
const env=Object.fromEntries(["POLZA_API_KEY","FILTER_TICKET_SIGN_KEY","FILTER_VERIFY_KEY","FILTER_URL","APP_URL","YANDEX_API_KEY","YANDEX_FOLDER_ID"].map(k=>[k,"mock"]));
function setup(db){
 const routes={};
 const app={post:(p,auth,f)=>routes["POST"+p]=f,get:(p,auth,f)=>routes["GET"+p]=f};
 const supabase={from(table){
  return {select(){return this},eq(k,v){this.key=v;return this},single(){return {data:{token_balance:100}}},update(o){db.debits.push(o.token_balance);return this},
   maybeSingle(){return db.down?{error:true}:{data:{value:db[this.key]}}},upsert(o){if(db.down)return {error:true};db[o.key]=o.value;return {}}}
 }};
 const provider=async p=>{db.calls.push(p.model);return {usage:{input_tokens:2,output_tokens:3},content:[{type:"text",text:"OK"}]}};
 runInNewContext(code,{installPolzaKey(){},...ru,...lesson,process:{env},app,requireAuth:()=>null,supabase,polzaReady:()=>lesson.polzaReady(env),claudeLesson:provider,createRuChat:provider,ReportPrivacyError,console:{error(){},warn(){}}});
 return async (p,body={})=>{let response={code:200,status(c){this.code=c;return this},json(o){this.data=o}};await routes[p]({user:{parentId:1},body},response);return response}
}
const chat="POST/api/chat",save="POST/api/admin/model",get="GET/api/admin/model";
const payload={messages:[{role:"user",content:"2+2"}]};
let db={calls:[],debits:[]},send=setup(db);
assert.equal((await send(get)).data.model,ru.DEFAULT_RU_MODEL);
assert.equal((await send(save,{model:lesson.DEFAULT_CLAUDE})).code,200);
assert.equal((await send(chat,payload)).code,200);
assert.deepEqual(db.calls,[lesson.DEFAULT_CLAUDE]);assert.deepEqual(db.debits,[95]);
assert.equal((await send(save,{model:"other"})).code,400);
assert.equal((await send(save,{model:ru.DEFAULT_RU_MODEL})).code,200);
send=setup(db);
assert.equal((await send(get)).data.model,ru.DEFAULT_RU_MODEL);
await send(chat,payload);assert.equal(db.calls.at(-1),ru.DEFAULT_RU_MODEL);
db.down=true;
assert.equal((await send(save,{model:lesson.DEFAULT_CLAUDE})).code,503);
assert.equal((await send(get)).data.model,ru.DEFAULT_RU_MODEL);
console.log("PASS model selection, restart, failed update, single charge");
send=setup(db);
assert.equal((await send(chat,payload)).code,503);
assert.equal(db.calls.length,2);
db.down=false;
assert.equal((await send(chat,payload)).code,200,"lesson should recover when database returns");
assert.equal(db.calls.at(-1),ru.DEFAULT_RU_MODEL);
console.log("PASS database recovery");
