// Tests for the Intrinsic Geometry page logic (spaces, presets, experiments).  node tests/intrinsic.cjs
const load = require('./load.cjs');
const CV = load(['intrinsic/space.js', 'intrinsic/metrics.js', 'intrinsic/experiments.js', 'intrinsic/curves.js']);
let failed = 0, passed = 0;
const near = (a, b, tol, msg) => {
  const ok = Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
  if (ok) passed++; else { failed++; console.log('FAIL', msg, 'got', a, 'expected', b); }
};
const check = (c, msg) => { if (c) passed++; else { failed++; console.log('FAIL', msg); } };
const space = id => new CV.Space(CV.INTRINSIC_SPACES.find(d => d.id === id));
const K = (s, u) => s.metric.at(u).K;
const C = Math.cosh, Sh = Math.sinh;

(async () => {
  const t0 = Date.now();
  // closed-form Gaussian curvatures
  near(K(space('sphere'), [1, 0.4]), 1, 1e-8, 'sphere');
  { const s = space('torus'); const v = 2.1; near(K(s, [0.3, v]), Math.cos(v) / (0.8 * (2 + 0.8 * Math.cos(v))), 1e-8, 'torus'); }
  near(K(space('pseudosphere'), [1.1, 0.5]), -1, 1e-7, 'pseudosphere');
  near(K(space('cone'), [1.5, 0.3]), 0, 1e-9, 'cone');
  near(K(space('catenoid'), [0.4, 0.7]), -1 / C(0.7) ** 4, 1e-8, 'catenoid');
  near(K(space('helicoid'), [0.4, 0.5]), -1 / (1 + 0.25) ** 2, 1e-8, 'helicoid');
  near(K(space('saddle'), [0.4, 0.3]), -4 * 0.16 / (1 + 4 * 0.16 * 0.25) ** 2, 1e-8, 'saddle');
  near(K(space('halfplane'), [0, 1]), -1, 1e-9, 'half-plane');
  near(K(space('disk'), [0.3, 0.6]), -1, 1e-8, 'disk');
  near(K(space('warped'), [1.2, 0.3]), -6 * 0.5 / (1 + 0.5 * 1.44), 1e-8, 'warped');
  near(K(space('flamm'), [2.5, 0.4]), -1 / (2 * 2.5 ** 3), 1e-8, 'flamm');
  near(K(space('flatpolar'), [1.2, 0.5]), 0, 1e-9, 'flat polar');
  { const s = space('s3'); const r = s.metric.at([1, 1.2, 0.4]); near(r.scalar, -6, 1e-7, 'S3 book scalar'); }
  { const s = space('schwarzschild'); const r = s.metric.at([5, 1.1, 0.3, 0], { kretschmann: true });
    near(r.kretschmann, 12 / 5 ** 6, 1e-8, 'Kretschmann'); near(Math.max(...r.ricci.flat().map(Math.abs)), 0, 1e-10, 'Ricci 0'); }
  { const s = space('minkowski'); const r = s.metric.at([5, 1.1, 0.3, 0]); near(Math.max(...r.Rlow.map(c => Math.abs(c.v))), 0, 1e-10, 'Minkowski flat');
    const sg = s.signature([5, 1.1, 0.3, 0]); check(sg.pos === 1 && sg.neg === 3, 'signature −−−+'); }
  // lean K (used in hot loops) equals the full computation
  for (const def of CV.INTRINSIC_SPACES.filter(d => d.coords.length === 2)) {
    const s = new CV.Space(def); const u = s.defaultPoint();
    near(s.metric.gaussK(u), s.metric.at(u).K, 1e-9, 'gaussK ' + def.id);
  }
  { const s = new CV.Space({ id: 'x', coords: [{ n: 'p', min: 0, max: 3, def: 1 }, { n: 'q', min: 0, max: 3, def: 0.7 }], metric: [['1+p^2*q', 'p*q/3'], ['2+sin(p*q)']] });
    near(s.metric.gaussK([1.1, 0.8]), s.metric.at([1.1, 0.8]).K, 1e-9, 'gaussK non-diagonal'); }
  // curves on surfaces (1.5.1-1.5.48)
  { const s = space('sphere'); const th = 1;
    const c = CV.curves.analyse(s, { type: 'expr', u: '1', v: 't', t0: 0, t1: 6.2832 });
    const f = CV.curves.at(c, 0.3).frame;
    near(f.kappa, 1 / Math.sin(th), 1e-9, 'latitude kappa'); near(Math.abs(f.kn), 1, 1e-9, 'latitude kn');
    near(Math.abs(f.kg), Math.cos(th) / Math.sin(th), 1e-9, 'latitude kg'); near(f.kgInt, f.kg, 1e-9, 'kg intrinsic = extrinsic');
    near(f.kn, f.knForm, 1e-9, 'kn = II/I'); near(f.tau, 0, 1e-6, 'plane curve: tau = 0');
    near(c.length, 2 * Math.PI * Math.sin(th), 1e-4, 'arc length');
    const fs = CV.curves.at(c, 0.5).frenet; fs.forEach(v => near(v, 0, 1e-3, 'Frenet-Serret residual')); }
  { const s = space('cylinder'); const c0 = 0.3;
    const c = CV.curves.analyse(s, { type: 'expr', u: 't', v: c0 + '*t', t0: 0, t1: 12.566 });
    const f = CV.curves.at(c, 0.4).frame;
    near(f.kappa, 1 / (1 + c0 * c0), 1e-9, 'helix kappa'); near(Math.abs(f.tau), c0 / (1 + c0 * c0), 1e-5, 'helix tau');
    near(f.kg, 0, 1e-9, 'helix is a geodesic'); near(f.kgInt, 0, 1e-9, 'helix kg intrinsic');
    const fs = CV.curves.at(c, 0.4).frenet; fs.forEach(v => near(v, 0, 1e-3, 'Frenet-Serret helix')); }
  { const s = space('halfplane'); // abstract metric: horocycle y = 1 has kg = 1, a geodesic semicircle kg = 0
    const h = CV.curves.analyse(s, { type: 'expr', u: 't', v: '1', t0: -1, t1: 1 });
    near(Math.abs(CV.curves.at(h, 0.5).frame.kgInt), 1, 1e-9, 'horocycle kg = 1');
    const g = CV.curves.analyse(s, { type: 'expr', u: 'cos(t)', v: 'sin(t)', t0: 0.2, t1: 2.9 });
    near(CV.curves.at(g, 0.3).frame.kgInt, 0, 1e-9, 'semicircle is a geodesic'); }
  { const s = space('torus'); const fr = CV.geo.planeFrame(s, [0.3, 0.6], [0, 1]);
    const g = CV.geo.geodesic(s, [0.3, 0.6], fr[0].map((x, i) => 0.6 * x + 0.8 * fr[1][i]), 6, []);
    const c = CV.curves.analyse(s, { type: 'geo', geo: g });
    near(CV.curves.at(c, 0.5).frame.kg, 0, 1e-6, 'computed geodesic has kg = 0'); }
  // curvature vectors are drawn to scale (unit vector = length 1), cut above ARROW_CAP
  { const A = CV.curves.arrowLen, cap = CV.curves.ARROW_CAP;
    near(A(0.4).len, 0.4, 1e-12, 'to scale: kg = 0.4 -> 0.4 of u'); check(!A(0.4).cut, 'kg = 0.4 not cut');
    near(A(-1.7).len, 1.7, 1e-12, 'to scale: sign is the direction, length |k|');
    near(A(cap * 5).len, cap, 1e-12, 'large k cut at the cap'); check(A(cap * 5).cut, 'large k flagged as cut');
    near(A(NaN).len, 0, 0, 'NaN -> no arrow'); }
  // both fundamental forms of embedded surfaces (numeric, and symbolic against numeric)
  { const s = space('sphere'); const f = s.forms([1, 0.4]);
    near(f.a[0][0], 1, 1e-12, 'sphere I: a11'); near(f.a[1][1], Math.sin(1) ** 2, 1e-12, 'sphere I: a22');
    near(Math.abs(f.b[0][0]), 1, 1e-12, 'sphere II: |b11| = a'); near(Math.abs(f.b[1][1]), Math.sin(1) ** 2, 1e-12, 'sphere II: |b22|');
    near(f.K, 1, 1e-12, 'sphere K = b/a'); near(Math.abs(f.H), 1, 1e-12, 'sphere |H| = 1/a'); near(f.k1 - f.k2, 0, 1e-6, 'sphere umbilic'); }
  { const s = space('cylinder'); const f = s.forms([0.5, 0.2]);
    near(f.K, 0, 1e-12, 'cylinder K = 0'); near(Math.abs(f.H), 0.5, 1e-12, 'cylinder |H| = 1/2a'); near(f.b[1][1], 0, 1e-12, 'cylinder ruling: b22 = 0'); }
  for (const def of CV.INTRINSIC_SPACES.filter(d => d.embed)) {
    const s = new CV.Space(def); const u = s.defaultPoint(); const f = s.forms(u);
    if (!f.ok) continue;
    near(f.K, s.metric.gaussK(u), 1e-7, 'Theorema Egregium b/a = R1212/a ' + def.id);
    const F = await s.symbolic('forms');
    const V = u.concat(s.pvals);
    const ev = nd => CV.compileNode(nd, s.names)(V);
    for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) near(ev(F.b[p][q]), f.b[p][q], 1e-7, 'symbolic b' + (p + 1) + (q + 1) + ' ' + def.id);
    F.N.forEach((nd, ax) => near(ev(nd), f.N[ax], 1e-7, 'symbolic N ' + def.id));
    near(ev(F.K), f.K, 1e-7, 'symbolic K from II ' + def.id); near(ev(F.H), f.H, 1e-7, 'symbolic H ' + def.id);
  }
  // every preset: symbolic curvature finishes and agrees numerically
  for (const def of CV.INTRINSIC_SPACES) {
    const s = new CV.Space(def);
    const t = Date.now();
    const R = await s.symbolic('curvature');
    const u = s.defaultPoint();
    const num = s.metric.at(u);
    const vals = u.concat(s.pvals);
    const f = nd => CV.compileNode(nd, s.names)(vals);
    if (s.n === 2) near(f(R.K), num.K, 1e-6, 'symbolic K ' + def.id);
    else near(f(R.scalar), num.scalar, 1e-6, 'symbolic scalar ' + def.id);
    console.log('   ', def.id.padEnd(14), 'symbolic curvature', Date.now() - t, 'ms', s.n === 2 ? 'K = ' + R.K.toString() : 'R = ' + R.scalar.toString());
  }
  // geodesic circle on the unit sphere: C = 2π sin ρ
  { const s = space('sphere'); const rho = 1.0;
    const fr = CV.geo.fan(s, [Math.PI / 2, 0.4], [0, 1], 24, rho); // away from the poles (coordinate singularities)
    check(fr.complete, 'fan complete');
    near(fr.ratio, Math.sin(rho) / rho, 2e-4, 'geodesic circle sphere'); }
  { const s = space('halfplane'); const rho = 0.8;
    const fr = CV.geo.fan(s, [0, 1], [0, 1], 24, rho);
    near(fr.ratio, Math.sinh(rho) / rho, 2e-4, 'geodesic circle H2'); }
  // holonomy: cone apex 2π(1 − sin α); sphere latitude; torus rectangle vs ∫K dA
  { const s = space('cone'); const h = CV.geo.holonomy(s, [1.5, 0.3], { type: 'circle' }, [1, 0]);
    near(h.angle, CV.geo.wrapPi(2 * Math.PI * (1 - Math.sin(0.5))), 1e-6, 'cone holonomy');
    near(h.regions[0].value, 0, 1e-9, 'cone ∫K = 0'); }
  { const s = space('sphere'); const h = CV.geo.holonomy(s, [1, 0.4], { type: 'circle' }, [1, 0]);
    near(h.angle, CV.geo.wrapPi(2 * Math.PI * (1 - Math.cos(1))), 1e-6, 'sphere latitude holonomy');
    near(h.regions[0].value, 2 * Math.PI * (1 - Math.cos(1)), 1e-6, 'cap area'); }
  { const s = space('torus'); const h = CV.geo.holonomy(s, [0.3, 0.6], { type: 'rect', ha: 0.5, hb: 0.6 }, [1, 0]);
    near(h.angle, CV.geo.wrapPi(h.regions[0].value), 1e-6, 'torus rectangle: holonomy = ∫K dA');
    check(h.lenDrift < 1e-8, 'transport keeps the length'); }
  // Schwarzschild: precessing orbit, advance ≈ 3π rs / (a (1 − e²)) (weak-field estimate)
  { const s = space('schwarzschild'); const ex = s.def.examples[0];
    const nv = CV.geo.normalise(s, ex.u, ex.v, ex.norm, ex.solve);
    check(nv.ok, 'normalise timelike');
    near(s.metric.dot(ex.u, nv.v, nv.v), 1, 1e-12, 'g(v,v) = 1');
    const g = CV.geo.geodesic(s, ex.u, nv.v, ex.T, [], { maxPts: 20000 });
    check(g.reason === 'done', 'orbit integrated: ' + g.reason);
    check(g.drift < 1e-6, 'g(v,v) conserved, drift ' + g.drift);
    const pa = CV.geo.periapsis(g.pts, 0, 2);
    check(pa && pa.mins.length >= 3, 'several periapses');
    const p = pa.a * (1 - pa.e * pa.e);
    const weak = 3 * Math.PI / p, strong = 2 * Math.PI * (1 / Math.sqrt(1 - 3 / p) - 1);
    console.log('    perihelion advance', pa.advance.toFixed(4), 'rad/orbit; 2π[(1−3rs/p)^(−1/2) − 1] =', strong.toFixed(4), '; weak field 3π rs/p =', weak.toFixed(4));
    near(pa.advance, strong, 0.02, 'advance vs 2π[(1−3rs/p)^(−1/2) − 1]');
    const c = s.def.examples[1]; const nc = CV.geo.normalise(s, c.u, c.v, c.norm, c.solve);
    const gc = CV.geo.geodesic(s, c.u, nc.v, c.T, [], { maxPts: 20000 });
    near(Math.max(...gc.pts.map(p => Math.abs(p.u[0] - 12))), 0, 1e-3, 'circular orbit stays at r = 12');
    const l = s.def.examples[3]; const nl = CV.geo.normalise(s, l.u, l.v, l.norm, l.solve);
    near(s.metric.dot(l.u, nl.v, nl.v), 0, 1e-12, 'null');
    const gl = CV.geo.geodesic(s, l.u, nl.v, l.T, [], { maxPts: 20000 });
    const end = gl.pts[gl.pts.length - 1];
    const defl = end.u[2] - Math.PI - Math.PI; // total change of φ minus π (straight line)
    console.log('    light deflection (b = 5 rs, finite distance)', (gl.pts[gl.pts.length - 1].u[2] - l.u[2]).toFixed(4), 'rad swept; ends at r =', end.u[0].toFixed(2), gl.reason);
  }
  console.log(passed + ' checks passed, ' + failed + ' failed (' + (Date.now() - t0) + ' ms)');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.log(e.stack); process.exit(1); });
