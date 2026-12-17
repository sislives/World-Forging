'use strict';
/* Isolated functional regressions: no browser, dependencies, real storage, or network.
   Run: node scripts/test-calendar-boards.cjs */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const decode = s => s.replace(/&(?:amp|lt|gt|quot|#39);/g, c => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[c]));
const escape = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Small, deliberately bounded DOM/event fixture. Only selectors and HTML primitives
   used by these modules are supported; this is not a substitute for visual QA. */
class Element {
  constructor(tag, attrs = {}) {
    this.tagName = tag; this.attributes = attrs; this.children = []; this.parentNode = null;
    this.listeners = {}; this.style = {}; this.dataset = {}; this.value = attrs.value || '';
    this.id = attrs.id || ''; this.className = attrs.class || ''; this.open = false;
    Object.keys(attrs).filter(k => k.startsWith('data-')).forEach(k => {
      this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = attrs[k];
    });
    (attrs.style || '').split(';').forEach(part => {
      const [k, v] = part.split(':'); if (k && v) this.style[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    });
    this.classList = { contains: name => this.className.split(/\s+/).includes(name) };
  }
  appendChild(el) { el.parentNode = this; this.children.push(el); return el; }
  set innerHTML(html) {
    this._html = html; this.children.forEach(el => { el.parentNode = null; }); this.children = [];
    const stack = [this], tokens = html.match(/<[^>]*>|[^<]+/g) || [];
    for (const token of tokens) {
      if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
      if (token.startsWith('<')) {
        const tag = /^<([\w-]+)/.exec(token); if (!tag) continue;
        const attrs = {};
        for (const m of token.slice(tag[0].length).matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[m[1]] = decode(m[2] || '');
        const el = stack[stack.length - 1].appendChild(new Element(tag[1], attrs));
        if (!/\/$/.test(token.slice(0, -1)) && !['input', 'br', 'hr'].includes(tag[1])) stack.push(el);
      } else {
        const el = stack[stack.length - 1]; el._text = (el._text || '') + decode(token);
        if (el.tagName === 'textarea') el.value = el._text;
      }
    }
  }
  get innerHTML() { return this._html || ''; }
  get textContent() { return (this._text || '') + this.children.map(el => el.textContent).join(''); }
  set textContent(text) { this._text = String(text); this.children = []; }
  matches(selector) {
    if (selector.startsWith('.')) return selector.slice(1).split('.').every(c => this.classList.contains(c));
    if (selector.startsWith('#')) return this.id === selector.slice(1);
    const attr = /^\[([\w-]+)\]$/.exec(selector);
    return attr ? Object.hasOwn(this.attributes, attr[1]) : this.tagName === selector;
  }
  closest(selector) { for (let el = this; el; el = el.parentNode) if (el.matches(selector)) return el; return null; }
  querySelectorAll(selector) {
    const result = [];
    for (const child of this.children) { if (child.matches(selector)) result.push(child); result.push(...child.querySelectorAll(selector)); }
    return result;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
  setAttribute(key, value) { this.attributes[key] = value; }
  getBoundingClientRect() { return { left: 10, top: 20, width: 800, height: 600 }; }
  scrollIntoView() { this.scrolled = true; }
}
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
async function flush() { for (let i = 0; i < 35; i++) await Promise.resolve(); }
function fixture(module, seed = {}) {
  const document = new Element('document');
  document.getElementById = id => document.querySelector('#' + id);
  const view = document.appendChild(new Element('main', { id: 'view-' + module, class: 'active' }));
  const store = new Map(Object.entries(clone(seed))), reads = [], writes = [], downloads = [], errors = [];
  let uid = 0, getHook = null, peekHook = null, setHook = null, modalHook = null;
  const WF = {
    lang: 'zh', esc: escape, t: (s, ...args) => s.replace(/\{(\d+)\}/g, (_, n) => args[n]),
    uid: () => 'new-' + (++uid), clamp: (v, min, max) => Math.min(max, Math.max(min, v)),
    actions: {}, action(name, fn) { this.actions[name] = fn; },
    app: { worldId: 'a', noWorldHtml: () => '<p>no world</p>' },
    wiki: { eventDateOf: e => ({ text: e.date || '' }), parseEventDate: date => {
      const m = /^(\d+)-(\d+)$/.exec(date); return m ? { month: Number(m[1]), day: Number(m[2]) } : null;
    } },
    db: {
      async metaGet(key) { reads.push(key); const result = getHook ? getHook(key) : undefined; return result === undefined ? clone(store.get(key)) : result; },
      async metaSet(key, value) { writes.push([key, clone(value)]); if (setHook) await setHook(key, clone(value)); store.set(key, clone(value)); },
      async peekRaw(table) { assert.equal(table, 'entries'); return peekHook ? peekHook() : clone(store.get('entries') || []); }
    },
    toast: (...args) => { if (args[1] === 'error') errors.push(args[0]); },
    typeColor: () => '#123456', download: (...args) => downloads.push(args),
    openFormModal: options => modalHook ? modalHook(options) : Promise.resolve({ name: 'Board 新世界' })
  };
  // Match app.js's delegated action click, including its asynchronous fire-and-forget semantics.
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (el && WF.actions[el.dataset.action]) {
      const result = WF.actions[el.dataset.action](el, e);
      if (result && result.catch) result.catch(err => errors.push(err));
    }
  });
  const context = vm.createContext({ WF, document, structuredClone: clone, console, setTimeout, clearTimeout });
  const file = path.resolve(__dirname, '../www/js/' + module + '.js');
  new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }).runInContext(context, { timeout: 1000 });
  async function fire(el, type, props = {}) {
    assert.ok(el, 'event target exists');
    const e = { target: el, type, button: 0, pointerId: 1, clientX: 100, clientY: 100, preventDefault() {}, ...props };
    for (let node = el; node; node = node.parentNode) for (const fn of [...(node.listeners[type] || [])]) fn(e);
    await flush();
    assert.deepEqual(errors, [], 'no action errors');
  }
  return {
    WF, document, view, store, reads, writes, downloads, errors, fire,
    el: id => document.getElementById(id),
    getHook: fn => { getHook = fn; }, peekHook: fn => { peekHook = fn; }, setHook: fn => { setHook = fn; }, modalHook: fn => { modalHook = fn; },
    card: id => document.querySelectorAll('.board-card').find(el => el.dataset.id === id),
    action: (name, el = { dataset: {} }) => WF.actions[name](el)
  };
}
function board(id, worldId, text = 'Alpha 原文') {
  return { id, worldId, name: id, cards: [{ id: id + '-c', x: 100, y: 100, w: 160, h: 60, text, color: '#7c6cff', type: 'note', entryId: null }], connections: [] };
}
function calendar(era, days = 4, weekdays = 3) {
  return { months: [{ name: 'First 原文', days }, { name: 'Second', days }], weekdays: Array.from({ length: weekdays }, (_, i) => 'Day ' + i), moons: [{ name: 'Moon', cycle: 5 }], eraName: era, startYear: 12 };
}
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

test('boards: create/card/select sidepanel/edit/search/export/connect/delete', async () => {
  const f = fixture('boards');
  await f.WF.boards.render();
  await f.action('board-create');
  const id = f.store.get('boards_a')[0].id;
  assert.deepEqual(f.errors, []);
  assert.ok(f.el('board-select'), 'created board renders selector');
  assert.equal(f.el('board-select').children.length, 1);
  await f.action('board-add-card');
  const first = f.store.get('boards_a')[0].cards[0].id;
  assert.ok(f.el('board-card-text'), 'new card opens editor');
  f.el('board-card-text').value = 'Alpha 中文 <user>';
  await f.fire(f.el('board-card-text'), 'input');
  assert.equal(f.store.get('boards_a')[0].cards[0].text, 'Alpha 中文 <user>');
  f.el('board-card-color').value = '#abcdef'; await f.fire(f.el('board-card-color'), 'input');
  assert.equal(f.store.get('boards_a')[0].cards[0].color, '#abcdef');
  await f.action('board-add-card');
  const second = f.store.get('boards_a')[0].cards[1].id;
  await f.fire(f.card(first).querySelector('.board-card-body'), 'click');
  assert.equal(f.el('board-card-text').value, 'Alpha 中文 <user>', 'click selects correct card and opens editor');
  await f.fire(f.el('board-find'), 'input', { target: Object.assign(f.el('board-find'), { value: 'alpha' }) });
  assert.equal(f.card(first).style.display, ''); assert.equal(f.card(second).style.display, 'none');
  assert.match(f.el('board-count').textContent, /1.*2/);
  f.el('board-find').value = ''; await f.fire(f.el('board-find'), 'input');
  // Start connection through the same delegated click that used to race document listeners.
  await f.fire(f.view.querySelectorAll('[data-action]').find(el => el.dataset.action === 'board-card-connect'), 'click');
  await f.fire(f.card(second), 'click');
  let stored = f.store.get('boards_a')[0];
  assert.equal(stored.connections.length, 1); assert.equal(stored.connections[0].from, first); assert.equal(stored.connections[0].to, second);
  assert.match(f.el('board-lines').innerHTML, /<line/);
  await f.fire(f.card(first), 'click'); await f.action('board-card-connect'); await f.fire(f.card(second), 'click');
  assert.equal(f.store.get('boards_a')[0].connections.length, 1, 'duplicate connections are ignored');
  await f.action('board-card-connect'); await f.fire(f.card(second), 'click');
  assert.equal(f.store.get('boards_a')[0].connections.length, 1, 'self connections are ignored');
  await f.action('board-export');
  assert.match(f.downloads[0][0], /\.txt$/); assert.match(f.downloads[0][1], /Alpha 中文 <user>/); assert.match(f.downloads[0][1], /→/);
  await f.action('board-card-del');
  stored = f.store.get('boards_a')[0]; assert.equal(stored.cards.length, 1); assert.equal(stored.connections.length, 0);
  assert.equal(stored.id, id);
});

test('boards: switch handler, edits retained, repeated renders have bounded listeners', async () => {
  const f = fixture('boards', { boards_a: [board('one', 'a'), board('two', 'a', 'Beta')] });
  await f.WF.boards.render(); await f.fire(f.card('one-c'), 'click');
  f.el('board-card-text').value = 'Latest'; await f.fire(f.el('board-card-text'), 'input');
  f.el('board-select').value = 'two'; await f.fire(f.el('board-select'), 'change');
  assert.ok(f.card('two-c')); assert.equal(f.el('board-card-text'), null);
  f.el('board-select').value = 'one'; await f.fire(f.el('board-select'), 'change');
  assert.equal(f.card('one-c').textContent, 'Latest');
  const counts = Object.fromEntries(Object.entries(f.document.listeners).map(([k, v]) => [k, v.length]));
  for (let i = 0; i < 8; i++) await f.WF.boards.render();
  assert.deepEqual(Object.fromEntries(Object.entries(f.document.listeners).map(([k, v]) => [k, v.length])), counts);
  assert.equal(counts.pointermove, 1); assert.equal(counts.pointerup, 1); assert.equal(counts.pointercancel, 1); assert.equal(counts.keydown, 1);
  await f.fire(f.card('one-c'), 'click');
  await f.fire(f.document, 'keydown', { key: 'a' });
  await f.fire(f.document, 'keydown', { key: 'Escape' });
  assert.equal(f.el('board-card-text'), null);
});

test('boards: drag at zoom, no selection after drag, pan, anchored wheel, double click', async () => {
  const f = fixture('boards', { boards_a: [board('one', 'a')] });
  await f.WF.boards.render();
  await f.fire(f.el('board-viewport'), 'wheel', { deltaY: -1, clientX: 110, clientY: 120 });
  assert.match(f.el('board-canvas').style.transform, /scale\(1\.1\)/);
  const before = f.writes.length;
  await f.fire(f.card('one-c'), 'pointerdown', { clientX: 100, clientY: 100 });
  await f.fire(f.document, 'pointermove', { clientX: 122, clientY: 111 });
  await f.fire(f.document, 'pointerup');
  await f.fire(f.card('one-c'), 'click');
  const saved = f.store.get('boards_a')[0].cards[0];
  assert.ok(Math.abs(saved.x - 120) < 0.00001); assert.ok(Math.abs(saved.y - 110) < 0.00001);
  assert.equal(f.writes.length - before, 1, 'one write per completed drag');
  assert.equal(f.el('board-card-text'), null, 'drag-generated click must not select');
  await f.fire(f.el('board-viewport'), 'pointerdown', { clientX: 50, clientY: 50 });
  await f.fire(f.document, 'pointermove', { clientX: 70, clientY: 80 });
  await f.fire(f.document, 'pointerup');
  const transform = f.el('board-canvas').style.transform;
  assert.match(transform, /translate\(9\.999|translate\(10/);
  await f.fire(f.el('board-viewport'), 'dblclick', { clientX: 130, clientY: 150 });
  assert.equal(f.store.get('boards_a')[0].cards.length, 2);
});

test('boards: overlapping renders and stale editor/modal cannot cross world or board', async () => {
  const f = fixture('boards', { boards_a: [board('one', 'a')], boards_b: [board('other', 'b')] });
  const wait = deferred(); f.getHook(key => key === 'boards_a' ? wait.promise : undefined);
  const oldRender = f.WF.boards.render(); await flush();
  f.WF.app.worldId = 'b'; await f.WF.boards.render();
  wait.resolve([board('one', 'a')]); await oldRender;
  assert.ok(f.card('other-c')); assert.equal(f.card('one-c'), undefined);
  await f.fire(f.card('other-c'), 'click');
  const staleEditor = f.el('board-card-text');
  f.WF.app.worldId = 'a'; f.getHook(null); await f.WF.boards.render();
  staleEditor.value = 'wrong world'; await f.fire(staleEditor, 'input');
  assert.equal(f.store.get('boards_b')[0].cards[0].text, 'Alpha 原文');
  const modal = deferred(); f.modalHook(() => modal.promise);
  const pending = f.action('board-add-entry-card'); await flush();
  f.WF.app.worldId = 'b'; await f.WF.boards.render(); modal.resolve({ entry: 'anything' }); await pending;
  assert.equal(f.store.get('boards_b')[0].cards.length, 1);
  const createModal = deferred(); f.modalHook(() => createModal.promise);
  const create = f.action('board-create'); await flush();
  f.WF.app.worldId = 'a'; await f.WF.boards.render(); createModal.resolve({ name: 'stale' }); await create;
  assert.equal(f.store.get('boards_a').length, 1); assert.equal(f.store.get('boards_b').length, 1);
});

test('boards: entry cards preserve IDs/text and reject modal results after board switch', async () => {
  const f = fixture('boards', { boards_a: [board('one', 'a'), board('two', 'a')], entries: [
    { id: 'entry-a', worldId: 'a', name: '用户原文', type: '角色' },
    { id: 'entry-b', worldId: 'b', name: 'Other world', type: '角色' }
  ] });
  await f.WF.boards.render();
  f.modalHook(options => {
    assert.equal(options.fields[0].options.length, 1, 'entry picker is world-scoped');
    return Promise.resolve({ entry: 'entry-a' });
  });
  await f.action('board-add-entry-card');
  const linked = f.store.get('boards_a')[0].cards[1];
  assert.equal(linked.entryId, 'entry-a'); assert.equal(linked.text, '用户原文'); assert.equal(linked.type, 'entry');
  const modal = deferred(); f.modalHook(() => modal.promise);
  const pending = f.action('board-add-entry-card'); await flush();
  await f.action('board-select', { value: 'two' }); modal.resolve({ entry: 'entry-a' }); await pending;
  assert.equal(f.store.get('boards_a')[1].cards.length, 1, 'stale picker cannot add card to newly selected board');
  assert.equal(f.store.get('boards_a')[0].cards.length, 2);
});

test('boards: queued writes capture identity/snapshots and preserve other boards', async () => {
  const f = fixture('boards', { boards_a: [board('one', 'a'), board('two', 'a')], boards_b: [board('other', 'b')] });
  await f.WF.boards.render(); await f.fire(f.card('one-c'), 'click');
  const blocked = deferred(); let first = true;
  f.setHook(key => { if (key === 'boards_a' && first) { first = false; return blocked.promise; } });
  f.el('board-card-text').value = 'First'; await f.fire(f.el('board-card-text'), 'input');
  f.el('board-card-text').value = 'Second'; await f.fire(f.el('board-card-text'), 'input');
  f.WF.app.worldId = 'b'; await f.WF.boards.render();
  assert.equal(f.writes[0][1][0].cards[0].text, 'First', 'pending save is an immutable snapshot');
  blocked.resolve(); await flush();
  assert.equal(f.store.get('boards_a')[0].cards[0].text, 'Second');
  assert.equal(f.store.get('boards_a')[1].id, 'two');
  assert.equal(f.store.get('boards_b')[0].cards[0].text, 'Alpha 原文');
  assert.ok(f.writes.every(([key]) => key === 'boards_a'));
});

test('calendar: single grid/settings, weekday alignment/offset, settings button, navigation', async () => {
  const f = fixture('calendar', { calendar_a: calendar('Era 原文'), entries: [{ id: 'event', worldId: 'a', type: '事件', name: 'Event 原文', date: '2-1' }] });
  await f.WF.calendar.render();
  assert.equal((f.view.innerHTML.match(/class="cal-grid"/g) || []).length, 1);
  assert.equal((f.view.innerHTML.match(/class="cal-settings-panel"/g) || []).length, 1);
  assert.equal(f.view.querySelector('.cal-grid').style.gridTemplateColumns, f.view.querySelector('.cal-weekdays').style.gridTemplateColumns);
  f.action('cal-next-month'); await flush();
  const cells = f.view.querySelector('.cal-grid').children;
  assert.equal(cells.length, 6); assert.ok(cells[0].classList.contains('empty')); assert.equal(cells[1].dataset.d, '1');
  assert.match(cells[1].textContent, /Event 原文/);
  f.action('cal-settings'); const details = f.view.querySelector('.cal-set-wrap');
  assert.equal(details.open, true); assert.equal(details.querySelector('.cal-settings-panel').scrolled, true);
  await f.action('cal-prev-year'); assert.equal(f.view.querySelector('.cal-grid').children.filter(el => el.classList.contains('empty')).length, 2);
  assert.ok(!f.view.innerHTML.includes('undefined'), 'negative day offsets still have moon icons');
});

test('calendar: pending old world reads cannot overwrite latest world or save defaults under it', async () => {
  const f = fixture('calendar', { calendar_b: calendar('World B', 5, 4) });
  const old = deferred(); f.getHook(key => key === 'calendar_a' ? old.promise : undefined);
  const a = f.WF.calendar.render(); await flush();
  f.WF.app.worldId = 'b'; await f.WF.calendar.render();
  old.resolve(null); await a;
  assert.match(f.view.innerHTML, /World B/); assert.equal(f.view.dataset.calendarWorldId, 'b');
  assert.ok(f.store.has('calendar_a')); assert.equal(f.store.get('calendar_b').eraName, 'World B');
  assert.ok(f.writes.every(([key]) => key === 'calendar_a'));
  f.WF.app.worldId = null; await f.WF.calendar.render(); assert.match(f.view.innerHTML, /no world/);
});

test('calendar: latest navigation wins deferred event reads and world switch resets date', async () => {
  const f = fixture('calendar', { calendar_a: calendar('World A'), calendar_b: calendar('World B') });
  await f.WF.calendar.render();
  const waits = []; f.peekHook(() => { const d = deferred(); waits.push(d); return d.promise; });
  f.action('cal-next-month'); await flush(); f.action('cal-next-year'); await flush();
  assert.equal(waits.length, 2);
  waits[1].resolve([]); await flush(); const latest = f.view.innerHTML;
  waits[0].resolve([]); await flush(); assert.equal(f.view.innerHTML, latest);
  assert.match(f.view.querySelector('.cal-title').textContent, /Second/);
  assert.match(f.view.querySelector('.cal-title').textContent, /13/);
  f.peekHook(null); f.WF.app.worldId = 'b'; await f.WF.calendar.render();
  assert.match(f.view.querySelector('.cal-title').textContent, /First/);
  assert.match(f.view.querySelector('.cal-title').textContent, /12/);
});

test('calendar: stale settings disabled and queued writes retain their original world', async () => {
  const f = fixture('calendar', { calendar_a: calendar('World A'), calendar_b: calendar('World B') });
  await f.WF.calendar.render();
  const oldInput = f.view.querySelector('.cal-era');
  f.WF.app.worldId = 'b'; oldInput.value = 'Wrong'; await f.fire(oldInput, 'change');
  assert.equal(f.writes.length, 0, 'old visible settings cannot save to newly selected world');
  await f.WF.calendar.render();
  const blocked = deferred(); let first = true;
  f.setHook(() => { if (first) { first = false; return blocked.promise; } });
  const input = f.view.querySelector('.cal-era'); input.value = 'First'; await f.fire(input, 'change');
  input.value = 'Second'; await f.fire(input, 'change');
  f.WF.app.worldId = 'a'; await f.WF.calendar.render(); blocked.resolve(); await flush();
  assert.equal(f.store.get('calendar_b').eraName, 'Second'); assert.equal(f.store.get('calendar_a').eraName, 'World A');
  assert.ok(f.writes.every(([key]) => key === 'calendar_b'));
});

(async () => {
  const timeout = setTimeout(() => { console.error('FAIL: isolated regression suite timed out'); process.exit(1); }, 8000);
  try {
    for (const [name, run] of tests) { await run(); console.log('PASS ' + name); }
    console.log('PASS ' + tests.length + ' isolated calendar/boards functional regressions');
  } finally { clearTimeout(timeout); }
})().catch(err => { console.error(err); process.exitCode = 1; });
