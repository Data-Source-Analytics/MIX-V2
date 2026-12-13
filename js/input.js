/* ============================================================
   MIX — input.js
   Ввод: Apple Pencil (давление/наклон), жесты, слайдеры, клавиши
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;
  const engine = () => MIX.engine;

  let stage = null;
  const pointers = new Map();   // id -> {x, y, startX, startY, t0, moved, type}
  let drawId = null;            // pointer, рисующий сейчас
  let gesture = null;           // жёст двумя+ пальцами
  let pan = null;               // панорама одним пальцем
  let pickerSession = null;     // сессия пипетки
  let cluster = { count: 0, t: 0 };
  let tapEvalTimer = null;
  let lastSingleTap = 0;

  const S = () => (window.MIX.app ? MIX.app.settings : {});

  function toolCanDraw(tool) {
    return tool === 'brush' || tool === 'eraser' || tool === 'smudge';
  }

  function localPoint(e) {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function toDoc(e) {
    const l = localPoint(e);
    return engine().screenToDoc(l.x, l.y);
  }

  function pressureOf(e) {
    if (e.pointerType === 'pen') return (typeof e.pressure === 'number' && e.pressure > 0) ? e.pressure : 0.5;
    return 0.7;
  }

  function penActive() {
    for (const p of pointers.values()) if (p.type === 'pen') return true;
    return false;
  }

  /* ---------- рисование ---------- */
  function startDraw(e) {
    const tool = MIX.app.tool;
    const pt = toDoc(e);
    pt.pressure = pressureOf(e);
    pt.tiltX = e.tiltX || 0;
    pt.tiltY = e.tiltY || 0;
    const ok = engine().beginStroke(pt, tool);
    drawId = ok ? e.pointerId : null;
  }

  function extendDraw(e) {
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    const list = evs.length ? evs : [e];
    for (const ev of list) {
      const pt = toDoc(ev);
      pt.pressure = pressureOf(ev);
      pt.tiltX = ev.tiltX || 0;
      pt.tiltY = ev.tiltY || 0;
      engine().extendStroke(pt);
    }
  }

  /* ---------- пипетка ---------- */
  function startPick(e) {
    pickerSession = { id: e.pointerId, flat: engine().getFlat() };
    pickAt(e);
  }

  function pickAt(e) {
    if (!pickerSession || !pickerSession.flat) return;
    const d = toDoc(e);
    const x = U.clamp(Math.floor(d.x), 0, engine().doc.w - 1);
    const y = U.clamp(Math.floor(d.y), 0, engine().doc.h - 1);
    try {
      const px = pickerSession.flat.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
      MIX.color.set(U.rgbToHex(px[0], px[1], px[2]));
    } catch (err) { /* ignore */ }
  }

  /* ---------- заливка ---------- */
  function doFill(e) {
    const d = toDoc(e);
    engine().applyFill(d.x, d.y, MIX.color.current);
  }

  /* ---------- жест двумя пальцами ---------- */
  function startGesture() {
    const ids = [];
    for (const [id, p] of pointers) if (p.type === 'touch') ids.push(id);
    if (ids.length < 2) return;
    const a = pointers.get(ids[0]);
    const b = pointers.get(ids[1]);
    const r = stage.getBoundingClientRect();
    const mid = { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
    gesture = {
      ids: [ids[0], ids[1]],
      startDist: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y)),
      startAngle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI,
      startScale: engine().view.scale,
      startRot: engine().view.rot,
      anchor: engine().screenToDoc(mid.x, mid.y)
    };
    showZoom();
  }

  function updateGesture() {
    if (!gesture) return;
    const a = pointers.get(gesture.ids[0]);
    const b = pointers.get(gesture.ids[1]);
    if (!a || !b) return;
    const r = stage.getBoundingClientRect();
    const dist = Math.max(8, Math.hypot(b.x - a.x, b.y - a.y));
    const ang = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    const mid = { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
    const scale = U.clamp(gesture.startScale * (dist / gesture.startDist), 0.04, 20);
    let rot = gesture.startRot + (ang - gesture.startAngle);
    // притягивание к 0°
    if (Math.abs(rot) < 2.5) rot = 0;
    engine().composeView(gesture.anchor, mid, scale, rot);
    engine().requestRender();
    showZoom();
  }

  let zoomTimer = null;
  function showZoom() {
    const badge = document.getElementById('zoomBadge');
    if (!badge) return;
    badge.textContent = Math.round(engine().view.scale * 100) + '%' +
      (engine().view.rot ? '  ' + Math.round(engine().view.rot) + '°' : '');
    badge.classList.add('show');
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => badge.classList.remove('show'), 900);
  }

  /* ---------- тапы (undo / redo / пипетка) ---------- */
  function registerTap(t0) {
    const now = performance.now();
    if (now - cluster.t < 140) cluster.count++;
    else cluster.count = 1;
    cluster.t = t0;
    clearTimeout(tapEvalTimer);
    tapEvalTimer = setTimeout(() => {
      if (cluster.count === 2) { engine().undo(); U.toast('Отменено'); }
      else if (cluster.count >= 3) { engine().redo(); U.toast('Возвращено'); }
      cluster = { count: 0, t: 0 };
    }, 330);
  }

  /* ---------- события указателя ---------- */
  function onDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* синтетические события */ }
    const p = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, t0: performance.now(), moved: 0, type: e.pointerType };
    pointers.set(e.pointerId, p);

    const st = S();

    if (e.pointerType === 'pen') {
      if (gesture) gesture = null;
      pan = null;
      if (drawId !== null && pointers.get(drawId) && pointers.get(drawId).type === 'touch') {
        engine().cancelStroke();
        drawId = null;
      }
      const tool = MIX.app.tool;
      if (tool === 'picker') { startPick(e); }
      else if (tool === 'fill') { doFill(e); }
      else if (toolCanDraw(tool)) startDraw(e);
      return;
    }

    if (e.pointerType !== 'touch') {
      // мышь: рисуем как карандаш
      const tool = MIX.app.tool;
      if (tool === 'picker') startPick(e);
      else if (tool === 'fill') doFill(e);
      else if (toolCanDraw(tool)) startDraw(e);
      return;
    }

    /* --- касание --- */
    if (st.palmRejection && penActive()) return;

    const tool = MIX.app.tool;

    if (tool === 'picker' && pointers.size === 1) { startPick(e); return; }
    if (tool === 'fill' && pointers.size === 1 && st.fingerDraw !== false) { doFill(e); return; }

    if (st.fingerDraw === false) {
      if (pointers.size === 1) {
        pan = { id: e.pointerId, startView: { x: engine().view.x, y: engine().view.y }, sx: e.clientX, sy: e.clientY };
      } else {
        if (drawId !== null) { engine().cancelStroke(); drawId = null; }
        pan = null;
        startGesture();
      }
      return;
    }

    if (pointers.size === 1 && toolCanDraw(tool)) {
      startDraw(e);
    } else if (pointers.size >= 2) {
      if (drawId !== null) { engine().cancelStroke(); drawId = null; }
      pan = null;
      startGesture();
    }
  }

  function onMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    p.moved = Math.max(p.moved, Math.hypot(e.clientX - p.startX, e.clientY - p.startY));

    if (e.pointerId === drawId) { extendDraw(e); return; }

    if (pickerSession && e.pointerId === pickerSession.id) { pickAt(e); return; }

    if (gesture && (gesture.ids[0] === e.pointerId || gesture.ids[1] === e.pointerId) && pointers.size >= 2) {
      updateGesture();
      return;
    }

    if (pan && e.pointerId === pan.id) {
      engine().view.x = pan.startView.x + (e.clientX - pan.sx);
      engine().view.y = pan.startView.y + (e.clientY - pan.sy);
      engine().requestRender();
    }
  }

  function onUp(e) {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);

    if (e.pointerId === drawId) {
      drawId = null;
      engine().endStroke();
      return;
    }

    if (pickerSession && e.pointerId === pickerSession.id) {
      pickerSession = null;
      return;
    }

    if (gesture && (gesture.ids[0] === e.pointerId || gesture.ids[1] === e.pointerId)) {
      const touchLeft = [...pointers.values()].filter((q) => q.type === 'touch').length;
      if (touchLeft < 2) gesture = null;
      return;
    }

    if (pan && e.pointerId === pan.id) {
      const quick = performance.now() - p.t0 < 280 && p.moved < 14;
      pan = null;
      if (quick && p.type === 'touch') {
        const now = performance.now();
        if (now - lastSingleTap < 320) {
          // двойной тап → пипетка
          lastSingleTap = 0;
          const d = toDoc(e);
          const hex = engine().pickColor(d.x, d.y);
          MIX.color.set(hex);
          U.toast('Цвет: ' + hex);
        } else {
          lastSingleTap = now;
        }
      }
      return;
    }

    // короткий тап без действия → кластер undo/redo
    if (p && p.type === 'touch' && p.moved < 14 && performance.now() - p.t0 < 280) {
      registerTap(p.t0);
    }
  }

  function onCancel(e) {
    if (e.pointerId === drawId) { drawId = null; engine().cancelStroke(); }
    pointers.delete(e.pointerId);
    if (gesture) {
      const touchLeft = [...pointers.values()].filter((q) => q.type === 'touch').length;
      if (touchLeft < 2) gesture = null;
    }
    if (pan && e.pointerId === pan.id) pan = null;
    if (pickerSession && e.pointerId === pickerSession.id) pickerSession = null;
  }

  /* ---------- боковые слайдеры ---------- */
  function bindEdge(el, onT) {
    if (!el) return;
    let drag = false;
    const handle = (e) => {
      const r = el.getBoundingClientRect();
      const t = U.clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
      onT(t, el);
    };
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      drag = true;
      el.classList.add('drag');
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      handle(e);
    });
    el.addEventListener('pointermove', (e) => { if (drag) handle(e); });
    const stop = () => { drag = false; el.classList.remove('drag'); };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  }

  const sizeFromT = (t) => Math.round(Math.exp(Math.log(320) * t));
  const tFromSize = (s) => U.clamp(Math.log(Math.max(1, s)) / Math.log(320), 0, 1);

  function applySize(t, el) {
    const b = MIX.brushes.current();
    if (!b || !b.p) return;
    b.p.size = sizeFromT(t);
    MIX.brushes.save();
    bus.emit('brush', b);
    updateEdgeUI();
  }

  function applyOpacity(t, el) {
    const b = MIX.brushes.current();
    if (!b || b.p.opacity === undefined) return;
    b.p.opacity = Math.round((0.03 + 0.97 * t) * 100) / 100;
    MIX.brushes.save();
    bus.emit('brush', b);
    updateEdgeUI();
  }

  function updateEdgeUI() {
    const b = MIX.brushes.current();
    if (!b) return;
    const sizeEl = document.getElementById('sizeStrip');
    const opEl = document.getElementById('opacityStrip');
    if (sizeEl) {
      const t = tFromSize(b.p.size);
      sizeEl.querySelector('.es-fill').style.height = (t * 100) + '%';
      sizeEl.querySelector('.es-value').textContent = Math.round(b.p.size);
    }
    if (opEl && b.p.opacity !== undefined) {
      const t = U.clamp((b.p.opacity - 0.03) / 0.97, 0, 1);
      opEl.querySelector('.es-fill').style.height = (t * 100) + '%';
      opEl.querySelector('.es-value').textContent = Math.round(b.p.opacity * 100) + '%';
    }
  }

  /* ---------- клавиатура (для десктопа) ---------- */
  function onKeyDown(e) {
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) engine().redo(); else engine().undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); engine().redo(); return; }
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); bus.emit('save-now'); return; }
    if (mod) return;
    const k = e.key.toLowerCase();
    if (k === 'b') MIX.app.setTool('brush');
    else if (k === 'e') MIX.app.setTool('eraser');
    else if (k === 'g') MIX.app.setTool('fill');
    else if (k === 'i') MIX.app.setTool('picker');
    else if (k === 'u') MIX.app.setTool('smudge');
    else if (k === 'f') engine().fitView();
    else if (k === '[') { const b = MIX.brushes.current(); b.p.size = Math.max(1, b.p.size * 0.85); MIX.brushes.save(); bus.emit('brush', b); updateEdgeUI(); }
    else if (k === ']') { const b = MIX.brushes.current(); b.p.size = Math.min(320, b.p.size * 1.18); MIX.brushes.save(); bus.emit('brush', b); updateEdgeUI(); }
  }

  function onWheel(e) {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    engine().zoomAt({ x: e.clientX - r.left, y: e.clientY - r.top }, e.deltaY < 0 ? 1.08 : 1 / 1.08);
    showZoom();
  }

  /* ---------- инициализация ---------- */
  const IN = {
    init(stageEl) {
      stage = stageEl;
      stage.addEventListener('pointerdown', onDown);
      stage.addEventListener('pointermove', onMove);
      stage.addEventListener('pointerup', onUp);
      stage.addEventListener('pointercancel', onCancel);
      stage.addEventListener('wheel', onWheel, { passive: false });
      // страховка от прокрутки/зума страницы iOS
      stage.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
      document.addEventListener('gesturestart', (e) => e.preventDefault());
      window.addEventListener('keydown', onKeyDown);

      bindEdge(document.getElementById('sizeStrip'), applySize);
      bindEdge(document.getElementById('opacityStrip'), applyOpacity);

      bus.on('brush', updateEdgeUI);
      bus.on('tool', updateEdgeUI);
      updateEdgeUI();
    },
    updateEdgeUI
  };

  window.MIX.input = IN;
})();
