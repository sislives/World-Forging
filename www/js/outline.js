/* ============ 世界锻造 · 故事大纲（梗概 / 分卷 / 分章细纲 / 伏笔 / 出场统计） ============
   数据存于 meta('storyOutline_<worldId>')（按世界隔离，旧版全局 key 首次访问时自动迁移）：
   { synopsis, volumes: [{ id, title, summary, chapters: [{ id, title, outline, status }] }] }
   文本输入防抖自动保存；结构性操作（增删卷/章）后重渲染。 ============ */
/* O-55 大纲渲染后追加字数统计（包装原 render） */
document.addEventListener('DOMContentLoaded', function () {
  setTimeout(function () {
    if (!WF.outline || !WF.outline.render) return;
    const _or = WF.outline.render;
    WF.outline.render = async function () {
      const r2 = await _or.apply(this, arguments);
      try {
        const v2 = document.getElementById('view-outline');
        if (!v2 || !v2.textContent.trim()) return r2;
        let foot2 = document.getElementById('ol-wc');
        if (!foot2) {
          foot2 = document.createElement('div');
          foot2.id = 'ol-wc';
          foot2.style.cssText = 'margin:14px 2px 0;font-size:12px;color:var(--muted)';
          v2.appendChild(foot2);
        }
        const ta2 = v2.querySelectorAll('textarea');
        let ta2n = 0; ta2.forEach(function (t2) { ta2n += (t2.value || '').replace(/\s+/g, '').length; });
        foot2.textContent = '📝 输入框内 ' + WF.fmtN(ta2n) + ' 字 · 条目引用与统计随保存自动更新';
      } catch (e2) { /* 忽略 */ }
      return r2;
    };
    /* O-245~O-248 大纲工具行：导出 MD / 章节搜索 / 状态筛选 / 完成度 */
    WF.outline.render = async function () {
      const r3 = await _or.apply(this, arguments);
      try {
        const v2 = document.getElementById('view-outline');
        if (!v2) return r3;
        let bar2 = document.getElementById('ol-toolbar2');
        if (!bar2) {
          bar2 = document.createElement('div');
          bar2.id = 'ol-toolbar2';
          bar2.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 10px';
          const first2 = v2.firstElementChild;
          v2.insertBefore(bar2, first2 && first2.nextSibling ? first2.nextSibling : v2.firstChild);
        }
        if (!bar2.dataset.built) {
          bar2.dataset.built = '1';
          bar2.innerHTML =
            '<input id="ol-find" class="search-box" placeholder="🔍 搜章节标题（高亮）" style="max-width:240px">' +
            '<span class="e-sub">状态：</span>' +
            ['', '计划中', '写作中', '已完成'].map(function (s3) {
              return '<button class="chip" data-st="' + s3 + '">' + (s3 || '全部') + '</button>';
            }).join('') +
            '<span style="flex:1"></span>' +
            '<button class="btn small" data-action="ol-export-md">📤 导出大纲 MD</button>';
          bar2.querySelector('#ol-find').addEventListener('input', function (e3) {
            const kw3 = e3.target.value.trim().toLowerCase();
            let hit3 = 0;
            v2.querySelectorAll('.ol-chtitle').forEach(function (t3) {
              const ok3 = !kw3 || (t3.value || '').toLowerCase().indexOf(kw3) !== -1;
              t3.style.background = ok3 ? '' : 'rgba(229,72,77,.15)';
              if (ok3 && kw3) hit3++;
            });
            bar2.querySelector('#ol-find-count').textContent = kw3 ? '命中 ' + hit3 : '';
          });
          bar2.querySelectorAll('[data-st]').forEach(function (b3) {
            b3.addEventListener('click', function () {
              const st3 = b3.dataset.st;
              let shown3 = 0, total3 = 0;
              v2.querySelectorAll('.ol-chstatus').forEach(function (s4) {
                const card3 = s4.closest('[data-ci]') || s4.parentElement;
                const ok3 = !st3 || s4.value === st3;
                if (card3) card3.style.display = ok3 ? '' : 'none';
                if (s4.value) total3++; if (ok3 && s4.value) shown3++;
              });
              bar2.querySelectorAll('[data-st]').forEach(function (b4) { b4.classList.toggle('on', b4.dataset.st === st3); });
              bar2.querySelector('#ol-find-count').textContent = st3 ? shown3 + ' / ' + total3 + ' 章' : '';
            });
          });
        }
        /* 完成度并入 O-55 统计行 */
        const foot3 = document.getElementById('ol-wc');
        if (foot3) {
          const sts3 = Array.from(v2.querySelectorAll('.ol-chstatus')).map(function (s5) { return s5.value; });
          const done3 = sts3.filter(function (x) { return x === '已完成'; }).length;
          const wip3 = sts3.filter(function (x) { return x === '写作中'; }).length;
          foot3.textContent += ' · 章节 ' + sts3.length + '（完成 ' + done3 + ' · 写作中 ' + wip3 + '）';
        }
      } catch (eT) { /* 忽略 */ }
      return r3;
    };
  }, 400);
});
WF.outline = (function () {

  let data = null;
  let loadedForWorld = null;
  let olTab = 'main';       /* main | foreshadow | stats */
  let fsData = null;        /* 伏笔 [{id,title,plant,payoff,note,status}] */
  let fsForWorld = null;
  let saveTimer = null;
  const openContent = {};    /* 章节正文展开状态（会话内） */
const openPreview = {};    /* 章节正文渲染预览状态（会话内） */
  const openAspects = {};    /* 五要素展开状态（会话内） */
  const FS_STATUS = ['未回收', '已回收'];
  const ASPECTS = [
    { key: 'main', label: '主要冲突', ph: '本章的主线冲突是什么…' },
    { key: 'core', label: '核心冲突', ph: '推动整个故事的深层矛盾…' },
    { key: 'growth', label: '成长历程', ph: '角色在本章的成长与变化…' },
    { key: 'turn', label: '转折核心', ph: '关键转折点与触发事件…' },
    { key: 'emotion', label: '感情发展', ph: '感情线的变化与推进…' }
  ];
  function wordCount(s) { return String(s || '').replace(/\s/g, '').length; }
  const STATUS = ['计划中', '写作中', '已完成'];
  const STATUS_COLOR = { '计划中': '#8d99b4', '写作中': '#d4a017', '已完成': '#2dd4bf' };

  function blank() {
    return { synopsis: '', volumes: [], lines: [] };
  }
  function wid() { return WF.app.worldId; }

  async function load() {
    if (data && loadedForWorld === wid()) return data;
    const key = 'storyOutline_' + wid();
    data = await WF.db.metaGet(key);
    /* 旧版本大纲存在全局 key；由于 v3.2 前的 save 误写全局 key，
       这里比较两边体积，取内容更多的那份（全局可能是编辑过的新版） */
    const legacy = await WF.db.metaGet('storyOutline');
    if (legacy && (!data || JSON.stringify(legacy).length > JSON.stringify(data).length)) {
      data = legacy;
      await WF.db.metaSet(key, legacy);
    }
    if (!data) data = blank();
    if (!Array.isArray(data.volumes)) data.volumes = [];
    if (!Array.isArray(data.lines)) data.lines = [];
    loadedForWorld = wid();
    return data;
  }

  async function loadFs() {
    if (fsData && fsForWorld === wid()) return fsData;
    fsData = (await WF.db.metaGet('foreshadow_' + wid())) || [];
    fsForWorld = wid();
    return fsData;
  }
  async function saveFs() { await WF.db.metaSet('foreshadow_' + wid(), fsData || []); }
  /* 修复：此前 save 写的是旧全局 key 'storyOutline'，而 load 读的是按世界 key——
     大纲编辑实际从未持久化（刷新即丢）。统一写按世界 key。 */
  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async function () {
      await WF.db.metaSet('storyOutline_' + wid(), data);
    }, 500);
  }
  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    return WF.db.metaSet('storyOutline_' + wid(), data);
  }
  function uid() { return WF.uid(); }

  /* ---------- 渲染 ---------- */
  function esc(s) { return WF.esc(s); }
  function outlineText(text, fallback) {
    return text ? '<span data-wf-skip>' + esc(text) + '</span>' : esc(WF.t(fallback || ''));
  }

  async function render() {
    const v = document.getElementById('view-outline');
    if (!v) return;
    await load();
    const totalCh = data.volumes.reduce(function (n, vol) { return n + (vol.chapters || []).length; }, 0);
    const done = data.volumes.reduce(function (n, vol) {
      return n + (vol.chapters || []).filter(function (c) { return c.status === '已完成'; }).length;
    }, 0);
    const words = data.volumes.reduce(function (n, vol) {
      return n + (vol.chapters || []).reduce(function (m, c) { return m + wordCount(c.content); }, 0);
    }, 0);

    const TABS = [['main', '📖 概要与卷章'], ['corkboard', '🗂️ 卡片'], ['grid', '🎬 情节网格'], ['foreshadow', '🎯 伏笔管理'], ['stats', '📊 出场统计']];
    let html =
      '<div class="collab-wrap" style="max-width:860px">' +
      '<div class="page-head"><h2>📝 故事大纲</h2><p>故事梗概 → 分卷 → 分章细纲。所有输入自动保存（存在本机，按世界隔离）。</p>' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px">' +
      '<div class="ol-stat">共 ' + data.volumes.length + ' 卷 · ' + totalCh + ' 章 · 已完成 ' + done + ' 章 · 正文 ' + words + ' 字</div>' +
      '<span style="flex:1"></span>' +
      '<button class="btn small" data-action="ol-export" title="导出为 Markdown 或 Word 文档">📤 导出</button></div>' +
      (totalCh > 0 ?
        '<div style="height:8px;background:var(--panel2);border-radius:4px;margin:8px 0 2px;overflow:hidden"><div style="height:100%;width:' + (totalCh ? Math.round(done / totalCh * 100) : 0) + '%;background:linear-gradient(90deg,var(--accent),var(--accent2));border-radius:4px;transition:width .3s"></div></div>' +
        '<div class="e-sub" style="margin-top:4px">完成进度 ' + (totalCh ? Math.round(done / totalCh * 100) : 0) + '%</div>'
        : '') +
      '</div>' +
      '<div class="ol-tabs">' + TABS.map(function (tb) {
        return '<button class="chip' + (olTab === tb[0] ? ' on' : '') + '" data-action="ol-tab" data-tab="' + tb[0] + '">' + tb[1] + '</button>';
      }).join('') + '</div>';

    if (olTab === 'main') {
    html +=
      '<div class="card collab-card">' +
      '<div class="box-label">📖 故事梗概</div>' +
      '<textarea id="ol-synopsis" class="ol-ta" rows="6" placeholder="用几段话讲完整个故事：起因、冲突、转折、结局…">' + esc(data.synopsis || '') + '</textarea>' +
      '</div>';

    data.volumes.forEach(function (vol, vi) {
      const chs = vol.chapters || [];
      const vDone = chs.filter(function (c) { return c.status === '已完成'; }).length;
      html +=
        '<div class="card collab-card ol-vol" data-vi="' + vi + '">' +
        '<div class="ol-volhead">' +
        '<span class="ol-volno">卷 ' + (vi + 1) + '</span>' +
        '<input type="text" class="ol-voltitle" data-vi="' + vi + '" value="' + esc(vol.title || '') + '" placeholder="卷名，如：第一部 · 风起晨风港">' +
        '<span class="ol-vstat">' + (chs.length ? vDone + '/' + chs.length + ' 章完成' : '暂无章节') + '</span>' +
        '<button class="btn small danger" data-action="ol-del-vol" data-vi="' + vi + '">删卷</button>' +
        '</div>' +
        '<textarea class="ol-ta ol-volsum" data-vi="' + vi + '" rows="3" placeholder="本卷概要：这一卷的主线冲突与结局走向…">' + esc(vol.summary || '') + '</textarea>';

      if (chs.length) {
        html += '<div class="ol-chapters">';
        chs.forEach(function (ch, ci) {
          const sc = STATUS_COLOR[ch.status] || STATUS_COLOR['计划中'];
          const asp = ch.aspects || {};
          const aspFilled = ASPECTS.filter(function (a) { return (asp[a.key] || '').trim() !== ''; }).length;
          const aspOpen = openAspects[vi + '-' + ci];
          const tgt = Number(ch.target) || 0;
          const wc = wordCount(ch.content);
          const pct = tgt > 0 ? Math.min(100, Math.round(wc / tgt * 100)) : 0;
          const wcLabel = tgt > 0 ? wc + '/' + tgt + ' 字 · ' + pct + '%' : wc + ' 字';
          html +=
            '<div class="ol-ch" data-vi="' + vi + '" data-ci="' + ci + '">' +
            '<div class="ol-chhead">' +
            '<span class="ol-chno">' + (vi + 1) + '.' + (ci + 1) + '</span>' +
            '<input type="text" class="ol-chtitle" data-vi="' + vi + '" data-ci="' + ci + '" value="' + esc(ch.title || '') + '" placeholder="章节标题">' +
            '<select class="ol-chstatus" data-vi="' + vi + '" data-ci="' + ci + '" style="border-color:' + sc + ';color:' + sc + '">' +
            STATUS.map(function (s) { return '<option' + (ch.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
            '</select>' +
            '<button class="btn small" data-action="ol-ch-up" data-vi="' + vi + '" data-ci="' + ci + '" title="上移">▲</button>' +
            '<button class="btn small" data-action="ol-ch-down" data-vi="' + vi + '" data-ci="' + ci + '" title="下移">▼</button>' +
            '<button class="btn small danger" data-action="ol-del-ch" data-vi="' + vi + '" data-ci="' + ci + '">✕</button>' +
            '</div>' +
            '<button class="btn small ol-content-toggle" data-action="ol-toggle-aspects" data-vi="' + vi + '" data-ci="' + ci + '">🎯 五要素（' + aspFilled + '/' + ASPECTS.length + '）' + (aspOpen ? ' ▲' : ' ▼') + '</button>' +
            (aspOpen ?
              '<div class="ol-aspects">' +
              ASPECTS.map(function (a) {
                return '<div class="ol-asp"><span class="ol-asp-label">' + a.label + '</span>' +
                  '<textarea class="ol-ta ol-asp-ta" rows="2" data-vi="' + vi + '" data-ci="' + ci + '" data-ak="' + a.key + '" placeholder="' + a.ph + '">' + esc(asp[a.key] || '') + '</textarea></div>';
              }).join('') +
              '</div>' : '') +
            '<textarea class="ol-ta ol-chout" data-vi="' + vi + '" data-ci="' + ci + '" rows="3" placeholder="本章细纲：场景、出场人物、关键事件、结尾钩子…">' + esc(ch.outline || '') + '</textarea>' +
            '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
            '<button class="btn small ol-content-toggle" data-action="ol-toggle-content" data-vi="' + vi + '" data-ci="' + ci + '">📖 正文（' + wcLabel + '）' + (openContent[vi + '-' + ci] ? ' ▲' : ' ▼') + '</button>' +
            '<button class="btn small" data-action="ol-toggle-preview" data-vi="' + vi + '" data-ci="' + ci + '" title="预览渲染效果（含双链可点击）">' + (openPreview[vi + '-' + ci] ? '📝 编辑' : '👁 预览') + '</button>' +
            '<input type="text" class="ol-chpov" data-vi="' + vi + '" data-ci="' + ci + '" value="' + esc(ch.pov || '') + '" placeholder="👤 视角角色" title="本章的叙事视角角色" style="width:90px">' +
            '<input type="number" class="ol-chtarget" data-vi="' + vi + '" data-ci="' + ci + '" value="' + (tgt || '') + '" min="0" step="500" placeholder="目标字数" title="本章字数目标，填写后按钮显示进度" style="width:96px">' +
            '<button class="btn small" data-action="ol-immersive" data-vi="' + vi + '" data-ci="' + ci + '" title="沉浸写作——全屏编辑本章正文">⛶ 沉浸写作</button>' +
            '</div>' +
            (tgt > 0 ? '<div class="ol-chprog' + (pct >= 100 ? ' done' : '') + '"><div style="width:' + pct + '%"></div></div>' : '') +
            (openContent[vi + '-' + ci]
              ? (openPreview[vi + '-' + ci]
                ? '<div class="ol-ch-preview prose">' + WF.md(ch.content || '') + '</div>'
                : '<textarea class="ol-ta ol-chcontent" data-vi="' + vi + '" data-ci="' + ci + '" rows="12" placeholder="本章正文……">' + esc(ch.content || '') + '</textarea>')
              : '') +
            '</div>';
        });
        html += '</div>';
      }
      html += '<button class="btn small" data-action="ol-add-ch" data-vi="' + vi + '">＋ 新章</button>' +
        '</div>';
    });

    html += '<button class="btn primary" data-action="ol-add-vol">＋ 新卷</button>' +
      '<div class="help-md collab-help" style="margin-top:14px"><p>💡 梗概建议先写「一句话故事」，再扩成段落；章节细纲写清：目标 / 冲突 / 转折 / 结尾钩子。取名器生成的角色可随时在图鉴里补充设定。</p></div>';
    } else if (olTab === 'corkboard') {
      html += '<div class="ol-corkboard">';
      let allCh = [];
      data.volumes.forEach(function (vol, vi2) {
        const volTitle = vol.title ? outlineText(vol.title) : esc(WF.t('卷 {0}', vi2 + 1));
        (vol.chapters || []).forEach(function (c, ci2) {
          allCh.push({ vol: vi2, ch: c, ci: ci2, vi: vi2, volTitle: volTitle });
        });
      });
      allCh.forEach(function (item) {
        const c = item.ch;
        const sc = STATUS_COLOR[c.status] || STATUS_COLOR['计划中'];
        const wc = wordCount(c.content);
        const t2 = Number(c.target) || 0;
        const pct2 = t2 > 0 ? Math.min(100, Math.round(wc / t2 * 100)) : 0;
        html += '<div class="ol-cork-card" style="border-left:4px solid ' + sc + '">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">';
        html += '<b style="font-size:13px">' + item.volTitle + ' · ' + outlineText(c.title, '未命名') + '</b>';
        html += '<span class="e-sub" style="font-size:11px;color:' + sc + '">' + esc(c.status) + '</span>';
        html += '</div>';
        if (c.pov) html += '<div class="e-sub" style="font-size:11px">👤 ' + outlineText(c.pov) + '</div>';
        html += '<div class="e-sub" style="font-size:12px;margin:4px 0;overflow:hidden;max-height:36px;line-height:1.4">' + outlineText((c.outline || '').slice(0, 80), '（无细纲）') + '</div>';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">';
        html += '<span class="e-sub" style="font-size:11px">' + wc + ' 字' + (t2 > 0 ? ' / ' + t2 : '') + '</span>';
        html += '</div></div>';
      });
      if (!allCh.length) html += '<div class="empty"><div class="big">🗂️</div><p>还没有章节。</p></div>';
      html += '</div>';
        } else if (olTab === 'grid') {
      /* ---------- 情节网格（学习 Plottr：情节线 × 章节矩阵） ---------- */
      let lines = Array.isArray(data.lines) && data.lines.length ? data.lines.slice() : ['主线'];
      const allCh2 = [];
      data.volumes.forEach(function (vol, vi2) {
        const volTitle = vol.title ? outlineText(vol.title) : esc(WF.t('卷 {0}', vi2 + 1));
        (vol.chapters || []).forEach(function (c, ci2) {
          if (!c.line) c.line = '主线';
          if (lines.indexOf(c.line) === -1) lines.push(c.line);
          allCh2.push({ vi: vi2, ci: ci2, ch: c, label: (vi2 + 1) + '.' + (ci2 + 1) });
        });
      });
      let gridNote = '';
      if (allCh2.length > 80) { gridNote = '📖 章节超过 80 章——网格只显示前 80 章，建议按卷建多个大纲分段管理。'; allCh2.length = 80; }
      const gridCard = function (item) {
        const c = item.ch;
        const sc = STATUS_COLOR[c.status] || STATUS_COLOR['计划中'];
        return '<div class="ol-grid-card" data-action="ol-grid-assign" data-vi="' + item.vi + '" data-ci="' + item.ci + '" style="border-top:3px solid ' + sc + '" title="点击更换所属情节线">' +
          '<b style="font-size:12px">' + outlineText(c.title, '未命名') + '</b>' +
          '<div class="e-sub" style="font-size:11px;margin-top:2px">' + outlineText((c.outline || '').slice(0, 46), '（无细纲）') + '</div>' +
          '<div class="e-sub" style="font-size:10.5px;margin-top:2px;color:' + sc + '">' + esc(c.status) + (c.pov ? ' · 👤 ' + outlineText(c.pov) : '') + '</div></div>';
      };
      html += '<div class="card collab-card">' +
        '<div class="box-label">🎬 情节网格 <span class="e-sub" style="margin-left:8px">行=情节线 · 列=章节顺序 · 每章归属一条线（点击卡片更换）</span></div>' +
        (gridNote ? '<p class="e-sub" style="margin:6px 0 0">' + gridNote + '</p>' : '') +
        (allCh2.length ?
          '<div class="ol-gridwrap"><table class="ol-grid"><thead><tr><th class="ol-grid-corner">情节线 ↓</th>' +
          allCh2.map(function (item) { return '<th>' + esc(item.label) + '<div class="e-sub" style="font-size:10px;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + outlineText(item.ch.title, '未命名') + '</div></th>'; }).join('') +
          '</tr></thead><tbody>' +
          lines.map(function (ln) {
            return '<tr><th class="ol-grid-line">' + (ln === '主线' ? esc(WF.t('主线')) : outlineText(ln)) + (lines.length > 1 ? '<button class="btn small danger" data-action="ol-grid-delline" data-line="' + esc(ln) + '" title="删除此线（章节归回主线）">✕</button>' : '') + '</th>' +
              allCh2.map(function (item) {
                return '<td>' + (item.ch.line === ln ? gridCard(item) : '') + '</td>';
              }).join('') + '</tr>';
          }).join('') +
          '</tbody></table></div>' +
          '<div style="display:flex;gap:8px;margin-top:12px;align-items:center">' +
          '<input type="text" id="ol-grid-newline" placeholder="新情节线名称，如：复仇线 / 女主成长弧…" style="flex:1;max-width:280px">' +
          '<button class="btn small primary" data-action="ol-grid-addline">＋ 新增情节线</button>' +
          '<span class="e-sub">未分配的章节默认归入「主线」。</span></div>'
          : '<div class="empty"><div class="big">🎬</div><p>先在「概要与卷章」里建几章，网格会自动铺开。</p></div>') +
        '</div>';
        } else if (olTab === 'foreshadow') {
      /* ---------- 伏笔管理 ---------- */
      const fs = await loadFs();
      const open = fs.filter(function (f) { return f.status === '未回收'; }).length;
      html +=
        '<div class="card collab-card">' +
        '<div class="box-label">🎯 伏笔清单</div>' +
        '<p class="e-sub" style="margin:6px 0 10px">契诃夫之枪：挂在墙上的枪总要响。共 ' + fs.length + ' 条伏笔，其中 <b style="color:#d4a017">' + open + ' 条未回收</b>。</p>' +
        (fs.length ? fs.map(function (f, fi) {
          const sc = f.status === '已回收' ? '#2dd4bf' : '#d4a017';
          return '<div class="fs-row' + (f.status === '已回收' ? ' fs-done' : '') + '">' +
            '<div style="min-width:0;flex:1">' +
            '<div class="e-name" data-wf-skip>' + esc(f.title) + '</div>' +
            '<div class="e-sub">' + WF.t('📌 埋于 {0} · 💥 回收于 {1}{2}', outlineText(f.plant, '未定'), outlineText(f.payoff, '未定'), f.note ? ' · ' + outlineText(f.note) : '') + '</div>' +
            '</div>' +
            '<span class="type-badge" style="background:' + sc + ';cursor:pointer" data-action="ol-fs-status" data-id="' + f.id + '" title="点击切换状态">' + f.status + '</span>' +
            '<button class="btn small" data-action="ol-fs-edit" data-id="' + f.id + '">✏️</button>' +
            '<button class="btn small danger" data-action="ol-fs-del" data-id="' + f.id + '">✕</button>' +
            '</div>';
        }).join('') : '<p class="e-sub">还没有伏笔。好的伏笔在埋下时就应想好回收点。</p>') +
        '<button class="btn primary small" data-action="ol-fs-add" style="margin-top:10px">＋ 添加伏笔</button>' +
        '</div>';
    } else {
      /* ---------- 角色出场统计 ---------- */
      const ws = WF.wstatRead ? await WF.wstatRead(wid()) : null;
      if (ws) {
        html += '<div class="card collab-card"><div class="box-label">✍️ 写作统计</div>' +
          '<div style="display:flex;gap:18px;flex-wrap:wrap;margin:8px 0">' +
          '<span>今日 <b style="color:var(--accent)">+' + ws.today.plus + '</b> 字</span>' +
          '<span>连续写作 <b>' + ws.streak + '</b> 天</span>' +
          '<span class="e-sub">90 天累计 +' + ws.total + ' 字</span></div>' +
          WF.wstatBarsHtml(ws) + '</div>';
      }
      /* ---------- 全书目标 + 截止日（Scrivener Project Targets 式） ---------- */
      if (!data.goal) data.goal = {};
      const goal = data.goal;
      const gTgt = Number(goal.target) || 0;
      const remaining2 = Math.max(0, gTgt - words);
      let goalStatus = '<p class="e-sub" style="margin:6px 0 0">设定目标字数与截止日期后，这里会自动算出「每天需要写多少字」。</p>';
      if (gTgt > 0) {
        const pct = Math.min(100, Math.round(words / gTgt * 100));
        let extra = '<div class="ol-chprog' + (pct >= 100 ? ' done' : '') + '"><div style="width:' + pct + '%"></div></div>';
        let pace = '';
        if (goal.deadline) {
          const daysLeft = Math.max(1, Math.ceil((new Date(goal.deadline + 'T23:59:59').getTime() - Date.now()) / 86400000));
          const dailyNeed = Math.ceil(remaining2 / Math.max(1, daysLeft));
          pace = ' · 剩余 <b>' + daysLeft + '</b> 天 · 每天需写 <b style="color:var(--accent)">' + dailyNeed + '</b> 字';
          if (ws && daysLeft && ws.today.plus >= dailyNeed) pace += ' ✅ 今日已达标';
          else if (ws && dailyNeed - ws.today.plus > 0) pace += '（今日还差 ' + (dailyNeed - ws.today.plus) + ' 字）';
        }
        goalStatus = '<div style="margin:6px 0 2px"><span style="font-weight:700">' + WF.fmtN(words) + ' / ' + WF.fmtN(gTgt) + ' 字 · ' + pct + '%</span>' + pace + '</div>' + extra +
          (remaining2 > 0 ? '<p class="e-sub" style="margin:4px 0 0">还差 ' + WF.fmtN(remaining2) + ' 字完稿。</p>' : '<p class="e-sub" style="margin:4px 0 0">🎉 目标达成！</p>');
      }
      html += '<div class="card collab-card"><div class="box-label">🎯 全书目标</div>' +
        '<div style="display:flex;gap:14px;flex-wrap:wrap;margin:8px 0;align-items:flex-end">' +
        '<label class="e-sub">目标总字数 <input type="number" class="ol-goaltgt" value="' + (goal.target || '') + '" min="0" step="10000" style="width:140px"></label>' +
        '<label class="e-sub">截止日期 <input type="date" class="ol-goalddl" value="' + esc(goal.deadline || '') + '" style="width:170px"></label>' +
        '</div>' + goalStatus + '</div>';
      const chars = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid() && e.type === '角色'; });
      const rows = data.volumes.map(function (vol) {
        return (vol.chapters || []).map(function (c) { return (c.title || '') + '\n' + (c.outline || '') + '\n' + (c.content || ''); }).join('\n');
      });
      const volWords = rows.map(function (r) { return wordCount(r); });
      const stat = chars.map(function (ch) {
        const per = rows.map(function (r) {
          if (!ch.name) return 0;
          return r.split(ch.name).length - 1;
        });
        return { name: ch.name, per: per, total: per.reduce(function (a, b2) { return a + b2; }, 0) };
      }).sort(function (a, b2) { return b2.total - a.total; });
      const maxTotal = Math.max.apply(null, [1].concat(stat.map(function (s) { return s.total; })));
      html += '<div class="card collab-card">' +
        '<div class="box-label">📊 角色出场统计</div>' +
        '<p class="e-sub" style="margin:6px 0 10px">按「角色名」在大纲细纲与正文中的出现次数统计，帮助平衡戏份。</p>';
      if (!data.volumes.length) html += '<p class="e-sub">先在「概要与卷章」中创建卷章，再来统计出场。</p>';
      else if (!chars.length) html += '<p class="e-sub">当前世界还没有「角色」条目。</p>';
      else {
        /* 章节状态分布 */
        const stCount = {};
        let totalCh = 0;
        data.volumes.forEach(function (vol) { (vol.chapters || []).forEach(function (c) { const st = c.status || '计划中'; stCount[st] = (stCount[st] || 0) + 1; totalCh++; }); });
        const stRow = ['计划中', '写作中', '已完成'].filter(function (st) { return stCount[st]; }).map(function (st) {
          return '<span class="tag" style="margin:0 8px 6px 0">' + st + ' × ' + stCount[st] + '</span>';
        }).join('');
        if (totalCh) html += '<div style="margin-bottom:12px"><span class="e-sub">章节状态：</span>' + stRow +
          '<div style="height:8px;background:var(--panel2);border-radius:4px;overflow:hidden;display:flex;margin-top:4px">' +
          ['计划中', '写作中', '已完成'].map(function (st) {
            const w = totalCh ? Math.round((stCount[st] || 0) / totalCh * 100) : 0;
            const col = st === '已完成' ? '#3fa87c' : st === '写作中' ? '#e8a53a' : 'var(--panel)';
            return w ? '<span style="width:' + w + '%;height:100%;background:' + col + '"></span>' : '';
          }).join('') + '</div></div>';
        html += '<div style="overflow-x:auto"><table class="field-table" style="min-width:520px"><tr><td style="font-weight:700">角色</td>';
        data.volumes.forEach(function (vol, vi) { html += '<td style="font-weight:700;text-align:center">卷' + (vi + 1) + '</td>'; });
        html += '<td style="font-weight:700;text-align:center">合计</td></tr>';
        html += '<tr><td>— 各卷字数 —</td>' + volWords.map(function (w2) { return '<td style="text-align:center">' + w2 + '</td>'; }).join('') + '<td style="text-align:center">' + volWords.reduce(function (a, b2) { return a + b2; }, 0) + '</td></tr>';
        stat.forEach(function (s) {
          const dim = s.total === 0;
          /* 弧线断档检测：某卷之后再未出场的角色（提醒检查是否遗忘了弧线） */
          let lastVi = -1;
          s.per.forEach(function (n, i2) { if (n > 0) lastVi = i2; });
          const gap = (lastVi >= 0 && lastVi < s.per.length - 1)
            ? ' <span title="第 ' + (lastVi + 1) + ' 卷之后未再出场——检查角色弧线是否被遗忘" style="cursor:help">⚠️</span>'
            : '';
          html += '<tr' + (dim ? ' style="opacity:.45"' : '') + '><td>' + outlineText(s.name) + gap + (dim ? ' <span class="e-sub">（未出场）</span>' : '') + '</td>' +
            s.per.map(function (n) { return '<td style="text-align:center">' + (n || '·') + '</td>'; }).join('') +
            '<td style="text-align:center;position:relative"><div style="position:absolute;inset:auto 0 0 0;height:4px;background:var(--accent);border-radius:2px;opacity:.55;width:' + Math.round(s.total / maxTotal * 100) + '%"></div>' + s.total + '</td></tr>';
        });
          /* 角色弧线折线图（每卷出场次数连线） */
        if (stat.length && data.volumes.length > 1) {
          const chartW = 600, chartH = 120;
          const maxPer = Math.max.apply(null, [1].concat(stat.map(function (s2) { return Math.max.apply(null, [1].concat(s2.per)); })));
          const topChars = stat.filter(function (s2) { return s2.total > 0; }).slice(0, 5);
          if (topChars.length >= 2) {
            const colors = ['#7c6cff', '#e8695a', '#3fa87c', '#e8a53a', '#5a9fd4'];
            html += '<div class="box-label" style="margin:14px 0 4px">📈 角色弧线（出场频率折线）</div>';
            html += '<svg viewBox="0 0 ' + chartW + ' ' + chartH + '" style="width:100%;height:' + chartH + 'px">';
            /* 网格线 */
            for (let vi3 = 0; vi3 < data.volumes.length; vi3++) {
              const x = 40 + vi3 * ((chartW - 60) / Math.max(data.volumes.length - 1, 1));
              html += '<line x1="' + x + '" y1="5" x2="' + x + '" y2="' + (chartH - 20) + '" stroke="var(--border)" stroke-width="1"/>';
              html += '<text x="' + x + '" y="' + (chartH - 5) + '" text-anchor="middle" font-size="10" fill="var(--muted)">卷' + (vi3 + 1) + '</text>';
            }
            topChars.forEach(function (s3, si) {
              const color = colors[si % colors.length];
              const pts = s3.per.map(function (n, vi4) {
                const x = 40 + vi4 * ((chartW - 60) / Math.max(data.volumes.length - 1, 1));
                const y = chartH - 20 - (n / maxPer) * (chartH - 35);
                return x + ',' + y.toFixed(1);
              });
              html += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round"/>';
              s3.per.forEach(function (n, vi4) {
                const x = 40 + vi4 * ((chartW - 60) / Math.max(data.volumes.length - 1, 1));
                const y = chartH - 20 - (n / maxPer) * (chartH - 35);
                html += '<circle cx="' + x + '" cy="' + y.toFixed(1) + '" r="3" fill="' + color + '"/>';
              });
              /* 图例 */
              const lx = 40 + si * 90;
              html += '<rect x="' + lx + '" y="2" width="10" height="3" fill="' + color + '"/>';
              html += '<text data-wf-skip x="' + (lx + 14) + '" y="8" font-size="10" fill="var(--text)">' + esc(s3.name) + '</text>';
            });
            html += '</svg>';
          }
        }
        html += '</table></div>';
        const idle = stat.filter(function (s) { return s.total === 0; }).length;
        if (idle) html += '<p class="e-sub" style="margin-top:10px">⚠️ 有 ' + idle + ' 名角色从未在大纲中出现——要么给他们安排戏份，要么考虑移出主线。</p>';
        /* ---------- 章节×角色 出场热力矩阵（Plottr 式戏份分布总览） ---------- */
        const flatCh = [];
        data.volumes.forEach(function (vol2, vi5) {
          (vol2.chapters || []).forEach(function (c2, ci5) {
            flatCh.push({ label: (vi5 + 1) + '.' + (ci5 + 1), full: (vi5 + 1) + '.' + (ci5 + 1) + ' ' + (c2.title || '未命名'), text: ((c2.title || '') + ' ' + (c2.outline || '') + ' ' + (c2.content || '')) });
          });
        });
        const topM = stat.slice(0, 10).filter(function (s4) { return s4.name; });
        if (flatCh.length > 60) html += '<p class="e-sub" style="margin-top:10px">📖 章节超过 60 章——热力矩阵只显示前 60 章，请按卷分段查看。</p>';
        const shownCh = flatCh.slice(0, 60);
        if (shownCh.length && topM.length) {
          const mx = topM.map(function (s4) {
            return shownCh.map(function (f) { return f.text.split(s4.name).length - 1; });
          });
          let mxMax = 1;
          mx.forEach(function (row) { row.forEach(function (v) { if (v > mxMax) mxMax = v; }); });
          html += '<div style="margin-top:18px"><b>🔥 章节 × 角色 出场热力</b>' +
            '<div class="ol-heatmap" style="overflow-x:auto;margin-top:8px"><table>' +
            '<tr><th style="position:sticky;left:0;background:var(--panel,#1a1f2e)"></th>' + shownCh.map(function (f) { return '<th data-wf-skip title="' + esc(f.full) + '">' + esc(f.label) + '</th>'; }).join('') + '</tr>' +
            topM.map(function (s4, ri) {
              return '<tr><th data-wf-skip style="position:sticky;left:0;background:var(--panel,#1a1f2e);text-align:left;white-space:nowrap">' + esc(s4.name) + '</th>' +
                mx[ri].map(function (v) {
                  const op = v ? (0.14 + 0.72 * v / mxMax) : 0.03;
                  return '<td data-wf-skip style="background:rgba(124,108,255,' + op.toFixed(2) + ')" title="' + esc(s4.name) + ' ×' + v + '">' + (v || '') + '</td>';
                }).join('') + '</tr>';
            }).join('') +
            '</table></div><p class="e-sub" style="margin-top:6px">颜色越深出场越多；整列空白的那章，可能缺了这条线的戏份。</p></div>';
        }
      }
      html += '</div>';
    }

    html += '</div>';

    v.innerHTML = html;
    wire();
  }

  function wire() {
    const v = document.getElementById('view-outline');
    if (!v) return;

    const bindTa = function (sel, apply) {
      v.querySelectorAll(sel).forEach(function (el) {
        el.addEventListener('input', function () {
          apply(el);
          save();
        });
      });
    };
    bindTa('#ol-synopsis', function (el) { data.synopsis = el.value; });
    bindTa('.ol-volsum', function (el) { data.volumes[Number(el.dataset.vi)].summary = el.value; });
    bindTa('.ol-chout', function (el) { data.volumes[Number(el.dataset.vi)].chapters[Number(el.dataset.ci)].outline = el.value; });
    bindTa('.ol-chcontent', function (el) {

    document.querySelectorAll('.ol-chpov').forEach(function (el) {
      el.addEventListener('input', WF.debounce(function () {
        const vi2 = Number(el.dataset.vi);
        const ci2 = Number(el.dataset.ci);
        if (data.volumes[vi2] && data.volumes[vi2].chapters[ci2]) {
          data.volumes[vi2].chapters[ci2].pov = el.value;
          save();
        }
      }, 300));
    });
      const ch = data.volumes[Number(el.dataset.vi)].chapters[Number(el.dataset.ci)];
      /* 写作统计：正文字数差值入账 */
      try { WF.wstatTrack(wid(), wordCount(el.value) - wordCount(ch.content)); } catch (err) { /* 忽略 */ }
      ch.content = el.value;
      /* 字数进度即时刷新（不重渲染，避免失焦） */
      const card = el.closest('.ol-ch');
      const btn = card && card.querySelector('[data-action="ol-toggle-content"]');
      const tgt = Number(ch.target) || 0;
      const wc = wordCount(el.value);
      if (btn) {
        const arrow = btn.textContent.includes('▲') ? ' ▲' : ' ▼';
        btn.textContent = tgt > 0
          ? '📖 正文（' + wc + '/' + tgt + ' 字 · ' + Math.min(100, Math.round(wc / tgt * 100)) + '%）' + arrow
          : '📖 正文（' + wc + ' 字）' + arrow;
      }
      const prog = card && card.querySelector('.ol-chprog > div');
      if (tgt > 0 && prog) {
        const pct = Math.min(100, Math.round(wc / tgt * 100));
        prog.style.width = pct + '%';
        if (prog.parentElement) prog.parentElement.classList.toggle('done', pct >= 100);
      }
    });
    v.querySelectorAll('.ol-voltitle').forEach(function (el) {
      el.addEventListener('input', function () { data.volumes[Number(el.dataset.vi)].title = el.value; save(); });
    });
    v.querySelectorAll('.ol-chtitle').forEach(function (el) {
      el.addEventListener('input', function () { data.volumes[Number(el.dataset.vi)].chapters[Number(el.dataset.ci)].title = el.value; save(); });
    });
    v.querySelectorAll('.ol-chstatus').forEach(function (el) {
      el.addEventListener('change', function () {
        data.volumes[Number(el.dataset.vi)].chapters[Number(el.dataset.ci)].status = el.value;
        save();
      });
    });
    /* 章节字数目标 */
    v.querySelectorAll('.ol-chtarget').forEach(function (el) {
      el.addEventListener('input', function () {
        const ch = data.volumes[Number(el.dataset.vi)].chapters[Number(el.dataset.ci)];
        const n = Math.max(0, Number(el.value) || 0);
        if (n > 0) ch.target = n; else delete ch.target;
        const card = el.closest('.ol-ch');
        const btn = card && card.querySelector('[data-action="ol-toggle-content"]');
        const wc = wordCount(ch.content);
        if (btn) {
          const arrow = btn.textContent.includes('▲') ? ' ▲' : ' ▼';
          btn.textContent = n > 0
            ? '📖 正文（' + wc + '/' + n + ' 字 · ' + Math.min(100, Math.round(wc / n * 100)) + '%）' + arrow
            : '📖 正文（' + wc + ' 字）' + arrow;
        }
        let prog = card && card.querySelector('.ol-chprog');
        if (n > 0) {
          const pct = Math.min(100, Math.round(wc / n * 100));
          if (!prog) { prog = document.createElement('div'); prog.className = 'ol-chprog'; prog.innerHTML = '<div></div>'; (card.querySelector('.ol-content-toggle') || card).insertAdjacentElement('afterend', prog); }
          prog.querySelector('div').style.width = pct + '%';
          prog.classList.toggle('done', pct >= 100);
        } else if (prog) prog.remove();
        save();
      });
    });
    /* 全书目标（目标字数 / 截止日期） */
    v.querySelectorAll('.ol-goaltgt').forEach(function (el) {
      el.addEventListener('change', function () {
        const n = Math.max(0, Number(el.value) || 0);
        if (n > 0) data.goal.target = n; else delete data.goal.target;
        save(); render();
      });
    });
    v.querySelectorAll('.ol-goalddl').forEach(function (el) {
      el.addEventListener('change', function () {
        if (el.value) data.goal.deadline = el.value; else delete data.goal.deadline;
        save(); render();
      });
    });
    /* 五要素输入 */
    v.querySelectorAll('.ol-asp-ta').forEach(function (el) {
      el.addEventListener('input', function () {
        const vol = data.volumes[Number(el.dataset.vi)];
        const ch = vol.chapters[Number(el.dataset.ci)];
        if (!ch.aspects) ch.aspects = {};
        ch.aspects[el.dataset.ak] = el.value;
        /* 徽章即时刷新（不重渲染，避免失焦） */
        const card = el.closest('.ol-ch');
        const btn = card && card.querySelector('[data-action="ol-toggle-aspects"]');
        if (btn) {
          const filled = ASPECTS.filter(function (a) { return (ch.aspects[a.key] || '').trim() !== ''; }).length;
          const arrow = btn.textContent.includes('▲') ? ' ▲' : ' ▼';
          btn.textContent = '🎯 五要素（' + filled + '/' + ASPECTS.length + '）' + arrow;
        }
        save();
      });
    });
  }

  /* ---------- 动作 ---------- */
  WF.action('ol-toggle-preview', function (el) {
    const k = el.dataset.vi + '-' + el.dataset.ci;
    openPreview[k] = !openPreview[k];
    render();
  });

  WF.action('ol-toggle-content', function (el) {
    const k = el.dataset.vi + '-' + el.dataset.ci;
    openContent[k] = !openContent[k];
    render();
  });

  /* ---------- 沉浸写作 AI（Sudowrite 式五模式 + Story Bible 检索联动） ---------- */
  async function olAiRun(mode, ch, ita) {
    const cfg = await WF.db.metaGet('cloudApiConfig');
    if (!cfg || !cfg.baseUrl || !cfg.apiKey) { WF.toast('请先在设置里配置云端 API', 'warn'); return; }
    const selStart = ita.selectionStart || 0, selEnd = ita.selectionEnd || 0;
    const sel = selStart !== selEnd ? ita.value.slice(selStart, selEnd).trim() : '';
    const before = ita.value.slice(Math.max(0, selStart - 1500), selStart);
    const q = (ch.title || '') + ' ' + (ch.outline || '') + ' ' + (ch.pov || '') + ' ' + before.slice(-300);
    let context = '';
    try { context = WF.askworld.pickContext(q, (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); }), 5000); } catch (eCtx) { /* 忽略 */ }
    /* 英文界面：提示词换成英文，AI 用英文写作 */
    const PR = WF.lang === 'zh' ? null : {
      sys: "You are an experienced novelist helping the author write a chapter. Output only the manuscript text: no explanations, no restating of the request, no code fences. Keep the author's voice. Characters, place names and facts must agree with [SETTING MATERIAL].",
      head: function (ch) { return '[CHAPTER TITLE] ' + (ch.title || 'Untitled') + '\n[CHAPTER OUTLINE] ' + (ch.outline || '(none)'); },
      u: {
        continue: function (context, ch, before) {
          return 'Continue naturally for 300 to 500 words from the end of the current text.\n\n[SETTING MATERIAL]\n' + context + '\n\n' + PR.head(ch) + '\n\n[END OF THE CURRENT TEXT]\n' + before.slice(-1200);
        },
        expand: function (context, sel) {
          return 'Expand [THE PASSAGE] with more detail (detail, action, inner thought) to about 2 to 3 times its length. Output the expanded passage only.\n\n[SETTING MATERIAL]\n' + context + '\n\n[THE PASSAGE]\n' + sel;
        },
        describe: function (context, sel) {
          return 'Add sensory description to [THE PASSAGE] (sight, sound, smell, touch, temperature) so the scene feels solid. Output the enriched passage only.\n\n[SETTING MATERIAL]\n' + context + '\n\n[THE PASSAGE]\n' + sel;
        },
        polish: function (context, sel) {
          return 'Polish [THE PASSAGE]: fix awkward wording and improve the prose while keeping every fact and a similar length. Output the polished passage only.\n\n[THE PASSAGE]\n' + sel;
        },
        brainstorm: function (context, ch, before) {
          return 'From the chapter outline and the text so far, suggest 3 different directions the plot could take (numbered, 2 to 3 sentences each).\n\n[SETTING MATERIAL]\n' + context + '\n\n' + PR.head(ch) + '\n\n[END OF THE CURRENT TEXT]\n' + before.slice(-600);
        }
      }
    };
    const sys = PR ? PR.sys : '你是资深小说作家，正在协助作者写一章小说正文。只输出正文内容：不要解释、不要复述要求、不要代码块围栏。保持作者已有文风，人物、地名、事实必须与【设定资料】一致。';
    const MODES = {
      'continue': { label: '续写', needSel: false, u: function () { return PR ? PR.u.continue(context, ch, before) : '请从当前文字的结尾自然续写 300-500 字。\n\n【设定资料】\n' + context + '\n\n【章节标题】' + (ch.title || '未命名') + '\n【本章细纲】' + (ch.outline || '（无）') + '\n\n【当前正文结尾】\n' + before.slice(-1200); } },
      'expand': { label: '扩写', needSel: true, u: function () { return PR ? PR.u.expand(context, sel) : '把【选段】扩写得更细致（细节、动作、心理），长度约为原文 2-3 倍，直接输出扩写后的段落。\n\n【设定资料】\n' + context + '\n\n【选段】\n' + sel; } },
      'describe': { label: '描写', needSel: true, u: function () { return PR ? PR.u.describe(context, sel) : '给【选段】加入五感描写（视觉/听觉/嗅觉/触感/温度），画面更立体。直接输出增强后的段落。\n\n【设定资料】\n' + context + '\n\n【选段】\n' + sel; } },
      'polish': { label: '润色', needSel: true, u: function () { return PR ? PR.u.polish(context, sel) : '润色【选段】：修语病、提升文字质感，保留全部事实，长度与原文相近。直接输出润色后段落。\n\n【选段】\n' + sel; } },
      'brainstorm': { label: '头脑风暴', needSel: false, u: function () { return PR ? PR.u.brainstorm(context, ch, before) : '基于本章细纲和已有正文，给出 3 个不同的剧情走向建议（编号列出，每个 2-3 句）。\n\n【设定资料】\n' + context + '\n\n【章节标题】' + (ch.title || '未命名') + '\n【本章细纲】' + (ch.outline || '（无）') + '\n\n【当前正文结尾】\n' + before.slice(-600); } }
    };
    const m = MODES[mode];
    if (!m) return;
    if (m.needSel && !sel) { WF.toast('先在正文里选中一段文字，再用「' + m.label + '」', 'warn'); return; }
    try {
      const t0 = Date.now();
      const data2 = await WF.fileimport.cloudRequest(cfg, [
        { role: 'system', content: sys },
        { role: 'user', content: m.u() }
      ], function (msg) { WF.progress.show((msg || 'AI 创作中…') + '（' + Math.round((Date.now() - t0) / 1000) + ' 秒）', { cancel: WF.fileimport.cloudCancel }); }, 120000, 1500);
      WF.progress.hide(300);
      let c = data2 && data2.choices && data2.choices[0] && data2.choices[0].message && data2.choices[0].message.content;
      if (Array.isArray(c)) c = c.map(function (p) { return p.text || ''; }).join('');
      const out = String(c || '').trim().replace(/^```(?:markdown|md)?\s*\n?/i, '').replace(/\n?```\s*$/, '');
      if (!out) { WF.toast('AI 没有返回内容，请重试', 'warn'); return; }
      const act = await WF.actionDialog('✍️ AI ' + m.label + '（' + out.length + ' 字）',
        '<div class="ai-suggest-prose" style="max-height:44vh;overflow:auto">' + WF.md(out) + '</div>',
        mode === 'brainstorm'
          ? [{ label: '📋 复制', value: 'copy', kind: 'primary' }, { label: '关闭', value: null, kind: 'ghost' }]
          : [{ label: '✅ 应用到正文', value: 'apply', kind: 'primary' }, { label: '📋 复制', value: 'copy' }, { label: '丢弃', value: null, kind: 'ghost' }]);
      if (act === 'copy') { try { await navigator.clipboard.writeText(out); WF.toast('已复制', 'ok'); } catch (eC) { WF.toast('复制失败，请手动选择', 'warn'); } return; }
      if (act !== 'apply') return;
      if (mode === 'brainstorm') { try { await navigator.clipboard.writeText(out); WF.toast('建议已复制，去正文里挑一条写吧', 'ok'); } catch (eC2) { /* 忽略 */ } return; }
      if (mode === 'continue') {
        const pos = selEnd || ita.value.length;
        const insert = (pos === 0 || ita.value.slice(0, pos).endsWith('\n') ? '' : '\n\n') + out;
        ita.value = ita.value.slice(0, pos) + insert + ita.value.slice(pos);
        ita.selectionStart = ita.selectionEnd = pos + insert.length;
      } else {
        ita.value = ita.value.slice(0, selStart) + out + ita.value.slice(selEnd);
        ita.selectionStart = ita.selectionEnd = selStart + out.length;
      }
      ita.dispatchEvent(new Event('input'));
      WF.toast('✍️ 已应用到正文', 'ok');
    } catch (eAI) {
      WF.progress.hide(300);
      if (!/已取消/.test(eAI.message || '')) WF.toast('AI 创作失败：' + (eAI.message || '未知错误'), 'warn');
    }
  }

  /* ---------- 沉浸写作模式：全屏正文编辑 ---------- */
  WF.action('ol-immersive', function (el) {
    const vi = Number(el.dataset.vi), ci = Number(el.dataset.ci);
    const ch = data.volumes[vi] && data.volumes[vi].chapters && data.volumes[vi].chapters[ci];
    if (!ch) return;
    const ov = document.createElement('div');
    ov.className = 'immersive-overlay';
    ov.innerHTML =
      '<div class="immersive-bar">' +
      '<span class="immersive-title" data-wf-skip>📝 ' + esc(ch.title || WF.t('未命名章节')) + '</span>' +
      '<span class="immersive-wc" id="immersive-wc"></span>' +
      '<button class="btn small" data-action="immersive-close">✕ 退出全屏（Esc）</button>' +
      '</div>' +
      '<div class="immersive-ai">' +
      '<button class="btn small" data-olai="continue" title="从光标处继续写 300-500 字">✍️ 续写</button>' +
      '<button class="btn small" data-olai="expand" title="选中一段，扩写为 2-3 倍长度">📈 扩写</button>' +
      '<button class="btn small" data-olai="describe" title="选中一段，加入五感描写">👁 描写</button>' +
      '<button class="btn small" data-olai="polish" title="选中一段，润色修语病">🪄 润色</button>' +
      '<button class="btn small" data-olai="brainstorm" title="给出 3 个剧情走向建议">💡 头脑风暴</button>' +
      '<span class="e-sub" style="align-self:center">AI 会自动带上世界设定（Story Bible 联动）· 扩写/描写/润色需先选中文字</span>' +
      '</div>' +
      '<textarea class="immersive-ta" placeholder="沉浸写作模式——专心写就好。"></textarea>';
    document.body.appendChild(ov);
    const ita = ov.querySelector('.immersive-ta');
    ov.querySelectorAll('[data-olai]').forEach(function (b) {
      b.addEventListener('click', function () { olAiRun(b.dataset.olai, ch, ita); });
    });
    ita.value = ch.content || '';
    /* 同步回底层数据 + 防抖保存 */
    var saveT = null;
    ita.addEventListener('input', function () {
      /* 写作统计：沉浸写作的字数差值入账 */
      try { WF.wstatTrack(wid(), wordCount(ita.value) - wordCount(ch.content)); } catch (err) { /* 忽略 */ }
      ch.content = ita.value;
      clearTimeout(saveT);
      saveT = setTimeout(function () { save(); }, 400);
      const t2 = Number(ch.target) || 0;
      const w2 = wordCount(ita.value);
      ov.querySelector('.immersive-wc').textContent = t2 > 0 ? w2 + '/' + t2 + ' 字 · ' + Math.min(100, Math.round(w2 / t2 * 100)) + '%' : w2 + ' 字';
    });
    ita.focus();
    /* Esc 退出 */
    function closeIt() {
      save();
      ov.remove();
      document.removeEventListener('keydown', escHandler);
      render();
    }
    function escHandler(e) { if (e.key === 'Escape') { e.stopPropagation(); closeIt(); } }
    ov.querySelector('[data-action="immersive-close"]').addEventListener('click', closeIt);
    document.addEventListener('keydown', escHandler, true);
    setTimeout(function () { ita.focus(); ita.setSelectionRange(ita.value.length, ita.value.length); }, 60);
  });
  WF.action('ol-toggle-aspects', function (el) {
    const k = el.dataset.vi + '-' + el.dataset.ci;
    openAspects[k] = !openAspects[k];
    render();
  });
  WF.action('ol-add-vol', function () {
    data.volumes.push({ id: uid(), title: '', summary: '', chapters: [] });
    saveNow().then(render);
  });
  WF.action('ol-del-vol', function (el) {
    const vi = Number(el.dataset.vi);
    const vol = data.volumes[vi];
    const msg = '删除「' + (vol.title || '卷 ' + (vi + 1)) + '」及其 ' + (vol.chapters || []).length + ' 个章节？';
    WF.confirm(msg).then(function (ok) {
      if (!ok) return;
      data.volumes.splice(vi, 1);
      saveNow().then(render);
    });
  });
  WF.action('ol-add-ch', function (el) {
    const vi = Number(el.dataset.vi);
    data.volumes[vi].chapters.push({ id: uid(), title: '', outline: '', status: '计划中' });
    saveNow().then(render);
  });
  WF.action('ol-del-ch', function (el) {
    data.volumes[Number(el.dataset.vi)].chapters.splice(Number(el.dataset.ci), 1);
    saveNow().then(render);
  });

  /* 章节上移/下移 */
  function swapCh(vi, ci, dir) {
    const chs = data.volumes[vi].chapters;
    const ni = ci + dir;
    if (ni < 0 || ni >= chs.length) return;
    const tmp = chs[ci]; chs[ci] = chs[ni]; chs[ni] = tmp;
    saveNow().then(render);
  }
  WF.action('ol-ch-up', function (el) { swapCh(Number(el.dataset.vi), Number(el.dataset.ci), -1); });
  WF.action('ol-ch-down', function (el) { swapCh(Number(el.dataset.vi), Number(el.dataset.ci), 1); });

  /* ---------- 大纲导出：Markdown / Word(.doc) ---------- */
  async function loadForeshadowForExport() {
    try { return (await WF.db.metaGet('foreshadow_' + wid())) || []; } catch (e) { return []; }
  }
  async function buildMd() {
    const L = [];
    L.push('# ' + WF.t('故事大纲') + '\n');
    if (data.synopsis) L.push(String(data.synopsis).trim() + '\n');
    data.volumes.forEach(function (vol, vi) {
      L.push('\n' + WF.t('## 卷 {0}：{1}', vi + 1, vol.title || WF.t('（未命名卷）')) + '\n');
      if (vol.summary) L.push(String(vol.summary).trim() + '\n');
      (vol.chapters || []).forEach(function (c, ci) {
        L.push('\n### ' + (vi + 1) + '.' + (ci + 1) + ' ' + (c.title || WF.t('（未命名章）')) + WF.t('　[{0}]', WF.t(c.status || '计划中')) + (c.target ? '　' + WF.t('目标 {0} 字', c.target) : '') + '\n');
        if (c.outline) L.push(WF.t('**细纲**：{0}', String(c.outline).trim()) + '\n');
        if (c.content) L.push(String(c.content).trim() + '\n');
      });
    });
    const fs = await loadForeshadowForExport();
    if (fs.length) {
      L.push('\n' + WF.t('## 🎯 伏笔（{0}）', fs.length) + '\n');
      fs.forEach(function (f) {
        L.push('- **' + f.title + '**' + (f.plant ? WF.t('（埋设：{0}', f.plant) : '') + (f.payoff ? (f.plant ? WF.t('，回收：') : WF.t('（回收：')) + f.payoff : '') + (f.plant || f.payoff ? '）' : '') + (f.status === '已回收' ? ' ✅' : '') + (f.note ? '　' + f.note : ''));
      });
    }
    return L.join('\n');
  }
  /* 全书合册：大纲正文之外，把人物表 / 词表 / 成长日志 / 时间线一并装订成册 */
  async function buildBookMd() {
    const L = [await buildMd()];
    const entries = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    const chars = entries.filter(function (e) { return e.type === '角色'; });
    if (chars.length) {
      L.push('\n## ' + WF.t('🧑 人物表') + '\n');
      chars.forEach(function (e) {
        const fkeys = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k] || '').trim(); });
        L.push('- **' + (e.name || WF.t('未命名')) + '**' + (fkeys.length ? WF.t('（{0}）', fkeys.slice(0, 4).map(function (k) { return WF.t('{0}：{1}', WF.fieldLabel(e.type, k), e.fields[k]); }).join(WF.t('；'))) : '') + (Array.isArray(e.aliases) && e.aliases.length ? '　' + WF.t('别名：') + e.aliases.join('/') : ''));
      });
    }
    entries.filter(function (e) { return Array.isArray(e.lexicon) && e.lexicon.length; }).forEach(function (e) {
      L.push('\n' + WF.t('## 📖 词表：{0}', e.name) + '\n');
      e.lexicon.forEach(function (l2) {
        L.push('- **' + l2.word + '** — ' + (l2.meaning || '') + (l2.note ? '（' + l2.note + '）' : ''));
      });
    });
    entries.filter(function (e) { return Array.isArray(e.growthLog) && e.growthLog.length; }).forEach(function (e) {
      L.push('\n' + WF.t('## 🌱 成长日志：{0}', e.name) + '\n');
      e.growthLog.slice().sort(function (a, b) { return WF.wiki.compareEventDates(a.date, b.date); }).forEach(function (g) {
        L.push('- **' + (g.date || WF.t('未记日期')) + '** — ' + String(g.text || '').replace(/\s+/g, ' '));
      });
    });
    const events = entries.filter(function (e) { return e.type === '事件'; }).map(function (e) {
      const d = WF.wiki.eventDateOf(e);
      return { text: d.text || WF.t('未定日期'), key: d.parsed ? d.parsed.key : '~', name: e.name, body: WF.mdPlain(e.body).slice(0, 80) };
    }).sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
    if (events.length) {
      L.push('\n## ' + WF.t('⏳ 时间线（按纪年排序）') + '\n');
      events.forEach(function (ev) {
        L.push('- **' + ev.text + '** ' + ev.name + (ev.body ? ' — ' + ev.body : ''));
      });
    }
    L.push('\n---\n\n*' + WF.t('合册导出于 {0} · 世界锻造 WorldForge', WF.fmtDate(Date.now())) + '*');
    return L.join('\n');
  }
  async function buildWordHtml() {
    const esc = WF.esc;
    let h = '<html><head><meta charset="utf-8"><title>' + esc(WF.t('故事大纲')) + '</title></head><body style="font-family:\'Microsoft YaHei\',SimSun;line-height:1.8">';
    h += '<h1 style="text-align:center">' + esc(WF.t('故事大纲')) + '</h1>';
    if (data.synopsis) h += '<p style="text-indent:2em">' + esc(data.synopsis).replace(/\n/g, '<br>') + '</p>';
    data.volumes.forEach(function (vol, vi) {
      h += '<h2>' + esc(WF.t('卷 {0}：{1}', vi + 1, vol.title || WF.t('（未命名卷）'))) + '</h2>';
      if (vol.summary) h += '<p style="color:#555">' + esc(vol.summary).replace(/\n/g, '<br>') + '</p>';
      (vol.chapters || []).forEach(function (c, ci) {
        h += '<h3>' + (vi + 1) + '.' + (ci + 1) + ' ' + esc(c.title || WF.t('（未命名章）')) + '　<span style="font-size:12px;color:#888">[' + esc(WF.t(c.status || '计划中')) + ']' + (c.target ? ' ' + esc(WF.t('目标 {0} 字', c.target)) : '') + '</span></h3>';
        if (c.outline) h += '<p><b>' + esc(WF.t('细纲：')) + '</b>' + esc(c.outline).replace(/\n/g, '<br>') + '</p>';
        if (c.content) h += '<p>' + esc(c.content).replace(/\n/g, '<br>') + '</p>';
      });
    });
    const fs = await loadForeshadowForExport();
    if (fs.length) {
      h += '<h2>' + esc(WF.t('伏笔清单')) + '</h2><table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-size:14px">';
      h += '<tr><th>' + esc(WF.t('伏笔')) + '</th><th>' + esc(WF.t('埋设')) + '</th><th>' + esc(WF.t('回收')) + '</th><th>' + esc(WF.t('状态')) + '</th></tr>';
      fs.forEach(function (f) {
        h += '<tr><td>' + esc(f.title) + '</td><td>' + esc(f.plant || '—') + '</td><td>' + esc(f.payoff || '—') + '</td><td>' + esc(f.status ? WF.t(f.status) : WF.t('未回收')) + '</td></tr>';
      });
      h += '</table>';
    }
    h += '<p style="color:#aaa;font-size:12px;margin-top:30px">' + esc(WF.t('导出于 {0} · 世界锻造 WorldForge', WF.fmtDate(Date.now()))) + '</p></body></html>';
    return h;
  }
  WF.action('ol-export', async function () {
    const res = await WF.actionDialog('📤 导出大纲',
      '<p>把故事大纲（梗概 / 卷章 / 正文 / 伏笔清单）导出为文档文件。</p>' +
      '<p class="e-sub">Word 文件（.doc）可在 Word / WPS 中直接打开编辑；Markdown 便于粘贴到其他写作工具；<b>全书合册</b>还会附带人物表、词表、成长日志与时间线。</p>',
      [
        { label: '📝 Markdown（.md）', value: 'md', kind: 'primary' },
        { label: '📄 Word（.doc）', value: 'doc' },
        { label: '📚 全书合册（.md）', value: 'book' },
        { label: '取消', value: null, kind: 'ghost' }
      ]);
    if (!res) return;
    const w = await WF.db.get('worlds', WF.app.worldId);
    const base = WF.t('{0}-故事大纲', w ? w.name : WF.t('故事'));
    if (res === 'md') {
      WF.download(base + '.md', await buildMd(), 'text/markdown;charset=utf-8');
    } else if (res === 'book') {
      WF.download(WF.t('{0}-全书合册.md', w ? w.name : WF.t('世界')), await buildBookMd(), 'text/markdown;charset=utf-8');
      WF.toast(WF.t('📚 全书合册已导出（含人物表/词表/成长日志/时间线）'), 'ok');
      return;
    } else {
      WF.download(base + '.doc', await buildWordHtml(), 'application/msword');
    }
    WF.toast(WF.t('大纲已导出'), 'ok');
  });

  WF.action('ol-tab', function (el) {
    olTab = el.dataset.tab || 'main';
    render();
  });

  /* ---------- 情节网格动作 ---------- */
  WF.action('ol-grid-addline', function () {
    const inp = document.getElementById('ol-grid-newline');
    const name = (inp && inp.value || '').trim();
    if (!name) { WF.toast('先填情节线名称', 'warn'); return; }
    if (name.length > 12) { WF.toast('情节线名称建议 12 字以内', 'warn'); return; }
    if (!Array.isArray(data.lines)) data.lines = [];
    if (data.lines.indexOf(name) !== -1 || name === '主线') { WF.toast('这条线已存在', 'warn'); return; }
    data.lines.push(name);
    save(); render();
    WF.toast('情节线「' + name + '」已添加', 'ok');
  });
  WF.action('ol-grid-delline', async function (el) {
    const ln = el.dataset.line;
    if (ln === '主线') return;
    const ok = await WF.confirm('删除情节线「' + ln + '」？线上的章节将归回主线。');
    if (!ok) return;
    data.lines = (data.lines || []).filter(function (x) { return x !== ln; });
    data.volumes.forEach(function (vol) {
      (vol.chapters || []).forEach(function (c) { if (c.line === ln) c.line = '主线'; });
    });
    save(); render();
    WF.toast('情节线已删除', 'ok');
  });
  WF.action('ol-grid-assign', async function (el) {
    const vi = Number(el.dataset.vi), ci = Number(el.dataset.ci);
    const vol = data.volumes[vi];
    const ch = vol && (vol.chapters || [])[ci];
    if (!ch) return;
    let lines = Array.isArray(data.lines) && data.lines.length ? data.lines.slice() : ['主线'];
    (data.volumes || []).forEach(function (v2) { (v2.chapters || []).forEach(function (c2) { if (c2.line && lines.indexOf(c2.line) === -1) lines.push(c2.line); }); });
    if (lines.indexOf('主线') === -1) lines.unshift('主线');
    const res = await WF.openFormModal({
      title: '🎬 「' + (ch.title || '未命名') + '」归属情节线',
      fields: [{ name: 'line', label: '情节线', type: 'select', value: ch.line || '主线', options: lines.map(function (ln) { return { value: ln, label: ln }; }) }]
    });
    if (!res) return;
    ch.line = res.line;
    if (lines.indexOf(res.line) === -1) data.lines.push(res.line);
    await saveNow(); render();
    WF.toast('「' + (ch.title || '未命名') + '」已归入「' + res.line + '」', 'ok');
  });

  /* ---------- 伏笔管理 ---------- */
  WF.action('ol-fs-add', async function () {
    const res = await WF.openFormModal({
      title: '🎯 添加伏笔',
      fields: [
        { name: 'title', label: '伏笔内容', required: true, placeholder: '例如：艾莉娅腰间的青铜罗盘会在雾夜发光' },
        { name: 'plant', label: '埋设位置（卷/章）', placeholder: '例如：第一卷 1.3' },
        { name: 'payoff', label: '计划回收位置', placeholder: '例如：第二卷 2.6' },
        { name: 'note', label: '备注（可选）', placeholder: '回收方式、关联人物…' }
      ],
      submitText: '添加'
    });
    if (!res || !res.title) return;
    await loadFs();
    fsData.push({ id: uid(), title: res.title, plant: res.plant || '', payoff: res.payoff || '', note: res.note || '', status: '未回收' });
    await saveFs();
    render();
  });

  WF.action('ol-fs-status', async function (el) {
    await loadFs();
    const f = fsData.find(function (x) { return x.id === el.dataset.id; });
    if (!f) return;
    f.status = f.status === '已回收' ? '未回收' : '已回收';
    await saveFs();
    render();
  });

  WF.action('ol-fs-edit', async function (el) {
    await loadFs();
    const f = fsData.find(function (x) { return x.id === el.dataset.id; });
    if (!f) return;
    const res = await WF.openFormModal({
      title: '✏️ 编辑伏笔',
      fields: [
        { name: 'title', label: '伏笔内容', required: true, value: f.title },
        { name: 'plant', label: '埋设位置', value: f.plant },
        { name: 'payoff', label: '计划回收位置', value: f.payoff },
        { name: 'note', label: '备注', value: f.note }
      ],
      submitText: '保存'
    });
    if (!res || !res.title) return;
    f.title = res.title; f.plant = res.plant || ''; f.payoff = res.payoff || ''; f.note = res.note || '';
    await saveFs();
    render();
  });

  WF.action('ol-fs-del', async function (el) {
    const ok = await WF.confirm('删除这条伏笔？');
    if (!ok) return;
    await loadFs();
    fsData = fsData.filter(function (x) { return x.id !== el.dataset.id; });
    await saveFs();
    render();
  });

  function toMarkdown() {
    if (!data) return '';
    const L = [];
    if (data.synopsis && data.synopsis.trim()) {
      L.push('## 📜 ' + WF.t('故事梗概') + '\n');
      L.push(data.synopsis.trim() + '\n');
    }
    data.volumes.forEach(function (vol, vi) {
      L.push('## 📚 ' + WF.t('卷 {0}', vi + 1) + (vol.title ? ' · ' + vol.title : '') + '\n');
      if (vol.summary && vol.summary.trim()) L.push(vol.summary.trim() + '\n');
      (vol.chapters || []).forEach(function (ch, ci) {
        L.push('### ' + WF.t('第 {0} 章', ci + 1) + ' ' + (ch.title || '') + WF.t('（{0}）', WF.t(ch.status || '计划中')) + '\n');
        if (ch.aspects) {
          const al = ASPECTS.map(function (a) {
            const v = String(ch.aspects[a.key] || '').trim();
            return v ? '- **' + WF.t(a.label) + '**' + WF.t('：') + v : null;
          }).filter(function (x) { return x; });
          if (al.length) L.push(al.join('\n') + '\n');
        }
        if (ch.outline && ch.outline.trim()) L.push(ch.outline.trim() + '\n');
        if (ch.content && ch.content.trim()) L.push(ch.content.trim() + '\n');
      });
    });
    return L.join('\n');
  }

  return { render: render, toMarkdown: toMarkdown };
})();
