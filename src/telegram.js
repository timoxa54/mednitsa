'use strict';

/**
 * Отправка заказа в Telegram через Bot API (без сторонних библиотек).
 * Настройка: @BotFather -> токен -> config.json -> telegram.botToken / chatIds.
 */

const API_BASE = 'https://api.telegram.org';
const MAX_LEN = 3800;

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
  })[c]);
}

function rub(amount, currency) {
  return `${new Intl.NumberFormat('ru-RU').format(Math.round(Number(amount) || 0))} ${currency || '₽'}`;
}

function pluralRings(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} кольцо`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} кольца`;
  return `${n} колец`;
}

function itemBlock(item, index, currency) {
  const lines = [];
  const head = `<b>${index + 1}. ${esc(item.modelName)}</b> · размер ${item.size ? esc(item.size) : 'уточнить'}`;
  lines.push(head);
  const opts = [];
  if (item.options.width) opts.push(`ширина ${esc(item.options.width)}`);
  if (item.options.profile) opts.push(`профиль ${esc(item.options.profile)}`);
  if (item.options.finish) opts.push(`покрытие ${esc(item.options.finish)}`);
  if (item.options.inlay && item.options.inlay !== 'Без вставки') opts.push(`вставка ${esc(item.options.inlay)}`);
  if (opts.length) lines.push(`   ${opts.join(' · ')}`);
  if (item.engraving) lines.push(`   гравировка: «${esc(item.engraving)}»`);
  const qty = item.qty > 1 ? ` × ${item.qty}` : '';
  lines.push(`   ${rub(item.unitPrice, currency)}${qty} = <b>${rub(item.lineTotal, currency)}</b>`);
  return lines.join('\n');
}

function buildMessage(config, order) {
  const currency = order.currency || (config.currency || '₽');
  const brand = (config.brand && config.brand.name) || 'Медница';
  const parts = [];

  parts.push(`🔔 <b>Новый заказ</b> #${esc(order.id)}`);
  parts.push(`🕒 ${esc(order.createdAtLocal)}`);

  parts.push('');
  parts.push(`<b>Кольца</b>`);
  order.items.forEach((item, i) => {
    parts.push(itemBlock(item, i, currency));
  });

  if (order.giftBox) {
    parts.push('');
    parts.push(`🎁 Подарочная коробка — ${rub(order.giftBoxPrice, currency)}`);
  }
  parts.push(
    `🚚 ${order.delivery ? esc(order.delivery.name) : 'доставка не выбрана'} — ${rub(order.deliveryPrice, currency)}`
  );
  parts.push('');
  parts.push(
    `<b>Итого: ${rub(order.total, currency)}</b> · ${pluralRings(order.rings)} · товары ${rub(order.subtotal, currency)}`
  );

  parts.push('');
  parts.push(`<b>Покупатель</b>`);
  parts.push(`Имя: ${esc(order.customer.name)}`);
  if (order.customer.telegram) parts.push(`Telegram: ${esc(order.customer.telegram)}`);
  if (order.customer.phone) parts.push(`Телефон: ${esc(order.customer.phone)}`);
  if (order.customer.city) parts.push(`Город: ${esc(order.customer.city)}`);
  if (order.customer.comment) parts.push(`Комментарий: ${esc(order.customer.comment)}`);

  parts.push('');
  parts.push(`<i>${esc(brand)} · заказ #${esc(order.id)}</i>`);

  let text = parts.join('\n');
  if (text.length > MAX_LEN) {
    text = `${text.slice(0, MAX_LEN - 60)}\n\n<i>…сообщение обрезано, полный текст в файле заказа</i>`;
  }
  return text;
}

function replyMarkup(order) {
  const username = order.customer && order.customer.telegramUsername;
  if (!username) return undefined;
  return {
    inline_keyboard: [[{ text: '💬 Написать покупателю', url: `https://t.me/${username}` }]],
  };
}

async function callBot(token, method, payload, timeoutMs = 12000) {
  const res = await fetch(`${API_BASE}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) {
    const reason = json && json.description ? json.description : `HTTP ${res.status}`;
    throw new Error(reason);
  }
  return json.result;
}

function chatList(config) {
  const tg = (config && config.telegram) || {};
  const list = Array.isArray(tg.chatIds) ? tg.chatIds.slice() : [];
  if (tg.chatId) list.push(tg.chatId);
  return list
    .map((id) => String(id).trim())
    .filter(Boolean);
}

function isConfigured(config) {
  const tg = (config && config.telegram) || {};
  return Boolean(tg.botToken && chatList(config).length);
}

async function sendText(config, text, extra) {
  const tg = config.telegram || {};
  const token = tg.botToken;
  if (!token) return { status: 'disabled', error: 'Не задан telegram.botToken' };
  const chats = chatList(config);
  if (!chats.length) return { status: 'disabled', error: 'Не задан telegram.chatIds' };

  const results = [];
  for (const chatId of chats) {
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await callBot(token, 'sendMessage', {
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          disable_notification: Boolean(tg.silent),
          link_preview_options: { is_disabled: true },
          ...(extra || {}),
        });
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 1200));
      }
    }
    results.push({
      chatId,
      ok: !lastError,
      error: lastError ? String(lastError.message || lastError) : null,
    });
  }

  const failed = results.filter((r) => !r.ok);
  if (!failed.length) return { status: 'sent', results };
  return {
    status: failed.length === results.length ? 'failed' : 'partial',
    error: failed.map((f) => `${f.chatId}: ${f.error}`).join('; '),
    results,
  };
}

async function sendOrder(config, order) {
  const text = buildMessage(config, order);
  return sendText(config, text, { reply_markup: replyMarkup(order) });
}

module.exports = { sendOrder, sendText, buildMessage, isConfigured, chatList, callBot };
