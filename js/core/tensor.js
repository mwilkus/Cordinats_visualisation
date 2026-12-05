/* Metric-only differential geometry, shared by every page.

   Everything here starts from a metric g_ij(u) (any dimension n = 2..4, any signature);
   nothing assumes an embedding in Euclidean space. Conventions follow Heinbockel,
   "Introduction to Tensor Calculus and Continuum Mechanics":
     Γ^k_ij  = g^kl [ij, l],  [ij, l] = ½ (∂_i g_jl + ∂_j g_il − ∂_l g_ij)           (1.4.x)
     R^σ_ijk = ∂_j Γ^σ_ik − ∂_k Γ^σ_ij + Γ^m_ik Γ^σ_mj − Γ^m_ij Γ^σ_mk                 (1.4.33)
     R_hijk  = g_hσ R^σ_ijk                                                            (1.4.34)
     Ricci   R_ij = R^s_ijs  (Exercise 1.5-23; many relativity texts use R^s_isj = −R_ij)
     R = g^ij R_ij,  Einstein G_ij = R_ij − ½ g_ij R
     n = 2:  K = R_1212 / g   (Gaussian curvature, 1.5.110)
   With these conventions a sphere of radius a has R_1212 = a² sin²θ and K = 1/a².

   Provides
     CV.tensor.det / inv / solve        dense linear algebra for any n
     CV.tensor.christoffelSym(...)      symbolic Γ from symbolic g, g^-1
     CV.tensor.riemannSym(...)          symbolic R_hijk (independent components), Ricci, R, G_ij, K
     CV.Metric                          compiled numeric metric: g, ∂g, ∂∂g -> Γ, ∂Γ, Riemann, Ricci, K
     CV.tensor.integrate(...)           adaptive Dormand-Prince RK5(4) integrator
     CV.Metric#geodesic / transport     geodesics and parallel transport (with holonomy helpers) */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});

  /* ------------------------------------------------------- linear algebra */
  /** LU decomposition with partial pivoting. Returns {LU, piv, sign} or null when singular. */
  function lu(M) {
    const n = M.length;
    const A = M.map(r => r.slice());
    const piv = [...Array(n).keys()];
    let sign = 1;
    let scale = 0;
    A.forEach(r => r.forEach(v => { scale = Math.max(scale, Math.abs(v)); }));
    if (!(scale > 0) || !Number.isFinite(scale)) return null;
    for (let k = 0; k < n; k++) {
      let p = k, best = Math.abs(A[k][k]);
      for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > best) { best = Math.abs(A[i][k]); p = i; }
      if (!(best > 1e-14 * scale)) return null;
      if (p !== k) { [A[p], A[k]] = [A[k], A[p]]; [piv[p], piv[k]] = [piv[k], piv[p]]; sign = -sign; }
      for (let i = k + 1; i < n; i++) {
        const f = (A[i][k] /= A[k][k]);
        for (let j = k + 1; j < n; j++) A[i][j] -= f * A[k][j];
      }
    }
    return { LU: A, piv, sign };
  }
  function det(M) {
    const n = M.length;
    if (n === 1) return M[0][0];
    if (n === 2) return M[0][0] * M[1][1] - M[0][1] * M[1][0];
    if (n === 3) {
      return M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
        M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
        M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    }
    const d = lu(M);
    if (!d) return 0;
    let p = d.sign;
    for (let i = 0; i < n; i++) p *= d.LU[i][i];
    return p;
  }
  function luSolve(d, b) {
    const n = b.length, { LU, piv } = d;
    const x = piv.map(p => b[p]);
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) x[i] -= LU[i][j] * x[j];
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) x[i] -= LU[i][j] * x[j];
      x[i] /= LU[i][i];
    }
    return x;
  }
  /** Inverse matrix, or null when (numerically) singular. */
  function inv(M) {
    const n = M.length;
    if (n === 2) {
      const d = det(M);
      if (!(Math.abs(d) > 0)) return null;
      return [[M[1][1] / d, -M[0][1] / d], [-M[1][0] / d, M[0][0] / d]];
    }
    const d = lu(M);
    if (!d) return null;
    const cols = [];
    for (let j = 0; j < n; j++) cols.push(luSolve(d, [...Array(n)].map((_, i) => (i === j ? 1 : 0))));
    return [...Array(n)].map((_, i) => cols.map(c => c[i]));
  }
  function solve(A, b) { const d = lu(A); return d ? luSolve(d, b) : null; }
  const zeros = n => new Array(n).fill(0);
  const arr3 = (n, v) => [...Array(n)].map(() => [...Array(n)].map(() => new Array(n).fill(v === undefined ? 0 : v)));

  /** Index pairs (a<b) in lexicographic order, and the independent Riemann components
      R_{ab cd} with (a<b), (c<d), (ab) <= (cd). */
  function pairs(n) { const out = []; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) out.push([a, b]); return out; }
  function riemannIndex(n) {
    const P = pairs(n), out = [];
    for (let p = 0; p < P.length; p++) for (let q = p; q < P.length; q++) out.push([P[p][0], P[p][1], P[q][0], P[q][1]]);
    return out;
  }

  /* ------------------------------------------------------------- symbolic */
  const tickFn = () => new Promise(r => setTimeout(r, 0));
  class Cancelled extends Error { constructor() { super('cancelled'); this.cancelled = true; } }
  const par = nd => '(' + nd.toString() + ')';
  const isZ = nd => !nd || CV.isZeroNode(nd);

  /**
   * Symbolic Christoffel symbols of the second kind from a symbolic metric.
   * opts: {g, gi: n×n math.js nodes, cnames, ctx (simplifyVerified context), onProgress, cancelled()}
   * Returns {Gamma1: [l][i][j] strings|null, Gamma: [k][i][j] nodes}.
   */
  async function christoffelSym(opts) {
    const { g, gi, cnames, ctx } = opts;
    const n = cnames.length;
    const simp = node => CV.simplifyVerified(node, ctx);
    const dg = g.map(row => row.map(e => cnames.map(c => (isZ(e) ? CV.ZERO : math.derivative(e, c, { simplify: false })))));
    const G1 = [];
    for (let l = 0; l < n; l++) {
      G1.push([]);
      for (let i = 0; i < n; i++) {
        G1[l].push([]);
        for (let j = 0; j < n; j++) {
          const t = [];
          if (!isZ(dg[j][l][i])) t.push('+' + par(dg[j][l][i]));
          if (!isZ(dg[i][l][j])) t.push('+' + par(dg[i][l][j]));
          if (!isZ(dg[i][j][l])) t.push('-' + par(dg[i][j][l]));
          G1[l][i].push(t.length ? '(' + t.join('') + ')/2' : null);
        }
      }
    }
    const total = n * n * (n + 1) / 2;
    let done = 0;
    const G = arr3(n, null);
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
          if (opts.cancelled && opts.cancelled()) throw new Cancelled();
          const terms = [];
          for (let l = 0; l < n; l++) {
            if (isZ(gi[k][l]) || G1[l][i][j] === null) continue;
            terms.push(par(gi[k][l]) + '*' + G1[l][i][j]);
          }
          let node = CV.ZERO;
          if (terms.length) {
            try { node = simp(math.parse(terms.join('+'))); } catch (e) { node = math.parse(terms.join('+')); }
          }
          G[k][i][j] = G[k][j][i] = node;
          done++;
          if (opts.onProgress) opts.onProgress(done / total, 'Christoffel symbols');
          await tickFn();
        }
      }
    }
    return { Gamma1: G1, Gamma: G };
  }

  /**
   * Symbolic curvature from symbolic g, g^-1 and Γ.
   * Returns {Rup: [s][i][j][k] nodes (j<k filled, antisymmetric), Rlow: list of {idx:[h,i,j,k], node}
   * (independent components), ricci: n×n nodes, scalar, einstein: n×n nodes, K (n = 2 only)}.
   */
  async function riemannSym(opts) {
    const { g, gi, Gamma, cnames, ctx } = opts;
    const n = cnames.length;
    const simp = node => { try { return CV.simplifyVerified(node, ctx); } catch (e) { return node; } };
    const parseSimp = s => (s === '0' ? CV.ZERO : simp(math.parse(s)));
    const dG = Gamma.map(a => a.map(b => b.map(e => cnames.map(c => (isZ(e) ? CV.ZERO : math.derivative(e, c, { simplify: false }))))));
    const sum = terms => {
      const t = terms.filter(x => x);
      return t.length ? t.join('') : '0';
    };
    const nPairs = n * (n - 1) / 2;
    const ridx = riemannIndex(n);
    const total = n * n * nPairs + ridx.length + n * (n + 1) / 2 + 2;
    let done = 0;
    const step = async label => {
      if (opts.cancelled && opts.cancelled()) throw new Cancelled();
      done++;
      if (opts.onProgress) opts.onProgress(done / total, label);
      await tickFn();
    };
    // R^s_ijk for j<k
    const Rup = [...Array(n)].map(() => arr3(n, CV.ZERO));
    for (let s = 0; s < n; s++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = j + 1; k < n; k++) {
      const t = [];
      if (!isZ(dG[s][i][k][j])) t.push('+' + par(dG[s][i][k][j]));
      if (!isZ(dG[s][i][j][k])) t.push('-' + par(dG[s][i][j][k]));
      for (let m = 0; m < n; m++) {
        if (!isZ(Gamma[m][i][k]) && !isZ(Gamma[s][m][j])) t.push('+' + par(Gamma[m][i][k]) + '*' + par(Gamma[s][m][j]));
        if (!isZ(Gamma[m][i][j]) && !isZ(Gamma[s][m][k])) t.push('-' + par(Gamma[m][i][j]) + '*' + par(Gamma[s][m][k]));
      }
      const node = parseSimp(sum(t));
      Rup[s][i][j][k] = node;
      Rup[s][i][k][j] = isZ(node) ? CV.ZERO : simp(math.parse('-' + par(node)));
      await step('Riemann tensor');
    }
    // lowered independent components R_hijk = g_hs R^s_ijk
    const Rlow = [];
    for (const [h, i, j, k] of ridx) {
      const t = [];
      for (let s = 0; s < n; s++) if (!isZ(g[h][s]) && !isZ(Rup[s][i][j][k])) t.push('+' + par(g[h][s]) + '*' + par(Rup[s][i][j][k]));
      Rlow.push({ idx: [h, i, j, k], node: parseSimp(sum(t)) });
      await step('covariant Riemann');
    }
    // Ricci R_ij = R^s_ijs (symmetric)
    const ricci = [...Array(n)].map(() => new Array(n).fill(CV.ZERO));
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
      const t = [];
      for (let s = 0; s < n; s++) if (!isZ(Rup[s][i][j][s])) t.push('+' + par(Rup[s][i][j][s]));
      ricci[i][j] = ricci[j][i] = parseSimp(sum(t));
      await step('Ricci tensor');
    }
    const t = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (!isZ(gi[i][j]) && !isZ(ricci[i][j])) t.push('+' + par(gi[i][j]) + '*' + par(ricci[i][j]));
    }
    const scalar = parseSimp(sum(t));
    await step('scalar curvature');
    const einstein = [...Array(n)].map(() => new Array(n).fill(CV.ZERO));
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
      const parts = [];
      if (!isZ(ricci[i][j])) parts.push('+' + par(ricci[i][j]));
      if (!isZ(g[i][j]) && !isZ(scalar)) parts.push('-' + par(g[i][j]) + '*' + par(scalar) + '/2');
      einstein[i][j] = einstein[j][i] = parseSimp(sum(parts));
    }
    let K = null;
    if (n === 2) {
      const detS = par(g[0][0]) + '*' + par(g[1][1]) + '-' + par(g[0][1]) + '*' + par(g[1][0]);
      K = isZ(Rlow[0].node) ? CV.ZERO : parseSimp(par(Rlow[0].node) + '/(' + detS + ')');
    }
    await step('done');
    return { Rup, Rlow, ricci, scalar, einstein, K };
  }

  /* -------------------------------------------------------------- numeric */
  /**
   * Compiled numeric metric. def: {cnames, pnames, g: n×n math.js nodes or strings (symmetric)}.
   * pvals (parameter values) are set with setParams().
   */
  class Metric {
    constructor(def) {
      const n = (this.n = def.cnames.length);
      if (n < 1 || n > 4) throw new Error('Dimension must be 1–4');
      this.cnames = def.cnames.slice();
      this.pnames = (def.pnames || []).slice();
      this.names = this.cnames.concat(this.pnames);
      const node = x => (typeof x === 'string' ? math.parse(x) : x);
      this.gNodes = [...Array(n)].map((_, i) => [...Array(n)].map((__, j) => node(def.g[Math.min(i, j)][Math.max(i, j)])));
      const known = new Set(this.names);
      this.gNodes.forEach(r => r.forEach(nd => CV.symbolsOf(nd).forEach(s => {
        if (!known.has(s)) throw new Error('unknown symbol "' + s + '" in the metric');
      })));
      const vm = CV.jsVarMap(this.names);
      const decl = this.names.map((nm, k) => 'const _v' + k + '=V[' + k + '];').join('');
      const js = nd => (isZ(nd) ? '0' : CV.toJS(nd, vm));
      const d = (nd, c) => (isZ(nd) ? CV.ZERO : math.derivative(nd, c, { simplify: false }));
      const p1 = [], p2 = [];
      // layout: g_ij (i<=j), then ∂_k g_ij
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) p1.push(js(this.gNodes[i][j]));
      const dg = [];
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
        const row = this.cnames.map(c => d(this.gNodes[i][j], c));
        dg.push(row);
        row.forEach(x => p1.push(js(x)));
      }
      // ∂_k ∂_l g_ij (k<=l)
      dg.forEach(row => {
        for (let k = 0; k < n; k++) for (let l = k; l < n; l++) p2.push(js(isZ(row[k]) ? CV.ZERO : d(row[k], this.cnames[l])));
      });
      /* eslint-disable no-new-func */
      this._f1 = new Function('H', 'return function(V){' + decl + 'return [' + p1.join(',') + '];}')(CV.H);
      this._f2 = new Function('H', 'return function(V){' + decl + 'return [' + p2.join(',') + '];}')(CV.H);
      /* eslint-enable no-new-func */
      this.pvals = zeros(this.pnames.length);
      this._V = zeros(this.names.length);
      // packed index of the pair (i<=j)
      this._pi = [...Array(n)].map(() => zeros(n));
      let c = 0;
      for (let i = 0; i < n; i++) for (let j = i; j < n; j++) { this._pi[i][j] = this._pi[j][i] = c++; }
      this._np = c;
    }

    setParams(vals) { this.pvals = vals.slice(); }

    _fill(u) {
      const V = this._V;
      for (let i = 0; i < this.n; i++) V[i] = u[i];
      for (let k = 0; k < this.pvals.length; k++) V[this.n + k] = this.pvals[k];
      return V;
    }

    /** g, g^-1, ∂_k g_ij (dg[k][i][j]) and Γ^k_ij at u. ok=false when g is singular / not finite. */
    gamma(u) {
      const n = this.n, P = this._pi, np = this._np;
      const r = this._f1(this._fill(u));
      let finite = true;
      for (let q = 0; q < r.length; q++) if (!Number.isFinite(r[q])) { finite = false; break; }
      const g = new Array(n), dg = new Array(n);
      for (let i = 0; i < n; i++) {
        g[i] = new Array(n);
        for (let j = 0; j < n; j++) g[i][j] = r[P[i][j]];
      }
      for (let k = 0; k < n; k++) {
        dg[k] = new Array(n);
        for (let i = 0; i < n; i++) {
          dg[k][i] = new Array(n);
          for (let j = 0; j < n; j++) dg[k][i][j] = r[np + P[i][j] * n + k];
        }
      }
      const gi = finite ? inv(g) : null;
      let ok = finite && !!gi;
      if (ok) for (let i = 0; i < n && ok; i++) for (let j = 0; j < n; j++) if (!Number.isFinite(gi[i][j])) { ok = false; break; }
      const G = arr3(n), G1 = arr3(n); // G1[l][i][j]
      if (ok) {
        for (let l = 0; l < n; l++) for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
          G1[l][i][j] = G1[l][j][i] = 0.5 * (dg[i][j][l] + dg[j][i][l] - dg[l][i][j]);
        }
        for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
          let sum = 0;
          for (let l = 0; l < n; l++) sum += gi[k][l] * G1[l][i][j];
          G[k][i][j] = G[k][j][i] = sum;
        }
      }
      return { u: u.slice(), g, gi, dg, G1, Gamma: G, det: ok ? det(g) : NaN, ok };
    }

    /** Gaussian curvature K = R_1212 / g of a 2D metric, without the bookkeeping of at() (hot loops). */
    gaussK(u) {
      if (this.n !== 2) return NaN;
      const V = this._fill(u);
      const r = this._f1(V), r2 = this._f2(V);
      // packed: g00 g01 g11 | dg00/d0 dg00/d1 dg01/d0 dg01/d1 dg11/d0 dg11/d1 ; r2: per pair (00,01,11) x (00,01,11)
      const g00 = r[0], g01 = r[1], g11 = r[2];
      const D = g00 * g11 - g01 * g01;
      if (!(Math.abs(D) > 0) || !Number.isFinite(D)) return NaN;
      const d = (p, k) => r[3 + p * 2 + k]; // ∂_k g_pair
      const dd = (p, k, l) => r2[p * 3 + (k === 0 ? (l === 0 ? 0 : 1) : (l === 0 ? 1 : 2))];
      const pr = (i, j) => (i === j ? (i === 0 ? 0 : 2) : 1);
      const gi = [[g11 / D, -g01 / D], [-g01 / D, g00 / D]];
      const G1 = (l, i, j) => 0.5 * (d(pr(j, l), i) + d(pr(i, l), j) - d(pr(i, j), l));
      const G = (k, i, j) => gi[k][0] * G1(0, i, j) + gi[k][1] * G1(1, i, j);
      // ∂_m g^kl = -g^ka ∂_m g_ab g^bl ; ∂_m Γ^k_ij
      const dgi = (m, k, l) => {
        let sum = 0;
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) sum += gi[k][a] * d(pr(a, b), m) * gi[b][l];
        return -sum;
      };
      const dG = (k, i, j, m) => {
        let sum = 0;
        for (let l = 0; l < 2; l++) {
          const dG1 = 0.5 * (dd(pr(j, l), i, m) + dd(pr(i, l), j, m) - dd(pr(i, j), l, m));
          sum += dgi(m, k, l) * G1(l, i, j) + gi[k][l] * dG1;
        }
        return sum;
      };
      // R_0101 = g_0s R^s_101,  R^s_101 = ∂_0 Γ^s_11 − ∂_1 Γ^s_10 + Γ^m_11 Γ^s_m0 − Γ^m_10 Γ^s_m1
      let R = 0;
      for (let sI = 0; sI < 2; sI++) {
        let v = dG(sI, 1, 1, 0) - dG(sI, 1, 0, 1);
        for (let m = 0; m < 2; m++) v += G(m, 1, 1) * G(sI, m, 0) - G(m, 1, 0) * G(sI, m, 1);
        R += (sI === 0 ? g00 : g01) * v;
      }
      return R / D;
    }

    /** Everything at u: gamma() plus ∂Γ, Riemann R^s_ijk, independent R_hijk, Ricci, scalar, Einstein, K
        (and the Kretschmann scalar when opts.kretschmann). */
    at(u, opts) {
      const n = this.n, P = this._pi;
      const f = this.gamma(u);
      if (!f.ok) return f;
      const r2 = this._f2(this._fill(u));
      const pk = [...Array(n)].map(() => zeros(n));
      let c = 0;
      for (let k = 0; k < n; k++) for (let l = k; l < n; l++) { pk[k][l] = pk[l][k] = c++; }
      const nk = c;
      const ddg = (i, j, k, l) => r2[P[i][j] * nk + pk[k][l]]; // ∂_k ∂_l g_ij
      const { gi, dg, G1, Gamma } = f;
      // ∂_m g^kl = -g^ka ∂_m g_ab g^bl
      const dgi = [...Array(n)].map((_, m) => {
        const A = [...Array(n)].map((__, k) => [...Array(n)].map((___, b) => {
          let s = 0; for (let a = 0; a < n; a++) s += gi[k][a] * dg[m][a][b]; return s;
        }));
        return [...Array(n)].map((__, k) => [...Array(n)].map((___, l) => {
          let s = 0; for (let b = 0; b < n; b++) s += A[k][b] * gi[b][l]; return -s;
        }));
      });
      // ∂_m Γ^k_ij  -> dG[k][i][j][m]
      const dG = [...Array(n)].map(() => arr3(n));
      for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = i; j < n; j++) for (let m = 0; m < n; m++) {
        let s = 0;
        for (let l = 0; l < n; l++) {
          const dG1 = 0.5 * (ddg(j, l, i, m) + ddg(i, l, j, m) - ddg(i, j, l, m));
          s += dgi[m][k][l] * G1[l][i][j] + gi[k][l] * dG1;
        }
        dG[k][i][j][m] = dG[k][j][i][m] = s;
      }
      // R^s_ijk
      const R = [...Array(n)].map(() => arr3(n));
      for (let s = 0; s < n; s++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = j + 1; k < n; k++) {
        let v = dG[s][i][k][j] - dG[s][i][j][k];
        for (let m = 0; m < n; m++) v += Gamma[m][i][k] * Gamma[s][m][j] - Gamma[m][i][j] * Gamma[s][m][k];
        R[s][i][j][k] = v; R[s][i][k][j] = -v;
      }
      const lower = (h, i, j, k) => { let v = 0; for (let s = 0; s < n; s++) v += f.g[h][s] * R[s][i][j][k]; return v; };
      const Rlow = riemannIndex(n).map(idx => ({ idx, v: lower(...idx) }));
      const ricci = [...Array(n)].map((_, i) => [...Array(n)].map((__, j) => {
        let v = 0; for (let s = 0; s < n; s++) v += R[s][i][j][s]; return v;
      }));
      let scalar = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) scalar += gi[i][j] * ricci[i][j];
      const einstein = ricci.map((row, i) => row.map((v, j) => v - 0.5 * f.g[i][j] * scalar));
      // Kretschmann scalar R_abcd R^abcd (optional: raise one index at a time, O(n^5))
      let kretschmann = NaN;
      if (opts && opts.kretschmann) {
        let T = [...Array(n)].map((_, h) => [...Array(n)].map((__, i) => [...Array(n)].map((___, j) => [...Array(n)].map((____, k) => (j === k ? 0 : lower(h, i, j, k))))));
        const low = T;
        for (let slot = 0; slot < 4; slot++) {
          const U = [...Array(n)].map(() => [...Array(n)].map(() => arr3(n)));
          for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) for (let d = 0; d < n; d++) {
            let s = 0;
            for (let p = 0; p < n; p++) {
              const idx = [a, b, c, d];
              const gp = gi[idx[slot]][p];
              if (!gp) continue;
              idx[slot] = p;
              s += gp * T[idx[0]][idx[1]][idx[2]][idx[3]];
            }
            U[a][b][c][d] = s;
          }
          T = U;
        }
        kretschmann = 0;
        for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) for (let d = 0; d < n; d++) kretschmann += low[a][b][c][d] * T[a][b][c][d];
      }
      const K = n === 2 ? Rlow[0].v / f.det : null;
      return Object.assign(f, { dGamma: dG, R, Rlow, ricci, scalar, einstein, kretschmann, K });
    }

    /** Gaussian curvature (n = 2) or scalar curvature (n > 2) at u; NaN when undefined. */
    curvature(u) {
      const a = this.at(u);
      if (!a.ok) return NaN;
      return this.n === 2 ? a.K : a.scalar;
    }

    /** g(a, b) at u. */
    dot(u, a, b, g) {
      g = g || this.gamma(u).g;
      let s = 0;
      for (let i = 0; i < this.n; i++) for (let j = 0; j < this.n; j++) s += g[i][j] * a[i] * b[j];
      return s;
    }

    /**
     * Geodesic from u0 with initial velocity v0 (coordinate components), affine parameter
     * t ∈ [0, T] (T may be negative). Optional transported vectors W (array of n-vectors).
     * opts: {T, valid(u) -> bool, maxPts, rtol, onPoint}
     * Returns {pts: [{t, u, v, W}], reason}.
     */
    geodesic(u0, v0, opts) {
      const n = this.n;
      const W0 = opts.W || [];
      const m = W0.length;
      const y0 = u0.concat(v0);
      W0.forEach(w => { for (let i = 0; i < n; i++) y0.push(w[i]); });
      const rhs = (t, y) => {
        const u = y.slice(0, n), v = y.slice(n, 2 * n);
        const f = this.gamma(u);
        if (!f.ok) return null;
        const G = f.Gamma;
        const out = v.slice();
        for (let k = 0; k < n; k++) {
          let s = 0;
          for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += G[k][i][j] * v[i] * v[j];
          out.push(-s);
        }
        for (let w = 0; w < m; w++) {
          const W = y.slice(2 * n + w * n, 2 * n + (w + 1) * n);
          for (let k = 0; k < n; k++) {
            let s = 0;
            for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += G[k][i][j] * W[i] * v[j];
            out.push(-s);
          }
        }
        return out;
      };
      const res = integrate(rhs, y0, 0, opts.T, {
        rtol: opts.rtol || 1e-8, atol: opts.atol || 1e-10, maxPts: opts.maxPts || 4000,
        hmax: opts.hmax, valid: opts.valid ? y => opts.valid(y.slice(0, n)) : null
      });
      return {
        reason: res.reason,
        pts: res.pts.map(p => ({
          t: p.t, u: p.y.slice(0, n), v: p.y.slice(n, 2 * n),
          W: [...Array(m)].map((_, w) => p.y.slice(2 * n + w * n, 2 * n + (w + 1) * n))
        }))
      };
    }

    /**
     * Parallel transport of vectors W along a prescribed curve c(t), t ∈ [t0, t1]
     * (c returns {u, du}). Returns {pts: [{t, u, W}], reason}.
     */
    transport(curve, t0, t1, W, opts) {
      const n = this.n, m = W.length;
      const rhs = (t, y) => {
        const c = curve(t);
        const f = this.gamma(c.u);
        if (!f.ok) return null;
        const out = [];
        for (let w = 0; w < m; w++) {
          for (let k = 0; k < n; k++) {
            let s = 0;
            for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += f.Gamma[k][i][j] * y[w * n + i] * c.du[j];
            out.push(-s);
          }
        }
        return out;
      };
      const y0 = [];
      W.forEach(w => w.forEach(x => y0.push(x)));
      const res = integrate(rhs, y0, t0, t1, Object.assign({ rtol: 1e-9, atol: 1e-11, maxPts: 6000 }, opts || {}));
      return {
        reason: res.reason,
        pts: res.pts.map(p => ({ t: p.t, u: curve(p.t).u, W: [...Array(m)].map((_, w) => p.y.slice(w * n, (w + 1) * n)) }))
      };
    }

    /** Oriented angle (n = 2) from vector a to vector b at u, measured with the metric. */
    angle2(u, a, b) {
      const f = this.gamma(u);
      const g = f.g;
      const dot = this.dot(u, a, b, g);
      const cross = Math.sqrt(Math.abs(f.det)) * (a[0] * b[1] - a[1] * b[0]);
      return Math.atan2(cross, dot);
    }

    /** ∫∫ K √g du¹du² over a coordinate rectangle (n = 2), Gauss–Legendre per cell. */
    integrateK(a0, a1, b0, b1, N) {
      N = N || 24;
      const gl = [-0.7745966692414834, 0, 0.7745966692414834], gw = [5 / 9, 8 / 9, 5 / 9];
      let s = 0;
      const ha = (a1 - a0) / N, hb = (b1 - b0) / N;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        for (let p = 0; p < 3; p++) for (let q = 0; q < 3; q++) {
          const u = [a0 + ha * (i + 0.5 + 0.5 * gl[p]), b0 + hb * (j + 0.5 + 0.5 * gl[q])];
          const K = this.gaussK(u);
          if (!Number.isFinite(K)) continue;
          const g = this._f1(this._fill(u));
          s += gw[p] * gw[q] * K * Math.sqrt(Math.abs(g[0] * g[2] - g[1] * g[1])) * ha * hb / 4;
        }
      }
      return s;
    }
  }

  /* ----------------------------------------------------------- integrator */
  // Dormand–Prince 5(4) coefficients
  const DP = {
    c: [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1],
    a: [[], [1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9],
      [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
      [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
      [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84]],
    b: [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84, 0],
    e: [71 / 57600, 0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40]
  };

  /**
   * Adaptive RK5(4) for y' = f(t, y) from t0 to t1 (either direction). f may return null
   * (outside the domain): the integration then stops. opts: {rtol, atol, maxPts, hmax, h0, valid(y)}
   * Returns {pts: [{t, y}], reason: 'done' | 'domain' | 'steps' | 'stiff'}.
   */
  function integrate(f, y0, t0, t1, opts) {
    opts = opts || {};
    const rtol = opts.rtol || 1e-8, atol = opts.atol || 1e-10, maxPts = opts.maxPts || 4000;
    const dir = t1 >= t0 ? 1 : -1;
    const span = Math.abs(t1 - t0);
    const hmax = opts.hmax || span / 40;
    const hmin = opts.hmin !== undefined ? opts.hmin : span * 1e-7;
    let h = Math.min(opts.h0 || span / 200, hmax) || 1e-3;
    let t = t0, y = y0.slice();
    const pts = [{ t, y: y.slice() }];
    if (!(span > 0)) return { pts, reason: 'done' };
    let k1 = f(t, y);
    if (!k1) return { pts, reason: 'domain' };
    const dim = y.length;
    let guard = 0;
    while (dir * (t1 - t) > 1e-14 * span) {
      if (pts.length >= maxPts) return { pts, reason: 'steps' };
      if (++guard > maxPts * 20) return { pts, reason: 'stiff' };
      if (h > Math.abs(t1 - t)) h = Math.abs(t1 - t);
      const hs = dir * h;
      const K = [k1];
      let bad = false;
      for (let s = 1; s < 7 && !bad; s++) {
        const ys = new Array(dim);
        for (let i = 0; i < dim; i++) {
          let acc = y[i];
          for (let q = 0; q < s; q++) acc += hs * DP.a[s][q] * K[q][i];
          ys[i] = acc;
        }
        const k = f(t + DP.c[s] * hs, ys);
        if (!k || !k.every(Number.isFinite)) bad = true; else K.push(k);
      }
      if (bad) {
        h *= 0.25;
        if (h < 1e-12 * span) return { pts, reason: 'domain' };
        continue;
      }
      const yn = new Array(dim);
      let err = 0;
      for (let i = 0; i < dim; i++) {
        let acc = y[i], e = 0;
        for (let s = 0; s < 7; s++) { acc += hs * DP.b[s] * K[s][i]; e += hs * DP.e[s] * K[s][i]; }
        yn[i] = acc;
        const sc = atol + rtol * Math.max(Math.abs(y[i]), Math.abs(acc));
        err = Math.max(err, Math.abs(e) / sc);
      }
      if (err <= 1 || h < 1e-12 * span) {
        if (opts.valid && !opts.valid(yn)) {
          // bisect towards the boundary a little, then stop
          if (h > 1e-4 * span) { h *= 0.3; continue; }
          return { pts, reason: 'domain' };
        }
        t += hs; y = yn; k1 = K[6];
        pts.push({ t, y: y.slice() });
      }
      const fac = err > 0 ? 0.9 * Math.pow(err, -0.2) : 5;
      h = Math.min(hmax, h * Math.min(5, Math.max(0.2, fac)));
      // the step collapses near a degenerate metric (cusp, horizon, chart singularity): stop there
      if (h < hmin) return { pts, reason: 'stiff' };
    }
    return { pts, reason: 'done' };
  }

  CV.tensor = { det, inv, solve, lu, pairs, riemannIndex, christoffelSym, riemannSym, integrate, Cancelled };
  CV.Metric = Metric;
})();
