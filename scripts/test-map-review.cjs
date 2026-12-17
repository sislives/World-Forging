'use strict';
// Isolated queued-close regression. No browser or persisted data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../www/js/mapview.js'), 'utf8');
const start = source.indexOf('  function reviewPlaceHints(');
const end = source.indexOf('\n  /* ---------- AI 语义绘制', start);
assert(start >= 0 && end > start);
function fixture() {
  const timers = [], listeners = {};
  const fields = { include_0: { checked: true }, side_0: { value: 'north' }, terrain_0: { value: 'forest' } };
  const form = { elements: fields, dataset: {}, addEventListener(name, fn) { (listeners[name] ||= []).push(fn); } };
  const cancel = {};
  const dlg = { __wfToken: 9, open: false, innerHTML: '', onclose: () => { throw Error('Previous close handler must be detached'); },
    showModal() { this.open = true; }, close() { this.open = false; },
    querySelector(selector) { return selector === 'form' ? form : cancel; } };
  const ctx = vm.createContext({ document: { getElementById: () => dlg }, SIDE_LABEL: { north: '北部', '': '未定' },
    WF: { esc: String, t: (s, ...a) => s.replace(/\{(\d+)\}/g, (_, n) => a[n]) }, setTimeout: fn => timers.push(fn) });
  vm.runInContext(source.slice(start, end), ctx);
  const locs = [{ name: 'Synthetic place' }], hinted = [{ name: 'Synthetic place', hint: {} }];
  return { dlg, form, cancel, timers, listeners, open: () => ctx.reviewPlaceHints(locs, hinted, 'Review') };
}
(async function () {
  const f = fixture(); let resolved = false;
  const pending = f.open().then(x => { resolved = true; return x; });
  assert.equal(f.dlg.onclose, null);
  // A previous dialog's already-queued close event must see no handler.
  if (f.dlg.onclose) f.dlg.onclose();
  await Promise.resolve(); assert.equal(resolved, false);
  f.timers.forEach(fn => fn());
  f.listeners.submit.forEach(fn => fn({ preventDefault() {} }));
  const accepted = await pending;
  assert.equal(accepted.length, 1); assert.equal(accepted[0].hint.side, 'north');
  assert.equal(accepted[0].hint.terrain, 'forest'); assert.equal(f.dlg.open, false);
  assert.equal(f.dlg.onclose, null);
  const c = fixture(); const cancelled = c.open(); c.cancel.onclick(); assert.equal(await cancelled, null);
  c.timers.forEach(fn => fn()); assert.equal(c.dlg.onclose, null);
  const e = fixture(); const escaped = e.open(); e.timers.forEach(fn => fn()); e.dlg.open = false; e.dlg.onclose(); assert.equal(await escaped, null);
  console.log('PASS map review: previous queued close ignored, confirmation/cancel/Escape settle once');
})().catch(err => { console.error(err); process.exitCode = 1; });
