import { trackChat, audit } from './audit.mjs';
const approvedChats = new WeakSet();
export const isVerifiedChat = messages => approvedChats.has(messages);
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { incidentId, sealIncidentContext } from './incidents.mjs';

export function installPrivacyFilter(app, { identify = () => null } = {}) {
  let ticketKey = null;
  let publicKey = null;
  try {
    if (process.env.FILTER_TICKET_SIGN_KEY) {
      ticketKey = createPrivateKey({
        key: Buffer.from(process.env.FILTER_TICKET_SIGN_KEY, 'base64'),
        format: 'der',
        type: 'pkcs8'
      });
    }
    if (process.env.FILTER_VERIFY_KEY) {
      publicKey = createPublicKey({
        key: Buffer.from(process.env.FILTER_VERIFY_KEY, 'base64'),
        format: 'der',
        type: 'spki'
      });
    }
  } catch (error) {
    console.error('[PRIVACY] Invalid signing/verification key configuration:', error.message);
  }

  const endpoint = process.env.FILTER_URL || '';
  const ready = !!(publicKey && ticketKey &&
    /^https:\/\/functions\.yandexcloud\.net\/[a-z0-9-]+$/.test(endpoint));

  const clients = new Map();
  const minute = 60_000;
  const maxPerMinute = 240;
  setInterval(() => {
    for (const [ip, entry] of clients) {
      if (entry.until <= Date.now()) clients.delete(ip);
    }
  }, minute).unref();

  app.post('/api/privacy-ticket', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!ready) return res.status(503).json({ error: 'privacy_filter_unavailable' });

    const { digest } = req.body || {};
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) {
      return res.status(400).json({ error: 'invalid_digest' });
    }

    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    let entry = clients.get(ip);
    if (!entry || entry.until <= Date.now()) {
      entry = { count: 0, until: Date.now() + minute };
      clients.set(ip, entry);
    }
    if (++entry.count > maxPerMinute) {
      return res.status(429).json({ error: 'privacy_filter_rate_limited' });
    }

    // Leave margin below the verifier's 60s maximum for clock skew.
    const expires = Date.now() + 45_000;
    const ticket = sign(
      null,
      Buffer.from(expires + ':' + digest),
      ticketKey
    ).toString('base64url');

    let childId = null;
    try { childId = identify(req); } catch { /* An invalid login remains anonymous. */ }
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(childId || '')) childId = null;
    const section = ['chat', 'demo', 'oge', 'session'].includes(req.body.section) ? req.body.section : 'unknown';
    const context = sealIncidentContext({
      id: incidentId(ticket), childId, section: section === 'unknown' ? 'demo' : section,
      topicId: typeof req.body.topicId === 'string' && /^[\w.-]{1,80}$/.test(req.body.topicId) ? req.body.topicId : null,
      expires: Date.now() + 600000
    }, process.env.JWT_SECRET);
    audit('ticket','ticket_issued',{id:incidentId(ticket)});
    res.json({ endpoint, expires, ticket, context });
  });

  for (const path of ['/api/tts', '/api/chat', '/api/demo', '/api/sessions', '/api/child/oge-diagnostic']) {
    app.post(path, (req, res, next) => {
      if (path === '/api/chat') trackChat(req,res);
      if (!ready) {
        if (req.privacyLog) req.privacyLog.outcome = 'privacy_filter_unavailable';
        return res.status(503).json({ error: 'privacy_filter_unavailable' });
      }

      const diagnostic = path === '/api/child/oge-diagnostic';
      const entries = diagnostic ? req.body?.pages : req.body?.messages;
      const maxEntries = diagnostic ? 6 : 100;

      if (!Array.isArray(entries) || entries.length === 0 || entries.length > maxEntries) {
        return res.status(422).json({ error: 'privacy_check_required' });
      }
      if (diagnostic && req.body?.images !== undefined) {
        return res.status(422).json({ error: 'raw_images_not_accepted' });
      }

      for (const message of entries) {
        if (typeof message?.content !== 'string' ||
            message.content.length > 8000 ||
            (!diagnostic && !['user', 'assistant'].includes(message.role)) ||
            (message.image !== undefined && typeof message.image !== 'boolean') ||
            typeof message.proof !== 'string' ||
            !/^[\w-]{86}$/.test(message.proof)) {
          return res.status(422).json({ error: 'privacy_check_required' });
        }

        let valid = false;
        try {
          valid = verify(
            null,
            Buffer.from(message.content),
            publicKey,
            Buffer.from(message.proof, 'base64url')
          );
        } catch {
          valid = false;
        }
        if (!valid) {
          if (req.privacyLog) req.privacyLog.outcome = 'invalid_proof';
          return res.status(422).json({ error: 'privacy_check_required' });
        }
      }

      if (diagnostic) {
        req.body = { pages: entries.map(message => message.content) };
      } else {
        const lastUserMessage = [...entries].reverse().find(message => message.role === 'user');
        const hasVerifiedImage = lastUserMessage?.image === true;
        req.body = {
          ...req.body,
          messages: entries.map(({ role, content }) => ({ role, content }))
        };
        if (path === '/api/chat') {
          req.body.hasVerifiedImage = hasVerifiedImage;
          req.body.messages.forEach(Object.freeze);
          approvedChats.add(Object.freeze(req.body.messages));
        }
      }
      next();
    });
  }
}
