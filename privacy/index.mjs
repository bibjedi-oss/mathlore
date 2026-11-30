import { createHash, createPrivateKey, sign as signBytes } from 'node:crypto';
import { screenMessage } from './filter.mjs';


export async function handler(event, context) {
  const env = process.env;
  const signingKey = env.FILTER_SIGNING_KEY;
  const origin = event.headers?.origin || event.headers?.Origin;
  if (!signingKey || !origin || !(env.FILTER_ORIGINS || '').split(';').map(s => s.trim()).includes(origin))
    return { statusCode: 403, body: '' };
  const headers = {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type', 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Vary: 'Origin'
  };
  const reply = (statusCode, value) => ({ statusCode, headers, body: JSON.stringify(value) });
  if (event.httpMethod === 'OPTIONS') return reply(200, {});
  if (event.httpMethod !== 'POST') return reply(405, {});
  let input;
  try {
    if (typeof event.body !== 'string' || event.body.length > 7_600_000) return reply(413, {});
    input = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body);
  } catch { return reply(400, {}); }
  if (!input || typeof input.payload !== 'string' || !Number.isSafeInteger(input.expires)) return reply(400, {});
  const digest = createHash('sha256').update(input.payload).digest('hex');
  if (input.expires < Date.now() || typeof input.ticket !== 'string') return reply(403, {});
  try {
    const authorized = await fetch('https://mathlore.onrender.com/api/privacy-verify', {
      method: 'POST', headers: {'Content-Type':'application/json'}, redirect:'error',
      body: JSON.stringify({digest, ticket:input.ticket, expires:input.expires}), signal:AbortSignal.timeout(10000)
    });
    if (authorized.status !== 204) return reply(403, {});
  } catch { return reply(503, {}); }
  let message;
  try {
    const item = JSON.parse(input.payload);
    message = { text: item.text };
    if (item.image) {
      if (typeof item.image.data !== 'string') return reply(400, {});
      message.image = { mimeType: item.image.mimeType, bytes: Buffer.from(item.image.data, 'base64') };
    }
  } catch { return reply(400, {}); }
  try {
    const result = await screenMessage(message, {
      folderId: env.ARCHI_FILTER_FOLDER_ID, 
      iamToken: context?.token?.access_token
    });
    if (result.status !== 'allowed') return reply(422, {status: result.status});
    return reply(200, {text: result.text, proof: signBytes(null, Buffer.from(result.text), createPrivateKey({key:Buffer.from(signingKey,'base64'),format:'der',type:'pkcs8'})).toString('base64url')});
  } catch { return reply(503, {status:'unavailable'}); }
}
