'use strict';

/**
 * Самопроверка работающего сайта: статика, конфиг, валидация, приём заказа.
 * Запуск в отдельном окне: node scripts/smoke-test.js [http://127.0.0.1:3000]
 * Тестовый заказ попадёт в data/orders.jsonl — потом удалите его через scripts/orders.js.
 */

const base = (process.argv[2] || process.env.SITE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

let passed = 0;
let failed = 0;

function ok(name, condition, extra) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${name}${extra ? ` — ${extra}` : ''}`);
  }
}

async function postOrder(payload) {
  const res = await fetch(`${base}/api/order`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function main() {
  console.log(`\nПроверяю ${base}\n`);

  const page = await fetch(`${base}/`).catch((e) => ({ ok: false, status: e.message }));
  ok('главная отдаётся', page.ok && page.status === 200, `HTTP ${page.status}`);
  const html = page.ok ? await page.text() : '';
  ok('на странице есть конструктор', html.includes('id="builder"'));
  ok('подключены скрипты', html.includes('ring-preview.js') && html.includes('app.js'));

  const cfgRes = await fetch(`${base}/api/config`);
  const cfg = await cfgRes.json().catch(() => ({}));
  ok('конфиг отдаётся', cfgRes.ok && Array.isArray(cfg.models) && cfg.models.length > 0);
  ok('токен бота не утёк', !JSON.stringify(cfg).includes('botToken'));
  ok('цены и опции на месте', Boolean(cfg.options && cfg.options.width && cfg.pricing));

  const noContact = await postOrder({
    items: [{ modelId: cfg.models[0].id, size: cfg.sizes[0], qty: 1 }],
    deliveryId: cfg.delivery[0].id,
    customer: { name: 'Тест', consent: true },
  });
  ok('заказ без контакта отклонён', noContact.status === 400 && noContact.body.ok === false);
  ok('причина названа', (noContact.body.errors || []).join(' ').includes('Telegram'));

  const noConsent = await postOrder({
    items: [{ modelId: cfg.models[0].id, size: cfg.sizes[0], qty: 1 }],
    deliveryId: cfg.delivery[0].id,
    customer: { name: 'Тест', phone: '+79000000000' },
  });
  ok('заказ без согласия отклонён', noConsent.status === 400);

  const badModel = await postOrder({
    items: [{ modelId: 'нет-такой', size: 18, qty: 1 }],
    deliveryId: cfg.delivery[0].id,
    customer: { name: 'Тест', phone: '+79000000000', consent: true },
  });
  ok('несуществующая модель отклонена', badModel.status === 400);

  const badSize = await postOrder({
    items: [{ modelId: cfg.models[0].id, size: 99, qty: 1 }],
    deliveryId: cfg.delivery[0].id,
    customer: { name: 'Тест', phone: '+79000000000', consent: true },
  });
  ok('некорректный размер отклонён', badSize.status === 400);

  const honeypot = await postOrder({ trap: 'spam', items: [], customer: {} });
  ok('ловушка для ботов молчит', honeypot.status === 200 && honeypot.body.orderId === null);

  const model = cfg.models[0];
  const delivery = cfg.delivery[cfg.delivery.length - 1];
  const good = await postOrder({
    items: [
      {
        modelId: model.id,
        widthId: model.defaults.width,
        profileId: model.defaults.profile,
        finishId: model.defaults.finish,
        inlayId: model.defaults.inlay,
        size: cfg.sizes[Math.floor(cfg.sizes.length / 2)],
        engraving: 'Тест',
        qty: 2,
      },
    ],
    deliveryId: delivery.id,
    giftBox: true,
    customer: {
      name: 'Проверка',
      telegram: '@smoke_test',
      phone: '+7 900 000-00-00',
      city: 'Екатеринбург',
      comment: 'автотест, можно удалить',
      consent: true,
    },
  });

  ok('корректный заказ принят', good.status === 200 && good.body.ok === true, JSON.stringify(good.body).slice(0, 160));
  ok('номер заказа присвоен', Boolean(good.body.orderId));
  ok('сумма посчиталась', Number(good.body.total) > 0, `${good.body.total}`);
  if (good.body.ok) {
    console.log(`\n  Заказ ${good.body.orderId} на ${good.body.totalLabel} · Telegram: ${good.body.telegram.status}`);
  }

  const notFound = await fetch(`${base}/no-such-page`);
  ok('404 отдаётся человечно', notFound.status === 404);

  const trav = await fetch(`${base}/..%2Fconfig.json`);
  ok('конфиг наружу не отдаётся', !(trav.status === 200 && (await trav.text()).includes('botToken')));

  console.log(`\nИтого: ${passed} ок, ${failed} провал(ов)\n`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(`\nНе смог достучаться до ${base}: ${error.message}\nСервер запущен? npm start\n`);
  process.exit(1);
});
