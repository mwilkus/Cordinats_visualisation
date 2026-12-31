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
      let lo0, hi0, lo1, hi1;
      if (!this.polar(st)) {
        const p0 = this.toWorld(0, this.h), p1 = this.toWorld(this.w, 0);
        lo0 = p0[0]; hi0 = p1[0]; lo1 = p0[1]; hi1 = p1[1];
      } else {
        lo0 = Infinity; hi0 = -Infinity;
        const N = 16;
        const check = (sx, sy) => {
          const p = this.toWorld(sx, sy);
          const r = Math.hypot(p[0], p[1]);
          if (r < lo0) lo0 = r;
          if (r > hi0) hi0 = r;
        };
        for (let i = 0; i <= N; i++) {
          const t = i / N;
          check(this.w * t, 0); check(this.w * t, this.h);
          check(0, this.h * t); check(this.w, this.h * t);
        }
        const o = this.toScreen([0, 0]);
        if (o[0] >= 0 && o[0] <= this.w && o[1] >= 0 && o[1] <= this.h) lo0 = 0;
        const [blo, bhi] = sp.sampleRange(b);
        lo1 = blo; hi1 = bhi;
      }
      const [da0, da1] = sp.range(a), [db0, db1] = sp.range(b);
      return [[Math.max(lo0, da0), Math.min(hi0, da1)], [Math.max(lo1, db0), Math.min(hi1, db1)]];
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
        // (re)start the progressive computation; view changes and active slider drags wait for a short pause
        this._bgWant = content + '#' + view;
        clearTimeout(this._bgTimer);
        this._bgToken = (this._bgToken || 0) + 1;
        const delay = st.fast ? 110 : (this._bg && this._bgContent === content ? 90 : 0);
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
        if (++pass < cells.length) {
          if (this.cb.getState().fast) return;
          init(); setTimeout(step, 0); return;
        }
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
      const path = new Path2D();
      if (!this.polar(st)) {
        const s0 = this.toScreen([A0, B0]), s1 = this.toScreen([A1, B1]);
        const cl = v => Math.max(-1e5, Math.min(1e5, v));
        const x0 = cl(s0[0]), y0 = cl(s0[1]), x1 = cl(s1[0]), y1 = cl(s1[1]);
        path.moveTo(x0, y0); path.lineTo(x0, y1); path.lineTo(x1, y1); path.lineTo(x1, y0);
        path.closePath();
        return path;
      }
      const M = 120;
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
      if (!this.polar(st)) {
        const p0 = this.toWorld(0, this.h), p1 = this.toWorld(this.w, 0);
        return [[p0[0], p1[0]], [p0[1], p1[1]]];
      }
      let lo0 = Infinity, hi0 = -Infinity, lo1 = Infinity, hi1 = -Infinity;
      const N = 16;
      const check = (sx, sy) => {
        const p = this.toWorld(sx, sy);
        const q = this.fromPlane(p[0], p[1], st);
        if (q[0] < lo0) lo0 = q[0]; if (q[0] > hi0) hi0 = q[0];
        if (q[1] < lo1) lo1 = q[1]; if (q[1] > hi1) hi1 = q[1];
      };
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        check(this.w * t, 0); check(this.w * t, this.h);
        check(0, this.h * t); check(this.w, this.h * t);
      }
      return [[lo0, hi0], [lo1, hi1]];
    }

    _polyline(pts, st, color, width, dash) {
      const c = this.ctx, sp = this.space;
      const [a, b] = st.axes;
      const perA = !!sp.coords[a].periodic, perB = !!sp.coords[b].periodic;
      const rA = perA ? sp.range(a) : null, rB = perB ? sp.range(b) : null;
      const wA = perA ? rA[1] - rA[0] : 0, wB = perB ? rB[1] - rB[0] : 0;
      const polar = this.polar(st);
      const jumpLim = Math.max(this.w, this.h) * 0.5;
      c.strokeStyle = color; c.lineWidth = width || 1; c.setLineDash(dash || []);
      c.beginPath();
      let pen = false, prevX = 0, prevY = 0, hasPrev = false;
      let prevIa = 0, prevIb = 0, hasIdx = false;
      for (let k = 0; k < pts.length; k++) {
        const u = pts[k];
        let ua = u[a], ub = u[b];
        const ia = perA ? Math.floor((ua - rA[0]) / wA) : 0;
        const ib = perB ? Math.floor((ub - rB[0]) / wB) : 0;
        if (perA) ua = rA[0] + ((((ua - rA[0]) % wA) + wA) % wA);
        if (perB) ub = rB[0] + ((((ub - rB[0]) % wB) + wB) % wB);
        const px = polar ? ua * Math.cos(ub) : ua;
        const py = polar ? ua * Math.sin(ub) : ub;
        const sx = this.cx + px * this.k, sy = this.cy - py * this.k;
        const ok = Number.isFinite(sx) && Number.isFinite(sy) && Math.abs(sx) < 1e5 && Math.abs(sy) < 1e5;
        const seam = hasIdx && (ia !== prevIa || (!polar && ib !== prevIb));
        prevIa = ia; prevIb = ib; hasIdx = true;
        if (!ok || seam || (hasPrev && Math.hypot(sx - prevX, sy - prevY) > jumpLim)) {
          pen = false;
          if (!ok) { hasPrev = false; continue; }
          prevX = sx; prevY = sy; hasPrev = true;
        }
        if (!pen) { c.moveTo(sx, sy); pen = true; } else c.lineTo(sx, sy);
        prevX = sx; prevY = sy; hasPrev = true;
      }
      c.stroke();
      c.setLineDash([]);
    }

    _drawGrid(st) {
      const sp = this.space, c = this.ctx, [a, b] = st.axes;
      const [ra, rb] = this._visRanges(st);
      const polar = this.polar(st);
      const monoFont = '10.5px ' + this._fonts().mono;
      const lines = (fixIdx, range, otherRange, fixT) => {
        if (!(range[1] > range[0]) || !(otherRange[1] > otherRange[0])) return;
        // aim for >= 55 px between labelled lines
        let px = 0;
        const midO = (otherRange[0] + otherRange[1]) / 2;
        if (!polar) {
          px = (range[1] - range[0]) * this.k;
        } else {
          let lx = 0, ly = 0;
          for (let q = 0; q <= 8; q++) {
            const v = range[0] + (range[1] - range[0]) * q / 8;
            const ua = fixT === 0 ? v : midO, ub = fixT === 0 ? midO : v;
            const sx = this.cx + ua * Math.cos(ub) * this.k, sy = this.cy - ua * Math.sin(ub) * this.k;
            if (q && Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(lx) && Number.isFinite(ly)) px += Math.hypot(sx - lx, sy - ly);
            lx = sx; ly = sy;
          }
        }
        const step = CV.niceStep(range[1] - range[0], Math.max(2, Math.min(12, px / 55)));
        const first = Math.ceil(range[0] / step) * step;
        const straight = !polar || fixT === 1; // Cartesian lines or polar rays are straight
        c.font = monoFont;
        for (let v = first, k = 0; v <= range[1] + 1e-9 && k < 200; v += step, k++) {
          const major = Math.abs(Math.round(v / step) % 5) === 0;
          c.strokeStyle = major ? COL.gridMajor : COL.grid;
          c.lineWidth = 1;
          c.beginPath();
          let lx, ly;
          if (straight) {
            const u0a = fixT === 0 ? v : otherRange[0], u0b = fixT === 0 ? otherRange[0] : v;
            const u1a = fixT === 0 ? v : otherRange[1], u1b = fixT === 0 ? otherRange[1] : v;
            const p0 = this.toScreen(this.toPlane(u0a, u0b, st));
            const p1 = this.toScreen(this.toPlane(u1a, u1b, st));
            if (p0.every(Number.isFinite) && p1.every(Number.isFinite)) {
              c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]);
              c.stroke();
              const f = polar ? 0.86 : 0.02;
              lx = p0[0] + (p1[0] - p0[0]) * f; ly = p0[1] + (p1[1] - p0[1]) * f;
            }
          } else {
            // polar constant-radius circle
            const M = 96;
            const r = v;
            const w0 = otherRange[0], dw = (otherRange[1] - w0) / M;
            for (let s = 0; s <= M; s++) {
              const ang = w0 + dw * s;
              const sx = this.cx + r * Math.cos(ang) * this.k, sy = this.cy - r * Math.sin(ang) * this.k;
              if (s) c.lineTo(sx, sy); else c.moveTo(sx, sy);
            }
            c.stroke();
            const ang = w0 + (otherRange[1] - w0) * 0.02;
            lx = this.cx + r * Math.cos(ang) * this.k; ly = this.cy - r * Math.sin(ang) * this.k;
          }
          if (Number.isFinite(lx) && Number.isFinite(ly)) {
            c.fillStyle = COL.tick;
            c.fillText(CV.fmtTick(v, step), lx + 3, ly - 3);
          }
        }
      };
      lines(a, ra, rb, 0);
      lines(b, rb, ra, 1);
      // axis names
      c.fillStyle = '#a3acc0'; c.font = '600 12px ' + this._fonts().sans;
      const na = CV.uniName(sp.cnames[a]), nb = CV.uniName(sp.cnames[b]);
      c.fillText(polar ? nb + ' ↺   ' + na + ' = radius' : na + ' →', this.w - 120, this.h - 12);
      if (!polar) c.fillText(nb + ' ↑', 12, 18);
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
    _vecArrow(st, u, W, scale, color, dashed, maxPx) {
      const [a, b] = st.axes;
      const wa = this.wrapAB(u, st);
      const J = this.planeJac(wa[0], wa[1], st);
      const dp = [J[0][0] * W[a] + J[0][1] * W[b], J[1][0] * W[a] + J[1][1] * W[b]];
      const s0 = this.uToScreen(u, st);
      const v = [dp[0] * this.k * scale, -dp[1] * this.k * scale];
      // near a degenerate metric (cusp, horizon) coordinate components blow up: cap the drawn length
      const L = Math.hypot(v[0], v[1]), cap = maxPx || 90;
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

    /** The studied curve with T, u = n × T and the geodesic curvature vector κ(g)u at the marker.
        T and u are unit vectors and are both drawn UNIT px long; κ(g)u is drawn to the scale of u
        (κ(g) · UNIT px), cut at ARROW_CAP · UNIT px with its value in the label. */
    _drawCurve(st, c, at) {
      const C = CV.CURVE_COL, UNIT = 36;
      this._polyline(c.pts.map(p => p.u), st, C.curve, 2.6);
      if (!at || !at.frame.ok) return;
      const f = at.frame;
      const s = this.uToScreen(f.u, st);
      const cx = this.ctx;
      const sc = this._scaleFor(st, f.u, f.Tc, UNIT);
      const scU = this._scaleFor(st, f.u, f.uc, UNIT);
      const kg = this.space.embedded ? f.kg : f.kgInt;
      const kgA = CV.curves.arrowLen(kg);
      const kgV = f.uc.map(x => x * Math.sign(kg));
      const kgOn = kgA.len * UNIT > 1.5;
      const capPx = (CV.curves.ARROW_CAP + 0.1) * UNIT;
      // κ(g)u lies on u by definition: draw it first, u (dashed) on top stays visible
      if (kgOn) this._vecArrow(st, f.u, kgV, scU * kgA.len, C.kg, false, capPx);
      this._vecArrow(st, f.u, f.Tc, sc, C.T);
      this._vecArrow(st, f.u, f.uc, scU, C.u, true);
      cx.fillStyle = '#ffffff';
      cx.beginPath(); cx.arc(s[0], s[1], 4.5, 0, 2 * Math.PI); cx.fill();
      cx.font = '600 12px ' + this._fonts().sans;
      // screen vector of a coordinate vector (capped like the arrows)
      const scr = (vec, k) => {
        const wa = this.wrapAB(f.u, st), J = this.planeJac(wa[0], wa[1], st);
        const [a, b] = st.axes;
        const dp = [J[0][0] * vec[a] + J[0][1] * vec[b], J[1][0] * vec[a] + J[1][1] * vec[b]];
        const v = [dp[0] * this.k * k, -dp[1] * this.k * k];
        const L = Math.hypot(v[0], v[1]);
        return L > capPx ? v.map(x => x * capPx / L) : v;
      };
      // text at point p, pushed away from it along the unit direction d (aligned so it never covers p)
      const put = (text, p, d, color) => {
        cx.textAlign = d[0] > 0.35 ? 'left' : d[0] < -0.35 ? 'right' : 'center';
        cx.textBaseline = d[1] > 0.35 ? 'top' : d[1] < -0.35 ? 'bottom' : 'middle';
        cx.fillStyle = color; cx.fillText(text, p[0] + d[0] * 7, p[1] + d[1] * 7);
      };
      const unit = v => { const L = Math.hypot(v[0], v[1]); return L > 0 ? v.map(x => x / L) : [0, 0]; };
      const vT = scr(f.Tc, sc), vU = scr(f.uc, scU);
      if (Math.hypot(...vT) > 1) put('T', [s[0] + vT[0], s[1] + vT[1]], unit(vT), C.T);
      if (Math.hypot(...vU) > 1) {
        // a longer κ(g)u continues past the tip of u along the same line: then label u from the side of T
        const eU = unit(vU), tU = unit(vT);
        const d = kgOn && kg > 0 && kgA.len > 0.8 ? (tU[0] || tU[1] ? tU : [-eU[1], eU[0]]) : eU;
        put('u', [s[0] + vU[0] * (d === eU ? 1 : 0.75), s[1] + vU[1] * (d === eU ? 1 : 0.75)], d, C.u);
      }
      if (kgOn) {
        // κ(g)u shares the line of u: its label goes beside the arrow's middle, on the side away from T
        const vK = scr(kgV, scU * kgA.len), e = unit(vK);
        let side = [-e[1], e[0]];
        if (side[0] * vT[0] + side[1] * vT[1] > 0) side = side.map(x => -x);
        const m = [s[0] + vK[0] * 0.5 + side[0] * 4, s[1] + vK[1] * 0.5 + side[1] * 4];
        put(kgA.cut ? 'κ(g) u  (κ(g) = ' + kg.toPrecision(3) + ', cut)' : 'κ(g) u', m, side, C.kg);
      }
      cx.textAlign = 'start'; cx.textBaseline = 'alphabetic';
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
