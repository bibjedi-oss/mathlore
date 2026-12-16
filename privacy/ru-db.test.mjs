import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { createPrivateDatabase } from "./ru-db.mjs";
const secret = "test-only-secret-with-more-than-32-characters";
test("local database only; API key not sent and JWT short-lived", async () => {
  let call;
  const client = createPrivateDatabase((endpoint, key, opts) => ({ endpoint, fetch: opts.global.fetch }), {
    env: {DB_API_JWT_SECRET:secret},
    request: async (url, init) => { call = {url,init}; return new Response("[]"); }
  });
  await client.fetch("http://db-api:3000/rest/v1/tasks?select=id", {headers:{apikey:"placeholder",Authorization:"Bearer bad"}});
  assert.equal(call.url.href,"http://db-api:3000/tasks?select=id");
  assert.equal(call.init.headers.has("apikey"),false);
  const claims=jwt.verify(call.init.headers.get("Authorization").slice(7),secret,{algorithms:["HS256"]});
  assert.equal(claims.role,"archi_app");
  assert.ok(claims.exp-claims.iat<=60);
  assert.equal(call.init.redirect,"error");
  await assert.rejects(client.fetch("https://foreign.example/rest/v1/tasks"),/Blocked/);
  await assert.rejects(client.fetch("http://db-api:3000/auth/v1/user"),/Blocked/);
});
test("missing secret fails closed",()=>assert.throws(()=>createPrivateDatabase(()=>{}, {env:{}}),/required/));
