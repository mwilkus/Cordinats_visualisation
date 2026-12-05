/* 3D view of an embedded surface r(u, v) on the Intrinsic Geometry page: the surface coloured by
   its Gaussian curvature, coordinate lines, P, geodesics, transported vectors and the holonomy
   loop – the same objects as in the chart view, mapped through the embedding. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

  class EmbedView {
    constructor(container, cb) {
      this.container = container;
      this.cb = cb;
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
      } else if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; }
    }

    _loop() {
      this._raf = requestAnimationFrame(() => this._loop());
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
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
    rebuild(st, resetCam) {
      const sp = this.space;
      while (this.surfGroup.children.length) { const ch = this.surfGroup.children.pop(); this._dispose(ch); }
      if (!sp || !sp.embedded) return;
      const [ra, rb] = this._ranges(st);
      this._rr = [ra, rb];
      const N = 140, M = 140;
      const W = M + 1;
      const pos = new Float32Array((N + 1) * W * 3), col = new Float32Array((N + 1) * W * 3);
      const valid = new Uint8Array((N + 1) * W);
      const Ks = new Float64Array((N + 1) * W);
      const box = new THREE.Box3();
      for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
        const u = [ra[0] + (ra[1] - ra[0]) * i / N, rb[0] + (rb[1] - rb[0]) * j / M];
        const x = sp.pos(u);
        const id = i * W + j;
        const ok = x.every(Number.isFinite);
        valid[id] = ok ? 1 : 0;
        if (ok) { pos.set(x, id * 3); box.expandByPoint(V3(x[0], x[1], x[2])); }
        const r = ok ? sp.metric.at(u) : null;
        Ks[id] = r && r.ok ? r.K : NaN;
      }
      const absK = []; Ks.forEach(k => { if (Number.isFinite(k)) absK.push(Math.abs(k)); });
      let sc = CV.quantile(absK, 0.95);
      if (!(sc > 1e-12)) sc = 0;
      this.kScale = sc;
      for (let id = 0; id < Ks.length; id++) {
        const rgb = CV.curvRGB(sc ? Ks[id] / sc : 0);
        col[id * 3] = rgb[0] / 255; col[id * 3 + 1] = rgb[1] / 255; col[id * 3 + 2] = rgb[2] / 255;
      }
      const idx = [];
      const size = box.getSize(V3(0, 0, 0)).length() || 1;
      const jump = size * 0.25;
      const d2 = (p, q) => (pos[p * 3] - pos[q * 3]) ** 2 + (pos[p * 3 + 1] - pos[q * 3 + 1]) ** 2 + (pos[p * 3 + 2] - pos[q * 3 + 2]) ** 2;
      const ok = (p, q) => valid[p] && valid[q] && d2(p, q) < jump * jump;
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
      const step = 10;
      for (let i = 0; i <= N; i += step) for (let j = 0; j < M; j++) { const a = i * W + j; if (ok(a, a + 1)) lp.push(...pos.slice(a * 3, a * 3 + 3), ...pos.slice((a + 1) * 3, (a + 1) * 3 + 3)); }
      for (let j = 0; j <= M; j += step) for (let i = 0; i < N; i++) { const a = i * W + j; if (ok(a, a + W)) lp.push(...pos.slice(a * 3, a * 3 + 3), ...pos.slice((a + W) * 3, (a + W) * 3 + 3)); }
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

    /** Dynamic objects: P, geodesics, fan, loop. */
    update(st) {
      while (this.dynGroup.children.length) { const ch = this.dynGroup.children.pop(); this._dispose(ch); }
      const sp = this.space;
      if (!sp || !sp.embedded) return;
      const S = this.size || 1;
      const x = sp.pos(st.point);
      this.pMesh.visible = x.every(Number.isFinite);
      if (this.pMesh.visible) { this.pMesh.position.set(x[0], x[1], x[2]); this.pMesh.scale.setScalar(S * 0.008); }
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
