/* ============ 世界锻造 · EPUB 导出（对标 vvd 的电子书导出，本地免费实现） ============
   零依赖手写 ZIP 内核（stored 无压缩 + CRC32），生成 EPUB 3 最小结构：
   mimetype → META-INF/container.xml → OEBPS/{content.opf, nav.xhtml, 章节 xhtml}
   章节：世界概览 + 按类型分章的条目文稿（Markdown 转简单 XHTML）。 ============ */
(function () {
  /* ---------- CRC32 ---------- */
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /* ---------- ZIP 写入器（stored） ---------- */
  function strBytes(s) {
    /* UTF-8 编码 */
    return new TextEncoder().encode(s);
  }
  function makeZip(files) {
    /* files: [{name, data:Uint8Array}] → Blob */
    const chunks = [];
    const central = [];
    let offset = 0;
    const dosTime = 0, dosDate = 0x21; /* 1980-01-01，EPUB 不关心时间戳 */
    files.forEach(function (f) {
      const nameB = strBytes(f.name);
      const crc = crc32(f.data);
      const local = new Uint8Array(30 + nameB.length);
      const dv = new DataView(local.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);          /* version needed */
      dv.setUint16(6, 0x0800, true);      /* UTF-8 文件名标志 */
      dv.setUint16(8, 0, true);           /* method: stored */
      dv.setUint16(10, dosTime, true);
      dv.setUint16(12, dosDate, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, f.data.length, true);
      dv.setUint32(22, f.data.length, true);
      dv.setUint16(26, nameB.length, true);
      dv.setUint16(28, 0, true);
      local.set(nameB, 30);
      chunks.push(local, f.data);
      central.push({ nameB: nameB, crc: crc, size: f.data.length, offset: offset });
      offset += local.length + f.data.length;
    });
    const centralStart = offset;
    let centralSize = 0;
    central.forEach(function (c) {
      const rec = new Uint8Array(46 + c.nameB.length);
      const dv = new DataView(rec.buffer);
      dv.setUint32(0, 0x02014b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 20, true);
      dv.setUint16(8, 0x0800, true);
      dv.setUint16(10, 0, true);
      dv.setUint16(12, dosTime, true);
      dv.setUint16(14, dosDate, true);
      dv.setUint32(16, c.crc, true);
      dv.setUint32(20, c.size, true);
      dv.setUint32(24, c.size, true);
      dv.setUint16(28, c.nameB.length, true);
      dv.setUint32(42, c.offset, true);
      rec.set(c.nameB, 46);
      chunks.push(rec);
      centralSize += rec.length;
    });
    const end = new Uint8Array(22);
    const dv2 = new DataView(end.buffer);
    dv2.setUint32(0, 0x06054b50, true);
    dv2.setUint16(8, central.length, true);
    dv2.setUint16(10, central.length, true);
    dv2.setUint32(12, centralSize, true);
    dv2.setUint32(16, centralStart, true);
    chunks.push(end);
    return new Blob(chunks, { type: 'application/epub+zip' });
  }

  /* ---------- Markdown → 简单 XHTML ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function inline(s) {
    s = esc(s);
    s = s.replace(/\[\[\s*([^\]|]+?)\s*\]\]/g, '<em>$1</em>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?![*])/g, '$1<i>$2</i>');
    return s;
  }
  function md2xhtml(md) {
    const out = [];
    let inList = false;
    String(md || '').split(/\n/).forEach(function (line) {
      if (/^\s*#{1,6}\s/.test(line)) {
        if (inList) { out.push('</ul>'); inList = false; }
        const lv = Math.min(line.match(/^\s*(#{1,6})\s/)[1].length + 1, 5);
        out.push('<h' + lv + '>' + inline(line.replace(/^\s*#{1,6}\s/, '')) + '</h' + lv + '>');
        return;
      }
      if (/^\s*[-*+]\s/.test(line)) {
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push('<li>' + inline(line.replace(/^\s*[-*+]\s/, '')) + '</li>');
        return;
      }
      if (inList) { out.push('</ul>'); inList = false; }
      if (line.trim() === '') return;
      if (/^\s*---+\s*$/.test(line)) { out.push('<hr/>'); return; }
      out.push('<p>' + inline(line) + '</p>');
    });
    if (inList) out.push('</ul>');
    return out.join('\n');
  }

  /* ---------- 世界 → EPUB ---------- */
  WF.exportWorldEpub = async function () {
    const wid = WF.app.worldId;
    if (!wid) { WF.toast('请先选择世界', 'warn'); return; }
    WF.progress.show('正在排版电子书…');
    const pk = await WF.app.packWorld(wid);
    if (!pk) { WF.progress.hide(); return; }
    const w = pk.world;
    const LOC = WF.locale(), LANG = WF.lang === 'zh' ? 'zh-CN' : 'en';
    const types = ['角色', '地点', '阵营', '物品', '事件', '其他'];
    const groups = {};
    pk.entries.forEach(function (e) {
      const k = types.indexOf(e.type) === -1 ? (WF.typeIcon(e.type) ? e.type : '其他') : e.type;
      (groups[k] = groups[k] || []).push(e);
    });
    const typeOrder = types.concat(Object.keys(groups).filter(function (t) { return types.indexOf(t) === -1; }));

    const files = [];
    const chapters = [];   /* {id, title} */
    function addXhtml(id, title, bodyHtml) {
      files.push({
        name: 'OEBPS/' + id + '.xhtml',
        data: strBytes('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="' + LANG + '"><head><meta charset="utf-8"/><title>' + esc(title) + '</title>' +
          '<style>body{font-family:serif;line-height:1.8;margin:1em}h1{font-size:1.5em}h2{font-size:1.25em;border-bottom:1px solid #999}h3{font-size:1.1em}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 8px}blockquote{border-left:3px solid #888;margin-left:0;padding-left:10px;color:#555}</style></head><body>' + bodyHtml + '</body></html>')
      });
      chapters.push({ id: id, title: title });
    }

    /* 封面章节：世界概览 */
    let coverHtml = '<h1>' + esc(w.name) + '</h1>';
    if (w.desc) coverHtml += '<p><em>' + esc(w.desc) + '</em></p>';
    coverHtml += '<p>' + esc(WF.t('📖 {0} 条目 · 🕸️ {1} 关系 · 🗺️ {2} 地图', pk.entries.length, pk.edges.length, pk.maps.length)) + '</p>';
    coverHtml += '<p style="color:#777">' + esc(WF.t('导出于 {0} · 世界锻造 WorldForge', WF.fmtDate(Date.now()))) + '</p>';
    addXhtml('cover', WF.t('{0} · 概览', w.name), coverHtml);

    /* 大纲章节 */
    try {
      const olData = await WF.db.metaGet('storyOutline_' + wid);
      if (olData && (olData.volumes || []).length) {
        let oh = '<h1><span class="he-e">📜 </span>' + esc(WF.t('故事大纲')) + '</h1>';
        if (olData.synopsis) oh += '<p><em>' + esc(olData.synopsis) + '</em></p>';
        (olData.volumes || []).forEach(function (vol, vi) {
          oh += '<h2>' + esc(WF.t('卷 {0}：{1}', vi + 1, vol.title || WF.t('（未命名卷）'))) + '</h2>';
          (vol.chapters || []).forEach(function (c, ci) {
            oh += '<h3>' + (vi + 1) + '.' + (ci + 1) + ' ' + esc(c.title || WF.t('（未命名章）')) + ' [' + esc(WF.t(c.status || '计划中')) + ']</h3>';
            if (c.outline) oh += '<p><b>' + esc(WF.t('细纲：')) + '</b>' + esc(c.outline) + '</p>';
            if (c.content) oh += md2xhtml(c.content);
          });
        });
        addXhtml('outline', WF.t('故事大纲'), oh);
      }
    } catch (e) { /* 大纲缺失不阻塞 */ }

    /* 条目：按类型分章 */
    typeOrder.forEach(function (tp) {
      const list = groups[tp];
      if (!list || !list.length) return;
      const t = { icon: WF.typeIcon ? WF.typeIcon(tp) : '🏷️' };
      let h = '<h1>' + t.icon + ' ' + esc(WF.typeLabel(tp)) + esc(WF.t('（{0}）', list.length)) + '</h1>';
      list.forEach(function (e) {
        h += '<h2>' + esc(e.name) + '</h2>';
        if ((e.tags || []).length) h += '<p><em>' + esc(WF.t('标签：{0}', e.tags.join(WF.t('、')))) + '</em></p>';
        const fk = Object.keys(e.fields || {});
        if (fk.length) {
          h += '<table>' + fk.map(function (k) { return '<tr><th>' + esc(WF.fieldLabel(e.type, k)) + '</th><td>' + esc(e.fields[k]) + '</td></tr>'; }).join('') + '</table>';
        }
        h += md2xhtml(e.body);
        /* 新附件：词表 / 成长日志（v1.0.73） */
        if (Array.isArray(e.lexicon) && e.lexicon.length) {
          h += '<h3>' + esc(WF.t('📖 词表')) + '</h3><table>' + e.lexicon.map(function (l) { return '<tr><th>' + esc(l.word) + '</th><td>' + esc(l.meaning || '') + (l.note ? '<br/><small>' + esc(l.note) + '</small>' : '') + '</td></tr>'; }).join('') + '</table>';
        }
        if (Array.isArray(e.growthLog) && e.growthLog.length) {
          h += '<h3>' + esc(WF.t('🌱 成长日志')) + '</h3><ul>' + e.growthLog.slice().sort(function (a, b) { return String(a.date || '').localeCompare(String(b.date || ''), LOC, { numeric: true }); }).map(function (g) { return '<li><b>' + esc(g.date || WF.t('未记日期')) + '</b> — ' + esc(String(g.text || '').replace(/\s+/g, ' ').slice(0, 200)) + '</li>'; }).join('') + '</ul>';
        }
      });
      addXhtml('type-' + types.indexOf(tp) + '-' + String(tp).length + String(tp).charCodeAt(0), t.icon + ' ' + WF.typeLabel(tp), h);
    });

    /* 关系章节 */
    if (pk.edges.length) {
      const nameOf = {};
      pk.entries.forEach(function (e) { nameOf[e.id] = e.name; });
      let rh = '<h1><span class="he-e">🔗 </span>' + esc(WF.t('关系')) + esc(WF.t('（{0}）', pk.edges.length)) + '</h1><ul>';
      pk.edges.forEach(function (x) {
        rh += '<li>' + esc(nameOf[x.fromId] || x.fromId) + ' ——<b>' + esc(x.label || WF.t('关联')) + '</b>—— ' + esc(nameOf[x.toId] || x.toId) + '</li>';
      });
      rh += '</ul>';
      addXhtml('relations', WF.t('关系'), rh);
    }

    /* ---- EPUB 骨架 ---- */
    files.push({ name: 'mimetype', data: strBytes('application/epub+zip') });
    files.push({
      name: 'META-INF/container.xml',
      data: strBytes('<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    });
    const opfItems = chapters.map(function (c) {
      return '<item id="' + c.id + '" href="' + c.id + '.xhtml" media-type="application/xhtml+xml"/>';
    }).join('\n');
    const opfRefs = chapters.map(function (c) {
      return '<itemref idref="' + c.id + '"/>';
    }).join('\n');
    files.push({
      name: 'OEBPS/content.opf',
      data: strBytes('<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' +
        '<dc:identifier id="bookid">urn:uuid:worldforge-' + wid + '</dc:identifier>' +
        '<dc:title>' + esc(w.name) + '</dc:title>' +
        '<dc:language>' + LANG + '</dc:language>' +
        '<dc:creator>' + esc(WF.t('世界锻造 WorldForge')) + '</dc:creator>' +
        '<meta property="dcterms:modified">' + new Date().toISOString().replace(/\.\d+Z$/, 'Z') + '</meta>' +
        '</metadata><manifest>' + opfItems + '</manifest><spine>' + opfRefs + '</spine></package>')
    });
    const navLis = chapters.map(function (c) {
      return '<li><a href="' + c.id + '.xhtml">' + esc(c.title) + '</a></li>';
    }).join('');
    files.push({
      name: 'OEBPS/nav.xhtml',
      data: strBytes('<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><meta charset="utf-8"/><title>' + esc(WF.t('目录')) + '</title></head><body><nav epub:type="toc" id="toc"><h1>' + esc(WF.t('目录')) + '</h1><ol>' + navLis + '</ol></nav></body></html>')
    });

    /* mimetype 必须是 ZIP 第一个文件且不压缩（stored 已满足） */
    const ordered = [files.find(function (f) { return f.name === 'mimetype'; })].concat(files.filter(function (f) { return f.name !== 'mimetype'; }));
    const blob = makeZip(ordered);
    await WF.download(WF.t('{0}-{1}.epub', w ? w.name : WF.t('世界'), new Date().toISOString().slice(0, 10)), blob);
    WF.progress.hide(300);
    WF.toast('EPUB 已导出——可在阅读器 / 手机上阅读', 'ok');
  };

  WF.action('export-world-epub', async function () {
    if (WF.exportWorldEpub) await WF.exportWorldEpub();
  });
})();
