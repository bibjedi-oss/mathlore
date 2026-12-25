import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_CLAUDE, CLAUDE } from './lesson.mjs';

export function installPolzaKey(app, requireAdmin, {env=process.env, request=fetch}={}) {
  const file = env.POLZA_KEY_DIR && join(env.POLZA_KEY_DIR, 'polza.key');
  const valid = k => typeof k === 'string' && /^[!-~]{12,512}$/.test(k);
  let busy = false;
  if (file) {
    try {
      const key = readFileSync(file, 'utf8').trim();
      if (!valid(key)) throw new Error();
      env.POLZA_API_KEY = key;
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('[POLZA] Stored key unavailable');
    }
  }
  app.post('/api/admin/polza-key', requireAdmin, async (req,res) => {
    res.set('Cache-Control','no-store');
    const fail = (status,error) => res.status(status).json({error});
    if (!file) return fail(503,'Хранилище ключа не настроено.');
    if (!req.is('application/json')) return fail(415,'Требуется JSON.');
    if (busy) return fail(409,'Дождитесь окончания проверки.');
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (req.body) delete req.body.key;
    if (!valid(key)) return fail(400,'Вставьте только ключ без пробелов.');
    const model = req.body?.model ?? DEFAULT_CLAUDE;
    if (typeof model !== 'string' || !Object.hasOwn(CLAUDE,model))
      return fail(400,'Выберите модель Claude для проверки.');
    busy = true;
    try {
      let result;
      try {
        result = await request('https://polza.ai/api/v1/chat/completions',{
          method:'POST', redirect:'error', signal:AbortSignal.timeout(45000),
          headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
          body:JSON.stringify({model,stream:false,store:false,max_tokens:64,
            messages:[{role:'user',content:'Ответь только числом. Сколько будет 2+2?'}]})
        });
        if (!result.ok) {
          await result.body?.cancel?.().catch(()=>{});
          if ([401,403].includes(result.status)) return fail(400,'Polza AI отклонила ключ. Проверьте ключ и права доступа.');
          if (result.status===402) return fail(400,'Недостаточно средств на балансе Polza AI.');
          if (result.status===429) return fail(429,'Лимит Polza AI. Попробуйте позже.');
          return fail(502,'Модель не ответила. Проверьте доступ к ней или выберите другую.');
        }
        const data = await result.json();
        if (!data.choices?.[0]?.message?.content?.trim() ||
            ![data.usage?.prompt_tokens,data.usage?.completion_tokens].every(n=>Number.isSafeInteger(n)&&n>=0))
          return fail(502,'Не получен ответ с данными о расходе токенов.');
      } catch {
        return fail(502,'Проверка Polza AI не удалась. Попробуйте позже.');
      }
      const tmp = file+'.'+randomUUID();
      try {
        writeFileSync(tmp,key,{mode:0o600,flag:'wx',flush:true});
        renameSync(tmp,file);
      } catch {
        try { unlinkSync(tmp); } catch {}
        return fail(503,'Не удалось записать ключ на сервере.');
      }
      env.POLZA_API_KEY = key;
      return res.json({ok:true,model});
    } finally { busy = false; }
  });
}
