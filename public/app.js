/* Медница · витрина: конструктор, корзина, оформление заказа */
(function () {
  'use strict';

  const Preview = window.RingPreview;
  const Pricing = window.RingPricing;
  const CART_KEY = 'mednitsa.cart.v1';
  const CHECKOUT_KEY = 'mednitsa.checkout.v1';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  let config = null;

  const state = {
    builder: {
      modelId: 'classic',
      widthId: 4,
      profileId: 'flat',
      finishId: 'polished',
      inlayId: 'none',
      size: 18,
      engraving: '',
      qty: 1,
    },
    cart: [],
    checkout: { deliveryId: 'pickup', giftBox: false },
  };

  /* ------------------------------------------------------------- утилиты */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[c]);
  }

  function money(value) {
    return Pricing.money(config, value);
  }

  function plural(n, forms) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
    return forms[2];
  }

  function currentModel() {
    return Pricing.pickModel(config, state.builder.modelId);
  }

  function optionLabel(group, id) {
    const found = (config.options[group] || []).find((o) => String(o.id) === String(id));
    return found ? found.name : '—';
  }

  function toast(text, ms) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('is-visible');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => el.classList.remove('is-visible'), ms || 2600);
  }

  function previewOptions(item, style) {
    return {
      widthMm: Number(item.widthId) || 3,
      profile: item.profileId,
      finish: item.finishId,
      inlay: item.inlayId,
      engraving: item.engraving || '',
      size: Number(item.size) || 18,
      shape: (Pricing.pickModel(config, item.modelId) || {}).shape || 'ring',
      style: style || 'light',
    };
  }

  /* ------------------------------------------------------- каталог, hero */

  function renderHero() {
    const model = config.models[0];
    const opts = Object.assign({}, model.defaults, { modelId: model.id, engraving: '', size: 18 });
    $('#heroRing').innerHTML = Preview.render(previewOptions(opts, 'dark'));
    $('.hero__caption').innerHTML = `<span></span>${esc(model.name)} · ${esc(
      optionLabel('width', opts.width)
    )} · ${esc(optionLabel('finish', opts.finish))}`;
  }

  function modelFromPrice(model) {
    const base = Number(model.basePrice) || 0;
    let min = Infinity;
    Pricing.allowedFor(config, model, 'width').forEach((w) => {
      Pricing.allowedFor(config, model, 'profile').forEach((p) => {
        Pricing.allowedFor(config, model, 'finish').forEach((f) => {
          Pricing.allowedFor(config, model, 'inlay').forEach((i) => {
            const sum = base + (w.price || 0) + (p.price || 0) + (f.price || 0) + (i.price || 0);
            if (sum < min) min = sum;
          });
        });
      });
    });
    return min === Infinity ? base : min;
  }

  /** Цена той сборки, которая откроется при клике (значения по умолчанию у модели). */
  function defaultPrice(model) {
    const computed = Pricing.computeItem(
      config,
      Object.assign({ modelId: model.id, size: 18, engraving: '', qty: 1 }, model.defaults)
    );
    return computed.unitPrice;
  }

  function renderCatalog() {
    const grid = $('#catalogGrid');
    grid.innerHTML = config.models
      .map((model) => {
        const defaults = Object.assign({ modelId: model.id, engraving: '', size: 18 }, model.defaults);
        const art = model.photo
          ? `<img src="${esc(model.photo)}" alt="Кольцо «${esc(model.name)}»" loading="lazy" decoding="async" />`
          : Preview.render(previewOptions(defaults, 'light'));
        return `
          <article class="card">
            <div class="card__art">${art}</div>
            <div class="card__body">
              <p class="card__tag">ручная работа</p>
              <h3>${esc(model.name)}</h3>
              <p class="card__desc">${esc(model.desc)}</p>
              <div class="card__foot">
                <span class="card__price">${money(defaultPrice(model))}<small>базовая сборка</small></span>
                <button class="card__btn" type="button" data-model="${esc(model.id)}">
                  Настроить →
                </button>
              </div>
            </div>
          </article>`;
      })
      .join('');

    $$('.card__btn', grid).forEach((btn) => {
      btn.addEventListener('click', () => {
        pickModel(btn.dataset.model);
        $('#builder').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  /* ------------------------------------------------------- конструктор */

  function renderModelTabs() {
    const tabs = $('#modelTabs');
    tabs.innerHTML = config.models
      .map((model) => {
        const defaults = Object.assign({ modelId: model.id, engraving: '', size: 18 }, model.defaults);
        return `
          <button class="model-tab" type="button" role="radio" aria-checked="false"
            data-model="${esc(model.id)}">
            ${Preview.render(previewOptions(defaults, 'light'))}
            <span class="model-tab__name">${esc(model.name)}</span>
            <span class="model-tab__price">${money(defaultPrice(model))}</span>
          </button>`;
      })
      .join('');

    $$('.model-tab', tabs).forEach((tab) => {
      tab.addEventListener('click', () => pickModel(tab.dataset.model));
    });
  }

  function pickModel(modelId) {
    const model = Pricing.pickModel(config, modelId);
    if (!model) return;
    state.builder = Object.assign({}, state.builder, {
      modelId: model.id,
      widthId: model.defaults.width,
      profileId: model.defaults.profile,
      finishId: model.defaults.finish,
      inlayId: model.defaults.inlay,
    });
    normalizeBuilder();
    renderModelTabsState();
    renderOptionChips();
    syncBuilder();
  }

  function renderModelTabsState() {
    $$('.model-tab').forEach((tab) => {
      const active = tab.dataset.model === state.builder.modelId;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-checked', String(active));
    });
  }

  function chipMarkup(group, option, selectedId) {
    const active = String(option.id) === String(selectedId);
    const price = Number(option.price) || 0;
    const priceText = price > 0 ? `+${money(price)}` : 'включено';
    const hint = option.hint ? `<span class="chip__hint">${esc(option.hint)}</span>` : '';
    return `
      <button class="chip${active ? ' is-active' : ''}" type="button"
        role="radio" aria-checked="${active}" data-group="${group}" data-id="${esc(option.id)}">
        <span class="chip__top">
          <span class="chip__name">${esc(option.name)}</span>
          <span class="chip__price">${priceText}</span>
        </span>
        ${hint}
      </button>`;
  }

  function renderOptionChips() {
    const model = currentModel();
    const map = {
      width: ['#widthChips', 'widthId'],
      profile: ['#profileChips', 'profileId'],
      finish: ['#finishChips', 'finishId'],
      inlay: ['#inlayChips', 'inlayId'],
    };
    Object.entries(map).forEach(([group, [selector, key]]) => {
      const list = Pricing.allowedFor(config, model, group);
      $(selector).innerHTML = list.map((o) => chipMarkup(group, o, state.builder[key])).join('');
    });

    $$('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const group = chip.dataset.group;
        const key = { width: 'widthId', profile: 'profileId', finish: 'finishId', inlay: 'inlayId' }[group];
        const raw = chip.dataset.id;
        const numeric = ['width'].includes(group);
        state.builder[key] = numeric ? Number(raw) : raw;
        renderOptionChips();
        syncBuilder();
      });
    });
  }

  function normalizeBuilder() {
    const model = currentModel();
    const b = state.builder;
    const fix = (group, key) => {
      const allowed = Pricing.allowedFor(config, model, group);
      const hit = allowed.find((o) => String(o.id) === String(b[key]));
      if (!hit) {
        const fallback =
          allowed.find((o) => String(o.id) === String(model.defaults[key])) || allowed[0];
        b[key] = fallback ? fallback.id : null;
      }
    };
    fix('width', 'widthId');
    fix('profile', 'profileId');
    fix('finish', 'finishId');
    fix('inlay', 'inlayId');
  }

  function renderSizes() {
    const select = $('#sizeSelect');
    select.innerHTML =
      config.sizes.map((s) => `<option value="${s}">${s} размер</option>`).join('') +
      `<option value="">Не знаю — подскажите</option>`;
    select.value = String(state.builder.size);
  }

  function syncBuilder() {
    normalizeBuilder();
    const b = state.builder;

    // превью
    $('#preview').innerHTML = Preview.render(previewOptions(b, 'light'));
    $('#previewName').textContent = currentModel().name;
    $('#previewSpecs').textContent = [
      optionLabel('width', b.widthId),
      optionLabel('profile', b.profileId),
      optionLabel('finish', b.finishId),
      String(b.inlayId) !== 'none' ? optionLabel('inlay', b.inlayId) : null,
      b.size ? `${b.size} размер` : 'размер уточним',
    ]
      .filter(Boolean)
      .join(' · ');

    // цена
    const computed = Pricing.computeItem(config, b);
    $('#builderTotal').textContent = money(computed.lineTotal);
    $('#qtyLabel').textContent =
      b.qty === 1 ? `1 ${plural(1, ['кольцо', 'кольца', 'колец'])}` : `${b.qty} ${plural(b.qty, ['кольцо', 'кольца', 'колец'])}`;
    $('#qtyValue').textContent = String(b.qty);
    $('#qtyMinus').disabled = b.qty <= 1;
    $('#qtyPlus').disabled = b.qty >= Pricing.MAX_QTY;

    if (computed.warnings.length) console.info('[кольцо]', computed.warnings);
  }

  function bindBuilder() {
    const eng = $('#engravingInput');
    let timer = null;
    eng.addEventListener('input', () => {
      state.builder.engraving = eng.value.slice(0, config.pricing.engravingMaxChars || 18);
      clearTimeout(timer);
      timer = setTimeout(syncBuilder, 140);
    });

    $('#sizeSelect').addEventListener('change', (event) => {
      const value = event.target.value;
      state.builder.size = value === '' ? null : Number(value);
      syncBuilder();
    });

    $('#qtyMinus').addEventListener('click', () => {
      state.builder.qty = Math.max(1, state.builder.qty - 1);
      syncBuilder();
    });

    $('#qtyPlus').addEventListener('click', () => {
      state.builder.qty = Math.min(Pricing.MAX_QTY, state.builder.qty + 1);
      syncBuilder();
    });

    $('#builderForm').addEventListener('submit', (event) => {
      event.preventDefault();
      addToCart();
    });
  }

  /* ------------------------------------------------------------ корзина */

  function signature(item) {
    return [item.modelId, item.widthId, item.profileId, item.finishId, item.inlayId, item.size, item.engraving].join('|');
  }

  function addToCart() {
    const model = currentModel();
    const item = {
      modelId: model.id,
      widthId: state.builder.widthId,
      profileId: state.builder.profileId,
      finishId: state.builder.finishId,
      inlayId: state.builder.inlayId,
      size: state.builder.size,
      engraving: state.builder.engraving.trim(),
      qty: state.builder.qty,
    };

    const computed = Pricing.computeItem(config, item);
    if (!computed.ok) {
      toast(computed.errors[0] || 'Проверьте параметры кольца');
      return;
    }

    const sig = signature(item);
    const existing = state.cart.find((c) => signature(c) === sig);
    if (existing) {
      existing.qty = Math.min(Pricing.MAX_QTY, existing.qty + item.qty);
    } else {
      state.cart.push(item);
    }
    saveCart();
    renderCart();
    toast(`${model.name} ${item.size ? `· ${item.size} размер` : ''} — в корзине`);
    pulseCartButton();
  }

  function pulseCartButton() {
    const btn = $('#cartOpen');
    btn.animate(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.08)' },
        { transform: 'scale(1)' },
      ],
      { duration: 420, easing: 'ease-out' }
    );
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    } catch (error) {
      console.warn('Не удалось сохранить корзину', error);
    }
  }

  function loadCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      state.cart = Array.isArray(raw)
        ? raw.filter((item) => item && Pricing.pickModel(config, item.modelId)).slice(0, Pricing.MAX_ITEMS)
        : [];
    } catch {
      state.cart = [];
    }
  }

  function cartTotals() {
    return Pricing.computeOrder(config, {
      items: state.cart,
      deliveryId: state.checkout.deliveryId,
      giftBox: state.checkout.giftBox,
    });
  }

  function renderCart() {
    const wrap = $('#cartItems');
    const count = state.cart.reduce((sum, i) => sum + i.qty, 0);
    const badge = $('#cartCount');
    badge.textContent = String(count);
    badge.dataset.zero = String(count === 0);

    if (!state.cart.length) {
      wrap.innerHTML = `
        <div class="cart-empty">
          <p>Пока пусто. Соберите кольцо в конструкторе — это пара минут.</p>
          <a class="btn btn--ghost" href="#builder" data-close-cart>К конструктору</a>
        </div>`;
      $('#cartTotal').textContent = money(0);
      $('#toCheckout').disabled = true;
      updateMobileBar();
      return;
    }

    wrap.innerHTML = state.cart
      .map((item, index) => {
        const computed = Pricing.computeItem(config, item);
        const specs = [
          optionLabel('width', item.widthId),
          optionLabel('profile', item.profileId),
          optionLabel('finish', item.finishId),
          String(item.inlayId) !== 'none' ? optionLabel('inlay', item.inlayId) : null,
          item.size ? `${item.size} размер` : 'размер уточним',
        ]
          .filter(Boolean)
          .join(' · ');
        return `
          <div class="cart-item" data-index="${index}">
            <div class="cart-item__art">${Preview.render(previewOptions(item, 'light'))}</div>
            <div class="cart-item__main">
              <div class="cart-item__title">
                <h3>${esc(computed.model.name)}</h3>
                <span class="cart-item__price">${money(computed.lineTotal)}</span>
              </div>
              <p class="cart-item__specs">${esc(specs)}</p>
              ${item.engraving ? `<p class="cart-item__engrave">гравировка: «${esc(item.engraving)}»</p>` : ''}
              <div class="cart-item__actions">
                <span class="qty">
                  <button type="button" class="qty__btn" data-act="minus" aria-label="Меньше">−</button>
                  <output class="qty__value">${item.qty}</output>
                  <button type="button" class="qty__btn" data-act="plus" aria-label="Больше">+</button>
                </span>
                <button type="button" class="cart-item__remove" data-act="remove">убрать</button>
              </div>
            </div>
          </div>`;
      })
      .join('');

    const totals = cartTotals();
    $('#cartTotal').textContent = money(totals.subtotal);
    $('#toCheckout').disabled = false;

    $$('.cart-item', wrap).forEach((row) => {
      const index = Number(row.dataset.index);
      row.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.dataset.act;
          const item = state.cart[index];
          if (!item) return;
          if (act === 'plus') item.qty = Math.min(Pricing.MAX_QTY, item.qty + 1);
          if (act === 'minus') item.qty = Math.max(1, item.qty - 1);
          if (act === 'remove') state.cart.splice(index, 1);
          saveCart();
          renderCart();
        });
      });
    });

    updateMobileBar();
  }

  function updateMobileBar() {
    const bar = $('#mobileBar');
    const count = state.cart.reduce((sum, i) => sum + i.qty, 0);
    const totals = cartTotals();
    bar.hidden = false;
    $('#mobileTotal').textContent = count ? money(totals.subtotal) : money(0);
    $('.mobile-bar__label').textContent = count
      ? `${count} ${plural(count, ['кольцо', 'кольца', 'колец'])} в корзине`
      : 'Пока пусто';
    $('#mobileGo').textContent = count ? 'Корзина' : 'Собрать';
  }

  function openDrawer() {
    $('#cartDrawer').classList.add('is-open');
    $('#cartDrawer').setAttribute('aria-hidden', 'false');
    $('#overlay').hidden = false;
    document.body.classList.add('is-locked');
  }

  function closeDrawer() {
    $('#cartDrawer').classList.remove('is-open');
    $('#cartDrawer').setAttribute('aria-hidden', 'true');
    $('#overlay').hidden = true;
    document.body.classList.remove('is-locked');
  }

  /* -------------------------------------------------------- оформление */

  function renderDeliveryChips() {
    const wrap = $('#deliveryChips');
    wrap.innerHTML = config.delivery
      .map(
        (d) => `
        <button class="chip${d.id === state.checkout.deliveryId ? ' is-active' : ''}" type="button"
          role="radio" aria-checked="${d.id === state.checkout.deliveryId}" data-delivery="${esc(d.id)}">
          <span class="chip__top">
            <span class="chip__name">${esc(d.name)}</span>
            <span class="chip__price">${Number(d.price) > 0 ? money(d.price) : 'бесплатно'}</span>
          </span>
          <span class="chip__hint">${esc(d.note || '')}</span>
        </button>`
      )
      .join('');

    $$('[data-delivery]', wrap).forEach((chip) => {
      chip.addEventListener('click', () => {
        state.checkout.deliveryId = chip.dataset.delivery;
        renderDeliveryChips();
        renderCheckoutSummary();
        persistCheckout();
      });
    });
  }

  function renderCheckoutSummary() {
    const totals = cartTotals();
    const rows = state.cart
      .map((item) => {
        const computed = Pricing.computeItem(config, item);
        return `<div class="row row--item"><span>${esc(computed.model.name)} × ${item.qty}${
          item.size ? ` · ${item.size}` : ''
        }</span><strong>${money(computed.lineTotal)}</strong></div>`;
      })
      .join('');

    $('#checkoutSummary').innerHTML = `
      ${rows}
      <hr />
      <div class="row"><span>Кольца</span><strong>${money(totals.subtotal)}</strong></div>
      <div class="row"><span>${esc(config.pricing.giftBoxLabel)}</span><strong>${
        state.checkout.giftBox ? money(totals.giftBoxPrice) : '—'
      }</strong></div>
      <div class="row"><span>${totals.delivery ? esc(totals.delivery.name) : 'Доставка'}</span><strong>${
        totals.deliveryPrice ? money(totals.deliveryPrice) : 'бесплатно'
      }</strong></div>`;

    $('#checkoutTotal').textContent = money(totals.total);
    $('#giftBox').checked = state.checkout.giftBox;
    $('#giftLabel').innerHTML = `${esc(config.pricing.giftBoxLabel)} <small>+${money(
      config.pricing.giftBox
    )}</small>`;
  }

  function persistCheckout() {
    try {
      localStorage.setItem(CHECKOUT_KEY, JSON.stringify(state.checkout));
    } catch {
      /* ignore */
    }
  }

  function restoreCheckout() {
    try {
      const saved = JSON.parse(localStorage.getItem(CHECKOUT_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        const delivery = config.delivery.find((d) => d.id === saved.deliveryId);
        state.checkout.deliveryId = delivery ? delivery.id : config.delivery[0].id;
        state.checkout.giftBox = Boolean(saved.giftBox);
      }
    } catch {
      /* ignore */
    }
    if (!config.delivery.find((d) => d.id === state.checkout.deliveryId)) {
      state.checkout.deliveryId = config.delivery[0].id;
    }
  }

  function openCheckout() {
    if (!state.cart.length) return;
    closeDrawer();
    renderCheckoutSummary();
    $('#checkoutErrors').hidden = true;
    $('#checkoutBody').hidden = false;
    $('#checkoutFoot').hidden = false;
    $('#checkoutSuccess').hidden = true;
    const dialog = $('#checkoutDialog');
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    setTimeout(() => $('#fieldName').focus(), 120);
  }

  function closeCheckout() {
    const dialog = $('#checkoutDialog');
    if (dialog.open) dialog.close();
    else dialog.removeAttribute('open');
  }

  function showErrors(list) {
    const box = $('#checkoutErrors');
    box.innerHTML = `<ul>${list.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function submitOrder(event) {
    event.preventDefault();
    const btn = $('#submitOrder');
    const errors = [];

    const customer = {
      name: $('#fieldName').value.trim(),
      telegram: $('#fieldTelegram').value.trim(),
      phone: $('#fieldPhone').value.trim(),
      city: $('#fieldCity').value.trim(),
      comment: $('#fieldComment').value.trim(),
      consent: $('#fieldConsent').checked,
    };

    if (customer.name.length < 2) errors.push('Напишите, как к вам обращаться');
    if (!customer.telegram && !customer.phone) errors.push('Нужен Telegram или телефон — иначе не смогу ответить');
    if (!customer.consent) errors.push('Поставьте галочку согласия на обработку данных');
    const cityRequired = ['cdek', 'post'].includes(state.checkout.deliveryId);
    if (cityRequired && !customer.city) errors.push('Для доставки нужен город');

    if (errors.length) {
      showErrors(errors);
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Отправляю…';
    $('#checkoutErrors').hidden = true;

    const payload = {
      items: state.cart,
      deliveryId: state.checkout.deliveryId,
      giftBox: state.checkout.giftBox,
      customer,
      trap: $('#fieldTrap').value,
    };

    try {
      const response = await fetch('/api/order', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.ok) {
        const list = (data.errors && data.errors.length ? data.errors : ['Не удалось отправить заказ']).slice();
        showErrors(list);
        return;
      }

      $('#checkoutBody').hidden = true;
      $('#checkoutFoot').hidden = true;
      const success = $('#checkoutSuccess');
      success.hidden = false;
      $('#successId').textContent = done(data);
      $('#successTotal').textContent = data.totalLabel || money(data.total);

      if (data.telegram && data.telegram.status !== 'sent') {
        const link = $('#successTelegram');
        if (data.contacts && data.contacts.telegramHandle) {
          link.href = data.contacts.telegram || '#';
          link.hidden = false;
        } else {
          link.hidden = true;
        }
        $('#successText').textContent =
          'Заказ сохранён. Чтобы наверняка не потеряться — продублируйте его в Telegram одним сообщением.';
      } else {
        $('#successTelegram').hidden = !(data.contacts && data.contacts.telegramHandle);
        if (data.contacts && data.contacts.telegramHandle) {
          $('#successTelegram').href = data.contacts.telegram || '#';
        }
        $('#successText').textContent =
          'Мастер уже получил заявку в Telegram и свяжется с вами, чтобы подтвердить детали и оплату.';
      }

      state.cart = [];
      saveCart();
      renderCart();
      success.scrollTop = 0;
    } catch (error) {
      showErrors([
        'Не удалось отправить заказ: похоже, пропала связь. Попробуйте ещё раз или напишите в Telegram.',
      ]);
      console.error(error);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Отправить заказ';
    }
  }

  function done(data) {
    return `#${data.orderId || '—'}`;
  }

  /* ---------------------------------------------------------- разное */

  function renderStatic() {
    const brand = config.brand;
    document.title = `${brand.name} — ${brand.tagline}`;
    $('#deliveryLead').textContent = config.deliveryNote || '';
    $('#footerAbout').textContent = brand.about || '';
    $('#year').textContent = String(new Date().getFullYear());

    const cheapest = Math.min(...config.models.map((m) => modelFromPrice(m)));
    const priceEl = $('#heroFromPrice');
    if (priceEl && Number.isFinite(cheapest)) priceEl.textContent = `от ${money(cheapest)}`;

    const contacts = brand.contacts || {};
    const items = [];
    if (contacts.telegramUrl || contacts.telegram) {
      items.push(
        `<li><a href="${esc(contacts.telegramUrl || `https://t.me/${String(contacts.telegram).replace('@', '')}`)}" target="_blank" rel="noopener">Telegram ${esc(
          contacts.telegram || ''
        )}</a></li>`
      );
    }
    if (contacts.phone) items.push(`<li><a href="tel:${esc(contacts.phone)}">${esc(contacts.phone)}</a></li>`);
    if (contacts.email) items.push(`<li><a href="mailto:${esc(contacts.email)}">${esc(contacts.email)}</a></li>`);
    if (brand.workHours) items.push(`<li>${esc(brand.workHours)}</li>`);
    $('#footerContacts').innerHTML = items.join('');

    $('#sizeTable').innerHTML = config.sizes
      .map(
        (size) => `
        <tr${size === 18 ? ' class="is-hint"' : ''}>
          <td>${size}</td>
          <td>${size} мм</td>
          <td>${(size * Math.PI).toFixed(1).replace('.', ',')} мм</td>
        </tr>`
      )
      .join('');

    $('#deliveryGrid').innerHTML = config.delivery
      .map(
        (d) => `
        <div class="delivery-card">
          <span class="delivery-card__price">${Number(d.price) > 0 ? money(d.price) : 'бесплатно'}</span>
          <span class="delivery-card__name">${esc(d.name)}</span>
          <span class="delivery-card__note">${esc(d.note || '')}</span>
        </div>`
      )
      .join('');

    $('#faqList').innerHTML = config.faq
      .map(
        (item, index) => `
        <details class="faq__item"${index === 0 ? ' open' : ''}>
          <summary>${esc(item.q)}</summary>
          <p>${esc(item.a)}</p>
        </details>`
      )
      .join('');

    if (!config.telegramConfigured) $('#demoBanner').hidden = false;
  }

  function bindGlobal() {
    $('#cartOpen').addEventListener('click', openDrawer);
    $('#cartClose').addEventListener('click', closeDrawer);
    $('#overlay').addEventListener('click', closeDrawer);
    $('#toCheckout').addEventListener('click', openCheckout);
    $('#checkoutClose').addEventListener('click', closeCheckout);
    $('#successClose').addEventListener('click', () => {
      closeCheckout();
      location.hash = '#catalog';
    });
    $('#checkoutForm').addEventListener('submit', submitOrder);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if ($('#checkoutDialog').open) return;
        if ($('#cartDrawer').classList.contains('is-open')) closeDrawer();
      }
    });

    $('#giftBox').addEventListener('change', (event) => {
      state.checkout.giftBox = event.target.checked;
      persistCheckout();
      renderCheckoutSummary();
    });

    $('#mobileGo').addEventListener('click', () => {
      if (state.cart.length) openDrawer();
      else $('#builder').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    document.addEventListener('click', (event) => {
      const link = event.target.closest('[data-close-cart]');
      if (link) closeDrawer();
    });
  }

  /* ------------------------------------------------------------- старт */

  async function init() {
    try {
      const response = await fetch('/api/config', { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      config = await response.json();
    } catch (error) {
      console.error(error);
      document.body.insertAdjacentHTML(
        'afterbegin',
        '<p class="noscript">Не удалось загрузить конфигурацию магазина. Обновите страницу или напишите мастеру в Telegram.</p>'
      );
      return;
    }

    state.builder.modelId = config.models[0].id;
    state.builder = Object.assign({}, state.builder, {
      widthId: config.models[0].defaults.width,
      profileId: config.models[0].defaults.profile,
      finishId: config.models[0].defaults.finish,
      inlayId: config.models[0].defaults.inlay,
    });
    state.builder.size = config.sizes.includes(18) ? 18 : config.sizes[Math.floor(config.sizes.length / 2)];

    loadCart();
    restoreCheckout();
    renderStatic();
    renderHero();
    renderCatalog();
    renderModelTabs();
    renderModelTabsState();
    renderOptionChips();
    renderSizes();
    bindBuilder();
    syncBuilder();
    renderCart();
    renderDeliveryChips();
    bindGlobal();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
