import { appendFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// Dedicated persistent volume, only approved answers, no raw photos or credentials.
const outcomes = new Set(['allowed','blocked','review','invalid_proof','invalid_input',
  'privacy_filter_unavailable','privacy_check_required','privacy_review','privacy_blocked',
  'lesson_too_long','model_error','request_error','client_disconnected','contact_details',
  'personal_data','unreadable_image','uncertain_content','filter_unavailable','ticket_issued','rate_limit']);
let cleaned;
export function audit(stage, outcome, { id = randomUUID(), status, elapsed, count, answer } = {}) {
  const dir = process.env.PRIVACY_LOG_DIR;
  if (!dir) return;
  const time = new Date().toISOString();
  const day = time.slice(0,10);
  const event = { time,
    id: /^[0-9a-f-]{36}$|^[0-9a-f]{64}$/.test(id) ? id : randomUUID(),
    stage: ['chat','text','image','material','ticket'].includes(stage) ? stage : 'other',
    outcome: outcomes.has(outcome) ? outcome : 'request_error' };
  if (stage === 'chat' && outcome === 'allowed' && status === 200 &&
      typeof answer === 'string' && answer.length <= 8000)
    event.answer = answer;
  if (Number.isInteger(status)) event.http = status;
  if (Number.isSafeInteger(elapsed)) event.ms = elapsed;
  if (Number.isSafeInteger(count)) event.turns = count;
  try {
    appendFileSync(join(dir,day+'.jsonl'),JSON.stringify(event)+'\n',{mode:0o600});
    if (cleaned !== day) {
      const oldest = new Date(Date.parse(day)-29*86400000).toISOString().slice(0,10);
      for (const name of readdirSync(dir)) {
        if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name) && name.slice(0,10)<oldest)
          unlinkSync(join(dir,name));
      }
      cleaned = day;
    }
  } catch { console.error('[PRIVACY] audit storage unavailable'); }
}

export function trackChat(req,res) {
  const id = randomUUID();
  const start = Date.now();
  const count = req.body?.messages?.length;
  res.set('X-Request-Id', id);
  req.privacyLog = { id, outcome: null };
  let done = false;
  function finish(aborted) {
    if (done) return;
    done = true;
    const status = res.statusCode;
    const outcome = aborted ? 'client_disconnected' : req.privacyLog.outcome ||
      (status===200 ? 'allowed' : status===422 ? 'invalid_input' : 'request_error');
    audit('chat', outcome, { id, status, count, answer: req.privacyLog.answer, elapsed: Date.now()-start });
  }
  res.once?.('finish',()=>finish(false));
  res.once?.('close',()=>finish(true));
}
