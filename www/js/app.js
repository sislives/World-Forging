/* ============ 世界锻造 · 主控（首页 / 时间线 / 设置 / 世界管理） ============ */
WF.app = (function () {
  const state = { worldId: null, view: 'home' };
  let settingsRenderSeq = 0;

  function wid() { return state.worldId; }
  async function touchWorld() {
    const worldId = state.worldId;
    if (!worldId) return;
    const w = await WF.db.get('worlds', worldId);
    if (w) { w.updatedAt = Date.now(); await WF.db.put('worlds', w); }
    scheduleSummary(worldId);
  }
  /* 世界摘要缓存：条目/地图/关系计数 + 封面缩略图。
     首页渲染只读摘要（KB 级），不再全量加载含大图的地图记录。 */
  function scheduleSummary(worldId) {
    if (!worldId) return;
    clearTimeout(state._sumTimer);
    state._sumTimer = setTimeout(async function () {
      try {
        const entries = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === worldId; });
        const maps = (await WF.db.all('maps')).filter(function (m) { return m.worldId === worldId; });
        const edges = (await WF.db.all('edges')).filter(function (x) { return x.worldId === worldId; });
        let cover = (maps[0] && maps[0].image) || (entries.find(function (e) { return e.cover; }) || {}).cover || '';
        if (cover && cover.length > 1000) {
          cover = await new Promise(function (res) { WF.thumb(cover, 360, res); });
        }
        await WF.db.metaSet('wsum_' + worldId, {
          e: entries.length, m: maps.length, r: edges.length,
          cover: cover, ts: Date.now()
        });
      } catch (e) { console.warn('world summary failed:', e); }
    }, 800);
  }
  async function readSummary(worldId) {
    return (await WF.db.metaGet('wsum_' + worldId)) || null;
  }
  function noWorldHtml() {
    return '<div class="empty" style="padding-top:120px"><div class="big">🌍</div><p>当前没有选中的世界</p>' +
      '<button class="btn primary" data-action="create-world">＋ 新建世界</button></div>';
  }

  /* ---------- 视图切换 ---------- */
  function show(view) {
    if (!document.getElementById('view-' + view)) return;
    state.view = view;
    try { WF.db.metaSet('lastView', view); } catch (eLV) { /* 忽略 */ }
    document.querySelectorAll('main').forEach(function (m) {
      m.classList.toggle('active', m.id === 'view-' + view);
    });
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.view === view);
    });
    renderView();
  }

  function renderView() {
    try {
      _renderViewInner();
    } catch (eRV) {
      console.error('renderView 异常:', eRV);
      const v65 = document.getElementById('view-' + state.view);
      if (v65) v65.innerHTML = '<div class="empty"><div class="big">⚠️</div><p>该视图渲染出错：' + WF.esc(String(eRV && eRV.message || eRV)) + '</p><button class="btn primary" onclick="location.reload()">刷新页面</button></div>';
    }
  }
  function _renderViewInner() {
    switch (state.view) {
      case 'home': renderHome(); break;
      case 'wiki': WF.wiki.render(); break;
      case 'map': WF.mapview.render(); break;
      case 'graph': WF.graph.render(); break;
      case 'calendar':
      if (WF.calendar) WF.calendar.render(); break;
    case 'timeline': renderTimeline(); break;
      case 'stats': renderStats(); break;
      case 'ask': if (WF.askworld) WF.askworld.render(); break;
      case 'settings': renderSettings(); break;
      case 'collab': if (WF.collab) WF.collab.render(); break;
      case 'namegen': if (WF.namegen) WF.namegen.render(); break;
      case 'outline': if (WF.outline) WF.outline.render(); break;
      case 'boards':
      if (WF.boards) WF.boards.render(); break;
    case 'studio': if (WF.studio) WF.studio.render(); break;
    }
  }

  /* ---------- 侧边栏世界选择 ---------- */
  async function renderSidebarWorlds() {
    const sel = document.getElementById('world-select');
    if (!sel) return;
    const worlds = await WF.db.all('worlds');
    worlds.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    /* O-263 应用标题跟随世界名 */
    try {
      /* 标题取自数据而不是下拉框的文字：界面换成别的语言后，下拉框里显示的是译文 */
      const curW = worlds.find(function (w) { return w.id === state.worldId; });
      const baseName = curW && curW.name ? curW.name : WF.t('世界锻造');
      document.title = baseName + ' · WorldForge';
    } catch (eTT) { /* 忽略 */ }
    /* O-233 下拉显示条目数（摘要缓存） */
    const sum233 = {};
    await Promise.all(worlds.map(async function (w) { sum233[w.id] = await readSummary(w.id); }));
    sel.innerHTML = worlds.length ? worlds.map(function (w) {
      const s2 = sum233[w.id] || {};
      const cnt2 = typeof s2.e === 'number' ? WF.esc(WF.t('（{0} 条）', s2.e)) : '';
      return '<option value="' + w.id + '"' + (w.id === state.worldId ? ' selected' : '') + ' data-wf-skip>' + WF.esc(w.name) + cnt2 + '</option>';
    }).join('') : '<option value="">（暂无世界）</option>';
  }

  async function setWorld(id) {
    /* O-194 编辑中切换世界：确认防丢失 */
    if (WF.wiki && WF.wiki.editing && id !== state.worldId) {
      const ok2 = await WF.confirm('正在编辑的条目尚未保存，切换世界将丢失修改。确定切换？');
      if (!ok2) {
        const sel2 = document.getElementById('world-select');
        if (sel2) sel2.value = state.worldId;
        return;
      }
    }
    state.worldId = id;
    await WF.db.metaSet('lastWorld', id);
    if (WF.refreshTypes) await WF.refreshTypes(id);   /* 自定义类型镜像随世界切换 */
    if (WF.loadWorldConsts) await WF.loadWorldConsts(id);
    renderSidebarWorlds();
    renderView();
  }

  /* 侧边栏世界下拉切换（此前从未注册处理函数，下拉一直是死控件） */
  WF.role('world-select', async function (el) {
    if (el.value && el.value !== state.worldId) await setWorld(el.value);
  });

  /* ---------- 首页 ---------- */
  async function renderHome() {
    const v = document.getElementById('view-home');
    const worlds = (await WF.db.all('worlds')).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    /* 首页只读世界摘要缓存（KB 级），不再全量加载含大图的条目/地图记录（多地图世界最重的数据路径） */
    const summaries = {};
    await Promise.all(worlds.map(async function (w) { summaries[w.id] = await readSummary(w.id); }));
    /* 摘要缺失的世界：后台异步重建，完成后若仍在本页则自动刷新一次 */
    const stale = worlds.filter(function (w) { return !summaries[w.id]; });
    if (stale.length) {
      stale.forEach(function (w) { scheduleSummary(w.id); });
      setTimeout(function () { if (state.view === 'home') renderHome(); }, 1800);
    }

    /* 7 天编辑趋势 + 上次编辑相对时间（Kanka 仪表盘式活动信号） */
    const weekMap = {};
    let weekPeeked = false;
    try {
      (await WF.db.peekRaw('entries')).forEach(function (e) {
        if (e.worldId && e.updatedAt > Date.now() - 7 * 86400000) weekMap[e.worldId] = (weekMap[e.worldId] || 0) + 1;
      });
      weekPeeked = true;
    } catch (eW) { /* 忽略 */ }
    const timeAgo = WF.fmtRel;   /* O-80/89 统一相对时间工具 */
    const cards = worlds.map(function (w) {
      const s = summaries[w.id] || { e: '…', m: '…', r: '…', cover: '' };
      const wk = weekPeeked ? weekMap[w.id] : null;
      return '<div class="world-card" data-action="open-world" data-id="' + w.id + '">' +
        '<div class="cover">' + (s.cover ? '<img alt="" src="' + s.cover + '">' : '🌍') + '</div>' +
        '<div class="wc-body"><div class="wc-name" data-wf-skip>' + WF.esc(w.name) + '</div>' +
        '<div class="wc-desc" data-wf-skip>' + WF.esc(w.desc || WF.t('（还没有简介）')) + '</div>' +
        '<div class="wc-meta"><span>📖 ' + s.e + ' 条目</span><span>🗺️ ' + s.m + ' 地图</span><span>🕸️ ' + s.r + ' 关系</span>' +
        (wk ? '<span class="wc-hot">🔥 近7天 +' + wk + '</span>' : '') +
        '<span class="e-sub">✏️ ' + timeAgo(w.updatedAt) + '</span></div></div>' +
        '<div class="wc-ops">' +
        '<button class="btn small primary" data-action="open-world" data-id="' + w.id + '">打开</button>' +
        '<button class="btn small" data-action="rename-world" data-id="' + w.id + '">重命名</button>' +
        '<button class="btn small" data-action="export-world" data-id="' + w.id + '">导出</button>' +
        '<button class="btn small" data-action="export-world-md" data-id="' + w.id + '">MD</button>' +
        '<button class="btn small" data-action="export-world-html" data-id="' + w.id + '" title="导出为单文件网页：发给朋友双击就能看，无需安装本软件">🌐 网页</button>' +
        '<button class="btn small" data-action="export-world-epub" data-id="' + w.id + '" title="导出 EPUB 电子书">📚</button>' +
        '<button class="btn small danger" data-action="delete-world" data-id="' + w.id + '">删除</button>' +
        '</div></div>';
    }).join('');

    v.innerHTML =
      '<div class="hero"><h1><span class="he-e">🌍 </span>世界锻造 WorldForge</h1>' +
      '<p>一站式本地世界观构建工作台：条目图鉴、交互地图、关系图谱、时间线、模板与多窗口实时协作 —— 为小说、TRPG 与 OC 创作而生。</p>' +
      '<div class="badges">' +
      '<span class="badge-unlimit">♾️ 条目数量不限</span>' +
      '<span class="badge-unlimit">♾️ 地图数量不限</span>' +
      '<span class="badge-unlimit">♾️ 图片不限</span>' +
      '<span class="badge-unlimit">♾️ 关系不限</span>' +
      '<span class="badge-unlimit">♾️ 世界数量不限</span>' +
      '<span class="badge-unlimit">💸 全部功能免费</span></div>' +
      '<input class="search-box home-q" id="home-q" placeholder="🔍 快速查找当前世界的条目（回车直达条目图鉴）" style="max-width:520px;margin-top:12px;display:none">' +
      '</div>' +
      '<div class="view-head"><div><h1 style="font-size:18px">我的世界</h1>' +
      '<div class="sub">数据保存在本机浏览器中，可随时导出分享</div></div>' +
      '<div class="head-actions"><button class="btn primary" data-action="create-world">＋ 新建世界</button>' +
      '<button class="btn" data-action="import-world">📥 导入世界文件</button></div></div>' +
      (worlds.length
        ? '<div class="world-grid">' + cards + '</div>'
        : '<div class="empty"><div class="big">🌱</div><p>还没有世界，从一个空白世界或导入文件开始。</p></div>');

    /* O-66 首页快速搜索（仅当前世界有内容时显示） */
    try {
      const hq = v.querySelector('#home-q');
      const curEntries = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === state.worldId; });
      if (hq && curEntries.length) {
        hq.style.display = 'block';
        hq.addEventListener('keydown', function (e2) {
          if (e2.key !== 'Enter') return;
          const q2 = hq.value.trim();
          if (!q2) return;
          WF.wiki.setSearch(q2);
          show('wiki');
        });
      }
    } catch (eHQ) { /* 忽略 */ }

    /* 最近编辑仪表盘：当前世界最近改动的 8 个条目（读缓存，毫秒级） */
    let recentHtml = '';
    if (state.worldId && worlds.length) {
      try {
        const recent = (await WF.db.peekRaw('entries'))
          .filter(function (e) { return e.worldId === state.worldId; })
          .sort(function (a, b) { return b.updatedAt - a.updatedAt; })
          .slice(0, 8);
        if (recent.length) {
          const curName = (worlds.find(function (w) { return w.id === state.worldId; }) || {}).name || '';
          recentHtml = '<div class="home-recent"><div class="box-label" style="margin:18px 0 8px">🕘 最近编辑 — <span data-wf-skip>' + WF.esc(curName) + '</span></div>' +
            '<div class="home-recent-grid">' + recent.map(function (e) {
              const t = WF.typeIcon ? WF.typeIcon(e.type) : '📌';
              return '<div class="home-recent-item" data-wf-skip data-action="recent-open" data-id="' + e.id + '" title="' + WF.esc((e.body || '').replace(/\s+/g, ' ').slice(0, 80)) + '">' +
                '<span class="e-icon">' + t + '</span><span class="hr-name" data-wf-skip>' + WF.esc(e.name) + '</span>' +
                '<span class="e-sub">' + WF.esc(WF.t(WF.fmtRel(e.updatedAt))) + '</span></div>';
            }).join('') + '</div></div>';
          v.insertAdjacentHTML('beforeend', recentHtml);
        }
      } catch (err) { /* 忽略 */ }
    }

    /* 最近编辑条目点击直达 */
  WF.action('recent-open', function (el) { WF.wiki.openEntry(el.dataset.id); });

    /* 写作统计卡片（有数据时才显示） */
    if (state.worldId && WF.wstatRead) {
      try {
        const ws = await WF.wstatRead(state.worldId);
        if (ws.today.plus > 0 || ws.streak > 0) {
          const curW = worlds.find(function (w) { return w.id === state.worldId; });
          let wstatHtml = '<div class="home-recent"><div class="box-label" style="margin:18px 0 8px">✍️ 写作统计 — <span data-wf-skip>' + WF.esc(curW ? curW.name : '') + '</span></div>' +
            '<div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap;padding:8px 12px;background:var(--panel);border-radius:8px;border:1px solid var(--border)">' +
            '<span>今日 <b style="color:var(--accent);font-size:18px">+' + ws.today.plus + '</b> 字</span>' +
            '<span>连续 <b>' + ws.streak + '</b> 天</span>' +
            '<span class="e-sub">90 天累计 +' + ws.total + ' 字</span></div>' +
            WF.wstatBarsHtml(ws) + '</div>';
          v.insertAdjacentHTML('beforeend', wstatHtml);
        }
      } catch (err) { /* 忽略 */ }
    }

  /* 备份提醒：内容较多且超过 7 天未导出时温和提醒一次（每会话最多一次） */
    if (!window.__backupReminded) {
      const totalEntries = worlds.reduce(function (n, w) { const s = summaries[w.id]; return n + (s && typeof s.e === 'number' ? s.e : 0); }, 0);
      if (totalEntries > 30) {
        const last = await WF.db.metaGet('lastExportAt');
        if (!last || Date.now() - last > 7 * 86400000) {
          window.__backupReminded = true;
          setTimeout(function () {
            WF.toast('💾 已创作 ' + totalEntries + ' 条内容，上次备份 ' + (last ? WF.fmtRel(last) : '从未') + '——建议导出世界文件留个底', 'ok');
          }, 1800);
        }
      }
    }
  }

  /* ---------- 时间线 ---------- */
  let tlFilter = '';   /* 时间线筛选：'' = 全部线 */
  let tlSearch = '';   /* 事件关键词搜索 */
  let tlDense = false; /* 紧凑模式：隐藏摘要与序轴 */
  let tlMode = 'lane'; /* lane / chronicle / horizontal / vertical */

  async function renderTimeline() {
    const v = document.getElementById('view-timeline');
    if (!wid()) { v.innerHTML = noWorldHtml(); return; }
    const events = (await WF.db.peekRaw('entries')).filter(function (e) {
      return e.worldId === wid() && e.type === '事件';
    }).map(function (e) { return Object.assign({}, e); });
    /* O-103 无事件时的引导态 */
    if (!events.length) {
      v.innerHTML = '<div class="empty"><div class="big">⏳</div><p>时间线还是空的——给「事件」类条目填上「日期」字段，就会自动排列到这里。</p>' +
        '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px">' +
        '<button class="btn primary" data-action="timeline-new">＋ 新建事件</button>' +
        '<button class="btn" data-action="import-doc">📥 导入文档自动识别事件</button></div></div>';
      return;
    }
    events.forEach(function (e) {
      e._track = (e.fields && e.fields['时间线']) || '主线';
      /* 智能日期：字段为空时自动从名称/正文提取（如“帝国历 727 年”“【裂光战争前3年】”） */
      e._date = WF.wiki.eventDateOf(e);
    });
    events.sort(function (a, b) {
      const ka = a._date.parsed ? a._date.parsed.key : '';
      const kb = b._date.parsed ? b._date.parsed.key : '';
      if (ka && kb && ka !== kb) return ka < kb ? -1 : 1;
      if (!ka !== !kb) return ka ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    /* 全局时序：跨线对齐的基础 */
    events.forEach(function (e, i) { e._gi = i; });
    /* O-111 大时间线自动紧凑 */
    if (events.length > 300 && !tlDense) tlDense = true;

    let tracks = [];
    events.forEach(function (e) { if (tracks.indexOf(e._track) === -1) tracks.push(e._track); });
    if (tracks.indexOf('主线') !== -1) tracks = ['主线'].concat(tracks.filter(function (x) { return x !== '主线'; }));

    const shown = events.filter(function (e) {
      if (tlFilter && e._track !== tlFilter) return false;
      if (tlSearch) {
        const hay = (e.name + ' ' + ((e.fields && e.fields['日期']) || '') + ' ' + WF.mdPlain(e.body || '')).toLowerCase();
        if (hay.indexOf(tlSearch) === -1) return false;
      }
      return true;
    });
    const cols = shown.length;

    const trackLabel = function (track) { return track === '主线' ? WF.esc(WF.t('主线')) : '<span data-wf-skip>' + WF.esc(track) + '</span>'; };
    const chips = [''].concat(tracks).map(function (tr) {
      const label = tr ? trackLabel(tr) : '全部';
      return '<button class="chip' + (tlFilter === tr ? ' on' : '') + '" data-action="timeline-filter" data-track="' + WF.esc(tr) + '">' + label + '</button>';
    }).join('');

    const TRACK_COLORS = ['#7c6cff', '#e8695a', '#3fa87c', '#e8a53a', '#5a9fd4', '#c95a9f', '#6aa84f', '#d4756a'];
    const trackColor = function (tr) { return TRACK_COLORS[tracks.indexOf(tr) % TRACK_COLORS.length]; };

    const card = function (e) {
      const text = WF.mdPlain(e.body).slice(0, 90);
      const date = e._date.text ? '<span data-wf-skip>' + WF.esc(e._date.text) + '</span>' : WF.esc(WF.t('未定日期'));
      const pDur = e._date.parsed && e._date.parsed.endYear != null && e._date.parsed.year != null
        ? ' ' + WF.t('⏳ {0} 年跨度', Math.abs(e._date.parsed.endYear - e._date.parsed.year)) : '';
      const track = e._track || '主线';
      const tc = trackColor(track);
      return '<div class="tl-item' + (tlFilter && e._track !== tlFilter ? ' tl-dim' : '') + '" data-action="timeline-open" data-id="' + WF.esc(e.id) + '" data-hint="' + WF.esc(WF.t('点击打开')) + '" style="border-left:3px solid ' + tc + '">' +
        '<span class="tl-date">📅 ' + date + WF.esc(pDur) + '</span>' +
        '<div class="tl-name" data-wf-skip>' + WF.esc(e.name) + '</div>' +
        (tlFilter === '' && tracks.length > 1 ? '<div class="tl-track-badge" data-action="tl-set-track" data-id="' + e.id + '" title="点击更换所属时间线" style="cursor:pointer;border-color:' + tc + ';color:' + tc + '">🛤 ' + trackLabel(track) + '</div>' : '') +
        (tlDense ? '' : '<div class="tl-excerpt"' + (text ? ' data-wf-skip' : '') + '>' + WF.esc(text || '（无正文）') + '</div>') + '</div>';
    };

    let board = '';
    const dated = shown.filter(function (e) { return !!e._date.text; });
    const undated = shown.filter(function (e) { return !e._date.text; });
    if (events.length && tlMode === 'lane') {
      const grid = '88px repeat(' + cols + ', minmax(150px, 1fr))';
      board = '<div class="tl-lane-scroll"><div class="tl-axis" style="grid-template-columns:' + grid + '"><span></span>' + shown.map(function (e) {
        const d = e._date.text || '未定';
        return '<span class="tl-axis-item"' + (e._date.text ? ' data-wf-skip' : '') + '>' + WF.esc(d.length > 10 ? d.slice(0, 10) + '…' : d) + '</span>';
      }).join('') + '</div><div class="tl-board' + (tlDense ? ' tl-dense' : '') + '" style="grid-template-columns:' + grid + '">';
      tracks.forEach(function (track) {
        board += '<div class="tl-lane' + (tlFilter && tlFilter !== track ? ' tl-dim' : '') + '">' + trackLabel(track) + '<span class="tl-lane-n">' + shown.filter(function (e) { return e._track === track; }).length + '</span></div>';
        shown.forEach(function (e) { board += e._track === track ? card(e) : '<div class="tl-cell"></div>'; });
      });
      board += '</div></div>';
    }
    if (events.length && (tlMode === 'horizontal' || tlMode === 'vertical')) {
      const axisClass = tlMode === 'horizontal' ? 'tl-real-axis tl-horizontal' : 'tl-real-axis tl-vertical';
      if (dated.length) board = '<div class="' + axisClass + '"><div class="tl-axis-line" aria-hidden="true"></div>' + dated.map(function (e, i) {
        const tc = trackColor(e._track || '主线');
        return '<div class="tl-node" style="--tl-track:' + tc + ';--tl-index:' + i + '" data-action="timeline-open" data-id="' + WF.esc(e.id) + '"><span class="tl-node-dot"></span><span class="tl-node-date" data-wf-skip>' + WF.esc(e._date.text) + '</span>' + card(e) + '</div>';
      }).join('') + '</div>';
      if (undated.length) board += '<section class="tl-undated"><h3>未定日期 <span>' + undated.length + '</span></h3><div>' + undated.map(card).join('') + '</div></section>';
    }

    /* 编年视图：按年分组的时间轴列表——事件多时的一屏总览（对标 vvd 时间线缩放） */
    if (events.length && tlMode === 'chronicle') {
      const byYear = {};
      const order = [];
      shown.forEach(function (e) {
        const p = e._date.parsed;
        const ym = p && p.year != null
          ? (p.era || '') + (p.year < 0 ? '前' + (-p.year) : p.year) + '年'
          : '未定日期';
        const ykey = p && p.year != null ? p.key : '~';
        if (!byYear[ym]) { byYear[ym] = { key: ykey, events: [] }; order.push(ym); }
        byYear[ym].events.push(e);
      });
      order.sort(function (a, b) {
        const ka = byYear[a].key, kb = byYear[b].key;
        if (ka !== kb) return ka < kb ? -1 : 1;
        return 0;
      });
      board = '<div class="tl-chron">';
      order.forEach(function (y) {
        board += '<div class="tl-year"><span class="tl-year-badge">📅 ' + WF.esc(y) + '</span><span class="e-sub">' + byYear[y].events.length + ' 事</span></div><div class="tl-year-events">';
        byYear[y].events.forEach(function (e) {
          const tc = trackColor(e._track || '主线');
          const excerpt = WF.mdPlain(e.body).slice(0, 60);
          const date = e._date.text ? '<span data-wf-skip>' + WF.esc(e._date.text) + '</span>' : WF.esc(WF.t('未定日期'));
          board += '<div class="tl-chron-item" data-action="timeline-open" data-id="' + e.id + '" style="border-left:3px solid ' + tc + '">' +
            '<span class="tl-date">' + date + '</span>' +
            '<span class="tl-name" data-wf-skip>' + WF.esc(e.name) + '</span>' +
            (tracks.length > 1 ? '<span class="tl-track-badge" style="border-color:' + tc + ';color:' + tc + '">' + trackLabel(e._track || '主线') + '</span>' : '') +
            '<span class="tl-excerpt" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"' + (excerpt ? ' data-wf-skip' : '') + '>' + WF.esc(excerpt || '（无正文）') + '</span></div>';
        });
        board += '</div>';
      });
      board += '</div>';
    }

    /* 比例视图（对标 World Anvil 带刻度时间线）：事件按时间值真实间距排布，
       单一纪年时横轴按年比例，多纪年或数值过于悬殊时退化为等距但保持时序 */
    if (events.length && tlMode === 'scale') {
      const seq = shown.filter(function (e) { return e._date.parsed; }).sort(function (a, b) {
        return a._date.parsed.key < b._date.parsed.key ? -1 : a._date.parsed.key > b._date.parsed.key ? 1 : 0;
      });
      const undatedScale = shown.filter(function (e) { return !e._date.parsed; });
      if (seq.length) {
        const times = seq.map(function (e) {
          const p = e._date.parsed;
          return (p.year || 0) + ((p.month || 1) - 1) / 12 + ((p.day || 1) - 1) / 365;
        });
        const tmin = Math.min.apply(null, times), tmax = Math.max.apply(null, times);
        const span = tmax - tmin;
        const useProp = span > 0 && seq.length > 2;
        board = '<div class="tl-scale"><div class="tl-scale-line">';
        seq.forEach(function (e, i) {
          const t = useProp ? (times[i] - tmin) / span : (seq.length > 1 ? i / (seq.length - 1) : 0.5);
          const tc = trackColor(e._track || '主线');
          const top = (i % 3) * 44;
          board += '<div class="tl-scale-node" style="left:' + (t * 94 + 3).toFixed(2) + '%;top:' + top + 'px" data-action="timeline-open" data-id="' + WF.esc(e.id) + '" title="点击打开条目">' +
            '<span class="tl-scale-dot" style="--tl-track:' + tc + '"></span>' +
            '<span class="tl-scale-date" data-wf-skip>' + WF.esc((e._date.text || '').slice(0, 14)) + '</span>' +
            '<span class="tl-scale-name" data-wf-skip>' + WF.esc(e.name.slice(0, 16)) + '</span></div>';
        });
        if (useProp) {
          const y0 = Math.floor(tmin), y1 = Math.ceil(tmax);
          const steps = Math.min(8, Math.max(2, Math.round(y1 - y0)));
          for (let s = 0; s <= steps; s++) {
            const yv = y0 + (y1 - y0) * s / steps;
            const pos = ((yv - tmin) / span * 94 + 3).toFixed(2);
            board += '<div class="tl-scale-tick" style="left:' + pos + '%">' + Math.round(yv) + '</div>';
          }
        } else {
          board += '<div class="tl-scale-tick" style="left:3%">最早</div><div class="tl-scale-tick" style="left:97%;transform:none">最晚 →</div>';
        }
        board += '</div></div>';
      } else {
        board = '<div class="empty"><div class="big">📐</div><p>比例视图需要事件带可解析的日期（如「帝国历727年」）。点上方「🪄 补全日期」可自动从名称/正文提取。</p></div>';
      }
      if (undatedScale.length) board += '<section class="tl-undated"><h3>未定日期 <span>' + undatedScale.length + '</span></h3><div>' + undatedScale.map(card).join('') + '</div></section>';
    }

    v.innerHTML =
      '<div class="view-head"><div><h1><span class="he-e">⏳ </span>时间线</h1>' +
      '<div class="sub">按「日期」字段排列事件 · 支持横向与纵向时间轴，以及泳道、编年和比例总览</div></div>' +
      '<div class="head-actions"><input class="search-box" id="tl-search" placeholder="🔍 搜索事件…" style="width:180px;margin-right:8px" autocomplete="off" value="' + WF.esc(tlSearch) + '">' +
      '<div class="tl-view-switch" role="group" aria-label="时间线视图">' +
      [['horizontal','横向'],['vertical','纵向'],['lane','泳道'],['chronicle','编年'],['scale','比例']].map(function (m) { return '<button class="btn' + (tlMode === m[0] ? ' primary' : '') + '" data-action="tl-mode" data-mode="' + m[0] + '" aria-pressed="' + (tlMode === m[0]) + '">' + m[1] + '</button>'; }).join('') + '</div>' +
      '<button class="btn" data-action="tl-dense" title="紧凑模式：隐藏摘要，一屏看更多事件">' + (tlDense ? '🌳 舒适' : '🧬 紧凑') + '</button>' +
      '<button class="btn" data-action="tl-autofill-date" title="扫描事件名称与正文，自动补全缺失的「日期」字段">🪄 补全日期</button>' +
      '<button class="btn primary" data-action="timeline-new">＋ 新建事件</button></div></div>' +
      (tracks.length > 1 || tlFilter ? '<div class="chip-row tl-chips">' + chips + '</div>' : '') +
      (events.length
        ? (shown.length ? board : '<div class="empty"><div class="big">🔍</div><p>没有匹配「<span data-wf-skip>' + WF.esc(tlSearch) + '</span>」的事件。</p></div>')
        : '<div class="empty"><div class="big">⏳</div><p>还没有「事件」类型的条目。创建后按日期自动排成时间线。</p></div>');
    const tlInp = document.getElementById('tl-search');
    if (tlInp) {
      tlInp.addEventListener('input', WF.debounce(function () {
        tlSearch = tlInp.value.trim().toLowerCase();
        renderTimeline();
      }, 220));
      /* 重渲染后恢复焦点与光标位置 */
      if (tlSearch) { tlInp.focus(); tlInp.setSelectionRange(tlInp.value.length, tlInp.value.length); }
    }
  }

  /* ---------- 世界统计（对标 World Anvil Explore / Kanka Dashboard） ---------- */
  async function renderStats() {
    const v = document.getElementById('view-stats');
    if (!v) return;
    if (!wid()) { v.innerHTML = noWorldHtml(); return; }
    const entries = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    const edges = (await WF.db.peekRaw('edges')).filter(function (x) { return x.worldId === wid(); });
    const maps = (await WF.db.peekRaw('maps')).filter(function (x) { return x.worldId === wid(); });
    if (!entries.length) {
      v.innerHTML = '<div class="empty"><div class="big">📊</div><p>当前世界还没有条目——导入文档或新建条目后，这里会展示类型分布、标签热度、待完善清单和孤岛条目。</p>' +
        '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px">' +
        '<button class="btn primary" data-action="import-doc">📥 导入文档</button>' +
        '<button class="btn" data-view="wiki">📖 去新建条目</button></div></div>';
      return;
    }
    const words = entries.reduce(function (s, e) { return s + String(e.body || '').replace(/\s/g, '').length; }, 0);
    const evts = entries.filter(function (e) { return e.type === '事件'; });
    const evDated = evts.filter(function (e) { return WF.wiki.eventDateOf(e).parsed; }).length;

    /* 类型分布 */
    const byType = {};
    entries.forEach(function (e) { const t = e.type || '其他'; byType[t] = (byType[t] || 0) + 1; });
    const maxType = Math.max.apply(null, Object.keys(byType).map(function (t) { return byType[t]; }));
    const typeRows = Object.keys(byType).sort(function (a, b) { return byType[b] - byType[a]; }).map(function (t) {
      const pct = Math.round(byType[t] / entries.length * 100);
      const w = Math.max(4, Math.round(byType[t] / maxType * 100));
      return '<div class="stat-trow" data-action="stats-open-type" data-type="' + WF.esc(t) + '" title="点击到图鉴按该类型筛选">' +
        '<span class="stat-tname">' + WF.typeIcon(t) + ' ' + WF.typeLabelHtml(t) + '</span>' +
        '<span class="stat-tbar"><i style="width:' + w + '%;background:' + WF.typeColor(t) + '"></i></span>' +
        '<span class="stat-tn">' + byType[t] + ' · ' + pct + '%</span></div>';
    }).join('');

    /* 标签热度 Top 14 */
    const byTag = {};
    entries.forEach(function (e) { (e.tags || []).forEach(function (t) { byTag[t] = (byTag[t] || 0) + 1; }); });
    const topTags = Object.keys(byTag).sort(function (a, b) { return byTag[b] - byTag[a]; }).slice(0, 14);

    /* 完成度 */
    const byStatus = { '未设置': 0, '草稿': 0, '完善中': 0, '已完成': 0 };
    entries.forEach(function (e) { byStatus[e.status || '未设置'] = (byStatus[e.status || '未设置'] || 0) + 1; });
    const statusColor = { '已完成': '#3fb26f', '完善中': '#e8a53a', '草稿': '#8b90a5', '未设置': '#6a6f85' };

    /* 被 [[引用]] 次数（正文单遍扫描，避免 O(n²) indexOf） */
    const refCount = {};
    const nameToId = {};
    entries.forEach(function (e) { if (e.name) nameToId[String(e.name).toLowerCase()] = e.id; });
    entries.forEach(function (e) {
      const re = /\[\[\s*([^\][|]+?)\s*\]\]/g;
      const b = e.body || '';
      let m;
      while ((m = re.exec(b))) {
        const id = nameToId[String(m[1]).toLowerCase()];
        if (id && id !== e.id) refCount[id] = (refCount[id] || 0) + 1;
      }
    });
    /* 关系度（edges 表） */
    const deg = {};
    edges.forEach(function (x) {
      if (x.fromId) deg[x.fromId] = (deg[x.fromId] || 0) + 1;
      if (x.toId) deg[x.toId] = (deg[x.toId] || 0) + 1;
    });
    const topDeg = Object.keys(deg).sort(function (a, b) { return deg[b] - deg[a]; }).slice(0, 6);
    const topRef = Object.keys(refCount).sort(function (a, b) { return refCount[b] - refCount[a]; }).slice(0, 6);
    const byId = {};
    entries.forEach(function (e) { byId[e.id] = e; });

    /* 待完善（正文过短）与孤岛（无关系、无引用） */
    const thin = entries.filter(function (e) { return String(e.body || '').replace(/\s/g, '').length < 50; });
    const orphans = entries.filter(function (e) { return !(deg[e.id] > 0) && !(refCount[e.id] > 0) && String(e.body || '').replace(/\s/g, '').length < 50; });
    const recent = entries.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; }).slice(0, 10);

    const rowItem = function (e, extra) {
      return '<div class="stat-row" data-action="wiki-rel-open" data-id="' + WF.esc(e.id) + '" title="点击打开条目">' + WF.typeIcon(e.type) + ' <span data-wf-skip>' + WF.esc(e.name) + '</span>' + (extra || '') + '</div>';
    };
    const card = function (icon, title, body, count) {
      return '<div class="stat-card"><h3>' + icon + ' ' + WF.esc(title) + (count != null ? '<span class="stat-badge">' + count + '</span>' : '') + '</h3>' + body + '</div>';
    };

    const overview = '<div class="stat-nums">' +
      '<div class="stat-num"><b>' + WF.fmtN(entries.length) + '</b><span>条目</span></div>' +
      '<div class="stat-num"><b>' + WF.fmtN(words) + '</b><span>总字数</span></div>' +
      '<div class="stat-num"><b>' + WF.fmtN(edges.length) + '</b><span>关系</span></div>' +
      '<div class="stat-num"><b>' + WF.fmtN(maps.length) + '</b><span>地图</span></div>' +
      '</div>' +
      (evts.length ? '<div class="e-sub" style="margin-top:8px">⏳ 事件 ' + evts.length + ' 个，其中 ' + evDated + ' 个已有可解析日期（' + Math.round(evDated / evts.length * 100) + '%）</div>' : '');

    const statusRows = Object.keys(byStatus).map(function (s2) {
      const n = byStatus[s2];
      const w = Math.max(0, Math.min(100, Math.round(n / entries.length * 100)));
      return '<div class="stat-trow"><span class="stat-tname">' + WF.esc(s2) + '</span>' +
        '<span class="stat-tbar"><i style="width:' + w + '%;background:' + statusColor[s2] + '"></i></span>' +
        '<span class="stat-tn">' + n + '</span></div>';
    }).join('');

    const tagChips = topTags.length ? topTags.map(function (t) {
      return '<span class="tag" data-action="stats-open-tag" data-tag="' + WF.esc(t) + '" title="点击到图鉴按该标签筛选"># <span data-wf-skip>' + WF.esc(t) + '</span> <b>' + byTag[t] + '</b></span>';
    }).join('') : '<p class="e-sub" style="margin:0">还没有标签——编辑条目时用逗号添加。</p>';

    const hubRows = (function () {
      const rel = topDeg.map(function (id) { return byId[id] ? rowItem(byId[id], '<b class="stat-n">' + deg[id] + '</b>') : ''; }).join('');
      const ref = topRef.map(function (id) { return byId[id] ? rowItem(byId[id], '<b class="stat-n">' + refCount[id] + '</b>') : ''; }).join('');
      if (!rel && !ref) return '<p class="e-sub" style="margin:0">还没有关系或 [[双链]]——在详情页「添加关系」，或正文中用 [[条目名]] 引用。</p>';
      return (rel ? '<div class="stat-sub">🤝 关系最多</div>' + rel : '') + (ref ? '<div class="stat-sub">🔗 被引用最多</div>' + ref : '');
    })();

    const thinRows = thin.length
      ? thin.slice(0, 10).map(function (e) { return rowItem(e, '<span class="e-sub">' + String(e.body || '').replace(/\s/g, '').length + ' 字</span>'); }).join('') +
        (thin.length > 10 ? '<div class="e-sub" style="margin-top:6px">…还有 ' + (thin.length - 10) + ' 个</div>' : '')
      : '<p class="e-sub" style="margin:0">没有待完善条目，继续保持 ✅</p>';
    const orphanRows = orphans.length
      ? orphans.slice(0, 10).map(function (e) { return rowItem(e); }).join('') +
        '<div class="e-sub" style="margin-top:6px">孤岛 = 没有关系连线、没有被 [[引用]]、正文也偏短。给它们补充内容或建立关联吧。</div>'
      : '<p class="e-sub" style="margin:0">没有孤岛条目，世界连接度很好 🕸️</p>';

    const recentRows = recent.map(function (e) {
      return rowItem(e, '<span class="e-sub">' + WF.fmtRel(e.updatedAt) + '</span>');
    }).join('');

    v.innerHTML =
      '<div class="view-head"><div><h1><span class="he-e">📊 </span>世界统计</h1>' +
      '<div class="sub">全库实时统计 · 点击类型 / 标签可跳到图鉴按条件筛选，点击条目名直达详情</div></div>' +
      '<div class="head-actions"><button class="btn" data-view="wiki">📖 条目图鉴</button>' +
      '<button class="btn primary" data-action="wiki-new">＋ 新建条目</button></div></div>' +
      '<div class="stat-grid">' +
      card('📦', '总览', overview) +
      card('🏷️', '类型分布', typeRows) +
      card('🚦', '完成度', statusRows) +
      card('#️⃣', '标签热度', tagChips, topTags.length || null) +
      card('🕸️', '连接枢纽', hubRows) +
      card('🍂', '待完善（正文 < 50 字）', thinRows, thin.length || null) +
      card('🏝️', '孤岛条目', orphanRows, orphans.length || null) +
      card('🕘', '最近编辑', recentRows) +
      '</div>';
  }

  /* 统计页点击类型/标签 → 设置图鉴筛选并跳转 */
  WF.action('stats-open-type', function (el) {
    WF.actions['wiki-filter'](el);
    WF.app.show('wiki');
  });
  WF.action('stats-open-tag', function (el) {
    WF.actions['wiki-tag'](el);
    WF.app.show('wiki');
  });

  WF.action('timeline-new', async function () {
    if (!wid()) return;
    const res = await WF.openFormModal({
      title: '新建事件',
      fields: [
        { name: 'name', label: '事件名称', required: true },
        { name: 'date', label: '日期（可自由格式）', placeholder: '第三纪元 1024 年' },
        { name: 'track', label: '所属时间线（主线 / 支线名…）', value: '主线' },
        { name: 'body', label: '正文', type: 'textarea', rows: 6 }
      ]
    });
    if (!res) return;
    const t = WF.TYPES['事件'];
    const e = {
      id: WF.uid(), worldId: wid(), name: res.name, type: '事件', tags: [],
      fields: { '日期': res.date || '', '时间线': (res.track || '主线') }, cover: WF.makeCover(res.name, t.color, t.icon),
      body: res.body || '', favorite: false, createdAt: Date.now(), updatedAt: Date.now()
    };
    await WF.db.put('entries', e);
    await touchWorld();
    WF.wiki.openEntry(e.id);
  });

  WF.action('timeline-open', function (el) { WF.wiki.openEntry(el.dataset.id); });

  /* 🪄 一键补全日期：扫描事件名称/正文，为缺失「日期」字段的事件自动提取写入 */
  WF.action('tl-autofill-date', async function () {
    const list = (await WF.db.peekRaw('entries')).filter(function (e) {
      return e.worldId === wid() && e.type === '事件' && !((e.fields && e.fields['日期']) || '').trim();
    });
    let filled = 0, scanned = list.length;
    for (const e of list) {
      const g = WF.wiki.guessEventDate(e);
      if (!g) continue;
      e.fields = e.fields || {};
      e.fields['日期'] = g;
      e.updatedAt = Date.now();
      await WF.db.put('entries', e);
      filled++;
    }
    WF.toast(filled
      ? '🪄 已为 ' + filled + ' 个事件自动补全日期（共扫描 ' + scanned + ' 个缺日期事件）'
      : '没有找到可提取的日期——事件名称或正文中需要含「X年」「X月X日」等时间写法',
      filled ? 'ok' : 'warn');
    renderTimeline();
  });

  WF.action('timeline-filter', function (el) {
    tlFilter = el.dataset.track || '';
    renderTimeline();
  });

  /* 紧凑/舒适密度切换 */
  WF.action('tl-dense', function () {
    tlDense = !tlDense;
    renderTimeline();
  });

  /* 横向 / 纵向 / 泳道 / 编年视图切换 */
  WF.action('tl-mode', function (el) {
    tlMode = el.dataset.mode || 'lane';
    renderTimeline();
  });

  /* 快捷改线：点卡片上的线徽章，弹出目标线选择 */
  WF.action('tl-set-track', async function (el) {
    const e = await WF.db.get('entries', el.dataset.id);
    if (!e) return;
    const cur = (e.fields && e.fields['时间线']) || '主线';
    const existing = [];
    (await WF.db.peekRaw('entries')).forEach(function (x) {
      if (x.worldId !== wid() || x.type !== '事件') return;
      const tr = (x.fields && x.fields['时间线']) || '主线';
      if (existing.indexOf(tr) === -1) existing.push(tr);
    });
    if (existing.indexOf('主线') === -1) existing.unshift('主线');
    const res = await WF.openFormModal({
      title: '更换「' + (e.name || '事件') + '」所属时间线',
      fields: [
        { name: 'track', label: '目标线', type: 'select', value: cur, options: existing.map(function (tr) { return { value: tr, label: tr }; }) },
        { name: 'newTrack', label: '或新建线（填写则优先）', placeholder: '例如：番外线' }
      ],
      submitText: '🛤 移动'
    });
    if (!res) return;
    const target = (res.newTrack || '').trim() || res.track;
    if (!target || target === cur) return;
    if (!e.fields) e.fields = {};
    e.fields['时间线'] = target;
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    WF.toast('「' + e.name + '」已移至「' + target + '」线', 'ok');
    renderTimeline();
  });

  /* ---------- 世界管理 ---------- */
  WF.action('open-world', async function (el) {
    await setWorld(el.dataset.id);
    show('wiki');
  });

  WF.action('create-world', async function () {
    const res = await WF.openFormModal({
      title: '新建世界',
      fields: [{ name: 'name', label: '世界名称', required: true, placeholder: '例如：艾瑟兰大陆' },
               { name: 'desc', label: '简介（可选）', type: 'textarea', rows: 3 }]
    });
    if (!res) return;
    const w = { id: WF.uid(), name: res.name, desc: res.desc || '', createdAt: Date.now(), updatedAt: Date.now() };
    await WF.db.put('worlds', w);
    WF.toast('世界已创建', 'ok');
    await setWorld(w.id);
    show('home');
  });

  WF.action('rename-world', async function (el) {
    const w = await WF.db.get('worlds', el.dataset.id);
    if (!w) return;
    const res = await WF.openFormModal({
      title: '编辑世界信息',
      fields: [{ name: 'name', label: '名称', value: w.name, required: true },
               { name: 'desc', label: '简介', type: 'textarea', rows: 3, value: w.desc || '' }]
    });
    if (!res) return;
    w.name = res.name; w.desc = res.desc || ''; w.updatedAt = Date.now();
    await WF.db.put('worlds', w);
    renderSidebarWorlds(); renderView();
  });

