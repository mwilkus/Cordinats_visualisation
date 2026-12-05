/* Vector fields defined by their contravariant (V^i), covariant (V_i) or physical (V_(i))
   components as functions of the coordinates (and parameters; Cartesian x, y, z may be used
   too and are substituted by the map). Provides
     - fast numeric evaluation (components in every form, ∂V, ∇V, div, curl, strain, (V·∇)V),
     - lazy symbolic versions of the same quantities (cancellable, cached per system),
     - helpers shared by the 2D and 3D views: lattice inversion, streamline tracing, colormaps. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const AXES = ['x', 'y', 'z'];

  /* ------------------------------------------------------------ colormaps */
  const hex = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
  // one hue (cyan), dark -> light: near-zero magnitudes recede into the dark background
  const SEQ = ['#16404f', '#1d6377', '#25899f', '#3fb0c6', '#79d0e0', '#c2eef7'].map(hex);
  const NEG = hex('#3987e5'), POS = hex('#e5534b');
  function ramp(stops, t) {
    t = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (stops.length - 1);
    const k = Math.min(stops.length - 2, Math.floor(t)), f = t - k;
    const a = stops[k], b = stops[k + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  CV.fieldColors = {
    plain: '#9adbe8',
    seqRGB: t => ramp(SEQ, t),
    seq: t => { const c = ramp(SEQ, t); return 'rgb(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ')'; },
    seqCSS: () => 'linear-gradient(90deg,' + SEQ.map(c => 'rgb(' + c.join(',') + ')').join(',') + ')',
    divCSS: () => 'linear-gradient(90deg, rgb(' + NEG.join(',') + '), rgba(120,128,145,.25), rgb(' + POS.join(',') + '))',
    /** diverging RGBA for t in [-1, 1]: zero is transparent (= the neutral surface) */
    divRGBA: t => {
      t = Math.max(-1, Math.min(1, Number.isFinite(t) ? t : 0));
      const c = t < 0 ? NEG : POS;
      return [c[0], c[1], c[2], Math.pow(Math.abs(t), 0.8)];
    }
  };

  /** q-quantile (0..1) of the finite values. */
  CV.quantile = function (vals, q) {
    const a = vals.filter(Number.isFinite).sort((x, y) => x - y);
    if (!a.length) return NaN;
    return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
  };

  /** Arrow length factor (fraction of the sample spacing) for magnitude m. */
  CV.fieldLen = function (m, mref, mode) {
    if (!(m > 0) || !(mref > 0)) return 0;
    const t = m / mref;
    if (mode === 'unit') return t > 1e-9 ? 0.78 : 0;
    if (mode === 'prop') return 0.85 * Math.min(t, 1.5);
    return 0.85 * Math.min(Math.sqrt(t), 1.4); // compressed
  };

  /* ------------------------------------------------------- linear algebra */
  const zeros = n => new Array(n).fill(0);
  const mat = (n, f) => [...Array(n)].map((_, i) => [...Array(n)].map((__, j) => f(i, j)));

  CV.FIELD_SIMPLIFY_MAX = 1800; // characters
  CV.FIELD_TEX_MAX = 420;       // longer expressions are shown by their value at P

  const KIND_LABEL = { con: 'contravariant', cov: 'covariant', phys: 'physical' };

  class VectorField {
    /** kind: 'con' | 'cov' | 'phys'; exprs: math.js strings (one per coordinate). */
    constructor(sys, kind, exprs) {
      if (!KIND_LABEL[kind]) throw new Error('Unknown component kind ' + kind);
      this.sys = sys;
      this.kind = kind;
      const n = (this.n = sys.n);
      this.exprs = exprs.slice(0, n).map(s => String(s === undefined ? '' : s).trim());
      this.sig = sys.id + '|' + kind + '|' + this.exprs.join(';');
      const cartOK = a => a >= 0 && a < n && !sys.names.includes(AXES[a]);
      this.usesCart = false;
      this.nodes = this.exprs.map((s, i) => {
        const lbl = compLabel(kind, sys.cnames[i]);
        if (!s) throw new Error(lbl + ' is empty');
        let node;
        try { node = math.parse(s); } catch (e) { throw new Error(lbl + ': ' + e.message); }
        node.traverse((nd, path, parent) => {
          if (nd.type === 'AssignmentNode' || nd.type === 'FunctionAssignmentNode') throw new Error(lbl + ': assignments are not allowed');
          if (nd.type === 'SymbolNode' && !(parent && parent.type === 'FunctionNode' && path === 'fn')) {
            const nm = nd.name;
            if (['pi', 'PI', 'e', 'E', 'tau'].includes(nm) || sys.names.includes(nm)) return;
            if (cartOK(AXES.indexOf(nm))) { this.usesCart = true; return; }
            throw new Error(lbl + ': unknown symbol "' + nm + '"');
          }
        });
        // Cartesian coordinates -> their expressions in the system coordinates
        node = node.transform((nd, path, parent) => {
          if (nd.type !== 'SymbolNode' || (parent && parent.type === 'FunctionNode' && path === 'fn')) return nd;
          const a = AXES.indexOf(nd.name);
          return cartOK(a) ? new math.ParenthesisNode(sys.X[a]) : nd;
        });
        return node;
      });
      this.dnodes = this.nodes.map((nd, i) => sys.cnames.map(c => {
        try { return math.derivative(nd, c, { simplify: false }); } catch (e) {
          throw new Error(compLabel(kind, sys.cnames[i]) + ': cannot differentiate (' + e.message + ')');
        }
      }));
      const vm = CV.jsVarMap(sys.names);
      const decl = sys.names.map((nm, k) => 'const _v' + k + '=V[' + k + '];').join('');
      const comps = this.nodes.map(nd => CV.toJS(nd, vm));
      const ders = [];
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) ders.push(CV.toJS(this.dnodes[i][j], vm));
      /* eslint-disable no-new-func */
      this._c = new Function('H', 'return function(V){' + decl + 'return [' + comps.join(',') + '];}')(CV.H);
      this._f = new Function('H', 'return function(V){' + decl + 'return [' + comps.concat(ders).join(',') + '];}')(CV.H);
      /* eslint-enable no-new-func */
      this._ranges = null;
    }

    /** Light evaluation (no derivatives): contravariant comps, Cartesian vector, |V|. */
    sample(u) {
      const sys = this.sys, n = this.n;
      const c = this._c(sys._fill(u));
      const J = sys.jacobian(u);
      const out = { up: null, cart: null, mag: NaN, ok: false };
      if (!c.every(Number.isFinite) || !J.every(r => r.every(Number.isFinite))) return out;
      let up;
      if (this.kind === 'con') up = c;
      else if (this.kind === 'phys') {
        up = c.map((v, i) => { let h2 = 0; for (let a = 0; a < n; a++) h2 += J[a][i] * J[a][i]; return v / Math.sqrt(h2); });
      } else {
        const d = CV.la.det(J);
        if (!(Math.abs(d) > 1e-12)) return out;
        const Ji = CV.la.inv(J);
        // V = V_k E^k, E^k = row k of J^-1  ->  V^i = (J^-1 V_cart)^i
        const cart = zeros(n);
        for (let k = 0; k < n; k++) for (let a = 0; a < n; a++) cart[a] += c[k] * Ji[k][a];
        up = Ji.map(row => CV.la.dot(row, cart));
      }
      const cart = zeros(n);
      for (let a = 0; a < n; a++) for (let i = 0; i < n; i++) cart[a] += J[a][i] * up[i];
      const mag = Math.hypot.apply(null, cart);
      out.up = up; out.cart = cart; out.mag = mag;
      out.ok = Number.isFinite(mag) && up.every(Number.isFinite);
      return out;
    }

    /** Everything at u (numeric). Matrices: D[i][j] = ∇_j V^i (row = component, column = derivative). */
    full(u, frame) {
      const sys = this.sys, n = this.n;
      const f = frame || sys.frame(u);
      const r = this._f(sys._fill(u));
      const res = { ok: false, f };
      if (!f.ok || !r.every(Number.isFinite)) return res;
      const c = r.slice(0, n), d = (i, j) => r[n + i * n + j];
      const G = f.Gamma, g = f.g, gi = f.gi;
      const h = g.map((row, i) => Math.sqrt(row[i]));
      let up, dn, pB, GT, Dup, Ddn;
      if (this.kind === 'cov') {
        dn = c;
        up = gi.map(row => CV.la.dot(row, dn));
        pB = mat(n, (i, j) => d(i, j));
        // ∇_j V_i = ∂_j V_i − Γ^k_ji V_k
        GT = mat(n, (i, j) => { let s = 0; for (let k = 0; k < n; k++) s -= G[k][j][i] * dn[k]; return s; });
        Ddn = mat(n, (i, j) => pB[i][j] + GT[i][j]);
        Dup = mat(n, (i, j) => { let s = 0; for (let k = 0; k < n; k++) s += gi[i][k] * Ddn[k][j]; return s; });
      } else {
        if (this.kind === 'con') {
          up = c;
          pB = mat(n, (i, j) => d(i, j));
        } else {
          // V^i = V_(i)/h_i, ∂_j h_i = g_il Γ^l_ij / h_i
          up = c.map((v, i) => v / h[i]);
          const dh = mat(n, (i, j) => { let s = 0; for (let l = 0; l < n; l++) s += g[i][l] * G[l][i][j]; return s / h[i]; });
          pB = mat(n, (i, j) => d(i, j) / h[i] - c[i] * dh[i][j] / (h[i] * h[i]));
        }
        dn = g.map(row => CV.la.dot(row, up));
        // ∇_j V^i = ∂_j V^i + Γ^i_jk V^k
        GT = mat(n, (i, j) => { let s = 0; for (let k = 0; k < n; k++) s += G[i][j][k] * up[k]; return s; });
        Dup = mat(n, (i, j) => pB[i][j] + GT[i][j]);
        Ddn = mat(n, (i, j) => { let s = 0; for (let k = 0; k < n; k++) s += g[i][k] * Dup[k][j]; return s; });
      }
      const phys = up.map((v, i) => v * h[i]);
      const cart = zeros(n);
      for (let a = 0; a < n; a++) for (let i = 0; i < n; i++) cart[a] += f.E[i][a] * up[i];
      const mag2 = CV.la.dot(up, dn);
      let div = 0;
      for (let i = 0; i < n; i++) div += Dup[i][i];
      let curl, curlPhys = null, curlCart = null;
      if (n === 3) {
        // (∇×V)^i = ε^{ijk} ∂_j V_k with ε^{123} = 1/det J
        curl = [0, 1, 2].map(i => { const j = (i + 1) % 3, k = (i + 2) % 3; return (Ddn[k][j] - Ddn[j][k]) / f.detJ; });
        curlPhys = curl.map((v, i) => v * h[i]);
        curlCart = zeros(3);
        for (let a = 0; a < 3; a++) for (let i = 0; i < 3; i++) curlCart[a] += f.E[i][a] * curl[i];
      } else curl = (Ddn[1][0] - Ddn[0][1]) / f.detJ;
      // T_ij = ∇_i V_j = Ddn[j][i]
      const S = mat(n, (i, j) => (Ddn[j][i] + Ddn[i][j]) / 2);
      const Om = mat(n, (i, j) => (Ddn[j][i] - Ddn[i][j]) / 2);
      const accel = Dup.map(row => CV.la.dot(row, up));
      let sMax = 0, dScale = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        sMax = Math.max(sMax, Math.abs(S[i][j]) / Math.sqrt(Math.abs(g[i][i] * g[j][j])));
        dScale = Math.max(dScale, Math.abs(Ddn[i][j]) / Math.sqrt(Math.abs(g[i][i] * g[j][j])));
      }
      Object.assign(res, {
        ok: true, given: c, up, dn, phys, cart, mag: Math.sqrt(Math.max(0, mag2)), mag2, h,
        pB, GT, Dup, Ddn, div, curl, curlPhys, curlCart, S, Om, accel,
        killing: sMax <= 1e-9 * Math.max(1, dScale)
      });
      return res;
    }

    /** Numerical check: ∂V/∂u^j (finite differences of the Cartesian vector) = ∇_j V^i E_i. */
    check(u) {
      const F = this.full(u);
      if (!F.ok) return null;
      const n = this.n;
      let err = 0, scale = 1e-300;
      for (let j = 0; j < n; j++) {
        const hs = 1e-5 * Math.max(1, Math.abs(u[j]));
        const a = u.slice(), b = u.slice();
        a[j] += hs; b[j] -= hs;
        const pa = this.sample(a), pb = this.sample(b);
        if (!pa.ok || !pb.ok) return null;
        for (let x = 0; x < n; x++) {
          const fd = (pa.cart[x] - pb.cart[x]) / (2 * hs);
          let an = 0;
          for (let i = 0; i < n; i++) an += F.Dup[i][j] * F.f.E[i][x];
          err = Math.max(err, Math.abs(fd - an));
          scale = Math.max(scale, Math.abs(an), Math.abs(fd));
        }
      }
      return err / Math.max(scale, 1e-12 * Math.max(1, F.mag));
    }

    /* -------------------------------------------------------- streamlines */
    _domain() {
      if (!this._ranges) {
        const sys = this.sys;
        this._ranges = sys.coords.map((c, i) => ({ r: sys.range(i), per: !!c.periodic }));
      }
      return this._ranges;
    }

    /**
     * Integral curve through u0 traced in coordinate space with RK4: du/ds = V^i/|V| (unit
     * Cartesian speed), h = Cartesian step, sign = ±1. visit(x, mag) may return false to stop.
     * Returns [{x, u, mag}] starting at u0 (excluded when skipFirst).
     */
    trace(u0, h, sign, maxSteps, minMag, visit) {
      this._ranges = null;
      const dom = this._domain(), sys = this.sys, n = this.n;
      const adv = (u, k, s) => {
        const o = new Array(n);
        for (let i = 0; i < n; i++) {
          let v = u[i] + s * k[i];
          if (dom[i].per) v = sys.clampCoord(i, v);
          else if (v < dom[i].r[0] || v > dom[i].r[1]) return null;
          o[i] = v;
        }
        return o;
      };
      const dir = u => {
        const s = this.sample(u);
        if (!s.ok || !(s.mag > minMag)) return null;
        return { k: s.up.map(v => sign * v / s.mag), s };
      };
      const pts = [];
      let u = u0.slice();
      let d0 = dir(u);
      if (!d0) return pts;
      let x = sys.pos(u);
      pts.push({ x, u, mag: d0.s.mag });
      for (let it = 0; it < maxSteps; it++) {
        const k1 = d0.k;
        const u2 = adv(u, k1, h / 2); if (!u2) break;
        const d2 = dir(u2); if (!d2) break;
        const u3 = adv(u, d2.k, h / 2); if (!u3) break;
        const d3 = dir(u3); if (!d3) break;
        const u4 = adv(u, d3.k, h); if (!u4) break;
        const d4 = dir(u4); if (!d4) break;
        const k = k1.map((v, i) => (v + 2 * d2.k[i] + 2 * d3.k[i] + d4.k[i]) / 6);
        const un = adv(u, k, h); if (!un) break;
        const dn = dir(un); if (!dn) break;
        const xn = sys.pos(un);
        let L = 0;
        for (let a = 0; a < n; a++) L += (xn[a] - x[a]) * (xn[a] - x[a]);
        L = Math.sqrt(L);
        if (!(L < 3 * h) || L < 1e-3 * h) break; // jumped across a singularity / stalled
        u = un; x = xn; d0 = dn;
        if (visit && visit(x, dn.s.mag) === false) break;
        pts.push({ x, u, mag: dn.s.mag });
      }
      return pts;
    }

    /* ----------------------------------------------------------- symbolic */
    /** Lazy, cached, cancellable symbolic computation of all field quantities. */
    symbolic(onProgress) {
      const sys = this.sys;
      if (!sys._fieldSym) sys._fieldSym = new Map();
      const cache = sys._fieldSym;
      if (cache.has(this.sig)) {
        if (sys._fieldJob && sys._fieldJob.sig === this.sig && onProgress) sys._fieldJob.onProgress = onProgress;
        return cache.get(this.sig);
      }
      if (sys._fieldJob && !sys._fieldJob.done) {
        sys._fieldJob.cancelled = true;
        cache.delete(sys._fieldJob.sig);
      }
      const job = { sig: this.sig, cancelled: false, done: false, onProgress };
      sys._fieldJob = job;
      if (!sys._fieldDone) sys._fieldDone = new Set();
      const p = this._symbolic(job).then(r => { job.done = true; sys._fieldDone.add(this.sig); return r; }, e => {
        job.done = true;
        if (cache.get(this.sig) === p) cache.delete(this.sig);
        throw e;
      });
      p.catch(() => {}); // cancellation is not an error for callers that stopped listening
      cache.set(this.sig, p);
      while (cache.size > 12) { const k = cache.keys().next().value; cache.delete(k); sys._fieldDone.delete(k); }
      return p;
    }

    /** Is the symbolic computation of this field currently running? */
    symRunning() {
      const j = this.sys._fieldJob;
      return !!(j && j.sig === this.sig && !j.done && !j.cancelled);
    }

    /** Abort a running symbolic computation (it stops at the next step). */
    cancelSymbolic() {
      const j = this.sys._fieldJob;
      if (j && j.sig === this.sig && !j.done) {
        j.cancelled = true;
        if (this.sys._fieldSym) this.sys._fieldSym.delete(this.sig);
      }
    }

    /** Cached result promise if the computation was started (or finished), else null. */
    symStarted() {
      const S = this.sys._fieldSym;
      return S && S.has(this.sig) ? S.get(this.sig) : null;
    }

    /** Symbolic results ready (no progress bar needed)? */
    symDone() {
      const sys = this.sys;
      return !!(sys._fieldSym && sys._fieldSym.has(this.sig) && sys._fieldDone && sys._fieldDone.has(this.sig));
    }

    async _symbolic(job) {
      const sys = this.sys, n = this.n, kind = this.kind;
      const cancelled = () => { if (job.cancelled) { const e = new Error('cancelled'); e.cancelled = true; throw e; } };
      const basic = await sys.symbolic('basic'); cancelled();
      const phys = await sys.symbolic('phys'); cancelled();
      const chr = await sys.symbolic('christoffel'); cancelled();
      const { J, g, gi, sqrtG, detJ } = basic;
      const Gm = chr.Gamma, h = phys.h;
      const ctx = { names: sys.names, samples: sys._samples(7, 31337) };
      const isZ = CV.isZeroNode;
      const S = nd => '(' + nd.toString() + ')';
      const prod = (...xs) => (xs.some(isZ) ? null : xs.map(S).join('*'));
      const parts = list => list.filter(Boolean);
      // very long inputs are kept unsimplified (still exact): simplifying them takes long and the
      // result is unreadable anyway - the panel shows such entries by their value at P
      const simp = str => {
        if (str === null || str === undefined || str === '') return CV.ZERO;
        const nd = math.parse(str);
        return str.length > CV.FIELD_SIMPLIFY_MAX ? nd : CV.simplifyVerified(nd, ctx);
      };
      const sumS = list => { const t = parts(list); return t.length ? t.join('+') : null; };
      const best = (...cands) => {
        let b = null, bl = Infinity;
        cands.forEach(c => { if (!c) return; const l = c.toString().length; if (l < bl) { b = c; bl = l; } });
        return b;
      };
      const der = (nd, j) => (isZ(nd) ? CV.ZERO : math.derivative(nd, sys.cnames[j], { simplify: false }));
      const total = 6 * n + 4 * n * n + 4 + n * (n + 1) / 2 + (n === 3 ? 6 : 1);
      let done = 0;
      const step = async label => {
        done++;
        if (job.onProgress) job.onProgress(Math.min(1, done / total), label);
        await new Promise(r => setTimeout(r, 0));
        if (job.cancelled) { const e = new Error('cancelled'); e.cancelled = true; throw e; }
      };
      const vec = async (fn, label) => { const out = []; for (let i = 0; i < n; i++) { out.push(fn(i)); await step(label); } return out; };
      const matA = async (fn, label) => {
        const out = [...Array(n)].map(() => new Array(n));
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { out[i][j] = fn(i, j); await step(label); }
        return out;
      };

      const given = await vec(i => simp(this.nodes[i].toString()), 'components');
      let up, dn;
      if (kind === 'cov') {
        dn = given;
        up = await vec(i => simp(sumS([...Array(n)].map((_, k) => prod(gi[i][k], dn[k])))), 'raising the index');
      } else {
        up = kind === 'con' ? given : await vec(i => simp(isZ(given[i]) ? null : S(given[i]) + '/' + S(h[i])), 'contravariant components');
        dn = await vec(i => simp(sumS([...Array(n)].map((_, k) => prod(g[i][k], up[k])))), 'lowering the index');
      }
      const ph = kind === 'phys' ? given : await vec(i => simp(prod(h[i], up[i])), 'physical components');
      const cart = await vec(a => simp(sumS([...Array(n)].map((_, i) => prod(J[a][i], up[i])))), 'Cartesian components');
      const mag2 = simp(sumS([...Array(n)].map((_, i) => prod(up[i], dn[i]))));
      await step('magnitude');
      const mag = isZ(mag2) ? CV.ZERO : simp('sqrt(' + mag2.toString() + ')');
      await step('magnitude');

      // covariant derivative in the defining index position (contravariant for physical input)
      const lower = kind === 'cov';
      const base = lower ? dn : up;
      const pB = await matA((i, j) => simp(der(base[i], j).toString()), 'partial derivatives');
      const GT = await matA((i, j) => {
        const terms = [];
        for (let k = 0; k < n; k++) {
          if (lower) { const t = prod(Gm[k][j][i], dn[k]); if (t) terms.push('-' + t); } else { const t = prod(Gm[i][j][k], up[k]); if (t) terms.push('+' + t); }
        }
        return terms.length ? simp(terms.join('')) : CV.ZERO;
      }, 'Christoffel terms');
      const D = await matA((i, j) => simp(sumS([isZ(pB[i][j]) ? null : S(pB[i][j]), isZ(GT[i][j]) ? null : S(GT[i][j])])), 'covariant derivative');
      // the other index position: directly and via the metric, keep the shorter form
      const other = lower ? up : dn;
      const D2 = await matA((i, j) => {
        const pd = isZ(other[i]) ? null : S(der(other[i], j));
        const terms = [pd];
        for (let k = 0; k < n; k++) {
          if (lower) { const t = prod(Gm[i][j][k], up[k]); if (t) terms.push(t); } else { const t = prod(Gm[k][j][i], dn[k]); if (t) terms.push('-' + t); }
        }
        const direct = simp(sumS(terms) === null ? null : terms.filter(Boolean).join('+').replace(/\+-/g, '-'));
        const M = lower ? gi : g;
        const via = simp(sumS([...Array(n)].map((_, k) => prod(M[i][k], D[k][j]))));
        return best(direct, via);
      }, 'covariant derivative (other index)');
      const Dup = lower ? D2 : D, Ddn = lower ? D : D2;

      const divA = simp(sumS([...Array(n)].map((_, i) => (isZ(Dup[i][i]) ? null : S(Dup[i][i])))));
      await step('divergence');
      let divB = null;
      if (!isZ(sqrtG)) {
        const terms = parts([...Array(n)].map((_, i) => (isZ(up[i]) ? null : S(math.derivative(math.parse(S(sqrtG) + '*' + S(up[i])), sys.cnames[i], { simplify: false })))));
        divB = terms.length ? simp('(' + terms.join('+') + ')/' + S(sqrtG)) : CV.ZERO;
      }
      await step('divergence');
      const div = best(divA, divB);

      // curl from the covariant components (Christoffel terms cancel by symmetry)
      const dd = (k, j) => (isZ(dn[k]) ? null : S(der(dn[k], j)));
      const curlOf = (j, k) => { // ∂_j V_k − ∂_k V_j
        const a = dd(k, j), b = dd(j, k);
        if (!a && !b) return null;
        return '(' + (a || '0') + '-' + (b || '0') + ')';
      };
      let curl, curlPhys = null;
      if (n === 3) {
        curl = [];
        for (let i = 0; i < 3; i++) {
          const c = curlOf((i + 1) % 3, (i + 2) % 3);
          curl.push(c ? simp(c + '/' + S(detJ)) : CV.ZERO);
          await step('curl');
        }
        curlPhys = [];
        for (let i = 0; i < 3; i++) { curlPhys.push(simp(prod(h[i], curl[i]))); await step('curl'); }
      } else {
        const c = curlOf(0, 1);
        curl = c ? simp(c + '/' + S(detJ)) : CV.ZERO;
        await step('curl');
      }

      // strain-rate (Killing) tensor S_ij = ∇_(i V_j)
      const Ssym = [...Array(n)].map(() => new Array(n));
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
        Ssym[i][j] = Ssym[j][i] = simp(sumS([isZ(Ddn[j][i]) ? null : S(Ddn[j][i]), isZ(Ddn[i][j]) ? null : S(Ddn[i][j])]) === null ? null
          : '(' + parts([isZ(Ddn[j][i]) ? null : S(Ddn[j][i]), isZ(Ddn[i][j]) ? null : S(Ddn[i][j])]).join('+') + ')/2');
        await step('strain tensor');
      }
      const killing = Ssym.every(r => r.every(isZ));
      const accel = await vec(i => simp(sumS([...Array(n)].map((_, j) => prod(up[j], Dup[i][j])))), '(V·∇)V');
      return { given, up, dn, phys: ph, cart, mag2, mag, pB, GT, D, D2, Dup, Ddn, div, curl, curlPhys, S: Ssym, killing, accel, lower };
    }
  }
  CV.VectorField = VectorField;

  function compLabel(kind, c) {
    const nm = CV.uniName ? CV.uniName(c) : c;
    return kind === 'con' ? 'V^' + nm : kind === 'cov' ? 'V_' + nm : 'V_(' + nm + ')';
  }
  CV.fieldCompLabel = compLabel;
  CV.fieldKindLabel = k => KIND_LABEL[k];

  /** TeX of a component name for kind and coordinate. */
  CV.fieldCompTex = function (kind, c) {
    const t = CV.symTex(c);
    return kind === 'con' ? 'V^{' + t + '}' : kind === 'cov' ? 'V_{' + t + '}' : 'V_{(' + t + ')}';
  };

  /** Compact math.js string of a node. */
  CV.nodeStr = nd => nd.toString().replace(/\s*([\^*/])\s*/g, '$1');

  /* -------------------------------------------------------------- presets */
  /** Example fields for a system: basis fields and a few Cartesian fields given by covariant components. */
  CV.fieldPresets = function (sys) {
    const n = sys.n, out = [];
    const delta = k => [...Array(n)].map((_, i) => (i === k ? '1' : '0'));
    const ct = sys.cnames.map(CV.uniName);
    sys.cnames.forEach((c, k) => out.push({ group: 'Basis fields', label: 'E_' + ct[k] + '  (V^' + ct[k] + ' = 1)', kind: 'con', exprs: delta(k) }));
    sys.cnames.forEach((c, k) => out.push({ group: 'Basis fields', label: 'E^' + ct[k] + ' = ∇' + ct[k] + '  (V_' + ct[k] + ' = 1)', kind: 'cov', exprs: delta(k) }));
    sys.cnames.forEach((c, k) => out.push({ group: 'Basis fields', label: 'ê_(' + ct[k] + ')  (unit, V_(' + ct[k] + ') = 1)', kind: 'phys', exprs: delta(k) }));
    const cartFields = n === 3 ? [
      { label: 'Rotation about z: (−y, x, 0)', v: ['-y', 'x', '0'] },
      { label: 'Position vector: (x, y, z)', v: ['x', 'y', 'z'] },
      { label: 'Uniform along x: (1, 0, 0)', v: ['1', '0', '0'] },
      { label: 'Point source: r / |r|³', v: ['x/(x^2+y^2+z^2)^(3/2)', 'y/(x^2+y^2+z^2)^(3/2)', 'z/(x^2+y^2+z^2)^(3/2)'] },
      { label: 'Shear: (z, 0, 0)', v: ['z', '0', '0'] }
    ] : [
      { label: 'Rotation: (−y, x)', v: ['-y', 'x'] },
      { label: 'Position vector: (x, y)', v: ['x', 'y'] },
      { label: 'Uniform along x: (1, 0)', v: ['1', '0'] },
      { label: 'Line source: r / |r|²', v: ['x/(x^2+y^2)', 'y/(x^2+y^2)'] },
      { label: 'Shear: (y, 0)', v: ['y', '0'] },
      { label: 'Saddle: (x, −y)', v: ['x', '-y'] }
    ];
    cartFields.forEach(cf => out.push({
      group: 'Cartesian fields → covariant components V_i = E_i·V', label: cf.label, kind: 'cov',
      build: () => {
        // V_i = Σ_a (∂x^a/∂u^i) V^a(x(u))
        const sub = s => math.parse(s).transform((nd, path, parent) => {
          if (nd.type !== 'SymbolNode' || (parent && parent.type === 'FunctionNode' && path === 'fn')) return nd;
          const a = AXES.indexOf(nd.name);
          return a >= 0 && a < n ? new math.ParenthesisNode(sys.X[a]) : nd;
        });
        const ctx = { names: sys.names, samples: sys._samples(7, 2024) };
        return [...Array(n)].map((_, i) => {
          const terms = [];
          for (let a = 0; a < n; a++) {
            if (cf.v[a] === '0') continue;
            terms.push('(' + sys.dX[a][i].toString() + ')*(' + sub(cf.v[a]).toString() + ')');
          }
          if (!terms.length) return '0';
          const nd = CV.simplifyVerified(math.parse(terms.join('+')), ctx);
          return CV.isZeroNode(nd) ? '0' : CV.nodeStr(nd);
        });
      }
    }));
    return out;
  };

  /** Default field for a system: rotation-like if there is a periodic coordinate, else along u^1. */
  CV.defaultField = function (sys) {
    const n = sys.n;
    if (sys.cnames[0] === 'x' && sys.cnames[1] === 'y') return { kind: 'con', exprs: n === 3 ? ['-y', 'x', '0'] : ['-y', 'x'] };
    const p = sys.coords.findIndex(c => c.periodic);
    const k = p >= 0 ? p : 0;
    return { kind: 'con', exprs: [...Array(n)].map((_, i) => (i === k ? '1' : '0')) };
  };

  /* ------------------------------------------------------------- sampling */
  /**
   * Map a lattice of Cartesian points back to coordinates. dims = [nx, ny(, nz)], pointAt(idx)
   * gives the target; neighbours (previous index along each axis) seed the solver, so a sweep
   * costs ~1 short solve per point. Points not covered by the system give null.
   */
  CV.invertLattice = function (sys, dims, pointAt, extraSeeds, maxIt) {
    const total = dims.reduce((a, b) => a * b, 1);
    const out = new Array(total).fill(null);
    const strides = [1, dims[0], dims[0] * (dims[1] || 1)];
    const idx = new Array(dims.length).fill(0);
    const seeds0 = (extraSeeds || []).filter(s => s && s.every(Number.isFinite));
    let rot = 0;
    for (let t = 0; t < total; t++) {
      let r = t;
      for (let a = 0; a < dims.length; a++) { idx[a] = r % dims[a]; r = Math.floor(r / dims[a]); }
      const p = pointAt(idx);
      const scale = Math.max(1, Math.hypot.apply(null, p));
      const tol = 1e-7 * scale;
      const seeds = [];
      for (let a = 0; a < dims.length; a++) if (idx[a] > 0 && out[t - strides[a]]) seeds.push(out[t - strides[a]]);
      let it = maxIt || 25;
      if (!seeds.length && seeds0.length) { seeds.push(seeds0[rot++ % seeds0.length]); it = 14; }
      for (const s0 of seeds) {
        const res = sys.invert(p, s0, null, it);
        if (res.err < tol && res.u.every(Number.isFinite)) { out[t] = res.u; break; }
      }
    }
    return out;
  };

  /**
   * 3D arrow samples. Surfaces: a regular coordinate grid anchored to multiples of a quantized
   * step (≈ spacing d in space), so the points glide with a moving surface instead of being
   * re-picked. Lattice: Cartesian cells of the visible box. The length/colour reference (mref)
   * comes from a lattice over the visible box only - it does not depend on P or on the surfaces.
   * opts: {sample: 'surf'|'lattice'|'both', cache: {}}. Returns {pts, d, mref, fallback}.
   */
  CV.fieldSamples3D = function (sys, field, st, C, R, density, opts) {
    opts = opts || {};
    const cache = opts.cache || {};
    const sample = opts.sample || 'surf';
    const d = 2 * R / Math.max(2, density);
    const inBox = x => Math.abs(x[0] - C[0]) <= R && Math.abs(x[1] - C[1]) <= R && Math.abs(x[2] - C[2]) <= R;
    const boxKey = [field.sig, sys.pvals.join(','), R, C.join(',')].join('|');
    const latSeeds = [sys.defaultPoint()];
    for (let q = 0; q < 8; q++) latSeeds.push(st.vis.map(([lo, hi], i) => lo + (hi - lo) * (((q >> i) & 1) * 0.5 + 0.25)));
    const lattice = N => {
      const key = boxKey + '|' + N;
      if (cache.lat && cache.lat.key === key) return cache.lat.list;
      const cell = 2 * R / N;
      const at = idx => [C[0] - R + cell * (idx[0] + 0.5), C[1] - R + cell * (idx[1] + 0.5), C[2] - R + cell * (idx[2] + 0.5)];
      const U = CV.invertLattice(sys, [N, N, N], at, latSeeds, 25);
      const list = [];
      U.forEach((u, t) => {
        if (!u) return;
        const s = field.sample(u);
        if (s.ok) list.push({ x: at([t % N, Math.floor(t / N) % N, Math.floor(t / (N * N))]), u, s, tail: false });
      });
      if (N !== 5) cache.lat = { key, list }; else cache.ref = { key, list };
      return list;
    };
    const refList = () => (cache.ref && cache.ref.key === boxKey + '|5' ? cache.ref.list : lattice(5));

    const pts = [];
    const active = [0, 1, 2].filter(i => st.surfOn[i]);
    const fallback = sample === 'surf' && !active.length;
    if (sample !== 'lattice' && active.length) {
      const hash = new PointHash(d, 3);
      const u = [0, 0, 0];
      const skey = [field.sys.id, sys.pvals.join(','), density].join('|');
      if (!cache.steps || cache.steps.key !== skey) cache.steps = { key: skey, map: new Map() };
      const steps = cache.steps.map;
      for (const i of active) {
        const [j, k] = [0, 1, 2].filter(t => t !== i);
        u[i] = st.consts[i];
        // mean speed |∂x/∂u^dir| of the part inside the box -> step giving ~d in space
        const stepFor = (dir, other) => {
          const [a0, a1] = st.vis[dir], [b0, b1] = st.vis[other];
          let L = 0, Pm = 0;
          const M = 48;
          for (let q = 0; q < 5; q++) {
            u[other] = b0 + (b1 - b0) * (q + 0.5) / 5;
            let prev = null, pu = 0;
            for (let m = 0; m <= M; m++) {
              u[dir] = a0 + (a1 - a0) * m / M;
              const x = sys.pos(u);
              const ok = x.every(Number.isFinite) && inBox(x);
              if (ok && prev) { L += Math.hypot(x[0] - prev[0], x[1] - prev[1], x[2] - prev[2]); Pm += u[dir] - pu; }
              prev = ok ? x : null; pu = u[dir];
            }
          }
          if (!(L > 0) || !(Pm > 0)) return null;
          const raw = d / (L / Pm);
          // quantized (steps of √2) with hysteresis: while P is dragged the grid keeps its step,
          // it is re-chosen only when the wanted spacing is off by more than ×1.6
          const hk = i + ':' + dir;
          const prev = steps.get(hk);
          let s = prev && raw < prev * 1.6 && raw > prev / 1.6 ? prev : Math.pow(2, Math.round(2 * Math.log2(raw)) / 2);
          steps.set(hk, s);
          const c = sys.coords[dir];
          const [lo, hi] = sys.range(dir);
          if (c.periodic) { const per = hi - lo, n = Math.max(1, Math.round(per / s)); return { s: per / n, anchor: lo }; }
          return { s, anchor: 0 };
        };
        const sj = stepFor(j, k), sk = stepFor(k, j);
        if (!sj || !sk) continue;
        const range = (st2, [lo, hi]) => {
          const a = st2.anchor + Math.ceil((lo - st2.anchor) / st2.s - 1e-9) * st2.s;
          return { a, n: Math.max(0, Math.floor((hi - a) / st2.s + 1e-9) + 1) };
        };
        let rj = range(sj, st.vis[j]), rk = range(sk, st.vis[k]);
        if (rj.n * rk.n > 60000) continue; // degenerate (singular) parametrisation
        for (let a = 0; a < rj.n; a++) {
          u[j] = rj.a + a * sj.s;
          for (let b = 0; b < rk.n; b++) {
            u[k] = rk.a + b * sk.s;
            const x = sys.pos(u);
            if (!x.every(Number.isFinite) || !inBox(x) || hash.near(x, d * 0.7)) continue;
            const s = field.sample(u);
            if (!s.ok) continue;
            hash.add(x);
            pts.push({ x, u: u.slice(), s, tail: true });
          }
        }
      }
    }
    if (sample !== 'surf' || fallback) lattice(Math.max(3, Math.round(density * 0.55))).forEach(p => pts.push(p));
    let mref = CV.quantile(refList().map(p => p.s.mag), 0.9);
    if (!(mref > 0)) mref = CV.quantile(pts.map(p => p.s.mag), 0.9);
    if (!(mref > 0)) mref = 1;
    return { pts, d, mref, fallback };
  };

  /** Spatial hash for "is there a point closer than d" queries (2D or 3D). */
  class PointHash {
    constructor(cell, dim) { this.c = cell; this.dim = dim; this.m = new Map(); }
    _k(ix, iy, iz) { return ix + ',' + iy + ',' + iz; }
    add(x, tag) {
      const c = this.c;
      const k = this._k(Math.floor(x[0] / c), Math.floor(x[1] / c), this.dim === 3 ? Math.floor(x[2] / c) : 0);
      let a = this.m.get(k);
      if (!a) { a = []; this.m.set(k, a); }
      a.push({ x, tag });
    }
    /** true if a point (with tag !== skipTag) lies within d (d <= cell). */
    near(x, d, skip) {
      const c = this.c, dz = this.dim === 3 ? 1 : 0;
      const ix = Math.floor(x[0] / c), iy = Math.floor(x[1] / c), iz = this.dim === 3 ? Math.floor(x[2] / c) : 0;
      const d2 = d * d;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -dz; e <= dz; e++) {
        const L = this.m.get(this._k(ix + a, iy + b, iz + e));
        if (!L) continue;
        for (const q of L) {
          if (skip && skip(q.tag)) continue;
          let s = 0;
          for (let t = 0; t < this.dim; t++) s += (q.x[t] - x[t]) * (q.x[t] - x[t]);
          if (s < d2) return true;
        }
      }
      return false;
    }
  }
  CV.PointHash = PointHash;

  /**
   * Evenly spaced streamlines (Jobard–Lefer): seeds are tried in order, a line is started only
   * at least dsep from existing lines and stops when it comes closer than dtest to any line.
   * inBox(x) limits the region. Returns [[{x, mag}], ...].
   */
  CV.evenStreamlines = function (field, seeds, opts) {
    const { dsep, h, inBox, minMag } = opts;
    const dim = field.n;
    const dtest = opts.dtest || dsep * 0.5;
    const maxPts = opts.maxPts || 40000;
    const maxSteps = opts.maxSteps || 1500;
    const hash = new PointHash(dsep, dim);
    const lines = [];
    let budget = maxPts;
    const t0 = performance.now();
    for (const u0 of seeds) {
      if (budget <= 0 || performance.now() - t0 > (opts.timeBudget || 220)) break;
      if (!u0) continue;
      const x0 = field.sys.pos(u0);
      if (!x0.every(Number.isFinite) || !inBox(x0) || hash.near(x0, dsep)) continue;
      const id = lines.length;
      const halves = [];
      for (const sgn of [1, -1]) {
        let count = 0;
        const local = [];
        const pts = field.trace(u0, h, sgn, Math.min(maxSteps, budget), minMag, x => {
          if (!inBox(x)) return false;
          // collide with other lines, or with this line's older part (closed orbits)
          // (ignored: this half's last few points, and the other half near the shared seed)
          if (hash.near(x, dtest, tag => tag.id === id && (tag.half === sgn ? tag.k >= count - 8 : count <= 8))) return false;
          count++;
          local.push(x);
          if (count % 2 === 0) hash.add(x, { id, half: sgn, k: count });
          return true;
        });
        budget -= pts.length;
        halves.push(pts);
      }
      const line = halves[1].slice(1).reverse().concat(halves[0]);
      if (line.length >= 3) lines.push(line);
    }
    return lines;
  };
})();
