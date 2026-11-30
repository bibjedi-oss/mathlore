// The first request contains only a digest. The original is posted directly to Yandex.
const privacyFilter = (() => {
  const approved = new Map();
  async function check(item) {
    const payload = JSON.stringify(item.image
      ? {text:item.text || '', image:{mimeType:item.image.mimeType, data:item.image.data}}
      : {text:item.text});
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
    const digest = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
    if (approved.has(digest)) return approved.get(digest);
    const ticketResponse = await fetch('/api/privacy-ticket', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({digest})
    });
    if (!ticketResponse.ok) throw new Error('Проверка временно недоступна. Попробуйте позже.');
    const { endpoint, expires, ticket } = await ticketResponse.json();
    if (!/^https:\/\/functions\.yandexcloud\.net\/[a-z0-9-]+$/.test(endpoint)) throw new Error('Проверка недоступна.');
    const result = await fetch(endpoint, {
      method:'POST', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({payload,expires,ticket})
    });
    if (result.status === 422) throw new Error('Уберите личные данные или обрежьте фото до условия задачи.');
    if (!result.ok) throw new Error('Проверка временно недоступна. Попробуйте позже.');
    const {text, proof} = await result.json();
    if (typeof text !== 'string' || typeof proof !== 'string') throw new Error('Проверка не завершена.');
    const message = {content:text, proof};
    if (approved.size >= 512) approved.delete(approved.keys().next().value);
    approved.set(digest,message);
    if (item.image) {
      const canonical = JSON.stringify({text});
      const keyBytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
      approved.set(Array.from(new Uint8Array(keyBytes),b=>b.toString(16).padStart(2,'0')).join(''),message);
    }
    return message;
  }
  async function post(path, options) {
    const data = JSON.parse(options.body);
    if (data.images) {
      data.pages = [];
      for (const image of data.images)
        data.pages.push(await check({image:{data:image.data,mimeType:image.mediaType}}));
      delete data.images;
    } else {
      const messages = [];
      for (const m of data.messages) {
        let text = m.content;
        if (Array.isArray(text)) {
          const parts = [];
          for (const block of text) {
            if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text);
            else if (block?.type === 'image' && block.source?.type === 'base64')
              parts.push((await check({image:{mimeType:block.source.media_type,data:block.source.data}})).content);
            else throw new Error('Не удалось проверить вложение из истории занятия.');
          }
          text = parts.join('\n');
        }
        if (typeof text !== 'string') throw new Error('Не удалось проверить историю занятия.');
        messages.push({role:m.role,...await check({text})});
      }
      data.messages = messages;
    }
    return fetch(path,{...options,body:JSON.stringify(data)});
  }
  return {check, post};
})();
