'use strict';

/**
 * Быстрый просмотр заказов из data/orders.jsonl.
 *   node scripts/orders.js            — последние 10
 *   node scripts/orders.js 30         — последние 30
 *   node scripts/orders.js --json     — сырой JSON
 */

const path = require('node:path');
const store = require('../src/orders.js');

const args = process.argv.slice(2);
const json = args.includes('--json');
const limitArg = args.find((a) => /^\d+$/.test(a));
const limit = limitArg ? Number(limitArg) : 10;

const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, '..', 'data');
const all = store.listOrders(dataDir);
const orders = all.slice(-limit).reverse();

if (!orders.length) {
  console.log(`Заказов пока нет. Файл: ${store.ordersFile(dataDir)}`);
  process.exit(0);
}

if (json) {
  console.log(JSON.stringify(orders, null, 2));
  process.exit(0);
}

const money = (n) => new Intl.NumberFormat('ru-RU').format(n || 0);

console.log(`\nВсего заказов: ${all.length}. Показываю ${orders.length}.\n`);
for (const order of orders) {
  console.log('─'.repeat(64));
  console.log(`#${order.id}  ${order.createdAtLocal}  ${money(order.total)} ₽`);
  for (const item of order.items) {
    const opts = [item.options.width, item.options.profile, item.options.finish, item.options.inlay]
      .filter(Boolean)
      .join(' · ');
    console.log(`  • ${item.modelName} · ${item.size || 'размер?'} · ${opts} ×${item.qty} = ${money(item.lineTotal)} ₽`);
    if (item.engraving) console.log(`    гравировка: «${item.engraving}»`);
  }
  if (order.giftBox) console.log(`  🎁 подарочная упаковка`);
  console.log(`  🚚 ${order.delivery ? order.delivery.name : '—'}`);
  const c = order.customer || {};
  console.log(`  👤 ${[c.name, c.telegram, c.phone, c.city].filter(Boolean).join(' · ')}`);
  if (c.comment) console.log(`  💬 ${c.comment}`);
}
console.log('─'.repeat(64));
console.log('');
