/*
 * Параметрический рендер кольца в SVG — вид сверху-сбоку, как на фото товара.
 * Никаких фотографий: форма, ширина, покрытие, вставка и гравировка
 * рисуются по выбранным параметрам, поэтому витрина и конструктор всегда совпадают.
 *
 * Геометрия: верхняя грань обода (кольцо-эллипс) + видимая наружная стенка снизу
 * (тот же контур, сдвинутый вниз). Через отверстие видна дальняя внутренняя стенка.
 */
(function (root) {
  'use strict';

  const SIZE = 360;
  const CX = SIZE / 2;
  const CY = SIZE / 2;
  const TILT = 0.62; // сплющивание по вертикали: насколько кольцо наклонено к зрителю
  let counter = 0;

  // палитры: [блик, светлый, средний, тень, глубокая тень, край]
  const METALS = {
    polished: ['#ffe7cf', '#f7c294', '#de9763', '#b26d3f', '#8a4d28', '#63320f'],
    matte: ['#f8d8b8', '#e7b58d', '#ca8b60', '#a46941', '#845030', '#64391c'],
    brushed: ['#fddcb9', '#efbb8e', '#d3966b', '#a96d44', '#875131', '#653a1c'],
    hammered: ['#ffe1c1', '#f4be91', '#d89564', '#ae6c40', '#8a502a', '#67391b'],
    patina: ['#d3ab85', '#9e7557', '#6c4f39', '#483226', '#2d1e16', '#1a100b'],
  };

  const INLAY = {
    silver: ['#ffffff', '#eef4f6', '#cdd8dd', '#96a5ac', '#bcc8ce', '#eaf1f4'],
    brass: ['#fff4cb', '#f0d798', '#cdaa64', '#9e7e40', '#d7ba7a', '#f7e9bd'],
  };

  const f = (n) => Math.round(n * 100) / 100;

  /** Подмешать цвет — например, тёплый блик для металла на тёмном фоне */
  function mixColor(hex, amount, target) {
    const parse = (h) => {
      const m = /^#([0-9a-f]{6})$/i.exec(h);
      if (!m) return null;
      const num = parseInt(m[1], 16);
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    };
    const from = parse(hex);
    const to = parse(target || '#ffffff');
    if (!from || !to) return hex;
    const out = from.map((c, i) => Math.round(c + (to[i] - c) * amount));
    return `#${((out[0] << 16) | (out[1] << 8) | out[2]).toString(16).padStart(6, '0')}`;
  }

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[c]);
  }

  function ellipse(cx, cy, rx, ry) {
    return `M ${f(cx - rx)} ${f(cy)} a ${f(rx)} ${f(ry)} 0 1 0 ${f(rx * 2)} 0 a ${f(rx)} ${f(ry)} 0 1 0 ${f(-rx * 2)} 0 Z`;
  }

  /** Кольцо в проекции: внешний эллипс минус внутренний */
  function annulus(cx, cy, Ro, Ri, k) {
    const tilt = k || TILT;
    return `${ellipse(cx, cy, Ro, Ro * tilt)} ${ellipse(cx, cy, Ri, Ri * tilt)}`;
  }

  /** Точка на эллипсе: deg как на циферблате (0 — вверх, дальше по часовой) */
  function pt(cx, cy, rx, ry, deg) {
    const a = ((deg - 90) * Math.PI) / 180;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  }

  function sector(cx, cy, rxO, ryO, rxI, ryI, from, to) {
    const [x1, y1] = pt(cx, cy, rxO, ryO, from);
    const [x2, y2] = pt(cx, cy, rxO, ryO, to);
    const [x3, y3] = pt(cx, cy, rxI, ryI, to);
    const [x4, y4] = pt(cx, cy, rxI, ryI, from);
    const large = Math.abs(to - from) > 180 ? 1 : 0;
    const sweep = to > from ? 1 : 0;
    return (
      `M ${f(x1)} ${f(y1)} A ${f(rxO)} ${f(ryO)} 0 ${large} ${sweep} ${f(x2)} ${f(y2)} ` +
      `L ${f(x3)} ${f(y3)} A ${f(rxI)} ${f(ryI)} 0 ${large} ${1 - sweep} ${f(x4)} ${f(y4)} Z`
    );
  }

  /** Ломаная по дуге — надёжная база для текста и бликов вдоль кривой */
  function arcPolyline(cx, cy, rx, ry, from, to, steps) {
    const n = steps || 30;
    const points = [];
    for (let i = 0; i <= n; i += 1) {
      const deg = from + ((to - from) * i) / n;
      const [x, y] = pt(cx, cy, rx, ry, deg);
      points.push(`${f(x)} ${f(y)}`);
    }
    return `M ${points.join(' L ')}`;
  }

  function gradient(id, colors, kind) {
    const stops = colors
      .map((c, i) => `<stop offset="${(i * 100) / (colors.length - 1)}%" stop-color="${c}"/>`)
      .join('');
    if (kind === 'radial') return `<radialGradient id="${id}" cx="34%" cy="16%" r="92%">${stops}</radialGradient>`;
    return `<linearGradient id="${id}" x1="12%" y1="0%" x2="86%" y2="100%">${stops}</linearGradient>`;
  }

  function textureFilters(uid, finish) {
    if (finish === 'hammered') {
      return `
        <filter id="shape-${uid}" x="-15%" y="-15%" width="130%" height="130%">
          <feTurbulence type="fractalNoise" baseFrequency="0.055" numOctaves="3" seed="11" result="n"/>
          <feDisplacementMap in="SourceGraphic" in2="n" scale="4" xChannelSelector="R" yChannelSelector="G"/>
        </filter>
        <filter id="dark-${uid}" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.085" numOctaves="3" seed="5" result="n"/>
          <feColorMatrix in="n" type="matrix"
            values="0 0 0 0 0.15  0 0 0 0 0.08  0 0 0 0 0.03  0 0 0 -1.1 0.78"/>
        </filter>
        <filter id="light-${uid}" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.085" numOctaves="3" seed="21" result="n"/>
          <feColorMatrix in="n" type="matrix"
            values="0 0 0 0 1  0 0 0 0 0.95  0 0 0 0 0.85  0 0 0 1.2 -0.66"/>
        </filter>`;
    }
    if (finish === 'brushed') {
      return `
        <filter id="dark-${uid}" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9 0.016" numOctaves="2" seed="9" result="n"/>
          <feColorMatrix in="n" type="matrix"
            values="0 0 0 0 0.36  0 0 0 0 0.21  0 0 0 0 0.12  0 0 0 -1.0 0.58"/>
        </filter>
        <filter id="light-${uid}" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.95 0.014" numOctaves="2" seed="14" result="n"/>
          <feColorMatrix in="n" type="matrix"
            values="0 0 0 0 1  0 0 0 0 0.97  0 0 0 0 0.92  0 0 0 0.9 -0.5"/>
        </filter>`;
    }
    if (finish === 'matte') {
      return `
        <filter id="dark-${uid}" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="4" result="n"/>
          <feColorMatrix in="n" type="matrix"
            values="0 0 0 0 0.42  0 0 0 0 0.27  0 0 0 0 0.16  0 0 0 -0.9 0.46"/>
        </filter>`;
    }
    if (finish === 'patina') {
      return `
        <filter id="dark-${uid}" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.055" numOctaves="4" seed="17" result="n"/>
          <feColorMatrix in="n" type="matrix"
            values="0 0 0 0 0.06  0 0 0 0 0.045  0 0 0 0 0.03  0 0 0 -1.2 0.8"/>
        </filter>
        <filter id="green-${uid}" x="0%" y="0%" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="3" seed="29" result="n"/>
          <feColorMatrix in="n" type="matrix"
            values="0 0 0 0 0.28  0 0 0 0 0.55  0 0 0 0 0.46  0 0 0 0.95 -0.62"/>
        </filter>`;
    }
    return '';
  }

  /* --------------------------------------------------------------- обод */

  function bandMarkup(uid, g, defsUid) {
    const d = defsUid || uid;
    const { cx, cy, Ro, Ri, w } = g; // w — высота видимой наружной стенки
    const cw = cy + w; // центр «стенки»
    const clipTop = `cptop-${uid}`;
    const clipWall = `cpwall-${uid}`;
    const clipHole = `cphole-${uid}`;
    const out = [];

    out.push(`<clipPath id="${clipTop}"><path d="${annulus(cx, cy, Ro, Ri)}" clip-rule="evenodd"/></clipPath>`);
    out.push(`<clipPath id="${clipWall}"><path d="${annulus(cx, cw, Ro, Ri)}" clip-rule="evenodd"/></clipPath>`);
    out.push(`<clipPath id="${clipHole}">${ellipse(cx, cy, Ri, Ri * TILT)}</clipPath>`);

    // наружная стенка обода (видна снизу)
    out.push(
      `<path d="${annulus(cx, cw, Ro, Ri)}" fill-rule="evenodd" fill="url(#wall-${d})"/>` +
        `<g clip-path="url(#${clipWall})">` +
        `<rect x="${f(cx - Ro)}" y="${f(cw - Ro * TILT)}" width="${f(Ro * 2)}" height="${f(Ro * TILT * 2 + w)}" fill="url(#wallShade-${d})"/>` +
        `<path d="${arcPolyline(cx, cw, Ro - 1.6, (Ro - 1.6) * TILT, 28, 152)}" fill="none" stroke="rgba(255,236,214,0.42)" stroke-width="${f(Math.max(1.6, w * 0.5))}" filter="url(#blur-${d})" stroke-linecap="round"/>` +
        `</g>`
    );

    // верхняя грань
    const bulge = g.finish === 'hammered' ? ` filter="url(#shape-${d})"` : '';
    out.push(
      `<path d="${annulus(cx, cy, Ro, Ri)}" fill-rule="evenodd" fill="url(#metal-${d})"${bulge}/>`
    );

    if (g.finish !== 'polished') {
      out.push(
        `<g clip-path="url(#${clipTop})">` +
          `<rect x="${f(cx - Ro)}" y="${f(cy - Ro * TILT)}" width="${f(Ro * 2)}" height="${f(Ro * TILT * 2)}" filter="url(#dark-${d})" opacity="${
            g.finish === 'patina' ? 0.78 : 0.4
          }"/>` +
          (g.finish === 'patina'
            ? `<rect x="${f(cx - Ro)}" y="${f(cy - Ro * TILT)}" width="${f(Ro * 2)}" height="${f(Ro * TILT * 2)}" filter="url(#green-${d})" opacity="0.28"/>`
            : '') +
          (g.finish === 'hammered' || g.finish === 'brushed'
            ? `<rect x="${f(cx - Ro)}" y="${f(cy - Ro * TILT)}" width="${f(Ro * 2)}" height="${f(Ro * TILT * 2)}" filter="url(#light-${d})" opacity="0.35"/>`
            : '') +
          `</g>`
      );
    }

    // объём верхней грани
    out.push(
      `<g clip-path="url(#${clipTop})">` +
        `<ellipse cx="${f(cx - Ro * 0.28)}" cy="${f(cy - Ro * TILT * 0.55)}" rx="${f(Ro * 0.62)}" ry="${f(Ro * TILT * 0.5)}" fill="url(#sheen-${d})"/>` +
        `<ellipse cx="${f(cx + Ro * 0.55)}" cy="${f(cy + Ro * TILT * 0.72)}" rx="${f(Ro * 0.5)}" ry="${f(Ro * TILT * 0.4)}" fill="url(#shade-${d})"/>` +
        `</g>`
    );

    // профиль
    if (g.profile === 'domed') {
      out.push(
        `<g clip-path="url(#${clipTop})">` +
          `<ellipse cx="${cx}" cy="${cy}" rx="${f((Ro + Ri) / 2)}" ry="${f(((Ro + Ri) / 2) * TILT)}" fill="none" stroke="rgba(255,240,224,0.24)" stroke-width="${f(g.t * 0.5)}" filter="url(#blur-${d})"/>` +
          `</g>`
      );
    } else if (g.profile === 'faceted') {
      let lines = '';
      const facets = 16;
      for (let i = 0; i < facets; i += 1) {
        const deg = (360 / facets) * i;
        const [x1, y1] = pt(cx, cy, Ro - 0.5, (Ro - 0.5) * TILT, deg);
        const [x2, y2] = pt(cx, cy, Ri + 0.5, (Ri + 0.5) * TILT, deg);
        lines += `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="rgba(52,26,10,0.2)" stroke-width="1"/>`;
      }
      out.push(`<g clip-path="url(#${clipTop})">${lines}</g>`);
      for (let i = 0; i < facets; i += 2) {
        const deg1 = (360 / facets) * i;
        out.push(
          `<path d="${sector(cx, cy, Ro, Ro * TILT, Ri, Ri * TILT, deg1, deg1 + 360 / facets)}" fill="rgba(255,242,228,0.1)"/>`
        );
      }
    }

    // вставка
    if (g.inlay && g.inlay !== 'none' && INLAY[g.inlay]) {
      const rx = (Ro + Ri) / 2;
      const ry = rx * TILT;
      const iw = Math.min(Math.max(g.t * 0.34, 2.4), 6.5);
      out.push(
        `<ellipse cx="${cx}" cy="${cy}" rx="${f(rx)}" ry="${f(ry)}" fill="none" stroke="rgba(28,14,6,0.38)" stroke-width="${f(iw + 1.4)}" opacity="0.5"/>` +
          `<ellipse cx="${cx}" cy="${cy}" rx="${f(rx)}" ry="${f(ry)}" fill="none" stroke="url(#inlay-${d}-${g.inlay})" stroke-width="${f(iw)}"/>`
      );
    }

    // дальняя внутренняя стенка, видна через отверстие
    out.push(
      `<g clip-path="url(#${clipHole})">` +
        `<ellipse cx="${cx}" cy="${f(cy + g.t * 0.5)}" rx="${f(Ri - 0.5)}" ry="${f((Ri - 0.5) * TILT)}" fill="none" stroke="rgba(72,38,16,0.5)" stroke-width="${f(g.t * 0.7)}" filter="url(#blur-${d})"/>` +
        `<path d="${arcPolyline(cx, cy, Ri - 2, (Ri - 2) * TILT, 208, 332)}" fill="none" stroke="rgba(255,206,166,0.3)" stroke-width="${f(Math.max(1.4, g.t * 0.14))}" filter="url(#blur-${d})" stroke-linecap="round"/>` +
        `</g>`
    );

    // кромки
    out.push(
      `<path d="${ellipse(cx, cy, Ro, Ro * TILT)}" fill="none" stroke="url(#edge-${d})" stroke-width="1.5"/>` +
        `<path d="${ellipse(cx, cy, Ri, Ri * TILT)}" fill="none" stroke="rgba(40,20,8,0.5)" stroke-width="1.3"/>`
    );

    // блики по верхней грани
    out.push(
      `<g clip-path="url(#${clipTop})">` +
        `<path d="${arcPolyline(cx, cy, Ro - 2, (Ro - 2) * TILT, 202, 338)}" fill="none" stroke="rgba(255,252,246,0.66)" stroke-width="${f(Math.max(1.4, g.t * 0.13))}" filter="url(#blur-${d})" stroke-linecap="round"/>` +
        `<path d="${arcPolyline(cx, cy, Ro - 2, (Ro - 2) * TILT, 22, 148)}" fill="none" stroke="rgba(52,24,8,0.3)" stroke-width="${f(Math.max(2, g.t * 0.22))}" filter="url(#blur-${d})" stroke-linecap="round"/>` +
        `<path d="${arcPolyline(cx, cy, Ri + 2, (Ri + 2) * TILT, 210, 330)}" fill="none" stroke="rgba(255,243,228,0.4)" stroke-width="${f(Math.max(1.2, g.t * 0.1))}" filter="url(#blur-${d})" stroke-linecap="round"/>` +
        `</g>`
    );

    return out.join('');
  }

  function signetPlate(uid, g) {
    const { cx, cy, Ro, Ri } = g;
    const span = 27;
    return (
      `<path d="${sector(cx, cy, Ro + 1, (Ro + 1) * TILT, Ri - 1, (Ri - 1) * TILT, 90 - span, 90 + span)}" fill="url(#plate-${uid})" stroke="rgba(255,242,228,0.4)" stroke-width="1"/>` +
      `<path d="${arcPolyline(cx, cy - 0.5, Ro - g.t * 0.3, (Ro - g.t * 0.3) * TILT, 90 - span + 4, 90 + span - 4, 18)}" fill="none" stroke="rgba(255,250,244,0.45)" stroke-width="${f(Math.max(1.4, g.t * 0.13))}" filter="url(#blur-${uid})" stroke-linecap="round"/>`
    );
  }

  function engravingLayer(uid, g) {
    const text = String(g.engraving || '').trim();
    if (!text) return '';
    // гравировка идёт по наружной стенке обода, внизу — там лучше читается
    const rx = g.Ro * 0.965;
    const ry = rx * TILT;
    const path = arcPolyline(g.cx, g.cy + g.w * 0.6, rx, ry, 118, 62, 26);
    const light = g.finish === 'patina';
    const fontSize = Math.max(7, Math.min(13, 150 / Math.max(text.length, 5)));
    return (
      `<defs><path id="eng-${uid}" d="${path}"/></defs>` +
      `<text font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${f(fontSize)}"
        fill="${light ? 'rgba(250,232,212,0.9)' : 'rgba(58,28,10,0.72)'}" letter-spacing="0.4" text-anchor="middle">
        <textPath href="#eng-${uid}" startOffset="50%">${esc(text)}</textPath>
      </text>`
    );
  }

  function defsFor(uid, g) {
    const base = METALS[g.finish] || METALS.polished;
    const dark = g.style === 'dark';
    // на тёмном фоне металл подсвечивают сильнее — иначе он сливается с подложкой
    const colors = dark
      ? base.map((c, i) => mixColor(c, i < 3 ? 0.26 : 0.4, '#ffd7ad'))
      : base;
    const wallDark = ['#3a1e0d', '#5d3118', '#8a4f27', '#b3763f'];
    const wallColors = g.finish === 'patina' ? ['#231710', '#3a281d', '#5e4635', '#8a6a52'] : wallDark;
    return `
      <defs>
        <filter id="soft-${uid}" x="-45%" y="-45%" width="190%" height="190%">
          <feGaussianBlur stdDeviation="${f(Math.max(5, g.Ro * 0.09))}"/>
        </filter>
        <filter id="blur-${uid}" x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="${f(Math.max(1.3, g.t * 0.14))}"/>
        </filter>
        ${gradient(`metal-${uid}`, colors, g.finish === 'polished' ? 'radial' : 'linear')}
        ${gradient(`wall-${uid}`, wallColors, 'linear')}
        <linearGradient id="wallShade-${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="rgba(36,16,4,0.55)"/>
          <stop offset="55%" stop-color="rgba(36,16,4,0.08)"/>
          <stop offset="100%" stop-color="rgba(255,214,170,0.18)"/>
        </linearGradient>
        <radialGradient id="sheen-${uid}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(255,246,236,${dark ? 0.32 : 0.36})"/>
          <stop offset="60%" stop-color="rgba(255,238,220,0.08)"/>
          <stop offset="100%" stop-color="rgba(255,238,220,0)"/>
        </radialGradient>
        <radialGradient id="shade-${uid}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(46,22,8,0.3)"/>
          <stop offset="70%" stop-color="rgba(46,22,8,0.06)"/>
          <stop offset="100%" stop-color="rgba(46,22,8,0)"/>
        </radialGradient>
        <linearGradient id="edge-${uid}" x1="0%" y1="0%" x2="30%" y2="100%">
          <stop offset="0%" stop-color="rgba(255,248,240,0.6)"/>
          <stop offset="45%" stop-color="rgba(255,214,180,0.14)"/>
          <stop offset="100%" stop-color="rgba(44,20,6,0.5)"/>
        </linearGradient>
        <linearGradient id="plate-${uid}" x1="6%" y1="0%" x2="70%" y2="130%">
          <stop offset="0%" stop-color="${colors[0]}"/>
          <stop offset="55%" stop-color="${colors[2]}"/>
          <stop offset="100%" stop-color="${colors[4]}"/>
        </linearGradient>
        <linearGradient id="inlay-${uid}-silver" x1="0%" y1="0%" x2="100%" y2="100%">
          ${INLAY.silver.map((c, i) => `<stop offset="${(i * 100) / (INLAY.silver.length - 1)}%" stop-color="${c}"/>`).join('')}
        </linearGradient>
        <linearGradient id="inlay-${uid}-brass" x1="0%" y1="0%" x2="100%" y2="100%">
          ${INLAY.brass.map((c, i) => `<stop offset="${(i * 100) / (INLAY.brass.length - 1)}%" stop-color="${c}"/>`).join('')}
        </linearGradient>
        <radialGradient id="halo-${uid}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${dark ? 'rgba(205,124,66,0.2)' : 'rgba(196,116,58,0.11)'}"/>
          <stop offset="65%" stop-color="rgba(196,116,58,0.03)"/>
          <stop offset="100%" stop-color="rgba(196,116,58,0)"/>
        </radialGradient>
        ${textureFilters(uid, g.finish)}
      </defs>`;
  }

  function shadow(uid, g, dx) {
    const { cx, cy, Ro, Ri, w } = g;
    const shift = dx || 0;
    return (
      `<ellipse cx="${f(cx + shift)}" cy="${f(cy + w + Ro * TILT * 0.75)}" rx="${f(Ro * 0.98)}" ry="${f(Ro * TILT * 0.42)}" fill="rgba(52,29,13,0.24)" filter="url(#soft-${uid})"/>` +
      `<ellipse cx="${f(cx + shift)}" cy="${f(cy + w + Ro * TILT + 3)}" rx="${f(Ri * 0.92)}" ry="${f(Ri * TILT * 0.16)}" fill="rgba(40,22,10,0.2)" filter="url(#soft-${uid})"/>`
    );
  }

  /* ---------------------------------------------------------------- вход */

  /**
   * opts: { widthMm, profile, finish, inlay, engraving, size, shape, style }
   */
  function ringSVG(opts) {
    const o = Object.assign(
      {
        widthMm: 4,
        profile: 'flat',
        finish: 'polished',
        inlay: 'none',
        engraving: '',
        size: 18,
        shape: 'ring',
        style: 'light',
      },
      opts || {}
    );

    const uid = `r${(counter += 1)}`;
    const t = Math.min(44, Math.max(6.5, Number(o.widthMm) * 4.9));
    const sizeN = Number(o.size) || 18;
    const rIn = 74 + (sizeN - 15) * 1.7;
    const Ro = rIn + t;
    const Ri = rIn;
    const w = Math.min(t * 0.62, 24);

    const targetWidth = 130 + (sizeN - 18) * 2.2;
    const scale = Math.min(1.55, targetWidth / Ro);

    const g = {
      cx: CX,
      cy: CY,
      Ro,
      Ri,
      t,
      w,
      finish: o.finish,
      profile: o.profile,
      inlay: o.inlay,
      style: o.style,
    };

    const body = [];
    if (o.shape === 'duo') {
      const left = `translate(${f(-Ro * 0.5)} 6) scale(0.6) translate(${f(Ro * 0.5)} -6)`;
      const right = `translate(${f(Ro * 0.52)} -8) scale(0.6) translate(${f(-Ro * 0.52)} 8)`;
      body.push(
        `<g transform="${left}">${shadow(uid, g)}${bandMarkup(`${uid}a`, g, uid)}${engravingLayer(`${uid}a`, g)}</g>`
      );
      body.push(`<g transform="${right}">${shadow(uid, g)}${bandMarkup(`${uid}b`, g, uid)}</g>`);
    } else {
      body.push(shadow(uid, g));
      body.push(bandMarkup(uid, g));
      if (o.shape === 'signet') body.push(signetPlate(uid, g));
      body.push(engravingLayer(uid, g));
    }

    return `<svg viewBox="0 0 ${SIZE} ${SIZE}" xmlns="http://www.w3.org/2000/svg" role="img"
      aria-label="Кольцо: ${esc(o.finish)}, ${esc(o.widthMm)} мм" class="ring-svg" focusable="false">
      ${defsFor(uid, g)}
      ${o.style === 'dark' ? '' : `<circle cx="${CX}" cy="${CY}" r="${160}" fill="url(#halo-${uid})"/>`}
      <g transform="translate(${f(CX)} ${f(CY)}) scale(${scale.toFixed(3)}) translate(${f(-CX)} ${f(-CY)})">
        ${body.join('')}
      </g>
    </svg>`;
  }

  root.RingPreview = { render: ringSVG, SIZE, TILT };
})(typeof globalThis !== 'undefined' ? globalThis : this);
