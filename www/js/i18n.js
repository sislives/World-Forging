/* ============ 世界锻造 · 界面语言 ============
   代码里的界面文字保持中文原文，其他语言由词库提供（js/i18n-<语言>.js）。
   页面上出现的文字在写入页面时统一翻译；提示、确认框等内容也走同一条路径。
   中文模式下只提供 WF.t，不监听页面。 ============ */
(function (global, doc) {
  'use strict';

  var KEY = 'wf.lang';               /* localStorage：auto / zh / en */
  var LANGS = ['zh', 'en'];
  var CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
  var HOLE = /\{(\d+)\}/;
  /* Ownership boundaries: renderers mark user-authored values (names, snippets, tags,
     custom labels and prose) at their leaf nodes so surrounding UI remains translatable. */
  var SKIP_SEL = '.prose, .secret-body, .growth-text, .wc-name, .wc-desc, .hr-name, .ei-title, .ei-snip, .ei-pill, .m-name, .m-label, .mp-name, .board-card-body, .ng-name, .ng-cn, .ng-mean, .e-name, .immersive-title, .cal-title, .cal-moon, .cal-ev, .st-dice-card, .st-idea-text, .ask-q, [data-wf-skip]';
  var ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
  /* 成组翻译时允许出现在句子中间的行内元素 */
  var INLINE = { B: 1, I: 1, EM: 1, STRONG: 1, SPAN: 1, SMALL: 1, CODE: 1, A: 1, U: 1, SUB: 1, SUP: 1, KBD: 1, MARK: 1, ABBR: 1, S: 1, BIG: 1, TIME: 1, LABEL: 1 };
  var MISSING_MAX = 4000;
  /* 三个字以内的短词（世界、地图、保存……）常与用户起的名字重合：
     只在按钮、标签这类界面元素里按原文整句替换，用户内容里保持不动 */
  var SHORT_MAX = 3;
  var LABEL_SEL = 'button, label, option, th, summary, legend, h3, h4, dt, .btn, .chip, .tabs, .ol-tabs, .box-label, .empty, .page-head, .view-head, aside, .e-sub, .sub, .lg-item, .stat-tname, .ng-count, .stat-num, .sec-title, .card-title';
  /* 模块登记的界面用语（内置类型名、字段名）：即使很短，出现在别的句子里也照常翻译 */
  var termKeys = Object.create(null);
  var dictRev = 0;

  /* ---------- 语言判定 ---------- */
  function readMode() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'zh' || v === 'en' ? v : 'auto';
    } catch (e) { return 'auto'; }
  }
  function systemLang() {
    var list = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]);
    for (var i = 0; i < list.length; i++) {
      var code = String(list[i] || '').toLowerCase();
      if (LANGS.indexOf(code) !== -1) return code;
      var base = code.split('-')[0];
      if (LANGS.indexOf(base) !== -1) return base;
    }
    return 'en';
  }

  var mode = readMode();
  var lang = mode === 'auto' ? systemLang() : mode;

  /* 中文以外的语言：词库在模块脚本之前载入，保证模块启动时译文已就绪 */
  function dictNow() {
    var all = global.WF_I18N;
    return (all && all[lang]) || null;
  }
  if (lang !== 'zh' && !dictNow()) {
    var self = doc.currentScript;
    var v = '';
    try { v = self && self.src ? new URL(self.src, location.href).searchParams.get('v') || '' : ''; } catch (eV) { /* 忽略 */ }
    doc.write('<script src="js/i18n-' + lang + '.js' + (v ? '?v=' + encodeURIComponent(v) : '') + '"><\/script>');
  }

  var core = global.WF_I18N_CORE = {
    mode: mode,
    lang: lang,
    missing: Object.create(null),
    missingCount: 0,
    translated: 0
  };

  /* ---------- 文本翻译 ---------- */
  /* 匹配时忽略空白，但保留每个字符在原文中的位置，以便原样取回空位里的内容 */
  function prep(text) {
    var sq = '';
    var map = [];
    for (var i = 0; i < text.length; i++) {
      if (/\s/.test(text[i])) continue;
      sq += text[i];
      map.push(i);
    }
    return { sq: sq, map: map };
  }
  function firstCjk(text) {
    for (var i = 0; i < text.length; i++) if (CJK.test(text[i])) return text[i];
    return '';
  }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function fill(template, args) {
    return String(template).replace(/\{(\d+)\}/g, function (whole, i) {
      var v = args[Number(i)];
      return v == null ? '' : String(v);
    });
  }
  /* 词条写成 [单数, 复数] 时按第一个数字参数选择 */
  function choose(entry, args) {
    if (entry && typeof entry !== 'string' && typeof entry.length === 'number') {
      var n = Number(args && args[0]);
      return (isFinite(n) && n === 1 ? entry[0] : entry[1]) || entry[1] || entry[0] || '';
    }
    return entry;
  }

  /* 词库按“去掉空白后的原文”建查找表，页面上多一个少一个空格都能对上 */
  var tableSource = null;
  var table = null;
  function entries() {
    var d = dictNow();
    if (!d) return null;
    if (tableSource !== d || table.rev !== dictRev) {
      var exact = Object.create(null);
      Object.keys(d).forEach(function (key) {
        /* @ 开头的键是按语言替换的内容（模板正文等），不是界面文字 */
        if (key.charAt(0) !== '@') exact[key.replace(/\s+/g, '')] = d[key];
      });
      tableSource = d;
      table = { exact: exact, raw: d, rev: dictRev };
    }
    return table;
  }

  /* 带空位的词条按首个中文字建索引；首段没有中文的放在 any 里 */
  var indexSource = null;
  var index = null;
  var HAS_INDICES = (function () { try { return !!new RegExp('a', 'd').exec('a').indices; } catch (e) { return false; } })();

  function patterns(d) {
    if (indexSource === d && index.rev === dictRev) return index;
    var built = { byChar: Object.create(null), any: [], rev: dictRev };
    Object.keys(d).forEach(function (key) {
      if (key.charAt(0) === '@') return;
      var parts = key.split(HOLE);
      if (parts.length < 3) return;
      var src = '^';
      var holes = [];
      var bucket = null;
      var litLen = 0;
      var litCjk = 0;
      for (var i = 0; i < parts.length; i++) {
        if (i % 2 === 0) {
          var sq = parts[i].replace(/\s+/g, '');
          litLen += sq.length;
          litCjk += (sq.match(CJK_G) || []).length;
          if (i === 0) bucket = firstCjk(sq) || null;
          src += escapeRe(sq);
        } else {
          holes.push(Number(parts[i]));
          src += i === parts.length - 2 ? '([\\s\\S]*)' : '([\\s\\S]*?)';
        }
      }
      src += '$';
      var item = { key: key, re: HAS_INDICES ? new RegExp(src, 'd') : new RegExp(src), holes: holes, litLen: litLen, litCjk: litCjk };
      (bucket ? (built.byChar[bucket] || (built.byChar[bucket] = [])) : built.any).push(item);
    });
    var byLen = function (a, b) { return b.litLen - a.litLen; };
    Object.keys(built.byChar).forEach(function (c) { built.byChar[c].sort(byLen); });
    built.any.sort(byLen);
    indexSource = d;
    index = built;
    return built;
  }

  /* 用原文匹配带空位的词条；返回词条与各空位在原文中的位置 */
  var STRONG_DELIM = '「」『』《》（）“”‘’"\'()[]【】{}<>…—';
  var WEAK_DELIM = '：:，,、。.！!？?·/|；;～~';
  var CJK_G = /[\u3400-\u9fff\uf900-\ufaff]/g;
  /* 空位里是中文时，词条的固定文字要足够明确才算匹配，避免「{0} 地图」把别的标题截成半句：
     固定部分有 4 个以上汉字，或空位被括号、引号、冒号这类标点隔开，或固定文字比空位内容长 */
  function captureOk(p, sq, start, end) {
    if (p.litCjk >= 4) return true;
    var before = start > 0 ? sq.charAt(start - 1) : '';
    var after = end < sq.length ? sq.charAt(end) : '';
    var bStrong = !!before && STRONG_DELIM.indexOf(before) !== -1, aStrong = !!after && STRONG_DELIM.indexOf(after) !== -1;
    if (p.litCjk === 0) return bStrong && aStrong;
    if (bStrong || aStrong) return true;
    var bWeak = !!before && WEAK_DELIM.indexOf(before) !== -1, aWeak = !!after && WEAK_DELIM.indexOf(after) !== -1;
    if (bWeak && aWeak) return true;
    var holeCjk = (sq.slice(start, end).match(CJK_G) || []).length;
    return p.litCjk > holeCjk && (bWeak || aWeak);
  }

  function matchPattern(text) {
    var t = entries();
    if (!t) return null;
    var idx = patterns(t.raw);
    var first = firstCjk(text);
    var lists = first ? [idx.byChar[first], idx.any] : [idx.any];
    for (var l = 0; l < lists.length; l++) {
      var list = lists[l];
      if (!list) continue;
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        var m = p.re.exec(text);
        if (!m) continue;
        var caps = [];
        var ok = true;
        var last = m.length - 1;
        for (var g = 1; g <= last; g++) {
          var value = m[g];
          var range = m.indices ? m.indices[g] : null;
          var start = range ? range[0] : -1, end = range ? range[1] : -1;
          if (start >= 0 && CJK.test(value) && !captureOk(p, text, start, end)) { ok = false; break; }
          var number = p.holes[g - 1];
          if (caps.some(function (c) { return c.index === number && c.text !== value; })) { ok = false; break; }
          caps.push({ text: String(value), start: start, end: end, index: number });
        }
        if (ok) return { entry: t.raw[p.key], key: p.key, caps: caps };
      }
    }
    return null;
  }

  function noteMissing(text) {
    if (core.missing[text] || core.missingCount >= MISSING_MAX) return;
    core.missing[text] = 1;
    core.missingCount++;
  }

  /* 只数汉字：带图标的界面词（「⛪ 信仰」）和纯汉字同样按短词对待 */
  function cjkOnly(s) { return s.replace(/[^\u3400-\u9fff\uf900-\ufaff]/g, ''); }
  function isShort(sq) { var c = cjkOnly(sq); return c.length <= SHORT_MAX && !isTerm(c); }
  function isTerm(sq) { return !!termKeys[sq]; }
  function labelLike(el) {
    for (var i = 0; el && el.nodeType === 1 && i < 3; i++) {
      if (el.matches && el.matches(LABEL_SEL)) return true;
      el = el.parentNode;
    }
    return false;
  }
  /* 空位里的纯文字若是界面用语（如内置类型名），一并翻译；短词只认登记过的 */
  function term(text) {
    var t = entries();
    if (!t || !CJK.test(text)) return text;
    var sq = prep(text).sq;
    if (isShort(sq)) return text;
    var hit = t.exact[sq];
    return hit == null ? text : choose(hit, [text]);
  }

  /* exact → text → 无空位词条；pattern → 带空位词条与空位内容 */
  function lookup(text, allowShort) {
    var t = entries();
    if (!t) return { entry: null, caps: [] };
    var p = prep(text);
    var entry = t.exact[p.sq];
    if (entry != null) {
      return allowShort || !isShort(p.sq) ? { entry: entry, caps: [] } : { entry: null, caps: [] };
    }
    var hit = matchPattern(p.sq);
    if (!hit) return { entry: null, caps: [] };
    var caps = [];
    hit.caps.forEach(function (c) {
      /* 空位编号不一定按顺序出现；内容属于调用方，不再作为界面词条翻译。 */
      caps[c.index] = c.start < 0 ? c.text : c.start === c.end ? '' : text.slice(p.map[c.start], p.map[c.end - 1] + 1);
    });
    return { entry: hit.entry, caps: caps };
  }

  function render(entry, caps) {
    return fill(choose(entry, caps), caps);
  }

  /* WF.t('共 {0} 条', n)：中文模式原样返回，英文模式查词库 */
  core.t = function (source) {
    var args = Array.prototype.slice.call(arguments, 1);
    var text = String(source);
    if (lang === 'zh') return fill(text, args);
    var hit = lookup(text, true);
    /* 有显式参数时只接受原模板，不能把模板里的 {n} 再当成已插值的正文。 */
    if (args.length && hit.caps.length) hit = { entry: null, caps: [] };
    if (hit.entry == null) {
      if (CJK.test(text)) noteMissing(prep(text).sq);
      return fill(text, args);
    }
    var values = hit.caps.length ? hit.caps : args;
    return fill(choose(hit.entry, values), values);
  };
  core.locale = function () { return lang === 'en' ? 'en-US' : 'zh-CN'; };
  /* 模块登记自己的界面用语（内置类型名、字段名） */
  core.registerTerms = function (list) {
    (list || []).forEach(function (k) { termKeys[String(k).replace(/\s+/g, '')] = 1; });
  };
  /* 词库在页面载入后被模块补充过时调用，查找表随之重建 */
  core.touch = function () { dictRev++; };
  /* 检查用：页面上还有哪些中文没译出（不含用户正文区域），返回 {文字: 次数} */
  core.leftovers = function (root) {
    var out = Object.create(null);
    if (lang === 'zh') return out;
    var top = root || doc.body;
    if (!top) return out;
    var walk = function (el) {
      if (el.nodeType !== 1) return;
      if (el.__wfSkip || el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'TEXTAREA') return;
      if (el.matches && el.matches(SKIP_SEL)) return;
      var kids = el.childNodes;
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i];
        if (k.nodeType === 3) {
          if (CJK.test(k.nodeValue) && k.__wfOut !== k.nodeValue) {
            var key = k.nodeValue.replace(/\s+/g, ' ').trim().slice(0, 160);
            if (key) out[key] = (out[key] || 0) + 1;
          }
        } else walk(k);
      }
    };
    walk(top);
    return out;
  };

  /* ---------- 页面文字 ---------- */
  var observer = null;
  var flushing = false;

  function isSkipped(el) {
    /* MutationObserver 可直接收到任意深度后代；不能依赖祖先先被遍历或缓存旧父节点。 */
    for (var node = el; node && node.nodeType === 1; node = node.parentNode) {
      if (node.__wfSkip || node.tagName === 'TEXTAREA' || node.tagName === 'SCRIPT' || node.tagName === 'STYLE' ||
          node.isContentEditable === true || (node.matches && node.matches(SKIP_SEL))) return true;
    }
    return false;
  }

  function setText(node, value) {
    node.__wfOut = value;
    if (node.nodeValue !== value) node.nodeValue = value;
    core.translated++;
  }

  /* 单个文字节点：整句匹配 → 去掉开头的图标再匹配 → 带空位匹配 */
  /* 界面里常见「📦 总览」这种“图标 + 短语”写在一个文字节点里：整句查不到时去掉图标再查，查到后把图标接回去 */
  var ICON_PRE = new RegExp(
    '^(?:[#*0-9]\\uFE0F\\u20E3|' +
    '[^A-Za-z0-9\\u3400-\\u9fff\\uf900-\\ufaff\\u3000-\\u303f\\u3040-\\u30ff\\uff00-\\uffef\\s\\u00b7\\u2026\\u2014\\u2013%$#@&=+|~^\\\\/<>*_`\'"(){}\\[\\]\\u201c\\u201d\\u2018\\u2019\\u300c\\u300d\\u300e\\u300f\\uff08\\uff09\-]+' +
    '[ \\u00a0\\u3000]*)');
  function trText(node) {
    var src = node.nodeValue;
    if (!src || !CJK.test(src) || node.__wfOut === src) return;
    var allowShort = labelLike(node.parentNode);
    var hit = lookup(src, allowShort);
    var prefix = '';
    if (hit.entry == null) {
      var im = ICON_PRE.exec(src);
      var rest = im ? src.slice(im[0].length) : '';
      if (rest && CJK.test(rest)) {
        var again = lookup(rest, allowShort);
        if (again.entry != null) { hit = again; prefix = im[0]; }
      }
    }
    if (hit.entry == null) { noteMissing(prep(src).sq); return; }
    var out = prefix + render(hit.entry, hit.caps);
    var lead = /^\s*/.exec(src)[0];
    var trail = /\s*$/.exec(src)[0];
    setText(node, lead + out + trail);
  }

  function trAttrs(el) {
    var marks = el.__wfAttr || (el.__wfAttr = {});
    for (var i = 0; i < ATTRS.length; i++) {
      var name = ATTRS[i];
      var v = el.getAttribute(name);
      if (!v || !CJK.test(v) || marks[name] === v) continue;
      var hit = lookup(v, true);
      if (hit.entry == null) { noteMissing(prep(v).sq); continue; }
      var out = render(hit.entry, hit.caps);
      marks[name] = out;
      el.setAttribute(name, out);
    }
  }

  /* 同一元素内被行内元素隔开的句子：把子元素当作空位整体匹配，例如「共 <b>3</b> 条」 */
  function inlineGroup(el) {
    var kids = el.childNodes;
    if (kids.length < 2 || kids.length > 14) return null;
    var text = '';
    var map = [];
    var hasCjkText = false;
    var hasInline = false;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.nodeType === 3) {
        map.push({ node: k, el: false, start: text.length, end: text.length + k.nodeValue.length });
        if (CJK.test(k.nodeValue) && k.__wfOut !== k.nodeValue) hasCjkText = true;
        text += k.nodeValue;
      } else if (k.nodeType === 1 && INLINE[k.tagName] && !k.querySelector('div, p, ul, ol, li, table, section, h1, h2, h3, h4, h5, h6, pre, button, select, input, textarea')) {
        hasInline = true;
        map.push({ node: k, el: true, start: text.length, end: text.length + k.textContent.length });
        text += k.textContent;
      } else return null;
    }
    if (!hasCjkText || !hasInline || !CJK.test(text)) return null;
    return { text: text, map: map };
  }

  function trGroup(el) {
    var g = inlineGroup(el);
    if (!g || !HAS_INDICES) return false;
    var flat = prep(g.text);
    var hit = matchPattern(flat.sq);
    if (!hit) return false;
    var args = [];
    for (var h = 0; h < hit.caps.length; h++) {
      var cap = hit.caps[h];
      var from = cap.start === flat.sq.length ? g.text.length : flat.map[cap.start];
      var to = cap.start === cap.end ? from : flat.map[cap.end - 1] + 1;
      var holder = null;
      var partial = false;
      for (var mi = 0; mi < g.map.length; mi++) {
        var e = g.map[mi];
        if (!e.el) continue;
        if (from >= e.start && to <= e.end) { holder = e.node; break; }
        if (to > from && from < e.end && to > e.start) { partial = true; break; }
      }
      if (partial) return false;
      if (holder) {
        if (holder.textContent.replace(/\s+/g, '') !== cap.text) return false;
        args[cap.index] = { node: holder };
      } else args[cap.index] = { text: g.text.slice(from, to) };
    }
    /* 不能丢弃或拆开空位以外的子元素（包括 data-wf-skip 用户内容）。 */
    if (g.map.some(function (e) { return e.el && !args.some(function (a) { return a && a.node === e.node; }); })) return false;
    /* 英文模板按空位拆开：文字段落与被保留的子元素依次排回 */
    var values = [];
    hit.caps.forEach(function (c) { values[c.index] = c.text; });
    var template = choose(hit.entry, values);
    var parts = String(template).split(/\{(\d+)\}/);
    var items = [];
    var used = {};
    for (var p = 0; p < parts.length; p++) {
      if (p % 2 === 0) { if (parts[p]) items.push(parts[p]); }
      else {
        var a = args[Number(parts[p])];
        used[parts[p]] = 1;
        items.push(a && a.node ? a.node : String(a ? a.text : ''));
      }
    }
    /* DOM 节点不能复制；缺失或重复引用时不重建这个句子。 */
    if (args.some(function (a, n) {
      return a && a.node && (!used[n] || items.filter(function (it) { return it === a.node; }).length !== 1);
    })) return false;
    var merged = [];
    items.forEach(function (it) {
      if (typeof it === 'string' && merged.length && typeof merged[merged.length - 1] === 'string') merged[merged.length - 1] += it;
      else merged.push(it);
    });
    if (!merged.some(function (it) { return typeof it === 'string'; })) return false;
    var lead = /^\s*/.exec(g.text)[0];
    var trail = /\s*$/.exec(g.text)[0];
    var firstString = merged.findIndex(function (it) { return typeof it === 'string'; });
    var lastString = merged.length - 1 - merged.slice().reverse().findIndex(function (it) { return typeof it === 'string'; });
    g.map.forEach(function (e) { if (!e.el) el.removeChild(e.node); });
    merged.forEach(function (it, idx) {
      if (typeof it !== 'string') {
        /* 空位视作不透明内容；保留原节点及监听器，按译文顺序真正移动节点。 */
        it.__wfSkip = true;
        el.appendChild(it);
        return;
      }
      var node = doc.createTextNode('');
      setText(node, (idx === firstString ? lead : '') + it + (idx === lastString ? trail : ''));
      el.appendChild(node);
    });
    return true;
  }

  function trElement(el) {
    if (isSkipped(el)) return;
    trAttrs(el);
    if (!trGroup(el)) {
      var kids = el.childNodes;
      for (var i = 0; i < kids.length; i++) if (kids[i].nodeType === 3) trText(kids[i]);
    }
    var els = Array.prototype.slice.call(el.children);
    for (var k = 0; k < els.length; k++) trElement(els[k]);
  }

  function flush(queue) {
    flushing = true;
    var i;
    for (i = 0; i < queue.elements.length; i++) {
      if (queue.elements[i].isConnected !== false) trElement(queue.elements[i]);
    }
    for (i = 0; i < queue.texts.length; i++) {
      var node = queue.texts[i];
      if (node.__wfOut === node.nodeValue) continue;
      if (node.parentNode && node.parentNode.nodeType === 1 && !isSkipped(node.parentNode)) trText(node);
    }
    for (i = 0; i < queue.attrs.length; i++) {
      if (!isSkipped(queue.attrs[i])) trAttrs(queue.attrs[i]);
    }
    flushing = false;
  }

  function observe() {
    if (observer || lang === 'zh' || !global.MutationObserver) return;
    observer = new MutationObserver(function (records) {
      if (flushing || lang === 'zh') return;
      var queue = { elements: [], texts: [], attrs: [] };
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (r.type === 'childList') {
          for (var j = 0; j < r.addedNodes.length; j++) {
            var n = r.addedNodes[j];
            if (n.nodeType === 1) queue.elements.push(n);
            else if (n.nodeType === 3) queue.texts.push(n);
          }
        } else if (r.type === 'characterData') queue.texts.push(r.target);
        else if (r.type === 'attributes') queue.attrs.push(r.target);
      }
      if (queue.elements.length || queue.texts.length || queue.attrs.length) flush(queue);
    });
    observer.observe(doc.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS
    });
  }

  function applyStatic() {
    if (lang === 'zh') return;
    doc.documentElement.lang = lang;
    var title = doc.title;
    if (CJK.test(title)) {
      var hit = lookup(title);
      if (hit.entry != null) doc.title = render(hit.entry, hit.caps);
    }
  }

  core.setMode = function (next) {
    var value = next === 'zh' || next === 'en' ? next : 'auto';
    try { localStorage.setItem(KEY, value); } catch (e) { /* 忽略 */ }
    if (value === mode) return;
    location.reload();
  };

  /* ---------- 对外 ---------- */
  if (lang !== 'zh') {
    doc.documentElement.lang = lang;
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', applyStatic);
    else applyStatic();
    observe();
  }

  global.WF = global.WF || {};
  global.WF.lang = lang;
  global.WF.t = function () { return core.t.apply(core, arguments); };
  global.WF.locale = core.locale;
  global.WF.i18n = core;
})(window, document);
