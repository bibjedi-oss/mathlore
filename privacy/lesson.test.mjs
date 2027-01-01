import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { claudeLesson, DEFAULT_CLAUDE } from "./lesson.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const env = {
  POLZA_API_KEY: "test-only", APP_URL: "https://example.org",
  FILTER_URL: "https://functions.yandexcloud.net/test",
  FILTER_VERIFY_KEY: publicKey.export({format:"der",type:"spki"}).toString("base64"),
  FILTER_TICKET_SIGN_KEY: privateKey.export({format:"der",type:"pkcs8"}).toString("base64")
};
import {installPrivacyFilter} from "./render.mjs";
Object.assign(process.env,env);
const routes=new Map();
installPrivacyFilter({post:(path,fn)=>routes.set(path,fn)});
function approved(content="а) 43/7") {
  const proof=sign(null,Buffer.from(content),privateKey).toString("base64url");
  const req={body:{messages:[{role:"user",content,proof,image:true}]}};
  routes.get("/api/chat")(req,{set(){}},()=>{});
  return req.body.messages;
}
const lesson={model:DEFAULT_CLAUDE,system:include=>"Правила учителя: "+include("Вычисли 2+2"),messages:approved()};
function simulate(rejectAt = 0, broken = false) {
  const checks = [], sent = [];
  async function request(url, options) {
    assert.equal(options.redirect, "error");
    const body = JSON.parse(options.body);
    if (url === env.FILTER_URL) {
      const { text } = JSON.parse(body.payload);
      checks.push(text);
      if (checks.length === rejectAt) return {status:422,ok:false};
      const proof = sign(null, Buffer.from(broken ? "other" : text), privateKey).toString("base64url");
      return Response.json({text,proof});
    }
    assert.equal(url, "https://polza.ai/api/v1/chat/completions");
    sent.push(body);
    return Response.json({choices:[{message:{content:"Верно!"}}], usage:{prompt_tokens:12,completion_tokens:2}});
  }
  return {env, request, checks, sent};
}

test("approved answers are never sent back to Yandex with the lesson prompt",async()=>{
  const deps=simulate();
  await claudeLesson(lesson,deps);
  await claudeLesson({...lesson,messages:approved("42")},deps);
  assert.deepEqual(deps.checks,["Вычисли 2+2"]);
  assert.deepEqual(deps.sent[0].messages,[{role:"system",content:"Правила учителя: Вычисли 2+2"},{role:"user",content:"а) 43/7"}]);
  assert.equal(deps.sent.length,2);
});
test("an unverified copy, mutation, contacts or a client prompt cannot reach Polza",async()=>{
  assert.throws(()=>{lesson.messages[0].content="changed"});
  for(const change of [{messages:[...lesson.messages]},{system:"untrusted"},
      {system:include=>include("mail@example.org")},{model:"other"}]){
    const deps=simulate();
    await assert.rejects(claudeLesson({...lesson,...change},deps));
    assert.equal(deps.sent.length,0);
  }
});
test("lesson material may hold large numbers but not a phone",async()=>{
  const maths=simulate();
  await claudeLesson({...lesson,system:include=>include("Вычисли: 1 800 000 - 900 000")},maths);
  assert.equal(maths.sent.length,1);
  const phone=simulate();
  await assert.rejects(claudeLesson({...lesson,system:include=>include("Звоните 8 900 000-00-00")},phone),{code:"privacy_blocked"});
  assert.equal(phone.checks.length+phone.sent.length,0);
});
test("unapproved material, invalid signature, later chunk error and missing key stop delivery",async()=>{
  const input={...lesson,system:include=>include("я".repeat(8001))};
  for (const deps of [simulate(1),simulate(0,true),simulate(2),{...simulate(),env:{...env,POLZA_API_KEY:""}}]) {
    await assert.rejects(claudeLesson(input,deps));
    assert.equal(deps.sent.length,0);
  }
});
test("provider failure does not trigger a fallback",async()=>{
  const urls=[];
  await assert.rejects(claudeLesson({...lesson,system:()=>"Fixed instructions"},{env,request:async url=>{
    urls.push(url);return new Response(null,{status:500});
  }}));
  assert.deepEqual(urls,["https://polza.ai/api/v1/chat/completions"]);
});
