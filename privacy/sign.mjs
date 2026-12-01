import { createHmac, timingSafeEqual } from 'node:crypto';

export function sign(secret, purpose, value) {
  return createHmac('sha256', secret).update(purpose + '\0' + value).digest('base64url');
}

export function matches(actual, wanted) {
  if (typeof actual !== 'string' || actual.length !== wanted.length) return false;
  const bytes = Buffer.from(actual);
  const expected = Buffer.from(wanted);
  return bytes.length === expected.length && timingSafeEqual(bytes, expected);
}
