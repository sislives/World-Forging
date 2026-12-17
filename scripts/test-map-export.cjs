'use strict';
// Offline contract tests: execute unmodified util.js + mapview.js and real registered
// handlers. DOM, canvas codec, native bridge and in-memory DB are fakes; no network,
// keys, real user DB or filesystem downloads. JPEG checks inspect MOCK encoder bytes,
// not rendering fidelity; real generated-file validation belongs to native tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = name => fs.readFileSync(path.join(__dirname, '..', 'www', 'js', name), 'utf8');
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function mockJpeg(width, height) {
  // SOI + baseline SOF (3 components) + EOI; deliberately NOT a full JPEG codec.
  return Buffer.from([255, 216, 255, 192, 0, 17, 8, height >> 8, height & 255,
    width >> 8, width & 255, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0, 255, 217]);
}
async function jpegDimensions(blob) {
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.equal(bytes.readUInt16BE(0), 0xffd8);
  assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9);
  for (let i = 2; i < bytes.length - 4;) {
    assert.equal(bytes[i++], 255);
    const marker = bytes[i++], length = bytes.readUInt16BE(i);
    if (marker === 192) return { width: bytes.readUInt16BE(i + 5), height: bytes.readUInt16BE(i + 3) };
    i += length;
  }
  throw new Error('SOF missing');
}
function environment({ mobile = false, overlays = true } = {}) {
  const timeouts = new Map(), intervals = new Map(), messages = [], downloads = [], images = [], canvases = [], draws = [], revoked = [];
  let timerId = 0;
  const progressText = {}, cancelButton = { style: {}, setAttribute() {} };
  const progressNode = { classList: { add() {}, remove() {} }, setAttribute() {}, querySelector: s => s.includes('text') ? progressText : cancelButton };
  const e = { timeouts, intervals, messages, downloads, images, canvases, draws, revoked, progressText, cancelButton,
    entries: [], maps: [], imageMode: 'ok', stampMode: 'ok', encodeMode: 'ok', readerMode: 'ok', width: 4096, height: 2048, clicks: 0, nativeCalls: 0 };
  const document = {
    currentScript: null, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
    getElementById: id => id === 'map-export-overlays' ? { checked: overlays } : null,
    body: { contains: () => true, appendChild() {} },
    createElement(tag) {
      if (tag === 'div') return progressNode;
      if (tag === 'a') return { click() { e.clicks++; if (e.clickError) throw new Error('click blocked'); downloads.push({ filename: this.download, blob: e.objectBlob }); }, remove() { e.anchorRemoved = true; } };
      assert.equal(tag, 'canvas');
      const g = new Proxy({}, { get(target, key) { if (key in target) return target[key]; return (...args) => { draws.push({ key, args }); }; } });
      const canvas = { width: 0, height: 0, getContext: () => e.noContext ? null : g,
        toBlob(callback, mime, quality) {
          e.encoder = { mime, quality };
          if (e.encodeMode === 'hang') { e.lateEncode = callback; return; }
          if (e.encodeMode === 'throw') throw new Error('tainted canvas');
          queueMicrotask(() => callback(e.encodeMode === 'null' ? null : new Blob(
            [e.encodeMode === 'empty' ? '' : mockJpeg(this.width, this.height)],
            { type: e.encodeMode === 'png' ? 'image/png' : mime })));
        }
      };
      canvases.push(canvas); return canvas;
    }
  };
  class MockImage {
    set src(value) {
      this.value = value; if (!value) return;
      images.push(this);
      const mode = value.startsWith('stamp:') ? e.stampMode : e.imageMode;
      if (mode === 'hang') return;
      queueMicrotask(() => {
        if (!this.value) return;
        if (mode === 'error') { if (this.onerror) this.onerror(); return; }
        this.naturalWidth = mode === 'zero' ? 0 : e.width; this.naturalHeight = e.height; this.complete = true;
        if (this.onload) this.onload();
      });
    }
  }
  class MockFileReader {
    readAsDataURL(blob) {
      if (e.readerMode === 'hang') return;
      if (e.readerMode === 'error') { queueMicrotask(() => { if (this.onerror) this.onerror(); }); return; }
      blob.arrayBuffer().then(bytes => { this.result = 'data:' + blob.type + ';base64,' + Buffer.from(bytes).toString('base64'); if (this.onload) this.onload(); });
    }
    abort() { this.aborted = true; if (this.onabort) this.onabort(); }
  }
  const ctx = vm.createContext({ document, navigator: { userAgent: mobile ? 'Android' : 'Desktop' }, location: { href: 'https://offline.invalid/' },
    URL: { createObjectURL(blob) { e.objectBlob = blob; return 'blob:mock'; }, revokeObjectURL: url => revoked.push(url) },
    Blob, File, Image: MockImage, FileReader: MockFileReader, AbortController, crypto: {}, console,
    setTimeout: (fn, ms) => { const id = ++timerId; timeouts.set(id, { fn, ms }); return id; }, clearTimeout: id => timeouts.delete(id),
    setInterval: (fn, ms) => { const id = ++timerId; intervals.set(id, { fn, ms }); return id; }, clearInterval: id => intervals.delete(id) });
  ctx.window = ctx; ctx.addEventListener = () => {};
  vm.runInContext(source('util.js'), ctx, { filename: 'util.js' });
  const WF = ctx.WF;
  WF.toast = (message, type) => messages.push({ message, type });
  WF.app = { worldId: 'world-a' };
  WF.db = { get: async (_, id) => e.maps.find(m => m.id === id), all: async table => table === 'entries' ? e.entries : e.maps,
    put() { throw new Error('Export must not write DB'); } };
  WF.actionDialog = async () => 'csv';
  WF.typeLabel = type => type === '地点' ? 'Location' : type;
  vm.runInContext(source('mapview.js'), ctx, { filename: 'mapview.js' });
  Object.assign(e, { ctx, WF,
    async open(map) { e.maps.push(map); await WF.actions['map-open']({ dataset: { id: map.id } }); },
    native(fn) { ctx.Capacitor = { Plugins: { FileSaver: { saveFile: async args => { e.nativeCalls++; e.nativePayload = args; return fn(args); } } } }; },
    picker(fn) { ctx.showSaveFilePicker = fn || (async () => ({ name: 'chosen.jpg', createWritable: async () => ({ write: async blob => { downloads.push({ filename: 'chosen.jpg', blob }); }, close: async () => {} }) })); },
    timeout() { const entry = [...timeouts.entries()].find(([, timer]) => timer.ms === 30000); assert.ok(entry, 'bounded wait exists'); timeouts.delete(entry[0]); entry[1].fn(); },
    clean() { assert.equal(intervals.size, 0, 'progress interval released'); assert.equal([...timeouts.values()].filter(t => t.ms === 30000).length, 0, 'watchdogs released'); },
    noSuccess() { assert.equal(messages.some(m => m.type === 'ok'), false); },
    export: () => WF.actions['map-export'](), poi: () => WF.actions['map-export-poi']()
  });
  return e;
}
function map(extra = {}) {
  return { id: 'map-a', worldId: 'world-a', name: 'Opaque 地图 <name>', image: 'base:map-a', markers: [
    { name: 'A,"quoted"\nline', x: 12.345, y: 67.89, entryId: 'entry-a' },
    { name: 'Custom 名字', icon: 'X', x: 0, y: 100, entryId: 'custom' }
  ], ...extra };
}
let passed = 0;
async function test(name, run) { await run(); passed++; console.log('PASS ' + name); }
(async () => {
  await test('picker confirms saved only after write and close; result metadata is additive', async () => {
    const e = environment(), gate = deferred(); let closed = false;
    e.picker(async () => ({ name: 'chosen.txt', createWritable: async () => ({ write: () => gate.promise, close: async () => { closed = true; } }) }));
    const pending = e.WF.download('original.txt', 'hello'); await flush(); e.noSuccess(); gate.resolve();
    const r = await pending; assert.equal(closed, true); assert.equal(r.saved, true); assert.equal(r.cancelled, false); assert.equal(r.method, 'file-picker'); assert.equal(r.bytes, 5);
  });
  await test('picker cancellation returns cancellation without browser fallback', async () => {
    const e = environment(); e.picker(async () => { throw Object.assign(new Error('dismiss'), { name: 'AbortError' }); });
    const r = await e.WF.download('a.txt', 'hello'); assert.equal(r.cancelled, true); assert.equal(r.saved, false); assert.equal(e.clicks, 0); e.noSuccess();
  });
  await test('selected-file write/close failures reject, abort stream, never download duplicate', async () => {
    for (const failure of ['write', 'close']) {
      const e = environment(); let aborted = false;
      e.picker(async () => ({ createWritable: async () => ({ write: async () => { if (failure === 'write') throw new Error('disk full'); }, close: async () => { if (failure === 'close') throw new Error('disk full'); }, abort: async () => { aborted = true; } }) }));
      await assert.rejects(e.WF.download('a.txt', 'x'), /disk full/); assert.equal(aborted, true); assert.equal(e.clicks, 0); e.noSuccess();
    }
  });
  await test('unavailable picker falls back to dispatched, never claims confirmed save', async () => {
    const e = environment(); e.picker(async () => { throw new Error('not supported'); });
    const r = await e.WF.download('a.csv', 'data'); assert.equal(r.dispatched, true); assert.equal(r.saved, false); assert.equal(r.method, 'browser');
    for (const timer of [...e.timeouts.values()]) timer.fn(); assert.deepEqual(e.revoked, ['blob:mock']); assert.equal(e.anchorRemoved, true);
  });
  await test('browser click failure rejects and releases object URL', async () => {
    const e = environment(); e.clickError = true; await assert.rejects(e.WF.download('a.txt', 'x'), /click blocked/); assert.deepEqual(e.revoked, ['blob:mock']);
  });
  await test('native success retains bytes, MIME and fallback metadata', async () => {
    const e = environment({ mobile: true }); e.native(async () => ({ fallback: true, uri: 'content:mock' }));
    const r = await e.WF.download('a.jpg', new Blob([mockJpeg(20, 10)], { type: 'image/jpeg' }));
    assert.equal(r.saved, true); assert.equal(r.method, 'native'); assert.equal(r.fallback, true); assert.equal(r.uri, 'content:mock');
    assert.equal(e.nativePayload.mime, 'image/jpeg'); assert.deepEqual(Buffer.from(e.nativePayload.data, 'base64'), mockJpeg(20, 10)); e.clean();
  });
  await test('native rejected and resolved cancellation do not open another save UI', async () => {
    for (const mode of ['zh', 'en', 'code', 'resolved']) {
      const e = environment({ mobile: true }); e.native(async () => {
        if (mode === 'resolved') return { cancelled: true };
        throw Object.assign(new Error(mode === 'zh' ? '已取消' : mode === 'en' ? 'User cancelled' : 'dismiss'), { code: mode === 'code' ? 'USER_CANCELED' : '' });
      });
      const r = await e.WF.download('a.txt', 'x'); assert.equal(r.cancelled, true); assert.equal(e.clicks, 0); e.noSuccess(); e.clean();
    }
  });
  await test('native reader failures/timeouts never submit empty native content', async () => {
    for (const mode of ['error', 'hang']) {
      const e = environment({ mobile: true }); e.readerMode = mode; e.native(async () => ({}));
      const p = e.WF.download('a.txt', 'nonempty'); await flush(); if (mode === 'hang') e.timeout();
      const r = await p; assert.equal(e.nativeCalls, 0); assert.equal(r.dispatched, true); e.clean();
    }
  });
  await test('share distinguishes handoff from saved and cancellation from fallback', async () => {
    for (const cancel of [false, true]) {
      const e = environment({ mobile: true }); e.ctx.navigator.share = async () => { if (cancel) throw Object.assign(new Error('dismiss'), { name: 'AbortError' }); };
      const r = await e.WF.download('a.txt', 'x'); assert.equal(r.saved, false); assert.equal(r.method, 'share'); assert.equal(r.cancelled, cancel); assert.equal(!!r.shared, !cancel); assert.equal(e.clicks, 0);
    }
  });
  await test('real image handler produces capped JPEG Blob with inspectable mock header/dimensions', async () => {
    const e = environment(); await e.open(map()); e.picker(); const r = await e.export();
    assert.equal(r.saved, true); const blob = e.downloads[0].blob; assert.equal(blob.type, 'image/jpeg'); assert.deepEqual(await jpegDimensions(blob), { width: 2048, height: 1024 });
    assert.deepEqual(e.encoder, { mime: 'image/jpeg', quality: 0.9 }); assert.ok(e.draws.some(d => d.key === 'fillText' && d.args[0] === 'A,"quoted"\nline')); e.clean();
  });
  await test('image handler captures map/overlays/labels before asynchronous decode and navigation', async () => {
    const e = environment(); const a = map({ labels: [{ text: 'Original label', x: 20, y: 30 }] }); await e.open(a);
    const p = e.export(); a.name = 'MUTATED'; a.labels[0].text = 'MUTATED'; a.markers[0].name = 'MUTATED';
    await e.open(map({ id: 'map-b', name: 'Other', image: 'base:b' })); const r = await p;
    assert.equal(r.filename, 'Opaque 地图 <name>-合成.jpg'); assert.ok(e.draws.some(d => d.key === 'fillText' && d.args[0] === 'Original label')); assert.equal(e.draws.some(d => d.args[0] === 'MUTATED'), false); e.clean();
  });
  await test('base-only export excludes stamps and overlays and never upscales small maps', async () => {
    const e = environment({ overlays: false }); e.width = 640; e.height = 400; await e.open(map({ stamps: [{ kind: 'custom', img: 'stamp:broken' }] }));
    await e.export(); assert.equal(e.images.length, 1); assert.equal(e.draws.some(d => d.key === 'fillText'), false); assert.deepEqual(await jpegDimensions(e.downloads[0].blob), { width: 640, height: 400 }); e.clean();
  });
  await test('image save cancellation never toasts exported success', async () => {
    const e = environment(); await e.open(map()); e.picker(async () => { throw Object.assign(new Error('cancel'), { name: 'AbortError' }); });
    const r = await e.export(); assert.equal(r.cancelled, true); assert.equal(e.downloads.length, 0); e.noSuccess(); e.clean();
  });
  await test('image decode errors/zero dimensions/hangs fail without saving and clear handlers', async () => {
    for (const mode of ['error', 'zero', 'hang']) {
      const e = environment(); await e.open(map()); e.imageMode = mode; const p = e.export(); await flush(); if (mode === 'hang') e.timeout();
      const r = await p; assert.ok(r.error); assert.equal(e.downloads.length, 0); e.noSuccess(); e.clean(); assert.equal(e.images[0].onload, null);
    }
  });
  await test('missing canvas and null/empty/wrong-MIME/thrown/hung encoders fail deterministically', async () => {
    for (const mode of ['context', 'null', 'empty', 'png', 'throw', 'hang']) {
      const e = environment(); await e.open(map()); e.noContext = mode === 'context'; e.encodeMode = mode;
      const p = e.export(); await flush(); if (mode === 'hang') e.timeout(); const r = await p;
      assert.ok(r.error, mode); assert.equal(e.downloads.length, 0); e.noSuccess(); e.clean();
      if (e.lateEncode) { e.lateEncode(new Blob([mockJpeg(20, 10)], { type: 'image/jpeg' })); await flush(); assert.equal(e.downloads.length, 0); }
    }
  });
  await test('stamp assets deduplicate and failures/timeouts never silently omit overlays', async () => {
    for (const mode of ['ok', 'error', 'hang']) {
      const e = environment(); await e.open(map({ stamps: [1, 2].map(x => ({ kind: 'custom', img: 'stamp:same', x, y: 3, size: 64 })) })); e.stampMode = mode;
      const p = e.export(); await flush(); if (mode === 'hang') e.timeout(); const r = await p;
      assert.equal(e.images.filter(im => im.value === 'stamp:same').length, mode === 'ok' ? 1 : 0);
      if (mode === 'ok') assert.equal(r.dispatched, true); else { assert.ok(r.error); e.noSuccess(); assert.equal(e.downloads.length, 0); }
      e.clean();
    }
  });
  await test('cancel owned progress aborts image preparation immediately', async () => {
    const e = environment(); await e.open(map()); e.imageMode = 'hang'; const p = e.export(); await flush(); e.cancelButton.onclick();
    const r = await p; assert.equal(r.cancelled, true); assert.equal(e.images[0].value, ''); assert.equal(e.downloads.length, 0); e.noSuccess(); e.clean();
  });
  await test('new export cancels previous preparation without stale late-save', async () => {
    const e = environment(); await e.open(map()); e.imageMode = 'hang'; const first = e.export(); await flush(); e.imageMode = 'ok'; const second = e.export();
    assert.equal((await first).cancelled, true); assert.equal((await second).dispatched, true); assert.equal(e.downloads.length, 1); e.clean();
  });
  for (const format of ['csv', 'md']) await test('real ' + format + ' handler snapshots before dialog and scopes linked entries; custom types stay opaque', async () => {
    const e = environment(); const a = map(); await e.open(a);
    e.entries = [{ id: 'entry-a', worldId: 'world-a', name: 'Entry 原名', type: '地点' }, { id: 'custom', worldId: 'world-a', name: 'Custom Entry', type: '地图' }, { id: 'foreign', worldId: 'world-b', name: 'SECRET', type: '地点' }];
    a.markers.push({ name: 'Foreign link', x: 1, y: 2, entryId: 'foreign' });
    const gate = deferred(); e.WF.actionDialog = () => gate.promise;
    const p = e.poi(); a.name = 'MUTATED'; a.markers[0].name = 'MUTATED'; e.WF.app.worldId = 'world-b'; await e.open(map({ id: 'map-b', worldId: 'world-b' })); gate.resolve(format);
    const r = await p; assert.equal(r.filename, 'Opaque 地图 <name>-标记.' + format);
    const blob = e.downloads[0].blob, text = await blob.text(); assert.match(text, /Location/); assert.match(text, /地图/); assert.match(text, /Entry 原名/); assert.doesNotMatch(text, /MUTATED|SECRET/);
    if (format === 'csv') { const bytes = Buffer.from(await blob.arrayBuffer()); assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191]); assert.match(text, /"A,""quoted""\nline"/); assert.match(text, /12\.35,67\.89/); assert.equal(blob.type, 'text/csv;charset=utf-8'); }
    else { assert.match(text, /\[\[Entry 原名\]\]/); assert.match(text, /12\.3, 67\.9/); assert.equal(blob.type, 'text/markdown;charset=utf-8'); }
    e.clean();
  });
  await test('actual image handler passes JPEG bytes and dimensions through native save', async () => {
    const e = environment({ mobile: true }); await e.open(map()); e.native(async () => ({ uri: 'content:image' }));
    const r = await e.export(); assert.equal(r.saved, true); assert.equal(r.method, 'native');
    assert.equal(e.nativePayload.mime, 'image/jpeg');
    const bytes = Buffer.from(e.nativePayload.data, 'base64');
    assert.deepEqual(await jpegDimensions(new Blob([bytes], { type: 'image/jpeg' })), { width: 2048, height: 1024 }); e.clean();
  });
  await test('both POI formats respect picker cancellation and confirmed saved results', async () => {
    for (const format of ['csv', 'md']) for (const cancel of [true, false]) {
      const e = environment(); await e.open(map()); e.WF.actionDialog = async () => format;
      e.picker(cancel ? async () => { throw Object.assign(new Error('dismiss'), { name: 'AbortError' }); } : undefined);
      const r = await e.poi(); assert.equal(r.cancelled, cancel); assert.equal(r.saved, !cancel);
      if (cancel) e.noSuccess(); else assert.ok(e.messages.some(m => m.type === 'ok')); e.clean();
    }
  });
  await test('image handler surfaces null and ordinary save failures without success', async () => {
    for (const error of [null, new Error('disk full')]) {
      const e = environment(); await e.open(map()); e.WF.download = async () => { throw error; };
      assert.ok((await e.export()).error); e.noSuccess(); e.clean();
    }
  });
  await test('POI dialog cancellation performs no DB read, download or success toast', async () => {
    const e = environment(); await e.open(map()); e.WF.actionDialog = async () => null; e.WF.db.all = () => { throw new Error('must not read'); };
    assert.equal((await e.poi()).cancelled, true); assert.equal(e.downloads.length, 0); e.noSuccess(); e.clean();
  });
  await test('POI native cancellation is respected by actual handler', async () => {
    const e = environment({ mobile: true }); await e.open(map()); e.native(async () => { throw new Error('已取消'); });
    assert.equal((await e.poi()).cancelled, true); assert.equal(e.clicks, 0); e.noSuccess(); e.clean();
  });
  await test('POI DB error/timeout and save error are surfaced without false success', async () => {
    for (const mode of ['db-error', 'db-hang', 'save-error']) {
      const e = environment(); await e.open(map());
      if (mode === 'db-error') e.WF.db.all = async () => { throw new Error('read failed'); };
      if (mode === 'db-hang') e.WF.db.all = () => new Promise(() => {});
      if (mode === 'save-error') e.WF.download = async () => { throw new Error('save failed'); };
      const p = e.poi(); await flush(); if (mode === 'db-hang') e.timeout(); const r = await p;
      assert.ok(r.error); e.noSuccess(); e.clean();
    }
  });
  await test('undefined legacy result cannot accidentally produce export success', async () => {
    const e = environment(); await e.open(map()); e.WF.download = async () => undefined;
    assert.ok((await e.export()).error); assert.ok((await e.poi()).error); e.noSuccess(); e.clean();
  });
  await test('missing map/markers report explicit non-success outcomes', async () => {
    const e = environment(); assert.equal((await e.export()).error, 'no-map'); assert.equal((await e.poi()).error, 'no-markers'); e.noSuccess(); e.clean();
  });
  console.log('\n' + passed + ' offline map export tests passed (mock codec; no real APIs/data)');
})().catch(error => { console.error(error); process.exitCode = 1; });
