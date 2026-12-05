// Unit tests for the shared tensor core (and the lab's engine/surface helpers).
// Run:  node tests/run.cjs
const load = require('./load.cjs');
const CV = load(['lab/systems.js', 'lab/engine.js', 'lab/surface.js']);
const math = CV.math || globalThis.math;
let failed = 0, passed = 0;
const near = (a, b, tol, msg) => {
  const ok = Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
  if (ok) passed++; else { failed++; console.log('FAIL', msg, 'got', a, 'expected', b); }
};
const check = (cond, msg) => { if (cond) passed++; else { failed++; console.log('FAIL', msg); } };
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('linear algebra 4x4', () => {
  const M = [[4, 1, 0, 2], [1, 3, 1, 0], [0, 1, 5, 1], [2, 0, 1, 6]];
  const I = CV.tensor.inv(M);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    let s = 0; for (let k = 0; k < 4; k++) s += M[i][k] * I[k][j];
    near(s, i === j ? 1 : 0, 1e-12, 'inv ' + i + j);
  }
  near(CV.tensor.det(M), 235, 1e-12, 'det');
});

test('sphere: K = 1/a^2, R_1212 = a^2 sin^2', () => {
  const m = new CV.Metric({ cnames: ['theta', 'phi'], pnames: ['a'], g: [['a^2', '0'], [null, 'a^2*sin(theta)^2']] });
  m.setParams([2]);
  const r = m.at([0.7, 1.1]);
  near(r.K, 0.25, 1e-9, 'K');
  near(r.Rlow[0].v, 4 * Math.sin(0.7) ** 2, 1e-9, 'R1212');
  near(r.Gamma[0][1][1], -Math.sin(0.7) * Math.cos(0.7), 1e-12, 'Gamma^theta_phiphi');
  near(r.scalar, -2 * 0.25, 1e-9, 'book Ricci scalar (R_ij = R^s_ijs) = -2K');
});

test('torus K = cos v /(r (R + r cos v))', () => {
  const m = new CV.Metric({ cnames: ['u', 'v'], pnames: ['R', 'r'], g: [['(R+r*cos(v))^2', '0'], [null, 'r^2']] });
  m.setParams([2, 0.7]);
  const v = 2.2;
  near(m.at([0.3, v]).K, Math.cos(v) / (0.7 * (2 + 0.7 * Math.cos(v))), 1e-8, 'K torus');
});

test('Poincare half-plane K = -1, non-diagonal metric agrees after shear', () => {
  const m = new CV.Metric({ cnames: ['x', 'y'], g: [['1/y^2', '0'], [null, '1/y^2']] });
  near(m.at([0.4, 1.3]).K, -1, 1e-9, 'K H2');
  // same space in sheared coords x = s + k t, y = t :  dx = ds + k dt
  const k = 0.6;
  const s = new CV.Metric({ cnames: ['s', 't'], pnames: ['k'], g: [['1/t^2', 'k/t^2'], [null, '(1+k^2)/t^2']] });
  s.setParams([k]);
  near(s.at([0.2, 0.9]).K, -1, 1e-8, 'K sheared H2');
});

test('flat 3D spherical coordinates: Riemann = 0', () => {
  const m = new CV.Metric({ cnames: ['r', 'theta', 'phi'], g: [['1', '0', '0'], [null, 'r^2', '0'], [null, null, 'r^2*sin(theta)^2']] });
  const r = m.at([1.3, 0.8, 0.4]);
  let mx = 0; r.Rlow.forEach(c => { mx = Math.max(mx, Math.abs(c.v)); });
  near(mx, 0, 1e-9, 'flat R');
});

test('Schwarzschild (book signature): Ricci = 0, Kretschmann = 12 rs^2 / r^6', () => {
  const g = [['-1/(1-rs/r)', '0', '0', '0'], [null, '-r^2', '0', '0'], [null, null, '-r^2*sin(theta)^2', '0'], [null, null, null, '1-rs/r']];
  const m = new CV.Metric({ cnames: ['r', 'theta', 'phi', 't'], pnames: ['rs'], g });
  m.setParams([1]);
  const r = m.at([3.1, 1.0, 0.3, 0], { kretschmann: true });
  let mx = 0; r.ricci.forEach(row => row.forEach(v => { mx = Math.max(mx, Math.abs(v)); }));
  near(mx, 0, 1e-9, 'Ricci flat');
  near(r.kretschmann, 12 / 3.1 ** 6, 1e-8, 'Kretschmann');
});

