import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, verify, createHash } from "node:crypto";
import { buildReportInput, checkedReport, ReportPrivacyError } from "./report.mjs";

const childName = "Василий Примеров";
const id = "baec6752-9e02-44da-84f1-b904c2e564c0";
test("report strips names and IDs, preserves math and checks one assembled payload", async () => {
  const report = buildReportInput([{ topic_label: "Уравнения", phase: "done", messages: [
    { role: "user", content: "Василий Примеров: 2x=4" },
    { role: "assistant", content: "Верно, ВАСИЛИЙ. " + id }
  ] }], { childName, grade: 7 });
  for (const privateValue of ["Василий", "Примеров", "ВАСИЛИЙ", id]) assert.ok(!report.includes(privateValue));
  assert.match(report,/2x=4/);
  assert.doesNotMatch(report,/Класс:/);
  assert.match(report,/Тем начато: 1, завершено: 1/);
  const ticket = generateKeyPairSync("ed25519"), proof = generateKeyPairSync("ed25519");
  const env = {
    FILTER_URL: "https://functions.yandexcloud.net/test",
    APP_URL: "https://archimath.example/app",
    FILTER_TICKET_SIGN_KEY: ticket.privateKey.export({type:"pkcs8",format:"der"}).toString("base64"),
    FILTER_VERIFY_KEY: proof.publicKey.export({type:"spki",format:"der"}).toString("base64")
  };
  const params = {model:"example-model",max_tokens:400,system:"Отчёт",userId:id};
  let calls = 0;
  const model = p => {
    calls++;
    assert.deepEqual(Object.keys(p).sort(),["max_tokens","messages","model","system"]);
    assert.equal(p.messages[0].content, report);
    return "ok";
  };
  const request = async (endpoint, options) => {
    assert.equal(options.headers.Origin, "https://archimath.example");
    const input=JSON.parse(options.body);
    assert.deepEqual(Object.keys(input).sort(),["expires","payload","ticket"]);
    assert.equal(JSON.parse(input.payload).text, report);
    const digest=createHash("sha256").update(input.payload).digest("hex");
    assert.ok(verify(null,Buffer.from(input.expires+":"+digest),ticket.publicKey,Buffer.from(input.ticket,"base64url")));
    return Response.json({text:report,proof:sign(null,Buffer.from(report),proof.privateKey).toString("base64url")});
  };
  assert.equal(await checkedReport(params, report, model, {env,request}),"ok");
  for (const failure of [
    async()=>Response.json({status:"blocked"},{status:422}),
    async()=>Response.json({error:"overloaded"},{status:503}),
    async()=>Response.json({text:report,proof:"a".repeat(86)}),
    async()=>{throw Error("timeout")}
  ]) await assert.rejects(checkedReport(params,report,model,{env,request:failure}),ReportPrivacyError);
  assert.equal(calls,1);
});
test("large reports send whole sampled turns and stay under limit",()=>{
  const sessions=Array.from({length:100},()=>({topic_label:"Уравнения",phase:"done",messages:[
    {role:"user",content:"x".repeat(1000)},
    {role:"assistant",content:"2x=4"}
  ]}));
  const report=buildReportInput(sessions,{});
  assert.ok(report.length<=8000);
  assert.match(report,/Тем начато: 100, завершено: 100/);
  assert.match(report,/2x=4/);
});
