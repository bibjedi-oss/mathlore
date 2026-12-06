// Resolve a private recipient once, from an authenticated Telegram /start message.
// Persist only the recipient ID; never store incoming message text or the bot token.
export function createTelegramRecipientResolver({ db, token = process.env.TELEGRAM_BOT_TOKEN, username = process.env.TELEGRAM_RECIPIENT_USERNAME, request = fetch, now = Date.now }) {
  const expected = (username || '').replace(/^@/, '').toLowerCase();
  const botId = /^\d+:[\w-]+$/.test(token || '') ? token.split(':')[0] : null;
  const key = botId ? `privacy_telegram_recipient_${botId}` : null;
  let recipient = null;
  let nextAttempt = 0;
  let loading = false;
  let webhookChecked = false;
  async function api(method, body) {
    const r = await request(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.timeout(6000)
    });
    if (!r.ok) return null;
    const value = await r.json();
    return value.ok === true ? value.result : null;
  }
  return async function resolve() {
    if (recipient) return recipient;
    if (!key || !/^[a-z0-9_]{5,32}$/.test(expected) || loading || now() < nextAttempt) return null;
    loading = true;
    nextAttempt = now() + 15000;
    try {
      const saved = await db.from('app_settings').select('value').eq('key', key).maybeSingle();
      if (saved.error) return null;
      if (saved.data?.value) {
        const value = JSON.parse(saved.data.value);
        if (value.username === expected && /^\d+$/.test(value.chatId)) {
          recipient = value.chatId; return recipient;
        }
      }
      if (!webhookChecked) {
        const info = await api('getWebhookInfo', {});
        if (!info || info.url !== '') return null;
        webhookChecked = true;
      }
      const updates = await api('getUpdates', { limit: 100, timeout: 1, allowed_updates: ['message'] });
      if (!Array.isArray(updates)) return null;
      const match = updates.find(update => {
        const m = update.message;
        return m?.chat?.type === 'private' && m.from?.is_bot === false &&
          Number.isSafeInteger(m.chat.id) && m.chat.id > 0 && m.chat.id === m.from.id &&
          m.from.username?.toLowerCase() === expected && /^\/start(?:\s|$)/.test(m.text || '');
      });
      if (!match) return null;
      const chatId = String(match.message.chat.id);
      const result = await db.from('app_settings').upsert({ key, value: JSON.stringify({ username: expected, chatId }), updated_at: new Date(now()).toISOString() });
      if (result.error) return null;
      recipient = chatId;
      return recipient;
    } catch { return null; }
    finally { loading = false; }
  };
}
