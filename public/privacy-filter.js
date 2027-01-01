// The ticket request contains only a digest. Original text and photos go directly to Yandex Cloud.
const privacyFilter = (() => {
  const approved = new Map();
  let ticketContext = () => ({ section: 'demo' });
  let ticketHeaders = () => ({});

  function configure({ getContext, getHeaders } = {}) {
    if (typeof getContext === 'function') ticketContext = getContext;
    if (typeof getHeaders === 'function') ticketHeaders = getHeaders;
  }

  async function digest(value) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  }

  // A preflight proof is good for one send. Keep signed history reusable,
  // but do not treat a repeated answer as a previously approved submission.
  let pending = null;
  async function check(item, overrides = {}, mode = 'history') {
    if (item.image && (typeof item.image.data !== 'string' || item.image.data.length > 4 * Math.ceil(4 * 1024 * 1024 / 3))) {
      throw new Error('Фото слишком большое. Сними один лист ближе или выбери меньшее разрешение камеры.');
    }
    const payload = JSON.stringify(item.image
      ? { text: item.text || '', image: { mimeType: item.image.mimeType, data: item.image.data } }
      : { text: item.text });

    const cacheKey = await digest(payload);
    const cached = approved.get(cacheKey);
    if (mode === 'history' && cached) return cached;
    if (mode !== 'history') {
      const prepared = pending;
      pending = null;
      if (mode === 'send' && prepared && prepared === cached) return cached;
      approved.delete(cacheKey);
    }

    const ticketResponse = await fetch('/api/privacy-ticket', {
      method: 'POST',
      headers: { ...ticketHeaders(), 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ ...ticketContext(), ...overrides, digest: cacheKey })
    });
    if (!ticketResponse.ok) throw new Error('Проверка временно недоступна. Попробуйте позже.');

    const { endpoint, expires, ticket, context } = await ticketResponse.json();
    if (!/^https:\/\/functions\.yandexcloud\.net\/[a-z0-9-]+$/.test(endpoint)) {
      throw new Error('Проверка недоступна.');
    }

    const result = await fetch(endpoint, {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload, expires, ticket, context })
    });

    if (result.status === 422 || result.status === 503) {
      const blocked = await result.json().catch(() => ({}));
      if (blocked.incident) {
        // A signed receipt contains metadata only. It also recovers a failed server callback.
        try {
          await fetch('/api/privacy-events', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(blocked.incident), cache: 'no-store', keepalive: true
          });
        } catch { /* Blocking the original material does not depend on notification delivery. */ }
      }
      if (result.status === 503) throw new Error('Проверка временно недоступна. Попробуйте позже.');
      throw new Error(blocked.status === 'review'
        ? 'Не удалось уверенно проверить материал. Переформулируй сообщение или пришли более чёткое фото.'
        : 'В сообщении, возможно, присутствуют персональные данные. Пожалуйста, уберите их из сообщения');
    }
    if (result.status === 413) throw new Error('Фото слишком большое. Сними один лист ближе или выбери меньшее разрешение камеры.');
    if (!result.ok) throw new Error('Проверка временно недоступна. Попробуйте позже.');

    const { text, proof } = await result.json();
    if (typeof text !== 'string' || !text.trim() || (!item.image && text !== item.text) ||
        typeof proof !== 'string' || !proof) {
      throw new Error('Проверка не завершена.');
    }

    const message = { content: text, proof };
    if (approved.size >= 512) approved.delete(approved.keys().next().value);
    approved.set(cacheKey, message);

    // Keep a checked OCR transcript reusable when the same message is posted to chat.
    if (item.image) {
      const textKey = await digest(JSON.stringify({ text }));
      if (approved.size >= 512) approved.delete(approved.keys().next().value);
      approved.set(textKey, message);
    }
    if (mode === 'prepare') pending = message;
    return message;
  }

  async function post(path, options) {
    const data = JSON.parse(options.body);

    if (data.pages) {
      if (!Array.isArray(data.pages) || !data.pages.length || data.pages.length > 6) {
        throw new Error('Можно проверить от одной до шести фотографий за раз.');
      }
      const pages=[];
      for (const page of data.pages) {
        if (typeof page?.content !== 'string') throw new Error('Не удалось проверить страницу.');
        pages.push(await check({text:page.content}, {section:'oge'}));
      }
      data.pages=pages;
      delete data.images;
    } else if (data.images) {
      if (!Array.isArray(data.images) || !data.images.length || data.images.length > 6) {
        throw new Error('Можно проверить не более шести фотографий за раз.');
      }
      data.pages = [];
      for (const image of data.images) {
        const checked = await check({
          image: { data: image.data, mimeType: image.mediaType }
        }, { section: 'oge' });
        data.pages.push(checked);
      }
      delete data.images;
    } else {
      if (!Array.isArray(data.messages) || !data.messages.length || data.messages.length > 100) {
        throw new Error('Не удалось проверить историю занятия.');
      }
      const messages = [];
      for (const message of data.messages) {
        const mode = (path === '/api/chat' || path === '/api/demo') &&
          message === data.messages.at(-1) && message.role === 'user' ? 'send' : 'history';
        let checked;
        if (Array.isArray(message.content)) {
          const parts = [];
          for (const block of message.content) {
            if (block?.type === 'text' && typeof block.text === 'string') {
              parts.push(block.text);
            } else if (block?.type === 'image' && block.source?.type === 'base64') {
              const result = await check({
                text: '',
                image: { mimeType: block.source.media_type, data: block.source.data }
              });
              parts.push(result.content);
            } else {
              throw new Error('Не удалось проверить вложение из истории занятия.');
            }
          }
          checked = await check({ text: parts.join('\n') }, {}, mode);
        } else {
          if (typeof message.content !== 'string') {
            throw new Error('Не удалось проверить историю занятия.');
          }
          checked = await check({ text: message.content }, {}, mode);
        }
        messages.push({
          role: message.role,
          ...checked,
          ...(message.image === true ? { image: true } : {})
        });
      }
      data.messages = messages;
    }

    const response = await fetch(path, { ...options, body: JSON.stringify(data) });
    if (path === '/api/chat' && [422, 503].includes(response.status)) {
      const result = await response.clone().json().catch(() => null);
      switch (result?.error) {
        case 'privacy_blocked':
          throw new Error('В тексте занятия могут быть личные данные. Убери имена, контакты и адреса.');
        case 'privacy_review':
          throw new Error('Не удалось проверить текст занятия на личные данные. Если в ответе только пример, покажи задание преподавателю.');
        case 'privacy_filter_unavailable':
          throw new Error('Сервис проверки временно недоступен. Попробуй позже.');
        case 'lesson_too_long':
          throw new Error('История занятия слишком длинная. Начни новое занятие.');
        case 'privacy_check_required':
          approved.clear();
          pending = null;
          throw new Error('Не удалось подтвердить проверку занятия. Отправь ответ ещё раз.');
      }
    }
    return response;
  }

  return { check: (item, overrides) => check(item, overrides, 'prepare'), post, configure };
})();
