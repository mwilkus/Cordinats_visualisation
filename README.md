# Curvilinear Coordinates Lab

Interactive browser app for tensor calculus and differential geometry. Two pages share one core:

- **Coordinates lab** (`index.html`) – curvilinear coordinate systems of Euclidean 2D/3D space: covariant and contravariant bases, metric tensor, Christoffel symbols, vector fields, and the extrinsic geometry of the coordinate surfaces.
- **Intrinsic Geometry Lab** (`intrinsic.html`) – geometry from a metric alone (any dimension 2–4, any signature): Riemann–Christoffel tensor, Gaussian curvature, Ricci/Einstein tensors, geodesics, parallel transport and holonomy, and the Schwarzschild space-time.

The differential-geometry parts follow §1.5 of J.H. Heinbockel, *Introduction to Tensor Calculus and Continuum Mechanics* (conventions included); [docs/heinbockel-1.5.md](docs/heinbockel-1.5.md) maps the chapter's topics to the app and lists experiments.

## Vector fields

The *Vector field* card defines a field by its contravariant (`V^i`), covariant (`V_i`) or physical (`V_(i)`) components as functions of the coordinates and parameters (Cartesian `x, y, z` may be used as well). It is drawn as arrows (2D: Cartesian grid; 3D: on the active coordinate surfaces and/or a lattice), optional evenly spaced streamlines, and in 2D an optional background map of |V|, div V or rot V. The *Field* tab lists, at P or symbolically (computed on request, cancellable): all component forms, |V|, the covariant derivative ∂V + ΓV = ∇V in both index positions, divergence, curl, the strain tensor ∇₍ᵢVⱼ₎ (Killing test) and (V·∇)V.

## Surface geometry (lab, *Surface* tab)

For a 3D system, the coordinate surface u^k = const through P is studied as a surface parametrised by the two other coordinates: first, second and third fundamental forms, unit normal, shape operator, Gaussian and mean curvature, principal curvatures and directions, the equations of Gauss, Weingarten and Codazzi (checked numerically), Frenet–Serret frames of the coordinate curves with their normal and geodesic curvature, and the Theorema Egregium (K from the second form against K = R₁₂₁₂/a from the induced metric). Surfaces can be coloured by K or H, and N with the principal directions drawn at P. *Open this surface in the Intrinsic view* hands the induced metric (and the embedding) to the other page.

## Intrinsic Geometry Lab

A space is a coordinate patch with a metric g_ij – typed in directly or induced by an embedding r(u, v) in R³ – or one of the built-in spaces (sphere, torus, pseudosphere, cone, catenoid/helicoid, saddle, Gaussian bump, hyperbolic half-plane and disk, surfaces of revolution, flat and spherical 3D spaces, Minkowski and Schwarzschild space-time in the book's signature − − − +, Flamm's paraboloid). The right panel gives the metric (for 2D spaces also the first fundamental form I = a_αβ du^α du^β and, for embedded surfaces, the unit normal, the second fundamental form II = b_αβ du^α du^β and K, H, κ₁, κ₂ from the two forms), Christoffel symbols, curvature (independent components of R_hijk, K, Ricci, scalar, Einstein, Kretschmann) and the geodesic equations with their first integrals, symbolically or at P. Point P has an option to draw the unit surface normal N at P (embedded surfaces, 3D view). The chart view (rectangular or polar) shows a curvature background, metric ellipses, geodesics (one, or a fan with its geodesic circle), a vector parallel-transported along a geodesic or around a loop; embedded surfaces also have a 3D view. A *Curve on the surface* (a formula u^α(t), the geodesic from P or a coordinate curve) is followed by a marker showing T, N, B, the curvature vector K = dT/ds and its split into κ(n) n + κ(g) u, the osculating circle and the tangent plane, with a graph of κ, κ(n), κ(g) and τ against the arc length. The *Measurements* tab reports the experiments: conservation of g(u̇, u̇) and of the momenta of cyclic coordinates, circumference of geodesic circles against 2πρ(1 − Kρ²/6), holonomy against ∫∫K dA (Gauss–Bonnet), and the perihelion advance of Schwarzschild orbits.

## Code layout

```
js/core/       shared: expression compiler + verified simplifier (expr.js), rational canonicalizer (cas.js),
               metric-only tensor calculus, integrators, geodesics, transport (tensor.js), UI widgets, helpers
js/lab/        the coordinates lab (systems, engine, fields, surface geometry, 2D/3D views, editor, app)
js/intrinsic/  the Intrinsic Geometry page (space, presets, experiments, chart and 3D views, editor, app)
tests/         node tests/run.cjs  (core + lab)   ·   node tests/intrinsic.cjs  (intrinsic page logic)
```

The tests load the browser modules into Node (no dependencies besides the bundled math.js) and check closed-form results: curvature of every preset, Theorema Egregium, Codazzi/Weingarten, Frenet–Serret, geodesic circles, holonomy on the sphere, cone and torus, and the Schwarzschild orbit.

## Running

No build step. Serve the folder with any static server and open it in a browser:

```sh
python -m http.server 8000
# then open http://localhost:8000
```

## Third-party libraries (bundled in `vendor/`)

- [three.js](https://threejs.org/) r147 + OrbitControls — MIT
- [math.js](https://mathjs.org/) 15.2.0 — Apache-2.0 (includes decimal.js — MIT)
- [KaTeX](https://katex.org/) 0.19.0 — MIT

Full license texts are in `vendor/licenses/`; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

The project's own code is released under the [MIT License](LICENSE).