async function deleteWorld(id) {
    const w = await WF.db.get('worlds', id);
    if (!w) return;
    const ok = await WF.confirm('确定删除世界「' + w.name + '」？其中的条目、地图、关系将一并删除。\n（整个世界将进入回收站，30 天内可在 设置 → 回收站 恢复）');
    if (!ok) return;
    const packedEntries = (await WF.db.all('entries')).filter(function (e) { return e.worldId === id; });
    await WF.db.trashPut('world', { world: w, entries: packedEntries }, { entryCount: packedEntries.length });
    await WF.db.delWhere('entries', function (e) { return e.worldId === id; });
    await WF.db.delWhere('maps', function (m) { return m.worldId === id; });
    await WF.db.delWhere('edges', function (x) { return x.worldId === id; });
    const entryIdSet = {};
    (await WF.db.all('entries')).forEach(function (e) { if (e.worldId === id) entryIdSet[e.id] = true; });
    await WF.db.delWhere('entryCovers', function (r) { return entryIdSet[r.id]; });
    /* 世界专属 meta 一并删除（故事大纲/伏笔/灵感/检查清单），避免残留垃圾 */
    const metas = await packWorldMeta(id);
    for (const m of metas) await WF.db.del('meta', m.key);
    await WF.db.del('worlds', id);
    WF.toast('世界已删除（30 天内可在回收站恢复）');
    if (state.worldId === id) {
      const worlds = await WF.db.all('worlds');
      state.worldId = worlds.length ? worlds.sort(function (a, b) { return b.updatedAt - a.updatedAt; })[0].id : null;
      if (state.worldId) await WF.db.metaSet('lastWorld', state.worldId);
      if (WF.loadWorldConsts) await WF.loadWorldConsts(state.worldId);
    }
    renderSidebarWorlds(); renderView();
  }
  /* O-53 取名器一键复制全部结果 */
  WF.action('namegen-copy-all', async function () {
    const names = Array.prototype.map.call(document.querySelectorAll('#ng-results .ng-item'), function (it) {
      const nm = it.querySelector('.ng-name, b, strong');
      return nm ? nm.textContent.trim() : it.textContent.trim().split('\n')[0];
    }).filter(Boolean);
    if (!names.length) { WF.toast('还没有生成结果', 'warn'); return; }
    try { await navigator.clipboard.writeText(names.join('\n')); WF.toast('已复制 ' + names.length + ' 个名字', 'ok'); }
    catch (e) { WF.toast('复制失败', 'warn'); }
  });

  /* O-138 移动端聚焦输入时滚到可视中心（防软键盘遮挡） */
  document.addEventListener('focusin', function (e2) {
    if (window.innerWidth > 950) return;
    const t2 = e2.target;
    if (!t2 || !/^(TEXTAREA|INPUT|SELECT)$/.test(t2.tagName)) return;
    setTimeout(function () {
      try { t2.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e3) { /* 忽略 */ }
    }, 250);
  });

  /* O-99 弹窗内按 Enter 触发主按钮 */
  document.addEventListener('keydown', function (e2) {
    if (e2.key !== 'Enter') return;
    const dlg2 = document.querySelector('dialog[open]');
    if (!dlg2) return;
    const ae2 = document.activeElement;
    if (!ae2 || (ae2.tagName !== 'INPUT' && ae2.tagName !== 'SELECT')) return;
    if (ae2.tagName === 'SELECT') return;
    const primary = dlg2.querySelector('button.primary, [data-action="form-ok"], .form-ok');
    if (primary) { e2.preventDefault(); primary.click(); }
  });

  /* O-67 关于弹窗（版本 / 快捷键速查） */
  WF.action('wf-about', async function () {
    await WF.actionDialog('🌍 关于 世界锻造 WorldForge',
      '<p><b>v' + WF.assetVersion + '</b> · 全功能解锁 · 本地优先 · 数量无限制 · 无订阅</p>' +
      '<div class="box-label" style="margin:10px 0 6px">⌨️ 快捷键速查</div>' +
      '<table style="width:100%;font-size:13px;border-collapse:collapse">' +
      '<tr><td style="padding:4px 0"><kbd>Ctrl</kbd>+<kbd>K</kbd></td><td>快速跳转（支持 #标签 / > 命令）</td></tr>' +
      '<tr><td style="padding:4px 0"><kbd>N</kbd></td><td>新建条目（条目图鉴视图）</td></tr>' +
      '<tr><td style="padding:4px 0"><kbd>/</kbd></td><td>聚焦当前视图搜索框</td></tr>' +
      '<tr><td style="padding:4px 0"><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>保存正在编辑的条目</td></tr>' +
      '<tr><td style="padding:4px 0"><kbd>Ctrl</kbd>+<kbd>E</kbd></td><td>编辑当前条目</td></tr>' +
      '<tr><td style="padding:4px 0"><kbd>Ctrl</kbd>+<kbd>F</kbd></td><td>聚焦搜索</td></tr>' +
      '<tr><td style="padding:4px 0"><kbd>Ctrl</kbd>+<kbd>1~7</kbd></td><td>切换视图</td></tr>' +
      '<tr><td style="padding:4px 0"><kbd>双击</kbd></td><td>列表条目=直接编辑 · 图谱节点=打开条目 · 地图标记=打开关联条目</td></tr>' +
      '</table>' +
      '<p class="e-sub" style="margin-top:10px">数据 100% 存于本机，可随时导出 JSON / Markdown / EPUB / 单文件网页。</p>' +
      '<p class="e-sub" id="wf-usage">💾 存储用量计算中…</p>' +
      '<p class="e-sub" id="wf-build">构建：' + (document.querySelector('meta[name="wf-build"]') ? document.querySelector('meta[name="wf-build"]').content : '开发版') + (navigator.userAgent.match(/Chrome\/(\d+)/) ? ' · WebView ' + navigator.userAgent.match(/Chrome\/(\d+)/)[1] : '') + '</p>' +
      '<table style="width:100%;font-size:12.5px;border-collapse:collapse;margin-top:8px">' +
      '<tr style="color:var(--muted)"><td style="padding:3px 0"></td><td>本应用</td><td>vvd/WA 等订阅制</td></tr>' +
      '<tr><td style="padding:3px 0">价格</td><td>✅ 全功能免费</td><td>免费受限 · $5.75~29/月</td></tr>' +
      '<tr><td style="padding:3px 0">数据</td><td>✅ 本机+全格式导出</td><td>云端锁定</td></tr>' +
      '<tr><td style="padding:3px 0">离线</td><td>✅ 完全离线</td><td>❌ 需联网</td></tr>' +
      '<tr><td style="padding:3px 0">数量</td><td>✅ 无限</td><td>免费档 20 文档/100MB</td></tr>' +
      '</table>',
      [{ label: '👁 新手引导', value: 'guide' }, { label: '好的', value: null, kind: 'primary' }]);
    if (act2 === 'guide') { showWelcome(); return; }
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        const u2 = document.getElementById('wf-usage');
        if (u2 && est.usage != null) {
          const mb = function (b2) { return b2 > 1048576 ? (b2 / 1048576).toFixed(1) + ' MB' : Math.round(b2 / 1024) + ' KB'; };
          u2.textContent = '💾 已用 ' + mb(est.usage) + (est.quota ? ' / 配额约 ' + mb(est.quota) : '');
        }
      }
    } catch (eU) { /* 忽略 */ }
  });

  /* O-252 取名器收藏导出/清空 */
  WF.action('namegen-fav-export', function () {
    let favs2 = [];
    try { favs2 = JSON.parse(localStorage.getItem('namegen_favs') || '[]'); } catch (e) { favs2 = []; }
    if (!favs2.length) { WF.toast('收藏夹为空', 'warn'); return; }
    const lines2 = favs2.map(function (x2) { return typeof x2 === 'string' ? x2 : (x2.name || x2.text || JSON.stringify(x2)); });
    WF.download(WF.t('取名器收藏.txt'), lines2.join('\n'), 'text/plain');
    WF.toast(WF.t('已导出 {0} 个收藏', lines2.length), 'ok');
  });
  WF.action('namegen-fav-clear', async function () {
    const ok2 = await WF.confirm('清空取名器收藏夹？（不可恢复）');
    if (!ok2) return;
    try { localStorage.setItem('namegen_favs', '[]'); } catch (e) { /* 忽略 */ }
    WF.toast('收藏已清空', 'ok');
    if (WF.namegen && WF.namegen.render) await WF.namegen.render();
  });

  /* O-254 灵感工坊导出 */
  WF.action('studio-export', async function () {
    const wid2 = WF.app.worldId;
    const ideas2 = (await WF.db.metaGet('ideas_' + wid2)) || [];
    const check2 = (await WF.db.metaGet('wbcheck_' + wid2)) || [];
    const FENCE = String.fromCharCode(96, 96, 96);
    const L2 = [WF.t('# 灵感工坊导出') + '\n'];
    L2.push('\n## ' + WF.t('💡 灵感碎片') + '\n');
    (Array.isArray(ideas2) ? ideas2 : []).forEach(function (x2) {
      if (x2 && typeof x2 === 'object') L2.push('- ' + (x2.text || x2.content || JSON.stringify(x2)));
      else L2.push('- ' + String(x2));
    });
    L2.push('\n## ' + WF.t('✅ 世界观检查清单') + '\n');
    L2.push(FENCE + 'json\n' + JSON.stringify(check2, null, 2) + '\n' + FENCE);
    WF.download(WF.t('灵感工坊-{0}.md', WF.fmtDate(Date.now())), L2.join('\n'), 'text/markdown');
    WF.toast(WF.t('灵感工坊已导出'), 'ok');
  });

  WF.action('delete-world', function (el) { deleteWorld(el.dataset.id); });
  WF.action('delete-current', function () { if (state.worldId) deleteWorld(state.worldId); });

  /* ---------- 导出 / 导入 ---------- */
  /* 世界专属 meta 键前缀：故事大纲/伏笔/灵感/检查清单随世界一起导出、删除 */
  /* O-217 扩展世界专属 meta：自定义类型/日历/便签/写作统计/列表偏好随世界导出导入（此前会丢） */
  const WORLD_META_PREFIXES = ['storyOutline_', 'foreshadow_', 'ideas_', 'wbcheck_', 'customTypes_', 'calendar_', 'scratch_', 'wsum_', 'wikiSort_', 'wikiView_', 'worldConst_', 'askHistory_'];

  async function packWorldMeta(id) {
    const all = await WF.db.all('meta');
    return all.filter(function (m) {
      const k = String(m.key);
      return WORLD_META_PREFIXES.some(function (p) { return k.indexOf(p) === 0 && k.slice(p.length) === id; });
    });
  }

  async function packWorld(id) {
    const w = await WF.db.get('worlds', id);
    if (!w) return null;
    const entriesAll = (await WF.db.peekRaw('entries')).map(function (e) { return Object.assign({}, e); });
    /* 导出时把拆分出去的完整封面合并回条目内联（保持导出格式向后兼容） */
    const coverMap = {};
    (await WF.db.all('entryCovers')).forEach(function (r) { coverMap[r.id] = r.image; });
    entriesAll.forEach(function (e) { if (!e.cover && coverMap[e.id]) e.cover = coverMap[e.id]; });
    const idSet = {};
    entriesAll.forEach(function (e) { if (e.worldId === id) idSet[e.id] = true; });
    return {
      world: w,
      entries: entriesAll.filter(function (e) { return e.worldId === id; }),
      maps: (await WF.db.all('maps')).filter(function (m) { return m.worldId === id; }),
      edges: (await WF.db.all('edges')).filter(function (x) { return x.worldId === id; }),
      meta: await packWorldMeta(id)
    };
  }

  WF.action('export-world', async function (el) {
    const p = await packWorld(el.dataset.id || state.worldId);
    if (!p) return;
    WF.download(WF.t('世界锻造-{0}-{1}.json', p.world.name, new Date().toISOString().slice(0, 10)),
      JSON.stringify({ format: 'worldforge-world', version: 1, exportedAt: Date.now(), world: p.world, entries: p.entries, maps: p.maps, edges: p.edges, meta: p.meta || [], covers: p.covers || [] }));
    await WF.db.metaSet('lastExportAt', Date.now());
    WF.toast('已导出', 'ok');
  });
  /* 导出当前世界为 Markdown 文稿（可直接粘贴进写作工具） */
  WF.action('export-world-md', async function (el) {
    const pk = await packWorld(el.dataset.id || state.worldId);
    if (!pk) { WF.toast('未找到世界', 'warn'); return; }
    const w = pk.world;
    const L = [];
    L.push('# ' + w.name + '\n');
    if (w.desc) L.push('> ' + String(w.desc).replace(/\n/g, '\n> ') + '\n');
    L.push(WF.t('> 导出于 {0} · 世界锻造 WorldForge', WF.fmtDate(Date.now())) + '\n');
    L.push(WF.t('> 共 {0} 条目 · {1}', pk.entries.length, (pk.world && pk.world.name || '')) + '\n');
    if (pk.entries.length) {
      L.push('\n## ' + WF.t('目录') + '\n');
      pk.entries.forEach(function (e2, i2) { L.push((i2 + 1) + '. ' + (e2.name || WF.t('未命名'))); });
      L.push('');
    }

    /* 从实际条目收集类型，保留内置类型顺序，自定义类型排在「其他」之前。 */
    const groups = new Map();
    pk.entries.forEach(function (e) {
      const type = e.type || '其他';
      if (!groups.has(type)) groups.set(type, []);
      groups.get(type).push(e);
    });
    const builtInTypes = Object.keys(WF.TYPES).filter(function (type) { return type !== '其他'; });
    const customTypes = Array.from(groups.keys()).filter(function (type) {
      return !Object.prototype.hasOwnProperty.call(WF.TYPES, type);
    }).sort(function (a, b) { return a.localeCompare(b, WF.locale()); });
    const typeMeta = (pk.meta || []).find(function (m) { return m.key === 'customTypes_' + w.id; });
    const customIcons = new Map((typeMeta && Array.isArray(typeMeta.value) ? typeMeta.value : []).filter(Boolean).map(function (info) {
      return [info.name, info.icon];
    }));
    const events = WF.wiki.eventIndex(pk.entries);
    L.push(WF.t('## 📖 条目（{0}）', pk.entries.length) + '\n');
    builtInTypes.concat(customTypes, '其他').forEach(function (type) {
      if (!groups.has(type)) return;
      const icon = Object.prototype.hasOwnProperty.call(WF.TYPES, type) ? WF.TYPES[type].icon : customIcons.get(type);
      L.push('### ' + (icon ? icon + ' ' : '') + WF.typeLabel(type) + '\n');
      groups.get(type).forEach(function (e) {
        L.push('#### ' + e.name + '\n');
        const tags = e.tags || [];
        if (tags.length) L.push(WF.t('**标签**：{0}', tags.join(WF.t('、'))) + '\n');
        const fk = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k] == null ? '' : e.fields[k]).trim() !== ''; });
        if (fk.length) {
          fk.forEach(function (k) { L.push(WF.t('- **{0}**：{1}', WF.fieldLabel(e.type, k), e.fields[k])); });
          L.push('');
        }
        const history = WF.wiki.currencyHistoryMarkdown(e, events);
        if (history) L.push(history + '\n');
        if (e.body) L.push(String(e.body).trim() + '\n');
      });
    });

    /* 地图 */
    if (pk.maps.length) {
      L.push(WF.t('## 🗺️ 地图（{0}）', pk.maps.length) + '\n');
      pk.maps.forEach(function (m) {
        L.push(WF.t('- **{0}**：{1} 个标记{2}', m.name, (m.markers || []).length,
          (m.markers || []).length ? WF.t('（{0}）', m.markers.map(function (x) { return x.name; }).join(WF.t('、'))) : ''));
      });
      L.push('');
    }

    /* 关系 */
    if (pk.edges.length) {
      L.push(WF.t('## 🔗 关系（{0}）', pk.edges.length) + '\n');
      const nameOf = {};
      pk.entries.forEach(function (e) { nameOf[e.id] = e.name; });
      pk.edges.forEach(function (x) {
        const a = nameOf[x.fromId] || x.fromId;
        const b = nameOf[x.toId] || x.toId;
        L.push(WF.t('- {0} —[{1}]→ {2}', a, x.label || WF.t('关联'), b));
      });
      L.push('');
    }

    try {
      if (WF.outline) {
        const olMd = WF.outline.toMarkdown();
        if (olMd) L.push(olMd);
      }
    } catch (e) { /* 大纲可选 */ }
    WF.download(WF.t('世界锻造-{0}.md', w.name), L.join('\n'));
    WF.toast('Markdown 已导出', 'ok');
  });

  WF.action('export-current', function () {
    if (!state.worldId) { WF.toast('当前没有世界', 'warn'); return; }
    WF.actions['export-world']({ dataset: {} });
  });

  WF.action('import-world', function () {
    if (document.getElementById('import-file')) document.getElementById('import-file').click();
  });

  WF.role('import-file', async function (el) {
    const file = el.files && el.files[0];
    if (!file) return;
    const text = await file.text();
    el.value = '';
    let data;
    try { data = JSON.parse(text); } catch (e) {
      const fn = (file.name || '').toLowerCase();
      WF.toast(fn.indexOf('.json') >= 0 ? '文件解析失败（可能已损坏）' : '请选择 .json 世界文件（当前：' + (file.name || '未知文件') + '）', 'warn');
      return;
    }
    const packs = [];
    if (data && data.format === 'worldforge-world') packs.push(data);
    else if (data && data.format === 'worldforge-backup' && Array.isArray(data.packs)) packs.push.apply(packs, data.packs);
    else { WF.toast('这不是世界锻造导出的文件', 'warn'); return; }
    /* O-221 导入预览统计 + O-220 冲突策略（共存/替换/跳过） */
    const worldsNow = await WF.db.all('worlds');
    const nameSet = {};
    worldsNow.forEach(function (w) { nameSet[w.name] = w.id; });
    let entryCount = 0, conflict = 0;
    packs.forEach(function (p) {
      entryCount += (p.entries || []).length;
      if (p.world && nameSet[p.world.name]) conflict++;
    });
    let strategy = 'coexist';
    if (conflict > 0) {
      const r220 = await WF.openFormModal({
        title: '📥 导入策略（检测到 ' + conflict + ' 个同名世界）',
        fields: [{ name: 'st', label: '同名世界处理方式', type: 'select', value: 'coexist', options: [
          { value: 'coexist', label: '共存：新世界自动重命名（原世界不动）' },
          { value: 'replace', label: '替换：删除旧同名世界后导入（旧世界进回收站）' },
          { value: 'skip', label: '跳过：不导入同名世界' }
        ] }],
        submitText: '开始导入（共 ' + packs.length + ' 个世界 / ' + entryCount + ' 条目）'
      });
      if (!r220) return;
      strategy = r220.st || 'coexist';
    } else {
      WF.toast('准备导入：' + packs.length + ' 个世界 / ' + entryCount + ' 条目', 'ok');
    }
    let skipped = 0;
    for (const p of packs) {
      if (strategy === 'skip' && p.world && nameSet[p.world.name]) { skipped++; continue; }
      if (strategy === 'replace' && p.world && nameSet[p.world.name]) await deleteWorld(nameSet[p.world.name]);
      await insertPack(p);
    }
    WF.toast('已导入 ' + (packs.length - skipped) + ' 个世界' + (skipped ? '（跳过 ' + skipped + ' 个同名）' : ''), 'ok');
    renderSidebarWorlds();
    show('home');
  });

  async function insertPack(p) {
    const widNew = WF.uid();
    const idMap = Object.create(null);
    const eventIds = new Map();
    const oldId = p.world && p.world.id;
    const worlds = await WF.db.all('worlds');
    let name = (p.world && p.world.name) || '未命名世界';
    let i = 2;
    while (worlds.find(function (w) { return w.name === name; })) { name = ((p.world && p.world.name) || '未命名世界') + ' (' + i + ')'; i++; }
    const world = Object.assign({}, p.world || {}, { id: widNew, name: name, desc: (p.world && p.world.desc) || '', createdAt: Date.now(), updatedAt: Date.now() });
    const entries = (p.entries || []).filter(function (e) { return e && typeof e === 'object'; }).map(function (e) {
      const nid = WF.uid();
      if (e.id != null) {
        idMap[e.id] = nid;
        if (e.type === '事件' && (!oldId || !e.worldId || e.worldId === oldId)) eventIds.set(e.id, nid);
      }
      return Object.assign({}, e, { id: nid, worldId: widNew, name: e.name || '未命名条目', type: e.type || '其他' });
    });
    entries.forEach(function (e) {
      if (!Array.isArray(e.currencyHistory)) return;
      e.currencyHistory = e.currencyHistory.filter(function (row) {
        return row && typeof row === 'object' && !Array.isArray(row);
      }).map(function (row) {
        return Object.assign({}, row, { id: row.id || WF.uid(), eventId: eventIds.get(row.eventId) || null });
      });
    });
    const maps = (p.maps || []).map(function (m) {
      return Object.assign({}, m, {
        id: WF.uid(), worldId: widNew,
        markers: (m.markers || []).map(function (mk) {
          return Object.assign({}, mk, { id: WF.uid(), entryId: mk.entryId ? (idMap[mk.entryId] || null) : null });
        })
      });
    });
    const edges = (p.edges || []).map(function (x) {
      return Object.assign({}, x, { id: WF.uid(), worldId: widNew, fromId: idMap[x.fromId], toId: idMap[x.toId] });
    }).filter(function (x) { return x.fromId && x.toId; });
    await WF.db.put('worlds', world);
    const coverRecs = [];
    for (const e of entries) {
      const sp = await WF.splitCover(e);
      if (sp.coverRec) coverRecs.push(sp.coverRec);
    }
    if (coverRecs.length) await WF.db.putMany('entryCovers', coverRecs);
    await WF.db.putMany('entries', entries);
    await WF.db.putMany('maps', maps);
    await WF.db.putMany('edges', edges);
    /* 恢复世界专属 meta（故事大纲/伏笔/灵感/检查清单），key 中的旧世界 id 映射为新 id */
    for (const m of p.meta || []) {
      let nk = String(m.key);
      (WORLD_META_PREFIXES || []).forEach(function (p2) {
        if (nk.indexOf(p2) === 0 && nk.slice(p2.length) === oldId) nk = p2 + widNew;
      });
      let value = m.value;
      if (nk === 'askHistory_' + widNew && Array.isArray(value)) {
        value = value.map(function (turn) {
          return Object.assign({}, turn, { src: (Array.isArray(turn.src) ? turn.src : []).map(function (source) {
            return Object.assign({}, source, { id: idMap[source.id] || '' });
          }).filter(function (source) { return source.id; }) });
        });
      }
      await WF.db.put('meta', { key: nk, value: value });
    }
    state.worldId = widNew;
    await WF.db.metaSet('lastWorld', widNew);
    if (WF.refreshTypes) await WF.refreshTypes(widNew);
    if (WF.loadWorldConsts) await WF.loadWorldConsts(widNew);
    return widNew;
  }

  /* ---------- 设置 ---------- */
  function fmtBytes(n) {
    if (!n && n !== 0) return '—';
    if (n > 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    return (n / 1048576).toFixed(1) + ' MB';
  }

  async function renderSettings() {
    const renderSeq = ++settingsRenderSeq;
    const v = document.getElementById('view-settings');
    const theme = document.body.dataset.theme || 'dark';
    const mentionOn = (await WF.db.metaGet('autoLinkMentions')) !== false;
    /* 自定义类型列表渲染（镜像里 custom: true 的） */
    const ctList = WF.allTypes().filter(function (t) { return t.custom; });
    /* AI 模型配置 */
    var aiCfg = { modelId: 'none', downloaded: false };
    try { aiCfg = await WF.fileimport.getModelConfig(); } catch (e) { /* ignore */ }
    var cloudCfg = {};
    try { cloudCfg = (await WF.db.metaGet('cloudApiConfig')) || {}; } catch (e) { /* ignore */ }
    if (renderSeq !== settingsRenderSeq || state.view !== 'settings') return;
    var aiModelOpts = WF.fileimport.AI_MODELS.map(function (m) {
      return '<option value="' + m.id + '"' + (m.id === aiCfg.modelId ? ' selected' : '') + '>' + WF.esc(m.label) + '</option>';
    }).join('');
    var aiStatus = aiCfg.modelId === 'none' ? '当前：仅规则分析（无需下载）' :
      (aiCfg.downloaded ? '当前：' + aiCfg.modelId + '（已缓存）' : '当前：' + aiCfg.modelId + '（未下载，首次导入时下载）');

    v.innerHTML =
      '<div class="view-head"><div><h1><span class="he-e">⚙️ </span>设置</h1><div class="sub">所有数据保存在本机浏览器（IndexedDB），不联网上传</div></div></div>' +
      '<div class="settings-grid">' +
      '<div class="settings-col settings-primary"><section class="settings-section"><div class="settings-section-title"><span>基础与外观</span><small>当前设备</small></div>' +
      '<div class="set-card"><h3>🎨 外观</h3><div class="set-row">' +
      '<select data-role="theme-set">' +
      '<option value="dark"' + (theme === 'dark' ? ' selected' : '') + '>🌙 深色模式</option>' +
      '<option value="light"' + (theme === 'light' ? ' selected' : '') + '>☀️ 浅色模式</option>' +
      '</select></div></div></section>' +
      '<section class="settings-section"><div class="settings-section-title"><span>语言</span><small>界面显示</small></div>' +
      '<div class="set-card"><h3>🌐 语言</h3><div class="set-row">' +
      '<select data-role="lang-set">' +
      '<option value="auto"' + (WF.i18n.mode === 'auto' ? ' selected' : '') + '>跟随系统</option>' +
      '<option value="zh"' + (WF.i18n.mode === 'zh' ? ' selected' : '') + '>中文</option>' +
      '<option value="en"' + (WF.i18n.mode === 'en' ? ' selected' : '') + '>English</option>' +
      '</select></div></div></section>' +
      '<section class="settings-section"><div class="settings-section-title"><span>AI 与自动化</span><small>可选服务</small></div>' +
      '<div class="ai-model-card"><h3>🤖 AI 文档分析模型（本地）</h3>' +
      '<p>导入 Word / 文本文档时，可选择 AI 模型自动识别条目类型。浏览器本地运行，数据不上传云端；首次使用会依次尝试可用的下载源（ModelScope、Hugging Face 等，失败自动切换），下载到浏览器缓存后离线可用。电脑上勾选 <b>⚡ WebGPU 加速</b>可显著提速（输出异常时自动回退 CPU）。本地模型另有 <b>DeepSeek-R1-Distill-Qwen-1.5B</b> 可选。<b>⚠️ 不适合手机</b>——750MB 模型可能超出手机 WebView 内存导致闪退，手机请使用下方的云端 API 或规则分析。</p>' +
      '<div class="set-row" style="margin-bottom:10px"><select id="ai-model-select" data-role="ai-model-set">' + aiModelOpts + '</select></div>' +
      '<p id="ai-model-status">' + aiStatus + '</p>' +
      '<div class="set-row"><button class="btn" data-action="clear-ai-cache">🗑️ 清除 AI 模型缓存</button></div></div>' +
      '<div class="ai-model-card"><h3>☁️ 云端 API 分析</h3>' +
      '<p>使用任意 OpenAI 兼容接口（官方/中转/自建）做导入分析与实体提取——快速、不占手机内存。数据仅发送到你填写的 API 地址。</p>' +
      '<p id="cloud-api-status">' + (cloudCfg.baseUrl ? '当前：' + WF.esc(cloudCfg.baseUrl) + ' · 模型 ' + WF.esc(cloudCfg.model || '默认') : '当前：未配置') + '</p>' +
      '<div class="set-row"><button class="btn" data-action="cloud-api-config">⚙️ 配置云端 API（地址 / Key / 模型）</button></div></div></section>' +
      '<section class="settings-section"><div class="settings-section-title"><span>数据与维护</span><small>备份、同步、清理</small></div>' +
      '<div class="set-card"><h3>💾 数据与备份</h3>' +
      '<p>导出为 .json 世界文件，可用于备份、分享或跨设备迁移；导入会生成副本，不会覆盖现有世界。</p>' +
      '<div class="set-row">' +
      '<button class="btn primary" data-action="export-world" data-id="">📤 导出当前世界</button>' +
      '<button class="btn" data-action="export-all">🗄️ 导出全部数据</button>' +
      '<button class="btn" data-action="import-world">📥 导入世界文件</button>' +
      '</div>' +
      '<p style="margin-top:10px">🌐 <b>单文件分享页</b>：把整个世界打包成一个 .html 网页文件，发给朋友双击即可浏览（只读、免安装、免联网）。</p>' +
      '<div class="set-row"><button class="btn" data-action="export-world-html" data-id="">🌍 导出单文件分享页</button>' +
      '<button class="btn" data-action="export-world-epub" title="世界文稿+大纲排版为电子书，可在手机阅读器上阅读">📚 导出 EPUB 电子书</button></div>' +
      '<p style="margin-top:12px">本机存储用量：<b id="storage-usage">统计中…</b>（仅受磁盘限制）</p>' +
      '<div id="storage-guard"></div></div>' +
      '<div class="set-card"><h3>🤝 多窗口协作</h3>' +
      '<p>在同一浏览器再开一个本页面标签页，两边的改动会实时同步（BroadcastChannel）；共创空间还支持连接同一局域网内的服务器进行跨设备协作。也可通过导出世界文件互相传阅、合并导入。</p></div>' +
      '<div class="set-card"><h3>♾️ 关于限制</h3>' +
      '<p>本版本没有任何数量限制：条目、地图、标记、区域、关系、图片、世界数量全部不限，无任何付费墙。</p></div>' +
      '<div class="set-card"><h3>🧹 世界维护</h3>' +
      '<p>检查当前世界中与其他世界重名的条目（例如混入的示例世界条目），一键移回其所属世界或删除。</p>' +
      '<button class="btn" data-action="cleanup-cross-world">🔍 检查并分离重名条目</button>' +
      '<p style="margin-top:10px">深度体检：扫描孤儿条目、悬空关系、挂空标记与失效缓存，一键修复。</p>' +
      '<button class="btn" data-action="data-health">🩺 数据体检（孤儿扫描与修复）</button></div>' +
      '<div class="set-card"><h3>🗑️ 回收站</h3>' +
      '<p>删除的条目、地图和整个世界会在这里保留 <b>30 天</b>，可随时恢复；到期自动清理。</p>' +
      '<button class="btn" data-action="trash-open">打开回收站</button></div></section></div>' +
      '<div class="settings-col settings-secondary"><section class="settings-section"><div class="settings-section-title"><span>创作工具</span><small>世界构建</small></div>' +
      '<div class="set-card"><h3>🏷️ 自定义类型</h3>' +
      '<p>为当前世界添加专属条目类型（如 龙族 / 秘教 / 灵器），图鉴筛选、关系图谱、导入识别会自动跟随。<span class="e-sub" id="custom-type-count"></span></p>' +
      '<div id="custom-type-list" style="margin:8px 0"></div>' +
      '<div class="set-row" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<input id="ct-name" placeholder="类型名（不超过 24 个字符）" style="width:150px">' +
      '<input id="ct-icon" placeholder="emoji" style="width:70px" value="🏷️">' +
      '<input type="color" id="ct-color" value="#8b90a5" style="width:46px;height:34px;padding:2px">' +
      '<button class="btn primary" data-action="type-add">＋ 添加类型</button></div></div>' +
      '<div class="set-card"><h3>🗂️ 自动快照</h3>' +
      '<p>每天首次打开自动为当前世界拍一份文本快照（条目/关系/大纲，环形保留 3 份）——批量改坏了可以整体回滚。</p>' +
      '<button class="btn" data-action="snapshot-open">查看快照</button></div>' +
      '<div class="set-card"><h3>🖼️ 媒体总览</h3>' +
      '<p>扫描当前世界全部图片（条目封面、正文插图、地图底图），查看占用与来源，对标 vvd 的媒体库。</p>' +
      '<button class="btn" data-action="media-overview">查看媒体总览</button></div>' +
      '<div class="set-card"><h3>✨ 写作偏好</h3>' +
      '<label class="dlg-check" style="display:flex;align-items:center;gap:10px;cursor:pointer">' +
      '<input type="checkbox" data-role="mention-set"' + (mentionOn ? ' checked' : '') + '>' +
      '<span>自动链接提及：正文里出现其他条目名时自动变成可点击的双链（对标 vvd Auto-Link Mentions）</span></label></div></section>' +
      '<section class="settings-section settings-section-danger"><div class="settings-section-title"><span>危险操作</span><small>不可撤销</small></div>' +
      '<div class="set-card" style="border-color:rgba(239,68,68,.5)"><h3 style="color:var(--danger)">⚠️ 危险区</h3>' +
      '<p>清空所有世界与数据，操作不可恢复（建议先导出备份）。</p>' +
      '<button class="btn danger" data-action="clear-all">🗑️ 清空全部数据</button></div></section></div></div>';
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (est) {
        const s = document.getElementById('storage-usage');
        if (s) s.textContent = fmtBytes(est.usage) + ' 可用 ' + fmtBytes(est.quota);
        /* 容量守护：>80% 预警；>60% 显示大头分类（条目正文 / 封面 / 地图） */
        const guard = document.getElementById('storage-guard');
        if (!guard) return;
        const pct = est.quota ? Math.round(est.usage / est.quota * 100) : 0;
        if (pct >= 80) {
          guard.innerHTML = '<p style="color:var(--danger);margin-top:6px">⚠️ 存储已用 ' + pct + '%——建议导出备份后清理不需要的世界/图片。</p>';
        } else if (pct >= 60) {
          /* 找大头 */
          (async function () {
            const [es, ms, covers] = await Promise.all([WF.db.peekRaw('entries'), WF.db.peekRaw('maps'), WF.db.all('entryCovers')]);
            const bytesOf = function (arr, keys) {
              return arr.reduce(function (n, o) { return n + keys.reduce(function (m, k) { return m + (o[k] ? String(o[k]).length : 0); }, 0); }, 0);
            };
            const parts = [
              ['条目正文', bytesOf(es, ['body'])],
              ['封面', bytesOf(es, ['cover', 'coverThumb']) + covers.reduce(function (n, c) { return n + (c.image ? String(c.image).length : 0); }, 0)],
              ['地图', bytesOf(ms, ['image'])]
            ].sort(function (a, b) { return b[1] - a[1]; });
            guard.innerHTML = '<p class="e-sub" style="margin-top:6px">已用 ' + pct + '% · 占用大头：' +
              parts.slice(0, 2).map(function (p) { return p[0] + ' ' + fmtBytes(p[1]); }).join(' · ') + '</p>';
          })();
        }
      });
    } else {
      const s = document.getElementById('storage-usage');
      if (s) s.textContent = '浏览器不支持统计';
    }
    /* 自定义类型列表 */
    const ctBox = document.getElementById('custom-type-list');
    if (ctBox) {
      ctBox.innerHTML = ctList.length
        ? ctList.map(function (t) {
          const hasTpl = t.tpl && (t.tpl.tplFields.length || t.tpl.tplBody);
          return '<div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px dashed var(--border)">' +
            '<span style="font-size:16px">' + t.icon + '</span>' +
            '<span style="width:12px;height:12px;border-radius:50%;background:' + t.color + ';flex:none"></span>' +
            '<b style="flex:1"><span data-wf-skip>' + WF.esc(t.name) + '</span>' + (hasTpl ? ' <span class="e-sub">📄 有模板</span>' : '') + '</b>' +
            '<button class="btn small" data-action="type-tpl" data-name="' + WF.esc(t.name) + '" title="预设字段与正文骨架，新建该类型条目时自动带出">📄 模板</button>' +
            '<button class="btn small danger" data-action="type-del" data-name="' + WF.esc(t.name) + '">删除</button></div>';
        }).join('')
        : '<p class="e-sub">还没有自定义类型。填好名称 / 图标 / 颜色后点「＋ 添加类型」。</p>';
      const cnt = document.getElementById('custom-type-count');
      if (cnt) cnt.textContent = ctList.length ? '（已有 ' + ctList.length + ' 个）' : '';
    }
    if (WF.mobile) WF.mobile.renderMigrationStatus(v);
  }

  WF.role('theme-set', async function (el) {
    applyTheme(el.value);
    await WF.db.metaSet('theme', el.value);
  });

  /* 界面语言：切换后重新载入，所有模块按新语言重新绘制 */
  WF.role('lang-set', async function (el) {
    WF.i18n.setMode(el.value);
  });

  WF.role('ai-model-set', async function (el) {
    var modelId = el.value;
    await WF.fileimport.setModelConfig({ modelId: modelId, downloaded: false });
    var statusEl = document.getElementById('ai-model-status');
    if (statusEl) {
      if (modelId === 'none') statusEl.textContent = '当前：仅规则分析（无需下载）';
      else statusEl.textContent = '当前：' + modelId + '（未下载，首次导入时下载）';
    }
    WF.toast('AI 模型已切换为：' + (modelId === 'none' ? '仅规则分析' : modelId), 'ok');
  });

  /* 自动链接提及开关 */
  WF.role('mention-set', async function (el) {
    await WF.db.metaSet('autoLinkMentions', !!el.checked);
    WF.toast(el.checked ? '自动链接提及已开启' : '自动链接提及已关闭', 'ok');
    if (state.view === 'wiki') renderView();
  });

  /* ---------- 自定义类型管理 ---------- */
  WF.action('type-add', async function () {
    const nm = document.getElementById('ct-name');
    const ic = document.getElementById('ct-icon');
    const cl = document.getElementById('ct-color');
    if (!nm) return;
    const ok = await WF.customTypeAdd(nm.value, (ic.value || '').trim() || '🏷️', cl ? cl.value : '#8b90a5');
    if (ok) { WF.toast('类型「' + nm.value.trim() + '」已添加', 'ok'); renderSettings(); }
  });
  WF.action('type-del', async function (el) {
    const name = el.dataset.name;
    const n = await WF.customTypeDel(name);
    WF.toast('类型「' + name + '」已删除' + (n ? '，' + n + ' 个条目已归入「其他」' : ''), 'ok');
    renderSettings();
    renderView();
  });
  /* 类型模板编辑：字段默认值（每行「字段名: 默认值」）+ 正文骨架 */
  WF.action('type-tpl', async function (el) {
    const name = el.dataset.name;
    const rec = (WF.typeMirror[name] && WF.typeMirror[name].tpl) || { tplFields: [], tplBody: '' };
    const fieldsText = (rec.tplFields || []).map(function (f) { return f.k + ': ' + (f.v || ''); }).join('\n');
    const res = await WF.openFormModal({
      title: '📄 「' + name + '」类型模板',
      fields: [
        { name: 'fields', label: '预设字段（每行一条：字段名: 默认值，可留空值）', type: 'textarea', rows: 5, value: fieldsText, placeholder: '例如：\n鳞色: 暗金\n寿元: 千年' },
        { name: 'body', label: '正文骨架（新建该类型条目时自动填入）', type: 'textarea', rows: 7, value: rec.tplBody || '', placeholder: '例如：\n## 外形\n\n## 来历\n\n## 能力\n' }
      ],
      submitText: '💾 保存模板'
    });
    if (!res) return;
    const tplFields = (res.fields || '').split('\n').map(function (ln) {
      const m = ln.match(/^\s*([^：:]{1,12})\s*[:：]\s*(.*)$/);
      return m ? { k: m[1].trim(), v: m[2].trim() } : null;
    }).filter(Boolean);
    await WF.customTypeSetTpl(name, { tplFields: tplFields, tplBody: res.body || '' });
    WF.toast('模板已保存——新建「' + name + '」条目将自动带出', 'ok');
    renderSettings();
  });

  WF.action('clear-ai-cache', async function () {
    var ok = await WF.confirm('确定清除 AI 模型缓存？下次使用 AI 分析时需重新下载。');
    if (!ok) return;
    await WF.fileimport.clearModelCache();
    if (state.view === 'settings') renderSettings();
  });

  function applyTheme(t) {
    document.body.dataset.theme = t;
    const b = document.getElementById('theme-btn');
    if (b) b.textContent = t === 'dark' ? '🌙 深色模式' : '☀️ 浅色模式';
    /* O-93 favicon 随主题换底色 */
    try {
      const bg2 = t === 'dark' ? '%230f1420' : '%23f2f4fa';
      const link2 = document.querySelector('link[rel="icon"]');
      if (link2) link2.href = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><circle cx='50' cy='50' r='48' fill='" + bg2 + "'/><text y='.9em' x='6' font-size='86'>🌍</text></svg>";
    } catch (eF) { /* 忽略 */ }
  }

  WF.action('export-world-html', async function (el) {
    if (WF.exportWorldHtml) await WF.exportWorldHtml(el.dataset.id || undefined);
  });

  WF.action('export-all', async function () {
    const worlds = await WF.db.all('worlds');
    if (!worlds.length) { WF.toast('没有可导出的世界', 'warn'); return; }
    const packs = [];
    for (const w of worlds) packs.push(await packWorld(w.id));
    WF.download(WF.t('世界锻造-全部备份-{0}.json', new Date().toISOString().slice(0, 10)),
      JSON.stringify({ format: 'worldforge-backup', version: 1, packs: packs }));
    await WF.db.metaSet('lastExportAt', Date.now());
    WF.toast('已导出全部数据', 'ok');
  });

  WF.action('clear-all', async function () {
    const ok1 = await WF.confirm('将删除所有世界、条目、地图与关系，确定继续？');
    if (!ok1) return;
    const ok2 = await WF.confirm('⚠️ 此操作不可恢复（建议先在「导出全部数据」备份）。真的要清空吗？');
    if (!ok2) return;
    await WF.db.clearAll();
    state.worldId = null;
    renderSidebarWorlds();
    show('home');
    WF.toast('已清空全部数据');
  });

  /* ---------- 帮助 ---------- */
  function showHelp() {
    let appVer = '';
    try { appVer = (document.querySelector('script[src*="app.js"]') || { src: '' }).src.match(/v=([\d.]+)/); appVer = appVer ? ' · v' + appVer[1] : ''; } catch (eV) { /* 忽略 */ }
    const html =
      '<h2>🚀 快速上手（按创作工作流）</h2>' +
      '<ol class="help-steps">' +
      '<li><b>① 收集灵感</b>：灵感工坊随手记 / 🎴 人设抽卡 / 🎲 灵感骰子</li>' +
      '<li><b>② 建立设定</b>：导入文档自动提取，或用 31 种模板新建条目</li>' +
      '<li><b>③ 建立关联</b>：关系图谱连线 / 从双链导入 / 🤝 AI 补全关系</li>' +
      '<li><b>④ 排布时空</b>：时间线 + 交互地图 + 编年回放</li>' +
      '<li><b>⑤ 写作</b>：故事大纲 + 沉浸写作 AI</li>' +
      '<li><b>⑥ 校对分享</b>：一致性体检 / 问世界 / 阅读模式 / 导出</li></ol>' +
      '<h2>📖 条目图鉴</h2><ul>' +
      '<li>正文 Markdown：<b>**粗体**</b>、*斜体*、==高亮==、表格、图片、<b>[[双链]]</b>；<b>&gt; [!tip] 标题</b> 提示块（note/tip/warning/danger/…）。</li>' +
      '<li><b>- [ ] 任务清单</b>：渲染成复选框，点击勾选直接写回正文。</li>' +
      '<li>条目附加件：能力雷达（⚔️ 可双人 PK 并导出分享图）、🖼️ 图集（最多 9 张立绘/服设）、🌱 成长日志、📖 词表（自创语言/术语）、🤫 伏笔机密（默认模糊点击揭示）。</li>' +
      '<li>「🌐 世界常数」：定义 货币单位/纪年 等，正文用 <b>{{常数名}}</b> 引用——改一处全书更新。</li>' +
      '<li>31 种模板：角色/势力/地点/誓言/条约/家族世系/宝物传说/魔法规则/语言…… 新建时选择。</li></ul>' +
      '<h2>⏳ 时间线 · 📅 日历</h2><ul>' +
      '<li>「日期」字段自由格式：帝国历727年 / 前N年 / 727年-735年（区间自动算跨度）/ 727-03-05。</li>' +
      '<li>五种视图：横向/纵向/泳道/编年/比例；「🪄 补全日期」从名称正文自动提取。</li></ul>' +
      '<h2>🗺️ 地图</h2><ul>' +
      '<li>标记/区域/标签/图章（🌲 12 种内置符号 + 自定义上传）/路径（自动平滑曲线）/网格。</li>' +
      '<li>「⏳ 编年回放」：按年份推进，事件标记依次点亮——你的世界历史放映机。</li>' +
      '<li>生成：✨ 自动绘制 / 🤖 AI 语义绘制 / 🪄 AI 地图；手机端已恢复生成（1600×1000 安全档）。</li></ul>' +
      '<h2>🕸️ 关系图谱</h2><ul>' +
      '<li>力导向布局 / 阵营视角 / 中心视图 / 🌳 家族树（识别父子/夫妻等称谓自动成谱）。</li>' +
      '<li>🤝 AI 补全关系：AI 读条目正文，为孤岛条目补全关系（预览后一键入图）。</li>' +
      '<li>导出：SVG / PNG / 📱 竖版长图。</li></ul>' +
      '<h2>✍️ 写作</h2><ul>' +
      '<li>故事大纲：梗概 → 卷章（五要素/目标字数/视角）→ 沉浸写作。</li>' +
      '<li>沉浸写作 AI 工具条：<b>续写 / 扩写 / 描写 / 润色 / 头脑风暴</b>——自动带上世界设定（Story Bible 联动）；扩写/描写/润色需先选中文字。</li>' +
      '<li>🎬 情节网格：情节线 × 章节 矩阵， Plottr 式排布多线叙事。</li>' +
      '<li>🎯 全书目标：设定目标字数 + 截止日期，自动算「每天需写多少字」。</li>' +
      '<li>🔥 章节×角色热力矩阵：谁在哪章缺戏一眼可见。</li></ul>' +
      '<h2>🤖 AI 能力</h2><ul>' +
      '<li>导入分析（17 种类型识别）/ AI 扩写润色 / 问世界（检索式问答，双链直达）/ AI 补全关系 / 一致性体检 / 语言起名——均走设置里配置的云端 API。</li></ul>' +
      '<h2>📤 分享与备份</h2><ul>' +
      '<li>🌐 单文件网页 / 📚 EPUB / 🖨️ 打印 PDF（机密保持模糊）/ 大纲导出 Markdown/Word。</li>' +
      '<li>多标签页实时同步；设置 → 🩺 数据体检；🗂️ 自动快照可回滚。</li></ul>' +
      '<h2>⌨️ 高效快捷键</h2><ul>' +
      '<li><b>Ctrl+K</b> 全局跳转 · <b>Ctrl+E</b> 编辑 · <b>Ctrl+F</b> 搜索 · <b>N</b> 新建 · <b>Esc</b> 退出绘制模式。</li></ul>' +
      '<h2>♾️ 无限制承诺</h2>' +
      '<p>条目、地图、标记、区域、关系、图片、世界数量全部不限，无任何付费墙。数据仅保存在你的设备上，请定期导出备份。</p>';
    WF.actionDialog('❓ 使用帮助' + appVer, html, [{ label: '知道了', value: 1, kind: 'primary' }]);
  }

  /* ---------- 全局事件委托 ---------- */
  document.addEventListener('click', function (e) {
    const target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    /* 页面切换只由导航按钮触发；组件视图（如图鉴列表/画廊）可同时有 data-view 和 data-action。 */
    const nav = target.closest('[data-view]:not([data-action])');
    if (nav) { show(nav.dataset.view); document.body.classList.remove('nav-open'); return; }
    const el = target.closest('[data-action]');
    if (el) {
      const fn = WF.actions[el.dataset.action];
      if (fn) { e.preventDefault(); fn(el, e); }
    }
  });

  /* 移动端：侧边栏抽屉开关 */
  WF.action('nav-toggle', function () {
    document.body.classList.toggle('nav-open');
  });

  /* ☰ 收纳键拖拽：按住拖到顺手的位置，位置记忆（默认已下移避开状态栏）。
     区分拖拽与点击：位移超限视为拖拽，松手拦截紧随的 click 防误开菜单 */
  (function () {
    const btn = document.getElementById('nav-toggle');
    if (!btn) return;
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, dragging = false;
    try {
      const saved = JSON.parse(localStorage.getItem('wfNavBtnPos') || 'null');
      if (saved && typeof saved.top === 'number' && typeof saved.left === 'number') {
        btn.style.top = saved.top + 'px';
        btn.style.left = saved.left + 'px';
      }
    } catch (e) { /* ignore */ }
    btn.addEventListener('pointerdown', function (e) {
      dragging = true; moved = false;
      sx = e.clientX; sy = e.clientY;
      ox = btn.offsetLeft; oy = btn.offsetTop;
      if (btn.setPointerCapture) { try { btn.setPointerCapture(e.pointerId); } catch (e2) { /* ignore */ } }
      btn.style.opacity = '0.7';
    });
    btn.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
      if (!moved) return;
      const maxX = window.innerWidth - btn.offsetWidth - 8;
      const maxY = window.innerHeight - btn.offsetHeight - 8;
      btn.style.left = Math.min(Math.max(8, ox + dx), maxX) + 'px';
      btn.style.top = Math.min(Math.max(8, oy + dy), maxY) + 'px';
    });
    function endDrag() {
      if (!dragging) return;
      dragging = false;
      btn.style.opacity = '';
      if (moved) {
        try { localStorage.setItem('wfNavBtnPos', JSON.stringify({ top: btn.offsetTop, left: btn.offsetLeft })); } catch (e) { /* ignore */ }
        btn.addEventListener('click', function (ev) { ev.stopImmediatePropagation(); ev.preventDefault(); }, { capture: true, once: true });
      }
    }
    btn.addEventListener('pointerup', endDrag);
    btn.addEventListener('pointercancel', endDrag);
  })();

  function roleHandler(e) {
    const el = e.target.closest('[data-role]');
    if (!el) return;
    if (e.type === 'input' && el.type === 'file') return;
    const fn = WF.roles[el.dataset.role];
    if (fn) fn(el, e);
  }
  document.addEventListener('input', roleHandler);
  document.addEventListener('change', roleHandler);

  /* ---------- 主题按钮 / 帮助按钮 ---------- */
  if (document.getElementById('theme-btn')) document.getElementById('theme-btn').addEventListener('click', async function () {
    const next = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    await WF.db.metaSet('theme', next);
    if (state.view === 'settings') renderSettings();
  });
  if (document.getElementById('help-btn')) document.getElementById('help-btn').addEventListener('click', showHelp);

  /* ---------- 启动 ---------- */
  /* 全新安装时创建最小示例世界（此前版本该函数缺失会导致首次启动崩溃） */
  /* 英文界面：示例世界连同名称、简介和条目一起用英文创建 */
  function sampleContent() {
    if (WF.lang === 'zh' || !window.WF_I18N || !WF_I18N.en) return null;
    return (WF_I18N.en['@content'] && WF_I18N.en['@content'].sample) || null;
  }
  WF.demoWorld = async function () {
    const sample = sampleContent();
    const w = sample
      ? { id: WF.uid(), name: sample.name, desc: sample.desc, createdAt: Date.now(), updatedAt: Date.now() }
      : { id: WF.uid(), name: '示例 · 艾瑟兰大陆', desc: '内置示例世界：包含条目、交互地图、关系图谱与时间线，可随意修改或删除。', createdAt: Date.now(), updatedAt: Date.now() };
    await WF.db.put('worlds', w);
    const t = WF.TYPES['地点'] || { color: '#10b981', icon: '🏔️' };
    const demo = sample ? sample.base : [
      { name: '晨风港', type: '地点', body: '艾瑟兰大陆最大的自由贸易港，终年海雾缭绕。' },
      { name: '龙脊山脉', type: '地点', body: '绵延千里的雪山，主峰形似龙脊而得名。' },
      { name: '秘银商会', type: '阵营', body: '垄断大陆秘银贸易的商业联盟，明面上经营矿冶。' },
      { name: '大灾变', type: '事件', body: '一颗流星坠入龙脊山脉引发的魔力风暴，改变了大陆格局。' },
      { name: '艾莉娅·晨风', type: '角色', body: '银白长发的大法师，出生于晨风港，追查大灾变的真相。' }
    ];
    const entries = demo.map(function (d) {
      const tt = WF.TYPES[d.type] || WF.TYPES['其他'];
      return {
        id: WF.uid(), worldId: w.id, name: d.name, type: d.type, tags: [],
        fields: {}, cover: WF.makeCover(d.name, tt.color, tt.icon), body: d.body,
        favorite: false, createdAt: Date.now(), updatedAt: Date.now()
      };
    });
    if (entries.length) await WF.db.putMany('entries', entries);
    return w;
  };

  /* 数据兜底：历史版本缺陷可能把条目 name/type 写成 null，启动时统一修复 */
  async function repairEntries() {
    const all = await WF.db.all('entries');
    const bad = [];
    const coverMerges = [];  /* 大封面迁移：内联大封面拆入 entryCovers（后台一次性） */
    for (const e of all) {
      if (e.cover && e.cover.length > 60000 && !e.coverThumb) {
        try {
          const thumb = await new Promise(function (res) { WF.thumb(e.cover, 480, res); });
          if (thumb && thumb !== e.cover && thumb.length < e.cover.length) {
            coverMerges.push({ id: e.id, image: e.cover });
            e.cover = '';
            e.coverThumb = thumb;
            bad.push(e);
          }
        } catch (err) { /* 迁移失败保持原样 */ }
      }
      if (e.name && e.type) continue;
      if (!e.type) {
        const fk = Object.keys(e.fields || {});
        if (fk.indexOf('种族') !== -1 || fk.indexOf('职业') !== -1) e.type = '角色';
        else if (fk.indexOf('位置') !== -1) e.type = '地点';
        else if (fk.indexOf('成员') !== -1 || fk.indexOf('立场') !== -1 || fk.indexOf('状态') !== -1) e.type = '阵营';
        else if (fk.indexOf('日期') !== -1 || fk.indexOf('结果') !== -1) e.type = '事件';
        else if (fk.indexOf('持有者') !== -1) e.type = '物品';
        else e.type = '其他';
      }
      if (!e.name) {
        const f = e.fields || {};
        e.name = f['名称'] || f['名字'] || f['title'] || (e.tags && e.tags[0]) || '未命名条目';
      }
      e.updatedAt = e.updatedAt || Date.now();
      bad.push(e);
    }
    if (bad.length) {
      await WF.db.putMany('entries', bad);
      if (coverMerges.length) {
        await WF.db.putMany('entryCovers', coverMerges);
        WF.toast('已优化 ' + coverMerges.length + ' 张大封面（加载更快）', 'ok');
      } else {
        WF.toast('已自动修复 ' + bad.length + ' 条名称/类型缺失的条目', 'ok');
      }
    }
    return bad.length;
  }

  async function boot() {
    window.__wfBooted = false;
    try {
      await bootInner();
    } catch (e) {
      console.error('boot 失败:', e);
      window.__wfBootError = String(e && e.message || e);
      const errEl = document.getElementById('boot-err');
      const bl = document.getElementById('boot-loading');
      if (errEl) {
        errEl.style.display = 'block';
        errEl.textContent = '❌ 初始化失败: ' + window.__wfBootError;
        /* 恢复按钮组 */
        const bar = document.createElement('div');
        bar.style.cssText = 'margin-top:14px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap';
        const bRetry = document.createElement('button');
        bRetry.textContent = '重试';
        bRetry.style.cssText = 'padding:10px 22px;border:none;border-radius:10px;background:#5b7cfa;color:#fff;font-size:14px';
        bRetry.onclick = function () { location.reload(); };
        const bReset = document.createElement('button');
        bReset.textContent = '清除数据库重建';
        bReset.style.cssText = 'padding:10px 22px;border:none;border-radius:10px;background:#44465e;color:#cdd3e6;font-size:14px';
        let armed = false;
        bReset.onclick = function () {
          if (!armed) { armed = true; bReset.textContent = '再点一次确认（所有本地数据将丢失）'; bReset.style.background = '#c0392b'; return; }
          try { localStorage.clear(); sessionStorage.clear(); } catch (e2) {}
          const dq = indexedDB.deleteDatabase('worldforge');
          dq.onsuccess = dq.onerror = dq.onblocked = function () { location.reload(); };
          setTimeout(function () { location.reload(); }, 3000); /* 兜底 */
        };
        bar.appendChild(bRetry); bar.appendChild(bReset);
        errEl.appendChild(bar);
      }
      if (bl) { const sp = bl.querySelector('div'); if (sp) sp.textContent = '❌ 加载失败'; }
      return;
    }
    window.__wfBooted = true;
    /* 移除加载屏：直接移除，不用 CSS 过渡（部分手机 WebView 过渡不触发） */
    const bl = document.getElementById('boot-loading');
    if (bl) bl.remove();
  }

  async function bootInner() {
    await WF.db.open();
    /* 回收站过期自动清理（30 天），清理结果仅在有删除时提示 */
    try {
      const purged = await WF.db.trashPurgeOlderThan();
      if (purged) setTimeout(function () { WF.toast('回收站已自动清理 ' + purged + ' 条过期记录'); }, 1200);
    } catch (e) { /* 忽略 */ }
    let worlds = await WF.db.all('worlds');
    if (!worlds.length) {
      const demoW = await WF.demoWorld();
      worlds = await WF.db.all('worlds');
      setTimeout(function () { WF.toast(WF.t('已载入示例世界「{0}」，可在首页删除', demoW && demoW.name || ''), 'ok'); }, 600);
    }
    worlds.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    const last = await WF.db.metaGet('lastWorld');
    state.worldId = (worlds.find(function (w) { return w.id === last; }) || worlds[0]).id;
    /* 轻量索引完整性自愈：主数据与索引数量不一致（如生成中途崩溃）时后台重建 */
    try {
      (async function () {
        const rawEntries = await WF.db.peekRaw('entries');
        const idxRows = await WF.db.all('entryIndex');
        if (rawEntries.length !== idxRows.length) {
          const n2 = await WF.db.idxRebuild();
          setTimeout(function () { WF.toast('已重建条目索引（' + n2 + ' 条，此前索引不完整）'); }, 1500);
        }
      })().catch(function () {});
    } catch (e) { /* 忽略 */ }
    /* 每日自动快照（为最近使用的世界拍一份，环形 3 份） */
    try { WF.snapshotTake(state.worldId).then(function (n) { if (n) setTimeout(function () { WF.toast('已生成每日快照（' + n + ' 条目）', 'ok'); }, 2000); }); } catch (e) { /* 忽略 */ }
    applyTheme((await WF.db.metaGet('theme')) || 'dark');
    if (WF.refreshTypes) await WF.refreshTypes(state.worldId);
    if (WF.loadWorldConsts) await WF.loadWorldConsts(state.worldId);
    renderSidebarWorlds();
    /* O-219 WebDAV 自动推送（每日一次，静默） */
    (window.requestIdleCallback ? requestIdleCallback : setTimeout)(async function () {
      try {
        const cfg = await WF.db.metaGet('webdav_cfg');
        if (!cfg || !cfg.url || !cfg.auto) return;
        const last = await WF.db.metaGet('webdav_lastPush');
        if (last && Date.now() - last < 86400000) return;
        const worlds = await WF.db.all('worlds');
        if (!worlds.length) return;
        const packs = [];
        for (const w of worlds) packs.push(await packWorld(w.id));
        WF.db.metaSet('webdav_lastPush', Date.now());
        Capacitor.Plugins.WebDav.put({
          url: cfg.url, user: cfg.user || '', pass: cfg.pass || '',
          path: 'worldforge/backup_latest.json',
          content: JSON.stringify({ format: 'worldforge-backup', version: 1, packs: packs })
        }).then(function () { WF.toast('☁️ WebDAV 自动备份完成', 'ok'); })
          .catch(function () { /* 静默失败，不打扰 */ });
      } catch (eWA) { /* 忽略 */ }
    });

    /* O-181 存储配额预警 */
    (window.requestIdleCallback ? requestIdleCallback : setTimeout)(async function () {
      try {
        if (navigator.storage && navigator.storage.estimate) {
          const est = await navigator.storage.estimate();
          if (est.quota && est.usage && est.usage / est.quota > 0.9) {
            WF.toast('💾 本地存储已用 ' + Math.round(est.usage / est.quota * 100) + '%——建议导出备份并清理媒体', 'warn');
          }
        }
      } catch (eQ) { /* 忽略 */ }
    });

    /* O-127 数据体检移入空闲时段：启动主路径不再等体检 */
    (window.requestIdleCallback ? requestIdleCallback : function (f) { setTimeout(f, 1200); })(function () { repairEntries(); });

    WF.sync.onChange(WF.debounce(async function () {
      if (document.querySelector('dialog[open]')) return;
      if (state.view === 'wiki' && WF.wiki.editing) { WF.toast('检测到其他窗口的修改'); return; }
      if (WF.loadWorldConsts) await WF.loadWorldConsts(state.worldId);
      if (WF.refreshTypes) WF.refreshTypes(state.worldId);
      renderSidebarWorlds();
      renderView();
    }, 400));

    /* O-64 启动恢复上次所在视图 */
    try {
      const lv = await WF.db.metaGet('lastView');
      show(lv && ['home', 'wiki', 'map', 'graph', 'calendar', 'timeline', 'collab', 'namegen', 'outline', 'boards', 'studio', 'settings'].indexOf(lv) !== -1 ? lv : 'home');
    } catch (eLV) { show('home'); }
  }

  /* ---------- 世界维护：分离跨世界混入的重名条目 ---------- */
  function normNameG(n) { return String(n || '').replace(/[·・．.\s]/g, '').toLowerCase(); }
  /* ---------- 数据体检：孤儿数据扫描与一键修复 ---------- */
  /* ---------- 媒体总览（对标 vvd Media Gallery） ----------
     扫描条目封面 / 正文 dataURL 插图 / 地图底图，按体积排序展示来源。 */
  WF.action('media-overview', async function () {
    const wid = state.worldId;
    if (!wid) { WF.toast('请先选择世界', 'warn'); return; }
    WF.progress.show('正在扫描媒体…');
    const items = [];
    const fmt = function (n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB'; };
    const push = function (dataUrl, srcName, srcId, kind) {
      if (!dataUrl || dataUrl.length < 128) return;
      items.push({ src: dataUrl, bytes: Math.round(dataUrl.length * 0.75), name: srcName, id: srcId, kind: kind });
    };
    const entries = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid; });
    entries.forEach(function (e) {
      push(e.cover || e.coverThumb, e.name, e.id, '条目封面');
      const re = /data:image\/[a-zA-Z]+;base64,[A-Za-z0-9+/=]+/g;
      let m, count = 0;
      while ((m = re.exec(e.body || '')) && count < 12) { push(m[0], e.name, e.id, '正文插图'); count++; }
    });
    (await WF.db.all('maps')).filter(function (mm) { return mm.worldId === wid; }).forEach(function (mm) {
      push(mm.image, mm.name, mm.id, '地图底图');
    });
    WF.progress.hide();
    if (!items.length) {
      WF.actionDialog('🖼️ 媒体总览', '<p>当前世界还没有图片。</p>', [{ label: '关闭', value: null, kind: 'ghost' }]);
      return;
    }
    items.sort(function (a, b) { return b.bytes - a.bytes; });
    const total = items.reduce(function (n, it) { return n + it.bytes; }, 0);
    const shown = items.slice(0, 40);
    const html = '<p>共 <b>' + items.length + '</b> 张图片 · 合计 <b>' + fmt(total) + '</b>' + (items.length > 40 ? '（按体积显示前 40 张）' : '') + '</p>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;max-height:55vh;overflow-y:auto">' +
      shown.map(function (it) {
        return '<div style="border:1px solid var(--border);border-radius:8px;overflow:hidden">' +
          '<img src="' + it.src + '" style="width:100%;height:90px;object-fit:cover;display:block" loading="lazy">' +
          '<div style="padding:5px 7px;font-size:11px;line-height:1.5"><b data-wf-skip style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + WF.esc(it.name) + '</b>' +
          '<span class="e-sub">' + it.kind + ' · ' + fmt(it.bytes) + '</span>' +
          (it.kind !== '地图底图' ? '<a data-action="media-open" data-id="' + it.id + '" style="color:var(--accent);cursor:pointer">查看条目 →</a>' : '') +
          '</div></div>';
      }).join('') + '</div>';
    WF.actionDialog('🖼️ 媒体总览', html, [{ label: '关闭', value: null, kind: 'ghost' }]);
  });
  WF.action('media-open', function (el) { WF.wiki.openEntry(el.dataset.id); });

  /* ---------- 回收站：列表 / 恢复 / 彻底删除 / 清空 ---------- */
  function trashLabelHtml(rec) {
    const data = rec.data || {};
    const name = function (s) { return s ? '<span data-wf-skip>' + WF.esc(s) + '</span>' : WF.esc(WF.t('未命名')); };
    if (rec.kind === 'entry') return WF.t('{0} 条目「{1}」', WF.esc(WF.typeIcon(data.type)), name(data.name));
    if (rec.kind === 'map') return WF.t('🗺️ 地图「{0}」', name(data.name));
    if (rec.kind === 'world') return WF.t('🌍 整个世界「{0}」（含 {1} 条目）', name(data.world && data.world.name), (rec.meta && rec.meta.entryCount) || 0);
    return '📦 ' + name(rec.kind);
  }
  async function openTrashDialog() {
    const list = await WF.db.trashList();
    const rows = list.slice(0, 60).map(function (rec) {
      return '<div style="display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--border)">' +
        '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + trashLabelHtml(rec) +
        '<span class="e-sub" style="margin-left:8px">' + WF.fmtDate(rec.deletedAt) + '</span></span>' +
        '<button class="btn small primary" data-action="trash-restore" data-id="' + rec.id + '">↩️ 恢复</button>' +
        '<button class="btn small danger" data-action="trash-del-one" data-id="' + rec.id + '">✕</button></div>';
    }).join('');
    const html = list.length
      ? '<p>共 ' + list.length + ' 条' + (list.length > 60 ? '（显示最近 60 条）' : '') + '，超过 30 天自动清理。</p>' +
        '<div style="margin-bottom:10px"><button class="btn small primary" data-action="trash-restore-all">⤴️ 全部恢复</button></div>' + rows
      : '<p>回收站是空的。删除的条目 / 地图 / 世界会先到这里，保留 30 天。</p>';
    const act = await WF.actionDialog('🗑️ 回收站', html, [
      { label: '🗑️ 清空回收站（需二次确认）', value: 'empty', kind: 'danger' },
      { label: '关闭', value: null, kind: 'ghost' }
    ]);
    if (act === 'empty') {
      /* O-187 二次确认 */
      const sure = await WF.confirm('确定清空回收站？此操作不可恢复！');
      if (!sure) return;
      const ok = await WF.confirm('彻底清空回收站？其中所有数据将无法恢复。');
      if (!ok) return;
      await WF.db.delWhere('trash', function () { return true; });
      WF.toast('回收站已清空');
    }
  }
  WF.action('trash-open', openTrashDialog);
  /* 全部恢复（对标 vvd Archive 批量恢复）：逐条恢复，跳过失败项 */
  WF.action('trash-restore-all', async function () {
    const ok = await WF.confirm('恢复回收站里的全部记录？');
    if (!ok) return;
    const list = await WF.db.trashList();
    let done = 0, failed = 0;
    WF.db.beginBulk();
    for (const rec of list) {
      const r = await WF.db.trashRestore(rec.id);
      if (r && r.ok) done++; else failed++;
    }
    WF.db.endBulk();
    WF.toast('已恢复 ' + done + ' 条' + (failed ? '，' + failed + ' 条失败（所属世界可能已被删除）' : ''), 'ok');
    renderSidebarWorlds(); renderView();
    document.getElementById('wf-dialog').close();
    openTrashDialog();
  });
  WF.action('trash-restore', async function (el) {
    const r = await WF.db.trashRestore(el.dataset.id);
    if (!r) { WF.toast('记录不存在', 'warn'); return; }
    if (!r.ok) { WF.toast('恢复失败：' + r.why, 'warn'); return; }
    WF.toast('已恢复', 'ok');
    renderSidebarWorlds(); renderView();
    document.getElementById('wf-dialog').close();
    openTrashDialog();
  });
  WF.action('trash-del-one', async function (el) {
    const ok = await WF.confirm('彻底删除这条记录？不可恢复。');
    if (!ok) return;
    await WF.db.del('trash', el.dataset.id);
    document.getElementById('wf-dialog').close();
    openTrashDialog();
  });

  WF.action('data-health', async function () {
    const [worlds, entries, edges, maps, metas] = await Promise.all([
      WF.db.all('worlds'), WF.db.peekRaw('entries'), WF.db.all('edges'), WF.db.peekRaw('maps'), WF.db.all('meta')
    ]);
    const worldIds = {};
    worlds.forEach(function (w) { worldIds[w.id] = true; });
    const entryIds = {};
    entries.forEach(function (e) { entryIds[e.id] = true; });
    const orphanEntries = entries.filter(function (e) { return !worldIds[e.worldId]; });
    const orphanEdges = edges.filter(function (x) { return !entryIds[x.fromId] || !entryIds[x.toId]; });
    const orphanMaps = maps.filter(function (m) { return !worldIds[m.worldId]; });
    let danglingMarkers = 0;
    const fixedMaps = [];
    maps.forEach(function (m) {
      let changed = false;
      (m.markers || []).forEach(function (mk) {
        if (mk.entryId && !entryIds[mk.entryId]) { mk.entryId = null; changed = true; danglingMarkers++; }
      });
      if (changed) fixedMaps.push(m);
    });
    const orphanMetas = metas.filter(function (m) {
      const k = String(m.key || '');
      return /^(wsum_|storyOutline_|ideas_|wbcheck_)/.test(k) && !worldIds[k.replace(/^(wsum_|storyOutline_|ideas_|wbcheck_)/, '')];
    });
    /* 重复条目嫌疑：完全同名（按世界分组）+ 编辑距离 ≤1 的相似名（长度≥3） */
    function lev1(a, b) {
      if (Math.abs(a.length - b.length) > 1) return false;
      let i = 0, j = 0, diff = 0;
      while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++diff > 1) return false;
        if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
      }
      return true;
    }
    const dupPairs = [];
    const mine = entries.filter(function (e) { return e.worldId === state.worldId && e.name; });
    /* 双链死链检测：正文 [[x]] 指向不存在的条目（信息提示） */
    const names = {};
    mine.forEach(function (e) { if (e.name) names[e.name.toLowerCase()] = true; });
    const deadLinks = {};
    mine.forEach(function (e) {
      const re = /\[\[\s*([^\]|]+?)\s*(\|[^\]]*)?\]\]/g;
      let m;
      while ((m = re.exec(e.body || ''))) {
        const nm = m[1].trim();
        if (nm && !names[nm.toLowerCase()] && !deadLinks[nm]) { deadLinks[nm] = e.name; if (Object.keys(deadLinks).length >= 15) break; }
      }
    });
    const dupPairsCount = dupPairs.length;
    const seen = {};
    mine.forEach(function (e) {
      const k = e.name;
      if (seen[k]) { if (dupPairs.length < 20) dupPairs.push([seen[k], e.name, '同名']); }
      else seen[k] = e.name;
    });
    if (mine.length <= 1500) {
      const sorted = mine.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
      for (let i2 = 0; i2 < sorted.length - 1 && dupPairs.length < 20; i2++) {
        const a = sorted[i2].name, b = sorted[i2 + 1].name;
        if (a !== b && a.length >= 3 && lev1(a, b)) dupPairs.push([a, b, '近似名']);
      }
    }
    const issues = [];
    if (orphanEntries.length) issues.push('📖 ' + orphanEntries.length + ' 个条目属于已删除的世界');
    if (orphanEdges.length) issues.push('🔗 ' + orphanEdges.length + ' 条关系指向已删除的条目');
    if (orphanMaps.length) issues.push('🗺️ ' + orphanMaps.length + ' 张地图属于已删除的世界');
    if (danglingMarkers) issues.push('📍 ' + danglingMarkers + ' 个地图标记指向已删除的条目');
    if (orphanMetas.length) issues.push('🗃️ ' + orphanMetas.length + ' 条摘要/大纲/工坊缓存属于已删除的世界');
    if (dupPairs.length) issues.push('🫥 ' + dupPairs.length + ' 组重复/近似条目名嫌疑（如「' + dupPairs.slice(0, 3).map(function (p) { return p[0] + '/' + p[1]; }).join('、') + '」）');
    const total = orphanEntries.length + orphanEdges.length + orphanMaps.length + orphanMetas.length + fixedMaps.length;
    const deadCount = Object.keys(deadLinks).length;
    if (!total) {
      WF.actionDialog('🩺 数据体检', '<p>✅ 一切正常：没有孤儿数据、悬空关系或失效缓存。</p>' +
        (dupPairsCount ? '<p>⚠️ 发现 ' + dupPairsCount + ' 组重复/近似条目名（手动确认是否合并或改名）。</p>' : '') +
        (deadCount ? '<p>🔗 发现 ' + deadCount + ' 个双链死链（正文 [[链接]] 指向不存在的条目，点击条目正文中的灰色链接可一键创建）：<ul style="margin:6px 0 0;padding-left:18px">' + Object.keys(deadLinks).slice(0, 12).map(function (nm) { return '<li><span data-wf-skip>[[' + WF.esc(nm) + ']]</span> <span class="e-sub">出自「<span data-wf-skip>' + WF.esc(deadLinks[nm]) + '</span>」</span></li>'; }).join('') + '</ul></p>' : '') +
        '<p class="e-sub">共 ' + worlds.length + ' 个世界 · ' + entries.length + ' 条目 · ' + edges.length + ' 关系 · ' + maps.length + ' 地图。</p>',
        [{ label: '关闭', value: null, kind: 'ghost' }]);
      return;
    }
    const ok = await WF.confirm('发现 ' + total + ' 处数据问题：\n' + issues.join('\n') + '\n\n一键修复？（挂空标记改为解除关联，孤儿数据删除）');
    if (!ok) return;
    WF.db.beginBulk();
    for (const e of orphanEntries) await WF.db.del('entries', e.id);
    for (const x of orphanEdges) await WF.db.del('edges', x.id);
    for (const m of orphanMaps) await WF.db.del('maps', m.id);
    for (const m of fixedMaps) await WF.db.put('maps', m);
    for (const m of orphanMetas) await WF.db.del('meta', m.key);
    WF.db.endBulk();
    if (WF.wiki && WF.wiki.clearMapsIndex) WF.wiki.clearMapsIndex();
    WF.toast('已修复 ' + total + ' 处数据问题', 'ok');
    if (state.view === 'settings') renderSettings();
  });

  WF.action('cleanup-cross-world', async function () {
    const wid = WF.app.worldId;
    if (!wid) { WF.toast('请先选择一个世界', 'warn'); return; }
    const allEntries = await WF.db.peekRaw('entries');
    const worlds = await WF.db.all('worlds');
    const worldName = {};
    worlds.forEach(function (w) { worldName[w.id] = w.name; });
    const mine = allEntries.filter(function (e) { return e.worldId === wid; });
    /* 其他世界的同名（归一化）+ 同类型条目 = 疑似混入 */
    const home = {};
    allEntries.forEach(function (e) {
      if (e.worldId === wid || !e.name) return;
      const k = normNameG(e.name) + '|' + e.type;
      if (!home[k]) home[k] = { worldId: e.worldId, worldName: worldName[e.worldId] || '未知世界' };
    });
    const misplaced = mine.filter(function (e) { return home[normNameG(e.name) + '|' + e.type]; });
    if (misplaced.length) {
    const rows = misplaced.map(function (e) {
      const h = home[normNameG(e.name) + '|' + e.type];
      return '<li><span data-wf-skip>' + WF.esc(e.name) + '</span> <span class="e-sub">→ <span data-wf-skip>' + WF.esc(h.worldName) + '</span></span></li>';
    }).join('');
    const act = await WF.actionDialog('发现 ' + misplaced.length + ' 个跨世界混入条目',
      '<p>以下条目与<b>其他世界</b>的条目同名同类型，疑似混入：</p><ul style="margin:8px 0 12px;padding-left:18px">' + rows + '</ul>' +
      '<p class="e-sub">移动会把它们改归到所属世界（不存在则自动创建）；删除则不可恢复。</p>',
      [
        { label: '↩️ 移回所属世界', value: 'move', kind: 'primary' },
        { label: '🗑️ 删除它们', value: 'del', kind: 'danger' },
        { label: '取消', value: null, kind: 'ghost' }
      ]);
    if (!act) return;
    if (act === 'move') {
      /* 目标世界不存在则创建 */
      const need = {};
      misplaced.forEach(function (e) { const h = home[normNameG(e.name) + '|' + e.type]; if (!worldName[h.worldId]) need[h.worldId] = h.worldName; });
      for (const nid of Object.keys(need)) {
        await WF.db.put('worlds', { id: nid, name: need[nid], desc: '（由世界维护自动创建的回收世界）', createdAt: Date.now(), updatedAt: Date.now() });
        worldName[nid] = need[nid];
      }
      for (const e of misplaced) {
        const h = home[normNameG(e.name) + '|' + e.type];
        e.worldId = h.worldId;
        e.updatedAt = Date.now();
        await WF.db.put('entries', e);
      }
      WF.toast('已移出 ' + misplaced.length + ' 个条目到所属世界', 'ok');
    } else if (act === 'del') {
      for (const e of misplaced) await WF.db.del('entries', e.id);
      WF.toast('已删除 ' + misplaced.length + ' 个混入条目');
    }
    } /* misplaced 处理块结束 */
    if (WF.wiki && WF.wiki.clearMapsIndex) WF.wiki.clearMapsIndex();
    renderSidebarWorlds();

    /* 第二段：孤儿数据检测——所属世界已不存在的条目/地图/关系 */
    const worldsNow = await WF.db.all('worlds');
    const worldIds = {};
    worldsNow.forEach(function (w) { worldIds[w.id] = true; });
    const orphanEntries = allEntries.filter(function (e) { return !worldIds[e.worldId]; });
    const orphanMaps = (await WF.db.all('maps')).filter(function (m) { return !worldIds[m.worldId]; });
    const orphanEdges = (await WF.db.all('edges')).filter(function (x) { return !worldIds[x.worldId]; });
    const orphanTotal = orphanEntries.length + orphanMaps.length + orphanEdges.length;
    if (!orphanTotal) { WF.toast('未发现孤儿数据，世界维护完成', 'ok'); renderView(); return; }
    const act2 = await WF.actionDialog('发现 ' + orphanTotal + ' 条孤儿数据',
      '<p>以下数据所属的世界已不存在（可能由历史版本或异常退出产生）：</p>' +
      '<ul style="margin:8px 0 12px;padding-left:18px">' +
      '<li>条目：' + orphanEntries.length + '</li><li>地图：' + orphanMaps.length + '</li><li>关系：' + orphanEdges.length + '</li></ul>' +
      '<p class="e-sub">孤儿数据无法在任何世界中显示，只会占用空间。删除不可恢复。</p>',
      [
        { label: '🗑️ 清理孤儿数据', value: 'del', kind: 'danger' },
        { label: '暂不处理', value: null, kind: 'ghost' }
      ]);
    if (!act2) { renderView(); return; }
    for (const e of orphanEntries) await WF.db.del('entries', e.id);
    for (const m of orphanMaps) await WF.db.del('maps', m.id);
    for (const x of orphanEdges) await WF.db.del('edges', x.id);
    if (WF.wiki && WF.wiki.clearMapsIndex) WF.wiki.clearMapsIndex();
    WF.toast('已清理 ' + orphanTotal + ' 条孤儿数据', 'ok');
    renderView();
  });

  /* 云端 API 分析配置：服务商预设 → 预填表单 */
  WF.action('cloud-api-config', async function () {
    const cur = (await WF.db.metaGet('cloudApiConfig')) || {};
    const preset = await WF.actionDialog('☁️ 云端 API 预设',
      '<p>选择服务商后填入你的 API Key（仅保存在本机）。</p>',
      [
        { label: '🚀 DeepSeek 官方', value: 'deepseek', kind: 'primary' },
        { label: '⚡ 硅基流动 SiliconFlow', value: 'siliconflow' },
        { label: '自定义 / 中转站', value: 'custom' },
        { label: '取消', value: null }
      ]);
    if (!preset) return;
    const PRESETS = {
      deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', tip: '在 platform.deepseek.com 创建 API Key（sk-…）' },
      siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3', tip: '在 cloud.siliconflow.cn 创建 API Key' },
      custom: { baseUrl: cur.baseUrl || '', model: cur.model || 'gpt-4o-mini', tip: '填写任意 OpenAI 兼容地址与 Key' }
    };
    const P = PRESETS[preset];
    /* 先收集配置，再在独立动作中测试，避免同一 dialog 的 close 事件串到下一个表单。 */
    const res = await WF.openFormModal({
      title: '☁️ 云端 API 分析配置',
      fields: [
        { name: 'baseUrl', label: 'API 地址（可填基础地址或完整 /chat/completions）', required: true, value: P.baseUrl, placeholder: 'https://api.openai.com/v1 等' },
        { name: 'apiKey', label: 'API Key（' + P.tip + '）', required: true, value: cur.apiKey || '', placeholder: 'sk-…' },
        { name: 'model', label: '模型名（已按预设填好）', required: true, value: P.model, placeholder: 'deepseek-chat 等' }
      ],
      submitText: '保存'
    });
    if (!res || !res.baseUrl) return;
    const nextCfg = { baseUrl: res.baseUrl.trim(), apiKey: res.apiKey, model: res.model || 'gpt-4o-mini' };
    await WF.db.metaSet('cloudApiConfig', nextCfg);
    const savedCfg = await WF.db.metaGet('cloudApiConfig');
    if (!savedCfg || savedCfg.baseUrl !== nextCfg.baseUrl || savedCfg.apiKey !== nextCfg.apiKey || savedCfg.model !== nextCfg.model) {
      WF.toast('云端 API 保存校验失败，请重试', 'warn');
      return;
    }
    WF.toast('云端 API 已配置，导入/粘贴分析时可选择「云端 API」', 'ok');
    await renderSettings();
    const test = await WF.actionDialog('测试连接', '<p>将发送一条极短测试请求，服务商可能按量计费，不会上传你的文档。</p>', [
      { label: '测试刚保存的配置', value: 'test', kind: 'primary' }, { label: '稍后测试', value: null, kind: 'ghost' }
    ]);
    if (test === 'test') {
      WF.progress.show('正在测试云端 API…', { cancel: WF.fileimport.cloudCancel });
      try {
        await WF.fileimport.cloudTestConfig(nextCfg, function (msg) { WF.progress.show(msg, { cancel: WF.fileimport.cloudCancel }); });
        WF.toast('连接成功，模型返回格式正常', 'ok');
      } catch (e) { WF.toast('连接测试失败：' + (e.message || '未知错误'), 'warn'); }
      finally { WF.progress.hide(); }
    }
  });

  /* ---------- 全局快速跳转（Ctrl/Cmd+K） ---------- */
  let qjPool = [], qjSel = 0, qjShown = [], qjOther = [];
  function qjScore(it, q) {
    const nm = (it.name || '').toLowerCase();
    if (!q) return 1;
    if (nm === q) return 100;
    if (nm.indexOf(q) === 0) return 80;
    if (nm.indexOf(q) !== -1) return 60;
    if ((it.tags || []).some(function (tg) { return String(tg).toLowerCase().indexOf(q) !== -1; })) return 40;
    if ((it.body || '').toLowerCase().includes(q) || (it.fieldText || '').includes(q)) return 20;
    return -1;
  }
  function qjRenderList(list) {
    /* O-195 空结果提示 */
    if (!list || !list.length) {
      const box2 = document.getElementById('qj-list');
      if (box2) box2.innerHTML = '<div style="padding:10px;color:var(--muted);font-size:13px">无匹配结果——试试更短的关键词或 #标签</div>';
      return;
    }
    const box = document.getElementById('qj-list');
    if (!box) return;
    if (!list.length) { box.innerHTML = '<div class="qj-empty">没有匹配的条目或地图</div>'; return; }
    box.innerHTML = list.map(function (it, i) {
      const t = it._cmd ? { icon: it.icon || '⚡', color: '#e8a53a' } :
        (it._map ? { icon: '🗺️', color: '#3fa87c' } : it.typeMeta);
      const other = it.worldId && it.worldId !== wid();
      return '<div class="qj-item' + (i === qjSel ? ' sel' : '') + '" data-i="' + i + '">' +
        '<span class="dot" style="background:' + (/^#[\da-f]{6}$/i.test(t.color) ? t.color : '#94a3b8') + '">' + WF.esc(t.icon) + '</span>' +
        '<span class="qj-name"' + (it._cmd ? '' : ' data-wf-skip') + '>' + WF.esc(it.name) + '</span>' +
        '<span class="e-sub">' + (it._cmd ? WF.esc(WF.t('命令')) : it._map ? WF.esc(WF.t('地图')) : WF.typeLabelHtml(it.type)) + (other ? ' · 🌍 ' + (it.wname ? '<span data-wf-skip>' + WF.esc(it.wname) + '</span>' : WF.esc(WF.t('其他世界'))) : '') + '</span></div>';
    }).join('');
    box.querySelectorAll('.qj-item').forEach(function (el) {
      el.addEventListener('click', function () { qjOpen(list[Number(el.dataset.i)]); });
    });
    const selEl = box.querySelector('.qj-item.sel');
    if (selEl) selEl.scrollIntoView({ block: 'nearest' });
  }
  function qjOpen(it) {
    if (!it) return;
    if (it._cmd) { const dlg = document.getElementById('wf-dialog'); if (dlg.open) dlg.close(); it.run(); return; }
    const dlg = document.getElementById('wf-dialog');
    if (dlg.open) dlg.close();
    if (it.worldId && it.worldId !== wid()) {
      /* 跨世界命中：先切世界再打开条目 */
      WF.app.setWorld(it.worldId).then(function () {
        if (wid() === it.worldId) WF.wiki.openEntry(it.id);
      });
      return;
    }
    if (it._map) {
      WF.app.show('map');
      setTimeout(function () { WF.actions['map-open']({ dataset: { id: it.id } }); }, 60);
    } else {
      WF.wiki.openEntry(it.id);
    }
  }

  /* ---------- 命令面板（Ctrl+K 输入 > 前缀） ---------- */
  const QJ_COMMANDS = [
    { name: '新建条目', icon: '＋', run: function () { WF.actions['wiki-new'](); } },
    { name: '导入文档', icon: '📥', run: function () { WF.actions['import-doc'] ? WF.actions['import-doc']() : (document.getElementById('nav-toggle') && WF.app.show('home')); } },
    { name: '导出当前世界', icon: '📤', run: function () { WF.actions['export-world']({ dataset: { id: '' } }); } },
    { name: '导出单文件分享页', icon: '🌐', run: function () { WF.actions['export-world-html']({ dataset: { id: '' } }); } },
    { name: '导出 EPUB 电子书', icon: '📚', run: function () { WF.actions['export-world-epub'](); } },
    { name: '导出 Markdown 文稿', icon: '📝', run: function () { WF.actions['export-world-md']({ dataset: { id: '' } }); } },
    { name: '切换深浅色主题', icon: '🎨', run: function () { document.getElementById('theme-btn') && document.getElementById('theme-btn').click(); } },
    { name: '数据体检', icon: '🩺', run: function () { WF.actions['data-health'](); } },
    { name: '打开回收站', icon: '🗑️', run: function () { WF.actions['trash-open'](); } },
    { name: '查看快照', icon: '🗂️', run: function () { WF.actions['snapshot-open'](); } },
    { name: '使用帮助', icon: '❓', run: function () { document.getElementById('help-btn') && document.getElementById('help-btn').click(); } },
  ];
  function commandMatches(q) {
    /* q 已含 '>' 前缀，匹配去掉前缀后的关键词 */
    const kw = q.slice(1).toLowerCase();
    return QJ_COMMANDS.filter(function (c) { return !kw || c.name.toLowerCase().indexOf(kw) !== -1; }).slice(0, 10);
  }

  function quickJumpMatches(q) {
    const recentFirst = function (a, b) { return b.updatedAt - a.updatedAt; };
    if (q.charAt(0) === '>') return commandMatches(q);
    if (q.charAt(0) === '#') {
      return qjPool.filter(function (it) {
        return !it._map && it.tags.some(function (tag) { return String(tag).toLowerCase().includes(q.slice(1)); });
      }).sort(recentFirst).slice(0, 12);
    }
    if (!q) return qjPool.slice().sort(recentFirst).slice(0, 12);
    const ranked = function (pool, limit) {
      return pool.map(function (it) { return { it: it, score: qjScore(it, q) }; })
        .filter(function (r) { return r.score > 0; })
        .sort(function (a, b) { return b.score - a.score || recentFirst(a.it, b.it); })
        .slice(0, limit).map(function (r) { return r.it; });
    };
    const matches = ranked(qjPool, 12);
    return matches.length ? matches : ranked(qjOther, 6);
  }

  async function openQuickJump() {
    const worldId = wid();
    if (!worldId) { WF.toast('请先选择或创建一个世界', 'warn'); return; }
    const dlg = document.getElementById('wf-dialog');
    if (dlg.open) return;
    const [allE, allM, worlds] = await Promise.all([WF.db.peekRaw('entries'), WF.db.peekRaw('maps'), WF.db.all('worlds')]);
    if (dlg.open || wid() !== worldId) return;
    const worldNames = new Map(worlds.map(function (w) { return [w.id, w.name]; }));
    const events = WF.wiki.eventIndex(allE);
    qjPool = allM.filter(function (m) { return m.worldId === worldId; })
      .map(function (m) { return { id: m.id, name: m.name, _map: true, tags: [], updatedAt: m.updatedAt }; });
    qjOther = [];
    allE.forEach(function (e) {
      if (!e.name || !worldNames.has(e.worldId)) return;
      const type = e.type || '其他';
      const currentWorld = e.worldId === worldId;
      const typeMeta = currentWorld && WF.typeMirror && Object.prototype.hasOwnProperty.call(WF.typeMirror, type) ? WF.typeMirror[type] :
        (Object.prototype.hasOwnProperty.call(WF.TYPES, type) ? WF.TYPES[type] : WF.TYPES['其他']);
      const item = {
        id: e.id, name: e.name, type: type, typeMeta: typeMeta, tags: e.tags || [], body: e.body || '',
        worldId: e.worldId, wname: worldNames.get(e.worldId), updatedAt: e.updatedAt,
        fieldText: (WF.wiki.fieldSearchText(e) + ' ' + WF.wiki.currencySearchText(e, events)).toLowerCase()
      };
      (currentWorld ? qjPool : qjOther).push(item);
    });
    dlg.innerHTML = '<div class="dlg-body qj-body">' +
      '<input id="qj-input" class="search-box" placeholder="🔍 跳转到条目 / 地图…（↑↓ 选择，Enter 打开，Esc 关闭）" autocomplete="off">' +
      '<div id="qj-list" class="qj-list"></div></div>';
    dlg.showModal();
    const inp = document.getElementById('qj-input');
    qjSel = 0;
    try { inp.value = sessionStorage.getItem('qjLast') || ''; } catch (eQ) { /* 忽略 */ }
    function updateMatches() {
      qjSel = 0;
      qjShown = quickJumpMatches(inp.value.trim().toLowerCase());
      qjRenderList(qjShown);
    }
    updateMatches();
    inp.focus();
    inp.addEventListener('input', function () {
      try { sessionStorage.setItem('qjLast', inp.value); } catch (eQ) { /* 忽略 */ }
      updateMatches();
    });
    inp.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown') { ev.preventDefault(); qjSel = Math.min(qjSel + 1, qjShown.length - 1); qjRenderList(qjShown); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); qjSel = Math.max(qjSel - 1, 0); qjRenderList(qjShown); }
      else if (ev.key === 'Enter') { ev.preventDefault(); qjOpen(qjShown[qjSel]); }
    });
  }
  WF.action('quick-jump', openQuickJump);

  /* 快捷键：编辑条目时 Ctrl/Cmd+S 保存；Ctrl/Cmd+K 快速跳转；Ctrl+E 编辑当前条目；
     Ctrl+F 聚焦当前视图搜索框；Ctrl+1~7 切换视图 */
  document.addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'K')) {
      ev.preventDefault();
      openQuickJump();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 's' || ev.key === 'S')) {
      if (WF.wiki && WF.wiki.editing) {
        ev.preventDefault();
        const btn = document.querySelector('[data-action="wiki-save"]');
        if (btn) btn.click();
      }
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'e' || ev.key === 'E')) {
      if (state.view === 'wiki' && !(WF.wiki && WF.wiki.editing)) {
        ev.preventDefault();
        const btn = document.querySelector('[data-action="wiki-edit"]');
        if (btn) btn.click();
        else { const sel2 = document.querySelector('.entry-item.active'); if (sel2) sel2.click(); }
      }
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'f' || ev.key === 'F')) {
      ev.preventDefault();
      const box = document.querySelector('main.active .search-box, main.active .map-search');
      if (box) { box.focus(); box.select && box.select(); }
      return;
    }
    const VKEYS = { '1': 'home', '2': 'wiki', '3': 'map', '4': 'graph', '5': 'timeline', '6': 'outline', '7': 'settings' };
    if ((ev.ctrlKey || ev.metaKey) && VKEYS[ev.key]) {
      ev.preventDefault();
      show(VKEYS[ev.key]);
      return;
    }
    /* 单键快捷键（对标 Notion/Obsidian）：非输入状态下 N=新建条目，/=聚焦搜索 */
    const ae = document.activeElement;
    const typing = !ae || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable || document.querySelector('dialog[open]');
    if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (state.view === 'wiki' && (ev.key === 'n' || ev.key === 'N')) {
      ev.preventDefault();
      if (WF.actions['wiki-new']) WF.actions['wiki-new']();
      return;
    }
    if (ev.key === '/') {
      const sel2 = state.view === 'wiki' ? '[data-role="wiki-search"]'
        : state.view === 'graph' ? '#graph-node-search'
        : state.view === 'map' ? '.map-search' : null;
      if (sel2) {
        ev.preventDefault();
        const box2 = document.querySelector(sel2);
        if (box2) { box2.focus(); box2.select && box2.select(); }
      }
    }
  });

  document.addEventListener('DOMContentLoaded', boot);

  /* O-160 编辑未保存时离开提示 */
  window.addEventListener('beforeunload', function (e2) {
    if (WF.wiki && WF.wiki.editing) {
      e2.preventDefault();
      e2.returnValue = '正在编辑的条目尚未保存';
      return e2.returnValue;
    }
  });

  /* Android 返回键由 MobileShell 优先承接，兼容旧 App 插件；键盘交给原生。 */
  (function () {
    function bindBack() {
      if (WF.mobile) WF.mobile.bindBack({ getView: function () { return state.view; }, show: show });
    }
    bindBack();
    document.addEventListener('DOMContentLoaded', bindBack, { once: true });
  })();

  /* 内存压力监测：>500MB 时提示用户 */
  if (performance.memory) {
    const memTimer = setInterval(function () {
      const used = performance.memory.usedJSHeapSize;
      if (used > 500 * 1024 * 1024) {
        clearInterval(memTimer);   /* 提示过一次即自停，不留常驻定时器 */
        window.__memWarned = true;
        WF.toast('⚠️ 内存使用较高（' + Math.round(used / 1048576) + 'MB），建议保存并刷新页面', 'warn');
      }
    }, 60000);
  }


  return { show: show, setWorld: setWorld, touchWorld: touchWorld, noWorldHtml: noWorldHtml, insertPack: insertPack, readSummary: readSummary, packWorld: packWorld, refresh: function () { renderView(); }, get worldId() { return state.worldId; } };
})();
