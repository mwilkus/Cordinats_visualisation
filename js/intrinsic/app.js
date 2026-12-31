/* Intrinsic Geometry page: state, controls, experiments (Measurements tab) and the tensor panel. */
(function () {
  'use strict';
  const CV = window.CV;
  const $ = id => document.getElementById(id);
  const tex = (s, el, display) => katex.render(s, el, { throwOnError: false, displayMode: !!display });
  const texStr = (s, display) => katex.renderToString(s, { throwOnError: false, displayMode: !!display });
  const fmt = (v, d) => CV.fmtNum(v, d || 4);
  const plain = (v, d) => (Number.isFinite(v) ? (Math.abs(v) < 1e-12 ? '0' : (+v.toPrecision(d || 4)).toString()) : (Number.isNaN(v) ? '–' : v > 0 ? '∞' : '−∞'));
  const DEG = Math.PI / 180;

  function el(tag, attrs, html) {
    const e = document.createElement(tag);
    if (attrs) Object.entries(attrs).forEach(([k, v]) => { if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v); });
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  /* ================================================================ state */
  const defs = new Map();
  const spaces = new Map();
  const state = {
    spaceId: null, space: null, point: [0, 0],
    axes: [0, 1], display: 'chart', view: '2d', viewR: null,
    bg: 'K', showGrid: true, showTissot: false, showNormal: false,
    geoOn: true, geoInit: 'dir', geoMode: 'single', psi: 60, T: 3, fanN: 18, transport: true, chi: 90,
    vcomp: [0, 0], norm: 'none', solve: 0,
    loopOn: false, loopType: 'rect', ha: 0.4, hb: 0.4,
    // curve on the surface (§1.5): source, formula, marker position (fraction of the arc length), glyphs
    curveOn: false, curveSrc: 'custom', curveU: '', curveV: '', curveT0: '0', curveT1: '1', curveQ: 0.25,
    cvFrenet: true, cvSplit: true, cvOsc: false, cvPlane: true, playing: false,
    mode: 'alg', tab: 'metric',
    results: {}, handleVec: null, handleDrag: false, fast: false
  };
  let chart, embed, editor;
  const fields = { params: [], point: [], vcomp: [] };

  function loadDefs() {
    defs.clear();
    CV.INTRINSIC_SPACES.forEach(d => defs.set(d.id, d));
    CV.ispaceStore.load().forEach(d => { if (d.group !== 'lab') d.group = 'custom'; defs.set(d.id, d); });
  }
  function getSpace(id) {
    if (!spaces.has(id)) spaces.set(id, new CV.Space(defs.get(id)));
    return spaces.get(id);
  }

  function buildSelect() {
    const sel = $('sp-select');
    sel.innerHTML = '';
    CV.INTRINSIC_GROUPS.forEach(g => {
      const items = [...defs.values()].filter(d => d.group === g.id);
      if (!items.length) return;
      const og = el('optgroup', { label: g.label });
      items.forEach(d => { const o = el('option', { value: d.id }); o.textContent = d.name; og.appendChild(o); });
      sel.appendChild(og);
    });
  }

  /* ============================================================ selection */
  function selectSpace(id) {
    if (!defs.has(id)) id = 'sphere';
    let sp;
    try { sp = getSpace(id); } catch (e) {
      toast('Cannot load space: ' + e.message);
      if (id !== 'sphere') selectSpace('sphere');
      return;
    }
    const def = sp.def;
    state.spaceId = id; state.space = sp;
    CV.store.set('intrinsic.last', id);
    state.point = sp.defaultPoint();
    state.axes = (def.display && def.display.axes) ? def.display.axes.slice() : [0, 1];
    state.display = (def.display && def.display.type) || 'chart';
    state.view = '2d';
    state.viewR = def.view || null;
    state.bg = sp.n === 2 ? 'K' : (def.group === 'gr' ? 'kretschmann' : 'scalar');
    const g = def.geo || {};
    state.geoInit = g.mode === 'comp' ? 'comp' : 'dir';
    state.geoMode = g.fan ? 'fan' : 'single';
    state.psi = g.psi !== undefined ? g.psi : 60;
    state.T = g.T || 3;
    state.fanN = g.fanN || 18;
    state.vcomp = new Array(sp.n).fill(0);
    state.norm = sp.signature(state.point).neg ? 'unit' : 'none';
    state.solve = sp.n - 1;
    const lp = def.loop || {};
    state.loopType = lp.type === 'circle' && sp.coords[1] && sp.coords[1].periodic ? 'circle' : 'rect';
    const sr = [0, 1].map(i => sp.sampleRange(i));
    state.ha = lp.ha || +(0.12 * (sr[0][1] - sr[0][0])).toPrecision(2);
    state.hb = lp.hb || +(0.12 * (sr[1][1] - sr[1][0])).toPrecision(2);
    if (sp.n !== 2) { state.loopOn = false; state.curveOn = false; }
    setDefaultCurve(sp);
    $('sp-select').value = id;
    state.geoEx = '';
    if (def.examples && def.examples.length) applyExample(def.examples[0], true, 0);
    chart.setSpace(sp, state);
    if (sp.embedded) embed.setSpace(sp, state);
    buildSpaceCard();
    buildPointRows();
    buildViewCard();
    buildGeoCard();
    buildLoopCard();
    buildCurveCard();
    setView(state.view);
    renderFormula();
    schedule();
    renderPanel();
  }

  function applyExample(ex, silent, k) {
    const sp = state.space;
    state.geoEx = k === undefined ? '' : String(k);
    state.point = ex.u.slice();
    state.vcomp = ex.v.slice();
    state.norm = ex.norm === 'timelike' ? 'unit' : ex.norm;
    state.solve = ex.solve;
    state.T = ex.T;
    state.geoInit = 'comp';
    if (ex.view) state.viewR = ex.view; else state.viewR = sp.def.view || null;
    if (!silent) {
      chart.resetView(state);
      syncPointRows(); buildGeoCard();
      schedule(); renderPanel();
    }
  }

  /* ========================================================== left panel */
  function buildSpaceCard() {
    const sp = state.space, def = sp.def;
    const sg = sp.signature(state.point);
    const b = [];
    b.push('<span class="badge">' + sp.n + 'D</span>');
    b.push(sg.neg ? '<span class="badge nonorth">signature ' + '+'.repeat(sg.pos) + '−'.repeat(sg.neg) + '</span>' : '<span class="badge orth">Riemannian</span>');
    b.push(sp.embedded ? '<span class="badge ref">embedded in R³</span>' : '<span class="badge">abstract metric</span>');
    $('sp-badges').innerHTML = b.join('');
    $('sp-note').textContent = def.note || '';
    $('sp-note').classList.toggle('hidden', !def.note);
    $('sp-custom').classList.toggle('hidden', def.group !== 'custom' && def.group !== 'lab');
    const box = $('sp-params');
    box.innerHTML = '';
    fields.params = [];
    sp.params.forEach((p, k) => {
      const row = el('div', { class: 'param-row' });
      const lab = el('span', { class: 'name' });
      tex(CV.symTex(p.n), lab);
      const nf = new CV.NumField({
        value: sp.pvals[k], min: p.min !== undefined ? p.min : Math.min(0, p.value), max: p.max !== undefined ? p.max : 2 * Math.abs(p.value) + 1,
        onChange: (v, final) => {
          sp.setParam(k, v);
          clampPoint();
          syncPointRows();
          if (sp.embedded && state.view === '3d') embedDirty = true;
          schedule(!final);
          if (final) renderPanel();
          else if (state.mode === 'num' || state.tab === 'experiments') renderPanelSoon();
        }
      });
      row.append(lab, nf.el);
      box.appendChild(row);
      fields.params.push(nf);
    });
  }

  function renderFormula() {
    const sp = state.space;
    const box = $('sp-formula');
    const parts = [];
    if (sp.embedded) parts.push(texStr('\\mathbf r(' + sp.cnames.map(CV.symTex).join(',') + ') = \\left(' + sp.X.map(x => CV.tex(x)).join(',\\;') + '\\right)', true));
    const S = sp._sym && sp._sym.basic;
    const g = S && S.__done ? S.__val.g : (sp.embedded ? null : sp.gRaw);
    if (g) parts.push(texStr(CV.lineElementTeX(sp, g), true));
    else {
      parts.push('<p class="hint">simplifying the induced metric…</p>');
      sp.symbolic('basic').then(() => { if (state.space === sp) renderFormula(); }, () => {});
    }
    const bt = v => (Number.isFinite(v) ? CV.tex(math.parse(CV.fmtBoundTeX(v))) : v > 0 ? '\\infty' : '-\\infty');
    const dom = sp.coords.map((c, i) => {
      const [lo, hi] = sp.range(i);
      return bt(lo) + ' \\le ' + CV.symTex(c.n) + (c.periodic ? ' < ' : ' \\le ') + bt(hi) + (c.periodic ? '\\;\\circlearrowleft' : '');
    });
    box.innerHTML = parts.join('') + '<div class="domain">' + texStr(dom.join('\\qquad ')) + '</div>';
  }
  CV.fmtBoundTeX = v => {
    for (const d of [1, 2, 3, 4, 6]) {
      const m = v * d / Math.PI;
      if (Math.abs(m - Math.round(m)) < 1e-9 && Math.round(m) !== 0) { const k = Math.round(m); return (k === 1 ? 'pi' : k === -1 ? '-pi' : k + '*pi') + (d === 1 ? '' : '/' + d); }
    }
    return String(+v.toPrecision(6));
  };

  function coordValidate(i) {
    const sp = state.space;
    return v => {
      if (!Number.isFinite(v)) return null;
      if (sp.coords[i].periodic) return sp.wrap(i, v);
      const [lo, hi] = sp.range(i);
      return Math.min(hi, Math.max(lo, v));
    };
  }
  function clampPoint() {
    const sp = state.space;
    state.point = state.point.map((v, i) => coordValidate(i)(v));
  }

  function buildPointRows() {
    const sp = state.space, box = $('pt-rows');
    box.innerHTML = '';
    fields.point = [];
    sp.coords.forEach((c, i) => {
      const row = el('div', { class: 'param-row' });
      const lab = el('span', { class: 'name' });
      tex(CV.symTex(c.n), lab);
      const [lo, hi] = sp.sampleRange(i);
      const nf = new CV.NumField({
        value: state.point[i], min: lo, max: hi, validate: coordValidate(i),
        onChange: (v, final) => { state.point[i] = v; onPointChanged(!final); }
      });
      row.append(lab, nf.el);
      box.appendChild(row);
      fields.point.push(nf);
    });
  }
  function syncPointRows() { fields.point.forEach((nf, i) => nf.set(state.point[i])); }

  function clearGeoEx() { if (state.geoEx) { state.geoEx = ''; $('geo-example').value = ''; } }
  function clearCurveEx() { if (state.curveEx) { state.curveEx = ''; $('cv-example').value = ''; } }

  function onPointChanged(fast) {
    if (state.geoInit === 'comp') clearGeoEx();
    if (state.space.n > 2) chart.request(); // background depends on the other coordinates
    schedule(fast);
    if (state.mode === 'num' || state.tab === 'experiments' || (state.tab === 'metric' && state.space.embedded)) renderPanelSoon(); // the forms block shows values at P
    updateHud();
  }

  function buildViewCard() {
    const sp = state.space;
    $('w-view3d').classList.toggle('hidden', !sp.embedded);
    $('seg-view').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === state.view));
    $('seg-display').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === state.display));
    $('w-axes').classList.toggle('hidden', sp.n === 2);
    const opts = sp.cnames.map((c, i) => '<option value="' + i + '">' + CV.uniName(c) + '</option>').join('');
    $('ax-a').innerHTML = opts; $('ax-b').innerHTML = opts;
    $('ax-a').value = state.axes[0]; $('ax-b').value = state.axes[1];
    updateAxesHint();
    const bg = $('bg-select');
    bg.innerHTML = '<option value="none">None</option>' + (sp.n === 2
      ? '<option value="K">Gaussian curvature K</option>'
      : '<option value="scalar">Scalar curvature R</option><option value="kretschmann">Kretschmann R_abcd R^abcd</option>');
    bg.value = state.bg;
    $('t-grid').checked = state.showGrid;
    $('t-tissot').checked = state.showTissot;
    $('w-normal').classList.toggle('hidden', !sp.embedded); // a normal needs the surrounding R³
    $('t-normal').checked = state.showNormal;
  }
  function updateAxesHint() {
    const sp = state.space;
    if (sp.n === 2) { $('axes-hint').textContent = ''; return; }
    const others = sp.cnames.map((c, i) => i).filter(i => !state.axes.includes(i));
    $('axes-hint').innerHTML = 'Drawn: the (' + state.axes.map(i => CV.uniName(sp.cnames[i])).join(', ') + ') plane through P; ' +
      others.map(i => CV.uniName(sp.cnames[i]) + ' = ' + plain(state.point[i], 4)).join(', ') + ' (set in Point P).';
  }

  function buildGeoCard() {
    const sp = state.space;
    $('t-geo').checked = state.geoOn;
    $('geo-body').classList.toggle('off', !state.geoOn);
    $('seg-init').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === state.geoInit));
    $('geo-dir').classList.toggle('hidden', state.geoInit !== 'dir');
    $('geo-comp').classList.toggle('hidden', state.geoInit !== 'comp');
    $('seg-geomode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === state.geoMode));
    $('w-psi').classList.toggle('hidden', state.geoMode !== 'single');
    $('w-fanN').classList.toggle('hidden', state.geoMode !== 'fan');
    const showTransport = state.geoInit === 'dir' && state.geoMode === 'single';
    $('w-transport').classList.toggle('hidden', !showTransport);
    $('w-chi').classList.toggle('hidden', !showTransport || !state.transport);
    $('t-transport').checked = state.transport;
    $('lbl-T').textContent = state.geoInit === 'comp' ? 'Parameter range τ' : state.geoMode === 'fan' ? 'Radius ρ (arc length)' : 'Length s';
    fields.psi.set(state.psi); fields.fanN.set(state.fanN); fields.T.set(state.T); fields.chi.set(state.chi);
    // components
    const ex = $('geo-example');
    const exs = sp.def.examples || [];
    ex.innerHTML = '<option value="">' + (exs.length ? 'Examples…' : 'No stored examples') + '</option>' + exs.map((e, k) => '<option value="' + k + '">' + e.name + '</option>').join('');
    ex.disabled = !exs.length;
    ex.value = state.geoEx || '';
    const box = $('vcomp-rows');
    box.innerHTML = '';
    fields.vcomp = [];
    sp.cnames.forEach((c, i) => {
      const row = el('div', { class: 'vcomp-row' });
      const lab = el('span', { class: 'lbl' });
      tex('\\dfrac{d' + CV.symTex(c) + '}{d\\tau}', lab);
      const nf = new CV.NumField({
        value: state.vcomp[i], min: -1, max: 1, digits: 6,
        onChange: (v, final) => { state.vcomp[i] = v; clearGeoEx(); schedule(!final); if (final) renderPanelSoon(); }
      });
      row.append(lab, nf.el);
      box.appendChild(row);
      fields.vcomp.push(nf);
    });
    $('geo-norm').value = state.norm;
    $('geo-solve').innerHTML = sp.cnames.map((c, i) => '<option value="' + i + '">d' + CV.uniName(c) + '/dτ</option>').join('');
    $('geo-solve').value = state.solve;
  }

  function setDefaultCurve(sp) {
    const ex = sp.def.curves && sp.def.curves[0];
    state.curveEx = '';
    if (ex) { applyCurveExample(ex, 0); return; }
    // a small coordinate circle around P
    const P = state.point, r = [0, 1].map(i => { const [lo, hi] = sp.sampleRange(i); return +(0.15 * (hi - lo)).toPrecision(2); });
    const f = v => +(+v).toPrecision(4);
    state.curveSrc = 'custom';
    state.curveU = f(P[0]) + ' + ' + r[0] + '*cos(t)'; state.curveV = f(P[1]) + ' + ' + r[1] + '*sin(t)';
    state.curveT0 = '0'; state.curveT1 = '2*pi';
  }
  function applyCurveExample(ex, k) {
    state.curveEx = k === undefined ? '' : String(k);
    state.curveSrc = 'custom';
    state.curveU = ex.u; state.curveV = ex.v; state.curveT0 = String(ex.t0); state.curveT1 = String(ex.t1);
  }

  function buildCurveCard() {
    const sp = state.space;
    $('card-curve').classList.toggle('hidden', sp.n !== 2);
    $('t-curve').checked = state.curveOn;
    $('curve-body').classList.toggle('off', !state.curveOn);
    $('cv-source').value = state.curveSrc;
    $('cv-source').querySelector('[value=c0]').textContent = CV.uniName(sp.cnames[0]) + '-curve through P';
    if (sp.n === 2) $('cv-source').querySelector('[value=c1]').textContent = CV.uniName(sp.cnames[1]) + '-curve through P';
    $('cv-custom').classList.toggle('hidden', state.curveSrc !== 'custom');
    const exs = sp.def.curves || [];
    $('cv-example').innerHTML = '<option value="">' + (exs.length ? 'Examples…' : 'No stored examples') + '</option>' + exs.map((e, k) => '<option value="' + k + '">' + e.name + '</option>').join('');
    $('cv-example').disabled = !exs.length;
    $('cv-example').value = state.curveEx || '';
    tex(CV.symTex(sp.cnames[0]) + '(t) =', $('cv-lu'));
    if (sp.n === 2) tex(CV.symTex(sp.cnames[1]) + '(t) =', $('cv-lv'));
    $('cv-u').value = state.curveU; $('cv-v').value = state.curveV;
    $('cv-t0').value = state.curveT0; $('cv-t1').value = state.curveT1;
    $('cv-q').value = Math.round(state.curveQ * 1000);
    ['frenet', 'split', 'osc', 'plane'].forEach(k => { $('t-cv-' + k).checked = state['cv' + k[0].toUpperCase() + k.slice(1)]; });
  }

  /** Curve specification from the current settings (or {error}). */
  function curveSpec() {
    const sp = state.space, R = state.results || {};
    if (state.curveSrc === 'geo') {
      if (!R.geo) return { error: 'turn on “Geodesics from P” with a single geodesic' };
      return { type: 'geo', geo: R.geo };
    }
    if (state.curveSrc === 'c0' || state.curveSrc === 'c1') {
      const i = state.curveSrc === 'c0' ? 0 : 1;
      let range = sp.sampleRange(i);
      const [lo, hi] = sp.range(i);
      if (!(Number.isFinite(lo) && Number.isFinite(hi))) { const w = range[1] - range[0]; range = [Math.max(lo, state.point[i] - w / 2), Math.min(hi, state.point[i] + w / 2)]; }
      return { type: 'coord', i, P: state.point.slice(0, 2), range };
    }
    const t0 = CV.parseNum(state.curveT0), t1 = CV.parseNum(state.curveT1);
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) return { error: 't range: enter numbers (pi allowed)' };
    return { type: 'expr', u: state.curveU, v: state.curveV, t0, t1 };
  }

  function computeCurve(R) {
    const sp = state.space;
    if (!state.curveOn || sp.n !== 2) return;
    const spec = curveSpec();
    if (spec.error) { R.curve = { error: spec.error }; return; }
    const c = CV.curves.analyse(sp, spec, state.fast ? 200 : 500);
    R.curve = c;
    if (!c.error) R.curveAt = CV.curves.at(c, state.curveQ);
  }

  /** Move only the marker (no recomputation of the curve). */
  function setMarker(q) {
    state.curveQ = Math.max(0, Math.min(1, q));
    const R = state.results || {};
    if (R.curve && !R.curve.error) R.curveAt = CV.curves.at(R.curve, state.curveQ);
    $('cv-q').value = Math.round(state.curveQ * 1000);
    chart.request();
    if (state.view === '3d') embed.updateCurveMarker(state);
    drawCurvePlot();
    if (state.tab === 'experiments') renderPanelSoon();
  }

  function togglePlay(on) {
    state.playing = on === undefined ? !state.playing : on;
    $('cv-play').innerHTML = state.playing ? '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>';
    if (!state.playing) return;
    let last = performance.now();
    const tick = now => {
      if (!state.playing) return;
      const dq = (now - last) / 9000; last = now;
      let q = state.curveQ + dq;
      if (q > 1) q -= 1;
      setMarker(q);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  const CC = () => CV.CURVE_COL;
  function drawCurvePlot() {
    const box = $('curve-plot-box');
    const R = state.results || {};
    const c = R.curve;
    const show = state.curveOn && state.space.n === 2 && c && !c.error;
    box.classList.toggle('hidden', !show);
    if (!show) return;
    const cv = $('curve-plot'), ctx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 380, H = 132;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const emb = state.space.embedded;
    const series = emb
      ? [['κ', f => f.kappa, CC().K], ['κ(n)', f => f.kn, CC().kn], ['κ(g)', f => f.kg, CC().kg], ['τ', f => f.tau, CC().B]]
      : [['κ(g)', f => f.kgInt, CC().kg]];
    const fr = c.frames.filter(f => f.ok);
    // robust range: torsion spikes where κ → 0 would otherwise flatten everything else (clipped)
    const all = [];
    series.forEach(([, g]) => fr.forEach(f => { const v = g(f); if (Number.isFinite(v)) all.push(v); }));
    let lo = Math.min(0, CV.quantile(all, 0.03)), hi = Math.max(0, CV.quantile(all, 0.97));
    const curveMax = Math.max(...fr.map(f => Math.max(Math.abs(emb ? f.kappa : f.kgInt) || 0)));
    hi = Math.max(hi, Math.min(curveMax, 1e9)); if (emb) lo = Math.min(lo, -Math.min(curveMax, 1e9) * (all.some(v => v < 0) ? 1 : 0));
    const pad = 0.08 * ((hi - lo) || 1);
    lo -= pad; hi += pad;
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const L = c.length || 1;
    const X = s => 30 + (W - 36) * s / L, Y = v => 6 + (H - 22) * (1 - (v - lo) / (hi - lo));
    // axes
    ctx.strokeStyle = 'rgba(160,170,195,0.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(30, Y(0)); ctx.lineTo(W - 6, Y(0)); ctx.stroke();
    ctx.fillStyle = '#7d869b'; ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(plain(hi - pad, 2), 0, 12); ctx.fillText('0', 18, Y(0) + 3); ctx.fillText(plain(lo + pad, 2), 0, H - 18);
    ctx.fillText('s = 0', 30, H - 4); ctx.fillText(plain(L, 3), W - 40, H - 4);
    series.forEach(([, g, col], k) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.setLineDash(k === 3 ? [4, 3] : []);
      ctx.beginPath();
      let pen = false;
      fr.forEach(f => { let v = g(f); if (!Number.isFinite(v)) { pen = false; return; } v = Math.max(lo, Math.min(hi, v)); const x = X(f.s), y = Y(v); if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; } });
      ctx.stroke();
    });
    ctx.setLineDash([]);
    if (R.curveAt) {
      const x = X(R.curveAt.frame.s);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x, H - 16); ctx.stroke();
    }
    $('curve-plot-legend').innerHTML = series.map(([nm, , col]) => '<span style="--c:' + col + '">' + nm + '</span>').join('') + '<span style="--c:transparent">against arc length s</span>';
  }

  function buildLoopCard() {
    const sp = state.space;
    $('card-loop').classList.toggle('hidden', sp.n !== 2);
    $('t-loop').checked = state.loopOn;
    $('loop-body').classList.toggle('off', !state.loopOn);
    $('seg-loop').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === state.loopType));
    $('seg-loop').querySelector('[data-v=circle]').disabled = !(sp.coords[1] && sp.coords[1].periodic);
    $('seg-loop').querySelector('[data-v=circle]').textContent = CV.uniName(sp.cnames[1]) + '-circle';
    $('w-ha').classList.toggle('hidden', state.loopType !== 'rect');
    $('w-hb').classList.toggle('hidden', state.loopType !== 'rect');
    $('lbl-ha').textContent = 'half-width in ' + CV.uniName(sp.cnames[0]);
    $('lbl-hb').textContent = 'half-width in ' + CV.uniName(sp.cnames[1]);
    fields.ha.set(state.ha); fields.hb.set(state.hb);
  }

  function setView(v) {
    const sp = state.space;
    if (v === '3d' && !sp.embedded) v = '2d';
    state.view = v;
    $('seg-view').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    chart.setActive(v === '2d');
    embed.setActive(v === '3d');
    if (v === '3d') {
      embedDirty = false;
      embed.rebuild(state, !embed._built || embed._builtFor !== sp.id, false);
      embed._built = true; embed._builtFor = sp.id;
      embed.update(state);
    }
    $('hud-hint').innerHTML = v === '3d'
      ? 'drag to orbit · right-drag to pan · scroll to zoom · double-click the surface to move P'
      : 'Drag <b>P</b> or the yellow handle · double-click to move P · drag to pan · scroll to zoom';
    $('w-display').classList.toggle('hidden', v === '3d');
    renderLegend();
    renderBgLegend();
  }

  /* ========================================================= computation */
  let rafPending = false, fineTimer = null, embedDirty = false;
  function schedule(fast) {
    state.fast = !!fast;
    if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; compute(); }); }
    clearTimeout(fineTimer);
    if (fast) fineTimer = setTimeout(() => {
      state.fast = false;
      if (state.view === '3d' && embed._lastFast) embedDirty = true;
      compute();
      renderPanelSoon();
    }, 240);
  }

  function dirVector(frame, ang) { return frame[0].map((x, i) => Math.cos(ang) * x + Math.sin(ang) * frame[1][i]); }

  function compute() {
    const sp = state.space;
    const u = state.point;
    const R = {};
    state.handleVec = null; state.handleDrag = false;
    let status = '';
    const ok = sp.metric.gamma(u).ok;
    if (!ok) R.singular = true;
    if (state.geoOn && ok) {
      if (state.geoInit === 'dir') {
        const fr = CV.geo.planeFrame(sp, u, state.axes);
        if (!fr) R.geoError = 'The metric is not positive on the view plane at P – use “Components”.';
        else {
          const v = dirVector(fr, state.psi * DEG);
          if (state.geoMode === 'fan') {
            R.fan = CV.geo.fan(sp, u, state.axes, Math.max(3, Math.round(state.fanN)), state.T, { sub: state.fast ? 1 : 6, fast: state.fast });
          } else {
            state.handleVec = v; state.handleDrag = true;
            const W = state.transport ? [dirVector(fr, (state.psi + state.chi) * DEG)] : [];
            R.geo = CV.geo.geodesic(sp, u, v, state.T, W, { maxPts: state.fast ? 1500 : 4000, fast: state.fast, rtol: state.fast ? 1e-7 : 1e-9 });
          }
        }
      } else {
        const nv = CV.geo.normalise(sp, u, state.vcomp, state.norm, +state.solve);
        if (!nv.ok) status = nv.msg;
        else if (state.norm !== 'none') {
          const s = +state.solve;
          if (Math.abs(nv.v[s] - state.vcomp[s]) > 1e-12 * Math.max(1, Math.abs(nv.v[s]))) {
            state.vcomp[s] = nv.v[s];
            if (fields.vcomp[s]) fields.vcomp[s].set(nv.v[s]);
          }
        }
        state.handleVec = nv.v;
        R.geo = CV.geo.geodesic(sp, u, nv.v, state.T, [], { maxPts: state.fast ? 4000 : 20000, rtol: state.fast ? 1e-6 : 1e-9, fast: state.fast });
        R.geoV = nv.v;
        if (state.display === 'polar') R.peri = CV.geo.periapsis(R.geo.pts, state.axes[0], state.axes[1]);
      }
    }
    $('geo-status').innerHTML = status ? '<span class="warn">' + status + '</span>' : '';
    if (state.loopOn && sp.n === 2 && ok) {
      const fr = CV.geo.planeFrame(sp, u, [0, 1]);
      if (fr) {
        const W0 = dirVector(fr, state.chi * DEG);
        R.loop = CV.geo.holonomy(sp, u, { type: state.loopType, ha: state.ha, hb: state.hb }, W0, { fast: state.fast });
      } else R.loop = { error: 'the metric is not positive definite at P' };
    }
    state.results = R;
    computeCurve(R);
    $('cv-status').innerHTML = R.curve && R.curve.error ? '<span class="warn">' + R.curve.error + '</span>' : '';
    drawCurvePlot();
    if (state.tab === 'experiments') renderPanelSoon();
    chart.request();
    if (state.view === '3d') {
      if (embedDirty && sp.embedded) { embedDirty = false; embed.rebuild(state, false, state.fast); }
      embed.update(state);
    }
    updateHud();
  }

  /* ============================================================== HUDs */
  function updateHud() {
    const sp = state.space;
    const names = sp.cnames.map(CV.uniName).join(', ');
    let curv = '';
    if (sp.n === 2) {
      if (sp.metric.gamma(state.point).ok) curv = 'K = ' + plain(sp.curvatureFn('K').f(state.point), 4);
    } else {
      const r = sp.metric.at(state.point);
      if (r.ok) curv = 'R = ' + plain(r.scalar, 4);
    }
    $('hud-point').innerHTML = 'P(' + names + ') = (' + state.point.map(v => plain(v, 4)).join(', ') + ')' + (curv ? '<br>&nbsp;&nbsp;' + curv : '<br>&nbsp;&nbsp;<span class="warn">singular metric at P</span>');
  }

  function renderLegend() {
    const sp = state.space;
    const rows = ['<div class="title">' + sp.name + '</div>'];
    const row = (color, label, dash) => rows.push('<div class="row"><span class="sw' + (dash ? ' dash' : '') + '" style="background:' + color + ';color:' + color + '"></span>' + label + '</div>');
    if (state.geoOn) {
      if (state.geoInit === 'dir' && state.geoMode === 'fan') { row('#fbbf24', 'geodesics from P'); row('#22d3ee', 'geodesic circle (distance ρ)', true); } else row('#fbbf24', 'geodesic from P');
      if (state.geoInit === 'dir' && state.geoMode === 'single' && state.transport) row('#f472b6', 'parallel-transported vector');
    }
    if (state.loopOn && sp.n === 2) row('#a78bfa', 'loop and transported vector (start dashed white, end pink)');
    if (state.showTissot && state.view === '2d') row('rgba(125,211,252,0.8)', 'metric ellipses g(du,du) = ε²');
    if (state.showNormal && sp.embedded && state.view === '3d') row(CV.NORMAL_COL, 'unit normal N at P');
    if (state.curveOn && sp.n === 2) {
      row(CC().curve, 'the curve and its marker');
      if (sp.embedded && state.view === '3d') {
        if (state.cvFrenet) { row(CC().T, 'T = dr/ds'); row(CC().N, 'N (principal normal)'); row(CC().B, 'B = T × N'); }
        if (state.cvSplit) { row(CC().K, 'K = dT/ds = κN'); row(CC().kn, 'κ(n) n  (normal part)'); row(CC().kg, 'κ(g) u  (geodesic part)'); row(CC().n, 'n (surface normal), u = n × T', true); }
        if (state.cvOsc) row(CC().N, 'osculating circle, radius 1/κ', true);
      } else {
        row(CC().T, 'T (unit tangent, drawn in the chart)'); row(CC().kg, 'κ(g) u (geodesic curvature vector)'); row(CC().u, 'u = n × T', true);
      }
    }
    $('legend').innerHTML = rows.join('');
  }

  let bgInfo = null, embedInfo = null;
  function renderBgLegend() {
    const L = $('bg-legend');
    const p3 = v => plain(v, 3);
    let html = '';
    if (state.view === '3d') {
      if (embedInfo) html = '<div class="lg-t">Surface colour: ' + texStr('K') + '</div><div class="bar" style="background:' + CV.curvCSS() + '"></div>' +
        '<div class="ticks"><span>' + (embedInfo.scale ? '≤ −' + p3(embedInfo.scale) : '') + '</span><span>0</span><span>' + (embedInfo.scale ? '≥ ' + p3(embedInfo.scale) : '') + '</span></div>';
    } else if (bgInfo && bgInfo.mode !== 'none') {
      const name = bgInfo.mode === 'K' ? 'K' : bgInfo.mode === 'scalar' ? 'R' : 'R_{abcd}R^{abcd}';
      if (!(bgInfo.scale > 0)) html = '<div class="lg-t">' + texStr(name) + ' background</div><div class="ticks"><span>= 0 in the whole view</span></div>';
      else if (bgInfo.mode === 'kretschmann') {
        html = '<div class="lg-t">' + texStr(name) + ' background (log scale)</div><div class="bar" style="background:' + CV.seqCSS() + '"></div><div class="ticks"><span>≤ ' + p3(bgInfo.klo) + '</span><span>≥ ' + p3(bgInfo.khi) + '</span></div>';
      } else {
        html = '<div class="lg-t">' + texStr(name) + ' background</div><div class="bar" style="background:' + CV.curvCSS() + '"></div>' +
          '<div class="ticks"><span>≤ −' + p3(bgInfo.scale) + '</span><span>0</span><span>≥ ' + p3(bgInfo.scale) + '</span></div>';
      }
    }
    L.innerHTML = html;
    L.classList.toggle('hidden', !html);
  }

  /* ========================================================= tensor panel */
  let panelToken = 0, panelTimer = null;
  function renderPanelSoon() { clearTimeout(panelTimer); panelTimer = setTimeout(renderPanel, 150); }
  const matTeX = rows => '\\begin{pmatrix}' + rows.map(r => r.join(' & ')).join(' \\\\[3pt] ') + '\\end{pmatrix}';
  const symTeX = node => (CV.isZeroNode(node) ? '0' : CV.tex(node).replace(/\\frac/g, '\\dfrac'));
  const block = (title, cap, mathHtml, cls) =>
    '<section class="tblock' + (cls ? ' ' + cls : '') + '"><h3>' + title + '</h3>' + (cap ? '<p class="cap">' + cap + '</p>' : '') +
    '<div class="math">' + mathHtml + '</div></section>';
  function showProgress(on, frac, label) {
    $('sym-progress').classList.toggle('hidden', !on);
    if (on) {
      $('sym-progress').querySelector('i').style.width = Math.round((frac || 0) * 100) + '%';
      $('sym-progress-label').textContent = label || 'Computing symbolic form…';
    }
  }

  async function renderPanel() {
    const token = ++panelToken;
    const sp = state.space;
    const body = $('tensor-body');
    if (state.tab === 'experiments') { showProgress(false); body.innerHTML = experimentsHtml(); fitMath(body); return; }
    const alg = state.mode === 'alg';
    const need = state.tab === 'metric' ? 'basic' : state.tab === 'curvature' ? 'curvature' : 'christoffel';
    const wantForms = state.tab === 'metric' && sp.embedded;
    let sym = null, basic = null, fsym = null;
    if (alg) {
      const S = sp._sym || {};
      const cached = S[need] && S[need].__done && S.basic && S.basic.__done && (!wantForms || (S.forms && S.forms.__done));
      if (!cached) { showProgress(true, 0); if (body.dataset.sp !== sp.id) body.innerHTML = ''; }
      try {
        basic = await sp.symbolic('basic', fr => { if (token === panelToken && need === 'basic') showProgress(true, fr, 'metric'); });
        sym = need === 'basic' ? basic : await sp.symbolic(need, (fr, l) => { if (token === panelToken) showProgress(true, fr, l); });
        if (wantForms) {
          try { fsym = await sp.symbolic('forms', (fr, l) => { if (token === panelToken) showProgress(true, fr, l); }); } catch (e) { console.error(e); fsym = null; }
        }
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
    body.dataset.sp = sp.id;
    const n = sp.n, ct = sp.cnames.map(CV.symTex);
    const u = state.point;
    const num = sp.metric.at(u, { kretschmann: true });
    const order = '(' + ct.join(',\\,') + ')';
    const numMat = M => matTeX(M.map(r => r.map(v => fmt(Math.abs(v) < 1e-12 ? 0 : v))));
    const ptCap = alg ? 'Exact expressions (parameters kept symbolic).' : 'Values at P = (' + u.map(v => plain(v, 4)).join(', ') + ').';
    let html = '';
    if (!alg && !num.ok) {
      body.innerHTML = block('Singular metric at P', 'det g = 0 or not finite here – move P.', '', 'err');
      return;
    }
    if (state.tab === 'metric') {
      // 2D: the metric tensor is the first fundamental form (a_αβ = g_ij always) – shown once, as that form
      const F = n === 2 ? formsHtml(alg, sym, fsym, ct) : null;
      if (F) html += F.first;
      else html += block('Metric tensor', 'g<sub>ij</sub> = g(∂<sub>i</sub>, ∂<sub>j</sub>), rows and columns ordered ' + texStr(order) + '. ' +
        (sp.embedded ? 'Induced by the embedding: g<sub>ij</sub> = E<sub>i</sub>·E<sub>j</sub>. ' : 'Given directly – no surrounding space is needed. ') + ptCap,
        texStr('g_{ij} = ' + (alg ? matTeX(sym.g.map(r => r.map(symTeX))) : numMat(num.g)), true) +
        texStr((alg ? CV.lineElementTeX(sp, sym.g) : 'ds^2\\big|_P = ' + lineNum(num.g, ct)), true));
      html += block('Conjugate metric tensor', 'g<sup>ij</sup>: g<sup>ij</sup>g<sub>jk</sub> = δ<sup>i</sup><sub>k</sub>.',
        texStr('g^{ij} = ' + (alg ? matTeX(sym.gi.map(r => r.map(symTeX))) : numMat(num.gi)), true) +
        (F ? '' : texStr('g = \\det(g_{ij}) = ' + (alg ? symTeX(sym.det) : fmt(num.det)), true)));
      const sg = sp.signature(u);
      html += block('Signature at P', sg.neg ? 'Indefinite metric: g(v, v) can be positive (timelike in the book’s convention), zero (null, light) or negative (spacelike). Geodesics need explicit initial velocities (“Components”).' :
        'Positive definite (Riemannian): lengths and angles as on a surface.',
        texStr('\\text{eigenvalues of } g_{ij}:\\ ' + sg.ev.map(v => fmt(v, 3)).join(',\\;') + '\\quad(' + '+'.repeat(sg.pos) + '-'.repeat(sg.neg) + ')', true));
      if (F) html += F.rest;
    } else if (state.tab === 'christoffel') {
      let mats = '', allZero = true;
      for (let k = 0; k < n; k++) {
        const M = alg ? sym.Gamma[k].map(r => r.map(symTeX)) : num.Gamma[k].map(r => r.map(v => fmt(Math.abs(v) < 1e-12 ? 0 : v)));
        if (M.some(r => r.some(v => v !== '0'))) allZero = false;
        mats += texStr('\\Gamma^{' + ct[k] + '}_{ij} = ' + matTeX(M), true);
      }
      html += block('Christoffel symbols of the second kind', 'Γ<sup>k</sup><sub>ij</sub> = g<sup>kl</sup>[ij, l] = ½ g<sup>kl</sup>(∂<sub>i</sub>g<sub>jl</sub> + ∂<sub>j</sub>g<sub>il</sub> − ∂<sub>l</sub>g<sub>ij</sub>) – computed from the metric only. Rows i, columns j, ordered ' + texStr(order) + '. ' + ptCap, mats);
      if (allZero) html += block('All symbols vanish', 'Cartesian-like coordinates: geodesics are straight lines u<sup>k</sup> = a<sup>k</sup>s + b<sup>k</sup>.', '');
    } else if (state.tab === 'curvature') {
      html += curvatureHtml(alg, sym, num, ct);
    } else if (state.tab === 'geodesic') {
      html += geodesicEqHtml(alg, sym, num, ct);
    }
    if (token !== panelToken) return;
    body.innerHTML = html;
    fitMath(body);
  }

  /** Both fundamental forms of a 2D space: I always (it is g), II only for an embedded surface. */
  function formsHtml(alg, sym, fsym, ct) {
    const sp = state.space, u = state.point;
    const du = ['d' + ct[0], 'd' + ct[1]];
    const vecT = a => '\\left(' + a.join(',\\;') + '\\right)';
    const numMat = M => matTeX(M.map(r => r.map(v => fmt(Math.abs(v) < 1e-12 ? 0 : v))));
    // quadratic form c11 (du¹)² + 2 c12 du¹du² + c22 (du²)², symbolic (nodes) or numeric
    const quad = (M, isSym, name) => {
      const t = [];
      for (let p = 0; p < 2; p++) for (let q = p; q < 2; q++) {
        let c;
        if (isSym) {
          const nd = M[p][q];
          if (CV.isZeroNode(nd)) continue;
          const st = symTeX(nd);
          const one = nd.type === 'ConstantNode' && nd.value === 1;
          const needPar = /[+-]/.test(st.replace(/^-/, '')) && !/^\\dfrac/.test(st);
          c = (p !== q ? '2' : '') + (one ? '' : (needPar ? '\\left(' + st + '\\right)' : st));
        } else {
          const v = M[p][q] * (p === q ? 1 : 2);
          if (Math.abs(v) < 1e-12) continue;
          c = fmt(v);
        }
        t.push(c + '\\,' + (p === q ? '(' + du[p] + ')^2' : du[0] + '\\,' + du[1]));
      }
      return name + ' = ' + (t.length ? t.join(' + ').replace(/\+ -/g, '- ') : '0');
    };
    const f = sp.embedded ? sp.forms(u) : null;
    const num = alg ? null : sp.metric.at(u);
    const aM = alg ? sym.g : num.g;
    const first = block('Metric tensor = first fundamental form',
      'g<sub>ij</sub> = g(∂<sub>i</sub>, ∂<sub>j</sub>) = a<sub>αβ</sub>, rows and columns ordered ' + texStr('(' + ct.join(',\\,') + ')') + '. On a 2D space the metric tensor <i>is</i> the first fundamental form I = a<sub>αβ</sub> du<sup>α</sup>du<sup>β</sup> = ds² – lengths, angles and areas on the surface. ' +
      (sp.embedded ? 'Induced by the embedding: a<sub>αβ</sub> = E<sub>α</sub>·E<sub>β</sub>, E<sub>α</sub> = ∂r/∂u<sup>α</sup>. ' : 'Given directly – no surrounding space is needed. ') +
      (alg ? 'Exact expressions (parameters kept symbolic).' : 'Values at P = (' + u.map(v => plain(v, 4)).join(', ') + ').'),
      texStr('g_{ij} = a_{\\alpha\\beta} = ' + (alg ? matTeX(aM.map(r => r.map(symTeX))) : numMat(aM)), true) +
      texStr('ds^2' + (alg ? '' : '\\big|_P') + ' = ' + quad(aM, alg, '\\mathrm{I}'), true) +
      texStr('g = a = \\det(a_{\\alpha\\beta}) = ' + (alg ? symTeX(sym.det) : fmt(num.det)), true));
    let html = '';
    const out = () => ({ first, rest: html });
    if (!sp.embedded) {
      html += block('Second fundamental form', 'Not defined: b<sub>αβ</sub> = N·∂²r/∂u<sup>α</sup>∂u<sup>β</sup> needs a surrounding space and a normal N. This space is given by its metric only – define it by an embedding r(u, v) (editor) to get II, the normal and the mean curvature.', '');
      return out();
    }
    if (!f || !f.ok) { html += block('Second fundamental form', 'No tangent plane at P (E₁ × E₂ = 0) – move P.', '', 'err'); return out(); }
    const symOK = alg && fsym;
    const N = symOK ? vecT(fsym.N.map(symTeX)) : vecT(f.N.map(v => fmt(v)));
    html += block('Unit normal', 'N = (E<sub>1</sub> × E<sub>2</sub>)/|E<sub>1</sub> × E<sub>2</sub>| = (E<sub>1</sub> × E<sub>2</sub>)/√a. Its orientation fixes the sign of b<sub>αβ</sub> and H (not of K).' + (alg && !fsym ? ' Symbolic form unavailable – values at P.' : ''),
      texStr('\\mathbf N = ' + N, true));
    const bM = symOK ? fsym.b : f.b;
    html += block('Second fundamental form',
      'II = b<sub>αβ</sub> du<sup>α</sup>du<sup>β</sup>, b<sub>αβ</sub> = N·∂²r/∂u<sup>α</sup>∂u<sup>β</sup> = −E<sub>α</sub>·∂N/∂u<sup>β</sup> – how fast the surface bends away from its tangent plane. The normal curvature in a direction du is κ<sub>(n)</sub> = II/I.' + (symOK ? ' Exact.' : ' At P.'),
      texStr('b_{\\alpha\\beta} = ' + (symOK ? matTeX(bM.map(r => r.map(symTeX))) : numMat(bM)), true) +
      texStr(quad(bM, !!symOK, '\\mathrm{II}'), true));
    let cur = '';
    if (symOK) {
      cur += texStr('K = \\frac{b}{a} = \\frac{b_{11}b_{22}-b_{12}^2}{a} = ' + symTeX(fsym.K), true);
      cur += texStr('H = \\tfrac12\\,a^{\\alpha\\beta}b_{\\alpha\\beta} = ' + symTeX(fsym.H), true);
    }
    const Kint = sp.metric.gaussK(u);
    cur += texStr('\\text{at } P:\\; K = ' + fmt(f.K) + ',\\; H = ' + fmt(f.H) + ',\\; \\kappa_1 = ' + fmt(f.k1) + ',\\; \\kappa_2 = ' + fmt(f.k2), true);
    cur += texStr('\\frac{R_{1212}}{a}\\Big|_P = ' + fmt(Kint) + '\\quad(\\text{from } a_{\\alpha\\beta}\\text{ only})', true);
    html += block('Curvatures from the two forms',
      'K = b/a and H = ½a<sup>αβ</sup>b<sub>αβ</sub>; κ<sub>1,2</sub> = H ± √(H² − K) are the principal curvatures. Theorema Egregium: K from the second form equals R<sub>1212</sub>/a computed from the first form alone (Curvature tab).', cur);
    return out();
  }

  function lineNum(g, ct) {
    const t = [];
    for (let i = 0; i < g.length; i++) for (let j = i; j < g.length; j++) {
      const v = g[i][j] * (i === j ? 1 : 2);
      if (Math.abs(v) < 1e-12) continue;
      t.push(fmt(v) + '\\,' + (i === j ? '(d' + ct[i] + ')^2' : 'd' + ct[i] + '\\,d' + ct[j]));
    }
    return t.length ? t.join(' + ').replace(/\+ -/g, '- ') : '0';
  }

  function curvatureHtml(alg, sym, num, ct) {
    const sp = state.space, n = sp.n;
    let html = '';
    const nInd = n * n * (n * n - 1) / 12;
    const idxT = ([h, i, j, k]) => 'R_{' + [h, i, j, k].map(x => '{' + ct[x] + '}').join('') + '}';
    const comps = alg ? sym.Rlow.map(c => ({ idx: c.idx, s: CV.isZeroNode(c.node) ? null : symTeX(c.node) }))
      : num.Rlow.map(c => ({ idx: c.idx, s: Math.abs(c.v) < 1e-11 ? null : fmt(c.v) }));
    const nz = comps.filter(c => c.s !== null);
    let list = nz.map(c => texStr(idxT(c.idx) + ' = ' + c.s, true)).join('');
    if (!nz.length) list = texStr('R_{ijkl} = 0\\quad\\text{(all components)}', true);
    html += block('Riemann–Christoffel tensor', 'R<sup>σ</sup><sub>ijk</sub> = ∂<sub>j</sub>Γ<sup>σ</sup><sub>ik</sub> − ∂<sub>k</sub>Γ<sup>σ</sup><sub>ij</sub> + Γ<sup>m</sup><sub>ik</sub>Γ<sup>σ</sup><sub>mj</sub> − Γ<sup>m</sup><sub>ij</sub>Γ<sup>σ</sup><sub>mk</sub> (1.4.33), R<sub>hijk</sub> = g<sub>hσ</sub>R<sup>σ</sup><sub>ijk</sub>. ' +
      'Skew in (h,i) and in (j,k), symmetric under pair exchange' + (n === 4 ? ' (21 combinations) and obeying the Bianchi identity R<sub>1234</sub> + R<sub>1342</sub> + R<sub>1423</sub> = 0' : '') + ': in ' + n + 'D there are n²(n²−1)/12 = ' + nInd + ' independent components. Listed: the non-zero ones of R<sub>ab cd</sub> with a&lt;b, c&lt;d, (ab) ≤ (cd). ' + (alg ? 'Exact.' : 'At P.'), '<div class="comp-list">' + list + '</div>');
    if (n === 2) {
      const K = alg ? symTeX(sym.K) : fmt(num.K);
      html += block('Gaussian curvature', 'K = R<sub>1212</sub>/g (1.5.110) – an invariant of the metric alone (Theorema Egregium). K &gt; 0: geodesics converge, circles are shorter than 2πr; K &lt; 0: they diverge.',
        texStr('K = \\frac{' + idxT([0, 1, 0, 1]) + '}{g} = ' + K, true));
    }
    const ric = alg ? matTeX(sym.ricci.map(r => r.map(symTeX))) : matTeX(num.ricci.map(r => r.map(v => fmt(Math.abs(v) < 1e-11 ? 0 : v))));
    const sc = alg ? symTeX(sym.scalar) : fmt(num.scalar);
    const ein = alg ? matTeX(sym.einstein.map(r => r.map(symTeX))) : matTeX(num.einstein.map(r => r.map(v => fmt(Math.abs(v) < 1e-11 ? 0 : v))));
    html += block('Ricci tensor, scalar curvature, Einstein tensor',
      'Book convention (Exercise 1.5-23): R<sub>ij</sub> = R<sup>s</sup><sub>ijs</sub>, R = g<sup>ij</sup>R<sub>ij</sub>, G<sub>ij</sub> = R<sub>ij</sub> − ½g<sub>ij</sub>R. Many relativity texts contract R<sup>s</sup><sub>isj</sub> instead, which flips the sign of R<sub>ij</sub> and R. ' +
      (n === 2 ? 'In 2D R<sub>ij</sub> = −K g<sub>ij</sub> and R = −2K here (Exercise 1.5-24/25). ' : '') +
      (n === 4 ? 'Vacuum (Schwarzschild): R<sub>ij</sub> = 0 although R<sub>ijkl</sub> ≠ 0 – the book’s field equations G<sub>ij</sub> = 0 (1.5.158–163).' : ''),
      texStr('R_{ij} = ' + ric, true) + texStr('R = ' + sc, true) + texStr('G_{ij} = ' + ein, true));
    if (!alg && n > 2) html += block('Kretschmann scalar', 'R<sub>abcd</sub>R<sup>abcd</sup> – independent of the sign conventions; it does not vanish when only the Ricci tensor does (Schwarzschild: 12 r<sub>s</sub>²/r⁶, finite at r = r<sub>s</sub>, so that horizon is only a coordinate singularity).',
      texStr('R_{abcd}R^{abcd} = ' + fmt(num.kretschmann), true));
    return html;
  }

  function geodesicEqHtml(alg, sym, num, ct) {
    const sp = state.space, n = sp.n;
    const G = alg ? sym.Gamma : num.Gamma;
    const isZero = v => (alg ? CV.isZeroNode(v) : Math.abs(v) < 1e-12);
    const coefT = (v, two) => {
      if (alg) {
        if (two) v = CV.simplifyVerified(math.parse('2*(' + v.toString() + ')'), { names: sp.names, samples: sp._samples(5, 31) });
        two = false;
        const s = symTeX(v);
        const one = v.type === 'ConstantNode' && v.value === 1;
        const par = /[+-]/.test(s.replace(/^-/, '')) && !/^\\dfrac/.test(s);
        return (two ? '2' : '') + (one ? '' : par ? '\\left(' + s + '\\right)' : s);
      }
      return fmt(two ? 2 * v : v);
    };
    const dot = i => '\\dot ' + ct[i];
    let eqs = '';
    for (let k = 0; k < n; k++) {
      const t = [];
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
        const v = G[k][i][j];
        if (isZero(v)) continue;
        t.push(coefT(v, i !== j) + '\\,' + (i === j ? dot(i) + '^2' : dot(i) + dot(j)));
      }
      eqs += texStr(('\\ddot ' + ct[k] + (t.length ? ' + ' + t.join(' + ') : '') + ' = 0').replace(/\+ -/g, '- '), true);
    }
    let html = block('Geodesic equations', 'd²u<sup>k</sup>/ds² + Γ<sup>k</sup><sub>ij</sub> (du<sup>i</sup>/ds)(du<sup>j</sup>/ds) = 0 (dots: d/ds, or d/dτ for an affine parameter). They are what the view integrates (adaptive Runge–Kutta 5(4)). ' + (alg ? 'Exact.' : 'Coefficients at P.'), eqs);
    // cyclic coordinates -> conserved momenta
    const cyc = cyclicCoords(sp);
    if (cyc.length) {
      const items = cyc.map(k => texStr('p_{' + ct[k] + '} = g_{{' + ct[k] + '}j}\\,\\dot u^{j} = \\text{const}', true)).join('');
      html += block('First integrals', 'The metric does not depend on ' + cyc.map(k => texStr(ct[k])).join(', ') + ', so the conjugate momenta are conserved along every geodesic (and g(u̇, u̇) itself always is). For Schwarzschild these are the energy (t) and the angular momentum (φ). Their values along the current geodesic are in the Measurements tab.', items);
    }
    return html;
  }

  function cyclicCoords(sp) {
    if (sp._cyc) return sp._cyc;
    const S = sp._samples(5, 77);
    const out = [];
    for (let k = 0; k < sp.n; k++) {
      let zero = true;
      for (const V of S) {
        const saved = sp.metric.pvals;
        sp.metric.setParams(V.slice(sp.n));
        const f = sp.metric.gamma(V.slice(0, sp.n));
        sp.metric.setParams(saved);
        if (!f.ok) continue;
        let mx = 0, sc = 0;
        f.g.forEach(r => r.forEach(v => { sc = Math.max(sc, Math.abs(v)); }));
        f.dg[k].forEach(r => r.forEach(v => { mx = Math.max(mx, Math.abs(v)); }));
        if (mx > 1e-12 * Math.max(1, sc)) { zero = false; break; }
      }
      if (zero) out.push(k);
    }
    sp._cyc = out;
    return out;
  }

  function experimentsHtml() {
    const sp = state.space, R = state.results || {};
    const ct = sp.cnames.map(CV.symTex);
    let html = '';
    // rows: [label (TeX), value (TeX)] – typeset like the other tabs
    const kv = rows => '<div class="res-grid tex">' + rows.map(([k, v]) => '<span class="k">' + texStr(k) + '</span><span class="v">' + texStr(v) + '</span>').join('') + '</div>';
    const n = (v, d) => (Number.isFinite(v) ? fmt(Math.abs(v) < 1e-14 ? 0 : v, d || 6) : '\\text{–}');
    const vec = (a, d) => (a ? '\\left(' + a.map(x => n(x, d || 4)).join(',\\;') + '\\right)' : '\\text{–}');
    const T = s => '\\text{' + s + '}';
    const arrow = (a, b, d) => n(a, d) + '\\;\\to\\;' + n(b, d);
    const at = sp.metric.at(state.point, { kretschmann: sp.n > 2 });
    if (at.ok) {
      const rows = [['P', vec(state.point, 5)]];
      if (sp.n === 2) rows.push(['K(P)', n(at.K)]);
      else { rows.push(['R(P)', n(at.scalar)]); rows.push(['R_{abcd}R^{abcd}(P)', n(at.kretschmann)]); }
      html += block('At P', '', kv(rows));
    }
    if (R.geoError) html += block('Geodesic', '', '<p class="cap warn-line">' + R.geoError + '</p>');
    if (R.geo) {
      const g = R.geo, last = g.pts[g.pts.length - 1];
      const reason = { done: 'reached the end of the parameter range', domain: 'stopped: left the coordinate domain or hit a singularity of the chart', steps: 'stopped: too many steps (shorten it)', stiff: 'stopped: the step size collapsed – the metric degenerates or the chart is singular there' }[g.reason] || g.reason;
      const rows = [['\\tau_{\\text{end}}\\,/\\,\\tau_{\\max}', n(last.t, 5) + '\\,/\\,' + n(state.T, 5)], ['u^i_{\\text{end}}', vec(last.u, 5)],
        ['g_{ij}\\dot u^i\\dot u^j\\ \\ (\\text{start}\\to\\text{end})', arrow(g.norm0, g.norm1, 8)], [T('steps'), String(g.pts.length)]];
      cyclicCoords(sp).forEach(k => {
        const p = pt => { const f = sp.metric.gamma(pt.u); let s = 0; for (let j = 0; j < sp.n; j++) s += f.g[k][j] * pt.v[j]; return s; };
        rows.push(['p_{' + ct[k] + '} = g_{{' + ct[k] + '}j}\\dot u^j', arrow(p(g.pts[0]), p(last), 8)]);
      });
      if (sp.n === 2 && g.pts[0].W && g.pts[0].W.length) {
        const a0 = sp.metric.angle2(g.pts[0].u, g.pts[0].v, g.pts[0].W[0]), a1 = sp.metric.angle2(last.u, last.v, last.W[0]);
        rows.push(['\\angle(\\dot u, W)', n(a0 / DEG, 6) + '^\\circ\\;\\to\\;' + n(a1 / DEG, 6) + '^\\circ']);
      }
      html += block('Geodesic', reason + '. A geodesic keeps g(u̇, u̇) constant; along it the tangent is itself parallel-transported, so a transported vector keeps its angle to the geodesic.', kv(rows));
    }
    if (R.fan) {
      const f = R.fan;
      const rows = [['\\rho', n(state.T, 5)], [T('geodesics'), f.geos.length + (f.complete ? '' : '\\ \\text{(some stopped at the chart boundary)}')]];
      if (f.complete) {
        rows.push(['C', n(f.C)], ['C/2\\pi\\rho', n(f.ratio)]);
        if (Number.isFinite(f.K)) rows.push(['1 - K\\rho^2/6', n(f.expected)]);
      }
      html += block('Geodesic circle', 'The endpoints of all geodesics of length ρ from P form a geodesic circle. On a flat surface C = 2πρ; Bertrand–Diguet–Puiseux: C = 2πρ(1 − Kρ²/6 + …), so K = (3/π) lim (2πρ − C)/ρ³. For constant K: C/2πρ = sin(√K ρ)/(√K ρ) or sinh(√−K ρ)/(√−K ρ). (Measured along the endpoint curve, so near chart singularities such as poles it is less accurate.)', kv(rows));
    }
    if (R.peri) {
      const p = R.peri;
      const rows = [[T('periapses'), String(p.mins.length)], ['r_{\\min},\\ r_{\\max}', n(p.rmin) + ',\\ ' + n(p.rmax)],
        ['a,\\ e', n(p.a, 5) + ',\\ ' + n(p.e, 4)], ['\\Delta\\varphi - 2\\pi\\ \\ \\text{(measured)}', n(p.advance) + '\\ \\text{rad} = ' + n(p.advance / DEG, 5) + '^\\circ']];
      const rsK = sp.pnames.indexOf('rs');
      if (rsK >= 0) {
        const rs = sp.pvals[rsK], pl = p.a * (1 - p.e * p.e);
        rows.push(['2\\pi\\left[(1 - 3r_s/p)^{-1/2} - 1\\right]', n(2 * Math.PI * (1 / Math.sqrt(1 - 3 * rs / pl) - 1)) + '\\ \\text{rad}']);
        rows.push(['3\\pi r_s/p\\ \\ \\text{(weak field)}', n(3 * Math.PI * rs / pl) + '\\ \\text{rad}']);
      }
      html += block('Orbit: perihelion advance', 'Successive minima of the radius coordinate and the angle they advance by, beyond a full turn. In Newtonian gravity bound orbits close (advance 0); in the Schwarzschild metric they precess. p = a(1 − e²) is the semi-latus rectum; for Mercury the weak-field value gives the famous 43″ per century.', kv(rows));
    }
    if (R.curve) {
      const c = R.curve;
      if (c.error) html += block('Curve on the surface', '', '<p class="cap warn-line">' + c.error + '</p>');
      else if (R.curveAt) {
        const f = R.curveAt.frame;
        const rows = [['s\\,/\\,L', n(f.s, 5) + '\\,/\\,' + n(c.length, 5)], ['u^\\alpha', vec(f.u, 5)]];
        if (sp.embedded && f.T) {
          rows.push(['\\mathbf T = d\\mathbf r/ds', vec(f.T)], ['\\mathbf K = d\\mathbf T/ds', vec(f.K)],
            ['\\kappa = |\\mathbf K|', n(f.kappa) + (f.kappa > 1e-9 ? '\\quad (1/\\kappa = ' + n(1 / f.kappa, 5) + ')' : '')],
            ['\\mathbf N = \\mathbf K/\\kappa', vec(f.N)], ['\\mathbf B = \\mathbf T\\times\\mathbf N', vec(f.B)], ['\\tau', n(f.tau)],
            ['\\mathbf n', vec(f.n)], ['\\mathbf u = \\mathbf n\\times\\mathbf T', vec(f.uS)],
            ['\\kappa_{(n)} = \\mathbf K\\cdot\\mathbf n', n(f.kn)],
            ['\\kappa_{(n)} = \\dfrac{b_{\\alpha\\beta}\\,\\dot u^\\alpha\\dot u^\\beta}{a_{\\alpha\\beta}\\,\\dot u^\\alpha\\dot u^\\beta}', n(f.knForm)],
            ['\\kappa_{(g)} = (\\mathbf T\\times\\mathbf K)\\cdot\\mathbf n', n(f.kg)], ['\\kappa_{(g)}\\ \\text{from } a_{\\alpha\\beta}\\text{ only (1.5.48)}', n(f.kgInt)],
            ['\\kappa_{(n)}^2 + \\kappa_{(g)}^2 - \\kappa^2', n(f.kn * f.kn + f.kg * f.kg - f.kappa * f.kappa, 2)]);
          if (R.curveAt.frenet) {
            const [a, b, d] = R.curveAt.frenet;
            rows.push(['\\left|\\tfrac{d\\mathbf T}{ds} - \\kappa\\mathbf N\\right|', n(a, 2)], ['\\left|\\tfrac{d\\mathbf N}{ds} - \\tau\\mathbf B + \\kappa\\mathbf T\\right|', n(b, 2)], ['\\left|\\tfrac{d\\mathbf B}{ds} + \\tau\\mathbf N\\right|', n(d, 2)]);
          }
        } else {
          rows.push(['T^\\alpha', vec(f.Tc, 5)], ['u^\\alpha\\ \\ (\\mathbf u = \\mathbf n\\times\\mathbf T)', vec(f.uc, 5)], ['\\kappa_{(g)}\\ \\text{(metric only)}', n(f.kgInt)]);
        }
        html += block('Curve on the surface at the marker',
          'T = dr/ds is a unit vector, so K = dT/ds is perpendicular to it (1.5.3); κ = |K| and N = K/κ, B = T × N give the Frenet–Serret formulas dT/ds = κN, dN/ds = τB − κT, dB/ds = −τN (1.5.13; residuals by finite differences). K lies in the plane of the surface normal n and u = n × T: K = κ<sub>(n)</sub>n + κ<sub>(g)</sub>u (1.5.23). κ<sub>(n)</sub> also equals II/I, a property of the surface and the direction only (Meusnier); κ<sub>(g)</sub> needs only the metric – it is the curvature an inhabitant of the surface measures, and it vanishes exactly on geodesics.' +
          (sp.embedded ? '' : ' This space has no embedding: κ, τ and κ<sub>(n)</sub> do not exist, κ<sub>(g)</sub> does.'), kv(rows));
      }
    }
    if (R.loop) {
      const L = R.loop;
      if (L.error) html += block('Holonomy', '', '<p class="cap warn-line">' + L.error + '</p>');
      else {
        const pos = L.angle < 0 ? L.angle + 2 * Math.PI : L.angle;
        const ang = v => n(v) + '\\ \\text{rad} = ' + n(v / DEG, 6) + '^\\circ';
        const rows = [['\\Delta\\theta_{W}\\in(-\\pi,\\pi]', ang(L.angle)], ['\\Delta\\theta_{W}\\in[0,2\\pi)', ang(pos)], ['|W|\\ \\text{drift}', n(L.lenDrift, 2)]];
        L.regions.forEach(r => {
          const v = r.sign * r.value;
          rows.push(['\\iint_{' + r.tex + '} K\\,dA', n(r.value) + (r.sign < 0 ? '\\ \\ \\text{(clockwise: } -' + n(r.value, 4) + ')' : '')]);
          rows.push(['\\quad\\text{reduced to } (-\\pi,\\pi]', n(CV.geo.wrapPi(v))]);
        });
        html += block('Holonomy around the loop', 'Gauss–Bonnet for parallel transport: around a loop that bounds a disc D, counter-clockwise in (' + sp.cnames.map(CV.uniName).join(', ') + '), the vector turns by ∫∫<sub>D</sub>K dA (mod 2π). For a ' + CV.uniName(sp.cnames[1]) + '-circle the region is a band reaching a coordinate boundary: if that boundary is a single point (a pole, the apex of a cone) the formula holds with the curvature concentrated there – the cone has K = 0 everywhere else, yet the vector turns. On a torus, a loop around the hole bounds no disc at all.', kv(rows));
      }
    }
    if (!html) html = block('No experiment running', 'Turn on geodesics or a loop in the left panel.', '');
    return html;
  }

  function fitMath(root) {
    root.querySelectorAll('.tblock .math').forEach(m => {
      m.style.fontSize = '';
      const w = m.clientWidth, sw = m.scrollWidth;
      if (sw > w * 1.01 && w > 0) m.style.fontSize = Math.max(0.6, (w / sw) * 0.98).toFixed(3) + 'em';
    });
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 3200);
  }

  /* ============================================================ controls */
  function bindControls() {
    $('sp-select').addEventListener('change', e => selectSpace(e.target.value));
    const segBind = (id, fn) => $(id).addEventListener('click', e => {
      const b = e.target.closest('button[data-v]');
      if (!b || b.disabled) return;
      $(id).querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      fn(b.dataset.v);
    });
    const tog = (id, fn) => $(id).addEventListener('change', e => fn(e.target.checked));
    segBind('seg-view', v => setView(v));
    segBind('seg-display', v => { state.display = v; chart.resetView(state); schedule(); });
    const axChange = () => {
      let a = +$('ax-a').value, b = +$('ax-b').value;
      if (a === b) { b = (a + 1) % state.space.n; $('ax-b').value = b; }
      state.axes = [a, b];
      updateAxesHint();
      chart.resetView(state);
      schedule(); renderPanelSoon();
    };
    $('ax-a').addEventListener('change', axChange);
    $('ax-b').addEventListener('change', axChange);
    $('bg-select').addEventListener('change', e => { state.bg = e.target.value; chart.request(); });
    tog('t-grid', v => { state.showGrid = v; chart.request(); });
    tog('t-tissot', v => { state.showTissot = v; chart.request(); renderLegend(); });
    // the normal exists only in R³: turning it on from the chart switches to the 3D view
    tog('t-normal', v => { state.showNormal = v; if (v && state.view !== '3d') setView('3d'); else if (state.view === '3d') embed.update(state); renderLegend(); });
    $('btn-reset-view').addEventListener('click', () => { chart.resetView(state); if (state.view === '3d') embed.rebuild(state, true); });
    $('btn-reset').addEventListener('click', () => {
      const sp = state.space;
      sp.params.forEach((p, k) => sp.setParam(k, Number(p.value)));
      selectSpace(state.spaceId);
    });
    // geodesics
    tog('t-geo', v => { state.geoOn = v; $('geo-body').classList.toggle('off', !v); renderLegend(); schedule(); renderPanelSoon(); });
    segBind('seg-init', v => { state.geoInit = v; buildGeoCard(); renderLegend(); schedule(); renderPanelSoon(); });
    segBind('seg-geomode', v => { state.geoMode = v; buildGeoCard(); renderLegend(); schedule(); renderPanelSoon(); });
    fields.psi = new CV.NumField({ value: state.psi, min: -180, max: 180, autoExpand: false, digits: 5,
      validate: v => (Number.isFinite(v) ? ((v + 180) % 360 + 360) % 360 - 180 : null), onChange: (v, f) => { state.psi = v; schedule(!f); if (f) renderPanelSoon(); } });
    $('f-psi').appendChild(fields.psi.el);
    fields.fanN = new CV.NumField({ value: state.fanN, min: 4, max: 48, autoExpand: false, digits: 3, validate: v => Math.max(3, Math.round(v)),
      onChange: (v, f) => { state.fanN = v; schedule(!f); if (f) renderPanelSoon(); } });
    $('f-fanN').appendChild(fields.fanN.el);
    fields.T = new CV.NumField({ value: state.T, min: 0.1, max: 10, log: true, settings: true, hardMin: 0,
      onChange: (v, f) => { state.T = v; schedule(!f); if (f) renderPanelSoon(); } });
    $('f-T').appendChild(fields.T.el);
    fields.chi = new CV.NumField({ value: state.chi, min: -180, max: 180, autoExpand: false, digits: 5,
      validate: v => (Number.isFinite(v) ? ((v + 180) % 360 + 360) % 360 - 180 : null), onChange: (v, f) => { state.chi = v; schedule(!f); if (f) renderPanelSoon(); } });
    $('f-chi').appendChild(fields.chi.el);
    tog('t-transport', v => { state.transport = v; buildGeoCard(); renderLegend(); schedule(); renderPanelSoon(); });
    $('geo-example').addEventListener('change', e => {
      const k = e.target.value;
      if (k === '') return;
      applyExample(state.space.def.examples[+k], false, +k);
    });
    $('geo-norm').addEventListener('change', e => { state.norm = e.target.value; clearGeoEx(); schedule(); renderPanelSoon(); });
    $('geo-solve').addEventListener('change', e => { state.solve = +e.target.value; clearGeoEx(); schedule(); renderPanelSoon(); });
    // loop
    tog('t-loop', v => { state.loopOn = v; $('loop-body').classList.toggle('off', !v); renderLegend(); schedule(); renderPanelSoon(); });
    segBind('seg-loop', v => { state.loopType = v; buildLoopCard(); schedule(); renderPanelSoon(); });
    fields.ha = new CV.NumField({ value: state.ha, min: 0.01, max: 2, log: true, hardMin: 0, settings: true, onChange: (v, f) => { state.ha = v; schedule(!f); if (f) renderPanelSoon(); } });
    $('f-ha').appendChild(fields.ha.el);
    fields.hb = new CV.NumField({ value: state.hb, min: 0.01, max: 2, log: true, hardMin: 0, settings: true, onChange: (v, f) => { state.hb = v; schedule(!f); if (f) renderPanelSoon(); } });
    $('f-hb').appendChild(fields.hb.el);
    // curve on the surface
    tog('t-curve', v => {
      state.curveOn = v; $('curve-body').classList.toggle('off', !v);
      if (!v) togglePlay(false);
      renderLegend(); schedule(); renderPanelSoon();
    });
    $('cv-source').addEventListener('change', e => { state.curveSrc = e.target.value; buildCurveCard(); schedule(); renderPanelSoon(); });
    $('cv-example').addEventListener('change', e => {
      const k = e.target.value;
      if (k === '') return;
      applyCurveExample(state.space.def.curves[+k], +k);
      buildCurveCard(); schedule(); renderPanelSoon();
    });
    let cvT = null;
    ['cv-u', 'cv-v', 'cv-t0', 'cv-t1'].forEach(id => $(id).addEventListener('input', () => {
      state.curveU = $('cv-u').value; state.curveV = $('cv-v').value; state.curveT0 = $('cv-t0').value; state.curveT1 = $('cv-t1').value;
      clearCurveEx();
      clearTimeout(cvT); cvT = setTimeout(() => { schedule(); renderPanelSoon(); }, 250);
    }));
    $('cv-q').addEventListener('input', e => setMarker(+e.target.value / 1000));
    $('cv-play').addEventListener('click', () => togglePlay());
    [['frenet', 'cvFrenet'], ['split', 'cvSplit'], ['osc', 'cvOsc'], ['plane', 'cvPlane']].forEach(([k, key]) =>
      tog('t-cv-' + k, v => { state[key] = v; renderLegend(); chart.request(); if (state.view === '3d') embed.updateCurveMarker(state); }));
    $('curve-plot').addEventListener('pointerdown', ev => {
      const R = state.results;
      if (!R || !R.curve || R.curve.error) return;
      const move = e => { const r = $('curve-plot').getBoundingClientRect(); setMarker((e.clientX - r.left - 30) / (r.width - 36)); };
      move(ev);
      const el = $('curve-plot');
      el.setPointerCapture(ev.pointerId);
      const mm = e => move(e);
      const up = () => { el.removeEventListener('pointermove', mm); el.removeEventListener('pointerup', up); };
      el.addEventListener('pointermove', mm);
      el.addEventListener('pointerup', up);
    });

    // right panel
    $('seg-mode').addEventListener('click', e => {
      const b = e.target.closest('button[data-mode]');
      if (!b) return;
      state.mode = b.dataset.mode;
      $('seg-mode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      renderPanel();
    });
    $('tabs').addEventListener('click', e => {
      const b = e.target.closest('button[data-tab]');
      if (!b) return;
      state.tab = b.dataset.tab;
      $('tabs').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      renderPanel();
    });
    $('btn-toggle-left').addEventListener('click', () => $('app').classList.toggle('no-left'));
    $('btn-toggle-right').addEventListener('click', () => $('app').classList.toggle('no-right'));
    // custom spaces
    const reopen = def => { loadDefs(); buildSelect(); spaces.delete(def.id); selectSpace(def.id); };
    $('btn-new').addEventListener('click', () => editor.open(null, reopen));
    $('btn-copy').addEventListener('click', () => editor.open(Object.assign({}, state.space.def, { group: 'builtin' }), reopen));
    $('btn-edit').addEventListener('click', () => editor.open(state.space.def, reopen));
    $('btn-delete').addEventListener('click', () => {
      const id = state.spaceId;
      if (!confirm('Delete “' + state.space.name + '”?')) return;
      CV.ispaceStore.save(CV.ispaceStore.load().filter(d => d.id !== id));
      spaces.delete(id);
      loadDefs(); buildSelect(); selectSpace('sphere');
    });
    document.querySelectorAll('.k[data-tex]').forEach(e => tex(e.dataset.tex, e));
    window.addEventListener('resize', () => fitMath($('tensor-body')));
  }

  /* ================================================================ init */
  function importFromLab() {
    if (location.hash !== '#import') return null;
    history.replaceState(null, '', location.pathname);
    const raw = CV.store.get('coordlab.intrinsic.import');
    if (!raw) return null;
    try {
      const def = JSON.parse(raw);
      def.group = 'lab';
      new CV.Space(def); // validate
      const list = CV.ispaceStore.load().filter(d => d.id !== def.id);
      list.push(def);
      CV.ispaceStore.save(list);
      return def.id;
    } catch (e) { toast('Could not import the surface: ' + e.message); return null; }
  }

  function init() {
    const cb = {
      getState: () => state,
      onDragPoint: (uab, final) => {
        if (uab) {
          const [a, b] = state.axes;
          const sp = state.space;
          const u = state.point.slice();
          if (uab.length === 2 && sp.n === 2 && state.view === '3d') { u[0] = uab[0]; u[1] = uab[1]; } else { u[a] = uab[0]; u[b] = uab[1]; }
          state.point = u.map((v, i) => coordValidate(i)(v));
          syncPointRows();
          updateAxesHint();
        }
        onPointChanged(!final);
        if (final) renderPanelSoon();
      },
      onDragHandle: (du, final) => {
        if (du && state.geoInit === 'dir') {
          const sp = state.space, [a, b] = state.axes;
          const fr = CV.geo.planeFrame(sp, state.point, state.axes);
          if (fr) {
            const v = new Array(sp.n).fill(0); v[a] = du[0]; v[b] = du[1];
            const g = sp.metric.gamma(state.point).g;
            const c1 = sp.metric.dot(state.point, v, fr[0], g), c2 = sp.metric.dot(state.point, v, fr[1], g);
            state.psi = Math.atan2(c2, c1) / DEG;
            fields.psi.set(state.psi);
          }
        }
        schedule(!final);
        if (final) renderPanelSoon();
      },
      onBgInfo: info => { bgInfo = info; renderBgLegend(); },
      onEmbedInfo: info => { embedInfo = info; renderBgLegend(); }
    };
    chart = new CV.ChartView($('chart'), cb);
    embed = new CV.EmbedView($('embed3d'), cb, $('embed-labels'));
    editor = new CV.SpaceEditor();
    bindControls();
    const imported = importFromLab();
    loadDefs();
    buildSelect();
    const last = CV.store.get('intrinsic.last');
    selectSpace(imported || (last && defs.has(last) ? last : 'sphere'));
    if (imported) toast('Surface imported from the lab – it is stored under “From the lab”.');
    CV.iapp = { state, chart, embed, selectSpace, renderPanel, compute };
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
