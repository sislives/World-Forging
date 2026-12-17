/* ============ 世界锻造 · 单文件世界分享页 ============
   把整个世界（条目/关系/地图）导出为一个独立 .html 文件：
   双击即可在任意浏览器打开浏览，无需安装世界锻造、无需联网、数据全在文件里。
   查看器只读：搜索、条目详情（Markdown+双链跳转）、关系列表、地图浏览。 ============ */
/* 封面内嵌预算：超过 20MB 后用空封面占位（大世界控制单文件体积） */
  let coverBudget = function (c) { return c || ''; };
  function resetCoverBudget() {
    let used = 0;
    coverBudget = function (c) {
      if (!c) return '';
      used += c.length;
      if (used > 20 * 1024 * 1024) return '';
      return c;
    };
  }

/* 分享页里的界面文字：按导出时的界面语言写进文件。
   「X：{0}」这类带空位的词条传空值，得到冒号后带一个空格的英文前缀（Value after change: ）。 */
function shareLabels(p) {
  const pre = function (s) { return WF.t(s, ''); };
  const fieldNames = Object.create(null);
  Object.keys(WF.FIELDS).forEach(function (type) {
    const names = fieldNames[type] = Object.create(null);
    WF.FIELDS[type].forEach(function (f) { names[f[0]] = WF.t(f[0]); });
  });
  const custom = (p.meta || []).find(function (m) { return m.key === 'customTypes_' + p.world.id; });
  (custom && Array.isArray(custom.value) ? custom.value : []).forEach(function (type) {
    if (type && type.name) delete fieldNames[type.name];
  });
  return {
    page: { lang: WF.lang === 'zh' ? 'zh-CN' : 'en', title: WF.t('世界分享页') },
    searchKeys: WF.t('价值沿革\t变更后价值\t兑换对象/比价\t触发事件\t说明'),
    currencyHistory: WF.t('价值沿革'),
    currentValue: pre('当前价值（按事件日期）：{0}'),
    noEvent: WF.t('关联事件不可用'), noDate: WF.t('未定日期'), noLogDate: WF.t('未记日期'),
    valueAfter: pre('变更后价值：{0}'), exchange: pre('兑换对象/比价：{0}'), note: pre('说明：{0}'), aliases: pre('别名：{0}'),
    lexicon: WF.t('📖 词表（'), growth: WF.t('🌱 成长日志（'), secrets: WF.t('🤫 伏笔 / 机密（'), rels: WF.t('🕸️ 关系（'), maps: WF.t('🗺️ 地图（'),
    untitled: WF.t('未命名'), updated: pre('更新于 {0}'), world: WF.t('世界'),
    summary: WF.t('📖 {0} 条目 · 🕸️ {1} 关系 · 🗺️ {2} 地图', p.entries.length, p.edges.length, p.maps.length),
    footer: WF.t('由 世界锻造 WorldForge 导出 · 本页为只读分享，数据全部内嵌于文件'), theme: WF.t('切换深浅色'),
    search: WF.t('🔍 搜索条目…'), empty: WF.t('左侧选择一个条目开始浏览'), noMatch: WF.t('没有匹配的条目'),
    markers: WF.t('标记'), linked: WF.t('关联条目'), fields: fieldNames
  };
}

