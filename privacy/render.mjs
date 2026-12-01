import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';


export function installPrivacyFilter(app) {
  const ticketKey = process.env.FILTER_TICKET_SIGN_KEY
    ? createPrivateKey({key: Buffer.from(process.env.FILTER_TICKET_SIGN_KEY, 'base64'), format:'der', type:'pkcs8'})
    : null;
  let publicKey;
  if (process.env.FILTER_VERIFY_KEY) publicKey = createPublicKey({
    key:Buffer.from(process.env.FILTER_VERIFY_KEY,'base64'),format:'der',type:'spki'
  });
  const endpoint = process.env.FILTER_URL || '';
  const ready = publicKey && ticketKey && /^https:\/\/functions\.yandexcloud\.net\/[a-z0-9-]+$/.test(endpoint);
  const clients = new Map();
  const minute = 60_000;
  setInterval(() => {
    for (const [ip, entry] of clients) if (entry.until <= Date.now()) clients.delete(ip);
  }, minute).unref();

  app.post('/api/privacy-ticket', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!ready) return res.sendStatus(503);
    const { digest } = req.body || {};
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) return res.sendStatus(400);
    const ip = req.ip;
    let entry = clients.get(ip);
    if (!entry || entry.until <= Date.now()) {
      entry = { count: 0, until: Date.now() + minute }; clients.set(ip, entry);
    }
    if (++entry.count > 240) return res.sendStatus(429);
    const expires = Date.now() + minute;
    res.json({ endpoint, expires, ticket: sign(null, Buffer.from(expires + ':' + digest), ticketKey).toString('base64url') });
  });

  for (const path of ['/api/chat','/api/demo','/api/sessions','/api/child/oge-diagnostic']) {
    app.post(path, (req, res, next) => {
      if (!ready) return res.sendStatus(503);
      const diagnostic = path.endsWith('oge-diagnostic');
      const entries = diagnostic ? req.body?.pages : req.body?.messages;
      if (!Array.isArray(entries) || (!entries.length && path !== '/api/sessions') ||
          (diagnostic && entries.length > 6)) return res.sendStatus(422);
      for (const m of entries) {
        if (typeof m?.content !== 'string' || (!diagnostic && !['user','assistant'].includes(m.role)) ||
            typeof m.proof !== 'string' || !/^[\w-]{86}$/.test(m.proof) ||
            !verify(null, Buffer.from(m.content),publicKey,Buffer.from(m.proof,'base64url'))) return res.status(422).json({error:'privacy_check_required'});
      }
      if (diagnostic) req.body = { pages: entries.map(m => m.content) };
      else req.body.messages = entries.map(({role, content}) => ({role, content}));
      next();
    });
  }
}
