'use strict';

/**
 * Проверка Telegram: покажет бота, найдёт chat_id и пришлёт тестовое сообщение.
 * Запуск: node scripts/telegram-test.js
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const configPath = path.join(ROOT, 'config.json');
const fallbackPath = path.join(ROOT, 'config.example.json');

function loadConfig() {
  const file = fs.existsSync(configPath) ? configPath : fallbackPath;
  return { file, data: JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) };
}

async function api(token, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload || {}),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) {
    const error = new Error(json.description || `HTTP ${res.status}`);
    error.code = json.error_code;
    error.description = json.description;
    throw error;
  }
  return json.result;
}

function chats(config) {
  const tg = config.telegram || {};
  const list = Array.isArray(tg.chatIds) ? tg.chatIds.slice() : [];
  if (tg.chatId) list.push(tg.chatId);
  return list.map(String).map((s) => s.trim()).filter(Boolean);
}

async function main() {
  const { file, data: config } = loadConfig();
  const token = process.env.TELEGRAM_BOT_TOKEN || (config.telegram && config.telegram.botToken);

  console.log(`\nКонфиг: ${path.relative(ROOT, file)}\n`);

  if (!token) {
    console.log('✗ Не задан токен бота.');
    console.log('  1. Откройте @BotFather → /newbot → скопируйте токен (вида 8123456789:AAH...)');
    console.log('  2. Вставьте его в config.json → "telegram": { "botToken": "..." }');
    console.log('  3. Запустите этот скрипт снова.\n');
    process.exit(1);
  }

  let me;
  try {
    me = await api(token, 'getMe');
  } catch (error) {
    console.log(`✗ Токен не подошёл: ${error.description || error.message}`);
    console.log('  Проверьте строку botToken — она должна быть целиком, без пробелов.\n');
    process.exit(1);
  }
  console.log(`✓ Бот: @${me.username} (${me.first_name || 'без имени'})`);

  let list = chats(config);
  if (!list.length) {
    console.log('… chat_id не задан, смотрю последние сообщения боту');
    const updates = await api(token, 'getUpdates', { limit: 50 }).catch(() => []);
    const found = new Map();
    for (const update of updates) {
      const message = update.message || update.channel_post || update.edited_message;
      if (!message || !message.chat) continue;
      const name = message.chat.title || [message.chat.first_name, message.chat.last_name].filter(Boolean).join(' ') || message.chat.username || '—';
      found.set(String(message.chat.id), `${name}${message.chat.username ? ` (@${message.chat.username})` : ''}`);
    }
    if (!found.size) {
      console.log('✗ Сообщений боту пока нет.');
      console.log(`  1. Откройте @${me.username} в Telegram и нажмите «Старт» (или напишите «привет»).`);
      console.log('  2. Запустите скрипт снова — chat_id подхватится автоматически.\n');
      process.exit(1);
    }
    console.log('  Нашёл чаты:');
    found.forEach((label, id) => console.log(`   ${id} — ${label}`));
    list = Array.from(found.keys());
    console.log(`\n  Впишите в config.json: "chatIds": [${list.map((id) => `"${id}"`).join(', ')}]\n`);
  }

  let ok = 0;
  for (const chatId of list) {
    try {
      await api(token, 'sendMessage', {
        chat_id: chatId,
        text:
          '✅ <b>Медница: связь есть</b>\n\n' +
          'Это тестовое сообщение. Сюда будут приходить заказы с сайта:\n' +
          'кольцо, размер, покрытие, гравировка, контакты покупателя и сумма.',
        parse_mode: 'HTML',
      });
      console.log(`✓ Сообщение отправлено в ${chatId}`);
      ok += 1;
    } catch (error) {
      const description = error.description || error.message;
      console.log(`✗ ${chatId}: ${description}`);
      if (/chat not found/i.test(description)) {
        console.log('  Бот не может писать в этот чат: нажмите «Старт» у бота или добавьте его в группу.');
      } else if (/bot was blocked/i.test(description)) {
        console.log('  Вы заблокировали бота — разблокируйте в настройках чата.');
      } else if (/not enough rights/i.test(description)) {
        console.log('  В группе боту нужны права писать сообщения (сделайте его админом).');
      }
    }
  }

  console.log(ok ? `\nГотово: ${ok} из ${list.length}. Откройте Telegram и проверьте сообщение.\n` : '\nНи одно сообщение не ушло.\n');
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.error('Ошибка:', error.message);
  process.exit(1);
});
