# Heinbockel §1.5 *Differential geometry and relativity* – where it lives in the app

Book: J.H. Heinbockel, *Introduction to Tensor Calculus and Continuum Mechanics*, §1.5 (pp. 129–170).
Conventions used throughout the app are the book's:

| quantity | definition | note |
|---|---|---|
| Christoffel symbols | Γ^k_ij = g^kl [ij, l], [ij, l] = ½(∂_i g_jl + ∂_j g_il − ∂_l g_ij) | |
| Riemann–Christoffel tensor | R^σ_ijk = ∂_j Γ^σ_ik − ∂_k Γ^σ_ij + Γ^m_ik Γ^σ_mj − Γ^m_ij Γ^σ_mk (1.4.33), R_hijk = g_hσ R^σ_ijk | same as most texts |
| Gaussian curvature | K = R_1212 / g (1.5.110); sphere of radius a: R_1212 = a² sin²θ, K = 1/a² | |
| Ricci tensor | R_ij = R^s_ijs (Exercise 1.5-23) | **opposite sign** to texts that use R^s_isj; so R = −2K in 2D |
| Einstein tensor | G_ij = R_ij − ½ g_ij R | |
| Schwarzschild | ds² = −dr²/(1 − r_s/r) − r²dθ² − r² sin²θ dφ² + (1 − r_s/r) dt² (1.5.161 with c = 1) | signature − − − +, timelike: g(v, v) > 0 |

## Topics

| §1.5 topic | where | what to try |
|---|---|---|
| Space curves, Frenet–Serret, curvature and torsion (1.5.1–1.5.13) | Intrinsic page → *Curve on the surface* (3D view: T, N, B, K = dT/ds, osculating circle; graph of κ, τ against s; residuals of 1.5.13 in *Measurements*); lab → *Surface* tab → *Curves through P* | *Cylinder* → helix: κ = 1/(1+c²), τ = c/(1+c²); *Torus* → torus knot; run the marker with ▶ |
| Curvature vector on a surface K = κ(n) n + κ(g) u (1.5.23–1.5.25) | Intrinsic page → *Curve on the surface* with “K = κ(n)n + κ(g)u” and the tangent plane | *Sphere* latitude: κ = 1/sin θ splits into κ(n) = 1 and κ(g) = cot θ; *Cylinder* helix: κ(g) = 0 (a geodesic), all curvature normal |
| Normal curvature as II/I, Meusnier | *Measurements* → κ(n) = K·n against b_αβu′u′/a_αβu′u′ | *Saddle*: the diagonal x = y is a straight line (κ = 0) – an asymptotic direction |
| Geodesic curvature from the metric only (1.5.48) | *Measurements* → κ(g) = (T × K)·n against the metric formula; abstract metrics show only κ(g) | *Hyperbolic half-plane*: the horocycle y = 1 has κ(g) = 1, the half-circles κ(g) = 0 |
| Surfaces, first fundamental form, arc length on a surface | lab *Surface* tab; Intrinsic page *Metric* tab | any 3D system: the coordinate surfaces are spheres, cones, tori, paraboloids, helicoids … |
| Second fundamental form, normal curvature, Euler's formula, principal curvatures and directions | lab *Surface* tab; left panel *Colour by* and *Normal & principal directions* | *Toroidal*: torus (v = const) is elliptic outside, hyperbolic inside; *Helical*: θ = const is a helicoid (H = 0) |
| Gauss, Weingarten, Codazzi equations; third form c − 2Hb + Ka = 0 | lab *Surface* tab (numeric checks) | change parameters and watch the residuals stay ~0 |
| Geodesic curvature | lab *Surface* tab → κ_(g) of the coordinate curves on the surface | sphere: meridians κ_(g) = 0 (geodesics), latitudes not |
| Geodesics | Intrinsic page: *Geodesics* card, *Geodesic eqs* tab | sphere (great circles), torus, half-plane (half-circles), cone (unrolls to straight lines) |
| Tensor derivatives along curves, parallel transport | Intrinsic page: *Carry a vector along it*, *Parallel transport around a loop* | angle between the geodesic and the transported vector stays fixed; holonomy = ∫∫K dA |
| Riemann–Christoffel tensor, Gaussian curvature as an invariant | Intrinsic page *Curvature* tab; lab *Surface* → Theorema Egregium | catenoid vs helicoid: same metric (w = c sinh(v/c)), different embeddings |
| Geodesic coordinates, curvature from small circles | Intrinsic page: *Fan + circle* → Measurements | C/2πρ vs 1 − Kρ²/6; exactly sin ρ/ρ on the unit sphere |
| Exercises: 2D Riemann has one component (21, 22, 24, 25), 3D has six (26) | Intrinsic page *Curvature* tab | *Euclidean space (spherical coords)*: all six vanish; *3-sphere*: R_ij = −(2/a²) g_ij |
| Relativity: Minkowski metric (curvature vanishes), Schwarzschild solution of G_ij = 0 | Intrinsic page, *Relativity* group | *Minkowski*: R = 0, straight world lines; *Schwarzschild*: R_ij = 0 but R_ijkl ≠ 0 |
| Planetary motion, perihelion advance | *Schwarzschild* → example *Precessing orbit* → Measurements | measured advance vs 2π[(1 − 3r_s/p)^(−1/2) − 1] and the weak-field 3π r_s/p |
| Light bending | *Schwarzschild* → *Light ray* examples (null geodesics) | raise/lower the impact parameter; below 3√3/2 r_s the light is captured |
| Spatial curvature of the Schwarzschild geometry | *Schwarzschild space slice (Flamm paraboloid)*, 3D view | K = −r_s/(2r³) |

## Making your own

- *New custom space* (Intrinsic page): metric components (upper triangle) or an embedding; parameters and ranges may use
  parameters (e.g. `min = rs`).
- From the lab: *Surface* tab → *Open this surface in the Intrinsic view*. The fixed coordinate becomes a parameter.
- Custom coordinate systems of the lab: the *+* button in the *Coordinate system* card.

## Limits

- Charts only: geodesics stop where the coordinates end or become singular (poles, horizons, cone apex).
- 3D view only for 2D spaces given by an embedding.
- Symbolic simplification is heuristic (numerically verified, so never wrong, but not always shortest); numeric mode always works.