test('geodesic on the unit sphere is a great circle; transported vector keeps its length', () => {
  const m = new CV.Metric({ cnames: ['theta', 'phi'], g: [['1', '0'], [null, 'sin(theta)^2']] });
  const u0 = [Math.PI / 2, 0], v0 = [-Math.sin(0.5), Math.cos(0.5)]; // unit speed
  const res = m.geodesic(u0, v0, { T: 2 * Math.PI, W: [[1, 0]], maxPts: 20000 });
  check(res.reason === 'done', 'geodesic done: ' + res.reason);
  const end = res.pts[res.pts.length - 1];
  const P = u => [Math.sin(u[0]) * Math.cos(u[1]), Math.sin(u[0]) * Math.sin(u[1]), Math.cos(u[0])];
  const a = P(u0), b = P(end.u);
  near(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 0, 1e-6, 'closes after 2pi');
  near(m.dot(end.u, end.W[0], end.W[0]), 1, 1e-6, '|W| conserved');
  near(m.dot(end.u, end.v, end.v), 1, 1e-6, '|v| conserved');
});

test('holonomy around a latitude circle = 2 pi (1 - cos theta0) = integral of K dA', () => {
  const m = new CV.Metric({ cnames: ['theta', 'phi'], g: [['1', '0'], [null, 'sin(theta)^2']] });
  const th = 0.6;
  const curve = t => ({ u: [th, t], du: [0, 1] });
  const res = m.transport(curve, 0, 2 * Math.PI, [[1, 0]]);
  const end = res.pts[res.pts.length - 1];
  let ang = m.angle2(end.u, [1, 0], end.W[0]);
  // phi: 0 -> 2pi at theta0 has the cap theta < theta0 on its left: positive orientation in (theta, phi)
  const cap = m.integrateK(0, th, 0, 2 * Math.PI, 40);
  near(cap, 2 * Math.PI * (1 - Math.cos(th)), 1e-6, 'integral K dA of cap');
  const expected = ((cap % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  near(ang, expected, 1e-6, 'holonomy angle');
});

(async () => {
  // symbolic tests
  test('symbolic sphere: K = 1/a^2', async () => {
    const names = ['theta', 'phi', 'a'];
    const ctx = { names, samples: [[0.7, 0.3, 1.2], [1.1, 2, 0.8], [0.4, 1, 2], [2.1, 0.2, 1.5], [1.3, 4, 0.6]] };
    const P = s => math.parse(s);
    const g = [[P('a^2'), CV.ZERO], [CV.ZERO, P('a^2*sin(theta)^2')]];
    const gi = [[P('1/a^2'), CV.ZERO], [CV.ZERO, P('1/(a^2*sin(theta)^2)')]];
    const { Gamma } = await CV.tensor.christoffelSym({ g, gi, cnames: ['theta', 'phi'], ctx });
    const R = await CV.tensor.riemannSym({ g, gi, Gamma, cnames: ['theta', 'phi'], ctx });
    const f = CV.compileNode(R.K, names);
    near(f([0.9, 0.1, 1.7]), 1 / 1.7 ** 2, 1e-9, 'symbolic K value');
    check(R.K.toString().replace(/\s/g, '').length < 12, 'K simplified: ' + R.K.toString());
  });
  test('symbolic Schwarzschild: Ricci = 0', async () => {
    const cn = ['r', 'theta', 'phi', 't'], names = cn.concat(['rs']);
    const ctx = { names, samples: [[3, 0.7, 0.3, 1, 1], [4.2, 1.1, 2, 0, 1.3], [2.5, 0.4, 1, 2, 0.7], [6, 2.1, 0.2, 1, 1.1], [3.3, 1.3, 4, 0.5, 0.9]], maxLen: 1400 };
    const P = s => math.parse(s), Z = CV.ZERO;
    const g = [[P('-1/(1-rs/r)'), Z, Z, Z], [Z, P('-r^2'), Z, Z], [Z, Z, P('-r^2*sin(theta)^2'), Z], [Z, Z, Z, P('1-rs/r')]];
    const gi = [[P('-(1-rs/r)'), Z, Z, Z], [Z, P('-1/r^2'), Z, Z], [Z, Z, P('-1/(r^2*sin(theta)^2)'), Z], [Z, Z, Z, P('1/(1-rs/r)')]];
    const t0 = Date.now();
    const { Gamma } = await CV.tensor.christoffelSym({ g, gi, cnames: cn, ctx });
    const R = await CV.tensor.riemannSym({ g, gi, Gamma, cnames: cn, ctx });
    check(R.ricci.every(row => row.every(x => CV.isZeroNode(x))), 'Ricci all zero: ' + R.ricci.map(r => r.map(String).join(',')).join(' | '));
    console.log('   (Schwarzschild symbolic in', Date.now() - t0, 'ms)');
  });
  test('lab engine still computes Christoffel symbolically (spherical)', async () => {
    const def = CV.BUILTIN_SYSTEMS.find(d => d.id === 'spherical');
    const sys = new CV.CoordSystem(def);
    const ch = await sys.symbolic('christoffel');
    check(ch.Gamma[0][1][1].toString().replace(/\s/g, '') === '-rho', 'Gamma^rho_thetatheta = -rho, got ' + ch.Gamma[0][1][1]);
  });
  test('coordinate surfaces: K, H, Codazzi, Weingarten, Theorema Egregium', async () => {
    const sys = id => new CV.CoordSystem(CV.BUILTIN_SYSTEMS.find(d => d.id === id));
    const sph = sys('spherical');
    const s = CV.surfaceAt(sph, [1.8, 0.9, 0.7], 0);
    near(s.K, 1 / 1.8 ** 2, 1e-9, 'sphere K');
    near(Math.abs(s.H), 1 / 1.8, 1e-9, 'sphere |H|');
    check(s.umbilic, 'sphere is umbilic');
    near(s.Kint, s.K, 1e-7, 'sphere K intrinsic');
    s.weingarten.forEach(w => w.forEach(v => near(v, 0, 1e-5, 'Weingarten sphere')));
    s.codazzi.forEach(v => near(v, 0, 1e-5, 'Codazzi sphere'));
    s.rel.forEach(r => r.forEach(v => near(v, 0, 1e-9, 'c - 2Hb + Ka = 0')));
    const cyl = CV.surfaceAt(sys('cylindrical'), [1.6, 0.8, 0.6], 0);
    near(cyl.K, 0, 1e-9, 'cylinder K');
    near(Math.abs(cyl.H), 1 / 3.2, 1e-9, 'cylinder |H|');
    check(cyl.type === 'parabolic', 'cylinder parabolic: ' + cyl.type);
    const cone = CV.surfaceAt(sph, [1.8, 0.9, 0.7], 1);
    near(cone.K, 0, 1e-9, 'cone K');
    near(cone.Kint, 0, 1e-7, 'cone K intrinsic');
    const tor = sys('toroidal');
    for (const u of [[1.1, 0.9, 0.8], [2.6, 0.5, 0.2], [-0.4, 1.4, 3]]) {
      const t = CV.surfaceAt(tor, u, 1); // v = const: tori
      near(t.Kint, t.K, 1e-6, 'torus egregium at ' + u);
      t.codazzi.forEach(v => near(v, 0, 1e-4, 'Codazzi torus'));
      const ff = CV.surfaceCurvFast(tor, u, 1);
      near(ff.K, t.K, 1e-9, 'fast K'); near(ff.H, t.H, 1e-9, 'fast H');
    }
    const hel = CV.surfaceAt(sys('helical'), [1.2, 0.6, 0.5], 1); // helicoid: minimal surface
    near(hel.H, 0, 1e-9, 'helicoid H = 0');
    check(hel.K < 0, 'helicoid K < 0');
    near(hel.Kint, hel.K, 1e-6, 'helicoid egregium');
  });
  test('Frenet-Serret and geodesic curvature of coordinate curves', async () => {
    const sys = id => new CV.CoordSystem(CV.BUILTIN_SYSTEMS.find(d => d.id === id));
    const hel = sys('helical'); // z-curves at fixed r, theta are helices r(cos(theta+kz), sin(theta+kz), z)
    const u = [1.5, 0.6, 0.5], k = 0.6;
    const z = CV.curveFrenet(hel, u, 2);
    near(z.kappa, 1.5 * k * k / (1 + 1.5 ** 2 * k * k), 1e-6, 'helix curvature');
    near(Math.abs(z.tau), k / (1 + 1.5 ** 2 * k * k), 1e-5, 'helix torsion');
    const sph = sys('spherical');
    const s = CV.surfaceAt(sph, [2, 0.9, 0.7], 0);
    const mer = CV.curveFrenet(sph, [2, 0.9, 0.7], 1, s.N); // meridian: great circle, a geodesic
    near(mer.kg, 0, 1e-9, 'meridian is a geodesic'); near(Math.abs(mer.kn), 0.5, 1e-9, 'meridian normal curvature');
    const lat = CV.curveFrenet(sph, [2, 0.9, 0.7], 2, s.N); // latitude circle
    near(lat.kappa, 1 / (2 * Math.sin(0.9)), 1e-6, 'latitude curvature');
    near(Math.abs(lat.kg), Math.cos(0.9) / (2 * Math.sin(0.9)), 1e-6, 'latitude geodesic curvature');
    near(lat.kn * lat.kn + lat.kg * lat.kg, lat.kappa * lat.kappa, 1e-6, 'kappa^2 = kn^2 + kg^2');
  });
  test('symbolic surface: sphere rho = const', async () => {
    const sph = new CV.CoordSystem(CV.BUILTIN_SYSTEMS.find(d => d.id === 'spherical'));
    const r = await CV.surfaceSym(sph, 0);
    const vals = [1.7, 0.6, 0.4];
    const ev = nd => CV.compileNode(nd, sph.names)(vals);
    near(ev(r.K), 1 / 1.7 ** 2, 1e-9, 'sym K');
    near(ev(r.Kint), 1 / 1.7 ** 2, 1e-9, 'sym K intrinsic');
    console.log('   K =', r.K.toString(), ' H =', r.H.toString(), ' Kint =', r.Kint.toString());
  });
  for (const [name, fn] of tests) {
    try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, e.stack); }
  }
  console.log(passed + ' checks passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
