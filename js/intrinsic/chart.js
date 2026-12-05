/* Chart view of the Intrinsic Geometry page: the coordinate plane (u^a, u^b) of a Space, drawn
   either directly (u^a horizontal, u^b vertical) or in polar form (u^a radius, u^b angle).
   Other coordinates are held at the values of P. Layers: curvature background, coordinate
   grid, metric ellipses (Tissot indicatrices), geodesics, transported vectors, holonomy loop,
   P with its direction handle. Mouse: drag P / the handle, drag to pan, wheel to zoom,
   double-click to move P. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});

  const COL = {
    grid: 'rgba(150,160,185,0.16)', gridMajor: 'rgba(150,160,185,0.3)', tick: '#7d869b',
    geo: '#fbbf24', geoFan: 'rgba(251,191,36,0.75)', circle: '#22d3ee', vec: '#f472b6',
    loop: '#a78bfa', loopVec: '#a78bfa', tissot: 'rgba(125,211,252,0.55)', outside: 'rgba(6,8,12,0.55)'
  };

  class ChartView {
    constructor(canvas, cb) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.cb = cb;
      this.active = false;
      this.k = 100; this.cx = 0; this.cy = 0; // screen = (cx + x k, cy − y k)
      this._bind();
      this._ro = new ResizeObserver(() => { this.resize(); this.request(); });
      this._ro.observe(canvas.parentElement);
    }

    resize() {
      const host = this.canvas.parentElement;
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const oldW = this.w, oldH = this.h;
      this.w = w; this.h = h; this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
      if (oldW && oldH) { this.cx += (w - oldW) / 2; this.cy += (h - oldH) / 2; }
    }

    setActive(on) {
      this.active = on;
      this.canvas.style.display = on ? '' : 'none';
      if (on) { this.resize(); this.request(); }
    }

    /* --------------------------------------------------- plane mapping */
    setSpace(space, st) {
      this.space = space;
      this.resetView(st);
    }
    axes(st) { return st.axes; }
    polar(st) { return st.display === 'polar'; }
    toPlane(ua, ub, st) { return this.polar(st) ? [ua * Math.cos(ub), ua * Math.sin(ub)] : [ua, ub]; }
    fromPlane(x, y, st) {
      if (!this.polar(st)) return [x, y];
      let ph = Math.atan2(y, x);
      const b = st.axes[1];
      const [lo, hi] = this.space.range(b);
      if (Number.isFinite(lo) && Number.isFinite(hi) && this.space.coords[b].periodic) {
        const w = hi - lo; ph = lo + ((((ph - lo) % w) + w) % w);
      }
      return [Math.hypot(x, y), ph];
    }
    /** Jacobian of the plane map at (ua, ub): columns d(plane)/d(ua), d(plane)/d(ub). */
    planeJac(ua, ub, st) {
      if (!this.polar(st)) return [[1, 0], [0, 1]];
      return [[Math.cos(ub), -ua * Math.sin(ub)], [Math.sin(ub), ua * Math.cos(ub)]];
    }
    toScreen(p) { return [this.cx + p[0] * this.k, this.cy - p[1] * this.k]; }
    toWorld(sx, sy) { return [(sx - this.cx) / this.k, (this.cy - sy) / this.k]; }
    /** Periodic coordinates are drawn in their fundamental interval [lo, hi). */
    wrapAB(u, st) {
      const sp = this.space;
      return st.axes.map(i => {
        const v = u[i];
        if (!sp.coords[i].periodic) return v;
        const [lo, hi] = sp.range(i), w = hi - lo;
        return lo + ((((v - lo) % w) + w) % w);
      });
    }
    /** Which copy of the fundamental interval u lies in (changes mark a seam). */
    wrapIndex(u, st) {
      const sp = this.space;
      return st.axes.map(i => {
        if (!sp.coords[i].periodic) return 0;
        const [lo, hi] = sp.range(i);
        return Math.floor((u[i] - lo) / (hi - lo));
      }).join(',');
    }
    uToScreen(u, st) { const w = this.wrapAB(u, st); return this.toScreen(this.toPlane(w[0], w[1], st)); }

    resetView(st) {
      this.resize();
      const sp = this.space;
      if (!sp) return;
      const [a, b] = st.axes;
      const w = this.w || 800, h = this.h || 600;
      let cx, cy, R;
      if (this.polar(st)) {
        const P = st.point;
        R = st.viewR || Math.max(1.5, Math.abs(P[a]) * 1.6);
        const [lo, hi] = sp.range(a);
        if (Number.isFinite(hi) && hi < 4 * R && hi > 0) R = Math.max(R, hi * 1.08);
        cx = 0; cy = 0;
      } else {
        const ra = sp.sampleRange(a), rb = sp.sampleRange(b);
        const P = st.point;
        const span = Math.max(ra[1] - ra[0], rb[1] - rb[0]);
        R = st.viewR || span * 0.55;
        cx = Number.isFinite(sp.range(a)[0]) && Number.isFinite(sp.range(a)[1]) ? (ra[0] + ra[1]) / 2 : P[a];
        cy = Number.isFinite(sp.range(b)[0]) && Number.isFinite(sp.range(b)[1]) ? (rb[0] + rb[1]) / 2 : P[b];
      }
      this.k = Math.min(w, h) / (2.2 * R);
      this.cx = w / 2 - cx * this.k; this.cy = h / 2 + cy * this.k;
      this.request();
    }

    request() {
      if (!this.active || this._pending) return;
      this._pending = true;
      requestAnimationFrame(() => { this._pending = false; this.draw(); });
    }

    /* ------------------------------------------------------------ draw */
    draw() {
      const st = this.cb.getState();
      const sp = this.space;
      if (!sp || !this.w) return;
      const c = this.ctx, dpr = this.dpr;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, this.w, this.h);
      this._drawBackground(st);
      if (st.showGrid) this._drawGrid(st);
      if (st.showTissot) this._drawTissot(st);
      const R = st.results || {};
      if (R.loop && !R.loop.error) this._drawLoop(st, R.loop);
      if (R.fan) this._drawFan(st, R.fan);
      if (R.geo) this._drawGeodesic(st, R.geo);
      if (st.curveOn && R.curve && !R.curve.error) this._drawCurve(st, R.curve, R.curveAt);
      this._drawPoint(st);
    }

    /** Visible coordinate ranges of the two displayed coordinates. */
    _visRanges(st) {
      const sp = this.space, [a, b] = st.axes;
      const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
      const N = 24;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const p = this.toWorld(this.w * i / N, this.h * j / N);
        const q = this.fromPlane(p[0], p[1], st);
        for (let t = 0; t < 2; t++) { lo[t] = Math.min(lo[t], q[t]); hi[t] = Math.max(hi[t], q[t]); }
      }
      if (this.polar(st)) {
        // the origin may be inside the view: radius from 0; full angle range
        const o = this.toScreen([0, 0]);
        if (o[0] >= 0 && o[0] <= this.w && o[1] >= 0 && o[1] <= this.h) lo[0] = 0;
        const [blo, bhi] = sp.sampleRange(b);
        lo[1] = blo; hi[1] = bhi;
      }
      const clip = (t, idx) => {
        const [dlo, dhi] = sp.range(idx);
        return [Math.max(lo[t], dlo), Math.min(hi[t], dhi)];
      };
      return [clip(0, a), clip(1, b)];
    }

    _drawBackground(st) {
      const sp = this.space;
      const mode = st.bg;
      const c = this.ctx;
      const [a, b] = st.axes;
      const content = [sp.id, sp.pvals.join(','), mode, st.display, st.axes.join(','),
        sp.n > 2 ? st.point.filter((_, i) => i !== a && i !== b).join(',') : ''].join('|');
      const view = [this.k, this.cx, this.cy, this.w, this.h].join('|');
      const fresh = this._bg && this._bgContent === content && this._bgViewKey === view;
      const dom = this._domainPath(st);
      if (!fresh && this._bgWant !== content + '#' + view) {
        // (re)start the progressive computation; view changes wait for a short pause (panning)
        this._bgWant = content + '#' + view;
        clearTimeout(this._bgTimer);
        this._bgToken = (this._bgToken || 0) + 1;
        const delay = this._bg && this._bgContent === content ? 90 : 0;
        this._bgTimer = setTimeout(() => this._runBackground(content, view), delay);
      }
      if (this._bg && this._bgView) {
        const o = this._bgView, f = this.k / o.k;
        c.save();
        if (dom) c.clip(dom);
        c.imageSmoothingEnabled = true;
        if (fresh) c.drawImage(this._bg, 0, 0, this.w, this.h);
        else c.drawImage(this._bg, this.cx - o.cx * f, this.cy - o.cy * f, o.w * f, o.h * f);
        c.restore();
      }
      if (dom) {
        c.save();
        const out = new Path2D();
        out.rect(0, 0, this.w, this.h);
        out.addPath(dom);
        c.fillStyle = 'rgba(5,7,11,0.62)';
        c.fill(out, 'evenodd');
        c.strokeStyle = 'rgba(160,170,195,0.35)'; c.lineWidth = 1;
        c.stroke(dom);
        c.restore();
      }
    }

    /** Compute the curvature image in slices (never blocking for more than ~12 ms): a coarse
        pass first, then the fine one. A newer request cancels a running one. */
    _runBackground(content, view) {
      const token = this._bgToken;
      const st = this.cb.getState();
      const sp = this.space;
      const mode = st.bg;
      const [a, b] = st.axes;
      const kre = mode === 'kretschmann';
      const cfn = mode === 'none' ? null : sp.curvatureFn(mode);
      const fn = cfn && cfn.f;
      // the compiled symbolic scalar is much faster: once this image is done, derive it in the
      // background and recompute with it (later pans and parameter changes are then cheap)
      const wantSym = cfn && !cfn.symbolic;
      const cells = sp.n === 2 ? [14, 4] : [28, 6];
      const view0 = { k: this.k, cx: this.cx, cy: this.cy, w: this.w, h: this.h };
      let pass = 0;
      let job = null;
      const init = () => {
        const cell = cells[pass];
        const W = Math.ceil(view0.w / cell), H = Math.ceil(view0.h / cell);
        job = { cell, W, H, row: 0, vals: new Float64Array(W * H).fill(NaN), clamped: new Uint8Array(W * H) };
      };
      const toWorld = (sx, sy) => [(sx - view0.cx) / view0.k, (view0.cy - sy) / view0.k];
      const u = st.point.slice();
      const step = () => {
        if (token !== this._bgToken || this.space !== sp) return;
        const t0 = performance.now();
        const { cell, W, H, vals, clamped } = job;
        while (job.row < H && performance.now() - t0 < 12) {
          const j = job.row++;
          for (let i = 0; i < W; i++) {
            const p = toWorld((i + 0.5) * cell, (j + 0.5) * cell);
            const q = this.fromPlane(p[0], p[1], st);
            u[a] = q[0]; u[b] = q[1];
            const id = j * W + i;
            if (!sp.inDomain(u)) {
              // just outside: use the nearest domain point so the smoothed colours reach the edge
              for (const t of [a, b]) {
                if (sp.coords[t].periodic) continue;
                const [lo, hi] = sp.range(t);
                const span = Number.isFinite(hi - lo) ? hi - lo : 1;
                u[t] = Math.min(hi - 2e-3 * span, Math.max(lo + 2e-3 * span, u[t]));
              }
              clamped[id] = 1;
            }
            if (fn) vals[id] = fn(u);
          }
        }
        if (job.row < H) { setTimeout(step, 0); return; }
        this._finishBackground(job, mode, kre, content, view, view0);
        if (pass === 0 && wantSym && !(sp.n === 2 && mode === 'K')) {
          // the numeric tensor is expensive here: show the coarse image, derive the symbolic scalar,
          // then compute the fine image with it (numeric fallback if the symbolic route fails)
          sp.symbolic('curvature').then(() => {
            if (token !== this._bgToken || this.space !== sp) return;
            this._bgWant = null; this._bgContent = null; this.request();
          }, () => {
            if (token !== this._bgToken || this.space !== sp) return;
            pass = 1; init(); setTimeout(step, 0);
          });
          return;
        }
        if (++pass < cells.length) { init(); setTimeout(step, 0); return; }
        if (wantSym) {
          sp.symbolic('curvature').then(() => {
            if (this.space === sp && sp.curvatureFn(mode).symbolic) { this._bgWant = null; this._bgContent = null; this.request(); }
          }, () => {});
        }
      };
      init();
      step();
    }

    _finishBackground(job, mode, kre, content, view, view0) {
      const { W, H, vals, clamped } = job;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const bc = cv.getContext('2d');
      const img = bc.createImageData(W, H);
      let scale = 0, lo = Infinity, hi = -Infinity, klo = 0, khi = 0;
      if (mode !== 'none') {
        const abs = [];
        vals.forEach((v, id) => { if (Number.isFinite(v) && !clamped[id]) { abs.push(Math.abs(v)); lo = Math.min(lo, v); hi = Math.max(hi, v); } });
        scale = CV.quantile(abs, 0.95);
        if (kre) {
          // Kretschmann spans orders of magnitude (r^-6): colour by its logarithm
          const pos = abs.filter(v => v > 0);
          klo = CV.quantile(pos, 0.02); khi = CV.quantile(pos, 0.995);
        }
        if (!(scale > 1e-12 * Math.max(1, CV.quantile(abs, 1) || 0))) scale = 0;
        const lk = khi > klo && klo > 0 ? Math.log(khi / klo) : 0;
        for (let id = 0; id < W * H; id++) {
          const v = vals[id];
          if (!Number.isFinite(v)) continue;
          let cc, al;
          if (kre) {
            cc = CV.seqRGB(lk ? Math.min(1, Math.log(Math.max(klo, Math.abs(v)) / klo) / lk) : 0); al = 130;
          } else {
            const t = scale > 0 ? v / scale : 0;
            cc = CV.curvRGB(t); al = Math.round(115 * Math.pow(Math.min(1, Math.abs(t)), 0.7));
          }
          img.data[id * 4] = cc[0]; img.data[id * 4 + 1] = cc[1]; img.data[id * 4 + 2] = cc[2]; img.data[id * 4 + 3] = al;
        }
      }
      bc.putImageData(img, 0, 0);
      this._bg = cv;
      this._bgContent = content; this._bgViewKey = view;
      this._bgView = view0;
      this.bgInfo = { mode, scale, lo, hi, klo, khi };
      if (this.cb.onBgInfo) this.cb.onBgInfo(this.bgInfo);
      this.request();
    }

    /** Outline of the coordinate domain of the displayed pair, as a screen-space Path2D
        (the image of the boundary of the coordinate rectangle); null if it covers the view. */
    _domainPath(st) {
      const sp = this.space, [a, b] = st.axes;
      const vis = this._visRangesRaw(st);
      const bounds = [a, b].map((idx, t) => {
        const [lo, hi] = sp.range(idx);
        const span = Math.max(1e-9, vis[t][1] - vis[t][0]);
        return [Number.isFinite(lo) ? lo : vis[t][0] - span, Number.isFinite(hi) ? hi : vis[t][1] + span, Number.isFinite(lo) || Number.isFinite(hi)];
      });
      if (!bounds[0][2] && !bounds[1][2]) return null;
      const [A0, A1] = bounds[0], [B0, B1] = bounds[1];
      const M = 240;
      const path = new Path2D();
      let first = true;
      const put = (ua, ub) => {
        const sc = this.toScreen(this.toPlane(ua, ub, st));
        const x = Math.max(-1e5, Math.min(1e5, sc[0])), y = Math.max(-1e5, Math.min(1e5, sc[1]));
        if (first) { path.moveTo(x, y); first = false; } else path.lineTo(x, y);
      };
      for (let q = 0; q <= M; q++) put(A0, B0 + (B1 - B0) * q / M);
      for (let q = 0; q <= M; q++) put(A0 + (A1 - A0) * q / M, B1);
      for (let q = 0; q <= M; q++) put(A1, B1 - (B1 - B0) * q / M);
      for (let q = 0; q <= M; q++) put(A1 - (A1 - A0) * q / M, B0);
      path.closePath();
      return path;
    }

    /** Coordinate ranges spanned by the view (not clipped to the domain). */
    _visRangesRaw(st) {
      const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
      const N = 16;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const p = this.toWorld(this.w * i / N, this.h * j / N);
        const q = this.fromPlane(p[0], p[1], st);
        for (let t = 0; t < 2; t++) { lo[t] = Math.min(lo[t], q[t]); hi[t] = Math.max(hi[t], q[t]); }
      }
      return [[lo[0], hi[0]], [lo[1], hi[1]]];
    }

    _polyline(pts, st, color, width, dash) {
      const c = this.ctx;
      c.strokeStyle = color; c.lineWidth = width || 1; c.setLineDash(dash || []);
      c.beginPath();
      let pen = false, prev = null, prevIdx = null;
      const polar = this.polar(st);
      for (const u of pts) {
        const s = this.uToScreen(u, st);
        const ok = s.every(Number.isFinite) && Math.abs(s[0]) < 1e5 && Math.abs(s[1]) < 1e5;
        // break the line where it crosses the seam of a periodic coordinate (in the polar display the
        // angle seam is invisible, so only a jump in the radius-like coordinate counts there)
        const idx = this.wrapIndex(u, st);
        const seam = prevIdx !== null && idx !== prevIdx && !(polar && idx.split(',')[0] === prevIdx.split(',')[0]);
        prevIdx = idx;
        if (!ok || seam || (prev && Math.hypot(s[0] - prev[0], s[1] - prev[1]) > Math.max(this.w, this.h) * 0.5)) { pen = false; prev = ok ? s : null; if (!ok) continue; }
        if (!pen) { c.moveTo(s[0], s[1]); pen = true; } else c.lineTo(s[0], s[1]);
        prev = s;
      }
      c.stroke();
      c.setLineDash([]);
    }

    _drawGrid(st) {
      const sp = this.space, c = this.ctx, [a, b] = st.axes;
      const [ra, rb] = this._visRanges(st);
      const P = st.point;
      const lines = (fixIdx, range, otherRange, fixT) => {
        if (!(range[1] > range[0]) || !(otherRange[1] > otherRange[0])) return;
        // aim for >= 55 px between labelled lines
        const probe = (t) => { const u = P.slice(); u[fixIdx] = range[0] + (range[1] - range[0]) * t; u[fixT === 0 ? b : a] = (otherRange[0] + otherRange[1]) / 2; return this.uToScreen(u, st); };
        let px = 0;
        for (let q = 0; q < 8; q++) { const p0 = probe(q / 8), p1 = probe((q + 1) / 8); if (p0.every(Number.isFinite) && p1.every(Number.isFinite)) px += Math.hypot(p1[0] - p0[0], p1[1] - p0[1]); }
        const step = CV.niceStep(range[1] - range[0], Math.max(2, Math.min(12, px / 55)));
        const first = Math.ceil(range[0] / step) * step;
        for (let v = first, k = 0; v <= range[1] + 1e-9 && k < 200; v += step, k++) {
          const pts = [];
          const M = 160;
          for (let s = 0; s <= M; s++) {
            const w = otherRange[0] + (otherRange[1] - otherRange[0]) * s / M;
            const u = P.slice();
            u[fixIdx] = v; u[fixT === 0 ? b : a] = w;
            pts.push(u);
          }
          const major = Math.abs(Math.round(v / step) % 5) === 0;
          this._polyline(pts, st, major ? COL.gridMajor : COL.grid, 1);
          // tick label
          const lp = pts[Math.round(M * (this.polar(st) && fixT === 1 ? 0.86 : 0.02))];
          const s0 = this.uToScreen(lp, st);
          if (s0.every(Number.isFinite)) {
            c.fillStyle = COL.tick; c.font = '10.5px ' + this._fonts().mono;
            c.fillText(CV.fmtTick(v, step), s0[0] + 3, s0[1] - 3);
          }
        }
      };
      lines(a, ra, rb, 0);
      lines(b, rb, ra, 1);
      // axis names
      c.fillStyle = '#a3acc0'; c.font = '600 12px ' + this._fonts().sans;
      const na = CV.uniName(sp.cnames[a]), nb = CV.uniName(sp.cnames[b]);
      c.fillText(this.polar(st) ? nb + ' ↺   ' + na + ' = radius' : na + ' →', this.w - 120, this.h - 12);
      if (!this.polar(st)) c.fillText(nb + ' ↑', 12, 18);
    }

    _fonts() {
      if (!this._fontCache) {
        const cs = getComputedStyle(document.body);
        this._fontCache = { mono: cs.getPropertyValue('--mono') || 'monospace', sans: cs.getPropertyValue('--font') || 'sans-serif' };
      }
      return this._fontCache;
    }

    _drawTissot(st) {
      const sp = this.space, c = this.ctx, [a, b] = st.axes;
      const N = 8;
      const items = [];
      const u = st.point.slice();
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const p = this.toWorld(this.w * (i + 0.5) / N, this.h * (j + 0.5) / N);
        const q = this.fromPlane(p[0], p[1], st);
        u[a] = q[0]; u[b] = q[1];
        if (!sp.inDomain(u)) continue;
        const f = sp.metric.gamma(u);
        if (!f.ok) continue;
        const G = [[f.g[a][a], f.g[a][b]], [f.g[b][a], f.g[b][b]]];
        const l11 = Math.sqrt(G[0][0]);
        if (!(l11 > 0)) continue;
        const l21 = G[1][0] / l11;
        const d = G[1][1] - l21 * l21;
        if (!(d > 0)) continue;
        const l22 = Math.sqrt(d);
        // du = L^{-T} w for unit w: L^{-T} = [[1/l11, −l21/(l11 l22)], [0, 1/l22]]
        const Li = [[1 / l11, -l21 / (l11 * l22)], [0, 1 / l22]];
        const J = this.planeJac(q[0], q[1], st);
        const pts = [];
        let maxR = 0;
        for (let t = 0; t <= 40; t++) {
          const w = [Math.cos(2 * Math.PI * t / 40), Math.sin(2 * Math.PI * t / 40)];
          const du = [Li[0][0] * w[0] + Li[0][1] * w[1], Li[1][0] * w[0] + Li[1][1] * w[1]];
          const dp = [J[0][0] * du[0] + J[0][1] * du[1], J[1][0] * du[0] + J[1][1] * du[1]];
          maxR = Math.max(maxR, Math.hypot(dp[0], dp[1]) * this.k);
          pts.push(dp);
        }
        items.push({ q, pts, maxR });
      }
      if (!items.length) return;
      const spacing = Math.min(this.w, this.h) / N;
      const ref = CV.quantile(items.map(it => it.maxR), 0.5);
      const eps = 0.3 * spacing / ref;
      c.strokeStyle = COL.tissot; c.fillStyle = 'rgba(125,211,252,0.07)'; c.lineWidth = 1;
      items.forEach(it => {
        const s0 = this.toScreen(this.toPlane(it.q[0], it.q[1], st));
        if (it.maxR * eps > spacing * 0.9) return; // huge near singular boundaries: skip
        c.beginPath();
        it.pts.forEach((dp, t) => {
          const x = s0[0] + dp[0] * this.k * eps, y = s0[1] - dp[1] * this.k * eps;
          if (t) c.lineTo(x, y); else c.moveTo(x, y);
        });
        c.fill(); c.stroke();
      });
    }

    /** Arrow at screen point s along the coordinate vector W (only its (a, b) components). */
    _vecArrow(st, u, W, scale, color, dashed) {
      const [a, b] = st.axes;
      const wa = this.wrapAB(u, st);
      const J = this.planeJac(wa[0], wa[1], st);
      const dp = [J[0][0] * W[a] + J[0][1] * W[b], J[1][0] * W[a] + J[1][1] * W[b]];
      const s0 = this.uToScreen(u, st);
      const v = [dp[0] * this.k * scale, -dp[1] * this.k * scale];
      // near a degenerate metric (cusp, horizon) coordinate components blow up: cap the drawn length
      const L = Math.hypot(v[0], v[1]), cap = 90;
      if (L > cap) { v[0] *= cap / L; v[1] *= cap / L; }
      this._arrow(s0, v, color, dashed);
    }
    _arrow(s0, v, color, dashed) {
      const c = this.ctx;
      const L = Math.hypot(v[0], v[1]);
      if (!(L > 1) || !s0.every(Number.isFinite)) return;
      const e = [s0[0] + v[0], s0[1] + v[1]];
      c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 2; c.setLineDash(dashed ? [5, 4] : []);
      c.beginPath(); c.moveTo(s0[0], s0[1]); c.lineTo(e[0], e[1]); c.stroke();
      c.setLineDash([]);
      const ux = v[0] / L, uy = v[1] / L, hl = Math.min(10, L * 0.4);
      c.beginPath();
      c.moveTo(e[0], e[1]);
      c.lineTo(e[0] - ux * hl - uy * hl * 0.45, e[1] - uy * hl + ux * hl * 0.45);
      c.lineTo(e[0] - ux * hl + uy * hl * 0.45, e[1] - uy * hl - ux * hl * 0.45);
      c.closePath(); c.fill();
    }
    /** Pixel scale so that the coordinate vector W at u is drawn `px` pixels long. */
    _scaleFor(st, u, W, px) {
      const [a, b] = st.axes;
      const wa = this.wrapAB(u, st);
      const J = this.planeJac(wa[0], wa[1], st);
      const dp = [J[0][0] * W[a] + J[0][1] * W[b], J[1][0] * W[a] + J[1][1] * W[b]];
      const L = Math.hypot(dp[0], dp[1]) * this.k;
      return L > 0 ? px / L : 0;
    }

    _drawGeodesic(st, g) {
      if (!g.pts || g.pts.length < 2) return;
      this._polyline(g.pts.map(p => p.u), st, COL.geo, 2.2);
      if (g.pts[0].W && g.pts[0].W.length) {
        const sc = this._scaleFor(st, g.pts[0].u, g.pts[0].W[0], 34);
        const N = 14;
        for (let q = 0; q <= N; q++) {
          const p = g.pts[Math.round((g.pts.length - 1) * q / N)];
          this._vecArrow(st, p.u, p.W[0], sc, COL.vec);
        }
      }
    }

    _drawFan(st, fan) {
      fan.geos.forEach(g => this._polyline(g.pts.map(p => p.u), st, COL.geoFan, 1.2));
      if (fan.complete) {
        const ends = fan.geos.map(g => g.pts[g.pts.length - 1].u);
        this._polyline(ends.concat([ends[0]]), st, COL.circle, 2, [6, 4]);
      }
    }

    _drawLoop(st, L) {
      this._polyline(L.pts.map(p => p.u), st, COL.loop, 2);
      const sc = this._scaleFor(st, L.pts[0].u, L.pts[0].W[0], 30);
      const N = 16;
      for (let q = 0; q < N; q++) {
        const p = L.pts[Math.round((L.pts.length - 1) * q / N)];
        this._vecArrow(st, p.u, p.W[0], sc, COL.loopVec);
      }
      const last = L.pts[L.pts.length - 1];
      this._vecArrow(st, last.u, last.W[0], sc, '#f0abfc');
      this._vecArrow(st, L.pts[0].u, L.pts[0].W[0], sc, '#ffffff', true);
    }

    /** The studied curve with T, u = n × T and the geodesic curvature vector κ(g)u at the marker. */
    _drawCurve(st, c, at) {
      const C = CV.CURVE_COL;
      this._polyline(c.pts.map(p => p.u), st, C.curve, 2.6);
      if (!at || !at.frame.ok) return;
      const f = at.frame;
      const s = this.uToScreen(f.u, st);
      const cx = this.ctx;
      const sc = this._scaleFor(st, f.u, f.Tc, 56);
      const scU = this._scaleFor(st, f.u, f.uc, 28);
      this._vecArrow(st, f.u, f.Tc, sc, C.T);
      this._vecArrow(st, f.u, f.uc, scU, C.u, true);
      const kg = this.space.embedded ? f.kg : f.kgInt;
      const kgS = scU * 2.4 * Math.abs(kg) / (c.kref || 1);
      if (Math.abs(kg) > 1e-9) this._vecArrow(st, f.u, f.uc.map(x => x * Math.sign(kg)), kgS, C.kg);
      cx.fillStyle = '#ffffff';
      cx.beginPath(); cx.arc(s[0], s[1], 4.5, 0, 2 * Math.PI); cx.fill();
      cx.font = '600 12px ' + this._fonts().sans;
      const lab = (vec, k, text, color) => {
        const [a, b] = st.axes, wa = this.wrapAB(f.u, st), J = this.planeJac(wa[0], wa[1], st);
        const dp = [J[0][0] * vec[0] + J[0][1] * vec[1], J[1][0] * vec[0] + J[1][1] * vec[1]];
        let v = [dp[0] * this.k * k, -dp[1] * this.k * k];
        const Lv = Math.hypot(v[0], v[1]);
        if (Lv > 90) v = v.map(x => x * 90 / Lv);
        if (!(Lv > 3)) return;
        cx.fillStyle = color; cx.fillText(text, s[0] + v[0] * 1.12 + 3, s[1] + v[1] * 1.12 + 4);
        void a; void b;
      };
      lab(f.Tc, sc, 'T', C.T);
      lab(f.uc, scU, 'u', C.u);
      if (Math.abs(kg) > 1e-9) lab(f.uc.map(x => x * Math.sign(kg)), kgS, 'κ(g) u', C.kg);
    }

    _drawPoint(st) {
      const c = this.ctx;
      const s = this.uToScreen(st.point, st);
      if (!s.every(Number.isFinite)) return;
      // direction handle (geodesic in "direction" mode)
      this.handle = null;
      if (st.geoOn && st.handleVec) {
        const v = st.handleVec;
        const sc = this._scaleFor(st, st.point, v, 64);
        if (sc > 0) {
          const [a, b] = st.axes;
          const J = this.planeJac(st.point[a], st.point[b], st);
          const dp = [J[0][0] * v[a] + J[0][1] * v[b], J[1][0] * v[a] + J[1][1] * v[b]];
          const vv = [dp[0] * this.k * sc, -dp[1] * this.k * sc];
          this._arrow(s, vv, COL.geo);
          if (st.handleDrag) {
            const hp = [s[0] + vv[0], s[1] + vv[1]];
            c.fillStyle = '#0b0e14'; c.strokeStyle = COL.geo; c.lineWidth = 2;
            c.beginPath(); c.arc(hp[0], hp[1], 6, 0, 2 * Math.PI); c.fill(); c.stroke();
            this.handle = hp;
          }
        }
      }
      c.fillStyle = 'rgba(255,255,255,0.15)';
      c.beginPath(); c.arc(s[0], s[1], 11, 0, 2 * Math.PI); c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(s[0], s[1], 5, 0, 2 * Math.PI); c.fill();
      c.font = 'italic 600 13px serif';
      c.fillText('P', s[0] + 8, s[1] - 8);
      this.pScreen = s;
    }

    /* ---------------------------------------------------------- input */
    _bind() {
      const el = this.canvas;
      let drag = null;
      const pos = ev => { const r = el.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
      el.addEventListener('pointerdown', ev => {
        if (ev.button !== 0) return;
        const p = pos(ev);
        const st = this.cb.getState();
        if (this.handle && Math.hypot(p[0] - this.handle[0], p[1] - this.handle[1]) < 12) drag = { type: 'handle' };
        else if (this.pScreen && Math.hypot(p[0] - this.pScreen[0], p[1] - this.pScreen[1]) < 12) drag = { type: 'point' };
        else drag = { type: 'pan', p, cx: this.cx, cy: this.cy };
        el.setPointerCapture(ev.pointerId);
        el.style.cursor = 'grabbing';
        void st;
      });
      el.addEventListener('pointermove', ev => {
        const p = pos(ev);
        if (!drag) {
          const near = (this.handle && Math.hypot(p[0] - this.handle[0], p[1] - this.handle[1]) < 12) ||
            (this.pScreen && Math.hypot(p[0] - this.pScreen[0], p[1] - this.pScreen[1]) < 12);
          el.style.cursor = near ? 'grab' : '';
          return;
        }
        const st = this.cb.getState();
        if (drag.type === 'pan') {
          this.cx = drag.cx + p[0] - drag.p[0]; this.cy = drag.cy + p[1] - drag.p[1];
          this.request();
        } else if (drag.type === 'point') {
          const w = this.toWorld(p[0], p[1]);
          this.cb.onDragPoint(this.fromPlane(w[0], w[1], st), false);
        } else if (drag.type === 'handle') {
          // screen direction -> coordinate direction (a, b) through the inverse plane Jacobian
          const [a, b] = st.axes;
          const s = this.pScreen;
          const d = [(p[0] - s[0]) / this.k, -(p[1] - s[1]) / this.k];
          const J = this.planeJac(st.point[a], st.point[b], st);
          const det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
          if (Math.abs(det) < 1e-14) return;
          const du = [(J[1][1] * d[0] - J[0][1] * d[1]) / det, (-J[1][0] * d[0] + J[0][0] * d[1]) / det];
          this.cb.onDragHandle(du, false);
        }
      });
      const end = ev => {
        if (!drag) return;
        const t = drag.type;
        drag = null;
        el.style.cursor = '';
        try { el.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
        if (t === 'point') this.cb.onDragPoint(null, true);
        if (t === 'handle') this.cb.onDragHandle(null, true);
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('dblclick', ev => {
        const p = pos(ev), st = this.cb.getState();
        const w = this.toWorld(p[0], p[1]);
        this.cb.onDragPoint(this.fromPlane(w[0], w[1], st), true);
      });
      el.addEventListener('wheel', ev => {
        ev.preventDefault();
        const p = pos(ev);
        const dy = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY;
        const f = Math.exp(-dy * 0.0015);
        const w = this.toWorld(p[0], p[1]);
        this.k *= f;
        this.cx = p[0] - w[0] * this.k; this.cy = p[1] + w[1] * this.k;
        this.request();
      }, { passive: false });
    }
  }

  CV.ChartView = ChartView;
})();
