/* Space: a coordinate patch with a metric g_ij(u), given either directly (def.metric, upper
   triangle as math.js strings) or as the metric induced by an embedding r(u) in R^3
   (def.embed = [x, y, z], 2 coordinates). Wraps the numeric CV.Metric, coordinate ranges
   (numbers, inf, or expressions in the parameters), lazy symbolic tensors and, for embedded
   surfaces, fast position/Jacobian evaluation for the 3D view. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const P = s => math.parse(String(s));
  const par = nd => '(' + nd.toString() + ')';
  const isZ = nd => !nd || CV.isZeroNode(nd);

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Symbolic inverse of a small symmetric matrix of nodes (adjugate / det), simplified with simp. */
  function symInverse(g, simp) {
    const n = g.length;
    const diag = g.every((row, i) => row.every((v, j) => i === j || isZ(v)));
    if (diag) {
      return {
        det: simp(P(g.map((r, i) => par(r[i])).join('*'))),
        gi: g.map((r, i) => r.map((v, j) => (i === j ? simp(P('1/' + par(v))) : CV.ZERO))),
        diag: true
      };
    }
    // Leibniz expansion for the determinant / cofactors (n <= 4)
    const perms = m => {
      if (m === 1) return [[[0], 1]];
      const out = [];
      perms(m - 1).forEach(([p, s]) => {
        for (let k = 0; k <= p.length; k++) {
          const q = p.slice(0, k).concat([m - 1], p.slice(k));
          out.push([q, s * ((p.length - k) % 2 ? -1 : 1)]);
        }
      });
      return out;
    };
    const detOf = (rows, cols) => {
      const m = rows.length;
      if (!m) return '1';
      const t = [];
      perms(m).forEach(([p, s]) => {
        const f = p.map((c, r) => g[rows[r]][cols[c]]);
        if (f.some(isZ)) return;
        t.push((s < 0 ? '-' : '+') + f.map(par).join('*'));
      });
      return t.length ? t.join('') : '0';
    };
    const all = [...Array(n).keys()];
    const det = simp(P(detOf(all, all)));
    const gi = [...Array(n)].map(() => new Array(n).fill(CV.ZERO));
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
      const cof = detOf(all.filter(r => r !== j), all.filter(c => c !== i));
      const sgn = (i + j) % 2 ? '-' : '';
      gi[i][j] = gi[j][i] = cof === '0' ? CV.ZERO : simp(P(sgn + '(' + cof + ')/' + par(det)));
    }
    return { det, gi, diag: false };
  }
  CV.symInverse = symInverse;

  /** Eigenvalues of a small symmetric matrix (cyclic Jacobi rotations). */
  CV.symEigenvalues = function (M) {
    const n = M.length;
    const A = M.map(r => r.slice());
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] * A[p][q];
      if (off < 1e-30) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k][p], akq = A[k][q];
          A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k], aqk = A[q][k];
          A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk;
        }
      }
    }
    return A.map((r, i) => r[i]);
  };

  class Space {
    constructor(def) {
      this.def = def;
      this.id = def.id;
      this.name = def.name;
      const n = (this.n = (def.coords || []).length);
      if (n < 2 || n > 4) throw new Error('Need 2 to 4 coordinates');
      this.coords = def.coords.map(c => Object.assign({}, c));
      this.params = (def.params || []).map(p => Object.assign({}, p));
      this.cnames = this.coords.map(c => c.n);
      this.pnames = this.params.map(p => p.n);
      this.names = this.cnames.concat(this.pnames);
      const seen = new Set();
      this.names.forEach(nm => {
        if (!CV.isValidName(nm)) throw new Error('Invalid or reserved name: "' + nm + '"');
        if (seen.has(nm)) throw new Error('Duplicate name: "' + nm + '"');
        seen.add(nm);
      });
      const checkSyms = (node, what) => CV.symbolsOf(node).forEach(s => {
        if (!seen.has(s)) throw new Error(what + ': unknown symbol "' + s + '"');
      });
      const parse = (s, what) => {
        let node;
        try { node = P(s === '' || s === undefined || s === null ? '0' : s); } catch (e) { throw new Error(what + ': ' + e.message); }
        checkSyms(node, what);
        return node;
      };
      this.embedded = !!def.embed;
      if (def.embed) {
        if (n !== 2) throw new Error('An embedding r(u, v) needs exactly 2 coordinates');
        if (def.embed.length !== 3) throw new Error('An embedding needs x, y and z');
        this.X = def.embed.map((s, a) => CV.cleanNode(parse(s, ['x', 'y', 'z'][a])));
        this.dX = this.X.map(x => this.cnames.map(c => CV.cleanNode(math.derivative(x, c, { simplify: false }))));
        // induced metric a_ij = sum_a dX^a/du^i dX^a/du^j (raw, simplified later on demand)
        this.gRaw = [...Array(n)].map((_, i) => [...Array(n)].map((__, j) => {
          const t = [];
          for (let a = 0; a < 3; a++) {
            if (isZ(this.dX[a][i]) || isZ(this.dX[a][j])) continue;
            t.push(par(this.dX[a][i]) + '*' + par(this.dX[a][j]));
          }
          return t.length ? CV.cleanNode(P(t.join('+'))) : CV.ZERO;
        }));
        const vm = CV.jsVarMap(this.names);
        const decl = this.names.map((nm, k) => 'const _v' + k + '=V[' + k + '];').join('');
        const parts = this.X.map(x => CV.toJS(x, vm));
        const jparts = [];
        for (let a = 0; a < 3; a++) for (let i = 0; i < 2; i++) jparts.push(isZ(this.dX[a][i]) ? '0' : CV.toJS(this.dX[a][i], vm));
        // second derivatives d²r/du^α du^β (packed per axis: 11, 12, 22) for curves on the surface
        const hparts = [];
        for (let a = 0; a < 3; a++) for (const [i, j] of [[0, 0], [0, 1], [1, 1]]) {
          const d = isZ(this.dX[a][i]) ? CV.ZERO : CV.cleanNode(math.derivative(this.dX[a][i], this.cnames[j], { simplify: false }));
          hparts.push(isZ(d) ? '0' : CV.toJS(d, vm));
        }
        /* eslint-disable no-new-func */
        this._pos = new Function('H', 'return function(V){' + decl + 'return [' + parts.join(',') + '];}')(CV.H);
        this._jac = new Function('H', 'return function(V){' + decl + 'return [' + jparts.join(',') + '];}')(CV.H);
        this._hess = new Function('H', 'return function(V){' + decl + 'return [' + hparts.join(',') + '];}')(CV.H);
        /* eslint-enable no-new-func */
      } else {
        if (!def.metric) throw new Error('Give either the metric components or an embedding');
        this.gRaw = [...Array(n)].map((_, i) => [...Array(n)].map((__, j) => {
          const a = Math.min(i, j), b = Math.max(i, j);
          const row = def.metric[a] || [];
          // rows may hold only the upper triangle (row a starts at column a) or full rows
          const s = row.length === n ? row[b] : row[b - a];
          return parse(s, 'g_' + this.cnames[a] + this.cnames[b]);
        }));
      }
      this.metric = new CV.Metric({ cnames: this.cnames, pnames: this.pnames, g: this.gRaw });
      this._bounds = this.coords.map(c => [c.min, c.max].map((b, side) => {
        const inf = CV.infBound(b);
        if (inf !== null) return () => inf;
        if (b === null || b === undefined || b === '') return () => (side ? Infinity : -Infinity);
        if (typeof b === 'number') return () => b;
        const node = P(b);
        CV.symbolsOf(node).forEach(s => { if (!this.pnames.includes(s)) throw new Error('Range of ' + c.n + ': unknown symbol "' + s + '"'); });
        return CV.compileNode(node, this.pnames);
      }));
      this.pvals = this.params.map(p => Number(p.value));
      this.metric.setParams(this.pvals);
      this._sym = null;
      this._V = new Array(this.names.length).fill(0);
    }

    setParam(k, v) { this.pvals[k] = v; this.metric.setParams(this.pvals); this._sigCache = null; this._iK = null; }

    range(i) { return this._bounds[i].map(f => f(this.pvals)); }

    /** Finite interval for sampling / default views. */
    sampleRange(i) {
      let [lo, hi] = this.range(i);
      const d = Number(this.coords[i].def);
      const c = Number.isFinite(d) ? d : (Number.isFinite(lo) ? lo + 1 : Number.isFinite(hi) ? hi - 1 : 0);
      if (!Number.isFinite(lo)) lo = Math.min(c, Number.isFinite(hi) ? hi : c) - 2.5;
      if (!Number.isFinite(hi)) hi = Math.max(c, lo) + 2.5;
      return [lo, hi];
    }

    defaultPoint() {
      return this.coords.map((c, i) => {
        const [lo, hi] = this.range(i);
        const v = Number(c.def);
        if (Number.isFinite(v)) return Math.min(hi, Math.max(lo, v));
        const [a, b] = this.sampleRange(i);
        return (a + b) / 2;
      });
    }

    wrap(i, v) {
      if (!this.coords[i].periodic) return v;
      const [lo, hi] = this.range(i);
      const w = hi - lo;
      return lo + ((((v - lo) % w) + w) % w);
    }

    /** Inside the coordinate domain (closed for finite bounds) and the metric is usable. */
    inDomain(u) {
      for (let i = 0; i < this.n; i++) {
        if (this.coords[i].periodic) continue;
        const [lo, hi] = this.range(i);
        if (u[i] < lo || u[i] > hi) return false;
      }
      return true;
    }

    /** Signature of g at u: counts of positive, negative and (numerically) zero eigenvalues. */
    signature(u) {
      const ev = CV.symEigenvalues(this.metric.gamma(u).g);
      const sc = Math.max(1e-300, ...ev.map(Math.abs));
      let pos = 0, neg = 0, zero = 0;
      ev.forEach(l => { if (Math.abs(l) < 1e-10 * sc) zero++; else if (l > 0) pos++; else neg++; });
      return { pos, neg, zero, ev };
    }

    /** Embedding (surfaces only): Cartesian position and Jacobian columns at u. */
    pos(u) {
      const V = this._V;
      for (let i = 0; i < this.n; i++) V[i] = u[i];
      for (let k = 0; k < this.pvals.length; k++) V[this.n + k] = this.pvals[k];
      return this._pos(V);
    }
    jac(u) {
      const V = this._V;
      for (let i = 0; i < this.n; i++) V[i] = u[i];
      for (let k = 0; k < this.pvals.length; k++) V[this.n + k] = this.pvals[k];
      const d = this._jac(V);
      return [[d[0], d[2], d[4]], [d[1], d[3], d[5]]]; // E_i (Cartesian)
    }

    /**
     * Fast evaluator u -> curvature scalar for backgrounds: 'K' (2D), 'scalar' or 'kretschmann'.
     * Uses the compiled symbolic expression once the symbolic curvature is known (orders of
     * magnitude faster than the numeric tensor), the numeric route until then.
     * Returns {f, symbolic}.
     */
    curvatureFn(mode) {
      this._cfn = this._cfn || {};
      const S = this._sym && this._sym.curvature, B = this._sym && this._sym.basic;
      const symReady = !!(S && S.__done && B && B.__done);
      const key = mode + (symReady ? ':sym' : ':num');
      if (this._cfn[key]) return this._cfn[key];
      const V = new Array(this.names.length).fill(0);
      const wrap = g => u => {
        for (let i = 0; i < this.n; i++) V[i] = u[i];
        for (let k = 0; k < this.pvals.length; k++) V[this.n + k] = this.pvals[k];
        return g(V);
      };
      let out = null;
      if (symReady) {
        try {
          const R = S.__val, b = B.__val;
          let node = null;
          if (mode === 'K' && R.K) node = R.K;
          else if (mode === 'scalar') node = R.scalar;
          else if (mode === 'kretschmann' && b.diag) {
            // diagonal metric: R_abcd R^abcd = 4 Σ_(ab)<=(cd) m R_abcd² g^aa g^bb g^cc g^dd, m = 1 or 2
            const terms = [];
            R.Rlow.forEach(c => {
              if (CV.isZeroNode(c.node)) return;
              const [p, q, r, s] = c.idx;
              const m = (p === r && q === s) ? 4 : 8;
              terms.push(m + '*(' + c.node.toString() + ')^2*' + [p, q, r, s].map(i => '(' + b.gi[i][i].toString() + ')').join('*'));
            });
            node = math.parse(terms.length ? terms.join('+') : '0');
          }
          if (node) out = { f: wrap(CV.compileNode(node, this.names)), symbolic: true };
        } catch (e) { out = null; }
      }
      if (!out) {
        const m = this.metric;
        out = { symbolic: false, f: mode === 'K'
          ? (this.embedded ? (u => this.formsK(u)) : (u => m.gaussK(u)))
          : mode === 'kretschmann'
            ? (u => { const r = m.at(u, { kretschmann: true }); return r.ok ? r.kretschmann : NaN; })
            : (u => { const r = m.at(u); return r.ok ? r.scalar : NaN; }) };
      }
      this._cfn[key] = out;
      return out;
    }

    /** Fast Gaussian curvature K = det(b)/det(a) for embedded surfaces (uses 1st & 2nd derivs of r, zero allocations). */
    formsK(u) {
      const V = this._V;
      for (let i = 0; i < this.n; i++) V[i] = u[i];
      for (let k = 0; k < this.pvals.length; k++) V[this.n + k] = this.pvals[k];
      const d = this._jac(V), h = this._hess(V);
      const e0x = d[0], e1x = d[1], e0y = d[2], e1y = d[3], e0z = d[4], e1z = d[5];
      const cx = e0y * e1z - e0z * e1y, cy = e0z * e1x - e0x * e1z, cz = e0x * e1y - e0y * e1x;
      const A = cx * cx + cy * cy + cz * cz; // |E_1 x E_2|^2 = det(a)
      if (!(A > 0) || !Number.isFinite(A)) return NaN;
      const bt00 = cx * h[0] + cy * h[3] + cz * h[6];
      const bt01 = cx * h[1] + cy * h[4] + cz * h[7];
      const bt11 = cx * h[2] + cy * h[5] + cz * h[8];
      return (bt00 * bt11 - bt01 * bt01) / (A * A);
    }

    /** Embedding: second derivatives r_αβ (Cartesian 3-vectors) at u, as [[r11, r12], [r12, r22]]. */
    hess(u) {
      const V = this._V;
      for (let i = 0; i < this.n; i++) V[i] = u[i];
      for (let k = 0; k < this.pvals.length; k++) V[this.n + k] = this.pvals[k];
      const d = this._hess(V);
      const v = q => [d[q], d[3 + q], d[6 + q]];
      return [[v(0), v(1)], [v(1), v(2)]];
    }

    /**
     * Embedding: both fundamental forms at u. a_αβ = E_α·E_β (first), N = (E_1 × E_2)/|E_1 × E_2|,
     * b_αβ = N·∂²r/∂u^α∂u^β (second), K = det b / det a, H = ½ a^αβ b_αβ, principal κ₁ ≥ κ₂.
     */
    forms(u) {
      const E = this.jac(u), Hs = this.hess(u);
      const C = [E[0][1] * E[1][2] - E[0][2] * E[1][1], E[0][2] * E[1][0] - E[0][0] * E[1][2], E[0][0] * E[1][1] - E[0][1] * E[1][0]];
      const d3 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      const L = Math.sqrt(d3(C, C));
      if (!(L > 0) || !Number.isFinite(L)) return { ok: false };
      const N = C.map(x => x / L);
      const a = [[d3(E[0], E[0]), d3(E[0], E[1])], [d3(E[1], E[0]), d3(E[1], E[1])]];
      const b = [[d3(Hs[0][0], N), d3(Hs[0][1], N)], [d3(Hs[1][0], N), d3(Hs[1][1], N)]];
      const A = a[0][0] * a[1][1] - a[0][1] * a[1][0];
      const B = b[0][0] * b[1][1] - b[0][1] * b[1][0];
      const K = B / A;
      const H = (a[1][1] * b[0][0] - 2 * a[0][1] * b[0][1] + a[0][0] * b[1][1]) / (2 * A);
      const sq = Math.sqrt(Math.max(0, H * H - K));
      return { ok: true, E, N, a, b, A, B, K, H, k1: H + sq, k2: H - sq };
    }

    _samples(count, seed) {
      const rnd = mulberry32(seed || 12345);
      const out = [];
      for (let s = 0; s < count; s++) {
        const pv = this.pvals.map(v => (v === 0 ? 0.3 + rnd() : v * (0.85 + 0.3 * rnd())));
        const saved = this.pvals;
        this.pvals = pv;
        const coords = this.coords.map((c, i) => {
          const [lo, hi] = this.sampleRange(i);
          return lo + (hi - lo) * (0.15 + 0.7 * rnd());
        });
        this.pvals = saved;
        out.push(coords.concat(pv));
      }
      return out;
    }

    /** Lazy symbolic tensors: 'basic' (g, g^-1, det), 'christoffel', 'curvature', 'forms' (embedded surfaces: N, b_αβ, K, H). */
    symbolic(part, onProgress) {
      if (!this._sym) this._sym = {};
      const S = this._sym;
      if (S[part]) return S[part];
      const ctx = { names: this.names, samples: this._samples(7, 2024), maxLen: 1400 };
      const simp = nd => { try { return CV.simplifyVerified(nd, ctx); } catch (e) { return nd; } };
      let job;
      if (part === 'basic') {
        job = (async () => {
          const n = this.n;
          const g = [...Array(n)].map(() => new Array(n));
          let done = 0;
          for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
            g[i][j] = g[j][i] = isZ(this.gRaw[i][j]) ? CV.ZERO : simp(this.gRaw[i][j]);
            done++;
            if (onProgress) onProgress(done / (n * (n + 1)), 'metric');
            await new Promise(r => setTimeout(r, 0));
          }
          const { det, gi, diag } = symInverse(g, simp);
          // upgrade numeric metric to the simplified symbolic g (orders of magnitude smaller/faster _f1, _f2)
          try { this.metric.recompile(g); } catch (e) { /* keep original compiled metric */ }
          if (onProgress) onProgress(1, 'inverse metric');
          return { g, gi, det, diag };
        })();
      } else if (part === 'christoffel') {
        job = (async () => {
          const b = await this.symbolic('basic');
          return CV.tensor.christoffelSym({ g: b.g, gi: b.gi, cnames: this.cnames, ctx, onProgress });
        })();
      } else if (part === 'forms') {
        // embedded surfaces: unit normal and the second fundamental form (the first one is g itself)
        job = (async () => {
          if (!this.embedded) throw new Error('No embedding: the second fundamental form does not exist');
          const B = await this.symbolic('basic');
          const e = this.dX, cn = this.cnames;
          const tick = () => new Promise(r => setTimeout(r, 0));
          const total = 8;
          let done = 0;
          const step = async lbl => { done++; if (onProgress) onProgress(done / total, lbl); await tick(); };
          const C = [[1, 2], [2, 0], [0, 1]].map(([p, q]) => {
            const t = [];
            if (!isZ(e[p][0]) && !isZ(e[q][1])) t.push('+' + par(e[p][0]) + '*' + par(e[q][1]));
            if (!isZ(e[q][0]) && !isZ(e[p][1])) t.push('-' + par(e[q][0]) + '*' + par(e[p][1]));
            return t.length ? simp(P(t.join(''))) : CV.ZERO;
          });
          await step('normal');
          const sqrtA = simp(P('sqrt(' + par(B.det) + ')'));
          const Bt = [[null, null], [null, null]];
          for (let p = 0; p < 2; p++) for (let q = p; q < 2; q++) {
            const t = [];
            for (let ax = 0; ax < 3; ax++) {
              if (isZ(C[ax]) || isZ(e[ax][p])) continue;
              const dd = math.derivative(e[ax][p], cn[q], { simplify: false });
              if (isZ(dd)) continue;
              t.push(par(C[ax]) + '*' + par(dd));
            }
            Bt[p][q] = Bt[q][p] = t.length ? simp(P(t.join('+'))) : CV.ZERO;
            await step('second form');
          }
          const over = x => (isZ(x) ? CV.ZERO : simp(P(par(x) + '/' + par(sqrtA))));
          const N = C.map(over);
          await step('unit normal');
          const b = Bt.map(r => r.map(over));
          await step('second form');
          const g = B.g, zb = x => (isZ(x) ? '0' : par(x));
          const K = simp(P('(' + zb(Bt[0][0]) + '*' + zb(Bt[1][1]) + '-' + zb(Bt[0][1]) + '^2)/' + par(B.det) + '^2'));
          await step('K');
          const H = simp(P('(' + par(g[1][1]) + '*' + zb(b[0][0]) + '-2*' + par(g[0][1]) + '*' + zb(b[0][1]) + '+' + par(g[0][0]) + '*' + zb(b[1][1]) + ')/(2*' + par(B.det) + ')'));
          await step('H');
          return { N, b, K, H, sqrtA };
        })();
      } else {
        job = (async () => {
          const b = await this.symbolic('basic');
          const c = await this.symbolic('christoffel');
          return CV.tensor.riemannSym({ g: b.g, gi: b.gi, Gamma: c.Gamma, cnames: this.cnames, ctx, onProgress });
        })();
      }
      S[part] = job;
      job.then(v => { job.__done = true; job.__val = v; }, () => { if (this._sym) delete this._sym[part]; });
      return job;
    }
  }

  CV.Space = Space;
})();
