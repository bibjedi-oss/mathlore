import { audit } from './audit.mjs';
import { openIncidentContext, verifyIncident } from './incidents.mjs';
import { createTelegramRecipientResolver } from './telegram-recipient.mjs';

export const anonymousTelegramMessage = 'MathLore: фильтр заблокировал попытку отправить персональные данные. Подробности доступны в админском кабинете.';

export async function sendTelegramNotice({ token, chatId, request = fetch }) {
  if (!/^\d+:[\w-]+$/.test(token || '') || !/^-?\d+$/.test(chatId || '')) return { ok: false, code: 'not_configured' };
  try {
    const r = await request(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: anonymousTelegramMessage, protect_content: true }),
      redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    const result = await r.json();
    if (r.ok && result.ok === true) return { ok: true };
    return { ok: false, code: r.status === 429 ? 'rate_limited' : 'telegram_rejected', retryAfter: Math.min(3600, Math.max(0, Number(result.parameters?.retry_after) || 0)) };
  } catch { return { ok: false, code: 'network_error' }; }
}

export function createIncidentStore(db) {
  return {
    async record(row) {
      let r = await db.from('privacy_events').insert(row);
      if (r.error?.code === '23503') r = await db.from('privacy_events').insert({ ...row, child_id: null });
      if (r.error?.code === '23505') return false;
      if (r.error) throw new Error('incident_store_unavailable');
      return true;
    },
    async list(offset, status) {
      let q = db.from('privacy_events').select('id,occurred_at,kind,status,reason,section,topic_id,notification_state,notification_attempts,notification_error,notified_at,child:children(id,name,parent:parents(id,name))', { count: 'exact' }).order('occurred_at', { ascending: false }).order('id', { ascending: false });
      if (status) q = q.eq('status', status);
      const r = await q.range(offset, offset + 24);
      if (r.error) throw new Error('incident_store_unavailable');
      return { events: r.data, total: r.count };
    },
    async due(now) {
      const r = await db.from('privacy_events').select('id,notification_attempts,notification_state').in('notification_state', ['pending', 'sending']).lte('next_attempt_at', now).order('next_attempt_at').limit(5);
      if (r.error) throw new Error('incident_store_unavailable');
      return r.data;
    },
    async claim(row, now) {
      const r = await db.from('privacy_events').update({ notification_state: 'sending', notification_attempts: row.notification_attempts + 1, next_attempt_at: new Date(now + 120000).toISOString() }).eq('id', row.id).eq('notification_state', row.notification_state).eq('notification_attempts', row.notification_attempts).select('id');
      if (r.error) throw new Error('incident_store_unavailable');
      return r.data?.length === 1;
    },
    async finish(id, attempts, result, now) {
      const failed = attempts >= 6;
      const delay = Math.max(result.retryAfter || 0, Math.min(3600, 15 * 2 ** attempts));
      const update = result.ok ? { notification_state: 'sent', notified_at: new Date(now).toISOString(), notification_error: null } : {
        notification_state: failed ? 'failed' : 'pending', notification_error: result.code,
        next_attempt_at: new Date(now + delay * 1000).toISOString()
      };
      const r = await db.from('privacy_events').update(update).eq('id', id).eq('notification_state', 'sending').eq('notification_attempts', attempts);
      if (r.error) throw new Error('incident_store_unavailable');
    },
    async retry(id) {
      const r = await db.from('privacy_events').update({ notification_state: 'pending', notification_attempts: 0, notification_error: null, next_attempt_at: new Date().toISOString() }).eq('id', id).eq('status', 'blocked').in('notification_state', ['failed', 'pending']).select('id');
      if (r.error) throw new Error('incident_store_unavailable');
      return r.data?.length === 1;
    }
  };
}

