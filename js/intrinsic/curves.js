/* Curves on a surface (Heinbockel §1.5 "Space Curves and Curvature", "Normal Curvature",
   "Geodesic Curvature"). A curve u^α(t) on a 2D space is sampled densely; at every sample:

   space curve (needs the embedding r(u)):
     T = dr/ds, K = dT/ds = κN (curvature vector), B = T × N, torsion τ        (1.5.1–1.5.13)
   on the surface (n = surface normal, u = n × T):
     K = κ(n) n + κ(g) u,  κ(n) = K·n = b_αβ u'^α u'^β / a_αβ u'^α u'^β,  κ(g) = (T × K)·n     (1.5.23–1.5.26)
   intrinsically (metric only, also for abstract metrics):
     κ(g) = a(u, A)/|u'|²,  A^α = u''^α + Γ^α_βγ u'^β u'^γ  (equivalent to 1.5.48)

   Curve specifications:
     {type: 'expr', u: '...', v: '...', t0, t1}   u^1(t), u^2(t) as math.js expressions in t (and parameters)
     {type: 'coord', i, P, range}                 coordinate curve u^i through P
     {type: 'geo', geo}                           a computed geodesic (pts with u, v) */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const norm = p => Math.hypot(p[0], p[1], p[2]);
  const scale = (p, k) => [p[0] * k, p[1] * k, p[2] * k];

  /** Dense samples {t, u, du, ddu} of a curve specification, or {error}. */
  function sample(space, spec, N) {
    N = N || 400;
    const pts = [];
    let pointAt = null; // exact evaluation at any t (formula curves): used for r''' and the torsion
    if (spec.type === 'expr') {
      const names = ['t'].concat(space.pnames);
      let f;
      try {
        f = [spec.u, spec.v].map((s, k) => {
          const node = math.parse(String(s));
          CV.symbolsOf(node).forEach(x => { if (!names.includes(x)) throw new Error('u' + (k + 1) + '(t): unknown symbol "' + x + '"'); });
          const d1 = CV.cleanNode(math.derivative(node, 't', { simplify: false }));
          const d2 = CV.cleanNode(math.derivative(d1, 't', { simplify: false }));
          return [node, d1, d2].map(nd => CV.compileNode(nd, names));
        });
      } catch (e) { return { error: e.message }; }
      const t0 = +spec.t0, t1 = +spec.t1;
      if (!(t1 > t0)) return { error: 'need t0 < t1' };
      const V = [0].concat(space.pvals);
      pointAt = t => { V[0] = t; return { t, u: [f[0][0](V), f[1][0](V)], du: [f[0][1](V), f[1][1](V)], ddu: [f[0][2](V), f[1][2](V)] }; };
      for (let k = 0; k <= N; k++) pts.push(pointAt(t0 + (t1 - t0) * k / N));
    } else if (spec.type === 'coord') {
      const [a, b] = spec.range;
      pointAt = t => {
        const u = spec.P.slice(); u[spec.i] = t;
        const du = [0, 0]; du[spec.i] = 1;
        return { t, u, du, ddu: [0, 0] };
      };
      for (let k = 0; k <= N; k++) pts.push(pointAt(a + (b - a) * k / N));
    } else if (spec.type === 'geo') {
      const g = spec.geo;
      if (!g || !g.pts || g.pts.length < 3) return { error: 'no geodesic' };
      g.pts.forEach(p => {
        const G = space.metric.gamma(p.u).Gamma;
        const ddu = [0, 1].map(k => -(G[k][0][0] * p.v[0] * p.v[0] + 2 * G[k][0][1] * p.v[0] * p.v[1] + G[k][1][1] * p.v[1] * p.v[1]));
        pts.push({ t: p.t, u: p.u.slice(0, 2), du: p.v.slice(0, 2), ddu });
      });
    }
    // keep the part inside the domain where the metric is usable
    const out = [];
    for (const p of pts) {
      if (!space.inDomain(p.u) || !p.u.every(Number.isFinite) || !p.du.every(Number.isFinite)) { if (out.length) break; else continue; }
      out.push(p);
    }
    if (out.length < 3) return { error: 'the curve is not inside the coordinate domain' };
    return { pts: out, pointAt };
  }

  /** Frame and curvatures at one sample (d3 = r''' or null). */
  function frameAt(space, p, d3) {
    const m = space.metric;
    const f = m.gamma(p.u);
    if (!f.ok) return { ok: false };
    const a = f.g, G = f.Gamma;
    const du = p.du, ddu = p.ddu;
    const speed2 = a[0][0] * du[0] * du[0] + 2 * a[0][1] * du[0] * du[1] + a[1][1] * du[1] * du[1];
    const speed = Math.sqrt(speed2);
    const sqa = Math.sqrt(Math.abs(f.det));
    // intrinsic: unit tangent, u = n × T in coordinates, covariant acceleration, κ(g)
    const Tc = [du[0] / speed, du[1] / speed];
    const Tlow = [a[0][0] * Tc[0] + a[0][1] * Tc[1], a[1][0] * Tc[0] + a[1][1] * Tc[1]];
    const uc = [-Tlow[1] / sqa, Tlow[0] / sqa];
    const A = [0, 1].map(k => ddu[k] + G[k][0][0] * du[0] * du[0] + 2 * G[k][0][1] * du[0] * du[1] + G[k][1][1] * du[1] * du[1]);
    const kgInt = (uc[0] * (a[0][0] * A[0] + a[0][1] * A[1]) + uc[1] * (a[1][0] * A[0] + a[1][1] * A[1])) / speed2;
    const out = { ok: true, t: p.t, u: p.u, du, speed, Tc, uc, kgInt, A };
    if (!space.embedded) return out;
    // extrinsic: the curve as a space curve
    const E = space.jac(p.u), H = space.hess(p.u);
    const r1 = [0, 1, 2].map(x => E[0][x] * du[0] + E[1][x] * du[1]);
    const r2 = [0, 1, 2].map(x => H[0][0][x] * du[0] * du[0] + 2 * H[0][1][x] * du[0] * du[1] + H[1][1][x] * du[1] * du[1] + E[0][x] * ddu[0] + E[1][x] * ddu[1]);
    const L1 = norm(r1);
    const T = scale(r1, 1 / L1);
    const K = scale([0, 1, 2].map(x => r2[x] - dot(r2, T) * T[x]), 1 / (L1 * L1));   // dT/ds
    const kappa = norm(K);
    const N = kappa > 1e-12 ? scale(K, 1 / kappa) : null;
    const B = N ? cross(T, N) : null;
    const c = cross(r1, r2), Lc = norm(c);
    const tau = d3 && Lc > 1e-10 * L1 * L1 ? dot(c, d3) / (Lc * Lc) : (Lc > 1e-10 * L1 * L1 ? NaN : 0);
    const nC = cross(E[0], E[1]);
    const ns = scale(nC, 1 / norm(nC));
    const uS = cross(ns, T);
    const kn = dot(K, ns), kg = dot(K, uS);
    // normal curvature from the fundamental forms: κ(n) = II/I
    const b = [[dot(H[0][0], ns), dot(H[0][1], ns)], [dot(H[0][1], ns), dot(H[1][1], ns)]];
    const II = b[0][0] * du[0] * du[0] + 2 * b[0][1] * du[0] * du[1] + b[1][1] * du[1] * du[1];
    return Object.assign(out, { x: space.pos(p.u), r1, r2, T, K, kappa, N, B, tau, n: ns, uS, kn, kg, knForm: II / speed2 });
  }

  /** Fast r''(t) only (used for finite-difference r''' / torsion without recomputing the full frame). */
  function r2At(space, p) {
    if (!p.u.every(Number.isFinite) || !p.du.every(Number.isFinite) || !p.ddu.every(Number.isFinite)) return null;
    const E = space.jac(p.u), H = space.hess(p.u), du = p.du, ddu = p.ddu;
    const out = [0, 1, 2].map(x => H[0][0][x] * du[0] * du[0] + 2 * H[0][1][x] * du[0] * du[1] + H[1][1][x] * du[1] * du[1] + E[0][x] * ddu[0] + E[1][x] * ddu[1]);
    return out.every(Number.isFinite) ? out : null;
  }

  /** Full analysis: samples, arc length s, frames (torsion from finite differences of r''). */
  function analyse(space, spec, N) {
    const smp = sample(space, spec, N);
    if (smp.error) return smp;
    const pts = smp.pts;
    const fr = pts.map(p => frameAt(space, p, null));
    if (space.embedded) {
      const span = pts[pts.length - 1].t - pts[0].t;
      for (let k = 0; k < pts.length; k++) {
        if (smp.pointAt && fr[k].ok) {
          const h = 1e-4 * span;
          const r2p = r2At(space, smp.pointAt(pts[k].t + h)), r2m = r2At(space, smp.pointAt(pts[k].t - h));
          if (r2p && r2m) {
            const d3 = [(r2p[0] - r2m[0]) / (2 * h), (r2p[1] - r2m[1]) / (2 * h), (r2p[2] - r2m[2]) / (2 * h)];
            const c = cross(fr[k].r1, fr[k].r2), Lc = norm(c), L1 = norm(fr[k].r1);
            fr[k].tau = Lc > 1e-10 * L1 * L1 ? dot(c, d3) / (Lc * Lc) : 0;
            continue;
          }
        }
        const kp = Math.min(pts.length - 1, k + 1), km = Math.max(0, k - 1);
        const A = fr[kp], Bf = fr[km];
        if (!fr[k].ok || !A.ok || !Bf.ok || kp === km) continue;
        const dt = pts[kp].t - pts[km].t;
        const d3 = [0, 1, 2].map(x => (A.r2[x] - Bf.r2[x]) / dt);
        const c = cross(fr[k].r1, fr[k].r2), Lc = norm(c), L1 = norm(fr[k].r1);
        fr[k].tau = Lc > 1e-10 * L1 * L1 ? dot(c, d3) / (Lc * Lc) : 0;
      }
    }
    // arc length (intrinsic speed)
    const s = [0];
    for (let k = 1; k < pts.length; k++) {
      const a = fr[k - 1].ok ? fr[k - 1].speed : 0, b = fr[k].ok ? fr[k].speed : 0;
      s.push(s[k - 1] + 0.5 * (a + b) * (pts[k].t - pts[k - 1].t));
    }
    fr.forEach((f, k) => { f.s = s[k]; });
    return { pts, frames: fr, length: s[s.length - 1] };
  }

  /** Frame at fraction q (0..1) of the arc length (nearest sample) plus Frenet–Serret residuals there. */
  function at(curve, q) {
    const fr = curve.frames, L = curve.length;
    const target = Math.max(0, Math.min(1, q)) * L;
    let k = 0;
    while (k < fr.length - 1 && fr[k + 1].s <= target) k++;
    if (k < fr.length - 1 && target - fr[k].s > fr[k + 1].s - target) k++;
    const f = fr[k];
    const res = { index: k, frame: f };
    // (1.5.13) checked by finite differences in s
    const kp = Math.min(fr.length - 1, k + 1), km = Math.max(0, k - 1);
    const A = fr[kp], B = fr[km];
    const ds = A.s - B.s;
    if (f.N && A.N && B.N && ds > 0 && Number.isFinite(f.tau)) {
      const d = (X, Y) => [0, 1, 2].map(x => (X[x] - Y[x]) / ds);
      const dT = d(A.T, B.T), dN = d(A.N, B.N), dB = d(A.B, B.B);
      res.frenet = [
        norm(dT.map((v, x) => v - f.kappa * f.N[x])),
        norm(dN.map((v, x) => v - f.tau * f.B[x] + f.kappa * f.T[x])),
        norm(dB.map((v, x) => v + f.tau * f.N[x]))
      ];
    }
    return res;
  }

  /** Colours of the curve glyphs (shared by the chart, the 3D view, the plot and the legend). */
  CV.CURVE_COL = {
    curve: '#2dd4bf', T: '#f8fafc', N: '#86efac', B: '#60a5fa',
    K: '#f87171', kn: '#fb923c', kg: '#c084fc', n: '#cbd5e1', u: '#22d3ee'
  };
  CV.NORMAL_COL = '#a3e635'; // unit surface normal at P (Point P card)

  /** Curvature vectors are drawn to scale: a unit vector (T, N, B, n, u) has the drawn length 1,
      so κN, κ(n) n and κ(g) u have the lengths |κ|, |κ(n)|, |κ(g)| (in the space's length unit).
      Above CAP the arrow is cut to CAP and flagged, so the view stays readable. */
  const ARROW_CAP = 3;
  function arrowLen(k) {
    const a = Math.abs(k);
    if (!Number.isFinite(a)) return { len: 0, cut: false };
    return a > ARROW_CAP ? { len: ARROW_CAP, cut: true } : { len: a, cut: false };
  }

  CV.curves = { sample, frameAt, analyse, at, arrowLen, ARROW_CAP };
})();
