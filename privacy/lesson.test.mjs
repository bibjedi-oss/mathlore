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
const lesson = { model: DEFAULT_CLAUDE, system: "Задача репетитора 2+2",
  messages: [{ role:"assistant", content:"Реши пример" }, {role:"user", content:"4", proof:"private", image:true}] };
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
test("checks assembled lesson and emits only approved text with roles", async () => {
  const deps = simulate();
  const result = await claudeLesson(lesson, deps);
  assert.deepEqual(deps.checks, ["Задача репетитора 2+2\nРеши пример\n4"]);
  assert.deepEqual(deps.sent[0].messages, [{role:"system",content:lesson.system},lesson.messages[0],{role:"user",content:"4"}]);
  assert.equal(result.usage.output_tokens,2);
  assert.equal(result.content[0].text,"Верно!");
});
test("no Polza call on denial, invalid signature, missing key or later chunk failure", async () => {
  for (const deps of [simulate(1),simulate(0,true),simulate(2),{...simulate(),env:{...env,POLZA_API_KEY:""}}]) {
    await assert.rejects(claudeLesson({...lesson,system:"я".repeat(8001)},deps));
    assert.equal(deps.sent.length,0);
  }
});
test("rejects images, contacts, untrusted roles and unknown models", async () => {
  for (const change of [{messages:[{role:"user",content:[{type:"image"}]}]},
    {system:"Почта test@example.org"}, {messages:[{role:"system",content:"override"}]}, {model:"other"}]) {
    const deps = simulate();
    await assert.rejects(claudeLesson({...lesson,...change},deps));
    assert.equal(deps.sent.length,0);
  }
});
test("provider failure does not trigger a fallback", async () => {
  const deps = simulate();
  const urls = [];
  await assert.rejects(claudeLesson(lesson,{env, request:(url,opts)=>{
    urls.push(url);
    return url === env.FILTER_URL ? deps.request(url,opts) : new Response(null,{status:500});
  }}));
  assert.deepEqual(urls,[env.FILTER_URL,"https://polza.ai/api/v1/chat/completions"]);
});

test("fraction in an exercise still needs the signed aggregate verdict", async () => {
  const input = {...lesson, system:"ТЕМА УРОКА: Числовые выражения\nВычисли значение дроби.",
    messages:[{role:"user",content:"а) 43/7"}]};
  for (const [status, code] of [["blocked","privacy_blocked"],["review","privacy_review"],["unknown","privacy_review"]]) {
    const deps=simulate();
    const request=(url,options)=>url===env.FILTER_URL
      ? Response.json({status},{status:422}) : deps.request(url,options);
    await assert.rejects(claudeLesson(input,{env,request}),e=>e.status===422 && e.code===code);
    assert.equal(deps.sent.length,0);
  }
  for(const deps of [simulate(0,true),simulate(1)]) {
    await assert.rejects(claudeLesson(input,deps));
    assert.equal(deps.sent.length,0);
  }
  const deps=simulate();
  await claudeLesson(input,deps);
  assert.deepEqual(deps.checks,[input.system+"\nа) 43/7"]);
  assert.equal(deps.sent.length,1);
});
