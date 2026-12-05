/* Editor for custom spaces of the Intrinsic Geometry page: coordinates, parameters and either the
   metric components g_ij (upper triangle, any dimension 2–4, any signature) or an embedding
   r(u, v) in R^3. Custom spaces are stored in localStorage. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const $ = id => document.getElementById(id);
  const tex = (s, el, display) => katex.render(s, el, { throwOnError: false, displayMode: !!display });
  const KEY = 'coordlab.intrinsic.custom.v1';

  CV.ispaceStore = {
    load() { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } },
    save(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; } }
  };

  const fmtBound = v => {
    if (typeof v === 'string') return v;
    if (!Number.isFinite(v)) return Number.isNaN(v) ? '' : (v > 0 ? 'inf' : '-inf');
    for (const d of [1, 2, 3, 4, 6]) {
      const m = v * d / Math.PI;
      if (Math.abs(m - Math.round(m)) < 1e-9 && Math.round(m) !== 0) {
        const k = Math.round(m);
        const num = k === 1 ? 'pi' : k === -1 ? '-pi' : k + '*pi';
        return d === 1 ? num : num + '/' + d;
      }
    }
    return String(+v.toFixed(6));
  };

  const TEMPLATE = {
    name: 'My surface of revolution', kind: 'metric',
    params: [{ n: 'b', value: 0.3, min: -1, max: 1 }],
    coords: [{ n: 'r', min: 0, max: 'inf', def: 1 }, { n: 'phi', min: 0, max: 2 * Math.PI, def: 0.5, periodic: true }],
    metric: [['1', '0'], ['(sin(r) + b*r^2)^2']],
    display: { type: 'polar' }
  };
  const DEFAULT_NAMES = ['u', 'v', 'w', 't'];

  class SpaceEditor {
    constructor() {
      this.dlg = $('editor');
      this.dim = 2; this.kind = 'metric'; this.display = 'chart';
      $('ed-dim').addEventListener('click', ev => { const b = ev.target.closest('button[data-dim]'); if (b) this._setDim(+b.dataset.dim); });
      $('ed-kind').addEventListener('click', ev => { const b = ev.target.closest('button[data-kind]'); if (b) this._setKind(b.dataset.kind); });
      $('ed-display').addEventListener('click', ev => {
        const b = ev.target.closest('button[data-v]');
        if (!b) return;
        this.display = b.dataset.v;
        $('ed-display').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      });
      $('ed-add-param').addEventListener('click', () => { this._addParam({ n: '', value: 1, min: 0, max: 2 }); this._schedule(); });
      $('ed-cancel').addEventListener('click', () => this.dlg.close());
      $('ed-save').addEventListener('click', () => this._save());
      this.dlg.addEventListener('input', () => this._schedule());
      this.dlg.addEventListener('change', () => this._schedule());
      this.dlg.querySelectorAll('.k[data-tex]').forEach(e => tex(e.dataset.tex, e));
    }

    open(def, onSave) {
      this.onSave = onSave;
      this.editId = def && def.id && def.group === 'custom' ? def.id : null;
      const d = JSON.parse(JSON.stringify(def || TEMPLATE));
      if (def && !this.editId) d.name = (def.name || 'Space') + ' (custom)';
      $('ed-title').textContent = this.editId ? 'Edit custom space' : 'New custom space';
      $('ed-name').value = d.name || '';
      $('ed-params').innerHTML = '';
      (d.params || []).forEach(p => this._addParam(p));
      this.dim = d.coords.length;
      this._renderCoords(d.coords);
      this.kind = d.embed ? 'embed' : 'metric';
      this._renderMetric(d.metric || null);
      const em = d.embed || ['', '', ''];
      $('ed-x').value = em[0]; $('ed-y').value = em[1]; $('ed-z').value = em[2];
      this.display = (d.display && d.display.type) || 'chart';
      $('ed-display').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.v === this.display));
      this._setDim(this.dim, true);
      this._setKind(this.kind);
      this.dlg.showModal();
      this._validate();
    }

    _setDim(n, keep) {
      if (!keep) {
        const cur = this._readCoords();
        const out = cur.slice(0, n);
        while (out.length < n) {
          const nm = DEFAULT_NAMES.find(x => !out.some(c => c.n === x)) || 'x' + out.length;
          out.push({ n: nm, min: '-inf', max: 'inf', def: 0.5 });
        }
        const g = this._readMetric();
        this._renderCoords(out);
        this._renderMetric(g);
        if (n !== 2 && this.kind === 'embed') this._setKind('metric');
      }
      this.dim = n;
      $('ed-dim').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.dim === n));
      $('ed-kind').querySelector('[data-kind=embed]').disabled = n !== 2;
      this._schedule();
    }

    _setKind(k) {
      if (k === 'embed' && this.dim !== 2) k = 'metric';
      this.kind = k;
      $('ed-kind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.kind === k));
      $('ed-metric-f').classList.toggle('hidden', k !== 'metric');
      $('ed-embed-f').classList.toggle('hidden', k !== 'embed');
      this._schedule();
    }

    _addParam(p) {
      const row = document.createElement('div');
      row.className = 'ip-row';
      row.innerHTML = '<input type="text" placeholder="name" data-k="n" spellcheck="false"><input type="number" step="any" data-k="value">' +
        '<input type="number" step="any" data-k="min"><input type="number" step="any" data-k="max">' +
        '<button type="button" class="icon-btn" title="Remove"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
      row.querySelector('[data-k=n]').value = p.n;
      row.querySelector('[data-k=value]').value = p.value;
      row.querySelector('[data-k=min]').value = p.min !== undefined ? p.min : '';
      row.querySelector('[data-k=max]').value = p.max !== undefined ? p.max : '';
      row.querySelector('button').addEventListener('click', () => { row.remove(); this._schedule(); });
      $('ed-params').appendChild(row);
    }

    _renderCoords(coords) {
      const box = $('ed-coords');
      box.innerHTML = '';
      coords.forEach(c => {
        const row = document.createElement('div');
        row.className = 'ic-row';
        row.innerHTML = '<input type="text" data-k="n" spellcheck="false"><input type="text" data-k="min" spellcheck="false"><input type="text" data-k="max" spellcheck="false">' +
          '<input type="text" data-k="def" spellcheck="false"><input type="checkbox" data-k="periodic" title="periodic">';
        row.querySelector('[data-k=n]').value = c.n;
        row.querySelector('[data-k=min]').value = fmtBound(c.min);
        row.querySelector('[data-k=max]').value = fmtBound(c.max);
        row.querySelector('[data-k=def]').value = fmtBound(c.def);
        row.querySelector('[data-k=periodic]').checked = !!c.periodic;
        row.addEventListener('input', () => this._relabelMetric());
        box.appendChild(row);
      });
    }

    _readCoords() {
      return [...$('ed-coords').querySelectorAll('.ic-row')].map(r => {
        const g = k => r.querySelector('[data-k=' + k + ']');
        return { n: g('n').value.trim(), min: g('min').value.trim(), max: g('max').value.trim(), def: g('def').value.trim(), periodic: g('periodic').checked };
      });
    }

    /** metric: upper-triangle rows (row i starts at column i) or null. */
    _renderMetric(metric) {
      const n = this.dim || this._readCoords().length;
      const box = $('ed-metric');
      box.innerHTML = '';
      const grid = document.createElement('div');
      grid.className = 'gm-grid';
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
        const cell = document.createElement('div');
        cell.className = 'gm-cell';
        cell.innerHTML = '<span class="k"></span><input type="text" spellcheck="false">';
        cell.dataset.i = i; cell.dataset.j = j;
        let v = i === j ? '1' : '0';
        if (metric && metric[i]) {
          const row = metric[i];
          const s = row.length === n ? row[j] : row[j - i];
          if (s !== undefined && s !== null) v = String(s);
        }
        cell.querySelector('input').value = v;
        grid.appendChild(cell);
      }
      box.appendChild(grid);
      this._relabelMetric();
    }
    _relabelMetric() {
      const names = this._readCoords().map(c => c.n || '?');
      $('ed-metric').querySelectorAll('.gm-cell').forEach(c => {
        const i = +c.dataset.i, j = +c.dataset.j;
        tex('g_{' + CV.symTex(names[i] || 'u') + CV.symTex(names[j] || 'v') + '}', c.querySelector('.k'));
      });
    }
    _readMetric() {
      const cells = [...$('ed-metric').querySelectorAll('.gm-cell')];
      if (!cells.length) return null;
      const n = Math.max(...cells.map(c => +c.dataset.j)) + 1;
      const rows = [...Array(n)].map((_, i) => new Array(n - i).fill('0'));
      cells.forEach(c => { rows[+c.dataset.i][+c.dataset.j - +c.dataset.i] = c.querySelector('input').value.trim() || '0'; });
      return rows;
    }

    _readParams() {
      return [...$('ed-params').querySelectorAll('.ip-row')].map(r => {
        const g = k => r.querySelector('[data-k=' + k + ']').value.trim();
        const num = (s, d) => (s === '' || !Number.isFinite(+s) ? d : +s);
        const value = num(g('value'), 1);
        return { n: g('n'), value, min: num(g('min'), Math.min(0, value)), max: num(g('max'), Math.max(2 * Math.abs(value), value + 1)) };
      }).filter(p => p.n);
    }

    _buildDef() {
      const params = this._readParams();
      const scope = {};
      params.forEach(p => { scope[p.n] = p.value; });
      const bound = s => (s === '' ? s : CV.infBound(s) !== null ? (CV.infBound(s) > 0 ? 'inf' : '-inf') : Number.isFinite(+s) ? +s :
        (() => { const v = CV.parseNum(s); return Number.isFinite(v) ? v : s; })());
      const coords = this._readCoords().map(c => {
        let def = CV.parseNum(c.def);
        if (!Number.isFinite(def)) { try { def = math.evaluate(c.def, Object.assign({}, scope)); } catch (e) { def = NaN; } }
        return { n: c.n, min: bound(c.min), max: bound(c.max), def, periodic: c.periodic || undefined };
      });
      const d = {
        id: this.editId || 'ispace-' + Date.now().toString(36), group: 'custom',
        name: $('ed-name').value.trim() || 'Custom space', params, coords,
        display: { type: this.display }
      };
      if (this.kind === 'embed') d.embed = [$('ed-x').value.trim(), $('ed-y').value.trim(), $('ed-z').value.trim()];
      else d.metric = this._readMetric();
      return d;
    }

    _schedule() { clearTimeout(this._t); this._t = setTimeout(() => this._validate(), 220); }

    _validate() {
      const def = this._buildDef();
      const msgs = [];
      let ok = false;
      try {
        if (def.embed && !def.embed.every(Boolean)) throw new Error('Enter x, y and z of the embedding.');
        const sp = new CV.Space(def);
        // preview: ds²
        try { tex(CV.lineElementTeX(sp), $('ed-preview'), true); } catch (e) { $('ed-preview').textContent = '–'; }
        def.coords.forEach((c, i) => {
          const [lo, hi] = sp.range(i);
          if (Number.isNaN(lo) || Number.isNaN(hi) || !(lo < hi)) throw new Error('Range of ' + c.n + ': min must be smaller than max.');
          if (c.periodic && !(Number.isFinite(lo) && Number.isFinite(hi))) throw new Error(c.n + ': a periodic coordinate needs a finite range.');
          if (!Number.isFinite(c.def) || c.def < lo || c.def > hi) throw new Error('Default of ' + c.n + ' must be a number inside its range.');
        });
        if (this.display === 'polar' && sp.n >= 2 && !sp.coords[1].periodic) msgs.push('<span class="warn">Polar chart: the second coordinate is usually an angle (mark it periodic).</span>');
        const u = sp.defaultPoint();
        const f = sp.metric.at(u);
        if (!f.ok) throw new Error('The metric is singular or not finite at the default point.');
        const sg = sp.signature(u);
        msgs.unshift('<span class="ok">✓ Valid ' + sp.n + '-dimensional ' + (sg.neg ? 'pseudo-Riemannian (signature ' + '+'.repeat(sg.pos) + '−'.repeat(sg.neg) + ')' : 'Riemannian') + ' space.</span> ' +
          (sp.n === 2 ? 'K = ' + (+f.K.toPrecision(4)) : 'R = ' + (+f.scalar.toPrecision(4))) + ' at the default point.');
        ok = true;
      } catch (e) {
        msgs.unshift('<span class="err">✗ ' + (e.message || e) + '</span>');
      }
      $('ed-status').innerHTML = msgs.join('<br>');
      $('ed-save').disabled = !ok;
      return { ok, def };
    }

    _save() {
      const { ok, def } = this._validate();
      if (!ok) return;
      const list = CV.ispaceStore.load().filter(d => d.id !== def.id);
      list.push(def);
      CV.ispaceStore.save(list);
      this.dlg.close();
      if (this.onSave) this.onSave(def);
    }
  }

  /** ds² = g_ij du^i du^j as TeX from the raw metric nodes of a space. */
  CV.lineElementTeX = function (sp, gNodes) {
    const g = gNodes || sp.gRaw;
    const ct = sp.cnames.map(CV.symTex);
    const terms = [];
    for (let i = 0; i < sp.n; i++) for (let j = i; j < sp.n; j++) {
      const nd = g[i][j];
      if (CV.isZeroNode(nd)) continue;
      const s = CV.tex(nd);
      const one = nd.type === 'ConstantNode' && nd.value === 1;
      const mone = nd.type === 'ConstantNode' && nd.value === -1;
      const needPar = /[+-]/.test(s.replace(/^-/, '')) && !/^\\frac/.test(s) && !/^-?\\frac/.test(s);
      const coef = (i !== j ? '2' : '') + (one ? '' : mone ? (i !== j ? '(-1)' : '-') : (needPar ? '\\left(' + s + '\\right)' : s));
      terms.push(coef + '\\,' + (i === j ? '(d' + ct[i] + ')^2' : 'd' + ct[i] + '\\,d' + ct[j]));
    }
    const body = terms.length ? terms.join(' + ').replace(/\+ -/g, '- ') : '0';
    if (body.length > 120 && terms.length > 1) {
      return '\\begin{aligned} ds^2 &= ' + terms.map((t, k) => (k ? '&\\quad + ' : '') + t).join(' \\\\ ').replace(/\+ -/g, '- ') + '\\end{aligned}';
    }
    return 'ds^2 = ' + body;
  };

  CV.SpaceEditor = SpaceEditor;
})();
