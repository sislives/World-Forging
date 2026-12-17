'use strict';

// Isolated regressions: no application storage, network, build, or dependencies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = name => fs.readFileSync(path.join(root, 'www/js', name), 'utf8');

function harness(dict, mode = 'en', indices = true, selectors = '') {
  let pending = [], callback;
  function record(r) { if (callback && r.target.isConnected) pending.push(r); }
  class Text {
    constructor(value) { this.nodeType = 3; this._value = value; this.parentNode = null; }
    get nodeValue() { return this._value; }
    set nodeValue(value) { this._value = value; record({ type: 'characterData', target: this }); }
    get textContent() { return this.nodeValue; }
    get isConnected() { return !!this.parentNode && this.parentNode.isConnected; }
  }
  class Element {
    constructor(tag, attrs = {}) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = attrs; this.childNodes = []; this.parentNode = null; }
    get children() { return this.childNodes.filter(n => n.nodeType === 1); }
    get isConnected() { return this === document.documentElement || !!this.parentNode && this.parentNode.isConnected; }
    get textContent() { return this.childNodes.map(n => n.textContent).join(''); }
    get firstChild() { return this.childNodes[0] || null; }
    appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); this.childNodes.push(n); n.parentNode = this; record({ type: 'childList', target: this, addedNodes: [n] }); return n; }
    removeChild(n) { const i = this.childNodes.indexOf(n); assert.notEqual(i, -1); this.childNodes.splice(i, 1); n.parentNode = null; record({ type: 'childList', target: this, addedNodes: [] }); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    setAttribute(k, v) { this.attrs[k] = v; record({ type: 'attributes', target: this }); }
    matches(sel) { return sel.split(',').some(s => { s = s.trim(); return s[0] === '.' ? (this.attrs.class || '').split(' ').includes(s.slice(1)) : s === '[data-wf-skip]' ? 'data-wf-skip' in this.attrs : s.toUpperCase() === this.tagName; }) || selectors.split(',').some(s => { s = s.trim(); return s[0] === '.' && (this.attrs.class || '').split(' ').includes(s.slice(1)); }); }
    querySelector(sel) { for (const child of this.children) { if (child.matches(sel)) return child; const found = child.querySelector(sel); if (found) return found; } return null; }
  }
  const document = { title: '', readyState: 'complete', createTextNode: s => new Text(s), addEventListener() {} };
  document.documentElement = new Element('html');
  document.body = document.documentElement.appendChild(new Element('body'));
  const context = { selectors, document, navigator: { language: 'en' }, localStorage: { getItem: () => mode }, location: { href: 'https://example.test/', reload() {} }, console, URL,
    MutationObserver: class { constructor(cb) { callback = cb; } observe() {} }, WF_I18N: { en: dict } };
  context.window = context;
  context.WF_I18N_CORE = { registerTerms() {}, touch() {} };
  context.WF = { esc: s => String(s), fmtDate: () => 'date', fmtRel: () => 'rel', fmtN: n => String(n), md: s => String(s), mdPlain: s => String(s), typeIcon: t => 'icon:' + t, typeLabel: t => t, fieldLabel: (t, f) => f, action() {} };
  if (!indices) context.RegExp = function (s, flags) { if (flags === 'd') throw Error('No indices'); return new RegExp(s, flags); };
  vm.createContext(context);
  vm.runInContext(source('i18n.js'), context);
  function drain() { let batches = 0; while (pending.length) { assert.ok(++batches < 20, 'observer must settle'); const records = pending; pending = []; callback(records); } return batches; }
  function el(tag, attrs, ...children) { const n = new Element(tag, attrs); children.forEach(c => n.appendChild(typeof c === 'string' ? new Text(c) : c)); return n; }
  return { context, document, el, drain };
}

