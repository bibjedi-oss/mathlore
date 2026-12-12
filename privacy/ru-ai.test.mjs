import test from "node:test";
import assert from "node:assert/strict";
import { createRuChat, isRuModel, DEFAULT_RU_MODEL } from "./ru-ai.mjs";
const env = { YANDEX_API_KEY: "synthetic-key", YANDEX_FOLDER_ID: "testfolder" };
test("Russian endpoint, no training logs, no identifying metadata", async () => {
  let called = false;
  const result = await createRuChat({ system: "Teach math", messages: [{role:"user",content:"2+2?"}], max_tokens: 100 }, {
    env, request: async (url, options) => {
      called = true;
      assert.equal(url, "https://ai.api.cloud.yandex.net/v1/chat/completions");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers["x-data-logging-enabled"], "false");
      const body = JSON.parse(options.body);
      assert.equal(body.model, "gpt://testfolder/" + DEFAULT_RU_MODEL);
      assert.equal(body.store, false);
      assert.equal(body.metadata, undefined);
      assert.equal(body.safety_identifier, undefined);
      assert.deepEqual(body.messages, [{role:"system",content:"Teach math"},{role:"user",content:"2+2?"}]);
      return Response.json({choices:[{message:{content:"4"},finish_reason:"stop"}],usage:{prompt_tokens:12,completion_tokens:2}});
    }
  });
  assert.equal(called,true);
  assert.equal(result.content[0].text,"4");
  assert.deepEqual(result.usage,{input_tokens:12,output_tokens:2});
});
test("rejects foreign models, raw images and missing credentials before requests", async () => {
  const request = () => { throw new Error("network must not be called"); };
  assert.equal(isRuModel("claude-opus-5"),false);
  await assert.rejects(createRuChat({model:"claude-opus-5",messages:[]},{env,request}), /Unsupported/);
  await assert.rejects(createRuChat({messages:[{role:"user",content:[{type:"image"}]}]},{env,request}), /checked text/);
  await assert.rejects(createRuChat({messages:[]},{env:{},request}), /configuration/);
});
test("provider error does not echo request content", async () => {
  await assert.rejects(createRuChat({messages:[{role:"user",content:"synthetic"}]},{env,request:async()=>new Response("private response",{status:429})}), /^Error: AI Studio HTTP 429$/);
});