WF.exportWorldHtml = async function (worldId) {
  const wid = worldId || WF.app.worldId;
  if (!wid) { WF.toast('请先选择一个世界', 'warn'); return; }
  WF.progress.show('正在打包世界…');
  resetCoverBudget();
  const p = await WF.app.packWorld(wid);
  if (!p) { WF.progress.hide(); return; }
  const events = WF.wiki.eventIndex(p.entries);
  const custom = (p.meta || []).find(function (m) { return m.key === 'customTypes_' + wid; });
  const builtInTypes = Object.keys(WF.TYPES).map(function (name) {
    return { name: name, icon: WF.TYPES[name].icon, color: WF.TYPES[name].color, en: WF.t(name) };
  });
  const customTypes = (custom && Array.isArray(custom.value) ? custom.value : []).filter(Boolean);
  const data = {
    world: p.world,
    /* 分享页是独立文件，打开时不再经过界面翻译：导出时把界面文字按当前语言写进去 */
    labels: shareLabels(p),
    locale: WF.locale(),
    types: builtInTypes.concat(customTypes.map(function (type) {
      return { name: type.name, icon: type.icon, color: type.color, en: type.name };
    })),
    entries: p.entries.map(function (e) {
      const history = WF.wiki.currencyHistory(e, events);
      const item = { id: e.id, name: e.name, type: e.type || '其他', tags: e.tags || [], fields: e.fields || {}, body: e.body || '', cover: coverBudget(e.cover), favorite: !!e.favorite, updatedAt: e.updatedAt,
        aliases: Array.isArray(e.aliases) ? e.aliases : [],
        lexicon: Array.isArray(e.lexicon) ? e.lexicon : [],
        growthLog: Array.isArray(e.growthLog) ? e.growthLog : [],
        secrets: Array.isArray(e.secrets) ? e.secrets.map(function (s) { return { id: s.id, title: s.title, body: s.body }; }) : [],
        gallery: (Array.isArray(e.gallery) ? e.gallery : []).slice(0, 6).map(function (g) { return coverBudget(g); }).filter(Boolean)
      };
      if (history.length) {
        item.latestCurrencyValue = WF.wiki.latestCurrencyValue(e, history);
        item.currencyHistory = history.map(function (row) {
          return { eventId: row.event && row.event.id, date: row.date, value: row.record.value, exchange: row.record.exchange, note: row.record.note };
        });
      }
      return item;
    }),
    maps: (p.maps || []).map(function (m) {
      return { id: m.id, name: m.name, image: m.image || '', w: m.w, h: m.h, markers: (m.markers || []).map(function (mk) { return { name: mk.name, icon: mk.icon, x: mk.x, y: mk.y, entryId: mk.entryId || null }; }) };
    }),
    edges: (p.edges || []).map(function (x) { return { fromId: x.fromId, toId: x.toId, label: x.label || '关联' }; })
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const html = viewerHtml(json, data.labels.page);
  WF.progress.hide(300);
  WF.download(WF.t('{0}-分享页.html', p.world ? p.world.name : WF.t('世界')), html, 'text/html');
  WF.toast('分享页已导出——发给朋友双击就能看', 'ok');
};

function viewerHtml(json, page) {
  const htmlEsc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  page = page || { lang: 'zh-CN', title: '世界分享页' };
  return '<!DOCTYPE html>\n<html lang="' + htmlEsc(page.lang) + '">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<title>' + htmlEsc(page.title) + '</title>\n<style>\n' + VIEWER_CSS + '</style>\n<style>body.light{filter:invert(1) hue-rotate(180deg)}body.light img,body.light svg{filter:invert(1) hue-rotate(180deg)}.tbtn{background:none;border:1px solid currentColor;border-radius:6px;padding:2px 8px;cursor:pointer;color:inherit;font-size:12px;margin-right:8px}</style>\n</head>\n<body>\n' +
    '<div id="app"></div>\n<script>\nvar DATA = ' + json + ';\n' + VIEWER_JS + '\n</script>\n</body>\n</html>';
}

var VIEWER_CSS = [
  '*{box-sizing:border-box;margin:0;padding:0}',
  'body{font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;background:#12131a;color:#e7ecf7;min-height:100vh}',
  'a{color:#8f83ff}',
  '.wrap{display:flex;min-height:100vh}',
  '.side{width:300px;flex:none;background:#191b24;border-right:1px solid #2a2d3a;display:flex;flex-direction:column;height:100vh;position:sticky;top:0}',
  '.brand{padding:16px;border-bottom:1px solid #2a2d3a}',
  '.brand h1{font-size:17px}',
  '.brand p{font-size:12px;color:#8b90a5;margin-top:4px;line-height:1.5}',
  '.search{margin:10px 12px 4px}',
  '.search input{width:100%;padding:8px 10px;border-radius:8px;border:1px solid #2a2d3a;background:#12131a;color:#e7ecf7;font-size:13px}',
  '.elist{flex:1;overflow-y:auto;padding:8px 8px 20px}',
  '.egroup{font-size:11px;color:#8b90a5;padding:10px 8px 4px;letter-spacing:1px}',
  '.eitem{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:8px;cursor:pointer;font-size:13.5px}',
  '.eitem:hover{background:#22242f}',
  '.eitem.on{background:#7c6cff;color:#fff}',
  '.eitem .dot{width:8px;height:8px;border-radius:50%;flex:none}',
  '.eitem span.nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.main{flex:1;padding:28px 34px 60px;max-width:860px}',
  '.cover{width:100%;max-height:340px;object-fit:cover;border-radius:12px;margin-bottom:18px;border:1px solid #2a2d3a}',
  '.ttl{font-size:26px;font-weight:700;display:flex;align-items:center;gap:12px;flex-wrap:wrap}',
  '.badge{font-size:12px;padding:3px 10px;border-radius:20px;color:#fff}',
  '.tags{margin:12px 0}',
  '.tag{display:inline-block;font-size:12px;background:#22242f;border-radius:6px;padding:3px 9px;margin:0 6px 6px 0;color:#a8adc4}',
  '.ftable{width:100%;border-collapse:collapse;margin:14px 0;font-size:13.5px}',
  '.ftable td{border:1px solid #2a2d3a;padding:7px 11px}',
  '.ftable td:first-child{color:#8b90a5;width:120px}',
  '.prose{line-height:1.85;font-size:15px;margin-top:14px;word-break:break-word}',
  '.prose h1,.prose h2,.prose h3{margin:20px 0 10px}',
  '.prose h1{font-size:21px}.prose h2{font-size:18px}.prose h3{font-size:16px}',
  '.prose p{margin:9px 0}',
  '.prose ul,.prose ol{margin:9px 0 9px 22px}',
  '.prose blockquote{border-left:3px solid #7c6cff;padding-left:12px;color:#a8adc4;margin:10px 0}',
  '.prose code{background:#22242f;border-radius:4px;padding:1px 6px;font-size:13px}',
  '.wikilink{color:#8f83ff;cursor:pointer;border-bottom:1px dashed #7c6cff55}',
  '.wikilink.none{color:#8b90a5;border-bottom-style:dotted;cursor:default}',
  'button.wikilink{background:none;border:0;border-bottom:1px dashed #7c6cff55;padding:0;font:inherit}',
  '.currency-history{line-height:1.6;font-size:14px;overflow-wrap:anywhere}',
  '.currency-history li{margin:8px 0 8px 22px}',
  '.currency-note{white-space:pre-wrap}',
  '.sec{margin-top:30px;font-size:16px;font-weight:700;padding-bottom:6px;border-bottom:1px solid #2a2d3a}',
  '.rel{display:flex;align-items:center;gap:10px;padding:7px 0;font-size:14px}',
  '.rel .lb{font-size:11px;background:#22242f;border-radius:5px;padding:2px 8px;color:#a8adc4;flex:none}',
  '.empty{padding:110px 30px;text-align:center;color:#8b90a5}',
  '.mapsel{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}',
  '.mapsel .chip{font-size:13px;padding:6px 14px;border-radius:8px;border:1px solid #2a2d3a;background:#191b24;cursor:pointer}',
  '.mapsel .chip.on{background:#7c6cff;border-color:#7c6cff;color:#fff}',
  '.mapimg{width:100%;border-radius:12px;border:1px solid #2a2d3a}',
  '.mktbl{width:100%;border-collapse:collapse;margin-top:14px;font-size:13.5px}',
  '.mktbl td{border:1px solid #2a2d3a;padding:7px 11px}',
  '.footer{margin-top:60px;text-align:center;color:#565b70;font-size:12px}',
  '.gal{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}',
  '.galimg{width:96px;height:96px;object-fit:cover;border-radius:8px;border:1px solid #2a2d3a}',
  '.grow{font-size:13px;margin:6px 0;color:#c9d0e4}',
  '.secret{border:1px solid rgba(124,108,255,.45);border-radius:8px;padding:8px 12px;margin:8px 0;cursor:pointer}',
  '.secret-t{font-weight:700;font-size:13px;color:#b9aeff}',
  '.secret-b{filter:blur(9px);user-select:none;transition:filter .2s;margin-top:4px;font-size:13px}',
  '.secret.open .secret-b{filter:none}',
  '@media(max-width:760px){.wrap{flex-direction:column}.side{width:100%;height:auto;position:static}.elist{max-height:40vh}}'
].join('\n');

var VIEWER_JS = [
  '(function () {',
  '  var L = DATA.labels, LOC = DATA.locale || "zh-CN";',
  '  var TYPES = Object.create(null);',
  '  DATA.types.forEach(function (t) { TYPES[t.name] = [esc(t.icon || "📌"), /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : "#94a3b8", esc(t.en || t.name)]; });',
  '  function tp(t) { return TYPES[t] || ["📌", "#94a3b8", esc(t || TYPES["其他"][2])]; }',
  '  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"\']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", \'"\': "&quot;", "\'": "&#39;" }[c]; }); }',
  '  var byId = Object.create(null), byName = Object.create(null);',
  '  DATA.entries.forEach(function (e) { byId[e.id] = e; byName[e.name] = e; });',
  '  var relsOf = Object.create(null);',
  '  DATA.edges.forEach(function (x) {',
  '    (relsOf[x.fromId] = relsOf[x.fromId] || []).push({ other: x.toId, label: x.label });',
  '    (relsOf[x.toId] = relsOf[x.toId] || []).push({ other: x.fromId, label: x.label });',
  '  });',
  '  var sel = DATA.entries[0] ? DATA.entries[0].id : null;',
  '  /* ---------- 迷你 Markdown：标题/加粗/斜体/列表/引用/行内代码/[[双链]]/URL ---------- */',
  '  function inlineMd(s) {',
  '    s = esc(s);',
  '    s = s.replace(/\\[\\[\\s*([^\\]|]+?)\\s*\\]\\]/g, function (m, nm) {',
  '      const hit = byName[nm];',
  '      return hit ? \'<span class="wikilink" data-goto="\' + esc(hit.id) + \'">\' + esc(nm) + \'</span>\' : \'<span class="wikilink none">\' + esc(nm) + \'</span>\';',
  '    });',
  '    s = s.replace(/\\*\\*([^*]+)\\*\\*/g, "<b>$1</b>");',
  '    s = s.replace(/(^|[^*])\\*([^*\\n]+)\\*(?![*])/g, "$1<i>$2</i>");',
  '    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");',
  '    s = s.replace(/(https?:\\/\\/[^\\s<)]+)/g, \'<a href="$1" target="_blank" rel="noopener">$1</a>\');',
  '    return s;',
  '  }',
  '  function md(s) {',
  '    var out = [], inList = false, inQuote = false;',
  '    String(s || "").split(/\\n/).forEach(function (ln) {',
  '      var line = ln;',
  '      if (/^\\s*#{1,6}\\s/.test(line)) {',
  '        if (inList) { out.push("</ul>"); inList = false; }',
  '        if (inQuote) { out.push("</blockquote>"); inQuote = false; }',
  '        var lv = line.match(/^\\s*(#{1,6})\\s/)[1].length;',
  '        out.push("<h" + Math.min(lv, 3) + ">" + inlineMd(line.replace(/^\\s*#{1,6}\\s/, "")) + "</h" + Math.min(lv, 3) + ">");',
  '        return;',
  '      }',
  '      if (/^\\s*[-*+]\\s/.test(line)) {',
  '        if (inQuote) { out.push("</blockquote>"); inQuote = false; }',
  '        if (!inList) { out.push("<ul>"); inList = true; }',
  '        out.push("<li>" + inlineMd(line.replace(/^\\s*[-*+]\\s/, "")) + "</li>"); return;',
  '      }',
  '      if (/^\\s*>\\s?/.test(line)) {',
  '        if (inList) { out.push("</ul>"); inList = false; }',
  '        if (!inQuote) { out.push("<blockquote>"); inQuote = true; }',
  '        out.push(inlineMd(line.replace(/^\\s*>\\s?/, ""))); return;',
  '      }',
  '      if (inList) { out.push("</ul>"); inList = false; }',
  '      if (inQuote) { out.push("</blockquote>"); inQuote = false; }',
  '      if (line.trim() === "") return;',
  '      if (/^\\s*---+\\s*$/.test(line)) { out.push("<hr>"); return; }',
  '      out.push("<p>" + inlineMd(line) + "</p>");',
  '    });',
  '    if (inList) out.push("</ul>");',
  '    if (inQuote) out.push("</blockquote>");',
  '    return out.join("");',
  '  }',
  '  function fmtDate(ts) { try { return new Date(ts).toLocaleDateString(LOC); } catch (e) { return ""; } }',
  '  /* ---------- 渲染 ---------- */',
  '  var searchIndex = new Map(DATA.entries.map(function (e) {',
  '    var fields = Object.keys(e.fields).map(function (key) { return key + " " + e.fields[key]; });',
  '    var history = (e.currencyHistory || []).map(function (row) {',
  '      var event = row.eventId == null ? null : byId[row.eventId];',
  '      return [row.date, event && event.name, row.value, row.exchange, row.note].join(" ");',
  '    });',
  '    if (history.length) history.unshift(L.searchKeys);',
  '    return [e.id, [e.name, e.tags.join(" "), e.body].concat(fields, history).join(" ").toLowerCase()];',
  '  }));',
  '  function renderList(q) {',
  '    var groups = Object.create(null);',
  '    DATA.entries.forEach(function (e) {',
  '      if (q && !searchIndex.get(e.id).includes(q)) return;',
  '      (groups[e.type] = groups[e.type] || []).push(e);',
  '    });',
  '    var html = "";',
  '    Object.keys(groups).sort(function (a, b) { return groups[b].length - groups[a].length; }).forEach(function (t) {',
  '      html += \'<div class="egroup">\' + tp(t)[0] + " " + tp(t)[2] + " · " + groups[t].length + "</div>";',
  '      groups[t].forEach(function (e) {',
  '        html += \'<div class="eitem\' + (e.id === sel ? " on" : "") + \'" data-open="\' + esc(e.id) + \'"><span class="dot" style="background:\' + tp(e.type)[1] + \'"></span><span class="nm">\' + esc(e.name) + "</span></div>";',
  '      });',
  '    });',
  '    return html || \'<div class="egroup">\' + esc(L.noMatch) + "</div>";',
  '  }',
  '  function renderCurrencyHistory(e) {',
  '    if (!(e.currencyHistory || []).length) return "";',
  '    var html = \'<section class="currency-history"><h2 class="sec">\' + esc(L.currencyHistory) + "</h2>";',
  '    if (e.latestCurrencyValue) html += "<p>" + esc(L.currentValue) + "<strong>" + esc(e.latestCurrencyValue) + "</strong></p>";',
  '    return html + "<ul>" + e.currencyHistory.map(function (row) {',
  '      var event = row.eventId == null ? null : byId[row.eventId];',
  '      var eventLink = event ? \'<button type="button" class="wikilink" data-goto="\' + esc(event.id) + \'">\' + esc(event.name) + "</button>" : esc(L.noEvent);',
  '      return "<li>" + esc(row.date || L.noDate) + " · " + eventLink + " · <strong>" + esc(L.valueAfter) + esc(row.value) + "</strong>" +',
  '        (row.exchange ? "<div>" + esc(L.exchange) + esc(row.exchange) + "</div>" : "") +',
  '        (row.note ? \'<div class="currency-note">\' + esc(L.note) + esc(row.note) + "</div>" : "") + "</li>";',
  '    }).join("") + "</ul></section>";',
  '  }',
  '  function renderDetail() {',
  '    var e = byId[sel];',
  '    if (!e) return \'<div class="empty"><p>\' + esc(L.empty) + "</p></div>";',
  '    var t = tp(e.type), html = "";',
  '    if (e.cover) html += \'<img class="cover" src="\' + e.cover + \'" alt="">\';',
  '    html += \'<div class="ttl">\' + esc(e.name) + \'<span class="badge" style="background:\' + t[1] + \'">\' + t[0] + " " + t[2] + "</span>" + (e.favorite ? "⭐" : "") + "</div>";',
  '    if ((e.tags || []).length) html += \'<div class="tags">\' + e.tags.map(function (tg) { return \'<span class="tag"># \' + esc(tg) + "</span>"; }).join("") + "</div>";',
  '    if (Array.isArray(e.aliases) && e.aliases.length) html += "<p>" + esc(L.aliases) + e.aliases.map(esc).join(" / ") + "</p>";',
  '    var fk = Object.keys(e.fields).filter(function (key) {',
  '      return e.type !== "货币" || key !== "当前价值" || String(e.fields[key] == null ? "" : e.fields[key]).trim();',
  '    });',
  '    if (fk.length) {',
  '      html += \'<table class="ftable">\';',
  '      var names = Object.prototype.hasOwnProperty.call(L.fields, e.type) ? L.fields[e.type] : null;',
  '      fk.forEach(function (k) { html += "<tr><td>" + esc(names && Object.prototype.hasOwnProperty.call(names, k) ? names[k] : k) + "</td><td>" + esc(e.fields[k]) + "</td></tr>"; });',
  '      html += "</table>";',
  '    }',
  '    if ((e.gallery || []).length) html += \'<div class="gal">\' + e.gallery.map(function (g) { return \'<img class="galimg" src="\' + g + \'" loading="lazy" alt="">\'; }).join("") + "</div>";',
  '    html += renderCurrencyHistory(e);',
  '    if ((e.lexicon || []).length) {',
  '      html += \'<div class="sec">\' + esc(L.lexicon) + e.lexicon.length + ")</div><table class=\\"ftable\\">" + e.lexicon.map(function (l) {',
  '        return "<tr><td>" + esc(l.word) + "</td><td>" + esc(l.meaning || "") + (l.note ? \'<div style="color:#8b90a5;font-size:12px">\' + esc(l.note) + "</div>" : "") + "</td></tr>";',
  '      }).join("") + "</table>";',
  '    }',
  '    if ((e.growthLog || []).length) {',
  '      html += \'<div class="sec">\' + esc(L.growth) + e.growthLog.length + ")</div>";',
  '      e.growthLog.slice().sort(function (a, b) { return String(a.date || "").localeCompare(String(b.date || ""), LOC, { numeric: true }); }).forEach(function (g) {',
  '        html += \'<div class="grow"><b>\' + esc(g.date || L.noLogDate) + "</b> — " + esc(String(g.text || "").replace(/\\s+/g, " ").slice(0, 200)) + "</div>";',
  '      });',
  '    }',
  '    if ((e.secrets || []).length) {',
  '      html += \'<div class="sec">\' + esc(L.secrets) + e.secrets.length + ")</div>";',
  '      e.secrets.forEach(function (s) {',
  '        html += \'<div class="secret"><div class="secret-t">\' + esc(s.title || L.untitled) + \'</div><div class="secret-b">\' + md(s.body || "") + "</div></div>";',
  '      });',
  '    }',
  '    html += \'<div class="prose">\' + md(e.body) + "</div>";',
  '    var rels = relsOf[e.id] || [];',
  '    if (rels.length) {',
  '      html += \'<div class="sec">\' + esc(L.rels) + rels.length + ")</div>";',
  '      rels.forEach(function (r) {',
  '        var o = byId[r.other];',
  '        if (o) html += \'<div class="rel"><span class="lb">\' + esc(r.label) + \'</span><span class="wikilink" data-goto="\' + o.id + \'">\' + tp(o.type)[0] + " " + tp(o.type)[2] + " " + esc(o.name) + "</span></div>";',
  '      });',
  '    }',
  '    html += \'<div class="eitem" style="display:inline-flex;margin-top:26px;color:#565b70;font-size:12px;background:none;cursor:default">\' + esc(L.updated) + fmtDate(e.updatedAt) + "</div>";',
  '    return html;',
  '  }',
  '  function renderMaps() {',
  '    if (!DATA.maps.length) return "";',
  '    var html = \'<div class="sec">\' + esc(L.maps) + DATA.maps.length + ")</div>";',
  '    DATA.maps.forEach(function (m, i) {',
  '      html += \'<div style="margin-top:18px"><div style="font-weight:700;margin-bottom:8px">\' + esc(m.name) + "</div>";',
  '      if (m.image) html += \'<img class="mapimg" src="\' + m.image + \'" alt="\' + esc(m.name) + \'">\';',
  '      if ((m.markers || []).length) {',
  '        html += \'<table class="mktbl"><tr><td style="color:#8b90a5">\' + esc(L.markers) + \'</td><td style="color:#8b90a5">\' + esc(L.linked) + "</td></tr>";',
  '        m.markers.forEach(function (mk) {',
  '          var en = mk.entryId ? byId[mk.entryId] : null;',
  '          html += "<tr><td>" + (mk.icon || "📍") + " " + esc(mk.name) + "</td><td>" + (en ? \'<span class="wikilink" data-goto="\' + en.id + \'">\' + esc(en.name) + "</span>" : "—") + "</td></tr>";',
  '        });',
  '        html += "</table>";',
  '      }',
  '      html += "</div>";',
  '    });',
  '    return html;',
  '  }',
  '  function render() {',
  '    var app = document.getElementById("app");',
  '    app.innerHTML =',
  '      \'<div class="wrap"><div class="side"><div class="brand"><h1><span class="he-e">🌍 </span>\' + esc(DATA.world ? DATA.world.name : L.world) + \'</h1><p>\' + esc(DATA.world && DATA.world.desc || "") + "</p>" +',
  '      \'<p style="margin-top:6px">\' + esc(L.summary) + "</p></div>" +',
  '      \'<div class="search"><input id="q" placeholder="\' + esc(L.search) + \'"></div><div class="elist" id="elist">\' + renderList("") + \'</div></div><div class="main" id="main">\' + renderDetail() + renderMaps() +',
  '      \'<div class="footer">\' + esc(L.footer) + \' <button class="tbtn" data-tg="1" title="\' + esc(L.theme) + \'">🌓</button></div></div></div>\';',
  '    var q = document.getElementById("q");',
  '    q.addEventListener("input", function () { document.getElementById("elist").innerHTML = renderList(q.value.trim().toLowerCase()); });',
  '  }',
  '  document.addEventListener("click", function (ev) {',
  '    var tg = ev.target.closest("[data-tg]");',
  '    if (tg) { document.body.classList.toggle("light"); return; }',
  '    var sp = ev.target.closest(".secret");',
  '    if (sp) { sp.classList.toggle("open"); return; }',
  '    var open = ev.target.closest("[data-open]");',
  '    if (open) { sel = open.getAttribute("data-open"); render(); return; }',
  '    var go = ev.target.closest("[data-goto]");',
  '    if (go) { sel = go.getAttribute("data-goto"); render(); window.scrollTo(0, 0); }',
  '  });',
  '  render();',
  '})();'
].join('\n');
