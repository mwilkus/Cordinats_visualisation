/* 3D view of an embedded surface r(u, v) on the Intrinsic Geometry page: the surface coloured by
   its Gaussian curvature, coordinate lines, P, geodesics, transported vectors and the holonomy
   loop – the same objects as in the chart view, mapped through the embedding. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  class EmbedView {
    constructor(container, cb, labelLayer) {
      this.container = container;
      this.cb = cb;
      this.labelLayer = labelLayer || null;
      this.lbls = [];
      const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.setClearColor(0x000000, 0);
      container.appendChild(r.domElement);
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
      this.camera.up.set(0, 0, 1);
      this.controls = new THREE.OrbitControls(this.camera, r.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.09;
      this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
      const d1 = new THREE.DirectionalLight(0xffffff, 0.75); d1.position.set(4, -3, 7); this.scene.add(d1);
      const d2 = new THREE.DirectionalLight(0xaab4ff, 0.35); d2.position.set(-5, 4, -3); this.scene.add(d2);
      this.surfGroup = new THREE.Group(); this.scene.add(this.surfGroup);
      this.dynGroup = new THREE.Group(); this.scene.add(this.dynGroup);
      this.markerGroup = new THREE.Group(); this.scene.add(this.markerGroup);
      this._tmpV = V3(0, 0, 0);
      this._baseLbls = [];
      this._markerLbls = [];
      this._lastFast = false;
      this.pMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshPhongMaterial({ color: 0xffffff, emissive: 0x555566 }));
      this.scene.add(this.pMesh);
      this.active = false;
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(container);
      r.domElement.addEventListener('dblclick', ev => this._pick(ev));
    }

    resize() {
      const w = this.container.clientWidth, h = this.container.clientHeight;
      if (!w || !h) return;
      this.renderer.setSize(w, h, false);
      this.renderer.domElement.style.width = w + 'px';
      this.renderer.domElement.style.height = h + 'px';
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }

    setActive(on) {
      this.active = on;
      this.container.style.display = on ? '' : 'none';
      if (on) {
        this.resize();
        if (!this._raf) this._loop();
      } else {
        if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; }
        this.lbls.forEach(l => { l.el.style.display = 'none'; });
      }
    }

    _loop() {
      this._raf = requestAnimationFrame(() => this._loop());
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this._placeLabels();
    }

    /** HTML labels (KaTeX) at 3D points, re-projected every frame. */
    // labels are pooled by their TeX: during the marker animation they are moved, not re-created
    // (a freshly created label would flash at the corner until the next frame places it)
    _clearLabels(target) {
      this._lblPool = this._lblPool || new Map();
      if (target === 'marker') this._markerLbls = [];
      else { this._baseLbls = []; this._markerLbls = []; }
    }
    _label(tex, pos, color, dy, target) {
      if (!this.labelLayer) return;
      const key = tex + '|' + color;
      let el = this._lblPool.get(key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'elbl';
        el.style.color = color;
        el.style.display = 'none';
        katex.render(tex, el, { throwOnError: false });
        this.labelLayer.appendChild(el);
        this._lblPool.set(key, el);
      }
      const list = target === 'marker' ? this._markerLbls : this._baseLbls;
      list.push({ el, key, pos: pos.clone(), dy: dy || 0 });
    }
    _finishLabels() {
      this.lbls = this._baseLbls.concat(this._markerLbls);
      const used = new Set(this.lbls.map(l => l.key));
      for (const [key, el] of this._lblPool) if (!used.has(key)) { el.remove(); this._lblPool.delete(key); }
      this._placeLabels();
    }
    _placeLabels() {
      if (!this.lbls.length) return;
      const w = this.container.clientWidth, h = this.container.clientHeight;
      const v = this._tmpV;
      for (let i = 0; i < this.lbls.length; i++) {
        const l = this.lbls[i];
        v.copy(l.pos).project(this.camera);
        if (v.z > 1 || v.z < -1) { l.el.style.display = 'none'; continue; }
        l.el.style.display = '';
        l.el.style.transform = 'translate(' + ((v.x + 1) / 2 * w + 6).toFixed(1) + 'px,' + ((1 - v.y) / 2 * h - 10 + l.dy).toFixed(1) + 'px)';
      }
    }

    _dispose(obj) {
      obj.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
      });
    }

    /** Parameter rectangle drawn in 3D: full periodic ranges, a window around P otherwise. */
    _ranges(st) {
      const sp = this.space;
      return [0, 1].map(i => {
        const [lo, hi] = sp.range(i);
        if (Number.isFinite(lo) && Number.isFinite(hi)) return [lo, hi];
        const [a, b] = sp.sampleRange(i);
        const c = st.point[i], w = Math.max(b - a, 1);
        let x0 = Number.isFinite(lo) ? Math.max(lo, c - w) : c - w;
        let x1 = Number.isFinite(hi) ? Math.min(hi, c + w) : c + w;
        if (Number.isFinite(lo) && x0 === lo) x1 = Math.max(x1, lo + 2 * w);
        return [x0, x1];
      });
    }

    setSpace(space, st) {
      this.space = space;
      this.rebuild(st, true);
    }

    /** Surface mesh (rebuilt when the space, its parameters or the drawn window change). */
    rebuild(st, resetCam, fast) {
      const sp = this.space;
      this._lastFast = !!fast;
      while (this.surfGroup.children.length) { const ch = this.surfGroup.children.pop(); this._dispose(ch); }
      if (!sp || !sp.embedded) return;
      const [ra, rb] = this._ranges(st);
      this._rr = [ra, rb];
      const N = fast ? 52 : 120, M = fast ? 52 : 120;
      const W = M + 1;
      const total = (N + 1) * W;
      const pos = new Float32Array(total * 3), col = new Float32Array(total * 3);
      const valid = new Uint8Array(total);
      const Ks = new Float64Array(total);
      const box = new THREE.Box3();
      const tmpV = this._tmpV;
      const cfn = sp.curvatureFn('K');
      const kFn = cfn.f;
      const u = [0, 0];
      const da = (ra[1] - ra[0]) / N, db = (rb[1] - rb[0]) / M;
      for (let i = 0; i <= N; i++) {
        u[0] = ra[0] + da * i;
        for (let j = 0; j <= M; j++) {
          u[1] = rb[0] + db * j;
          const x = sp.pos(u);
          const id = i * W + j;
          const ok = Number.isFinite(x[0]) && Number.isFinite(x[1]) && Number.isFinite(x[2]);
          valid[id] = ok ? 1 : 0;
          if (ok) {
            const o = id * 3;
            pos[o] = x[0]; pos[o + 1] = x[1]; pos[o + 2] = x[2];
            box.expandByPoint(tmpV.set(x[0], x[1], x[2]));
            Ks[id] = kFn(u);
          } else {
            Ks[id] = NaN;
          }
        }
      }
      const absK = [];
      for (let id = 0; id < total; id++) { const k = Ks[id]; if (Number.isFinite(k)) absK.push(Math.abs(k)); }
      let sc = CV.quantile(absK, 0.95);
      if (!(sc > 1e-12)) sc = 0;
      this.kScale = sc;
      for (let id = 0; id < total; id++) {
        const rgb = CV.curvRGB(sc ? Ks[id] / sc : 0);
        const o = id * 3;
        col[o] = rgb[0] / 255; col[o + 1] = rgb[1] / 255; col[o + 2] = rgb[2] / 255;
      }
      const idx = [];
      const size = box.getSize(tmpV).length() || 1;
      const jump2 = (size * 0.25) * (size * 0.25);
      const ok = (p, q) => {
        if (!valid[p] || !valid[q]) return false;
        const p3 = p * 3, q3 = q * 3;
        const dx = pos[p3] - pos[q3], dy = pos[p3 + 1] - pos[q3 + 1], dz = pos[p3 + 2] - pos[q3 + 2];
        return dx * dx + dy * dy + dz * dz < jump2;
      };
      for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
        const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
        if (ok(a, c) && ok(c, d) && ok(d, a)) idx.push(a, c, d);
        if (ok(a, d) && ok(d, b) && ok(b, a)) idx.push(a, d, b);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({
        color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.82,
        shininess: 25, specular: 0x222222, depthWrite: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1
      }));
      mesh.userData.prm = { ra, rb, N, M };
      this.mesh = mesh;
      this.surfGroup.add(mesh);
      // coordinate lines
      const lp = [];
      const stepI = Math.max(1, Math.round(N / 12)), stepJ = Math.max(1, Math.round(M / 12));
      for (let i = 0; i <= N; i += stepI) for (let j = 0; j < M; j++) {
        const a = i * W + j, b = a + 1;
        if (ok(a, b)) {
          const a3 = a * 3, b3 = b * 3;
          lp.push(pos[a3], pos[a3 + 1], pos[a3 + 2], pos[b3], pos[b3 + 1], pos[b3 + 2]);
        }
      }
      for (let j = 0; j <= M; j += stepJ) for (let i = 0; i < N; i++) {
        const a = i * W + j, b = a + W;
        if (ok(a, b)) {
          const a3 = a * 3, b3 = b * 3;
          lp.push(pos[a3], pos[a3 + 1], pos[a3 + 2], pos[b3], pos[b3 + 1], pos[b3 + 2]);
        }
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
      this.surfGroup.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 })));
      this.size = size;
      if (resetCam) {
        const ctr = box.getCenter(V3(0, 0, 0));
        this.controls.target.copy(ctr);
        const R = size * 0.75;
        this.camera.position.set(ctr.x + R * 1.1, ctr.y - R * 1.4, ctr.z + R * 0.9);
        this.camera.near = size / 500; this.camera.far = size * 50; this.camera.updateProjectionMatrix();
      }
      if (this.cb.onEmbedInfo) this.cb.onEmbedInfo({ scale: this.kScale });
    }

    _line(us, color, width) {
      const sp = this.space;
      const pts = [];
      us.forEach(u => { const x = sp.pos(u); if (x.every(Number.isFinite)) pts.push(V3(x[0], x[1], x[2])); });
      if (pts.length < 2) return;
      // lift slightly off the surface along the camera direction is not needed: draw on top
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({ color, linewidth: width || 1, depthTest: false, transparent: true, opacity: 0.95 });
      const l = new THREE.Line(g, m);
      l.renderOrder = 5;
      this.dynGroup.add(l);
    }

    _arrow(u, W, len, color) {
      const sp = this.space;
      const x = sp.pos(u), J = sp.jac(u);
      const v = V3(J[0][0] * W[0] + J[1][0] * W[1], J[0][1] * W[0] + J[1][1] * W[1], J[0][2] * W[0] + J[1][2] * W[1]);
      const L = v.length();
      if (!(L > 0) || !x.every(Number.isFinite)) return;
      const a = new THREE.ArrowHelper(v.clone().normalize(), V3(x[0], x[1], x[2]), len * L, new THREE.Color(color).getHex(), len * L * 0.3, len * L * 0.15);
      a.traverse(o => { if (o.material) { o.material.depthTest = false; o.material.transparent = true; } o.renderOrder = 6; });
      this.dynGroup.add(a);
    }

    /** Unit normal N = (E₁ × E₂)/|E₁ × E₂| at P (same orientation as N and b_αβ in the Metric tab). */
    _normalAt(u, x, S) {
      const f = this.space.forms(u);
      if (!f.ok) return;
      const X = V3(x[0], x[1], x[2]), n = V3(f.N[0], f.N[1], f.N[2]), len = S * 0.18;
      const a = new THREE.ArrowHelper(n, X, len, new THREE.Color(CV.NORMAL_COL).getHex(), len * 0.22, len * 0.11);
      a.traverse(o => { if (o.material) { o.material.depthTest = false; o.material.transparent = true; } o.renderOrder = 8; });
      this.dynGroup.add(a);
      this._label('\\mathbf N', X.clone().addScaledVector(n, len * 1.08), CV.NORMAL_COL);
    }

    /** Dynamic objects: P, geodesics, fan, loop. */
    update(st) {
      while (this.dynGroup.children.length) { const ch = this.dynGroup.children.pop(); this._dispose(ch); }
      this._clearLabels();
      const sp = this.space;
      if (!sp || !sp.embedded) { this._finishLabels(); return; }
      const S = this.size || 1;
      const x = sp.pos(st.point);
      this.pMesh.visible = x.every(Number.isFinite);
      if (this.pMesh.visible) { this.pMesh.position.set(x[0], x[1], x[2]); this.pMesh.scale.setScalar(S * 0.008); }
      if (st.showNormal && this.pMesh.visible) this._normalAt(st.point, x, S);
      const R = st.results || {};
      if (R.fan) {
        R.fan.geos.forEach(g => this._line(g.pts.map(p => p.u), 0xfbbf24));
        if (R.fan.complete) { const e = R.fan.geos.map(g => g.pts[g.pts.length - 1].u); this._line(e.concat([e[0]]), 0x22d3ee); }
      }
      if (R.geo && R.geo.pts) {
        this._line(R.geo.pts.map(p => p.u), 0xfbbf24);
        const g = R.geo;
        if (g.pts[0].W && g.pts[0].W.length) {
          const L0 = this._len(g.pts[0].u, g.pts[0].W[0]);
          const sc = L0 > 0 ? S * 0.06 / L0 : 0;
          for (let q = 0; q <= 14; q++) { const p = g.pts[Math.round((g.pts.length - 1) * q / 14)]; this._arrow(p.u, p.W[0], sc, '#f472b6'); }
        }
      }
      if (st.curveOn && R.curve && !R.curve.error) {
        this._drawCurveTube(R.curve);
        this.updateCurveMarker(st);
      } else {
        while (this.markerGroup.children.length) { const ch = this.markerGroup.children.pop(); this._dispose(ch); }
        this._finishLabels();
      }
      if (R.loop && !R.loop.error) {
        const L = R.loop;
        this._line(L.pts.map(p => p.u), 0xa78bfa);
        const L0 = this._len(L.pts[0].u, L.pts[0].W[0]);
        const sc = L0 > 0 ? S * 0.05 / L0 : 0;
        for (let q = 0; q < 16; q++) { const p = L.pts[Math.round((L.pts.length - 1) * q / 16)]; this._arrow(p.u, p.W[0], sc, '#a78bfa'); }
        const last = L.pts[L.pts.length - 1];
        this._arrow(last.u, last.W[0], sc, '#f0abfc');
        this._arrow(L.pts[0].u, L.pts[0].W[0], sc, '#ffffff');
      }
    }

    _drawCurveTube(c) {
      const C = CV.CURVE_COL, S = this.size || 1;
      const pts = c.frames.filter(f => f.ok && f.x).map(f => V3(f.x[0], f.x[1], f.x[2]));
      if (pts.length > 2) {
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(800, pts.length * 2), S * 0.0045, 6, false);
        const m = new THREE.Mesh(tube, new THREE.MeshPhongMaterial({ color: C.curve, emissive: new THREE.Color(C.curve).multiplyScalar(0.35) }));
        this.dynGroup.add(m);
      }
    }

    /** Fast marker-only update (no tube / geodesic rebuild during marker drag or playback). */
    updateCurveMarker(st) {
      while (this.markerGroup.children.length) { const ch = this.markerGroup.children.pop(); this._dispose(ch); }
      this._clearLabels('marker');
      const R = st.results || {};
      const at = st.curveOn && R.curve && !R.curve.error ? R.curveAt : null;
      if (!at) { this._finishLabels(); return; }
      const C = CV.CURVE_COL, S = this.size || 1;
      const f = at.frame;
      if (!f.ok || !f.T) { this._finishLabels(); return; }
      const X = V3(f.x[0], f.x[1], f.x[2]);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(S * 0.011, 20, 14), new THREE.MeshPhongMaterial({ color: 0xffffff, emissive: 0x666666 }));
      dot.position.copy(X);
      dot.renderOrder = 7;
      this.markerGroup.add(dot);
      const L = S * 0.15;
      const arrow = (vec, len, color, tex, opacity, dy) => {
        const v = V3(vec[0], vec[1], vec[2]);
        if (!(len > 1e-9) || !(v.length() > 0)) return;
        const a = new THREE.ArrowHelper(v.clone().normalize(), X, len, new THREE.Color(color).getHex(), Math.min(len * 0.3, L * 0.3), Math.min(len * 0.16, L * 0.15));
        a.traverse(o => { if (o.material) { o.material.depthTest = false; o.material.transparent = true; o.material.opacity = opacity || 1; } o.renderOrder = 8; });
        this.markerGroup.add(a);
        if (tex) this._label(tex, X.clone().add(v.clone().normalize().multiplyScalar(len * 1.05)), color, dy, 'marker');
      };
      if (st.cvPlane) {
        const s = L * 1.25;
        const T = V3(...f.T), U = V3(...f.uS);
        const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => X.clone().addScaledVector(T, a * s).addScaledVector(U, b * s));
        const g = new THREE.BufferGeometry().setFromPoints(q);
        g.setIndex([0, 1, 2, 0, 2, 3]);
        const plane = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x9fb4d8, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
        plane.renderOrder = 6;
        this.markerGroup.add(plane);
        const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(q), new THREE.LineBasicMaterial({ color: 0x9fb4d8, transparent: true, opacity: 0.45, depthTest: false }));
        this.markerGroup.add(edge);
      }
      if (st.cvFrenet) {
        arrow(f.T, L, C.T, '\\mathbf T');
        if (f.N) arrow(f.N, L, C.N, '\\mathbf N');
        if (f.B) arrow(f.B, L, C.B, '\\mathbf B');
      }
      if (st.cvSplit) {
        // to scale: the unit vectors n, u (like T, N, B) are L long, κN, κ(n) n, κ(g) u are |κ| L long
        // (cut at ARROW_CAP · L and marked so in the label)
        const kv = (k, tex) => {
          const a = CV.curves.arrowLen(k);
          // constant TeX (labels are pooled by it): the value itself is in the graph and Measurements
          return { len: a.len * L, tex: a.cut ? tex + '\\;(\\text{cut at } ' + CV.curves.ARROW_CAP + ')' : tex };
        };
        arrow(f.n, L, C.n, '\\mathbf n', 0.6, 16);
        arrow(f.uS, L, C.u, '\\mathbf u', 0.6, 16);
        if (f.kappa > 1e-9) { const a = kv(f.kappa, '\\mathbf K'); arrow(f.K, a.len, C.K, a.tex, 1, -20); }
        if (Math.abs(f.kn) > 1e-9) { const a = kv(f.kn, '\\kappa_{(n)}\\mathbf n'); arrow(f.n.map(x => x * Math.sign(f.kn)), a.len, C.kn, a.tex, 1, -16); }
        if (Math.abs(f.kg) > 1e-9) { const a = kv(f.kg, '\\kappa_{(g)}\\mathbf u'); arrow(f.uS.map(x => x * Math.sign(f.kg)), a.len, C.kg, a.tex, 1, -16); }
      }
      if (st.cvOsc && f.kappa > 1e-9 && 1 / f.kappa < S * 3) {
        const R = 1 / f.kappa;
        const N = V3(...f.N), T = V3(...f.T);
        const ctr = X.clone().addScaledVector(N, R);
        const cp = [];
        for (let q = 0; q <= 96; q++) {
          const a = 2 * Math.PI * q / 96;
          cp.push(ctr.clone().addScaledVector(N, -R * Math.cos(a)).addScaledVector(T, R * Math.sin(a)));
        }
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(cp), new THREE.LineDashedMaterial({ color: C.N, dashSize: S * 0.02, gapSize: S * 0.012, depthTest: false, transparent: true }));
        l.computeLineDistances();
        l.renderOrder = 7;
        this.markerGroup.add(l);
        const cm = new THREE.Mesh(new THREE.SphereGeometry(S * 0.006, 12, 8), new THREE.MeshBasicMaterial({ color: C.N }));
        cm.position.copy(ctr);
        this.markerGroup.add(cm);
      }
      this._finishLabels();
    }

    _len(u, W) {
      const J = this.space.jac(u);
      return Math.hypot(J[0][0] * W[0] + J[1][0] * W[1], J[0][1] * W[0] + J[1][1] * W[1], J[0][2] * W[0] + J[1][2] * W[1]);
    }

    _pick(ev) {
      if (!this.mesh) return;
      const r = this.renderer.domElement.getBoundingClientRect();
      const n = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(n, this.camera);
      const h = rc.intersectObject(this.mesh, false)[0];
      if (!h) return;
      const { ra, rb, N, M } = this.mesh.userData.prm;
      const W = M + 1;
      const uv = id => [ra[0] + (ra[1] - ra[0]) * Math.floor(id / W) / N, rb[0] + (rb[1] - rb[0]) * (id % W) / M];
      const A = uv(h.face.a), B = uv(h.face.b), C = uv(h.face.c);
      const pa = this.mesh.geometry.getAttribute('position');
      const bc = new THREE.Vector3();
      THREE.Triangle.getBarycoord(h.point, V3().fromBufferAttribute(pa, h.face.a), V3().fromBufferAttribute(pa, h.face.b), V3().fromBufferAttribute(pa, h.face.c), bc);
      const u = [0, 1].map(i => bc.x * A[i] + bc.y * B[i] + bc.z * C[i]);
      this.cb.onDragPoint(u, true);
    }
  }

  CV.EmbedView = EmbedView;
})();
