/* Extrinsic geometry of the coordinate surfaces u^k = const of a 3D system
   (Heinbockel §1.5 "Surfaces and Curvature", "The equations of Gauss, Weingarten and Codazzi").

   The surface through P is parametrised by the two remaining coordinates (u^α) = (u^i, u^j):
     E_α = ∂r/∂u^α,  a_αβ = E_α·E_β              first fundamental form
     N = (E_1 × E_2)/|E_1 × E_2|                  unit normal
     b_αβ = N·∂²r/∂u^α∂u^β                        second fundamental form
     b^α_β = a^αγ b_γβ                            shape operator (Weingarten map)
     K = b/a = κ₁κ₂,  H = ½ a^αβ b_αβ = ½(κ₁+κ₂)  Gaussian and mean curvature
     c_αβ = a^γδ b_αγ b_βδ                         third form;  c − 2H b + K a = 0     (1.5.108)
   Gauss:      ∂²r/∂u^α∂u^β = Γ^γ_αβ E_γ + b_αβ N
   Weingarten: ∂N/∂u^α = −b^β_α E_β
   Codazzi:    b_αβ,γ − b_αγ,β = 0                (covariant derivatives with the surface Γ)
   Theorema Egregium: K computed from b equals R_1212/a computed from a_αβ alone. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const T = () => CV.tensor;

  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  CV.surfOthers = k => [0, 1, 2].filter(t => t !== k);

  CV.PRINC_COLORS = ['#fb923c', '#c084fc']; // principal directions (curvRGB lives in core/util.js)

  /** Fast K and H at u on the surface u^k = const (used per vertex for colouring). */
  const OTHERS = [[1, 2], [0, 2], [0, 1]];
  CV.surfaceCurvFast = function (sys, u, k) {
    const d = sys.rawDiff(u);
    const pair = OTHERS[k], i = pair[0], j = pair[1];
    const eix = d[i], eiy = d[3 + i], eiz = d[6 + i];
    const ejx = d[j], ejy = d[3 + j], ejz = d[6 + j];
    const cx = eiy * ejz - eiz * ejy, cy = eiz * ejx - eix * ejz, cz = eix * ejy - eiy * ejx;
    const a11 = eix * eix + eiy * eiy + eiz * eiz;
    const a12 = eix * ejx + eiy * ejy + eiz * ejz;
    const a22 = ejx * ejx + ejy * ejy + ejz * ejz;
    const A = a11 * a22 - a12 * a12;
    if (!(A > 0)) return { K: NaN, H: NaN };
    const invL = 1 / Math.sqrt(A);
    const ii = i * 3 + i, ij = j >= i ? i * 3 + j : j * 3 + i, jj = j * 3 + j;
    const b11 = (cx * d[9 + ii] + cy * d[18 + ii] + cz * d[27 + ii]) * invL;
    const b12 = (cx * d[9 + ij] + cy * d[18 + ij] + cz * d[27 + ij]) * invL;
    const b22 = (cx * d[9 + jj] + cy * d[18 + jj] + cz * d[27 + jj]) * invL;
    return { K: (b11 * b22 - b12 * b12) / A, H: (a22 * b11 - 2 * a12 * b12 + a11 * b22) / (2 * A) };
  };

  /** Induced metric a_αβ of the surface u^k = const as a CV.Metric (the fixed u^k is a parameter). */
  CV.inducedMetric = function (sys, k) {
    sys._induced = sys._induced || {};
    if (sys._induced[k]) return sys._induced[k];
    const [i, j] = CV.surfOthers(k);
    const idx = [i, j];
    const a = (p, q) => {
      const t = [];
      for (let ax = 0; ax < 3; ax++) {
        const A = sys.dX[ax][idx[p]], B = sys.dX[ax][idx[q]];
        if (CV.isZeroNode(A) || CV.isZeroNode(B)) continue;
        t.push('(' + A.toString() + ')*(' + B.toString() + ')');
      }
      return t.length ? t.join('+') : '0';
    };
    const m = new CV.Metric({
      cnames: [sys.cnames[i], sys.cnames[j]],
      pnames: [sys.cnames[k]].concat(sys.pnames),
      g: [[a(0, 0), a(0, 1)], [null, a(1, 1)]]
    });
    sys._induced[k] = m;
    return m;
  };

  function baseAt(sys, u, k) {
    const f = sys.frame(u);
    const Hs = sys.hessian(u);
    const [i, j] = CV.surfOthers(k);
    const idx = [i, j];
    const E = [f.E[i], f.E[j]];
    const a = [[f.g[i][i], f.g[i][j]], [f.g[j][i], f.g[j][j]]];
    const A = a[0][0] * a[1][1] - a[0][1] * a[1][0];
    const C = cross(E[0], E[1]);
    const L = Math.sqrt(Math.max(0, A));
    const N = C.map(c => c / L);
    const r2 = (p, q) => [0, 1, 2].map(ax => Hs[ax][idx[p]][idx[q]]);
    const b = [[0, 0], [0, 0]];
    for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) b[p][q] = dot(N, r2(p, q));
    const ok = f.x.every(Number.isFinite) && A > 1e-14 && N.every(Number.isFinite) && b.every(r => r.every(Number.isFinite));
    return { f, i, j, k, idx, E, a, A, N, b, r2, ok };
  }

  /** Full numeric surface geometry at u for the surface u^k = u[k]. */
  CV.surfaceAt = function (sys, u, k) {
    const B = baseAt(sys, u, k);
    if (!B.ok) return B;
    const { a, A, b, E, N, idx } = B;
    const ai = [[a[1][1] / A, -a[0][1] / A], [-a[1][0] / A, a[0][0] / A]];
    const S = [[0, 0], [0, 0]]; // b^α_β
    for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) S[p][q] = ai[p][0] * b[0][q] + ai[p][1] * b[1][q];
    const K = (b[0][0] * b[1][1] - b[0][1] * b[1][0]) / A;
    const H = 0.5 * (S[0][0] + S[1][1]);
    const disc = H * H - K;
    const sq = Math.sqrt(Math.max(0, disc));
    const k1 = H + sq, k2 = H - sq;
    const scale = Math.max(Math.abs(k1), Math.abs(k2), 1e-12);
    const umbilic = sq < 1e-6 * scale;
    const eig = kap => {
      const v1 = [S[0][1], kap - S[0][0]], v2 = [kap - S[1][1], S[1][0]];
      const n1 = Math.hypot(v1[0], v1[1]), n2 = Math.hypot(v2[0], v2[1]);
      return n1 >= n2 ? v1 : v2;
    };
    let d1, d2;
    if (umbilic) {
      d1 = [1, 0];
      d2 = [-a[0][1], a[0][0]]; // a-orthogonal to E_1
    } else { d1 = eig(k1); d2 = eig(k2); }
    const to3 = d => {
      const v = [0, 1, 2].map(ax => d[0] * E[0][ax] + d[1] * E[1][ax]);
      const L = Math.hypot(v[0], v[1], v[2]);
      return v.map(x => x / L);
    };
    // third form and the relation c − 2H b + K a = 0
    const c = [[0, 0], [0, 0]];
    for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) {
      let s = 0;
      for (let g = 0; g < 2; g++) for (let d = 0; d < 2; d++) s += ai[g][d] * b[p][g] * b[q][d];
      c[p][q] = s;
    }
    const rel = c.map((row, p) => row.map((v, q) => v - 2 * H * b[p][q] + K * a[p][q]));
    // surface Christoffel symbols Γ^γ_αβ = a^γδ E_δ·∂²r_αβ (Gauss formula, tangential part)
    const Gam = [0, 1].map(g => [0, 1].map(p => [0, 1].map(q => {
      const t = B.r2(p, q);
      return ai[g][0] * dot(E[0], t) + ai[g][1] * dot(E[1], t);
    })));
    // derivatives along the surface by central differences: ∂N (Weingarten) and ∂b (Codazzi)
    const h = 1e-4 * Math.max(1, ...idx.map(t => Math.abs(u[t])));
    const nb = (p, s) => {
      const uu = u.slice(); uu[idx[p]] += s * h;
      return baseAt(sys, uu, k);
    };
    const dN = [], db = [];
    let fdOk = true;
    for (let p = 0; p < 2; p++) {
      const P = nb(p, 1), M = nb(p, -1);
      if (!P.ok || !M.ok) { fdOk = false; break; }
      dN.push([0, 1, 2].map(ax => (P.N[ax] - M.N[ax]) / (2 * h)));
      db.push(P.b.map((row, x) => row.map((v, y) => (v - M.b[x][y]) / (2 * h))));
    }
    let weingarten = null, codazzi = null;
    if (fdOk) {
      // ∂N/∂u^α + b^β_α E_β  (b^β_α = S[β][α] since b is symmetric)
      weingarten = [0, 1].map(p => [0, 1, 2].map(ax => dN[p][ax] + S[0][p] * E[0][ax] + S[1][p] * E[1][ax]));
      // b_αβ,γ = ∂_γ b_αβ − Γ^δ_αγ b_δβ − Γ^δ_βγ b_αδ
      const cov = (al, be, ga) => db[ga][al][be] -
        Gam[0][al][ga] * b[0][be] - Gam[1][al][ga] * b[1][be] - Gam[0][be][ga] * b[al][0] - Gam[1][be][ga] * b[al][1];
      codazzi = [cov(0, 0, 1) - cov(0, 1, 0), cov(1, 1, 0) - cov(1, 0, 1)];
    }
    // intrinsic curvature from a_αβ alone
    let Kint = NaN;
    try {
      const m = CV.inducedMetric(sys, k);
      m.setParams([u[k]].concat(sys.pvals));
      const r = m.at([u[idx[0]], u[idx[1]]]);
      if (r.ok) Kint = r.K;
    } catch (e) { /* leave NaN */ }
    const type = umbilic ? (Math.abs(k1) < 1e-9 ? 'planar' : 'umbilic') :
      Math.abs(K) < 1e-9 * scale * scale ? 'parabolic' : K > 0 ? 'elliptic' : 'hyperbolic';
    return Object.assign(B, {
      ai, S, K, H, k1, k2, d1, d2, D1: to3(d1), D2: to3(d2), umbilic, type, c, rel, Gamma: Gam,
      weingarten, codazzi, Kint, x: B.f.x
    });
  };

  /**
   * Coordinate curve through u along u^i as a space curve (Frenet-Serret): unit tangent T,
   * principal normal N, binormal B, curvature kappa = |r' x r''| / |r'|^3 and torsion
   * tau = (r' x r'') . r''' / |r' x r''|^2 (r''' by central differences). With a surface normal Ns
   * the curvature vector kappa N splits into a normal part kappa_n (along Ns) and a geodesic part
   * kappa_g (in the tangent plane): kappa^2 = kappa_n^2 + kappa_g^2.
   */
  CV.curveFrenet = function (sys, u, i, Ns) {
    const d1 = sys.frame(u).E[i];
    const H = sys.hessian(u);
    const d2 = [0, 1, 2].map(a => H[a][i][i]);
    const h = 1e-4 * Math.max(1, Math.abs(u[i]));
    const up = u.slice(), um = u.slice();
    up[i] += h; um[i] -= h;
    const Hp = sys.hessian(up), Hm = sys.hessian(um);
    const d3 = [0, 1, 2].map(a => (Hp[a][i][i] - Hm[a][i][i]) / (2 * h));
    const c = cross(d1, d2);
    const L1 = Math.hypot(...d1), Lc = Math.hypot(...c);
    const kappa = Lc / (L1 * L1 * L1);
    const tau = Lc > 1e-12 * L1 * L1 ? dot(c, d3) / (Lc * Lc) : 0;
    const T = d1.map(x => x / L1);
    const B = Lc > 1e-12 * L1 * L1 ? c.map(x => x / Lc) : null;
    const N = B ? cross(B, T) : null;
    const out = { T, N, B, kappa, tau, ok: [kappa, tau].every(Number.isFinite) && L1 > 0 };
    if (Ns) {
      // curvature vector k = kappa N = (r'' - (r''.T) T) / |r'|^2
      const pr = dot(d2, T);
      const kv = d2.map((x, a) => (x - pr * T[a]) / (L1 * L1));
      out.kn = dot(kv, Ns);
      out.kg = dot(kv, cross(Ns, T));
    }
    return out;
  };

  /**
   * Symbolic surface geometry of u^k = const: a_αβ, b_αβ, K, H and the intrinsic K = R_1212/a
   * from a_αβ alone. Cached per system and family. onProgress(frac, label).
   */
  CV.surfaceSym = function (sys, k, onProgress) {
    sys._surfSym = sys._surfSym || {};
    if (sys._surfSym[k]) return sys._surfSym[k];
    const job = (async () => {
      const basic = await sys.symbolic('basic');
      const ctx = { names: sys.names, samples: sys._samples(7, 4711 + k), maxLen: 1400 };
      const simp = nd => { try { return CV.simplifyVerified(nd, ctx); } catch (e) { return nd; } };
      const P = s => math.parse(s);
      const str = nd => '(' + nd.toString() + ')';
      const tick = () => new Promise(r => setTimeout(r, 0));
      const [i, j] = CV.surfOthers(k);
      const idx = [i, j];
      const J = basic.J;
      const total = 9;
      let done = 0;
      const step = async lbl => { done++; if (onProgress) onProgress(Math.min(0.5, done / total / 2), lbl); await tick(); };
      const g = basic.g;
      const a = [[g[i][i], g[i][j]], [g[j][i], g[j][j]]];
      const detA = simp(P(str(a[0][0]) + '*' + str(a[1][1]) + '-' + str(a[0][1]) + '^2'));
      await step('det a');
      // C = E_i × E_j (Cartesian), numerators of b: C · ∂²r
      const e = ax => J[ax];
      const Cs = [
        str(e(1)[i]) + '*' + str(e(2)[j]) + '-' + str(e(2)[i]) + '*' + str(e(1)[j]),
        str(e(2)[i]) + '*' + str(e(0)[j]) + '-' + str(e(0)[i]) + '*' + str(e(2)[j]),
        str(e(0)[i]) + '*' + str(e(1)[j]) + '-' + str(e(1)[i]) + '*' + str(e(0)[j])
      ].map(s => simp(P(s)));
      await step('normal');
      const Bt = [[null, null], [null, null]];
      for (let p = 0; p < 2; p++) for (let q = p; q < 2; q++) {
        const terms = [];
        for (let ax = 0; ax < 3; ax++) {
          const dd = sys.ddX[ax][idx[p]][idx[q]];
          if (CV.isZeroNode(Cs[ax]) || CV.isZeroNode(dd)) continue;
          terms.push(str(Cs[ax]) + '*' + str(dd));
        }
        Bt[p][q] = Bt[q][p] = terms.length ? simp(P(terms.join('+'))) : CV.ZERO;
        await step('second form');
      }
      const sqrtA = simp(P('sqrt(' + detA.toString() + ')'));
      const b = Bt.map(row => row.map(x => (CV.isZeroNode(x) ? CV.ZERO : simp(P(str(x) + '/' + str(sqrtA))))));
      const N = Cs.map(x => (CV.isZeroNode(x) ? CV.ZERO : simp(P(str(x) + '/' + str(sqrtA)))));
      await step('unit normal');
      const zb = x => (CV.isZeroNode(x) ? '0' : str(x));
      const K = simp(P('(' + zb(Bt[0][0]) + '*' + zb(Bt[1][1]) + '-' + zb(Bt[0][1]) + '^2)/' + str(detA) + '^2'));
      await step('K');
      const H = simp(P('(' + str(a[1][1]) + '*' + zb(b[0][0]) + '-2*' + str(a[0][1]) + '*' + zb(b[0][1]) + '+' + str(a[0][0]) + '*' + zb(b[1][1]) + ')/(2*' + str(detA) + ')'));
      await step('H');
      // intrinsic: Riemann from a_αβ only
      const ai = [[simp(P(str(a[1][1]) + '/' + str(detA))), CV.isZeroNode(a[0][1]) ? CV.ZERO : simp(P('-' + str(a[0][1]) + '/' + str(detA)))], [null, simp(P(str(a[0][0]) + '/' + str(detA)))]];
      ai[1][0] = ai[0][1];
      const cn = [sys.cnames[i], sys.cnames[j]];
      const prog2 = (fr, lbl) => { if (onProgress) onProgress(0.5 + fr / 2, lbl + ' (intrinsic)'); };
      const { Gamma } = await CV.tensor.christoffelSym({ g: a, gi: ai, cnames: cn, ctx, onProgress: (fr, l) => prog2(fr * 0.3, l) });
      const R = await CV.tensor.riemannSym({ g: a, gi: ai, Gamma, cnames: cn, ctx, onProgress: (fr, l) => prog2(0.3 + fr * 0.7, l) });
      return { i, j, k, a, detA, N, b, K, H, Gamma, R1212: R.Rlow[0].node, Kint: R.K };
    })();
    sys._surfSym[k] = job;
    job.catch(() => { if (sys._surfSym) delete sys._surfSym[k]; });
    return job;
  };

  /** Definition of the surface u^k = c for the Intrinsic Geometry page (induced metric + embedding). */
  CV.surfaceExport = function (sys, k, u) {
    const [i, j] = CV.surfOthers(k);
    const ck = sys.cnames[k];
    const coord = t => {
      const c = sys.coords[t];
      const [lo, hi] = sys.range(t);
      return { n: c.n, min: Number.isFinite(lo) ? lo : (lo < 0 ? '-inf' : 'inf'), max: Number.isFinite(hi) ? hi : (hi > 0 ? 'inf' : '-inf'), def: u[t], periodic: !!c.periodic };
    };
    const span = (t) => { const [lo, hi] = sys.sampleRange(t); return Math.max(0.5, hi - lo); };
    return {
      id: 'lab-' + sys.id + '-' + ck,
      name: sys.name + ': ' + CV.uniName(ck) + ' = ' + (+u[k].toPrecision(4)),
      source: 'lab',
      coords: [coord(i), coord(j)],
      params: [{ n: ck, value: u[k], min: u[k] - span(k) / 2, max: u[k] + span(k) / 2 }]
        .concat(sys.params.map((p, q) => ({ n: p.n, value: sys.pvals[q], min: p.min, max: p.max }))),
      embed: sys.def.map.slice(),
      note: 'Coordinate surface ' + CV.uniName(ck) + ' = const of the ' + sys.name + ' system, sent from the lab. ' +
        'Its metric is the induced metric a_αβ = E_α·E_β; the embedding is kept for the 3D view.'
    };
  };
})();
