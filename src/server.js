'use strict';

/**
 * Медница — витрина медных колец.
 * Один процесс: отдаёт статику из public/ и принимает заказы на POST /api/order,
 * пересылая их в Telegram. Зависимостей нет, нужен только Node 18+.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { computeOrder, money } = require('../public/pricing.js');
const telegram = require('./telegram.js');
const store = require('./orders.js');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');

const PORT = Number(process.env.PORT || 3000);
// На хостинге (задан PORT) слушаем все интерфейсы, локально — только localhost.
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

const MAX_BODY = 64 * 1024;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 6;

/* ------------------------------------------------------------------ конфиг */

const CONFIG_FILES = [path.join(ROOT, 'config.json'), path.join(ROOT, 'config.example.json')];
let configCache = { mtime: 0, data: null, file: null };

function loadConfig() {
  const file = CONFIG_FILES.find((f) => fs.existsSync(f));
  if (!file) throw new Error('Не найден config.json — скопируйте config.example.json и заполните его');
  const stat = fs.statSync(file);
  if (configCache.data && configCache.file === file && configCache.mtime === stat.mtimeMs) {
    return configCache.data;
  }

  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  data.telegram = data.telegram || {};
  data.brand = data.brand || {};

  if (process.env.TELEGRAM_BOT_TOKEN) data.telegram.botToken = process.env.TELEGRAM_BOT_TOKEN;
  const envChats = String(process.env.TELEGRAM_CHAT_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (envChats.length) data.telegram.chatIds = envChats;

  configCache = { mtime: stat.mtimeMs, data, file };
  if (file.endsWith('config.example.json')) {
    console.warn('[config] config.json не найден, работаю на config.example.json (демо-режим)');
  }
  return data;
}

function publicConfig(config) {
  const safe = JSON.parse(JSON.stringify(config));
  const configured = telegram.isConfigured(config);
  if (safe.telegram) {
    delete safe.telegram.botToken;
    delete safe.telegram.chatIds;
    delete safe.telegram.chatId;
    safe.telegram.configured = configured;
  }
  safe.telegramConfigured = configured;
  return safe;
}

/* ------------------------------------------------------------------ статика */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const target = path.resolve(PUBLIC_DIR, rel);
  if (!target.startsWith(PUBLIC_DIR + path.sep) && target !== PUBLIC_DIR) {
    sendJson(res, 403, { error: 'forbidden' });
    return;
  }

  fs.stat(target, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA-подобный фолбэк для чистых адресов
      const notFound = path.join(PUBLIC_DIR, '404.html');
      if (fs.existsSync(notFound)) {
        const html = fs.readFileSync(notFound);
        res.writeHead(404, {
          'content-type': MIME['.html'],
          'content-length': html.length,
          'cache-control': 'no-cache',
        });
        res.end(html);
      } else {
        sendJson(res, 404, { error: 'not found' });
      }
      return;
    }

    const ext = path.extname(target).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const isHtml = ext === '.html';
    res.writeHead(200, {
      'content-type': type,
      'content-length': stat.size,
      'cache-control': isHtml ? 'no-cache' : 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
    fs.createReadStream(target).pipe(res);
  });
}

/* ------------------------------------------------------------------ заказы */

const hits = new Map(); // ip -> [timestamps]

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > RATE_MAX;
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) return String(forwarded).split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function clean(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeTelegram(raw) {
  const value = clean(raw, 64).replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '').replace(/^@+/, '');
  if (!value) return { text: '', username: null };
  if (/^[a-zA-Z0-9_]{4,32}$/.test(value)) return { text: `@${value}`, username: value };
  return { text: value, username: null };
}

