/*
 * Общий расчёт цены кольца.
 * Один и тот же файл грузится в браузере (window.RingPricing) и на сервере (require),
 * чтобы витрина и заказ в Telegram никогда не расходились в сумме.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RingPricing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_QTY = 10;
  const MAX_ITEMS = 15;
  const ENGRAVING_ALLOWED = /^[\p{L}\p{N} .,!?'"«»+\-—&♥№:()/]*$/u;

  function pickModel(config, modelId) {
    const list = config.models || [];
    return list.find((m) => String(m.id) === String(modelId)) || null;
  }

  function pickDelivery(config, deliveryId) {
    const list = config.delivery || [];
    return list.find((d) => String(d.id) === String(deliveryId)) || null;
  }

  function allowedFor(config, model, key) {
    const all = (config.options && config.options[key]) || [];
    const whitelist = model && model[key + 's']; // widths / profiles / finishes / inlays
    if (!Array.isArray(whitelist) || !whitelist.length) return all.slice();
    return all.filter((o) => whitelist.some((id) => String(id) === String(o.id)));
  }

  function resolveOption(list, rawId, fallbackId, warnings) {
    if (!list.length) return null;
    const hit = list.find((o) => String(o.id) === String(rawId));
    if (hit) return hit;
    const fb = list.find((o) => String(o.id) === String(fallbackId)) || list[0];
    if (rawId !== undefined && rawId !== null && rawId !== '' && fb) {
      warnings.push(`вариант «${rawId}» недоступен, взят «${fb.name}»`);
    }
    return fb;
  }

  function normalizeEngraving(raw, config) {
    const max = (config.pricing && config.pricing.engravingMaxChars) || 18;
    let text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
    if (text.length > max) text = text.slice(0, max).trim();
    return text;
  }

  function sizeCircumference(size) {
    return size ? Math.round(Number(size) * Math.PI * 10) / 10 : null;
  }

  function sizeLabel(size) {
    if (size === null || size === undefined || size === '' || Number(size) === 0) {
      return 'Размер не указан — подскажу, как измерить';
    }
    const n = Number(size);
    return `${n} (⌀ ${n} мм, ${sizeCircumference(n).toFixed(1).replace('.', ',')} мм по окружности)`;
  }

  function money(config, value) {
    const n = Math.round(Number(value) || 0);
    const formatted = new Intl.NumberFormat('ru-RU').format(n);
    return `${formatted} ${config.currency || '₽'}`;
  }

  /**
   * Считает одно кольцо. Ничего не бросает: всё, что не так, попадает в warnings,
   * жёсткие проблемы — в errors.
   */
  function computeItem(config, raw) {
    const warnings = [];
    const errors = [];
    const p = config.pricing || {};
    const input = raw && typeof raw === 'object' ? raw : {};
    const model = pickModel(config, input.modelId);

    if (!model) {
      return {
        ok: false,
        errors: ['Модель не найдена'],
        warnings,
        qty: 1,
        unitPrice: 0,
        lineTotal: 0,
        lines: [],
        item: null,
      };
    }

    const defs = model.defaults || {};

    const width = resolveOption(
      allowedFor(config, model, 'width'),
      input.widthId,
      defs.width,
      warnings
    );
    const profile = resolveOption(
      allowedFor(config, model, 'profile'),
      input.profileId,
      defs.profile,
      warnings
    );
    const finish = resolveOption(
      allowedFor(config, model, 'finish'),
      input.finishId,
      defs.finish,
      warnings
    );
    const inlay = resolveOption(
      allowedFor(config, model, 'inlay'),
      input.inlayId,
      defs.inlay,
      warnings
    );

    let qty = Math.round(Number(input.qty) || 1);
    if (qty < 1) qty = 1;
    if (qty > MAX_QTY) qty = MAX_QTY;

    // Размер: число из списка либо null («не знаю»)
    const sizes = (config.sizes || []).map(Number);
    let size = null;
    if (input.size !== null && input.size !== undefined && input.size !== '' && input.size !== 'unknown') {
      const candidate = Number(input.size);
      if (Number.isFinite(candidate) && sizes.some((s) => Math.abs(s - candidate) < 0.01)) {
        size = candidate;
      } else {
        warnings.push(`размер «${input.size}» вне сетки, записан как есть`);
        errors.push('Некорректный размер');
      }
    }

    const engraving = normalizeEngraving(input.engraving, config);
    if (engraving && !ENGRAVING_ALLOWED.test(engraving)) {
      warnings.push('в гравировке есть неподдерживаемые символы');
      errors.push('Недопустимые символы в гравировке');
    }
    if (String(input.engraving || '').trim().length > (p.engravingMaxChars || 18)) {
      warnings.push('гравировка обрезана до лимита');
    }

    const lines = [];
    lines.push({ label: 'Модель', value: model.name, price: model.basePrice || 0 });
    if (width) lines.push({ label: 'Ширина', value: width.name, price: width.price || 0 });
    if (profile) lines.push({ label: 'Профиль', value: profile.name, price: profile.price || 0 });
    if (finish) lines.push({ label: 'Покрытие', value: finish.name, price: finish.price || 0 });
    if (inlay && inlay.price) lines.push({ label: 'Вставка', value: inlay.name, price: inlay.price });
    else if (inlay) lines.push({ label: 'Вставка', value: inlay.name, price: 0 });

    let sizeExtra = 0;
    if (size && p.largeSizeFrom && size >= Number(p.largeSizeFrom)) {
      sizeExtra = Number(p.largeSizeExtra) || 0;
      lines.push({ label: 'Крупный размер', value: `${size}`, price: sizeExtra });
    }

    let engravingPrice = 0;
    if (engraving) {
      engravingPrice =
        (Number(p.engravingBase) || 0) + (Number(p.engravingPerChar) || 0) * engraving.length;
      lines.push({
        label: 'Гравировка',
        value: `«${engraving}»`,
        price: engravingPrice,
      });
    }

    const unitPrice = lines.reduce((sum, l) => sum + (Number(l.price) || 0), 0);

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      model,
      size,
      qty,
      engraving,
      width,
      profile,
      finish,
      inlay,
      lines,
      unitPrice,
      lineTotal: unitPrice * qty,
      item: {
        modelId: model.id,
        size,
        qty,
        engraving,
        widthId: width ? width.id : null,
        profileId: profile ? profile.id : null,
        finishId: finish ? finish.id : null,
        inlayId: inlay ? inlay.id : null,
      },
    };
  }

  function computeOrder(config, raw) {
    const p = config.pricing || {};
    const errors = [];
    const warnings = [];
    const rawItems = Array.isArray(raw && raw.items) ? raw.items.slice(0, MAX_ITEMS) : [];
    if (!rawItems.length) errors.push('Корзина пуста');
    if (raw && Array.isArray(raw.items) && raw.items.length > MAX_ITEMS) {
      errors.push('Слишком много позиций в заказе');
    }

    const computedItems = rawItems.map((it) => computeItem(config, it));
    const items = computedItems.filter((it) => it.model);

    if (items.length !== computedItems.length) {
      errors.push('Одна из позиций больше не продаётся — обновите страницу');
    }
    if (rawItems.length && !items.length) {
      errors.push('В заказе нет ни одного кольца');
    }

    computedItems.forEach((it) => warnings.push(...it.warnings));
    computedItems.forEach((it) => errors.push(...it.errors));

    const subtotal = items.reduce((sum, it) => sum + it.lineTotal, 0);
    const rings = items.reduce((sum, it) => sum + it.qty, 0);

    const giftBox = Boolean(raw && raw.giftBox);
    const giftBoxPrice = giftBox ? Number(p.giftBox) || 0 : 0;

    const delivery = pickDelivery(config, raw && raw.deliveryId);
    const deliveryPrice = delivery ? Number(delivery.price) || 0 : 0;
    if (raw && raw.deliveryId && !delivery) errors.push('Способ доставки не найден');

    const total = subtotal + giftBoxPrice + deliveryPrice;
    if (total <= 0) errors.push('Сумма заказа получилась нулевой — напишите нам в Telegram');

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      items,
      rings,
      subtotal,
      giftBox,
      giftBoxPrice,
      giftLabel: p.giftBoxLabel || 'Подарочная упаковка',
      delivery,
      deliveryPrice,
      total,
    };
  }

  return {
    MAX_QTY,
    MAX_ITEMS,
    ENGRAVING_ALLOWED,
    pickModel,
    pickDelivery,
    allowedFor,
    computeItem,
    computeOrder,
    sizeLabel,
    sizeCircumference,
    money,
  };
});
