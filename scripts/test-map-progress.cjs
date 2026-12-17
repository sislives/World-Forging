'use strict';
// Offline VM regression tests: fake DOM, Worker, fetch and DB only. No API or persisted data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..', 'www', 'js');
const source = name => fs.readFileSync(path.join(root, name), 'utf8');
let passed = 0;
async function test(name, run) { await run(); passed++; console.log('PASS ' + name); }
function env(mobile = false) {
  const intervals = new Map(), timeouts = new Map(); let id = 0;
  const text = { textContent: '' }, button = { style: {}, setAttribute() {} };
  const classes = new Set();
  const element = { setAttribute() {}, classList: { add: v => classes.add(v), remove: v => classes.delete(v) }, querySelector: s => s.includes('text') ? text : button };
  const document = { getElementById: () => null, currentScript: null, addEventListener() {}, body: { contains: () => true, appendChild() {} }, createElement: () => element };
  const WF = { role() {}, actions: {}, action(name, fn) { this.actions[name] = fn; }, toast() {}, uid: () => 'mock-id' };
  const ctx = vm.createContext({ WF, document, navigator: { userAgent: mobile ? 'Android' : 'Desktop' }, location: { href: 'https://test.invalid' }, URL, crypto: {}, console: { warn() {} }, AbortController, Date, setTimeout: (f, ms) => { const n = ++id; timeouts.set(n, { f, ms }); return n; }, clearTimeout: n => timeouts.delete(n), setInterval: (f, ms) => { const n = ++id; intervals.set(n, { f, ms }); return n; }, clearInterval: n => intervals.delete(n) });
  ctx.window = ctx; ctx.addEventListener = () => {};
  vm.runInContext(source('util.js').split('/* 地图显示副本')[0], ctx);
  return { ctx, WF, intervals, timeouts, text, button, classes };
}
function workerEnv(mobile = false) {
  const e = env(mobile), workers = [];
  e.ctx.OffscreenCanvas = function () {};
  e.ctx.Worker = class {
    constructor() { workers.push(this); }
    postMessage(message) { this.payload = message.payload; }
    terminate() { this.terminated = true; }
  };
  vm.runInContext(source('templates.js'), e.ctx);
  e.workers = workers;
  e.WF.autoMapImage = () => { throw new Error('Synchronous fallback is forbidden'); };
  return e;
}
function mapEnv() {
  const e = env(); let result = 'success';
  e.WF.app = { worldId: 'world-a', touchWorld: async () => {}, noWorldHtml: () => '' };
  e.WF.__render = async () => {};
  e.WF.openFormModal = async () => ({ name: 'Map', img: 'data:image/png;base64,mock' });
  e.WF.db = { put: async (table, row) => e.writes.push({ table, row }), all: async () => [], get: async () => null };
  e.writes = []; e.messages = [];
  e.WF.toast = (message, type) => e.messages.push({ message, type });
  e.ctx.Image = class {
    set src(value) {
      this.value = value;
      if (!value) return;
      if (result === 'pending') return;
      queueMicrotask(() => { if (result === 'failure') { if (this.onerror) this.onerror(); } else { this.naturalWidth = 1600; this.naturalHeight = 1000; if (this.onload) this.onload(); } });
    }
  };
  // Isolate DOM renderer, while executing real map actions, ownership, image and save helpers.
  const code = source('mapview.js').replace('await job.wait(render(job));', 'await job.wait(WF.__render());');
  vm.runInContext(code, e.ctx);
  e.imageMode = value => { result = value; };
  return e;
}
const flush = async () => { for (let i = 0; i < 15; i++) await Promise.resolve(); };
const drawDone = e => { for (const [id, t] of e.timeouts) if (t.ms === 60 || t.ms === 30) { e.timeouts.delete(id); t.f(); } };
(async () => {
  await test('progress persists without fake countdown and keeps percentage plus stage', async () => {
    const e = env(), task = e.WF.progress.begin('Height field', { cancel() {} });
    task.update('Rivers', 45); assert.match(e.text.textContent, /Rivers · 45%/);
    assert.match(e.text.textContent, /0:00/); assert.match(e.text.textContent, /剩余时间暂无法估计/);
    e.WF.progress.hide(0); e.WF.progress.show('legacy noise');
    assert.match(e.text.textContent, /Rivers/); assert.equal(e.timeouts.size, 0);
    task.finish(); assert.equal(e.intervals.size, 0);
  });
  await test('stale finish/update cannot hide or overwrite new task; cancel runs once', async () => {
    const e = env(); let cancelled = 0;
    const old = e.WF.progress.begin('Old', { cancel() { cancelled++; } });
    const next = e.WF.progress.begin('New', { cancel() { cancelled++; } });
    old.update('stale', 99); old.finish(); assert.match(e.text.textContent, /^New/);
    next.cancel(); next.cancel(); assert.equal(cancelled, 2); assert.equal(e.intervals.size, 0);
  });
  await test('desktop failure retries reduced Worker once, never main thread', async () => {
    const e = workerEnv(); const p = e.WF.autoMapImageSmart('x', [], 0, 0);
    e.workers[0].onerror({ message: 'oom' });
    assert.equal(e.workers.length, 2); assert.equal(e.workers[1].payload.res2, true);
    assert.equal(e.workers[0].terminated, true);
    e.workers[1].onerror({ message: 'still oom' }); assert.equal(await p, null);
    assert.equal(e.intervals.size, 0); assert.equal(e.WF._mapGenAbort, null);
  });
  await test('mobile failure does not retry or run synchronous generation', async () => {
    const e = workerEnv(true); const p = e.WF.autoMapImageSmart('x', [], 0, 0);
    e.workers[0].onerror({ message: 'oom' }); assert.equal(await p, null); assert.equal(e.workers.length, 1);
  });
  await test('abort settles immediately, terminates Worker and releases watchdog', async () => {
    const e = workerEnv(); const p = e.WF.autoMapImageSmart('x', [], 0, 0);
    e.WF._mapGenAbort(); assert.equal(await p, null); assert.equal(e.WF._mapGenCancelFlag, true);
    assert.equal(e.workers[0].terminated, true); assert.equal(e.intervals.size, 0);
  });
  await test('replacement settles old promise; stale abort cannot cancel newer Worker', async () => {
    const e = workerEnv(); const first = e.WF.autoMapImageSmart('one', [], 0, 0), stale = e.WF._mapGenAbort;
    const second = e.WF.autoMapImageSmart('two', [], 0, 0); assert.equal(await first, null);
    stale(); assert.equal(e.WF._mapGenCancelFlag, false);
    e.workers[1].onmessage({ data: { type: 'done', out: { image: 'data:mock' } } });
    assert.equal((await second).image, 'data:mock'); assert.equal(e.intervals.size, 0);
  });
  await test('unsupported Worker fails clearly instead of silently freezing main thread', async () => {
    const e = workerEnv(); delete e.ctx.Worker;
    assert.equal(await e.WF.autoMapImageSmart('x', [], 0, 0), null);
    assert.match(e.WF._mapGenError, /Worker/); assert.equal(e.intervals.size, 0);
  });
  await test('AI AbortSignal reaches fetch and cancellation settles uncooperative fetch', async () => {
    const e = workerEnv(); let signal;
    e.WF.db = { metaGet: async () => ({ baseUrl: 'https://mock.invalid' }) };
    e.ctx.fetch = async (_, options) => { signal = options.signal; return new Promise(() => {}); };
    const controller = new AbortController(); const p = e.WF.aiImage.generateRaw('mock', { signal: controller.signal });
    await flush(); controller.abort(); await assert.rejects(p, { name: 'AbortError' });
    assert.equal(signal.aborted, true); assert.equal(e.timeouts.size, 0);
  });
  await test('AI deadline bounds response and cleans timers without a real API request', async () => {
    const e = workerEnv(); e.WF.db = { metaGet: async () => ({ baseUrl: 'https://mock.invalid' }) };
    e.ctx.fetch = async () => new Promise(() => {});
    const p = e.WF.aiImage.generateRaw('mock', null, { deadline: Date.now() + 5000 });
    await flush(); [...e.timeouts.values()][0].f();
    await assert.rejects(p, { name: 'TimeoutError' }); assert.equal(e.timeouts.size, 0);
  });
  await test('already aborted AI request never calls fetch', async () => {
    const e = workerEnv(); let calls = 0; e.ctx.fetch = () => { calls++; };
    const controller = new AbortController(); controller.abort();
    await assert.rejects(e.WF.aiImage.generateRaw('mock', { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(calls, 0); assert.equal(e.timeouts.size, 0);
  });
  await test('upload decode failure does not save or report success', async () => {
    const e = mapEnv(); e.imageMode('failure'); const p = e.WF.actions['map-new']();
    await flush(); drawDone(e); await p;
    assert.equal(e.writes.length, 0); assert.equal(e.messages.some(m => m.type === 'ok'), false);
    assert.equal(e.intervals.size, 0);
  });
  await test('world switch during modal prevents save to another world', async () => {
    const e = mapEnv(); e.WF.openFormModal = async () => { e.WF.app.worldId = 'world-b'; return { name: 'Map' }; };
    await e.WF.actions['map-new'](); assert.equal(e.writes.length, 0); assert.equal(e.intervals.size, 0);
  });
  await test('successful upload saves originating world and awaits preview before success', async () => {
    const e = mapEnv(); const p = e.WF.actions['map-new'](); await flush(); drawDone(e); await p;
    assert.equal(e.writes.length, 1); assert.equal(e.writes[0].row.worldId, 'world-a');
    assert.equal(e.messages.some(m => m.type === 'ok'), true); assert.equal(e.intervals.size, 0);
  });
  await test('DB rejection surfaces error and never fake success', async () => {
    const e = mapEnv(); e.WF.db.put = async () => { throw new Error('quota'); };
    const p = e.WF.actions['map-new'](); await flush(); drawDone(e); await p;
    assert.match(e.messages[0].message, /quota/); assert.equal(e.messages.some(m => m.type === 'ok'), false);
    assert.equal(e.intervals.size, 0);
  });
  await test('hung upload decode timeout clears progress and does not save', async () => {
    const e = mapEnv(); e.imageMode('pending'); const p = e.WF.actions['map-new']();
    await flush(); drawDone(e); await flush();
    const timeout = [...e.timeouts.values()].find(t => t.ms === 30000); assert.ok(timeout); timeout.f(); await p;
    assert.equal(e.writes.length, 0); assert.equal(e.messages.some(m => m.type === 'ok'), false); assert.equal(e.intervals.size, 0);
  });
  await test('worker respects reduced-resolution flag and exposes encoding checkpoint', async () => {
    const worker = source('mapgen-worker.js'); assert.match(worker, /run\(!!p\.res2\)/); assert.match(worker, /p: 98/);
    assert.doesNotMatch(source('templates.js').slice(source('templates.js').indexOf('WF.autoMapImageSmart ='), source('templates.js').indexOf('WF.aiImage =')), /WF\.autoMapImage\(/);
  });
  await test('world switch during image load aborts without saving or success', async () => {
    const e = mapEnv(); e.imageMode('pending'); const p = e.WF.actions['map-new']();
    await flush(); drawDone(e); await flush(); e.WF.app.worldId = 'world-b';
    for (const timer of [...e.intervals.values()]) if (timer.ms === 200) timer.f();
    await p; assert.equal(e.writes.length, 0); assert.equal(e.messages.some(m => m.type === 'ok'), false);
    assert.equal(e.intervals.size, 0);
  });
  await test('cancel button interrupts pending decode immediately and cleans owned timers', async () => {
    const e = mapEnv(); e.imageMode('pending'); const p = e.WF.actions['map-new']();
    await flush(); drawDone(e); await flush(); e.button.onclick(); await p;
    assert.equal(e.writes.length, 0); assert.equal(e.messages.some(m => m.type === 'ok'), false);
    assert.equal(e.intervals.size, 0);
  });
  await test('blank map reports canvas failure rather than creating a corrupt map', async () => {
    const e = mapEnv(); e.WF.openFormModal = async () => ({ name: 'Blank' });
    const p = e.WF.actions['map-new'](); await flush(); drawDone(e); await p;
    assert.equal(e.writes.length, 0); assert.equal(e.messages.some(m => m.type === 'ok'), false);
    assert.equal(e.intervals.size, 0);
  });
  await test('raw file read failure has bounded owned progress and no DB write', async () => {
    const e = mapEnv(); e.WF.openFormModal = async () => ({ name: 'Upload', img: { name: 'mock.png' } });
    e.ctx.FileReader = class { readAsDataURL() { queueMicrotask(() => this.onerror()); } };
    const p = e.WF.actions['map-new'](); await flush(); drawDone(e); await p;
    assert.equal(e.writes.length, 0); assert.equal(e.messages.some(m => m.type === 'ok'), false);
    assert.equal(e.intervals.size, 0);
    assert.match(source('util.js'), /if \(f\.raw\)/);
  });
  await test('post-create editing/navigation/export handlers remain registered and unwrapped', async () => {
    const e = mapEnv();
    const names = ['map-open', 'map-zoom', 'map-fit', 'map-mode', 'map-search-go', 'map-marker-click', 'map-label-click', 'map-path-click', 'map-region-click', 'map-finish-region', 'map-finish-path', 'map-draw-undo', 'map-draw-clear', 'map-stage-click', 'map-rename', 'map-export', 'map-export-poi'];
    for (const name of names) {
      assert.equal(typeof e.WF.actions[name], 'function', name);
      assert.doesNotMatch(String(e.WF.actions[name]), /newMapJob/, name);
    }
  });
  console.log(`\n${passed} offline map/progress tests passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
