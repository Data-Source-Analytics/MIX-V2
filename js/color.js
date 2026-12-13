/* ============================================================
   MIX — color.js
   Цвет: HSV-пикер, палитры, недавние цвета
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;

  /* ---------- палитры ---------- */
  const PALETTES = {
    'MIX Essential': {
      label: 'MIX Essential',
      colors: [
        '#ffffff', '#fff7e0', '#d9c3a9', '#b28147', '#8a5a2b', '#5c3a1e',
        '#1b1b1b', '#3d3d3d', '#7f7f7f', '#c9cdd4', '#e8e8ee',
        '#ffd324', '#e8a33d', '#c98a2c', '#ff7a1a', '#e63b2e',
        '#d42a20', '#b01e28', '#ffb3c6', '#f26d7d', '#e0218a',
        '#f107a3', '#b23ff7', '#8b5cf6', '#7b2ff7', '#5f2a8c',
        '#3b4cca', '#2557d6', '#2f9bd6', '#74c0e5', '#21d0d6',
        '#12946e', '#17a398', '#3e9b4f', '#7cb342', '#6c7a2f'
      ]
    },
    'Кожа и тона': {
      label: 'Кожа и тона',
      colors: [
        '#ffe8d6', '#f7dcc0', '#f1c9a5', '#e8b48c', '#dda37a',
        '#d9a06b', '#c68b52', '#b0763f', '#9a6233', '#7d4d27',
        '#5c3a1e', '#3a2614', '#ffe3e0', '#f5c2bd', '#e8a09a'
      ]
    },
    'Пейзаж': {
      label: 'Пейзаж',
      colors: [
        '#0b2e4f', '#155e8a', '#2f9bd6', '#74c0e5', '#b8e3f5',
        '#f4e9c8', '#e8d5a0', '#c9b470', '#8fae4f', '#5a8a3c',
        '#3e6b2c', '#274d1e', '#6b4f2a', '#8a6a3c', '#4a4a3a',
        '#2b2b23', '#f28c5a', '#e06344', '#c94b32', '#8c2f1e'
      ]
    },
    'Неон': {
      label: 'Неон',
      colors: [
        '#ff00ff', '#ff2fbf', '#ff0066', '#ff4747', '#ff7a1a',
        '#ffd324', '#b8ff24', '#3cff4f', '#00ff9c', '#21d0d6',
        '#00d0ff', '#2f9cff', '#5c7cff', '#8b5cf6', '#b23ff7',
        '#e0218a', '#ffffff', '#0b0b12'
      ]
    },
    'Пастель': {
      label: 'Пастель',
      colors: [
        '#ffd6e0', '#ffefcf', '#fbffc8', '#d4f5c2', '#c6f0e4',
        '#c2e7ff', '#cdd3ff', '#e5d4ff', '#ffd6f2', '#ffc8d9',
        '#e8c8c2', '#d9c8c2', '#b8c8d9', '#a3b8c9', '#8f9fb0'
      ]
    },
    'Градации серого': {
      label: 'Градации серого',
      colors: [
        '#ffffff', '#ebebeb', '#d6d6d6', '#c2c2c2', '#adadad',
        '#999999', '#857f7f', '#707070', '#5c5c5c', '#474747',
        '#333333', '#1b1b1b', '#000000'
      ]
    }
  };

  const RECENT_KEY = 'mix:recentColors';
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { recent = []; }

  const C = {
    current: '#1c1828',
    previous: '#ffffff',
    hsv: { h: 250, s: 0.85, v: 0.15 },
    palettes: PALETTES,
    currentPalette: 'MIX Essential',
    recent,

    set(hex, opts) {
      hex = hex.toLowerCase();
      if (hex === C.current) return;
      C.previous = C.current;
      C.current = hex;
      const rgb = U.hexToRgb(hex);
      C.hsv = U.rgbToHsv(rgb.r, rgb.g, rgb.b);
      if (!opts || !opts.silentRecent) pushRecent(hex);
      bus.emit('color', hex);
    },

    setHsv(h, s, v) {
      C.hsv = { h: U.clamp(h, 0, 360), s: U.clamp(s, 0, 1), v: U.clamp(v, 0, 1) };
      const rgb = U.hsvToRgb(C.hsv.h, C.hsv.s, C.hsv.v);
      const hex = U.rgbToHex(rgb.r, rgb.g, rgb.b);
      C.previous = C.current;
      C.current = hex;
      if (!opts || !opts.silentRecent) pushRecent(hex);
      bus.emit('color', hex);
    }
  };

  function pushRecent(hex) {
    const i = recent.indexOf(hex);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(hex);
    if (recent.length > 12) recent.length = 12;
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch (e) { /* ignore */ }
  }

  /* ---------- DOM панели цвета ---------- */
  let svCanvas = null, hueCanvas = null, svCursor = null;
  let panel = null;

  function drawSV() {
    if (!svCanvas) return;
    const ctx = svCanvas.getContext('2d');
    const w = svCanvas.width, h = svCanvas.height;
    const rgb = U.hsvToRgb(C.hsv.h, 1, 1);
    // верх: чистый оттенок; градиент к белому слева и к чёрному снизу
    const base = 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')';
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, base);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const v = ctx.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
    // курсор
    const x = C.hsv.s * w, y = (1 - C.hsv.v) * h;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 10.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawHue() {
    if (!hueCanvas) return;
    const ctx = hueCanvas.getContext('2d');
    const w = hueCanvas.width, h = hueCanvas.height;
    const g = ctx.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 6; i++) {
      const rgb = U.hsvToRgb(i * 60, 1, 1);
      g.addColorStop(i / 6, 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const x = (C.hsv.h / 360) * w;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x, 3); ctx.lineTo(x, h - 3);
    ctx.stroke();
  }

  function buildPanel() {
    const inner = document.getElementById('colorPanelInner');
    if (!inner) return;
    inner.innerHTML = '';

    const head = U.el('div', 'p-head');
    head.innerHTML = '<div class="p-title">Цвет</div>';
    const closeBtn = U.el('button', 'p-close', U.icon('close', 20));
    closeBtn.addEventListener('click', () => C.close());
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = U.el('div', 'p-body');

    // текущий цвет + hex
    const cur = U.el('div', 'cp-current-row');
    cur.innerHTML =
      '<div class="cp-swatch-big" id="cpBig"></div>' +
      '<div class="cp-hex-wrap">' +
      '<input class="cp-hex" id="cpHex" spellcheck="false" autocapitalize="off" autocomplete="off">' +
      '<div class="cp-rgb" id="cpRgb"></div></div>';
    body.appendChild(cur);

    // пикеры
    const pick = U.el('div', 'cp-pickers');
    svCanvas = U.el('canvas');
    svCanvas.id = 'cpSV';
    hueCanvas = U.el('canvas');
    hueCanvas.id = 'cpHue';
    pick.appendChild(svCanvas);
    pick.appendChild(hueCanvas);
    body.appendChild(pick);

    // вкладки
    const tabs = U.el('div', 'cp-tabs');
    const tabPal = U.el('button', 'cp-tab active', 'Палитра');
    const tabRec = U.el('button', 'cp-tab', 'Недавние');
    tabs.appendChild(tabPal); tabs.appendChild(tabRec);
    body.appendChild(tabs);

    // селектор палитры + сетка
    const sel = U.el('select', 'cp-palette-select');
    sel.id = 'cpPaletteSel';
    Object.keys(PALETTES).forEach((k) => {
      const o = document.createElement('option');
      o.value = k; o.textContent = PALETTES[k].label;
      sel.appendChild(o);
    });
    body.appendChild(sel);

    const swatches = U.el('div', 'cp-swatches');
    swatches.id = 'cpSwatches';
    body.appendChild(swatches);

    inner.appendChild(body);

    /* события */
    const hexInput = cur.querySelector('#cpHex');
    hexInput.addEventListener('change', () => {
      let v = hexInput.value.trim().replace('#', '');
      if (v.length === 3) v = v.split('').map((c) => c + c).join('');
      if (/^[0-9a-f]{6}$/i.test(v)) C.set('#' + v);
      syncUI();
    });

    tabPal.addEventListener('click', () => {
      tabPal.classList.add('active'); tabRec.classList.remove('active');
      sel.hidden = false;
      renderSwatches('palette');
    });
    tabRec.addEventListener('click', () => {
      tabRec.classList.add('active'); tabPal.classList.remove('active');
      sel.hidden = true;
      renderSwatches('recent');
    });
    sel.addEventListener('change', () => {
      C.currentPalette = sel.value;
      renderSwatches('palette');
    });

    // SV
    let svDrag = false;
    const svPick = (e) => {
      const r = svCanvas.getBoundingClientRect();
      const x = U.clamp((e.clientX - r.left) / r.width, 0, 1);
      const y = U.clamp((e.clientY - r.top) / r.height, 0, 1);
      C.setHsv(C.hsv.h, x, 1 - y);
      drawSV(); syncUI();
    };
    svCanvas.addEventListener('pointerdown', (e) => {
      svDrag = true;
      svCanvas.setPointerCapture(e.pointerId);
      svPick(e);
    });
    svCanvas.addEventListener('pointermove', (e) => { if (svDrag) svPick(e); });
    svCanvas.addEventListener('pointerup', () => { svDrag = false; });

    // Hue
    let hueDrag = false;
    const huePick = (e) => {
      const r = hueCanvas.getBoundingClientRect();
      const x = U.clamp((e.clientX - r.left) / r.width, 0, 1);
      C.setHsv(x * 360, C.hsv.s || 0.9, C.hsv.v || 0.8);
      drawSV(); drawHue(); syncUI();
    };
    hueCanvas.addEventListener('pointerdown', (e) => {
      hueDrag = true;
      hueCanvas.setPointerCapture(e.pointerId);
      huePick(e);
    });
    hueCanvas.addEventListener('pointermove', (e) => { if (hueDrag) huePick(e); });
    hueCanvas.addEventListener('pointerup', () => { hueDrag = false; });

    bus.on('color', () => syncUI());
    renderSwatches('palette');
    drawSV();
    drawHue();
    syncUI();
    requestAnimationFrame(sizePickers);
  }

  function sizePickers() {
    if (!svCanvas || !svCanvas.clientWidth) { requestAnimationFrame(sizePickers); return; }
    svCanvas.width = Math.round(svCanvas.clientWidth * 2);
    svCanvas.height = Math.round(svCanvas.clientHeight * 2);
    hueCanvas.width = Math.round(hueCanvas.clientWidth * 2);
    hueCanvas.height = Math.round(hueCanvas.clientHeight * 2);
    drawSV();
    drawHue();
  }

  function renderSwatches(mode) {
    const box = document.getElementById('cpSwatches');
    if (!box) return;
    box.innerHTML = '';
    let colors;
    if (mode === 'recent') colors = C.recent.length ? C.recent : ['#ffffff'];
    else colors = PALETTES[C.currentPalette].colors;
    colors.forEach((hex) => {
      const s = U.el('button', 'swatch' + (hex === C.current ? ' active' : ''));
      s.style.background = hex;
      s.title = hex;
      s.addEventListener('click', () => {
        C.set(hex);
        renderSwatches(mode);
      });
      box.appendChild(s);
    });
  }

  function syncUI() {
    const big = document.getElementById('cpBig');
    const hex = document.getElementById('cpHex');
    const rgb = document.getElementById('cpRgb');
    if (big) big.style.background = C.current;
    if (hex && document.activeElement !== hex) hex.value = C.current;
    if (rgb) {
      const c = U.hexToRgb(C.current);
      rgb.textContent = 'RGB ' + c.r + ' · ' + c.g + ' · ' + c.b;
    }
    drawSV();
    drawHue();
  }

  C.open = function () {
    if (!panel) panel = document.getElementById('colorPanel');
    if (!panel.querySelector('.panel-inner')?.childElementCount) buildPanel();
    else { sizePickers(); syncUI(); }
    panel.classList.add('open');
  };
  C.close = function () {
    if (panel) panel.classList.remove('open');
  };
  C.toggle = function () {
    if (panel && panel.classList.contains('open')) C.close();
    else C.open();
  };
  C.rebuild = buildPanel;

  window.MIX.color = C;
})();
