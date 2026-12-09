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
    return { name: name, icon: WF.TYPES[name].icon, color: WF.TYPES[name].color };
  });
  const data = {
    world: p.world,
    types: (custom && Array.isArray(custom.value) ? custom.value : []).filter(Boolean).map(function (type) {
      return { name: type.name, icon: type.icon, color: type.color };
    }).concat(builtInTypes),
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
  const html = viewerHtml(json);
  WF.progress.hide(300);
  WF.download((p.world ? p.world.name : '世界') + '-分享页.html', html, 'text/html');
  WF.toast('分享页已导出——发给朋友双击就能看', 'ok');
};

function viewerHtml(json) {
  return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<title>世界分享页</title>\n<style>\n' + VIEWER_CSS + '</style>\n<style>body.light{filter:invert(1) hue-rotate(180deg)}body.light img,body.light svg{filter:invert(1) hue-rotate(180deg)}.tbtn{background:none;border:1px solid currentColor;border-radius:6px;padding:2px 8px;cursor:pointer;color:inherit;font-size:12px;margin-right:8px}</style>\n</head>\n<body>\n' +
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
  '  var TYPES = Object.create(null);',
  '  DATA.types.forEach(function (t) { TYPES[t.name] = [esc(t.icon || "📌"), /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : "#94a3b8"]; });',
  '  function tp(t) { return TYPES[t] || TYPES["其他"]; }',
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
  '  function fmtDate(ts) { try { return new Date(ts).toLocaleDateString("zh-CN"); } catch (e) { return ""; } }',
  '  /* ---------- 渲染 ---------- */',
  '  var searchIndex = new Map(DATA.entries.map(function (e) {',
  '    var fields = Object.keys(e.fields).map(function (key) { return key + " " + e.fields[key]; });',
  '    var history = (e.currencyHistory || []).map(function (row) {',
  '      var event = row.eventId == null ? null : byId[row.eventId];',
  '      return [row.date, event && event.name, row.value, row.exchange, row.note].join(" ");',
  '    });',
  '    if (history.length) history.unshift("价值沿革 变更后价值 兑换对象/比价 触发事件 说明");',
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
  '      html += \'<div class="egroup">\' + tp(t)[0] + " " + esc(t) + " · " + groups[t].length + "</div>";',
  '      groups[t].forEach(function (e) {',
  '        html += \'<div class="eitem\' + (e.id === sel ? " on" : "") + \'" data-open="\' + esc(e.id) + \'"><span class="dot" style="background:\' + tp(e.type)[1] + \'"></span><span class="nm">\' + esc(e.name) + "</span></div>";',
  '      });',
  '    });',
  '    return html || \'<div class="egroup">没有匹配的条目</div>\';',
  '  }',
  '  function renderCurrencyHistory(e) {',
  '    if (!(e.currencyHistory || []).length) return "";',
  '    var html = \'<section class="currency-history"><h2 class="sec">价值沿革</h2>\';',
  '    if (e.latestCurrencyValue) html += "<p>当前价值（按事件日期）：<strong>" + esc(e.latestCurrencyValue) + "</strong></p>";',
  '    return html + "<ul>" + e.currencyHistory.map(function (row) {',
  '      var event = row.eventId == null ? null : byId[row.eventId];',
  '      var eventLink = event ? \'<button type="button" class="wikilink" data-goto="\' + esc(event.id) + \'">\' + esc(event.name) + "</button>" : "关联事件不可用";',
  '      return "<li>" + esc(row.date || "未定日期") + " · " + eventLink + " · <strong>变更后价值：" + esc(row.value) + "</strong>" +',
  '        (row.exchange ? "<div>兑换对象/比价：" + esc(row.exchange) + "</div>" : "") +',
  '        (row.note ? \'<div class="currency-note">说明：\' + esc(row.note) + "</div>" : "") + "</li>";',
  '    }).join("") + "</ul></section>";',
  '  }',
  '  function renderDetail() {',
  '    var e = byId[sel];',
  '    if (!e) return \'<div class="empty"><p>左侧选择一个条目开始浏览</p></div>\';',
  '    var t = tp(e.type), html = "";',
  '    if (e.cover) html += \'<img class="cover" src="\' + e.cover + \'" alt="">\';',
  '    html += \'<div class="ttl">\' + esc(e.name) + \'<span class="badge" style="background:\' + t[1] + \'">\' + t[0] + " " + esc(e.type) + "</span>" + (e.favorite ? "⭐" : "") + "</div>";',
  '    if ((e.tags || []).length) html += \'<div class="tags">\' + e.tags.map(function (tg) { return \'<span class="tag"># \' + esc(tg) + "</span>"; }).join("") + "</div>";',
  '    if (Array.isArray(e.aliases) && e.aliases.length) html += "<p>别名：" + e.aliases.map(esc).join(" / ") + "</p>";',
  '    var fk = Object.keys(e.fields).filter(function (key) {',
  '      return e.type !== "货币" || key !== "当前价值" || String(e.fields[key] == null ? "" : e.fields[key]).trim();',
  '    });',
  '    if (fk.length) {',
  '      html += \'<table class="ftable">\';',
  '      fk.forEach(function (k) { html += "<tr><td>" + esc(k) + "</td><td>" + esc(e.fields[k]) + "</td></tr>"; });',
  '      html += "</table>";',
  '    }',
  '    if ((e.gallery || []).length) html += \'<div class="gal">\' + e.gallery.map(function (g) { return \'<img class="galimg" src="\' + g + \'" loading="lazy" alt="">\'; }).join("") + "</div>";',
  '    html += renderCurrencyHistory(e);',
  '    if ((e.lexicon || []).length) {',
  '      html += \'<div class="sec">📖 词表（\' + e.lexicon.length + "）</div><table class=\\"ftable\\">" + e.lexicon.map(function (l) {',
  '        return "<tr><td>" + esc(l.word) + "</td><td>" + esc(l.meaning || "") + (l.note ? \'<div style="color:#8b90a5;font-size:12px">\' + esc(l.note) + "</div>" : "") + "</td></tr>";',
  '      }).join("") + "</table>";',
  '    }',
  '    if ((e.growthLog || []).length) {',
  '      html += \'<div class="sec">🌱 成长日志（\' + e.growthLog.length + "）</div>";',
  '      e.growthLog.slice().sort(function (a, b) { return String(a.date || "").localeCompare(String(b.date || ""), "zh", { numeric: true }); }).forEach(function (g) {',
  '        html += \'<div class="grow"><b>\' + esc(g.date || "未记日期") + "</b> — " + esc(String(g.text || "").replace(/\\s+/g, " ").slice(0, 200)) + "</div>";',
  '      });',
  '    }',
  '    if ((e.secrets || []).length) {',
  '      html += \'<div class="sec">🤫 伏笔 / 机密（\' + e.secrets.length + "）</div>";',
  '      e.secrets.forEach(function (s) {',
  '        html += \'<div class="secret"><div class="secret-t">\' + esc(s.title || "未命名") + \'</div><div class="secret-b">\' + md(s.body || "") + "</div></div>";',
  '      });',
  '    }',
  '    html += \'<div class="prose">\' + md(e.body) + "</div>";',
  '    var rels = relsOf[e.id] || [];',
  '    if (rels.length) {',
  '      html += \'<div class="sec">🕸️ 关系（\' + rels.length + "）</div>";',
  '      rels.forEach(function (r) {',
  '        var o = byId[r.other];',
  '        if (o) html += \'<div class="rel"><span class="lb">\' + esc(r.label) + \'</span><span class="wikilink" data-goto="\' + o.id + \'">\' + tp(o.type)[0] + " " + esc(o.name) + "</span></div>";',
  '      });',
  '    }',
  '    html += \'<div class="eitem" style="display:inline-flex;margin-top:26px;color:#565b70;font-size:12px;background:none;cursor:default">更新于 \' + fmtDate(e.updatedAt) + "</div>";',
  '    return html;',
  '  }',
  '  function renderMaps() {',
  '    if (!DATA.maps.length) return "";',
  '    var html = \'<div class="sec">🗺️ 地图（\' + DATA.maps.length + "）</div>";',
  '    DATA.maps.forEach(function (m, i) {',
  '      html += \'<div style="margin-top:18px"><div style="font-weight:700;margin-bottom:8px">\' + esc(m.name) + "</div>";',
  '      if (m.image) html += \'<img class="mapimg" src="\' + m.image + \'" alt="\' + esc(m.name) + \'">\';',
  '      if ((m.markers || []).length) {',
  '        html += \'<table class="mktbl"><tr><td style="color:#8b90a5">标记</td><td style="color:#8b90a5">关联条目</td></tr>\';',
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
  '      \'<div class="wrap"><div class="side"><div class="brand"><h1><span class="he-e">🌍 </span>\' + esc(DATA.world ? DATA.world.name : "世界") + \'</h1><p>\' + esc(DATA.world && DATA.world.desc || "") + "</p>" +',
  '      \'<p style="margin-top:6px">📖 \' + DATA.entries.length + " 条目 · 🕸️ " + DATA.edges.length + " 关系 · 🗺️ " + DATA.maps.length + " 地图</p></div>" +',
  '      \'<div class="search"><input id="q" placeholder="🔍 搜索条目…"></div><div class="elist" id="elist">\' + renderList("") + \'</div></div><div class="main" id="main">\' + renderDetail() + renderMaps() +',
  '      \'<div class="footer">由 世界锻造 WorldForge 导出 · 本页为只读分享，数据全部内嵌于文件 <button class="tbtn" data-tg="1" title="切换深浅色">🌓</button></div></div></div>\';',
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
