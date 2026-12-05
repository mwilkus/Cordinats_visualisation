// Loads the browser modules into Node (no DOM needed) and returns the CV namespace.
// Usage: const CV = require('./load.cjs')(['core/tensor.js', ...]);
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
module.exports = function load(extra) {
  const ctx = { console, setTimeout, clearTimeout, Math, performance: { now: () => Date.now() } };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = ['vendor/math.js', 'js/core/expr.js', 'js/core/cas.js', 'js/core/util.js', 'js/core/tensor.js']
    .concat((extra || []).map(f => 'js/' + f));
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  ctx.CV.math = ctx.math; // test-only handle on the math.js instance
  return ctx.CV;
};