function validateCustomer(raw) {
  const errors = [];
  const c = raw && typeof raw === 'object' ? raw : {};
  const name = clean(c.name, 80);
  if (name.length < 2) errors.push('Укажите, как к вам обращаться');

  const tg = normalizeTelegram(c.telegram);
  const phone = clean(c.phone, 32);
  if (!tg.text && !phone) errors.push('Оставьте Telegram или телефон для связи');
  if (phone && !/^[+()0-9\s-]{6,32}$/.test(phone)) errors.push('Телефон указан странно — проверьте цифры');

  const city = clean(c.city, 80);
  const comment = clean(c.comment, 600);
  if (!c.consent) errors.push('Нужно согласие на обработку данных');

  return {
    errors,
    customer: {
      name,
      telegram: tg.text,
      telegramUsername: tg.username,
      phone,
      city,
      comment,
      consent: true,
    },
  };
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleOrder(req, res) {
  const config = loadConfig();
  const ip = clientIp(req);
  if (rateLimited(ip)) {
    sendJson(res, 429, { ok: false, errors: ['Слишком много заказов подряд. Напишите нам в Telegram.'] });
    return;
  }

  let payload;
  try {
    const raw = await readBody(req, MAX_BODY);
    payload = JSON.parse(raw || '{}');
  } catch (error) {
    sendJson(res, error.status || 400, { ok: false, errors: ['Не удалось прочитать заказ'] });
    return;
  }

  // ловушка для ботов: поле скрыто от людей
  if (payload && String(payload.trap || '').trim()) {
    sendJson(res, 200, { ok: true, orderId: null, telegram: { status: 'skipped' } });
    return;
  }

  const { errors: customerErrors, customer } = validateCustomer(payload.customer);
  const computed = computeOrder(config, {
    items: payload.items,
    deliveryId: payload.deliveryId,
    giftBox: payload.giftBox,
  });

  const errors = [...customerErrors, ...computed.errors];
  if (payload.deliveryId === 'cdek' || payload.deliveryId === 'post') {
    if (!customer.city) errors.push('Для доставки нужен город');
  }
  if (!computed.delivery) errors.push('Выберите способ получения');

  if (errors.length) {
    sendJson(res, 400, { ok: false, errors: [...new Set(errors)] });
    return;
  }

  const record = store.buildRecord(config, computed, customer, {
    userAgent: clean(req.headers['user-agent'], 160),
    ipHash: crypto.createHash('sha256').update(`${ip}:${config.brand.name || 'ring'}`).digest('hex').slice(0, 12),
    referer: clean(req.headers.referer, 160),
  });

  store.saveOrder(DATA_DIR, record);

  let delivery = { status: 'failed', error: 'нет попытки' };
  try {
    delivery = await telegram.sendOrder(config, record);
  } catch (error) {
    delivery = { status: 'failed', error: String(error.message || error) };
  }

  if (delivery.status !== 'sent') {
    console.error(`[order ${record.id}] Telegram: ${delivery.status} — ${delivery.error}`);
  } else {
    console.log(`[order ${record.id}] ${money(config, record.total)} · ${record.customer.name} · отправлено в Telegram`);
  }

  sendJson(res, 200, {
    ok: true,
    orderId: record.id,
    total: record.total,
    totalLabel: money(config, record.total),
    rings: record.rings,
    telegram: {
      status: delivery.status,
      configured: telegram.isConfigured(config),
    },
    contacts: {
      telegram: (config.brand.contacts && config.brand.contacts.telegramUrl) || null,
      telegramHandle: (config.brand.contacts && config.brand.contacts.telegram) || null,
    },
  });
}

/* ------------------------------------------------------------------ роутинг */

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  res.setHeader('x-frame-options', 'SAMEORIGIN');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'content-security-policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; " +
      "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );

  try {
    if (pathname === '/api/config' && req.method === 'GET') {
      sendJson(res, 200, publicConfig(loadConfig()));
      return;
    }

    if (pathname === '/api/health' && req.method === 'GET') {
      const config = loadConfig();
      sendJson(res, 200, {
        ok: true,
        uptime: Math.round(process.uptime()),
        telegramConfigured: telegram.isConfigured(config),
        dataDir: DATA_DIR,
      });
      return;
    }

    if (pathname === '/api/order' && req.method === 'POST') {
      await handleOrder(req, res);
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: 'unknown endpoint' });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { ok: false, error: 'method not allowed' });
      return;
    }

    serveStatic(req, res, pathname);
  } catch (error) {
    console.error('[server]', error);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'internal error' });
  } finally {
    if (pathname.startsWith('/api/')) {
      res.on('finish', () => {
        console.log(`${req.method} ${pathname} ${res.statusCode} ${Date.now() - started}ms`);
      });
    }
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error('');
    console.error(`  Порт ${PORT} уже занят — похоже, сервер уже запущен в другом окне.`);
    console.error('  Что делать:');
    console.error(`    • открыть http://127.0.0.1:${PORT} — возможно, всё уже работает;`);
    console.error(`    • или запустить на другом порту:  $env:PORT=3001; npm start`);
    console.error('    • или закрыть старое окно с сервером (Ctrl+C).');
    console.error('');
    process.exit(1);
  }
  console.error('[server]', error);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  let config = null;
  try {
    config = loadConfig();
  } catch (error) {
    console.error(`[config] ${error.message}`);
  }
  const configured = config ? telegram.isConfigured(config) : false;
  console.log('');
  console.log(`  ${config ? config.brand.name : 'Витрина'} · медные кольца`);
  console.log(`  Сайт:      http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`  Telegram:  ${configured ? 'подключён ✓' : 'НЕ подключён — заказы только в data/orders.jsonl'}`);
  console.log(`  Заказы:    ${store.ordersFile(DATA_DIR)}`);
  if (!configured) {
    console.log('  Подсказка: node scripts/telegram-test.js — проверит токен и пришлёт тестовое сообщение');
  }
  console.log('');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('\nОстанавливаюсь…');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
