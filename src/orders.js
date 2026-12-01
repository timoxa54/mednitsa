'use strict';

/**
 * Слой хранения заказов: пишем в data/orders.jsonl (одна строка = один заказ),
 * чтобы заказ не потерялся, даже если Telegram в этот момент недоступен.
 */

const fs = require('node:fs');
const path = require('node:path');

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function makeOrderId() {
  const time = Date.now().toString(36).toUpperCase().slice(-4);
  let tail = '';
  for (let i = 0; i < 2; i += 1) {
    tail += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return `${time}${tail}`;
}

function ordersFile(dataDir) {
  return path.join(dataDir, 'orders.jsonl');
}

function saveOrder(dataDir, record) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.appendFileSync(ordersFile(dataDir), `${JSON.stringify(record)}\n`, 'utf8');
  return record;
}

function listOrders(dataDir) {
  const file = ordersFile(dataDir);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** Человекочитаемая запись заказа: то, что увидит владелец магазина. */
function buildRecord(config, computed, customer, meta) {
  const stamp = new Date();
  const timeZone = config.timeZone || 'Asia/Yekaterinburg';
  const city = (config.brand && config.brand.city) || '';
  let local;
  try {
    local = stamp.toLocaleString('ru-RU', { timeZone, dateStyle: 'short', timeStyle: 'short' });
  } catch {
    local = stamp.toLocaleString('ru-RU');
  }
  return {
    id: makeOrderId(),
    createdAt: stamp.toISOString(),
    createdAtLocal: city ? `${local} (${city})` : local,
    currency: config.currency || '₽',
    rings: computed.rings,
    subtotal: computed.subtotal,
    giftBox: computed.giftBox,
    giftBoxPrice: computed.giftBoxPrice,
    delivery: computed.delivery
      ? { id: computed.delivery.id, name: computed.delivery.name, price: computed.deliveryPrice }
      : null,
    deliveryPrice: computed.deliveryPrice,
    total: computed.total,
    customer,
    items: computed.items.map((it) => ({
      modelId: it.model.id,
      modelName: it.model.name,
      size: it.size,
      qty: it.qty,
      engraving: it.engraving,
      options: {
        width: it.width ? it.width.name : null,
        profile: it.profile ? it.profile.name : null,
        finish: it.finish ? it.finish.name : null,
        inlay: it.inlay ? it.inlay.name : null,
      },
      unitPrice: it.unitPrice,
      lineTotal: it.lineTotal,
      priceLines: it.lines,
    })),
    meta: meta || {},
  };
}

module.exports = { makeOrderId, saveOrder, listOrders, buildRecord, ordersFile };
