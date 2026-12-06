(() => {
  let offset = 0;
  let loading = false;
  const body = document.getElementById('privacyEventsBody');
  const labels = {
    contact_details: 'Обнаружены контактные данные', personal_data: 'Возможные личные данные',
    uncertain_content: 'Не удалось однозначно проверить материал', unreadable_image: 'Не удалось прочитать фотографию'
  };
  const sections = { chat: 'Занятие', demo: 'Демо', oge: 'Диагностика ОГЭ', session: 'История занятия', unknown: 'Не определён' };
  const states = { pending: 'Ожидает отправки', sending: 'Отправляется', sent: 'Отправлено', failed: 'Ошибка отправки', not_required: 'Не требуется: личные данные не подтверждены' };
  const errors = { network_error: 'Сервис временно недоступен', rate_limited: 'Ожидает разрешённого времени отправки', telegram_rejected: 'Telegram отклонил сообщение', delivery_interrupted: 'Отправка была прервана' };
  function node(tag, text, parent) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (parent) parent.appendChild(element);
    return element;
  }
  function message(text) {
    body.replaceChildren(); const cell = node('td', text, node('tr', undefined, body));
    cell.colSpan = 4; cell.className = 'loading';
  }
  async function load() {
    if (!adminToken || loading) return;
    loading = true;
    try {
      const status = document.getElementById('privacyStatus').value;
      const response = await fetch(`/api/admin/privacy-events?offset=${offset}&status=${encodeURIComponent(status)}`, { headers: authHeaders(), cache: 'no-store' });
      if (response.status === 401 || response.status === 403) { logout(); return; }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!adminToken) return;
      document.getElementById('privacyNotice').textContent = data.telegramConfigured
        ? 'В Telegram отправляется только обезличенный сигнал. Исходные сообщения и фото не сохраняются. Неоднозначные результаты отражаются здесь отдельно.'
        : 'Telegram пока не подключён. События сохраняются; уведомления о найденных личных данных ожидают настройки бота. Исходные сообщения и фото не сохраняются.';
      body.replaceChildren();
      for (const event of data.events) {
        const row = node('tr', undefined, body);
        node('td', new Date(event.occurred_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' }), row);
        const child = node('td', undefined, row);
        node('b', event.child?.name || 'Без авторизации / ученик не определён', child);
        if (event.child?.current_grade) node('div', `${event.child.current_grade} класс`, child);
        const material = node('td', undefined, row);
        node('b', event.kind === 'image' ? 'Фотография' : 'Текст', material);
        node('div', labels[event.reason] || 'Проверка остановлена', material);
        const last = node('td', undefined, row);
        node('div', !data.telegramConfigured && event.notification_state === 'pending' ? 'Ожидает настройки Telegram' : states[event.notification_state] || 'Неизвестно', last);
        const details = node('details', undefined, last);
        node('summary', 'Подробнее', details);
        node('div', `Раздел: ${sections[event.section] || sections.unknown}`, details);
        node('div', `Тема: ${event.topic_id || 'Не указана'}`, details);
        node('div', `Родитель: ${event.child?.parent?.name || 'Не определён'}`, details);
        node('div', `ID ученика: ${event.child?.id || 'Не определён'}`, details);
        node('div', `Попыток отправки уведомления: ${event.notification_attempts}`, details);
        if (event.notification_error) node('div', errors[event.notification_error] || 'Не удалось отправить уведомление', details);
        if (event.notified_at) node('div', `Доставлено в Telegram: ${new Date(event.notified_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}`, details);
        const id = node('div', `Событие: ${event.id}`, details); id.style.overflowWrap = 'anywhere';
        if (data.telegramConfigured && ['failed', 'pending'].includes(event.notification_state)) {
          const retry = node('button', 'Повторить отправку', details); retry.className = 'logout-btn';
          retry.addEventListener('click', async () => {
            retry.disabled = true;
            try {
              const r = await fetch(`/api/admin/privacy-events/${encodeURIComponent(event.id)}/retry`, { method: 'POST', headers: authHeaders() });
              if (!r.ok) throw new Error();
              await load();
            } catch { retry.disabled = false; retry.textContent = 'Не удалось. Повторить'; }
          });
        }
      }
      if (!data.events.length) message('Срабатываний пока нет');
      document.getElementById('privacyPage').textContent = data.total ? `${offset + 1}–${Math.min(offset + 25, data.total)} из ${data.total}` : '0 событий';
      document.getElementById('privacyPrev').disabled = offset === 0;
      document.getElementById('privacyNext').disabled = offset + 25 >= data.total;
    } catch { message('Не удалось загрузить события. Нажмите «Обновить».'); }
    finally { loading = false; }
  }
  window.loadPrivacyEvents = load;
  document.getElementById('privacyRefresh').addEventListener('click', load);
  document.getElementById('privacyStatus').addEventListener('change', () => { offset = 0; void load(); });
  document.getElementById('privacyPrev').addEventListener('click', () => { offset = Math.max(0, offset - 25); void load(); });
  document.getElementById('privacyNext').addEventListener('click', () => { offset += 25; void load(); });
  setInterval(() => { if (document.visibilityState === 'visible' && document.getElementById('dashScreen').style.display !== 'none') void load(); }, 15000);
  if (adminToken) void load();
})();
