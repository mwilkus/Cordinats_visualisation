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
