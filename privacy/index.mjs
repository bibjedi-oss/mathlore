import { createHash, createPrivateKey, createPublicKey, sign as signBytes, verify } from 'node:crypto';
import { screenMessage } from './filter.mjs';
import { makeIncident, forwardIncident } from './incidents.mjs';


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
  const now = Date.now();
  if (input.expires < now || input.expires > now + 60_000 || typeof input.ticket !== 'string' ||
      !/^[\w-]{86}$/.test(input.ticket)) return reply(403, {});
  try {
    const key = createPublicKey({key:Buffer.from(env.FILTER_TICKET_VERIFY_KEY || '', 'base64'),format:'der',type:'spki'});
    if (!verify(null, Buffer.from(input.expires + ':' + digest), key, Buffer.from(input.ticket,'base64url')))
      return reply(403, {});
  } catch { return reply(503, {}); }
  let message;
  try {
    const item = JSON.parse(input.payload);
    if (!item || typeof item.text !== 'string' || item.text.length > 8000) return reply(400, {});
    message = { text: item.text };
    if (item.image) {
      if (!['image/png', 'image/jpeg'].includes(item.image.mimeType) ||
          typeof item.image.data !== 'string') {
        return reply(400, {});
      }
      if (item.image.data.length > 4 * Math.ceil(4 * 1024 * 1024 / 3)) return reply(413, {});
      // Avoid a repeated capture group: multi-megabyte input exhausted V8's stack.
      if (item.image.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.image.data)) {
        return reply(400, {});
      }
      const bytes = Buffer.from(item.image.data, 'base64');
      if (!bytes.length || bytes.length > 4 * 1024 * 1024) return reply(413, {});
      message.image = { mimeType: item.image.mimeType, bytes };
    }
  } catch { return reply(400, {}); }
  try {
    const result = await screenMessage(message, {
      folderId: env.ARCHI_FILTER_FOLDER_ID, 
      iamToken: context?.token?.access_token
    });
    if (result.status !== 'allowed') {
      const incident = makeIncident(input, result, message.image ? 'image' : 'text', signingKey);
      if (env.FORWARD_REG_INCIDENTS === 'true') await forwardIncident(incident);
      return reply(422, { status: result.status, incident });
    }
    return reply(200, {text: result.text, proof: signBytes(null, Buffer.from(result.text), createPrivateKey({key:Buffer.from(signingKey,'base64'),format:'der',type:'pkcs8'})).toString('base64url')});
  } catch {
    try {
      const incident = makeIncident(input, {status:'review',reason:'filter_unavailable'},
        message.image ? 'image' : 'text', signingKey);
      if (env.FORWARD_REG_INCIDENTS === 'true') await forwardIncident(incident);
      return reply(503, {status:'unavailable',incident});
    } catch { return reply(503, {status:'unavailable'}); }
  }
}