export function createIncidentService({ store, publicKey = process.env.FILTER_VERIFY_KEY, contextSecret = process.env.JWT_SECRET, telegramToken = process.env.TELEGRAM_BOT_TOKEN, telegramChatId = process.env.TELEGRAM_CHAT_ID, send = sendTelegramNotice, now = Date.now }) {
  const isConfigured = () => /^\d+:[\w-]+$/.test(telegramToken || '') && /^-?\d+$/.test(telegramChatId || '');
  let running = false;
  async function deliverPending() {
    if (running || !isConfigured()) return;
    running = true;
    try {
      for (const row of await store.due(new Date(now()).toISOString())) {
        if (row.notification_attempts >= 6) {
          await store.finish(row.id, row.notification_attempts, { ok: false, code: 'delivery_interrupted' }, now());
          continue;
        }
        if (!await store.claim(row, now())) continue;
        const result = await send({ token: telegramToken, chatId: telegramChatId });
        await store.finish(row.id, row.notification_attempts + 1, result, now());
      }
    } finally { running = false; }
  }
  return {
    get configured() { return isConfigured(); }, deliverPending,
    setRecipient(chatId) { if (/^\d+$/.test(chatId || '')) telegramChatId = chatId; },
    async receive(receipt) {
      const event = verifyIncident(receipt, publicKey, now());
      if (!event) return { code: 400, error: 'invalid_privacy_event' };
      if (event.reason === 'filter_unavailable') {
        audit(event.kind,event.reason,{id:event.id,status:503});
        return {code:202,accepted:true};
      }
      const context = openIncidentContext(event.context, event.id, contextSecret, now());
      const created = await store.record({
        id: event.id, occurred_at: new Date(event.occurredAt).toISOString(),
        kind: event.kind, status: event.status, reason: event.reason,
        child_id: context?.childId || null, section: context?.section || 'unknown', topic_id: context?.topicId || null,
        notification_state: event.status === 'blocked' ? 'pending' : 'not_required'
      });
      if (created) audit(event.kind,event.reason,{id:event.id,status:422});
      return { code: created ? 202 : 200, accepted: true };
    }
  };
}

export function installPrivacyNotifications(app, { db, requireAdmin }) {
  const store = createIncidentStore(db);
  const service = createIncidentService({ store });
  const resolveRecipient = createTelegramRecipientResolver({ db });
  const wake = () => {
    void (async () => {
      if (!service.configured) {
        const chatId = await resolveRecipient();
        if (chatId) service.setRecipient(chatId);
      }
      await service.deliverPending();
    })().catch(() => console.error('[PRIVACY-NOTIFY] delivery_unavailable'));
  };
  app.post('/api/privacy-events', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const result = await service.receive(req.body);
      res.status(result.code).json(result.error ? { error: result.error } : { accepted: true });
      if (!result.error) wake();
    } catch { res.status(503).json({ error: 'privacy_event_storage_unavailable' }); }
  });
  app.get('/api/admin/privacy-events', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const offset = Math.min(100000, Math.max(0, Number.parseInt(req.query.offset, 10) || 0));
    const status = ['blocked', 'review'].includes(req.query.status) ? req.query.status : null;
    try { res.json({ ...await store.list(offset, status), telegramConfigured: service.configured }); }
    catch { res.status(503).json({ error: 'privacy_event_storage_unavailable' }); }
  });
  app.post('/api/admin/privacy-events/:id/retry', requireAdmin, async (req, res) => {
    if (!/^[a-f0-9]{64}$/.test(req.params.id)) return res.status(400).json({ error: 'invalid_event_id' });
    try {
      if (!service.configured) return res.status(409).json({ error: 'telegram_not_configured' });
      if (!await store.retry(req.params.id)) return res.status(409).json({ error: 'notification_not_retryable' });
      res.json({ queued: true }); wake();
    } catch { res.status(503).json({ error: 'privacy_event_storage_unavailable' }); }
  });
  const timer = setInterval(wake, 15000); timer.unref(); wake();
}
