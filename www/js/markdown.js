/* ============ 世界锻造 · 轻量 Markdown 渲染（支持 [[双链]] / 图片 / 表格） ============ */
(function () {

  function inline(s) {
    /* 文档导入残留的字面 <br> 还原为换行；段落拼接也用 \n（此前 join('<br>') 会被
       esc 转义成可见文字，所有多行段落都显示字面 <br>） */
    s = String(s).replace(/<br\s*\/?>/gi, '\n');
    s = WF.esc(s);
    s = s.replace(/\n/g, '<br>');
    /* 图片（含 dataURL） */
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (m, alt, src) {
      if (/^(data:image\/|https?:\/\/|\.\/|\/)/.test(src)) return '<img src="' + src + '" alt="' + alt + '" loading="lazy">';
      return m;
    });
    /* 双链 */
    s = s.replace(/\[\[([^\]]+)\]\]/g, function (m, n) {
      const name = n.trim();
      return '<a href="javascript:void(0)" class="wikilink" data-target="' + name + '">' + name + '</a>';
    });
    /* 普通链接 */
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, t, u) {
      if (/^(https?:\/\/)/.test(u)) return '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>';
      return m;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    return s;
  }

  /* 提示块类型（对标 Obsidian callouts；secret 默认模糊、点击揭示，与伏笔体系联动） */
  const CALLOUTS = {
    note: { cls: 'note', icon: '📝', label: '笔记' },
    info: { cls: 'info', icon: 'ℹ️', label: '信息' },
    tip: { cls: 'tip', icon: '💡', label: '提示' },
    warning: { cls: 'warning', icon: '⚠️', label: '警告' },
    danger: { cls: 'danger', icon: '🔥', label: '危险' },
    secret: { cls: 'secret', icon: '🤫', label: '机密' },
    quote: { cls: 'quote', icon: '❝', label: '引言' }
  };

  /* 嵌套列表渲染：按缩进层级递归，支持任务清单项（勾选状态写回正文由 wiki.js 处理） */
  function renderListBlock(items, pos, indent) {
    const ordered = items[pos].ordered;
    let html = ordered ? '<ol>' : '<ul>';
    let k = pos;
    while (k < items.length && items[k].indent >= indent) {
      if (items[k].indent > indent) {
        const sub = renderListBlock(items, k, items[k].indent);
        if (html.slice(-5) === '</li>') html = html.slice(0, -5) + sub.html + '</li>';
        else html += sub.html;
        k = sub.next;
        continue;
      }
      const it = items[k];
      const taskM = it.text.match(/^\[( |x|X)\]\s*(.*)$/);
      if (taskM) {
        html += '<li class="md-task"><input type="checkbox" data-src-line="' + it.abs + '"' + (taskM[1].toLowerCase() === 'x' ? ' checked' : '') + '><span>' + inline(taskM[2]) + '</span></li>';
      } else {
        html += '<li>' + inline(it.text) + '</li>';
      }
      k++;
    }
    html += ordered ? '</ol>' : '</ul>';
    return { html: html, next: k };
  }

  WF.md = function (src) {
    src = String(src || '').replace(/\r\n?/g, '\n');
    const lines = src.split('\n');
    let out = '', i = 0, para = [];

    function closePara() {
      if (para.length) out += '<p>' + inline(para.join('\n')) + '</p>';
      para = [];
    }

    while (i < lines.length) {
      const line = lines[i];

      if (/^```/.test(line)) {
        closePara();
        const buf = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; }
        i++;
        out += '<pre><code>' + WF.esc(buf.join('\n')) + '</code></pre>';
        continue;
      }

      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) { closePara(); const lv = h[1].length; out += '<h' + lv + '>' + inline(h[2]) + '</h' + lv + '>'; i++; continue; }

      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { closePara(); out += '<hr>'; i++; continue; }

      if (/^>\s?/.test(line)) {
        closePara();
        const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
        /* Obsidian 式提示块：> [!note|info|tip|warning|danger|secret|quote] 标题 */
        const co = buf.length ? buf[0].match(/^\s*\[!(\w+)\]\s*([^\n]*)/) : null;
        if (co) {
          const kind = co[1].toLowerCase();
          const meta = CALLOUTS[kind] || CALLOUTS.note;
          const body = buf.slice(1).join('\n');
          out += '<div class="md-callout md-callout-' + meta.cls + (kind === 'secret' ? ' md-secret' : '') + '"' +
            (kind === 'secret' ? ' data-action="md-secret-toggle" title="点击揭示 / 再点隐藏"' : '') + '>' +
            '<div class="md-callout-title">' + meta.icon + ' ' + WF.esc(co[2].trim() || meta.label) + '</div>' +
            (body ? '<div class="md-callout-body">' + WF.md(body) + '</div>' : '') + '</div>';
          continue;
        }
        out += '<blockquote>' + WF.md(buf.join('\n')) + '</blockquote>';
        continue;
      }

      /* 列表（支持嵌套缩进与任务清单） */
      if (/^\s*([-*+]|\d+[.)])\s+\S/.test(line)) {
        closePara();
        const items = [];
        while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
          const li = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
          items.push({ indent: li[1].replace(/\t/g, '  ').length, ordered: /\d/.test(li[2].charAt(0)), text: li[3], abs: i });
          i++;
        }
        out += renderListBlock(items, 0, items[0].indent).html;
        continue;
      }

      /* 表格 */
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length &&
          /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].indexOf('-') !== -1) {
        closePara();
        function row(l) { return l.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); }
        const head = row(line); i += 2;
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(row(lines[i])); i++; }
        out += '<table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inline(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
          '</tbody></table>';
        continue;
      }

      if (/^\s*$/.test(line)) { closePara(); i++; continue; }

      para.push(line); i++;
    }
    closePara();
    return applyConsts(out);
  };

  /* 富文本转义常数值；纯文本直接替换，未知名称保留。 */
  function applyConsts(text, plain) {
    const map = WF.worldConst;
    if (!map) return text;
    return text.replace(/\{\{([^{}\n]+)\}\}/g, function (m, k) {
      const key = String(k).trim().toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(map, key) || map[key] == null) return m;
      return plain ? String(map[key]) : WF.esc(map[key]);
    });
  }

  /* O-79 长正文渲染缓存：详情页反复打开同条目时跳过重复解析 */
  const _mdRaw = WF.md;
  const _mdCache = new Map();
  WF.md = function (src) {
    src = String(src || '');
    if (src.length < 600) return _mdRaw(src);
    const k = JSON.stringify(WF.worldConst || {}) + '|' + src;
    if (_mdCache.has(k)) return _mdCache.get(k);
    const h = _mdRaw(src);
    if (_mdCache.size > 240) _mdCache.delete(_mdCache.keys().next().value);
    _mdCache.set(k, h);
    return h;
  };
  /* 世界常数变更后清缓存（wiki.js 编辑常数时调用） */
  WF.mdFlushCache = function () { _mdCache.clear(); };

  /* 纯文本摘要（用于列表/时间线预览） */
  WF.mdPlain = function (src) {
    return applyConsts(String(src || ''), true)
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s*>?\s*\[!\w+\][^\n]*$/gm, ' ')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/==([^=\n]+)==/g, '$1')
      .replace(/\[( |x|X)\]\s*/g, ' ')
      .replace(/[*_~`>|-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  let constLoadSeq = 0;
  WF.loadWorldConsts = async function (worldId) {
    const seq = ++constLoadSeq;
    WF.worldConst = Object.create(null);
    WF.mdFlushCache();
    if (!worldId) return;
    try {
      const rows = await WF.db.metaGet('worldConst_' + worldId);
      if (seq !== constLoadSeq) return;
      const map = Object.create(null);
      (Array.isArray(rows) ? rows : []).forEach(function (row) {
        if (row && String(row.key || '').trim()) {
          map[String(row.key).trim().toLowerCase()] = String(row.value == null ? '' : row.value);
        }
      });
      WF.worldConst = map;
      WF.mdFlushCache();
    } catch (err) { /* 读取失败时保持空表，避免沿用其他世界的常数 */ }
  };
})();
