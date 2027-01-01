import { createHash, createPrivateKey, createPublicKey, createCipheriv, createDecipheriv, randomBytes, sign, verify } from 'node:crypto';

const domain = 'mathlore/privacy-incident/v1\0';
const reasons = new Set(['filter_unavailable','contact_details', 'personal_data', 'uncertain_content', 'unreadable_image']);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const incidentId = ticket => createHash('sha256').update(domain + ticket).digest('hex');
const contextKey = secret => createHash('sha256').update(domain + secret).digest();

export function sealIncidentContext(context, secret) {
  if (!secret) return '';
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', contextKey(secret), iv);
  cipher.setAAD(Buffer.from(domain));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(context)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
}

export function openIncidentContext(token, id, secret, now = Date.now()) {
  try {
    if (!secret || !/^[\w-]{40,1024}$/.test(token)) return null;
    const bytes = Buffer.from(token, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', contextKey(secret), bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(domain));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
    if (value.id !== id || !Number.isSafeInteger(value.expires) || value.expires < now || value.expires > now + 660000) return null;
    if (value.childId !== null && !uuid.test(value.childId)) return null;
    if (!['chat', 'demo', 'oge', 'session'].includes(value.section)) return null;
    if (value.topicId !== null && !/^[\w.-]{1,80}$/.test(value.topicId)) return null;
    return { childId: value.childId, section: value.section, topicId: value.topicId };
  } catch { return null; }
}

export function makeIncident(input, result, kind, signingKey, now = Date.now()) {
  const context = typeof input.context === 'string' && /^[\w-]{40,1024}$/.test(input.context) ? input.context : '';
  const event = {
    v: 1, id: incidentId(input.ticket), occurredAt: now, kind,
    status: result.status, reason: reasons.has(result.reason) ? result.reason : result.status === 'blocked' ? 'personal_data' : 'uncertain_content', context
  };
  const privateKey = createPrivateKey({ key: Buffer.from(signingKey, 'base64'), format: 'der', type: 'pkcs8' });
  return { event, signature: sign(null, Buffer.from(domain + JSON.stringify(event)), privateKey).toString('base64url') };
}

export function verifyIncident(receipt, publicKeyBase64, now = Date.now()) {
  try {
    const e = receipt?.event;
    if (!e || Object.keys(e).sort().join(',') !== 'context,id,kind,occurredAt,reason,status,v') return null;
    if (e.v !== 1 || !/^[a-f0-9]{64}$/.test(e.id) || !Number.isSafeInteger(e.occurredAt) ||
        Math.abs(now - e.occurredAt) > 600000 || !['text', 'image'].includes(e.kind) ||
        !['blocked', 'review'].includes(e.status) || !reasons.has(e.reason) ||
        typeof e.context !== 'string' || (e.context !== '' && !/^[\w-]{40,1024}$/.test(e.context)) ||
        typeof receipt.signature !== 'string' || !/^[\w-]{86}$/.test(receipt.signature)) return null;
    const canonical = { v: e.v, id: e.id, occurredAt: e.occurredAt, kind: e.kind, status: e.status, reason: e.reason, context: e.context };
    const publicKey = createPublicKey({ key: Buffer.from(publicKeyBase64, 'base64'), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(domain + JSON.stringify(canonical)), publicKey, Buffer.from(receipt.signature, 'base64url')) ? canonical : null;
  } catch { return null; }
}

export async function forwardIncident(receipt, request = fetch) {
  try {
    const response = await request('https://app.archimath.ru/api/privacy-events', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(receipt), redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    return response.ok;
  } catch { return false; }
}
