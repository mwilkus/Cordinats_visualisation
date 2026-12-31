/* Application controller: state, UI wiring and the tensor panel. */
(function () {
  'use strict';
  const CV = window.CV;
  const $ = id => document.getElementById(id);
  const tex = (s, el, display) => katex.render(s, el, { throwOnError: false, displayMode: !!display });
  const texStr = (s, display) => katex.renderToString(s, { throwOnError: false, displayMode: !!display });
  const fmt = (v, d) => CV.fmtNum(v, d || 4);
  const plain = (v, d) => (Number.isFinite(v) ? (Math.abs(v) < 1e-12 ? '0' : (+v.toPrecision(d || 4)).toString()) : '∞');

  function el(tag, attrs, html) {
    const e = document.createElement(tag);
    if (attrs) Object.entries(attrs).forEach(([k, v]) => {
      if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v);
    });
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  /* ================================================================ state */
  const defs = new Map();
  const systems = new Map();
  const perSystem = new Map(); // remembered state per system id

  const state = {
    sysId: null, sys: null,
    consts: [0, 0, 0], surfOn: [true, true, true], point: [0, 0, 0], snap: true, showPoint: true,
    showCov: true, showCon: true, showPhys: false, vecScale: 1, labels: true,
    showCurves: true, showGrid: true, showAxes: true, wire: true, opacity: 0.34, viewR: 3.5, gridOpacity: 0.35,
    vis: [[0, 1], [0, 1], [0, 1]],
    V: { on: false, cart: [1, 0.5, 0.6], con: true, co: false, phys: false },
    // vector field: definition (per system, persisted) + display options (global)
    F: {
      on: false, kind: 'con', exprs: [], field: null, error: null,
      arrows: true, streams: false, color: true, sample: 'surf', lenMode: 'sqrt',
      density: 18, density2: 18, density3: 11, scale: 1, heat: 'none'
    },
    // surface geometry: family shown in the Surface tab, surface colouring, principal directions
    surfK: 0, surfColor: 'family', showPrincipal: false,
    mode: 'alg', tab: 'metric'
  };

  let view3d, view2d, editor;
  const fields = { surf: [], point: [], params: [], cart: [], vec: [], vscale: null };

  function allDefs() { return [...defs.values()]; }
  const activeView = () => (state.sys && state.sys.n === 3 ? view3d : view2d);

  function loadDefs() {
    defs.clear();
    CV.BUILTIN_SYSTEMS.forEach(d => defs.set(d.id, d));
    CV.store.load().forEach(d => { d.group = 'custom'; defs.set(d.id, d); });
  }

  function getSystem(id) {
    if (!systems.has(id)) systems.set(id, new CV.CoordSystem(defs.get(id)));
    return systems.get(id);
  }

  /* ============================================================ selection */
  function buildSelect() {
    const sel = $('sys-select');
    sel.innerHTML = '';
    CV.GROUPS.forEach(g => {
      const items = allDefs().filter(d => (d.group || 'custom') === g.id);
      if (!items.length) return;
      const og = el('optgroup', { label: g.label });
      items.forEach(d => {
        const o = el('option', { value: d.id });
        o.textContent = d.name + (g.id === 'custom' ? '  (' + d.dim + 'D)' : '');
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    if (state.sysId) sel.value = state.sysId;
  }

  function saveSystemState() {
    if (!state.sys) return;
    perSystem.set(state.sysId, {
      consts: state.consts.slice(), point: state.point.slice(), surfOn: state.surfOn.slice(),
      V: state.V.cart.slice()
    });
  }

  function selectSystem(id) {
    if (!defs.has(id)) id = 'cylindrical';
    let sys;
    try { sys = getSystem(id); } catch (e) {
      toast('Cannot load system: ' + e.message);
      if (id !== 'cylindrical') selectSystem('cylindrical');
      return;
    }
    saveSystemState();
    state.sysId = id;
    state.sys = sys;
    CV.store.set('coordlab.last', id);
    const mem = perSystem.get(id);
    if (mem) {
      state.consts = mem.consts.slice(); state.point = mem.point.slice(); state.surfOn = mem.surfOn.slice();
      state.V.cart = mem.V.slice();
    } else {
      const u = sys.defaultPoint();
      state.consts = u.slice(); state.point = u.slice();
      state.surfOn = sys.n === 3 ? [true, true, true] : [true, true];
      state.V.cart = sys.n === 3 ? [1.0, 0.5, 0.7] : [1.0, 0.6];
    }
    state.viewR = sys.def.view || 3.5;
    applySnap();
    $('sys-select').value = id;
    const is3 = sys.n === 3;
    view2d.setActive(!is3);
    view3d.setActive(is3);
    if (is3) view3d.setSystem(sys, state); else view2d.setSystem(sys, state);
    fields.surf = []; fields.point = [];
    computeVis();
    buildSystemCard();
    buildSurfRows();
    buildPointRows();
    buildVecInputs();
    loadFieldDef();
    buildFieldCard();
    syncDisplayControls();
    buildLegend();
    $('hud-hint').innerHTML = is3
      ? 'Drag <b>P</b> to slide it along a surface · double-click a surface to move P there · drag to orbit · right-drag to pan · scroll to zoom'
      : 'Drag <b>P</b> or the tip of <b>V</b> · double-click to place P · drag to pan · scroll to zoom';
    $('custom-actions').classList.toggle('hidden', defs.get(id).group !== 'custom');
    $('tab-surface').classList.toggle('hidden', !is3);
    $('surf-geo').classList.toggle('hidden', !is3);
    if (!is3 && state.tab === 'surface') selectTab('metric');
    if (is3 && !state.surfOn[state.surfK]) state.surfK = Math.max(0, state.surfOn.indexOf(true));
    refreshAll();
  }

  /** Restore the current system to its defaults: parameters, point, surfaces, vector and view. */
  function resetSystem() {
    const sys = state.sys;
    const id = state.sysId;
    sys.params.forEach((p, k) => sys.setParam(k, Number(sys.def.params[k].value)));
    perSystem.delete(id);
    const fdefs = fieldStore();
    delete fdefs[id];
    saveFieldStore(fdefs);
    state.F.on = false; // the vector field is off by default
    $('t-field').checked = false;
    state.sys = null; // do not store the current state again
    selectSystem(id);
    toast('“' + sys.name + '” reset to defaults');
  }

  /* ======================================================= visible ranges */
  /** Coordinate intervals covering the visible region (used by surfaces, curves, sliders). */
  function computeVis() {
    const sys = state.sys;
    const b = activeView().box();
    const seeds = [state.point.slice(), state.consts.slice()];
    let vis;
    try { vis = sys.visibleRanges(b.center, b.half, seeds); } catch (e) { vis = null; }
    if (!vis) vis = sys.coords.map((c, i) => sys.sampleRange(i));
    vis = vis.map((r, i) => {
      let [lo, hi] = r;
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(lo < hi)) [lo, hi] = sys.sampleRange(i);
      return [lo, hi];
    });
    state.vis = vis;
    updateSliderRanges();
  }

  let visTimer = null;
  function scheduleVis(delay) {
    clearTimeout(visTimer);
    visTimer = setTimeout(() => {
      computeVis();
      invalidate({ surf: [0, 1, 2], frame: true });
    }, delay === undefined ? 160 : delay);
  }

  function onZoom() {
    invalidate({ frame: true });
    scheduleVis();
  }

  /** Zoom out if P (or the vector tip) left the visible region. */
  function keepPointVisible() {
    const f = state.sys.frame(state.point);
    if (!f.x.every(Number.isFinite)) return;
    activeView().ensureVisible([f.x]);
  }

  /* ========================================================== system card */
  function buildSystemCard() {
    const sys = state.sys, d = sys.def;
    const badges = $('sys-badges');
    const orth = sys.isOrthogonalAt(sys.defaultPoint());
    const bits = [];
    bits.push('<span class="badge">' + sys.n + 'D</span>');
    bits.push(orth ? '<span class="badge orth">Orthogonal</span>' : '<span class="badge nonorth">Non-orthogonal</span>');
    if (d.group === 'custom') bits.push('<span class="badge">Custom</span>');
    badges.innerHTML = bits.join('');

    const axes = ['x', 'y', 'z'];
    const lines = sys.X.map((x, a) => axes[a] + ' &= ' + CV.tex(x));
    const box = $('sys-formula');
    box.innerHTML = '';
    const f = el('div');
    tex('\\begin{aligned}' + lines.join('\\\\[2pt]') + '\\end{aligned}', f, true);
    box.appendChild(f);
    box.appendChild(el('div', { class: 'domain' }));
    renderDomain();

    const note = $('sys-note');
    note.textContent = d.note || '';
    note.classList.toggle('hidden', !d.note);

    const pbox = $('sys-params');
    pbox.innerHTML = '';
    fields.params = [];
    sys.params.forEach((p, k) => {
      const row = el('div', { class: 'param-row' });
      const name = el('span', { class: 'name' });
      tex(CV.symTex(p.n), name);
      const nf = new CV.NumField({
        value: sys.pvals[k], min: Math.min(p.min, sys.pvals[k]), max: Math.max(p.max, sys.pvals[k]), settings: true,
        hardMin: p.hmin, hardMax: p.hmax,
        validate: v => {
          // reject values that make the system unusable (empty domain, undefined map)
          const old = sys.pvals[k];
          sys.setParam(k, v);
          const ok = sys.isValidAt(state.point) || sys.isValidAt(sys.defaultPoint());
          sys.setParam(k, old);
          return ok ? v : null;
        },
        onChange: (v, final) => { sys.setParam(k, v); onParamsChanged(final); }
      });
      fields.params.push(nf);
      row.append(name, nf.el);
      pbox.appendChild(row);
    });
  }

  function boundTex(v) {
    if (!Number.isFinite(v)) return v > 0 ? '\\infty' : '-\\infty';
    const b = CV.fmtBound(v);
    if (/pi/.test(b)) { try { return CV.tex(math.parse(b)); } catch (e) { /* fall through */ } }
    return fmt(v, 3);
  }

  function renderDomain() {
    const sys = state.sys;
    const dom = $('sys-formula').querySelector('.domain');
    if (!dom) return;
    const ranges = sys.coords.map((c, i) => sys.range(i));
    const sig = sys.id + '|' + ranges.map(r => r[0] + ',' + r[1]).join(';');
    if (dom.dataset.sig === sig) return;
    dom.dataset.sig = sig;
    dom.innerHTML = sys.coords.map((c, i) => {
      const [lo, hi] = ranges[i];
      return '<span style="white-space:nowrap;margin-right:14px">' +
        texStr(boundTex(lo) + (Number.isFinite(lo) ? ' \\le ' : ' < ') + CV.symTex(c.n) + (Number.isFinite(hi) ? ' \\le ' : ' < ') + boundTex(hi)) +
        (c.periodic ? ' <span title="periodic">⟳</span>' : '') + '</span>';
    }).join(' ');
  }

  function onParamsChanged(final) {
    const sys = state.sys;
    for (let i = 0; i < sys.n; i++) {
      state.consts[i] = sys.clampCoord(i, state.consts[i]);
      state.point[i] = sys.clampCoord(i, state.point[i]);
    }
    renderDomain();
    invalidate({ surf: [0, 1, 2], frame: true, panel: true, ui: true });
    scheduleVis(final ? 40 : 180);
  }

  /* ======================================================= surfaces/point */
  const coordColor = i => CV.COLORS[i];

  /** Validation for a coordinate value: wrap periodic ones, reject values outside the domain. */
  function coordValidate(i) {
    return v => {
      const sys = state.sys;
      const c = sys.coords[i];
      if (c.periodic) return sys.clampCoord(i, v);
      const [lo, hi] = sys.range(i);
      return v >= lo && v <= hi ? v : null;
    };
  }

  function sliderRange(i) {
    const sys = state.sys;
    if (sys.coords[i].periodic) return sys.range(i);
    return state.vis[i];
  }

  function buildSurfRows() {
    const sys = state.sys, box = $('surf-rows');
    const is3 = sys.n === 3;
    $('surf-title').textContent = is3 ? 'Coordinate surfaces' : 'Coordinate curves';
    $('surf-hint').textContent = is3
      ? 'One coordinate held constant – toggle each family and set its constant.'
      : 'In 2D, holding one coordinate constant gives a curve.';
    box.innerHTML = '';
    fields.surf = [];
    sys.coords.forEach((c, i) => {
      const row = el('div', { class: 'surf-row' + (state.surfOn[i] ? '' : ' off') });
      const top = el('div', { class: 'top' });
      const dot = el('span', { class: 'dot', style: 'color:' + coordColor(i) });
      const name = el('span', { class: 'name' });
      tex(CV.symTex(c.n) + ' = \\text{const}', name);
      const tg = el('label', { class: 'toggle' }, '<input type="checkbox"><span class="track"></span>');
      const cb = tg.querySelector('input');
      cb.checked = state.surfOn[i];
      cb.addEventListener('change', () => {
        state.surfOn[i] = cb.checked;
        row.classList.toggle('off', !cb.checked);
        if (cb.checked && state.snap) state.point[i] = state.consts[i];
        invalidate({ surf: [i], frame: true, panel: true, ui: true });
      });
      top.append(dot, name, tg);
      row.appendChild(top);
      if (c.surf) { const fam = el('div', { class: 'fam' }); fam.textContent = c.surf; row.appendChild(fam); }
      const [lo, hi] = sliderRange(i);
      const nf = new CV.NumField({
        value: state.consts[i], min: lo, max: hi, color: coordColor(i), validate: coordValidate(i),
        onChange: (v, final) => setConst(i, v, final)
      });
      nf.el.classList.add('ctrl');
      fields.surf.push(nf);
      row.appendChild(nf.el);
      box.appendChild(row);
    });
  }

  function buildPointRows() {
    const sys = state.sys, box = $('point-rows');
    box.innerHTML = '';
    fields.point = [];
    sys.coords.forEach((c, i) => {
      const row = el('div', { class: 'pt-row', 'data-pt': i });
      const name = el('span');
      tex(CV.symTex(c.n), name);
      const [lo, hi] = sliderRange(i);
      const nf = new CV.NumField({
        value: state.point[i], min: lo, max: hi, color: coordColor(i), validate: coordValidate(i),
        onChange: (v, final) => setPointCoord(i, v, final)
      });
      fields.point.push(nf);
      row.append(name, nf.el);
      box.appendChild(row);
    });
    // Cartesian position of P (editable: converted to system coordinates)
    const cbox = $('point-cart');
    cbox.innerHTML = '';
    fields.cart = [];
    const f = sys.frame(state.point);
    ['x', 'y', 'z'].slice(0, sys.n).forEach((a, k) => {
      const l = el('label', { class: 'cart-in' });
      const s = el('span');
      tex(a, s);
      const nf = new CV.NumField({ value: f.x[k], slider: false, digits: 6, onChange: (v, final) => { if (final) setCartesian(k, v); } });
      fields.cart.push(nf);
      l.append(s, nf.el);
      cbox.appendChild(l);
    });
    syncPointRows();
  }

  function isLocked(i) { return state.snap && state.surfOn[i]; }

  function syncPointRows() {
    fields.point.forEach((nf, i) => {
      const locked = isLocked(i);
      nf.setDisabled(locked);
      nf.el.parentElement.classList.toggle('locked', locked);
      nf.el.title = locked ? 'Locked to the active surface – move the surface or drag P' : '';
      nf.set(state.point[i]);
    });
    const f = state.sys.frame(state.point);
    fields.cart.forEach((nf, k) => nf.set(f.x[k]));
    $('point-sing').classList.toggle('hidden', f.ok);
  }

  function syncSurfRows() { fields.surf.forEach((nf, i) => nf.set(state.consts[i])); }

  function updateSliderRanges() {
    if (!state.sys) return;
    const n = state.sys.n;
    fields.surf.forEach((nf, i) => { if (i < n) { const [lo, hi] = sliderRange(i); nf.setRange(lo, hi); } });
    fields.point.forEach((nf, i) => { if (i < n) { const [lo, hi] = sliderRange(i); nf.setRange(lo, hi); } });
  }

  function applySnap() {
    if (!state.snap) return;
    for (let i = 0; i < state.sys.n; i++) if (state.surfOn[i]) state.point[i] = state.consts[i];
  }

  function setConst(i, v, final) {
    if (!Number.isFinite(v)) return;
    state.consts[i] = state.sys.clampCoord(i, v);
    if (isLocked(i)) state.point[i] = state.consts[i];
    invalidate({ surf: [i], frame: true, panel: true, ui: true });
    if (final) afterPointMove();
  }

  function setPointCoord(i, v, final) {
    if (!Number.isFinite(v) || isLocked(i)) return;
    state.point[i] = state.sys.clampCoord(i, v);
    invalidate({ frame: true, panel: true, ui: true });
    if (final) afterPointMove();
  }

  /** After a committed move: keep P on screen and refresh the visible ranges. */
  function afterPointMove() {
    keepPointVisible();
    scheduleVis(80);
  }

  /** Move P to the given Cartesian component; converted to system coordinates (nearest point). */
  function setCartesian(k, v) {
    const sys = state.sys;
    const f = sys.frame(state.point);
    const target = f.x.slice();
    target[k] = v;
    const seeds = [state.point, sys.defaultPoint()];
    // a coarse grid of seeds over the visible coordinate ranges for robustness
    const G = sys.n === 3 ? 4 : 7;
    const total = Math.pow(G, sys.n);
    for (let t = 0; t < total; t++) {
      let r = t;
      seeds.push(state.vis.map(([lo, hi]) => { const q = r % G; r = Math.floor(r / G); return lo + (hi - lo) * (q + 0.5) / G; }));
    }
    let best = null;
    for (const s0 of seeds) {
      const res = sys.invert(target, s0);
      if (!best || res.err < best.err) best = res;
      if (res.err < 1e-10 * Math.max(1, Math.abs(v))) break;
    }
    if (!best) return;
    const scale = Math.max(1, Math.hypot.apply(null, target));
    if (best.err > 1e-6 * scale) toast('This point is outside the region covered by the system – P moved to the nearest reachable point.');
    const u = best.u;
    state.point = u.slice();
    if (state.snap) for (let i = 0; i < sys.n; i++) if (state.surfOn[i]) state.consts[i] = u[i];
    invalidate({ surf: [0, 1, 2], frame: true, panel: true, ui: true });
    afterPointMove();
  }

  function onDragPoint(u) {
    const sys = state.sys;
    const changed = [];
    u = u.map((v, i) => sys.clampCoord(i, v));
    if (!u.every(Number.isFinite)) return;
    state.point = u.slice();
    if (state.snap) {
      for (let i = 0; i < sys.n; i++) {
        if (state.surfOn[i] && Math.abs(state.consts[i] - u[i]) > 1e-12) { state.consts[i] = u[i]; changed.push(i); }
      }
    }
    invalidate({ surf: changed, frame: true, panel: true, ui: true });
  }

  function onDragVector(cart) {
    state.V.cart = cart.slice();
    syncVecInputs();
    invalidate({ frame: true, panel: true });
  }

  /* =============================================================== vector */
  function buildVecInputs() {
    const box = $('vec-inputs');
    box.innerHTML = '';
    fields.vec = [];
    const n = state.sys.n;
    box.style.gridTemplateColumns = 'repeat(' + n + ', 1fr)';
    ['x', 'y', 'z'].slice(0, n).forEach((a, k) => {
      const l = el('label');
      const s = el('span');
      tex('V_' + a, s);
      const nf = new CV.NumField({
        value: state.V.cart[k], slider: false, digits: 5,
        onChange: v => { state.V.cart[k] = v; invalidate({ frame: true, panel: true }); }
      });
      fields.vec.push(nf);
      l.append(s, nf.el);
      box.appendChild(l);
    });
    $('vec-hint').classList.toggle('hidden', n !== 2);
    $('vec-body').classList.toggle('off', !state.V.on);
  }
  function syncVecInputs() { fields.vec.forEach((nf, k) => nf.set(state.V.cart[k])); }

  /* ========================================================= vector field */
  const FIELD_KEY = 'coordlab.fields.v1';
  function fieldStore() {
    try { const o = JSON.parse(CV.store.get(FIELD_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
  }
  function saveFieldStore(o) { CV.store.set(FIELD_KEY, JSON.stringify(o)); }

  function loadFieldDef() {
    const sys = state.sys, F = state.F;
    const d = fieldStore()[sys.id];
    const def = d && ['con', 'cov', 'phys'].includes(d.kind) && Array.isArray(d.exprs) && d.exprs.length === sys.n ? d : CV.defaultField(sys);
    F.kind = def.kind;
    F.exprs = def.exprs.map(String);
    F.density = sys.n === 3 ? F.density3 : F.density2;
    compileField(false);
  }
  function saveFieldDef() {
    const o = fieldStore();
    o[state.sysId] = { kind: state.F.kind, exprs: state.F.exprs.slice() };
    saveFieldStore(o);
  }

  /** (Re)build the VectorField from the current definition; errors are shown under the inputs. */
  function compileField(redraw) {
    const F = state.F;
    if (F.field && F.field.symRunning()) F.field.cancelSymbolic();
    try {
      F.field = new CV.VectorField(state.sys, F.kind, F.exprs);
      F.error = null;
    } catch (e) {
      F.field = null;
      F.error = e.message || String(e);
    }
    const st = $('field-status');
    if (st) st.innerHTML = F.error ? '<span class="err">' + escapeHtml(F.error) + '</span>' : '';
    if (redraw !== false) invalidate({ field: true, panel: true });
  }
  const escapeHtml = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  function fieldDefTex(kind) {
    return kind === 'con' ? '\\mathbf V = V^{i}\\,\\mathbf E_{i}' : kind === 'cov' ? '\\mathbf V = V_{i}\\,\\mathbf E^{i}'
      : '\\mathbf V = V_{(i)}\\,\\hat{\\mathbf e}_{(i)},\\ \\ V_{(i)} = \\sqrt{g_{ii}}\\,V^{i}';
  }

  let fieldInputTimer = null;
  function buildFieldCard() {
    const sys = state.sys, F = state.F;
    $('seg-fkind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.kind === F.kind));
    tex(fieldDefTex(F.kind), $('field-def'));
    const box = $('field-inputs');
    box.innerHTML = '';
    sys.cnames.forEach((c, i) => {
      const row = el('div', { class: 'fcomp-row' });
      const lbl = el('span', { class: 'lbl' });
      tex(CV.fieldCompTex(F.kind, c) + ' =', lbl);
      const inp = el('input', { type: 'text', spellcheck: 'false', autocomplete: 'off' });
      inp.value = F.exprs[i] || '';
      inp.title = inp.value;
      inp.addEventListener('input', () => {
        F.exprs[i] = inp.value;
        inp.title = inp.value;
        clearTimeout(fieldInputTimer);
        fieldInputTimer = setTimeout(() => { compileField(); markBadInputs(); if (F.field) saveFieldDef(); }, 280);
      });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(fieldInputTimer); compileField(); markBadInputs(); if (F.field) saveFieldDef(); } });
      row.append(lbl, inp);
      box.appendChild(row);
    });
    markBadInputs();
    // presets
    const sel = $('field-preset');
    sel.innerHTML = '<option value="">Examples…</option>';
    const presets = CV.fieldPresets(sys);
    sel._presets = presets;
    const groups = {};
    presets.forEach((p, k) => {
      if (!groups[p.group]) { groups[p.group] = el('optgroup', { label: p.group }); sel.appendChild(groups[p.group]); }
      const o = el('option', { value: String(k) });
      o.textContent = p.label;
      groups[p.group].appendChild(o);
    });
    sel.value = '';
    const is3 = sys.n === 3;
    $('w-fsample').classList.toggle('hidden', !is3);
    $('w-fheat').classList.toggle('hidden', is3);
    if (fields.fdensity) fields.fdensity.set(F.density);
    $('field-hint').textContent = is3
      ? 'Arrows sit on the active coordinate surfaces (tail on the surface) and/or on a lattice filling the visible box. The Field tab on the right lists the components, ∇V, div, curl and more at P.'
      : 'Arrows on a Cartesian grid over the view, streamlines evenly spaced. The Field tab on the right lists the components, ∇V, div, rot and more at P.';
    $('field-body').classList.toggle('off', !F.on);
  }

  function markBadInputs() {
    const F = state.F;
    const rows = $('field-inputs').querySelectorAll('input');
    rows.forEach((inp, i) => {
      const lbl = CV.fieldCompLabel(F.kind, state.sys.cnames[i]);
      inp.classList.toggle('bad', !!F.error && (F.error.startsWith(lbl + ':') || F.error.startsWith(lbl + ' is empty')));
    });
  }

  /** Replace the definition (from a preset or from the panel's "define by" buttons). */
  function setFieldDef(kind, exprs, enable) {
    const F = state.F;
    F.kind = kind;
    F.exprs = exprs.map(String);
    if (enable && !F.on) { F.on = true; $('t-field').checked = true; }
    compileField();
    if (F.field) saveFieldDef();
    buildFieldCard();
  }

  let lastFieldInfo = null, lastCurvInfo = null;
  function onCurvInfo(list) { lastCurvInfo = list; renderFieldLegend(lastFieldInfo); }
  function curvLegendParts() {
    const out = [];
    if (!lastCurvInfo || state.surfColor === 'family' || !state.sys || state.sys.n !== 3) return out;
    const p3 = v => plain(v, 3);
    lastCurvInfo.forEach(ci => {
      if (!ci) return;
      const nm = CV.symTex(state.sys.cnames[ci.i]);
      const what = ci.mode === 'K' ? 'K' : 'H';
      const head = '<span style="color:' + CV.COLORS[ci.i] + '">●</span> ' + texStr(what) + ' on ' + texStr(nm + '=\\text{const}');
      if (!(ci.scale > 0)) {
        out.push('<div class="lg"><div class="lg-t">' + head + '</div><div class="ticks"><span>' + what + ' = 0 on the visible part</span></div></div>');
      } else {
        out.push('<div class="lg"><div class="lg-t">' + head + '</div><div class="bar" style="background:' + CV.curvCSS() + '"></div>' +
          '<div class="ticks"><span>≤ −' + p3(ci.scale) + '</span><span>0</span><span>≥ ' + p3(ci.scale) + '</span></div></div>');
      }
    });
    return out;
  }

  function renderFieldLegend(info) {
    lastFieldInfo = info;
    const L = $('field-legend');
    const F = state.F;
    const parts = [];
    const p3 = v => plain(v, 3);
    if (info && F.color && ((info.arrows && info.arrows.max) || (info.streams && info.streams.max))) {
      const mx = (info.arrows && info.arrows.max) || info.streams.max;
      parts.push('<div class="lg"><div class="lg-t">' + texStr('|\\mathbf V|') + ' arrows' + (F.streams ? ' / lines' : '') + '</div>' +
        '<div class="bar" style="background:' + CV.fieldColors.seqCSS() + '"></div><div class="ticks"><span>0</span><span>' + p3(mx / 2) + '</span><span>≥ ' + p3(mx) + '</span></div></div>');
    }
    if (info && info.heat) {
      const h = info.heat;
      const name = h.type === 'mag' ? '|\\mathbf V|' : h.type === 'div' ? '\\nabla\\!\\cdot\\mathbf V' : '\\operatorname{rot}\\mathbf V';
      if (!(h.hi > 0)) {
        parts.push('<div class="lg"><div class="lg-t">' + texStr(name) + ' background</div><div class="ticks"><span>= 0 in the whole view</span></div></div>');
      } else {
        const bar = h.type === 'mag' ? CV.fieldColors.seqCSS() : CV.fieldColors.divCSS();
        parts.push('<div class="lg"><div class="lg-t">' + texStr(name) + ' background</div><div class="bar" style="background:' + bar + '"></div>' +
          '<div class="ticks"><span>' + (h.type === 'mag' ? '0' : '≤ ' + p3(h.lo)) + '</span><span>' + (h.type === 'mag' ? p3(h.hi / 2) : '0') + '</span><span>≥ ' + p3(h.hi) + '</span></div></div>');
      }
    }
    if (info && info.fallback) parts.push('<div class="lg"><div class="ticks"><span>No active coordinate surface – arrows on the 3D lattice</span></div></div>');
    parts.push(...curvLegendParts());
    L.innerHTML = parts.join('');
    L.classList.toggle('hidden', !parts.length);
  }

  /* ============================================================== display */
  function syncDisplayControls() {
    const is3 = state.sys.n === 3;
    $('w-grid').classList.toggle('hidden', is3);
    $('w-wire').classList.toggle('hidden', !is3);
    $('w-opacity').classList.toggle('hidden', !is3);
  }

  function buildLegend() {
    const sys = state.sys;
    const L = $('legend');
    L.className = 'hud tl glass';
    const rows = sys.coords.map((c, i) => '<div class="row"><span class="sw" style="background:' + coordColor(i) + '"></span>' +
      texStr('u^{' + (i + 1) + '} = ' + CV.symTex(c.n)) + '</div>').join('');
    L.innerHTML = '<div class="title">' + sys.name + '</div>' + rows +
      '<div class="sep"></div>' +
      '<div class="row"><span class="la"></span>' + texStr('\\mathbf E_i') + '&nbsp;covariant (tangent)</div>' +
      '<div class="row"><span class="la d"></span>' + texStr('\\mathbf E^i') + '&nbsp;contravariant (normal)</div>' +
      '<div class="row"><span class="la p"></span>' + texStr('\\hat{\\mathbf e}_{(i)}') + '&nbsp;physical (unit)</div>';
  }

  function updateHudPoint() {
    const sys = state.sys;
    const f = sys.frame(state.point);
    const names = sys.cnames.map(CV.uniName).join(', ');
    $('hud-point').className = 'hud bl glass';
    $('hud-point').innerHTML = 'P(' + names + ') = (' + state.point.map(v => plain(v, 4)).join(', ') + ')<br>' +
      '&nbsp;&nbsp;(' + ['x', 'y', 'z'].slice(0, sys.n).join(', ') + ') = (' + f.x.map(v => plain(v, 4)).join(', ') + ')';
  }

  /* ========================================================= invalidation */
  let pending = null;
  function invalidate(what) {
    if (!pending) {
      pending = { surf: new Set(), frame: false, panel: false, ui: false, field: false };
      requestAnimationFrame(flush);
    }
    (what.surf || []).forEach(i => pending.surf.add(i));
    pending.field = pending.field || !!what.field;
    pending.frame = pending.frame || !!what.frame;
    pending.panel = pending.panel || !!what.panel;
    pending.ui = pending.ui || !!what.ui;
  }
  // Continuous interaction (dragging P, moving sliders): render coarse geometry and throttle
  // the tensor panel; a full-quality refresh follows shortly after the last change.
  let lastBusy = 0, fineTimer = null, lastPanel = 0, panelTimer = null;
  function flush() {
    const p = pending;
    pending = null;
    if (!p || !state.sys) return;
    const now = performance.now();
    const busy = p.surf.size > 0 || p.ui;
    state.fast = busy && now - lastBusy < 250;
    if (busy) {
      lastBusy = now;
      clearTimeout(fineTimer);
      fineTimer = setTimeout(() => {
        state.fast = false;
        if (state.sys.n === 3) { for (let i = 0; i < 3; i++) view3d.updateSurface(state, i); view3d.updateFrame(state); view3d.updateField(state); }
      }, 260);
    }
    if (state.sys.n === 3) {
      p.surf.forEach(i => view3d.updateSurface(state, i));
      if (p.frame) view3d.updateFrame(state);
      if (p.field || p.surf.size) view3d.updateField(state);
    } else view2d.request();
    if (p.ui) { syncSurfRows(); syncPointRows(); }
    if (p.frame) updateHudPoint();
    // exact (algebraic) field forms do not depend on P: only the ⟨long⟩ entries (values at P) do,
    // and those are refreshed once after the motion stops instead of re-typesetting on every move
    // (also when the field is off: the tab shows only a static message then)
    const fieldExact = state.tab === 'field' && (state.mode === 'alg' || !state.F.on || !state.F.field);
    if (p.field && state.tab === 'field') { clearTimeout(panelTimer); lastPanel = now; renderPanel(); } else
    if (p.panel && fieldExact) {
      if (fieldPaintUsesP) { clearTimeout(panelTimer); panelTimer = setTimeout(() => { lastPanel = performance.now(); renderPanel(); }, 300); }
    } else
    if (p.panel && (state.mode === 'num' || state.tab === 'vectors' || state.tab === 'field' || state.tab === 'surface')) {
      clearTimeout(panelTimer);
      if (now - lastPanel > 120) { lastPanel = now; renderPanel(); } else panelTimer = setTimeout(() => { lastPanel = performance.now(); renderPanel(); }, 130);
    }
  }
  function refreshAll() {
    if (state.sys.n === 3) { view3d.updateAll(state); view3d.updateField(state); } else view2d.request();
    syncSurfRows(); syncPointRows(); updateHudPoint();
    renderPanel();
  }

  /* =========================================================== tensor panel */
  let panelToken = 0;
  function matTeX(rows) {
    return '\\begin{pmatrix}' + rows.map(r => r.join(' & ')).join(' \\\\[3pt] ') + '\\end{pmatrix}';
  }
  const symTeX = node => (CV.isZeroNode(node) ? '0' : CV.tex(node).replace(/\\frac/g, '\\dfrac'));
  const block = (title, cap, mathHtml, cls) =>
    '<section class="tblock' + (cls ? ' ' + cls : '') + '"><h3>' + title + '</h3>' + (cap ? '<p class="cap">' + cap + '</p>' : '') +
    '<div class="math">' + mathHtml + '</div></section>';

  function showProgress(on, frac, label, cancellable) {
    $('sym-progress').classList.toggle('hidden', !on);
    if (on) {
      $('sym-progress').querySelector('i').style.width = Math.round((frac || 0) * 100) + '%';
      $('sym-progress-label').textContent = label || 'Computing symbolic form…';
      $('btn-sym-cancel').classList.toggle('hidden', !cancellable);
    }
  }

  /* ------------------------------------------------------------ Field tab */
  let lastFieldSym = null; // {sig, sym} for the "define by" buttons
  let fieldPaintUsesP = true; // does the painted Field tab show values at P?

  async function renderFieldPanel(token) {
    const sys = state.sys, F = state.F, field = F.field;
    const body = $('tensor-body');
    body.dataset.sys = sys.id;
    if (!F.on) {
      showProgress(false);
      fieldPaintUsesP = false;
      body.innerHTML = block('Vector field is off', 'Turn on “Show vector field” in the “Vector field” card on the left.', '');
      return;
    }
    if (!field) {
      showProgress(false);
      fieldPaintUsesP = false;
      body.innerHTML = F.error
        ? block('Field definition has an error', 'Fix the components in the “Vector field” card on the left.', '<code>' + escapeHtml(F.error) + '</code>', 'err')
        : block('No vector field', 'Define a field in the “Vector field” card on the left.', '');
      return;
    }
    const alg = state.mode === 'alg';
    let sym = null;
    if (alg && (field.symDone() || field.symRunning())) {
      const prog = (fr, label) => { if (token === panelToken) showProgress(true, fr, 'Symbolic field: ' + (label || '…'), true); };
      if (!field.symDone()) {
        showProgress(true, 0, 'Symbolic field: preparing metric and Christoffel symbols…', true);
        paintField(null, 'running'); // numeric values while the exact forms are derived
      }
      try {
        sym = await field.symbolic(prog);
      } catch (e) {
        if (token !== panelToken) return;
        showProgress(false);
        if (!e.cancelled) {
          console.error(e);
          body.innerHTML = block('Symbolic computation failed', 'Switch to Numeric mode to see the values at P.', '<code>' + escapeHtml(e.message || e) + '</code>', 'err');
          return;
        }
        sym = null; // cancelled: numeric view
      }
      if (token !== panelToken) return;
    }
    showProgress(false);
    paintField(sym, alg && !sym ? 'idle' : null);
  }

  /** Field tab content: symbolic forms when `sym` is given, values at P otherwise. cta: 'idle' | 'running' | null. */
  function paintField(sym, cta) {
    const sys = state.sys, F = state.F, field = F.field;
    const body = $('tensor-body');
    const n = sys.n;
    const alg = state.mode === 'alg';
    if (sym) lastFieldSym = { sig: field.sig, sym, field };

    const f = sys.frame(state.point);
    const N = field.full(state.point, f);
    const ct = sys.cnames.map(CV.symTex);
    const order = '(' + ct.join(',\\,') + ')';
    const vecT = arr => '\\left(' + arr.join(',\\;') + '\\right)';
    const num = v => fmt(Math.abs(v) < 1e-12 ? 0 : v);
    // symbolic entry, or its value at P when it is too long to be readable
    const S = (node, val) => {
      if (CV.isZeroNode(node)) return '0';
      if (node.toString().length > CV.FIELD_TEX_MAX) { fieldPaintUsesP = true; return '\\left.\\langle\\text{long}\\rangle\\right|_{P}\\!=' + (N.ok && Number.isFinite(val) ? num(val) : '?'); }
      return symTeX(node);
    };
    const useSym = !!sym;
    fieldPaintUsesP = !useSym;
    const V = (symArr, numArr) => vecT(useSym ? symArr.map((nd, i) => S(nd, numArr ? numArr[i] : NaN)) : numArr.map(num));
    const M = (symM, numM) => matTeX(useSym ? symM.map((r, i) => r.map((nd, j) => S(nd, numM ? numM[i][j] : NaN))) : numM.map(r => r.map(num)));
    const one = (nd, v) => (useSym ? S(nd, v) : num(v));
    const ptCap = useSym ? 'Exact expressions; entries marked ⟨long⟩ are given by their value at P.' : 'Values at P = (' + state.point.map(v => plain(v, 4)).join(', ') + ').';
    let html = '';

    // Algebraic mode shows exact forms only: until they are computed, just the button / progress
    if (cta === 'running' || cta === 'idle') {
      fieldPaintUsesP = false;
      body.innerHTML = cta === 'running'
        ? block('Computing the symbolic form…', 'Progress and “Cancel” are at the bottom of this panel. Switch to Numeric for the values at P.', '')
        : block('Symbolic form not computed', 'The exact expressions of the components, ∇V, div, curl … are derived on request – it can take a while for complicated systems and can be cancelled. Switch to Numeric for the values at P.',
          '<div class="sym-cta"><button type="button" class="btn sm primary" data-act="field-sym">Compute symbolic form</button></div>');
      return;
    }
    if (!N.ok && !useSym) {
      body.innerHTML = html + block('Field not defined at P', 'The field or the coordinate system is singular at P (or a component is not finite). Move P to see the values.', '');
      fitMath(body);
      return;
    }

    // definition
    const given = useSym ? sym.given : null;
    let def = '';
    for (let i = 0; i < n; i++) def += texStr(CV.fieldCompTex(F.kind, sys.cnames[i]) + ' = ' + (useSym ? S(given[i], N.ok ? N.given[i] : NaN) : num(N.given[i])), true);
    html += block('Definition', texStr(fieldDefTex(F.kind)) + ' — ' + CV.fieldKindLabel(F.kind) + ' components, ' +
      (F.kind === 'con' ? 'along the covariant (tangent) basis.' : F.kind === 'cov' ? 'along the contravariant (gradient) basis.' : 'along the unit tangent vectors.') +
      (field.usesCart ? ' Cartesian x, y, z were replaced by the map.' : '') + ' ' + ptCap, def);

    // components in every form
    const kinds = [['con', 'V^{i} = g^{ij}V_j', 'up'], ['cov', 'V_{i} = g_{ij}V^j', 'dn'], ['phys', 'V_{(i)} = \\sqrt{g_{ii}}\\,V^{i}', 'phys']];
    let comps = '';
    kinds.forEach(([k, lhs, key]) => { comps += texStr(lhs + ' = ' + V(useSym ? sym[key] : null, N[key]), true); });
    comps += texStr('\\mathbf V = ' + V(useSym ? sym.cart : null, N.cart) + '\\ \\text{(Cartesian)}', true);
    let use = '';
    if (useSym) {
      const longAny = arr => arr.some(nd => nd.toString().length > CV.FIELD_TEX_MAX);
      const btns = kinds.filter(([k]) => k !== F.kind && !longAny(sym[k === 'con' ? 'up' : k === 'cov' ? 'dn' : 'phys']))
        .map(([k]) => '<button type="button" class="btn sm ghost" data-use="' + k + '">Define by ' + (k === 'con' ? 'V^i' : k === 'cov' ? 'V_i' : 'V_(i)') + '</button>');
      if (btns.length) use = '<div class="use-row">' + btns.join('') + '</div>';
    }
    html += block('Components', 'The same vector in all bases: contravariant V<sup>i</sup> (V = V<sup>i</sup>E<sub>i</sub>), covariant V<sub>i</sub> (V = V<sub>i</sub>E<sup>i</sup>), physical V<sub>(i)</sub> along unit vectors, and Cartesian. Ordered ' + texStr(order) + '.', comps + use);

    // magnitude
    html += block('Magnitude', '|V|² = g<sub>ij</sub>V<sup>i</sup>V<sup>j</sup> = V<sup>i</sup>V<sub>i</sub>.',
      texStr('|\\mathbf V|^2 = ' + one(useSym ? sym.mag2 : null, N.mag2), true) + texStr('|\\mathbf V| = ' + one(useSym ? sym.mag : null, N.mag), true));

    // covariant derivative
    const lower = F.kind === 'cov';
    const base = lower ? 'V_{i}' : 'V^{i}';
    const lhsP = '\\partial_j ' + base, lhsG = lower ? '-\\Gamma^{k}_{ij}V_k' : '\\Gamma^{i}_{jk}V^k', lhsD = '\\nabla_j ' + base;
    let cd = texStr(lhsP + ' = ' + M(useSym ? sym.pB : null, N.pB), true);
    cd += texStr(lhsG + ' = ' + M(useSym ? sym.GT : null, N.GT), true);
    cd += texStr(lhsD + ' = ' + M(useSym ? sym.D : null, lower ? N.Ddn : N.Dup), true);
    html += block('Covariant derivative',
      (lower ? '∇<sub>j</sub>V<sub>i</sub> = ∂<sub>j</sub>V<sub>i</sub> − Γ<sup>k</sup><sub>ij</sub>V<sub>k</sub>' : '∇<sub>j</sub>V<sup>i</sup> = ∂<sub>j</sub>V<sup>i</sup> + Γ<sup>i</sup><sub>jk</sub>V<sup>k</sup>') +
      (F.kind === 'phys' ? ' (with V<sup>i</sup> = V<sub>(i)</sub>/√g<sub>ii</sub>)' : '') +
      ': the partial derivatives plus the change of the basis vectors. Row i = component, column j = derivative direction, ordered ' + texStr(order) + '. ∂V/∂u<sup>j</sup> = (∇<sub>j</sub>V<sup>i</sup>) E<sub>i</sub>.', cd);
    const other = lower ? '\\nabla_j V^{i} = g^{ik}\\nabla_j V_k' : '\\nabla_j V_{i} = g_{ik}\\nabla_j V^k';
    let chk = '';
    if (!alg) {
      const e = field.check(state.point);
      if (e !== null) chk = '<div class="chips"><span class="badge ' + (e < 1e-5 ? 'chip-ok' : 'chip-warn') + '">check: finite differences of the Cartesian V agree with ∇<sub>j</sub>V<sup>i</sup>E<sub>i</sub> to ' + plain(e, 2) + ' (relative)</span></div>';
    }
    html += block('Covariant derivative – other index position', 'Raising/lowering commutes with ∇ (metric compatibility, ∇g = 0).',
      texStr(other + ' = ' + M(useSym ? sym.D2 : null, lower ? N.Dup : N.Ddn), true) + chk);

    // divergence
    html += block('Divergence', 'Trace of ∇V – the local rate of volume (area) expansion of the flow. Equivalent coordinate form with √g = |det J|.',
      texStr('\\nabla\\!\\cdot\\mathbf V = \\nabla_i V^i = \\frac{1}{\\sqrt g}\\,\\partial_i\\!\\left(\\sqrt g\\,V^i\\right) = ' + one(useSym ? sym.div : null, N.div), true));

    // curl
    if (n === 3) {
      let cu = texStr('(\\nabla\\times\\mathbf V)^{i} = \\varepsilon^{ijk}\\,\\partial_j V_k = ' + V(useSym ? sym.curl : null, N.curl), true);
      cu += texStr('(\\nabla\\times\\mathbf V)_{(i)} = ' + V(useSym ? sym.curlPhys : null, N.curlPhys) + '\\ \\text{(physical)}', true);
      if (!useSym && N.curlCart) cu += texStr('\\nabla\\times\\mathbf V = ' + vecT(N.curlCart.map(num)) + '\\ \\text{(Cartesian)}', true);
      html += block('Curl', 'Contravariant components with ε<sup>ijk</sup> = [ijk]/det J (Levi-Civita tensor; det J &lt; 0 for left-handed coordinates). The Christoffel terms cancel, so only ∂<sub>j</sub>V<sub>k</sub> of the covariant components enters.', cu);
    } else {
      html += block('Curl (scalar rotation)', 'rot V = ε<sup>ij</sup>∂<sub>i</sub>V<sub>j</sub> with ε<sup>12</sup> = 1/det J – twice the local angular velocity of the flow.',
        texStr('\\operatorname{rot}\\mathbf V = \\frac{1}{\\det J}\\left(\\partial_{' + ct[0] + '}V_{' + ct[1] + '} - \\partial_{' + ct[1] + '}V_{' + ct[0] + '}\\right) = ' + one(useSym ? sym.curl : null, N.curl), true));
    }

    // strain / Killing
    const killing = useSym ? sym.killing : N.killing;
    let st = texStr('S_{ij} = \\tfrac12\\left(\\nabla_i V_j + \\nabla_j V_i\\right) = ' + M(useSym ? sym.S : null, N.S), true);
    if (!useSym) st += texStr('\\Omega_{ij} = \\tfrac12\\left(\\nabla_i V_j - \\nabla_j V_i\\right) = ' + M(null, N.Om), true);
    st += '<div class="chips"><span class="badge ' + (killing ? 'chip-ok' : '') + '">' +
      (killing ? (useSym ? 'S<sub>ij</sub> ≡ 0: V is a Killing field – its flow is an isometry (rigid motion)' : 'S<sub>ij</sub> = 0 at P (Killing equation holds here)')
        : 'S<sub>ij</sub> ≠ 0' + (useSym ? '' : ' at P') + ': the flow deforms distances') + '</span></div>';
    html += block('Deformation and rotation', 'Symmetric part of ∇<sub>i</sub>V<sub>j</sub> – strain rate (½ Lie derivative of the metric); its trace is div V. Antisymmetric part Ω<sub>ij</sub> = ½(∂<sub>i</sub>V<sub>j</sub> − ∂<sub>j</sub>V<sub>i</sub>) – local rotation (curl).', st);

    // directional derivative
    let ac = texStr('\\left[(\\mathbf V\\cdot\\nabla)\\mathbf V\\right]^{i} = V^{j}\\nabla_j V^{i} = ' + V(useSym ? sym.accel : null, N.accel), true);
    if (!useSym) {
      const aC = [...Array(n)].map((_, a) => f.E.reduce((s, E, i) => s + E[a] * N.accel[i], 0));
      ac += texStr('= ' + vecT(aC.map(num)) + '\\ \\text{(Cartesian)}', true);
    }
    html += block('Derivative along the field', '(V·∇)V – rate of change of V along its own streamlines (the acceleration of a steady flow with velocity V).', ac);

    body.innerHTML = html;
    fitMath(body);
  }

  function selectTab(tab) {
    state.tab = tab;
    $('tabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
    renderPanel();
  }

  async function renderPanel() {
    const token = ++panelToken;
    const sys = state.sys;
    if (state.tab === 'field') return renderFieldPanel(token);
    if (state.tab === 'surface') return renderSurfacePanel(token);
    const body = $('tensor-body');
    const n = sys.n;
    const f = sys.frame(state.point);
    const ct = sys.cnames.map(CV.symTex);
    const order = '(' + ct.join(',\\,') + ')';
    const alg = state.mode === 'alg';
    let sym = null, extra = null;
    if (alg) {
      const need = state.tab === 'christoffel' ? 'christoffel' : state.tab === 'vectors' ? 'dual' : 'basic';
      const prog = (fr) => { if (token === panelToken) showProgress(true, fr); };
      const S = sys._sym || {};
      const cached = S.basic && S.basic.__done && (need === 'basic' || (S[need] && S[need].__done)) &&
        (need !== 'dual' || (S.phys && S.phys.__done));
      if (!cached) {
        showProgress(true, 0);
        if (!body.dataset.sys || body.dataset.sys !== sys.id) body.innerHTML = '';
      }
      try {
        sym = await sys.symbolic('basic', need === 'basic' ? prog : null);
        sys._sym.basic.__done = true;
        if (need !== 'basic') {
          extra = await sys.symbolic(need, prog);
          sys._sym[need].__done = true;
        }
        if (need === 'dual') {
          extra = Object.assign({}, extra, { phys: await sys.symbolic('phys', prog) });
          sys._sym.phys.__done = true;
        }
      } catch (e) {
        console.error(e);
        if (token !== panelToken) return;
        showProgress(false);
        body.innerHTML = block('Symbolic computation failed', 'Switch to Numeric mode to see the values.', '<code>' + (e.message || e) + '</code>', 'err');
        return;
      }
      if (token !== panelToken) return;
      showProgress(false);
    } else showProgress(false);
    body.dataset.sys = sys.id;

    let html = '';
    const ptCap = alg ? 'Exact expressions (parameters kept symbolic).' : 'Values at P = (' + state.point.map(v => plain(v, 4)).join(', ') + ').';
    const numMat = M => matTeX(M.map(r => r.map(v => fmt(v))));

    if (state.tab === 'metric') {
      const g = alg ? matTeX(sym.g.map(r => r.map(symTeX))) : numMat(f.g);
      const gi = alg ? matTeX(sym.gi.map(r => r.map(symTeX))) : numMat(f.gi);
      html += block('Covariant metric tensor', 'g<sub>ij</sub> = E<sub>i</sub> · E<sub>j</sub>. Rows and columns ordered ' + texStr(order) + '. ' + ptCap,
        texStr('g_{ij} = ' + g, true));
      html += block('Contravariant metric tensor', 'g<sup>ij</sup> = E<sup>i</sup> · E<sup>j</sup>, the inverse matrix of g<sub>ij</sub>.',
        texStr('g^{ij} = ' + gi, true));
      const detG = alg ? symTeX(sym.detG) : fmt(CV.la.det(f.g));
      let detHtml = texStr('g = \\det(g_{ij}) = ' + detG, true);
      if (!alg) {
        const I = f.g.map((r, i) => f.gi[0].map((_, j) => r.reduce((s, v, k) => s + v * f.gi[k][j], 0)));
        detHtml += texStr('g_{ik}\\,g^{kj} = ' + matTeX(I.map(r => r.map(v => fmt(Math.abs(v) < 1e-10 ? 0 : v, 3)))) + ' = \\delta_i^{\\,j}', true);
      }
      html += block('Determinant', '', detHtml);
      const orthNow = alg ? sym.orthogonal : sys.isOrthogonalAt(state.point);
      html += block(orthNow ? 'Orthogonal system' : 'Non-orthogonal system',
        orthNow ? 'g<sub>ij</sub> is diagonal: E<sub>i</sub> and E<sup>i</sup> are parallel, with |E<sup>i</sup>| = 1/|E<sub>i</sub>| (scale factors h<sub>i</sub> = √g<sub>ii</sub>).'
          : 'Off-diagonal metric terms: the tangent vectors E<sub>i</sub> are not perpendicular, so E<sup>i</sup> (normal to the surfaces u<sup>i</sup> = const) points in a different direction than E<sub>i</sub>.', '');
    } else if (state.tab === 'jacobian') {
      const axes = ['x', 'y', 'z'].slice(0, n);
      const J = alg ? matTeX(sym.J.map(r => r.map(symTeX))) : numMat(f.J);
      const lhs = '\\dfrac{\\partial(' + axes.join(',') + ')}{\\partial' + order + '}';
      html += block('Jacobian matrix', 'J<sup>a</sup><sub>i</sub> = ∂x<sup>a</sup>/∂u<sup>i</sup>; its columns are the covariant basis vectors E<sub>i</sub>. ' + ptCap,
        texStr('J = ' + lhs + ' = ' + J, true));
      const dj = alg ? symTeX(sym.detJ) : fmt(f.detJ);
      const sg = alg ? symTeX(sym.sqrtG) : fmt(Math.sqrt(Math.max(0, CV.la.det(f.g))));
      html += block('Jacobian determinant', '√g = |det J| is the volume (area) distortion factor.',
        texStr('\\det J = ' + dj, true) + texStr('\\sqrt{g} = ' + sg, true));
      // line element
      const du = i => 'd' + ct[i];
      const terms = [];
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
        let coef;
        if (alg) {
          const node = sym.g[i][j];
          if (CV.isZeroNode(node)) continue;
          const s = CV.tex(node);
          const isOne = node.type === 'ConstantNode' && node.value === 1;
          const needPar = /[+-]/.test(s.replace(/^-/, '')) && !/^\\frac/.test(s);
          coef = (i !== j ? '2' : '') + (isOne ? '' : (needPar ? '\\left(' + s + '\\right)' : s));
        } else {
          const v = f.g[i][j] * (i === j ? 1 : 2);
          if (Math.abs(v) < 1e-12) continue;
          coef = fmt(v);
        }
        terms.push(coef + '\\,' + (i === j ? '(' + du(i) + ')^2' : du(i) + '\\,' + du(j)));
      }
      let ds;
      const totalLen = terms.join('').length;
      if (terms.length > 1 && totalLen > 90) {
        ds = '\\begin{aligned} ds^2 &= ' + terms.map((t, k) => (k ? '&\\quad + ' : '') + t).join(' \\\\ ').replace(/\+ -/g, '- ') + '\\end{aligned}';
      } else ds = 'ds^2 = ' + (terms.length ? terms.join(' + ').replace(/\+ -/g, '- ') : '0');
      html += block('Line element', 'ds² = g<sub>ij</sub> du<sup>i</sup> du<sup>j</sup>' + (alg ? '' : ' at P') + '.', texStr(ds, true));
      const dV = (n === 3 ? 'dV' : 'dA') + ' = ' + (alg ? (CV.isZeroNode(sym.sqrtG) ? '0' : symTeX(sym.sqrtG)) : sg) + '\\;' + ct.map((c, i) => du(i)).join('\\,');
      html += block(n === 3 ? 'Volume element' : 'Area element', '', texStr(dV, true));
    } else if (state.tab === 'christoffel') {
      let allZero = true;
      let mats = '';
      for (let k = 0; k < n; k++) {
        const M = alg ? extra.Gamma[k].map(r => r.map(symTeX)) : f.Gamma[k].map(r => r.map(v => fmt(Math.abs(v) < 1e-12 ? 0 : v)));
        if (M.some(r => r.some(v => v !== '0'))) allZero = false;
        mats += texStr('\\Gamma^{' + ct[k] + '}_{ij} = ' + matTeX(M), true);
      }
      html += block('Christoffel symbols of the second kind',
        'Γ<sup>k</sup><sub>ij</sub> = E<sup>k</sup> · ∂E<sub>i</sub>/∂u<sup>j</sup> = ½ g<sup>kl</sup>(∂<sub>i</sub>g<sub>jl</sub> + ∂<sub>j</sub>g<sub>il</sub> − ∂<sub>l</sub>g<sub>ij</sub>), symmetric in i, j. Matrix rows i, columns j, ordered ' + texStr(order) + '. ' + ptCap,
        mats);
      if (allZero) html += block('All symbols vanish', 'The basis vectors do not change from point to point (affine coordinates).', '');
    } else if (state.tab === 'vectors') {
      const vecT = arr => '\\left(' + arr.join(',\\;') + '\\right)';
      let cov = '', con = '';
      for (let i = 0; i < n; i++) {
        const nm = ct[i];
        const L = Math.hypot.apply(null, f.E[i]);
        const Lc = Math.hypot.apply(null, f.Econ[i]);
        if (alg) {
          cov += texStr('\\mathbf E_{' + nm + '} = ' + vecT(sym.J.map(r => symTeX(r[i]))), true);
          con += texStr('\\mathbf E^{' + nm + '} = ' + vecT(extra.Econ[i].map(symTeX)), true);
        } else {
          cov += texStr('\\mathbf E_{' + nm + '} = ' + vecT(f.E[i].map(v => fmt(v))) + ',\\quad |\\mathbf E_{' + nm + '}| = ' + fmt(L), true);
          con += texStr('\\mathbf E^{' + nm + '} = ' + vecT(f.Econ[i].map(v => fmt(v))) + ',\\quad |\\mathbf E^{' + nm + '}| = ' + fmt(Lc), true);
        }
      }
      html += block('Covariant basis (tangent)', 'E<sub>i</sub> = ∂r/∂u<sup>i</sup> — tangent to the coordinate curve along which only u<sup>i</sup> varies. Cartesian components. ' + ptCap, cov);
      html += block('Contravariant basis (normal)', 'E<sup>i</sup> = ∇u<sup>i</sup> = g<sup>ij</sup>E<sub>j</sub> — normal to the surface u<sup>i</sup> = const.', con);
      let phy = '';
      for (let i = 0; i < n; i++) {
        const nm = ct[i];
        const lhs = '\\hat{\\mathbf e}_{(' + nm + ')} = \\frac{\\mathbf E_{' + nm + '}}{h_{' + nm + '}} = ';
        if (alg) {
          phy += texStr(lhs + vecT(extra.phys.e[i].map(symTeX)) + ',\\quad h_{' + nm + '} = \\sqrt{g_{' + nm + nm + '}} = ' + symTeX(extra.phys.h[i]), true);
        } else {
          const h = Math.sqrt(f.g[i][i]);
          phy += texStr(lhs + vecT(f.E[i].map(v => fmt(v / h))) + ',\\quad h_{' + nm + '} = \\sqrt{g_{' + nm + nm + '}} = ' + fmt(h), true);
        }
      }
      html += block('Physical basis (unit vectors)', 'ê<sub>(i)</sub> = E<sub>i</sub>/h<sub>i</sub>, h<sub>i</sub> = √g<sub>ii</sub> — unit tangent vectors; components along them are the physical components. ' + ptCap, phy);
      const D = f.E.map(Ei => f.Econ.map(Ej => CV.la.dot(Ei, Ej)));
      let angles = '';
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const c = f.g[i][j] / Math.sqrt(f.g[i][i] * f.g[j][j]);
        angles += '<span class="badge">∠(E<sub>' + CV.uniName(sys.cnames[i]) + '</sub>, E<sub>' + CV.uniName(sys.cnames[j]) + '</sub>) = ' + plain(Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI, 4) + '°</span> ';
      }
      html += block('Reciprocity', 'E<sub>i</sub> · E<sup>j</sup> = δ<sub>i</sub><sup>j</sup> at P; angles between the covariant basis vectors:',
        texStr('\\mathbf E_i\\cdot\\mathbf E^j = ' + matTeX(D.map(r => r.map(v => fmt(Math.abs(v) < 1e-10 ? 0 : v, 3)))), true) + '<div class="chips">' + angles + '</div>');
      if (state.V.on) {
        const V = state.V.cart.slice(0, n);
        const up = f.Econ.map(E => CV.la.dot(E, V));
        const dn = f.E.map(E => CV.la.dot(E, V));
        const lowered = f.g.map(r => CV.la.dot(r, up));
        let vh = texStr('\\mathbf V = ' + vecT(V.map(v => fmt(v))) + '\\ \\text{(Cartesian)}', true);
        vh += texStr('V^{i} = \\mathbf E^{i}\\cdot\\mathbf V = ' + vecT(up.map(v => fmt(v))), true);
        vh += texStr('V_{i} = \\mathbf E_{i}\\cdot\\mathbf V = ' + vecT(dn.map(v => fmt(v))), true);
        vh += texStr('g_{ij}V^{j} = ' + vecT(lowered.map(v => fmt(v))) + ' = V_i', true);
        const phys = up.map((v, i) => v * Math.sqrt(f.g[i][i]));
        vh += texStr('V_{(i)} = \\sqrt{g_{ii}}\\,V^{i} = ' + vecT(phys.map(v => fmt(v))) + '\\ \\text{(physical)}', true);
        vh += texStr('|\\mathbf V|^2 = V^iV_i = ' + fmt(CV.la.dot(up, dn)), true);
        html += block('Vector V at P', 'Contravariant components V<sup>i</sup> give V = V<sup>i</sup>E<sub>i</sub>; covariant components V<sub>i</sub> give V = V<sub>i</sub>E<sup>i</sup>; physical components V<sub>(i)</sub> give V = V<sub>(i)</sub>ê<sub>(i)</sub>.', vh);
      } else {
        html += block('Vector V', 'Enable “Show vector V” in the left panel to see its covariant and contravariant components here.', '');
      }
    }
    if (token !== panelToken) return;
    body.innerHTML = html;
    fitMath(body);
  }

  /* ------------------------------------------------------------ Surface tab */
  async function renderSurfacePanel(token) {
    const body = $('tensor-body');
    const sys = state.sys;
    if (sys.n !== 3) { body.innerHTML = ''; return; }
    const k = state.surfK;
    const [i, j] = CV.surfOthers(k);
    const ct = sys.cnames.map(CV.symTex);
    const alg = state.mode === 'alg';
    const u = state.point;
    const s = CV.surfaceAt(sys, u, k);
    let sym = null;
    if (alg) {
      const S = sys._surfSym || {};
      if (!S[k] || !S[k].__done) {
        showProgress(true, 0, 'Computing surface geometry…');
        if (!body.dataset.sys || body.dataset.sys !== sys.id + ':surf' + k) body.innerHTML = '';
      }
      try {
        sym = await CV.surfaceSym(sys, k, fr => { if (token === panelToken) showProgress(true, fr, 'Computing surface geometry…'); });
        sys._surfSym[k].__done = true;
      } catch (e) {
        console.error(e);
        if (token !== panelToken) return;
        showProgress(false);
        body.innerHTML = block('Symbolic computation failed', 'Switch to Numeric mode to see the values.', '<code>' + (e.message || e) + '</code>', 'err');
        return;
      }
      if (token !== panelToken) return;
    }
    showProgress(false);
    body.dataset.sys = sys.id + ':surf' + k;
    const al = ct[i], be = ct[j];
    const pair = '(' + al + ',\\,' + be + ')';
    const numMat = M => matTeX(M.map(r => r.map(v => fmt(Math.abs(v) < 1e-13 ? 0 : v))));
    const vecT = a => '\\left(' + a.join(',\\;') + '\\right)';
    const form = (M, isSym, name) => {
      const du = ['d' + al, 'd' + be];
      const t = [];
      for (let p = 0; p < 2; p++) for (let q = p; q < 2; q++) {
        let c;
        if (isSym) {
          const nd = M[p][q];
          if (CV.isZeroNode(nd)) continue;
          const st = CV.tex(nd);
          const one = nd.type === 'ConstantNode' && nd.value === 1;
          const needPar = /[+-]/.test(st.replace(/^-/, '')) && !/^\\frac/.test(st);
          c = (p !== q ? '2' : '') + (one ? '' : (needPar ? '\\left(' + st + '\\right)' : st));
        } else {
          const v = M[p][q] * (p === q ? 1 : 2);
          if (Math.abs(v) < 1e-13) continue;
          c = fmt(v);
        }
        t.push(c + '\\,' + (p === q ? '(' + du[p] + ')^2' : du[0] + '\\,' + du[1]));
      }
      return name + ' = ' + (t.length ? t.join(' + ').replace(/\+ -/g, '- ') : '0');
    };
    let html = '';
    // family picker
    html += '<div class="surf-pick">' + [0, 1, 2].map(q => '<button type="button" data-surfk="' + q + '" class="' + (q === k ? 'on' : '') + '" style="' + (q === k ? '' : '') + '">' +
      '<span class="dot" style="color:' + CV.COLORS[q] + '"></span>' + texStr(ct[q] + ' = \\text{const}') + '</button>').join('') + '</div>';
    const cval = plain(u[k], 4);
    const mapTex = sys.X.map(x => CV.tex(x));
    html += block('Surface ' + texStr(ct[k] + ' = ' + cval) + ' through P',
      (sys.coords[k].surf ? sys.coords[k].surf + '. ' : '') + 'Parametrised by the two other coordinates ' + texStr(pair) + ' – the surface curves are the coordinate curves along them. ' +
      (alg ? 'Exact expressions keep ' + texStr(ct[k]) + ' as a symbol.' : 'Values at P.'),
      texStr('\\mathbf r(' + al + ',' + be + ') = ' + vecT(mapTex), true) +
      (s.ok ? '<div class="chips"><span class="badge ref">' + s.type + ' point</span></div>' : ''));
    if (!s.ok && !alg) {
      html += block('Singular point', 'The surface has no tangent plane at P (E_α × E_β = 0). Move P.', '', 'err');
      body.innerHTML = html; fitMath(body); return;
    }
    // first form
    const aTex = alg ? matTeX(sym.a.map(r => r.map(symTeX))) : numMat(s.a);
    html += block('First fundamental form', 'a<sub>αβ</sub> = E<sub>α</sub>·E<sub>β</sub> – the metric induced on the surface (a sub-block of g<sub>ij</sub>). It measures lengths and angles <i>on</i> the surface.',
      texStr('a_{\\alpha\\beta} = ' + aTex, true) + texStr(form(alg ? sym.a : s.a, alg, 'I'), true) +
      texStr('a = \\det(a_{\\alpha\\beta}) = ' + (alg ? symTeX(sym.detA) : fmt(s.A)), true));
    // normal
    const nTex = alg ? vecT(sym.N.map(symTeX)) : vecT(s.N.map(v => fmt(v)));
    html += block('Unit normal', 'N = (E<sub>α</sub> × E<sub>β</sub>)/|E<sub>α</sub> × E<sub>β</sub>| = (E<sub>α</sub> × E<sub>β</sub>)/√a. Its orientation fixes the sign of b<sub>αβ</sub> and H (not of K).',
      texStr('\\mathbf N = ' + nTex, true));
    // second form
    const bTex = alg ? matTeX(sym.b.map(r => r.map(symTeX))) : numMat(s.b);
    html += block('Second fundamental form', 'b<sub>αβ</sub> = N · ∂²r/∂u<sup>α</sup>∂u<sup>β</sup> – how fast the surface bends away from its tangent plane.',
      texStr('b_{\\alpha\\beta} = ' + bTex, true) + texStr(form(alg ? sym.b : s.b, alg, 'II'), true));
    // curvatures
    let cur = '';
    if (alg) {
      cur += texStr('K = \\frac{b}{a} = \\frac{b_{11}b_{22}-b_{12}^2}{a} = ' + symTeX(sym.K), true);
      cur += texStr('H = \\tfrac12\\,a^{\\alpha\\beta}b_{\\alpha\\beta} = ' + symTeX(sym.H), true);
      cur += '<p class="cap">At P: ' + texStr('K = ' + fmt(s.K) + ',\\; H = ' + fmt(s.H) + ',\\; \\kappa_1 = ' + fmt(s.k1) + ',\\; \\kappa_2 = ' + fmt(s.k2)) + '</p>';
    } else {
      cur += texStr('b^{\\alpha}{}_{\\beta} = a^{\\alpha\\gamma}b_{\\gamma\\beta} = ' + numMat(s.S), true);
      cur += texStr('K = \\kappa_1\\kappa_2 = \\frac{b}{a} = ' + fmt(s.K) + ',\\qquad H = \\tfrac12(\\kappa_1+\\kappa_2) = ' + fmt(s.H), true);
      cur += texStr('\\kappa_{1,2} = H \\pm \\sqrt{H^2-K}:\\quad \\kappa_1 = ' + fmt(s.k1) + ',\\; \\kappa_2 = ' + fmt(s.k2), true);
      const dd = d => vecT(d.map(v => fmt(v, 3)));
      cur += texStr('\\text{directions } (d' + al + ':d' + be + '):\\; ' + dd(s.d1) + ',\\; ' + dd(s.d2) + (s.umbilic ? '\\;\\text{(umbilic: every direction)}' : ''), true);
      cur += texStr('\\kappa_{(n)}(\\psi) = \\kappa_1\\cos^2\\psi + \\kappa_2\\sin^2\\psi\\quad\\text{(Euler)}', true);
    }
    html += block('Normal and principal curvatures', 'The shape operator b<sup>α</sup><sub>β</sub> has eigenvalues κ₁ ≥ κ₂ (principal curvatures) with a-orthogonal eigen-directions; along a tangent direction at angle ψ from the κ₁ direction the normal curvature follows Euler’s formula. Turn on “Normal &amp; principal directions” and “Colour by” in the left panel to see them in 3D.', cur);
    // Gauss / Weingarten
    let gw = '';
    for (let g = 0; g < 2; g++) {
      const M = alg ? sym.Gamma[g].map(r => r.map(symTeX)) : s.Gamma[g].map(r => r.map(v => fmt(Math.abs(v) < 1e-13 ? 0 : v)));
      gw += texStr('\\Gamma^{' + [al, be][g] + '}_{\\alpha\\beta} = ' + matTeX(M), true);
    }
    if (!alg && s.weingarten) {
      const res = Math.max(...s.weingarten.flat().map(Math.abs));
      gw += '<p class="cap ' + (res < 1e-5 ? 'ok-line' : 'warn-line') + '">Weingarten check at P: max |∂N/∂u<sup>α</sup> + b<sup>β</sup><sub>α</sub>E<sub>β</sub>| = ' + plain(res, 2) + ' (finite differences)</p>';
    }
    html += block('Equations of Gauss and Weingarten', 'Gauss: ∂²r/∂u<sup>α</sup>∂u<sup>β</sup> = Γ<sup>γ</sup><sub>αβ</sub>E<sub>γ</sub> + b<sub>αβ</sub>N – the tangential part gives the surface Christoffel symbols (of a<sub>αβ</sub>), the normal part gives b<sub>αβ</sub>. Weingarten: ∂N/∂u<sup>α</sup> = −b<sup>β</sup><sub>α</sub>E<sub>β</sub>.', gw);
    if (!alg) {
      const relMax = Math.max(...s.rel.flat().map(Math.abs));
      let cz = texStr('c_{\\alpha\\beta} - 2H\\,b_{\\alpha\\beta} + K\\,a_{\\alpha\\beta} = ' + numMat(s.rel), true);
      cz += '<p class="cap ' + (relMax < 1e-8 ? 'ok-line' : 'warn-line') + '">third form c<sub>αβ</sub> = a<sup>γδ</sup>b<sub>αγ</sub>b<sub>βδ</sub>, relation (1.5.108)</p>';
      if (s.codazzi) {
        cz += texStr('b_{11,2} - b_{12,1} = ' + fmt(s.codazzi[0], 2) + ',\\qquad b_{22,1} - b_{21,2} = ' + fmt(s.codazzi[1], 2), true);
        const cm = Math.max(...s.codazzi.map(Math.abs));
        cz += '<p class="cap ' + (cm < 1e-4 ? 'ok-line' : 'warn-line') + '">Codazzi equations b<sub>αβ,γ</sub> = b<sub>αγ,β</sub> (covariant derivatives with the surface Γ; finite differences, so ≈ 0 up to ~1e-6).</p>';
      }
      html += block('Third form and Codazzi equations', '', cz);
    }
    // curves: Frenet-Serret for the coordinate curves through P, normal/geodesic curvature on the surface
    if (!alg) {
      const rows = [];
      for (let q = 0; q < 3; q++) {
        const onS = q !== k;
        const fr = CV.curveFrenet(sys, u, q, onS ? s.N : null);
        if (!fr.ok) continue;
        let line = ct[q] + '\\text{-curve}:\\quad \\kappa = ' + fmt(fr.kappa) + ',\\;\\; \\tau = ' + fmt(Math.abs(fr.tau) < 1e-9 ? 0 : fr.tau);
        rows.push(texStr(line, true));
        if (onS) rows.push(texStr('\\kappa_{(n)} = ' + fmt(fr.kn) + ',\\qquad \\kappa_{(g)} = ' + fmt(Math.abs(fr.kg) < 1e-12 ? 0 : fr.kg), true));
        if (onS) {
          const al2 = q === i ? 0 : 1;
          rows.push('<p class="cap">' + texStr('\\kappa_{(n)}^2 + \\kappa_{(g)}^2 - \\kappa^2 = ' + fmt(fr.kn * fr.kn + fr.kg * fr.kg - fr.kappa * fr.kappa, 2)) +
            ' · κ<sub>(n)</sub> = b<sub>αα</sub>/a<sub>αα</sub> = ' + plain(s.b[al2][al2] / s.a[al2][al2], 5) +
            (Math.abs(fr.kg) < 1e-9 ? ' · <span class="ok-line">κ<sub>(g)</sub> = 0: this coordinate curve is a geodesic of the surface</span>' : '') + '</p>');
        }
      }
      html += block('Curves through P: Frenet–Serret, normal and geodesic curvature',
        'Each coordinate curve through P is a space curve with Frenet frame T, N, B: dT/ds = κN, dN/ds = −κT + τB, dB/ds = −τN. For the two curves lying on the surface ' + texStr(ct[k] + '=\\text{const}') +
        ' the curvature vector κN splits into the normal curvature κ<sub>(n)</sub> (along the surface normal) and the geodesic curvature κ<sub>(g)</sub> (in the tangent plane): κ² = κ<sub>(n)</sub>² + κ<sub>(g)</sub>². A curve with κ<sub>(g)</sub> = 0 is a geodesic of the surface.', rows.join(''));
    }
    // Theorema Egregium
    let te = '';
    if (alg) {
      te += texStr('R_{{' + al + '}{' + be + '}{' + al + '}{' + be + '}} = ' + symTeX(sym.R1212), true);
      te += texStr('K = \\frac{R_{1212}}{a} = ' + symTeX(sym.Kint), true);
    }
    const diff = Math.abs(s.K - s.Kint);
    te += texStr('\\text{at P:}\\quad \\underbrace{' + fmt(s.K, 6) + '}_{K=b/a\\ \\text{(uses } \\mathbf N)}\\quad\\text{vs}\\quad\\underbrace{' + fmt(s.Kint, 6) + '}_{K=R_{1212}/a\\ \\text{(}a_{\\alpha\\beta}\\text{ only)}}', true);
    te += '<p class="cap ' + (diff < 1e-6 * Math.max(1, Math.abs(s.K)) ? 'ok-line' : 'warn-line') + '">difference ' + plain(diff, 2) + '</p>';
    te += '<div class="btn-row"><button type="button" class="btn sm" data-act="to-intrinsic">Open this surface in the Intrinsic view →</button></div>';
    html += block('Theorema Egregium', 'Gauss’s “remarkable theorem” (1.5.110): K computed from the bending (b<sub>αβ</sub>, needs the embedding) equals K computed from the Riemann–Christoffel tensor of a<sub>αβ</sub> alone. The Intrinsic view continues from here with only a<sub>αβ</sub>: geodesics, parallel transport and holonomy.', te);
    if (token !== panelToken) return;
    body.innerHTML = html;
    fitMath(body);
  }

  /** Shrink very wide formulas (down to 70%) so most matrices fit without scrolling. */
  function fitMath(root) {
    root.querySelectorAll('.tblock .math').forEach(m => {
      m.style.fontSize = '';
      const w = m.clientWidth, sw = m.scrollWidth;
      if (sw > w * 1.01 && w > 0) m.style.fontSize = Math.max(0.7, (w / sw) * 0.98).toFixed(3) + 'em';
    });
  }


  /* =============================================================== misc UI */
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  function bindControls() {
    $('sys-select').addEventListener('change', e => selectSystem(e.target.value));
    const bindToggle = (id, fn) => $(id).addEventListener('change', e => fn(e.target.checked));
    bindToggle('t-cov', v => { state.showCov = v; invalidate({ frame: true }); });
    bindToggle('t-con', v => { state.showCon = v; invalidate({ frame: true }); });
    bindToggle('t-phys', v => { state.showPhys = v; invalidate({ frame: true }); });
    bindToggle('t-labels', v => { state.labels = v; invalidate({ frame: true }); });
    bindToggle('t-point', v => { state.showPoint = v; invalidate({ frame: true }); });
    bindToggle('t-snap', v => {
      state.snap = v;
      $('snap-hint').textContent = v
        ? 'P sits at the intersection of the active surfaces – moving a surface moves P, dragging P moves the surfaces.'
        : 'P moves freely; the surfaces keep their own constants.';
      applySnap();
      invalidate({ frame: true, panel: true, ui: true });
    });
    bindToggle('t-curves', v => { state.showCurves = v; invalidate({ frame: true }); });
    bindToggle('t-grid', v => { state.showGrid = v; invalidate({ frame: true }); });
    bindToggle('t-axes', v => { state.showAxes = v; if (state.sys.n === 3) view3d.updateStyle(state); invalidate({ frame: true }); });
    bindToggle('t-wire', v => { state.wire = v; view3d.updateStyle(state); });
    bindToggle('t-vec', v => { state.V.on = v; $('vec-body').classList.toggle('off', !v); invalidate({ frame: true, panel: true }); if (state.tab === 'vectors') renderPanel(); });
    bindToggle('t-vcon', v => { state.V.con = v; invalidate({ frame: true }); });
    bindToggle('t-vco', v => { state.V.co = v; invalidate({ frame: true }); });
    bindToggle('t-vphys', v => { state.V.phys = v; invalidate({ frame: true }); });

    fields.vscale = new CV.NumField({
      value: state.vecScale, min: 0.05, max: 10, log: true, settings: true, hardMin: 0,
      onChange: v => { state.vecScale = v; invalidate({ frame: true }); }
    });
    $('f-vscale').appendChild(fields.vscale.el);
    $('r-opacity').addEventListener('input', e => { state.opacity = +e.target.value; $('o-opacity').textContent = state.opacity.toFixed(2); view3d.updateStyle(state); });
    fields.gridop = new CV.NumField({
      value: state.gridOpacity, min: 0, max: 1, autoExpand: false, digits: 3,
      validate: v => (v >= 0 && v <= 1 ? v : null),
      onChange: v => { state.gridOpacity = v; view3d.setGridOpacity(v); view2d.request(); }
    });
    $('f-gridop').appendChild(fields.gridop.el);
    $('btn-reset-sys').addEventListener('click', resetSystem);
    $('btn-reset-view').addEventListener('click', () => {
      state.viewR = state.sys.def.view || 3.5;
      if (state.sys.n === 3) view3d.resetCamera(state.viewR); else { view2d.setExtent(state.viewR); view2d.resetView(); }
      keepPointVisible();
      computeVis();
      invalidate({ surf: [0, 1, 2], frame: true });
    });
    $('btn-center-p').addEventListener('click', () => {
      const f = state.sys.frame(state.point);
      if (!f.x.every(Number.isFinite)) return;
      if (state.sys.n === 3) view3d.centerOn(f.x); else view2d.centerOn(f.x);
      scheduleVis(0);
    });

    $('seg-mode').addEventListener('click', e => {
      const b = e.target.closest('button[data-mode]');
      if (!b) return;
      state.mode = b.dataset.mode;
      $('seg-mode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      renderPanel();
    });
    $('tabs').addEventListener('click', e => {
      const b = e.target.closest('button[data-tab]');
      if (b) selectTab(b.dataset.tab);
    });

    // surface geometry
    $('seg-scolor').addEventListener('click', e => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      $('seg-scolor').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      state.surfColor = b.dataset.v;
      if (state.sys.n === 3) for (let i = 0; i < 3; i++) view3d.updateSurface(state, i);
    });
    bindToggle('t-princ', v => { state.showPrincipal = v; invalidate({ frame: true }); });

    $('btn-toggle-left').addEventListener('click', () => { $('app').classList.toggle('no-left'); });
    $('btn-toggle-right').addEventListener('click', () => { $('app').classList.toggle('no-right'); });

    // custom systems
    const saveCustom = def => {
      const list = CV.store.load().filter(d => d.id !== def.id);
      list.push(def);
      if (!CV.store.save(list)) toast('Could not save to browser storage – the system is available until you reload.');
      defs.set(def.id, def);
      systems.delete(def.id);
      perSystem.delete(def.id);
      buildSelect();
      selectSystem(def.id);
      toast('Saved “' + def.name + '”');
    };
    $('btn-new').addEventListener('click', () => editor.open(null, saveCustom));
    $('btn-copy').addEventListener('click', () => {
      const d = defs.get(state.sysId);
      const copy = JSON.parse(JSON.stringify(d));
      copy.params = state.sys.params.map((p, k) => Object.assign({}, p, { value: state.sys.pvals[k] }));
      editor.open(copy, saveCustom);
    });
    $('btn-edit').addEventListener('click', () => editor.open(defs.get(state.sysId), saveCustom));
    $('btn-delete').addEventListener('click', () => {
      const d = defs.get(state.sysId);
      if (!d || d.group !== 'custom') return;
      if (!confirm('Delete custom system “' + d.name + '”?')) return;
      CV.store.save(CV.store.load().filter(x => x.id !== d.id));
      defs.delete(d.id); systems.delete(d.id); perSystem.delete(d.id);
      state.sysId = null;
      buildSelect();
      selectSystem('cylindrical');
      toast('Deleted “' + d.name + '”');
    });

    // import / export
    $('btn-io').addEventListener('click', () => { $('io-status').textContent = ''; $('io-dialog').showModal(); });
    $('io-export').addEventListener('click', () => {
      const list = CV.store.load();
      if (!list.length) { $('io-status').textContent = 'No custom systems to export yet.'; return; }
      const blob = new Blob([JSON.stringify({ format: 'coordlab', version: 1, systems: list }, null, 2)], { type: 'application/json' });
      const a = el('a', { href: URL.createObjectURL(blob), download: 'custom-coordinate-systems.json' });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      $('io-status').textContent = 'Exported ' + list.length + ' system(s).';
    });
    $('io-file').addEventListener('change', async e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const arr = Array.isArray(data) ? data : data.systems;
        if (!Array.isArray(arr)) throw new Error('No systems found in file.');
        const list = CV.store.load();
        let added = 0, bad = 0;
        arr.forEach(d => {
          try {
            d.group = 'custom';
            if (!d.id || !String(d.id).startsWith('custom-')) d.id = 'custom-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
            new CV.CoordSystem(d); // validate
            const k = list.findIndex(x => x.id === d.id);
            if (k >= 0) list[k] = d; else list.push(d);
            defs.set(d.id, d); systems.delete(d.id);
            added++;
          } catch (err) { bad++; }
        });
        CV.store.save(list);
        buildSelect();
        $('io-status').textContent = 'Imported ' + added + ' system(s)' + (bad ? ', skipped ' + bad + ' invalid.' : '.');
      } catch (err) {
        $('io-status').textContent = 'Import failed: ' + err.message;
      }
    });

    // vector field
    const F = state.F;
    bindToggle('t-field', v => {
      F.on = v;
      $('field-body').classList.toggle('off', !v);
      invalidate({ field: true, panel: true });
    });
    bindToggle('t-farrows', v => { F.arrows = v; invalidate({ field: true }); });
    bindToggle('t-fstreams', v => { F.streams = v; invalidate({ field: true }); });
    bindToggle('t-fcolor', v => { F.color = v; invalidate({ field: true }); });
    const bindSeg = (id, attr, fn) => $(id).addEventListener('click', e => {
      const b = e.target.closest('button[data-' + attr + ']');
      if (!b) return;
      $(id).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      fn(b.dataset[attr]);
    });
    bindSeg('seg-fkind', 'kind', k => { if (k === F.kind) return; setFieldDef(k, F.exprs); });
    bindSeg('seg-fsample', 'v', v => { F.sample = v; invalidate({ field: true }); });
    bindSeg('seg-flen', 'v', v => { F.lenMode = v; invalidate({ field: true }); });
    $('field-heat').addEventListener('change', e => { F.heat = e.target.value; invalidate({ field: true }); });
    $('field-preset').addEventListener('change', e => {
      const sel = e.target, p = sel._presets && sel._presets[+sel.value];
      sel.value = '';
      if (!p) return;
      let exprs;
      try { exprs = p.build ? p.build() : p.exprs; } catch (err) { toast('Could not build this example: ' + err.message); return; }
      setFieldDef(p.kind, exprs, true);
    });
    fields.fdensity = new CV.NumField({
      value: F.density, min: 4, max: 40, digits: 3, hardMin: 1.5, hardMax: 120,
      validate: v => Math.round(v * 2) / 2,
      onChange: v => { F.density = v; if (state.sys.n === 3) F.density3 = v; else F.density2 = v; invalidate({ field: true }); }
    });
    $('f-fdensity').appendChild(fields.fdensity.el);
    fields.fscale = new CV.NumField({
      value: F.scale, min: 0.2, max: 3, log: true, settings: true, hardMin: 0,
      onChange: v => { F.scale = v; invalidate({ field: true }); }
    });
    $('f-fscale').appendChild(fields.fscale.el);
    // panel actions: start / cancel the symbolic field computation, "define by" buttons
    $('tensor-body').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.surfk !== undefined) {
        state.surfK = +b.dataset.surfk;
        invalidate({ frame: true });
        renderPanel();
        return;
      }
      if (b.dataset.act === 'to-intrinsic') {
        const def = CV.surfaceExport(state.sys, state.surfK, state.point);
        CV.store.set('coordlab.intrinsic.import', JSON.stringify(def));
        window.open('intrinsic.html#import', '_blank');
        return;
      }
      if (b.dataset.act === 'field-sym' && F.field) {
        F.field.symbolic(); // starts the job; the panel shows its progress
        renderPanel();
      } else if (b.dataset.use && lastFieldSym && F.field && lastFieldSym.sig === F.field.sig) {
        const key = b.dataset.use === 'con' ? 'up' : b.dataset.use === 'cov' ? 'dn' : 'phys';
        const exprs = lastFieldSym.sym[key].map(nd => (CV.isZeroNode(nd) ? '0' : CV.nodeStr(nd)));
        const sysF = F.field;
        setFieldDef(b.dataset.use, exprs);
        // the new definition describes the same vector: start its symbolic form right away
        if (F.field && F.field !== sysF) { F.field.symbolic(); renderPanel(); }
        toast('Field now defined by its ' + CV.fieldKindLabel(b.dataset.use) + ' components');
      }
    });
    $('btn-sym-cancel').addEventListener('click', () => {
      if (F.field && F.field.symRunning()) { F.field.cancelSymbolic(); toast('Symbolic computation cancelled'); renderPanel(); }
    });

    document.querySelectorAll('.k[data-tex]').forEach(e => tex(e.dataset.tex, e));
  }

  /** Firefox/Chrome restore checkbox, select and slider values on reload, while `state` starts from
      its defaults - put every control back to its HTML default so the UI matches the state. */
  function resetFormControls() {
    document.querySelectorAll('input[type=checkbox]').forEach(c => { c.checked = c.defaultChecked; });
    document.querySelectorAll('input[type=range]').forEach(r => { r.value = r.defaultValue; });
    document.querySelectorAll('select').forEach(sel => {
      const k = [...sel.options].findIndex(o => o.defaultSelected);
      sel.selectedIndex = k >= 0 ? k : 0;
    });
  }

  /* ================================================================= init */
  function init() {
    const cb = {
      getState: () => state, onDragPoint, onDragVector,
      onZoom, onPan: () => scheduleVis(), onViewChanged: () => scheduleVis(0),
      onDragEnd: afterPointMove,
      onFieldInfo: renderFieldLegend, onCurvInfo
    };
    view3d = new CV.View3D($('view3d'), $('labels'), cb);
    view2d = new CV.View2D($('view2d'), cb);
    editor = new CV.Editor();
    loadDefs();
    buildSelect();
    resetFormControls();
    bindControls();
    const last = CV.store.get('coordlab.last');
    selectSystem(last && defs.has(last) ? last : 'cylindrical');
    CV.app = { state, view3d, view2d, selectSystem, computeVis, onDragPoint, renderPanel };
    window.addEventListener('resize', () => fitMath($('tensor-body')));
  }

  window.addEventListener('error', e => { try { toast('Error: ' + e.message); } catch (err) { /* ignore */ } });
  window.addEventListener('unhandledrejection', e => { try { toast('Error: ' + (e.reason && e.reason.message || e.reason)); } catch (err) { /* ignore */ } });

  window.addEventListener('DOMContentLoaded', () => {
    try { init(); } catch (e) {
      console.error(e);
      document.body.innerHTML = '<pre style="color:#f87171;padding:20px">Failed to start: ' + (e.stack || e) + '</pre>';
    }
  });
})();
