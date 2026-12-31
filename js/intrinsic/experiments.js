/* Experiments on a CV.Space (no DOM): geodesics with normalised initial velocity, geodesic fans
   and circles (circumference vs 2πρ), parallel transport around loops (holonomy vs ∫K dA),
   and the perihelion advance of orbits. Everything is in coordinate components. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});

  /** g-orthonormal pair (e1, e2) spanning the coordinate directions axes = [a, b] at u (Riemannian block). */
  function planeFrame(space, u, axes) {
    const g = space.metric.gamma(u).g;
    const [a, b] = axes;
    const n = space.n;
    const unit = i => { const v = new Array(n).fill(0); v[i] = 1; return v; };
    const dot = (p, q) => space.metric.dot(u, p, q, g);
    const e1 = unit(a);
    const l1 = Math.sqrt(dot(e1, e1));
    if (!(l1 > 0)) return null;
    e1[a] /= l1;
    const e2 = unit(b);
    const pr = dot(e2, e1);
    for (let i = 0; i < n; i++) e2[i] -= pr * e1[i];
    const l2 = Math.sqrt(dot(e2, e2));
    if (!(l2 > 0)) return null;
    for (let i = 0; i < n; i++) e2[i] /= l2;
    return [e1, e2];
  }

  /**
   * Make g(v, v) = target by solving for component `solve` (the others are kept).
   * norm: 'timelike' (+1), 'spacelike' (−1), 'null' (0), 'unit' (+1), 'none'.
   * Returns {v, ok, msg}.
   */
  function normalise(space, u, v, norm, solve) {
    if (norm === 'none') return { v: v.slice(), ok: true };
    const target = norm === 'null' ? 0 : norm === 'spacelike' ? -1 : 1;
    const g = space.metric.gamma(u).g;
    const n = space.n, s = solve;
    let A = g[s][s], B = 0, C = -target;
    for (let i = 0; i < n; i++) {
      if (i === s) continue;
      B += 2 * g[s][i] * v[i];
      for (let j = 0; j < n; j++) if (j !== s) C += g[i][j] * v[i] * v[j];
    }
    let x;
    if (Math.abs(A) < 1e-14) {
      if (Math.abs(B) < 1e-14) return { v: v.slice(), ok: false, msg: 'cannot normalise: g has no ' + space.cnames[s] + '-dependence here' };
      x = -C / B;
    } else {
      const D = B * B - 4 * A * C;
      if (D < 0) return { v: v.slice(), ok: false, msg: 'no real ' + space.cnames[s] + '-component gives g(v,v) = ' + target + ' – change the other components' };
      const r1 = (-B + Math.sqrt(D)) / (2 * A), r2 = (-B - Math.sqrt(D)) / (2 * A);
      x = Math.max(r1, r2); // future-pointing (positive) root
    }
    const out = v.slice();
    out[s] = x;
    return { v: out, ok: true };
  }

  /** Geodesic with diagnostics; W are optional transported vectors. */
  function geodesic(space, u0, v0, T, W, opts) {
    opts = opts || {};
    const m = space.metric;
    const n0 = m.dot(u0, v0, v0);
    const res = m.geodesic(u0, v0, {
      T, W: W || [], maxPts: opts.maxPts || 6000, rtol: opts.rtol || 1e-9, atol: 1e-11,
      hmax: opts.hmax || Math.abs(T) / (opts.fast ? 120 : 400), valid: u => space.inDomain(u)
    });
    const last = res.pts[res.pts.length - 1];
    const n1 = m.dot(last.u, last.v, last.v);
    return Object.assign(res, { norm0: n0, norm1: n1, drift: Math.abs(n1 - n0) / Math.max(1e-12, Math.abs(n0) || 1) });
  }

  /**
   * Fan of N unit-speed geodesics from u0 in the plane of `axes`, length rho. Returns the
   * geodesics, the geodesic circle (endpoints) and its metric circumference compared with 2πρ
   * and with the small-ρ expansion 2πρ(1 − Kρ²/6) (Bertrand–Diguet–Puiseux).
   */
  function fan(space, u0, axes, N, rho, opts) {
    const sub = (opts && opts.sub) || 6;
    const fast = !!(opts && opts.fast);
    const gOpts = fast ? { maxPts: 400, rtol: 1e-6, hmax: rho / 30 } : { maxPts: 1500, rtol: 1e-8, hmax: rho / 80 };
    const fr = planeFrame(space, u0, axes);
    if (!fr) return null;
    const geos = [];
    for (let k = 0; k < N; k++) {
      const psi = 2 * Math.PI * k / N;
      const v = fr[0].map((x, i) => Math.cos(psi) * x + Math.sin(psi) * fr[1][i]);
      geos.push(geodesic(space, u0, v, rho, [], gOpts));
    }
    const complete = geos.every(g => g.reason === 'done');
    let C = NaN;
    if (complete) {
      C = 0;
      const ends = geos.map(g => g.pts[g.pts.length - 1].u);
      for (let k = 0; k < N; k++) {
        // measure each arc between neighbouring endpoints with the metric at its midpoint,
        // refined by shooting intermediate geodesics (8 per gap) for accuracy
        let prev = ends[k];
        for (let q = 1; q <= sub; q++) {
          const psi = 2 * Math.PI * (k + q / sub) / N;
          const v = fr[0].map((x, i) => Math.cos(psi) * x + Math.sin(psi) * fr[1][i]);
          const gq = q === sub ? null : geodesic(space, u0, v, rho, [], { maxPts: 600, rtol: 1e-8, hmax: rho / 16 }); // endpoint only
          const cur = q === sub ? ends[(k + 1) % N] : gq.pts[gq.pts.length - 1].u;
          const du = cur.map((x, i) => {
            let d = x - prev[i];
            if (space.coords[i].periodic) { const [lo, hi] = space.range(i); const w = hi - lo; d -= w * Math.round(d / w); }
            return d;
          });
          const mid = prev.map((x, i) => x + du[i] / 2);
          C += Math.sqrt(Math.max(0, space.metric.dot(mid, du, du)));
          prev = cur;
        }
      }
    }
    let K = NaN;
    if (space.n === 2) { const v = space.curvatureFn('K').f(u0); if (Number.isFinite(v)) K = v; }
    return { geos, complete, C, ratio: C / (2 * Math.PI * rho), expected: 1 - K * rho * rho / 6, K };
  }

  /**
   * Parallel transport of W0 around a loop through/around u (2D spaces).
   * loop: {type: 'rect', ha, hb} – coordinate rectangle centred at u, counter-clockwise in (u¹, u²);
   *       {type: 'circle'}       – the full u²-circle through u (u² periodic), u¹ fixed.
   * Returns {pts, angle (holonomy, rad, in (−π, π]), regions: [{label, value}] of ∫K dA}.
   */
  function holonomy(space, u, loop, W0, opts) {
    const m = space.metric;
    const fast = opts && opts.fast;
    const kFn = space.curvatureFn('K').f;
    const iK = (a0, a1, b0, b1, N) => {
      const key = [space.id, space.pvals.join(','), a0, a1, b0, b1, N].join('|');
      space._iK = space._iK || new Map();
      if (!space._iK.has(key)) { if (space._iK.size > 200) space._iK.clear(); space._iK.set(key, m.integrateK(a0, a1, b0, b1, N, kFn)); }
      return space._iK.get(key);
    };
    let curve, t1, regions = [];
    if (loop.type === 'circle') {
      if (!space.coords[1].periodic) return { error: space.cnames[1] + ' is not periodic: use a rectangle loop' };
      const [b0, b1] = space.range(1);
      const ua = u[0];
      curve = t => ({ u: [ua, u[1] + t], du: [0, 1] });
      t1 = b1 - b0;
      const [lo, hi] = space.range(0);
      const nm = CV.symTex ? CV.symTex(space.cnames[0]) : space.cnames[0], fx = v => +v.toPrecision(4);
      if (Number.isFinite(lo)) regions.push({ label: space.cnames[0] + ' from ' + fx(lo) + ' to ' + fx(ua), tex: fx(lo) + '\\le ' + nm + '\\le ' + fx(ua), value: iK(lo, ua, b0, b1, fast ? 10 : 40), sign: 1 });
      if (Number.isFinite(hi)) regions.push({ label: space.cnames[0] + ' from ' + fx(ua) + ' to ' + fx(hi), tex: fx(ua) + '\\le ' + nm + '\\le ' + fx(hi), value: iK(ua, hi, b0, b1, fast ? 10 : 40), sign: -1 });
    } else {
      const ha = loop.ha, hb = loop.hb;
      const c = [[u[0] - ha, u[1] - hb], [u[0] + ha, u[1] - hb], [u[0] + ha, u[1] + hb], [u[0] - ha, u[1] + hb]];
      curve = t => {
        const k = Math.min(3, Math.floor(t)), f = t - k;
        const p = c[k], q = c[(k + 1) % 4];
        return { u: [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f], du: [q[0] - p[0], q[1] - p[1]] };
      };
      t1 = 4;
      for (const p of c) if (!space.inDomain(p) || !m.gamma(p).ok) return { error: 'the rectangle leaves the coordinate domain – make it smaller' };
      regions.push({ label: 'inside the rectangle', tex: '\\text{rectangle}', value: iK(c[0][0], c[1][0], c[0][1], c[2][1], fast ? 8 : 24), sign: 1 });
    }
    // transport piecewise (corners are kinks: integrate each side separately)
    const pts = [];
    let W = [W0.slice()];
    const pieces = loop.type === 'circle' ? [[0, t1]] : [[0, 1], [1, 2], [2, 3], [3, 4]];
    for (const [a, b] of pieces) {
      const r = m.transport(curve, a, b - 1e-12, W, fast ? { maxPts: 3000, rtol: 1e-7, atol: 1e-9 } : { maxPts: 3000 });
      if (r.reason !== 'done') return { error: 'transport stopped (' + r.reason + ')' };
      r.pts.forEach(p => pts.push(p));
      W = [r.pts[r.pts.length - 1].W[0]];
    }
    const start = curve(0).u, end = curve(t1).u;
    const ang = m.angle2(end, W0, W[0]);
    const n0 = m.dot(start, W0, W0), n1 = m.dot(end, W[0], W[0]);
    return { pts, angle: ang, W1: W[0], regions, lenDrift: Math.abs(n1 - n0) / n0, curve, t1 };
  }

  const wrapPi = a => { a = ((a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a; };

  /**
   * Periapsis analysis of an orbit drawn with axes = [r, phi]: successive minima of r and the
   * advance of the periapsis angle per revolution.
   */
  function periapsis(pts, ia, ib) {
    const mins = [];
    let maxR = -Infinity;
    for (let k = 1; k < pts.length - 1; k++) {
      const r0 = pts[k - 1].u[ia], r1 = pts[k].u[ia], r2 = pts[k + 1].u[ia];
      maxR = Math.max(maxR, r1);
      if (r1 <= r0 && r1 < r2) {
        // parabolic refinement of the minimum (in the step index), interpolate φ
        const den = r0 - 2 * r1 + r2;
        const d = den > 0 ? 0.5 * (r0 - r2) / den : 0;
        const ph = d >= 0 ? pts[k].u[ib] + d * (pts[k + 1].u[ib] - pts[k].u[ib]) : pts[k].u[ib] + d * (pts[k].u[ib] - pts[k - 1].u[ib]);
        mins.push({ r: r1 - 0.25 * (r0 - r2) * d, phi: ph });
      }
    }
    if (mins.length < 2) return null;
    const adv = [];
    for (let k = 1; k < mins.length; k++) adv.push(mins[k].phi - mins[k - 1].phi - 2 * Math.PI);
    const rmin = Math.min(...mins.map(x => x.r));
    return { mins, advance: adv.reduce((s, x) => s + x, 0) / adv.length, rmin, rmax: maxR, a: (rmin + maxR) / 2, e: (maxR - rmin) / (maxR + rmin) };
  }

  CV.geo = { planeFrame, normalise, geodesic, fan, holonomy, periapsis, wrapPi };
})();