async function main() {
  const dict = {
    '世界': 'World', '力量体系': 'Power system', '用户名字': 'UI title',
    '保存成功：{0}': 'Saved: {0}', '当前价值：{0}': 'Current value: {0}',
    '第 {1} 年的名字「{0}」': '{0} in year {1}', '「{0}」和「{0}」': '{0} twice',
    '前{0}后{1}末': 'Before {0} after {1} end', '共 {0} 条': ['{0} entry', '{0} entries'],
    '重新排列 {0} 与 {1}': 'Reordered {1} then {0}', '保留原文：{0}': 'Preserved: {0}',
    '仍然中文 {0}': '仍然中文 {0}'
  };
  const h = harness(dict);
  const t = h.context.WF.t;
  assert.equal(t('保存成功：{0}', '力量体系'), 'Saved: 力量体系');
  assert.equal(t('保存成功：力量体系'), 'Saved: 力量体系');
  assert.equal(t('第 9 年的名字「世界」'), '世界 in year 9');
  assert.equal(t('第 {1} 年的名字「{0}」', '世界', 9), '世界 in year 9');
  assert.equal(t('前后末'), 'Before  after  end');
  assert.equal(t('当前价值：'), 'Current value: ');
  assert.equal(t('未知模板 {0}', '名字'), '未知模板 名字');
  assert.equal(t('保存成功：{1}', 'zero', 'one'), '保存成功：one');
  assert.equal(t('「甲」和「甲」'), '甲 twice');
  assert.equal(t('「甲」和「乙」'), '「甲」和「乙」');
  assert.equal(t('共 1 条'), '1 entry');
  assert.equal(t('共 2 条'), '2 entries');
  const old = harness(dict, 'en', false);
  assert.equal(old.context.WF.t('当前价值：'), 'Current value: ');
  assert.equal(old.context.WF.t('前后末'), 'Before  after  end');
  assert.equal(harness(dict, 'zh').context.WF.t('保存成功：{0}', '世界'), '保存成功：世界');

  const a = h.el('b', {}, '甲'), b = h.el('em', {}, '乙');
  a.listenerSentinel = {};
  const reordered = h.el('div', {}, '重新排列 ', a, ' 与 ', b);
  h.document.body.appendChild(reordered); h.drain();
  assert.equal(reordered.textContent, 'Reordered 乙 then 甲');
  assert.equal(reordered.children[0], b);
  assert.equal(reordered.children[1], a);
  assert.ok(a.listenerSentinel);

  const captured = h.el('span', {}, '力量体系');
  const group = h.el('div', {}, '保留原文：', captured);
  h.document.body.appendChild(group); h.drain();
  assert.equal(group.textContent, 'Preserved: 力量体系');
  const plain = h.el('button', {}, '保存成功：力量体系');
  h.document.body.appendChild(plain); h.drain();
  assert.equal(plain.textContent, 'Saved: 力量体系');
  const looping = h.el('div', {}, '仍然中文 ', h.el('b', {}, '7'));
  h.document.body.appendChild(looping); h.drain();
  assert.equal(looping.textContent, '仍然中文 7');

  // A mutation delivered directly for a deep descendant must still honor skip ancestry.
  const skipped = h.el('section', { 'data-wf-skip': '' }, h.el('div', {}, h.el('button', {}, '用户名字')));
  h.document.body.appendChild(skipped); h.drain();
  assert.equal(skipped.textContent, '用户名字');
  const deep = skipped.children[0].children[0];
  deep.appendChild(h.document.createTextNode('力量体系')); h.drain();
  deep.setAttribute('title', '用户名字'); h.drain();
  assert.equal(deep.textContent, '用户名字力量体系');
  assert.equal(deep.getAttribute('title'), '用户名字');

  // Check the render templates mark data leaves, not their surrounding UI.
  const boundaries = {
    'app.js': /class="qj-name"' \+ \(it\._cmd \? '' : ' data-wf-skip'\)/,
    'wiki.js': /class="ef-k" data-wf-skip>[^\r\n]+class="ef-v" data-wf-skip>/,
    'types.js': /WF\.isBuiltinType\(type\) \? WF\.esc\(WF\.typeLabel\(type\)\) : '<span data-wf-skip>'/,
    'namegen.js': /class="ng-name" data-wf-skip>' \+ esc\(r\.name\) \+ '<\/span>' \+[\s\S]*?class="ng-gender/,
    'mapview.js': /class="map-search-item" data-wf-skip data-action="map-search-go"/,
    'graph.js': /class="gedge-label" data-wf-skip data-ei=/,
    'boards.js': /<text data-wf-skip[^\r\n]+esc\(conn\.label\)/,
    'calendar.js': /class="cal-wd" data-wf-skip>/,
    'studio.js': /class="st-dice-card">' \+ \(lastRoll \? '<span data-wf-skip>'/,
    'outline.js': /function outlineText\(text, fallback\) \{\s+return text \? '<span data-wf-skip>'/,
    'askworld.js': /class="ask-q" data-wf-skip>[^\r\n]+WF\.esc\(s\.pendingQ\)/,
  };
  for (const [file, boundary] of Object.entries(boundaries)) assert.match(source(file), boundary, file);

  // Exercise the actual English dictionary, sharing serializer and generated viewer.
  const app = harness({});
  vm.runInContext(source('i18n-en.js'), app.context);
  const WF = app.context.WF;
  vm.runInContext(source('templates.js'), app.context);
  let downloaded;
  const pack = {
    world: { id: 'w', name: '力量体系', desc: '用户名字' },
    meta: [{ key: 'customTypes_w', value: [{ name: '保存成功', icon: 'X', color: '#123456' }, { name: '角色', icon: 'Y', color: '#654321' }] }],
    entries: [
      { id: 'e', name: '世界', type: '保存成功', tags: ['保存', '力量体系'], body: '用户名字', fields: { '年龄': '用户名字', constructor: '原文' }, updatedAt: 0,
        lexicon: [{ word: '世界', meaning: '力量体系' }], growthLog: [{ text: '用户名字' }], secrets: [{ title: '世界', body: '用户名字' }] },
      { id: 'f', name: '保存', type: '角色', fields: { '年龄': '世界' } },
      { id: 'g', name: '世界', type: '力量体系', fields: { '年龄': '世界' } }
    ], maps: [], edges: []
  };
  Object.assign(WF, { app: { worldId: 'w', packWorld: async () => pack }, wiki: { eventIndex: () => ({}), currencyHistory: () => [] }, progress: { show() {}, hide() {} }, toast() {}, download: (name, html) => { downloaded = { name, html }; } });
  vm.runInContext(source('share.js'), app.context);
  await WF.exportWorldHtml();
  assert.match(downloaded.html, /<html lang="en">/);
  assert.equal(/<title>(.*?)<\/title>/.exec(downloaded.html)[1], WF.t('世界分享页'));
  assert.equal((downloaded.html.match(/name="viewport"/g) || []).length, 1);
  assert.ok(downloaded.name.startsWith('力量体系'));
  const generated = /<script>\s*([\s\S]*?)<\/script>/.exec(downloaded.html)[1];
  new vm.Script(generated, { filename: 'exported-viewer.js' });
  const nodes = { app: { innerHTML: '' }, q: { addEventListener() {} } };
  const viewer = vm.createContext({ document: { getElementById: id => nodes[id], addEventListener() {} }, window: {} });
  vm.runInContext(generated, viewer);
  const data = viewer.DATA;
  assert.equal(data.world.name, pack.world.name);
  assert.deepEqual(Array.from(data.entries[0].tags), pack.entries[0].tags);
  assert.equal(data.entries[0].body, pack.entries[0].body);
  assert.equal(data.types.findLast(t => t.name === '角色').en, '角色');
  assert.equal(data.types.find(t => t.name === '保存成功').en, '保存成功');
  assert.equal(data.labels.fields['保存成功'], undefined);
  assert.equal(data.labels.fields['角色'], undefined);
  assert.match(nodes.app.innerHTML, /年龄/);
  assert.match(nodes.app.innerHTML, /力量体系/);
  assert.ok(!nodes.app.innerHTML.includes('[object Object]'));
  assert.ok(!nodes.app.innerHTML.includes('function Object'));
  console.log('i18n/share regressions passed (holes, opaque content, DOM order/observer, export metadata and viewer runtime)');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
