/* Built-in spaces of the Intrinsic Geometry page.
   metric: upper triangle of g_ij as math.js strings (row i lists g_ii, g_i,i+1, ...);
   embed:  [x, y, z] for surfaces in R^3 (the metric is then the induced one, a_αβ = E_α·E_β);
   display: how the chart is drawn – 'chart' (u^a horizontal, u^b vertical) or 'polar'
            (u^a = radius, u^b = angle), for the coordinate pair `axes`;
   geo:    default geodesic set-up; examples: named initial conditions (velocity components). */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const PI = Math.PI;

  CV.INTRINSIC_SPACES = [
    /* ------------------------------------------------------ embedded surfaces */
    {
      id: 'sphere', group: 'surf', name: 'Sphere',
      params: [{ n: 'a', value: 1, min: 0.3, max: 3 }],
      coords: [{ n: 'theta', min: 0, max: PI, def: 1.0 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.4 }],
      embed: ['a*sin(theta)*cos(phi)', 'a*sin(theta)*sin(phi)', 'a*cos(theta)'], display: { type: 'polar' },
      geo: { psi: 70, T: 6.28 }, loop: { type: 'circle' },
      curves: [
        { name: 'Latitude circle θ = 1', u: '1', v: 't', t0: 0, t1: 6.2832 },
        { name: 'Meridian (great circle)', u: 't', v: '0.4', t0: 0.05, t1: 3.09 },
        { name: 'Spiral θ = 0.3 + 0.12 t', u: '0.3 + 0.12*t', v: 't', t0: 0, t1: 20 }
      ],
      note: 'K = 1/a² everywhere. Geodesics are great circles; a vector carried around the latitude θ = θ₀ comes back turned by 2π(1 − cos θ₀) – the area of the cap times K (Gauss–Bonnet). The poles θ = 0, π are only coordinate singularities.'
    },
    {
      id: 'cylinder', group: 'surf', name: 'Cylinder',
      params: [{ n: 'a', value: 1, min: 0.3, max: 3 }],
      coords: [{ n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.5 }, { n: 'z', min: '-inf', max: 'inf', def: 0 }],
      embed: ['a*cos(phi)', 'a*sin(phi)', 'z'],
      geo: { psi: 30, T: 8 }, loop: { type: 'rect', ha: 0.5, hb: 0.5 },
      curves: [
        { name: 'Helix z = 0.3 φ (a geodesic)', u: 't', v: '0.3*t', t0: 0, t1: 12.566 },
        { name: 'Circle z = 0 (geodesic, κ = κ(n))', u: 't', v: '0', t0: 0, t1: 6.2832 },
        { name: 'Wave z = 0.4 sin(3φ)', u: 't', v: '0.4*sin(3*t)', t0: 0, t1: 6.2832 }
      ],
      note: 'Intrinsically flat (K = 0): unrolled it is a plane strip, so its geodesics are the helices, circles and rulings – straight lines of the strip. A helix still bends and twists in space (κ, τ ≠ 0), but all its curvature is normal curvature: κ(g) = 0.'
    },
    {
      id: 'torus', group: 'surf', name: 'Torus',
      params: [{ n: 'R', value: 2, min: 1, max: 4 }, { n: 'r', value: 0.8, min: 0.2, max: 1.5 }],
      constraints: ['R > r'],
      coords: [{ n: 'u', min: 0, max: 2 * PI, periodic: true, def: 0.3 }, { n: 'v', min: 0, max: 2 * PI, periodic: true, def: 0.6 }],
      embed: ['(R+r*cos(v))*cos(u)', '(R+r*cos(v))*sin(u)', 'r*sin(v)'],
      geo: { psi: 40, T: 14 }, loop: { type: 'rect', ha: 0.5, hb: 0.6 },
      curves: [
        { name: 'Outer equator v = 0 (a geodesic)', u: 't', v: '0', t0: 0, t1: 6.2832 },
        { name: 'Top circle v = π/2 (κ(n) = 0)', u: 't', v: 'pi/2', t0: 0, t1: 6.2832 },
        { name: 'Torus knot u = 2t, v = 3t', u: '2*t', v: '3*t', t0: 0, t1: 6.2832 }
      ],
      note: 'K = cos v / (r (R + r cos v)): positive on the outside (v ≈ 0), negative on the inside (v ≈ π), zero on the top and bottom circles. ∫K dA over the whole torus is 0 (Euler characteristic 0).'
    },
    {
      id: 'pseudosphere', group: 'surf', name: 'Pseudosphere (tractricoid)',
      params: [{ n: 'a', value: 1, min: 0.3, max: 3 }],
      coords: [{ n: 'u', min: 0, max: 'inf', def: 1.0 }, { n: 'v', min: 0, max: 2 * PI, periodic: true, def: 0.5 }],
      embed: ['a*sech(u)*cos(v)', 'a*sech(u)*sin(v)', 'a*(u-tanh(u))'],
      geo: { psi: 60, T: 4 }, loop: { type: 'rect', ha: 0.4, hb: 0.8 },
      note: 'Surface of revolution of the tractrix: K = −1/a² everywhere – a piece of the hyperbolic plane in R³. The rim u = 0 is a cuspidal edge (the metric degenerates there).'
    },
    {
      id: 'cone', group: 'surf', name: 'Cone',
      params: [{ n: 'alpha', value: 0.5, min: 0.1, max: 1.5 }],
      coords: [{ n: 's', min: 0, max: 'inf', def: 1.5 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.3 }],
      embed: ['s*sin(alpha)*cos(phi)', 's*sin(alpha)*sin(phi)', 's*cos(alpha)'], display: { type: 'polar' },
      geo: { psi: 100, T: 5 }, loop: { type: 'circle' },
      note: 'Intrinsically flat (K = 0 away from the apex: it unrolls into a plane sector). Yet a vector carried once around the apex turns by 2π(1 − sin α): all curvature sits at the apex – compare the holonomy with ∫K dA = 0.'
    },
    {
      id: 'catenoid', group: 'surf', name: 'Catenoid',
      params: [{ n: 'c', value: 1, min: 0.3, max: 2 }],
      coords: [{ n: 'u', min: 0, max: 2 * PI, periodic: true, def: 0.4 }, { n: 'v', min: '-inf', max: 'inf', def: 0.4 }],
      embed: ['c*cosh(v/c)*cos(u)', 'c*cosh(v/c)*sin(u)', 'v'],
      geo: { psi: 30, T: 6 }, loop: { type: 'circle' },
      note: 'Minimal surface (H = 0), K = −1/(c² cosh⁴(v/c)). It is locally isometric to the helicoid: with w = c sinh(v/c) both metrics read (c² + w²) du² + dw². Same intrinsic geometry, different embedding – see the Theorema Egregium.'
    },
    {
      id: 'helicoid', group: 'surf', name: 'Helicoid',
      params: [{ n: 'c', value: 1, min: 0.3, max: 2 }],
      coords: [{ n: 'u', min: '-inf', max: 'inf', def: 0.4 }, { n: 'w', min: '-inf', max: 'inf', def: 0.5 }],
      embed: ['w*cos(u)', 'w*sin(u)', 'c*u'],
      geo: { psi: 30, T: 6 }, loop: { type: 'rect', ha: 0.6, hb: 0.6 },
      note: 'ds² = (c² + w²) du² + dw² – the same metric as the catenoid written with w = c sinh(v/c). K = −c²/(c² + w²)².'
    },
    {
      id: 'saddle', group: 'surf', name: 'Saddle  z = k(x² − y²)',
      params: [{ n: 'k', value: 0.4, min: -1, max: 1 }],
      coords: [{ n: 'x', min: '-inf', max: 'inf', def: 0.4 }, { n: 'y', min: '-inf', max: 'inf', def: 0.3 }],
      embed: ['x', 'y', 'k*(x^2-y^2)'],
      geo: { psi: 20, T: 3 }, loop: { type: 'rect', ha: 0.5, hb: 0.5 },
      curves: [
        { name: 'Diagonal x = y (straight line: κ = 0)', u: 't', v: 't', t0: -1.5, t1: 1.5 },
        { name: 'Section y = 0 (parabola, geodesic)', u: 't', v: '0', t0: -1.5, t1: 1.5 },
        { name: 'Circle x² + y² = 1', u: 'cos(t)', v: 'sin(t)', t0: 0, t1: 6.2832 }
      ],
      note: 'Graph of a function (Monge patch). K = −4k²/(1 + 4k²(x² + y²))² < 0: nearby geodesics spread apart.'
    },
    {
      id: 'bump', group: 'surf', name: 'Gaussian bump',
      params: [{ n: 'h', value: 1, min: -2, max: 2 }, { n: 'w', value: 0.8, min: 0.3, max: 2 }],
      coords: [{ n: 'x', min: '-inf', max: 'inf', def: -1.6 }, { n: 'y', min: '-inf', max: 'inf', def: -0.5 }],
      embed: ['x', 'y', 'h*exp(-(x^2+y^2)/w^2)'],
      geo: { psi: 15, T: 4, fan: true, fanN: 24 }, loop: { type: 'rect', ha: 0.5, hb: 0.5 },
      note: 'K > 0 on the cap, K < 0 on the surrounding ring, K → 0 far away. A fan of geodesics shot past the bump is focused like light by a lens – the 2D cousin of gravitational lensing.'
    },

    /* ------------------------------------------------------ abstract 2D metrics */
    {
      id: 'flatpolar', group: 'abs', name: 'Plane in polar coordinates',
      coords: [{ n: 'r', min: 0, max: 'inf', def: 1.2 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.5 }],
      metric: [['1', '0'], ['r^2']], display: { type: 'polar' },
      geo: { psi: 100, T: 3 }, loop: { type: 'circle' },
      note: 'Γ ≠ 0 but R_1212 = 0: curvilinear coordinates on a flat space. Geodesics are straight lines; parallel transport around any loop returns the vector unchanged.'
    },
    {
      id: 'halfplane', group: 'abs', name: 'Hyperbolic plane (Poincaré half-plane)',
      params: [{ n: 'a', value: 1, min: 0.3, max: 3 }],
      coords: [{ n: 'x', min: '-inf', max: 'inf', def: 0 }, { n: 'y', min: 0, max: 'inf', def: 1 }],
      metric: [['a^2/y^2', '0'], ['a^2/y^2']],
      geo: { psi: 30, T: 3, fan: true, fanN: 16 }, loop: { type: 'rect', ha: 0.4, hb: 0.3 },
      note: 'K = −1/a². No embedding in R³ exists for the whole plane (Hilbert). Geodesics are vertical lines and half-circles centred on y = 0; geodesic circles grow exponentially (C = 2πa sinh(ρ/a)).'
    },
    {
      id: 'disk', group: 'abs', name: 'Hyperbolic plane (Poincaré disk)',
      coords: [{ n: 'r', min: 0, max: 1, def: 0.3 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.6 }],
      metric: [['4/(1-r^2)^2', '0'], ['4*r^2/(1-r^2)^2']], display: { type: 'polar' },
      geo: { psi: 80, T: 3, fan: true, fanN: 16 }, loop: { type: 'circle' },
      note: 'Conformal model: angles are Euclidean, lengths blow up near r = 1. K = −1; geodesics are circle arcs meeting the rim at right angles.'
    },
    {
      id: 'warped', group: 'abs', name: 'Surface of revolution ds² = dr² + f(r)² dφ²',
      params: [{ n: 'b', value: 0.5, min: -1, max: 1 }],
      coords: [{ n: 'r', min: 0, max: 'inf', def: 1.2 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.3 }],
      metric: [['1', '0'], ['(r + b*r^3)^2']], display: { type: 'polar' },
      geo: { psi: 100, T: 2.5, fan: true, fanN: 18 }, loop: { type: 'circle' },
      note: 'Rotationally symmetric metric with f(r) = r + b r³: K = −f″/f = −6b/(1 + b r²). Edit f in a copy to try your own profile; K = −f″/f is the Jacobi equation for the spreading of geodesics.'
    },

    /* ------------------------------------------------------ 3D */
    {
      id: 'flat3', group: '3d', name: 'Euclidean space (spherical coords)',
      coords: [{ n: 'rho', min: 0, max: 'inf', def: 1.5 }, { n: 'theta', min: 0, max: PI, def: PI / 2 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.4 }],
      metric: [['1', '0', '0'], ['rho^2', '0'], ['rho^2*sin(theta)^2']], display: { type: 'polar', axes: [0, 2] },
      geo: { psi: 100, T: 3 },
      note: 'All 6 independent components of R_ijkl vanish (Exercise 1.5-26): the curvilinear coordinates do not make the space curved. The view shows the equatorial plane θ = π/2.'
    },
    {
      id: 's3', group: '3d', name: '3-sphere',
      params: [{ n: 'a', value: 1, min: 0.3, max: 3 }],
      coords: [{ n: 'chi', min: 0, max: PI, def: 1.0 }, { n: 'theta', min: 0, max: PI, def: PI / 2 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.4 }],
      metric: [['a^2', '0', '0'], ['a^2*sin(chi)^2', '0'], ['a^2*sin(chi)^2*sin(theta)^2']], display: { type: 'polar', axes: [0, 2] },
      geo: { psi: 70, T: 6.28 },
      note: 'Space of constant curvature: R_ijkl = (1/a²)(g_ik g_jl − g_il g_jk); with the book’s Ricci convention R_ij = R^s_ijs this gives R_ij = −(2/a²) g_ij and R = −6/a². The slice θ = π/2 is a 2-sphere (the view uses χ as a radius).'
    },

    /* ------------------------------------------------------ relativity (4D) */
    {
      id: 'minkowski', group: 'gr', name: 'Minkowski space-time (spherical)',
      coords: [{ n: 'r', min: 0, max: 'inf', def: 8 }, { n: 'theta', min: 0, max: PI, def: PI / 2 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0 }, { n: 't', min: '-inf', max: 'inf', def: 0 }],
      metric: [['-1', '0', '0', '0'], ['-r^2', '0', '0'], ['-r^2*sin(theta)^2', '0'], ['1']],
      display: { type: 'polar', axes: [0, 2] },
      geo: { mode: 'comp', T: 30 },
      examples: [
        { name: 'Free particle (straight line)', u: [8, PI / 2, 0, 0], v: [-0.3, 0, 0.03, 0], norm: 'timelike', solve: 3, T: 40 },
        { name: 'Light ray', u: [8, PI / 2, 0, 0], v: [-1, 0, 0.08, 0], norm: 'null', solve: 3, T: 20 }
      ],
      note: 'ds² = −dr² − r²dθ² − r² sin²θ dφ² + c²dt² with c = 1 – the book’s flat metric (§1.5 Relativity): the curvature tensor vanishes, so it cannot describe gravity. Free particles move on straight lines.'
    },
    {
      id: 'schwarzschild', group: 'gr', name: 'Schwarzschild space-time',
      params: [{ n: 'rs', value: 1, min: 0.2, max: 3 }],
      coords: [{ n: 'r', min: 'rs', max: 'inf', def: 12 }, { n: 'theta', min: 0, max: PI, def: PI / 2 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0 }, { n: 't', min: '-inf', max: 'inf', def: 0 }],
      metric: [['-1/(1-rs/r)', '0', '0', '0'], ['-r^2', '0', '0'], ['-r^2*sin(theta)^2', '0'], ['1-rs/r']],
      display: { type: 'polar', axes: [0, 2] },
      geo: { mode: 'comp', T: 1500 },
      examples: [
        { name: 'Precessing orbit (perihelion advance)', u: [12, PI / 2, 0, 0], v: [0, 0, 0.0163, 0], norm: 'timelike', solve: 3, T: 1500 },
        { name: 'Circular orbit r = 12', u: [12, PI / 2, 0, 0], v: [0, 0, 0.018185, 0], norm: 'timelike', solve: 3, T: 900 },
        { name: 'Radial plunge', u: [12, PI / 2, 0, 0], v: [0, 0, 0, 0], norm: 'timelike', solve: 3, T: 60 },
        { name: 'Light ray bent by the mass (impact parameter 5 r_s)', u: [30, PI / 2, PI, 0], v: [-1, 0, 0.0056317, 0], norm: 'null', solve: 3, T: 90, view: 32 },
        { name: 'Light grazing the photon sphere (b = 2.64 r_s)', u: [30, PI / 2, PI, 0], v: [-1, 0, 0.0029444, 0], norm: 'null', solve: 3, T: 120, view: 32 }
      ],
      note: 'The book’s solution of G_ij = 0 (1.5.161–163) with e^v = e^{−u} = 1 − r_s/r (r_s = 2GM/c², c = 1). The Ricci tensor vanishes but R_ijkl does not (Kretschmann 12 r_s²/r⁶). Timelike geodesics are orbits: their perihelion advances by ≈ 3π r_s / (a(1 − e²)) per revolution.'
    },
    {
      id: 'flamm', group: 'gr', name: 'Schwarzschild space slice (Flamm paraboloid)',
      params: [{ n: 'rs', value: 1, min: 0.2, max: 3 }],
      coords: [{ n: 'r', min: 'rs', max: 'inf', def: 2.5 }, { n: 'phi', min: 0, max: 2 * PI, periodic: true, def: 0.4 }],
      embed: ['r*cos(phi)', 'r*sin(phi)', '2*sqrt(rs*(r-rs))'],
      display: { type: 'polar' },
      geo: { psi: 100, T: 6, fan: true, fanN: 18 }, loop: { type: 'circle' },
      note: 'The spatial part of the Schwarzschild metric in the equatorial plane at fixed t: dr²/(1 − r_s/r) + r²dφ². Embedded in R³ it is Flamm’s paraboloid, K = −r_s/(2r³).'
    }
  ];

  CV.INTRINSIC_GROUPS = [
    { id: 'surf', label: 'Surfaces in R³' },
    { id: 'abs', label: 'Abstract 2D metrics' },
    { id: '3d', label: '3D spaces' },
    { id: 'gr', label: 'Relativity (signature − − − +, c = 1)' },
    { id: 'lab', label: 'From the lab' },
    { id: 'custom', label: 'Custom' }
  ];
})();
