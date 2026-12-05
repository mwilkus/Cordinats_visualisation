/* Small helpers shared by every page: Greek/subscript names, axis ticks, localStorage. */
(function () {
  'use strict';
  const CV = (window.CV = window.CV || {});

  const GREEK_UNI = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι',
    kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ',
    phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', varphi: 'ϕ', vartheta: 'ϑ'
  };
  CV.uniName = n => GREEK_UNI[n] || n.replace(/_?(\d+)$/, (m, d) => d.split('').map(c => '₀₁₂₃₄₅₆₇₈₉'[+c]).join(''));

  CV.niceStep = function (span, target) {
    const raw = span / (target || 8);
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  };
  CV.fmtTick = function (v, step) {
    if (Math.abs(v) < step * 1e-6) return '0';
    if (Math.abs(v) >= 1e5 || step < 1e-4) return v.toExponential(1);
    const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    return v.toFixed(dec);
  };

  const INF_RE = /^\s*([+-]?)\s*(inf|infinity|∞)\s*$/i;
  /** Infinite bound marker (number) or null. */
  function infBound(b) {
    if (typeof b === 'number' && !Number.isFinite(b) && !Number.isNaN(b)) return b;
    if (b === null || b === undefined || b === '') return null;
    const m = INF_RE.exec(String(b));
    return m ? (m[1] === '-' ? -Infinity : Infinity) : null;
  }
  CV.infBound = infBound;

  /* diverging curvature colour map (negative blue, zero grey, positive red) */
  const hex = h => [1, 3, 5].map(q => parseInt(h.slice(q, q + 2), 16));
  const NEG = hex('#3d7fe0'), MID = hex('#8d96a8'), POS = hex('#e5534b');
  /** RGB (0..255) for t in [-1, 1]. */
  CV.curvRGB = function (t) {
    if (!Number.isFinite(t)) return MID;
    t = Math.max(-1, Math.min(1, t));
    const c = t < 0 ? NEG : POS, f = Math.pow(Math.abs(t), 0.75);
    return [0, 1, 2].map(q => MID[q] + (c[q] - MID[q]) * f);
  };
  const SEQ = ['#1b2a4a', '#2b4c7e', '#3f7cb0', '#6fb3d6', '#b9e3f2'].map(hex);
  /** Sequential RGB for t in [0, 1] (magnitudes such as the Kretschmann scalar). */
  CV.seqRGB = function (t) {
    t = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (SEQ.length - 1);
    const k = Math.min(SEQ.length - 2, Math.floor(t)), f = t - k;
    return [0, 1, 2].map(q => SEQ[k][q] + (SEQ[k + 1][q] - SEQ[k][q]) * f);
  };
  CV.seqCSS = () => 'linear-gradient(90deg,' + SEQ.map(c => 'rgb(' + c.join(',') + ')').join(',') + ')';
  CV.curvCSS = () => 'linear-gradient(90deg, rgb(' + NEG.join(',') + '), rgb(' + MID.join(',') + '), rgb(' + POS.join(',') + '))';

  /** q-quantile (0..1) of the finite values. */
  CV.quantile = function (vals, q) {
    const a = vals.filter(Number.isFinite).sort((x, y) => x - y);
    if (!a.length) return NaN;
    return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
  };

  const KEY = 'coordlab.custom.v1'; // custom systems of the lab page

  CV.store = {
    load() {
      try {
        const s = localStorage.getItem(KEY);
        const arr = s ? JSON.parse(s) : [];
        return Array.isArray(arr) ? arr : [];
      } catch (e) { return []; }
    },
    save(list) {
      try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
    },
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  };

})();
