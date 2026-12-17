/* ============ 世界锻造 · 交互地图 ============ */
WF.mapview = (function () {
  const ICONS = ['📍', '🏰', '⚔️', '⛏️', '🏕️', '⛰️', '🌊', '🔮', '🚩', '💀', '🕯️', '🌲', '⛵', '🔥'];
  let cur = null, mode = 'pan';
  let zoom = 1, panX = 0, panY = 0, baseW = 0, baseH = 0, displayWidth = 0;
  let drawing = null;
  let pathDrawing = null;       /* 路径绘制中：{points:[[x,y],...]} 百分比坐标 */            /* 区域绘制中：{points:[[x,y],...]} 百分比坐标 */
  let panning = false, panStart = null;
  let markerDrag = null;         /* {id, el, marker, startX, startY, moved, pct} */
  let labelDrag = null, movedLabelId = '', movedLabelAt = 0;
  let mapPanel = 'base';         /* base / terrain / climate / nature / human / draw / profile / 3d */
  let drawStroke = null, drawFrame = 0;
  let profilePick = null, terrainCache = null, terrainView = null;
  let threeLoad = null;
  const PROFILE_DEFAULT = [[8, 50], [92, 50]];
  const THEMES = ['terrain', 'climate', 'nature', 'human'];
  let rulerPts = [];
  let hiddenGroups = new Set();
  let showGrid = false;
  let entryCache = {};           /* entryId → {type,name} 轻量缓存（地图标记分组用） */   /* 地图标记按类型分组的隐藏集合 */             /* 测距点列（百分比坐标） */
  let poiOpen = null;            /* 当前打开的 POI 卡片 marker id */
  let displayUrl = '';           /* 当前地图的显示副本 URL */
  let hdOn = false;              /* 是否已切换到原图（按需高清） */
  let stampSel = { kind: 'pine' };   /* 当前图章样式：{kind:'pine'} 或 {kind:'custom', img:dataURL} */
  let stampSize = 64;                /* 图章基准尺寸（底图像素） */
  let stampDrag = null;              /* 图章拖拽：{id, el, stamp, startX, startY, moved, pct} */
  let movedStampId = '', movedStampAt = 0;  /* 刚拖完的图章（抑制误触管理框） */
  let chron = null;                  /* 编年回放：{events,min,max,cur,playing,timer,speed} */
  let stampImgCache = {};            /* 图章素材 Image 缓存（导出用） */

  function wid() { return WF.app.worldId; }
  var _vp = null, _canvas = null, _img = null, _domDirty = true;
  function bustDom() { _domDirty = true; }
  function vp() { if (_domDirty || !_vp) _vp = document.querySelector('.map-viewport'); return _vp; }
  function canvasEl() { if (_domDirty || !_canvas) _canvas = document.querySelector('.map-canvas'); return _canvas; }
  function imgEl() { if (_domDirty || !_img) _img = document.querySelector('.map-canvas img'); return _img; }

  /* ---------- 视图 ---------- */
  async function render(job) {
    const renderWorld = wid();
    _domDirty = true; _vp = null; _canvas = null; _img = null;
    const v = document.getElementById('view-map');
    if (!wid()) { v.innerHTML = WF.app.noWorldHtml(); return; }
    const maps = (await WF.db.all('maps')).filter(function (m) { return m.worldId === renderWorld; });
    if (job) job.check();
    if (wid() !== renderWorld) return;
    if (cur) {
      if (cur.worldId !== wid()) cur = null;
      else {
        const fresh = maps.find(function (m) { return m.id === cur.id; });
        if (fresh) cur = fresh; else cur = null;
      }
    }
    v.innerHTML =
      '<div class="view-head"><div><h1><span class="he-e">🗺️ </span>交互地图</h1>' +
      '<div class="sub">标记 / 区域 / 标签数量均无限制 · 图片直接存在本地</div></div>' +
      '<div class="head-actions"><button class="btn" data-action="map-auto">✨ 自动绘制</button><button class="btn" data-action="map-aisemantic" title="用已下载的 AI 模型读懂条目语义，按方位/海岸/地形规划布局">🤖 AI 语义绘制</button><button class="btn" data-action="map-ai">🪄 AI 地图</button><button class="btn primary" data-action="map-new">＋ 新建地图</button></div></div>' +
      '<div class="split"><div class="side-list"><div class="list-scroll" id="map-list"></div>' +
      '<div class="e-sub">共 ' + maps.length + ' 张地图 · 无上限</div></div>' +
      '<div id="map-stage" style="flex:1;min-width:0"></div></div>';
    const listBox = document.getElementById('map-list');
    listBox.innerHTML = maps.length ? maps.map(function (m) {
      const thumb = m.image
        ? '<img class="map-thumb" alt="" data-map="' + m.id + '">'
        : '<div class="map-thumb map-thumb-empty">🗺️</div>';
      return '<div class="map-item' + (cur && cur.id === m.id ? ' active' : '') + '" data-action="map-open" data-id="' + m.id + '">' +
        thumb +
        '<div style="min-width:0"><div class="e-name" data-wf-skip>' + WF.esc(m.name) + '</div>' +
        '<div class="e-sub">' + (m.markers || []).length + ' 标记 · ' + (m.regions || []).length + ' 区域</div></div></div>';
    }).join('') : '<div class="empty"><div class="big">🗺️</div><p>还没有地图</p></div>';
    /* 缩略图异步填充：避免列表解码整张大图（8 张 × 2.5MB） */
    maps.forEach(function (m2) {
      if (!m2.image) return;
      const im = listBox.querySelector('img[data-map="' + m2.id + '"]');
      if (im) WF.thumb(m2.image, 128, function (t) { im.src = t; });
    });
    if (cur) setStage(cur);
    else document.getElementById('map-stage').innerHTML =
      '<div class="empty" style="height:calc(100vh - 130px);display:flex;flex-direction:column;justify-content:center">' +
      '<div class="big">🧭</div><p>选择或新建一张地图，放置标记、绘制区域。</p>' +
      '<div style="display:flex;gap:10px;justify-content:center">' +
      '<button class="btn primary" data-action="map-new">＋ 新建地图</button>' +
      '<button class="btn" data-action="map-auto">✨ 根据地点自动绘制</button></div></div>';
  }

  function toolbarHtml() {
    const modes = [
      ['pan', '🖐 平移'], ['marker', '📍 标记'], ['region', '⬡ 区域'], ['path', '🛤 路径'], ['stamp', '🌲 图章'], ['label', '🏷 标签'], ['ruler', '📏 测距'], ['erase', '🧹 删除'], ['grid', '⊞ 网格']
    ];
    return '<div class="map-toolbar">' +
      modes.map(function (m) {
        return '<button class="mode-btn' + (mode === m[0] ? ' active' : '') + '" data-mode="' + m[0] + '" data-action="map-mode">' + m[1] + '</button>';
      }).join('') +
      '<span style="width:1px;height:22px;background:var(--border);margin:0 4px"></span>' +
      '<button class="mode-btn" data-action="map-zoom" data-f="1.25">🔍＋</button>' +
      '<button class="mode-btn" data-action="map-zoom" data-f="0.8">🔍－</button>' +
      '<button class="mode-btn" data-action="map-fit">⛶ 适应窗口</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="terrain">⛰️ 地形</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="climate">🌦️ 气候</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="nature">🌿 自然</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="human">🏛️ 人文</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="profile">📈 剖面</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="3d">🧊 3D</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="draw">✍️ 手绘</button>' +
      '<button class="mode-btn" data-action="map-panel" data-panel="base">🗺️ 底图</button>' +
      '<button class="mode-btn" data-action="map-night" id="map-night-btn">🌙 夜间</button>' +
      '<button class="mode-btn" data-action="map-chron" title="时间线×地图联动：按年份推进，事件标记依次点亮">⏳ 编年回放</button>' +
      '<span style="width:1px;height:22px;background:var(--border);margin:0 4px"></span>' +
      '<button class="mode-btn" data-action="map-style">🎨 ' + ((cur && cur.visualStyle === 'parchment') ? '羊皮纸' : (cur && cur.visualStyle === 'paper') ? '白纸' : (cur && cur.visualStyle === 'nautical') ? '海图' : '经典') + '</button>' +
      '<button class="mode-btn" data-action="map-rename">✏️ 重命名</button>' +
      '<label class="map-dl-choice"><input type="checkbox" id="map-export-overlays" checked> 合成图层/标记</label>' +
      '<button class="mode-btn" data-action="map-export">🖼️ 导出图片</button>' +
      '<button class="mode-btn" data-action="map-export-poi" title="把全部标记导出为 CSV 表格或 Markdown 清单">📋 导出标记</button>' +
      '<button class="mode-btn" data-action="map-delete">🗑️ 删除地图（' + ((cur && cur.markers || []).length) + ' 标记）</button>' +
      '<button class="mode-btn" data-action="map-finish-region" id="map-finish" style="display:none;color:#fff;background:var(--accent2);border-color:transparent">✔ 完成区域（Enter）</button>' +
      '<button class="mode-btn" data-action="map-cancel-region" id="map-cancel-region" style="display:none">✖ 取消</button>' +
      '<button class="mode-btn" data-action="map-finish-path" id="map-finish-path" style="display:none;color:#fff;background:var(--accent);border-color:transparent">✔ 完成路径（Enter）</button>' +
      '<button class="mode-btn" data-action="map-cancel-path" id="map-cancel-path" style="display:none">✖ 取消</button>' +
      '<span class="map-hint" id="map-hint"></span>' +
      '</div>';
  }

  function markerGroupBar() {
    if (!cur || !(cur.markers || []).length) return '';
    const typeCount = {};
    cur.markers.forEach(function (mk) {
      if (!mk.entryId) return;
      const en = entryCache[mk.entryId];
      const tp = en ? en.type : null;
      if (tp) typeCount[tp] = (typeCount[tp] || 0) + 1;
    });
    const keys = Object.keys(typeCount).sort();
    if (keys.length < 2) return '';
    return '<div class="map-ui map-groupbar">' +
      '<span class="e-sub" style="margin-right:4px">显示：</span>' +
      keys.map(function (tp) {
        const t = WF.typeIcon ? WF.typeIcon(tp) : '📌';
        const on = !hiddenGroups.has(tp);
        return '<button class="chip' + (on ? ' on' : '') + '" data-action="map-toggle-group" data-type="' + WF.esc(tp) + '">' + t + ' ' + WF.typeLabelHtml(tp) + ' (' + typeCount[tp] + ')</button>';
      }).join('') + '</div>';
  }

  WF.action('map-toggle-group', function (el) {
    const tp = el.dataset.type;
    if (hiddenGroups.has(tp)) hiddenGroups.delete(tp); else hiddenGroups.add(tp);
    drawOverlays();
  });

    function hintText() {
    return {
      pan: '拖拽平移 · 滚轮缩放 · 点击标记查看详情',
      marker: '点击地图任意位置放置标记',
      region: '连续单击添加顶点，按 Enter 或点「完成区域」结束',
      label: '点击地图任意位置放置文字标签',
      ruler: '依次点击地点测距（1 逻辑里 ≈ 1 里），按 Esc 结束',
      erase: '点击标记 / 标签 / 区域将其删除',
      path: '连续单击添加路径点，按 Enter 或点「完成路径」结束',
      stamp: '选好图章样式后点击地图盖章；在平移模式下可拖动图章微调位置',
      grid: '网格叠加模式：点击切换开关'
    }[mode] || '';
  }

  function setStage(m) {
    closeTerrainView();
    clearTimeout(viewSaveTimer);
    cur = m; mode = 'pan'; mapPanel = 'base'; profilePick = null;
    drawStroke = null; drawing = null; pathDrawing = null; panning = false; stampDrag = null;
    if (chron) { clearInterval(chron.timer); chron = null; }
    markerDrag = null; labelDrag = null; movedLabelId = ''; editRegionId = null; mapPtrs.clear(); pinchD = 0;
    baseW = 0; baseH = 0; switching = false; terrainCache = null;
    bustDom();
    rulerPts = []; poiOpen = null;
    const st = document.getElementById('map-stage');
    if (!st) return;
    st.innerHTML = toolbarHtml() + '<div id="map-theme-key" class="map-theme-key" hidden></div>' +
      '<div class="map-viewport mode-pan">' +
      '<div class="map-canvas"><img alt=""><canvas class="map-layer-canvas" id="map-layer-canvas"></canvas>' +
      '<svg class="map-overlay"></svg><div class="markers-layer"></div></div>' +
      '<input class="map-ui map-search" id="map-search" data-role="map-search" placeholder="🔍 搜索标记，回车定位…" autocomplete="off">' +
      '<div class="map-ui map-search-list" id="map-search-list" style="display:none"></div>' +
      markerGroupBar() +
      '<div class="map-ui map-edit-controls" id="map-edit-controls" style="display:none"><label>画笔 <input id="map-draw-color" type="color" value="#e55353"></label><label>粗细 <input id="map-draw-width" type="range" min="2" max="24" value="8"></label><label>透明度 <input id="map-draw-alpha" type="range" min="15" max="100" value="85"></label><select id="map-draw-layer" data-role="map-draw-layer" aria-label="手绘图层"><option value="draw">自由手绘</option><option value="climate">气候</option><option value="nature">自然</option><option value="human">人文</option></select><label><input id="map-draw-erase" type="checkbox">橡皮</label><button data-action="map-draw-undo" title="撤销上一笔">↶</button><button data-action="map-draw-clear" title="清空手绘">⌫</button></div>' +
      '<div class="map-ui map-profile-panel" id="map-profile" style="display:none"></div>' +
      '<div class="map-ui map-stamp-panel" id="map-stamp-panel" style="display:none"></div>' +
      '<div class="map-ui map-chron-panel" id="map-chron-panel" style="display:none"></div>' +
      '<div class="map-ui map-3d-panel" id="map-3d" style="display:none"><div class="terrain-3d-placeholder">选择「地形」查看高程着色与阴影；3D 网格需设备支持 WebGL。</div></div>' +
      '<div class="map-ui map-zoomctl">' +
      '<button data-action="map-zoom" data-f="1.35" title="放大">＋</button>' +
      '<button data-action="map-zoom" data-f="0.74" title="缩小">－</button>' +
      '<button data-action="map-fit" title="适应窗口">⛶</button>' +
      '<button data-action="map-fs" title="全屏显示地图">⛶⛶</button>' +
      '</div>' +
      '<div class="map-ui map-scalebar" id="map-scale" data-action="map-unit" title="点击切换比例尺单位（里 / 公里 / 英里）"><span class="msb-bar"></span><span class="msb-label">—</span></div>' +
      '<div class="map-ui map-minimap" id="map-minimap"><img alt="" draggable="false"><div class="mm-viewport"></div></div>' +
      '<div class="map-ui" id="map-poi" style="display:none"></div>' +
      '</div>';
    const viewport = vp();
    viewport.addEventListener('click', function (event) {
      if (event.target.closest('.map-ui, [data-action]')) return;
      const image = imgEl(), rect = image && image.getBoundingClientRect();
      if (!rect || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
      WF.actions['map-stage-click'](viewport, event);
    });
    const img = imgEl();
    /* 显示副本：交互视图加载 ≤3200px 降采样版，避免 6400×4000 巨型图层缩放栅格化卡顿 */
    WF.mapDisplay(m, function (url) {
      if (cur !== m || !img.isConnected) return;
      displayUrl = url || m.image || ''; hdOn = false;
      if (!displayUrl) return;
      img.onload = async function () {
        if (cur !== m || !img.isConnected || !img.naturalWidth) return;
        img.onload = null;
        baseW = img.naturalWidth; baseH = img.naturalHeight;
        displayWidth = baseW;
        const c = img.parentElement;
        c.style.width = baseW + 'px'; c.style.height = baseH + 'px';
        c.querySelector('.map-overlay').setAttribute('viewBox', '0 0 ' + baseW + ' ' + baseH);
        const sv = await WF.db.metaGet('mapview_' + m.worldId + '_' + m.id).catch(function () { return null; });
        if (cur !== m || !img.isConnected) return;
        if (sv && Number.isFinite(sv.z) && sv.z >= .05 && sv.z <= 6) {
          const r = viewport.getBoundingClientRect();
          zoom = sv.z;
          panX = r.width / 2 - sv.cx * (baseW / 1600) * zoom;
          panY = r.height / 2 - sv.cy * (baseH / 1000) * zoom;
          apply();
        } else fit();
        drawOverlays(); refreshHint();
      };
      img.onerror = function () { if (cur === m && img.isConnected) WF.toast('地图底图读取失败', 'warn'); };
      img.src = displayUrl;
      if (img.complete && img.naturalWidth && img.onload) img.onload();
    });
    refreshHint();
  }

  /* 按需高清：放大 ≥2× 切原图，缩回 <1.5× 换显示副本（屏幕视野保持不变） */
  let switching = false;
  function applyHD() {
    if (!cur || !imgEl() || !baseW || switching || !displayUrl || !cur.image || cur.image === displayUrl) return;
    const displayZoom = zoom * baseW / displayWidth;
    const wantHD = displayZoom >= 2 && !hdOn;
    const wantSD = displayZoom < 1.5 && hdOn;
    if (!wantHD && !wantSD) return;
    const v = vp(); if (!v) return;
    const r = v.getBoundingClientRect();
    const wcx = (r.width / 2 - panX) / zoom, wcy = (r.height / 2 - panY) / zoom;
    const oldBaseW = baseW;
    hdOn = wantHD;
    switching = true;
    const img = imgEl();
    img.onload = function () {
      switching = false;
      const kReal = img.naturalWidth / oldBaseW;
      if (kReal === 1) { apply(); return; }
      baseW = img.naturalWidth; baseH = img.naturalHeight;
      const c = canvasEl();
      c.style.width = baseW + 'px'; c.style.height = baseH + 'px';
      c.querySelector('.map-overlay').setAttribute('viewBox', '0 0 ' + baseW + ' ' + baseH);
      zoom = zoom / kReal;                       /* 内容屏幕大小不变 */
      panX = r.width / 2 - wcx * zoom;           /* wcx×zoom 旧=新（同地面点居中） */
      panY = r.height / 2 - wcy * zoom;
      apply();
    };
    img.src = wantHD ? (cur.image || '') : displayUrl;
  }

  /* ---------- 渲染覆盖层 ---------- */
  /* ---------- 图章系统（对标 Wonderdraft 资产图章） ----------
     内置 12 种程序化绘制的奇幻地图符号，另支持上传自定义 PNG 图章。 */
  const STAMP_KINDS = [
    ['pine', '针叶林'], ['tree', '阔叶树'], ['mountain', '山峰'], ['hill', '丘陵'],
    ['house', '房屋'], ['castle', '城堡'], ['tower', '瞭望塔'], ['tent', '营地'],
    ['ship', '帆船'], ['bridge', '桥梁'], ['flag', '旗帜'], ['ruins', '遗迹']
  ];
  const _stampAssets = {};
  function stampAssetUrl(kind) {
    if (_stampAssets[kind]) return _stampAssets[kind];
    const cv = document.createElement('canvas');
    cv.width = 128; cv.height = 128;
    const g = cv.getContext('2d');
    const shadow = function () { g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(64, 112, 34, 8, 0, 0, Math.PI * 2); g.fill(); };
    const trunk = function (x, y, w, h) { g.fillStyle = '#6b4a2f'; g.fillRect(x - w / 2, y, w, h); };
    g.lineJoin = 'round'; g.lineCap = 'round';
    switch (kind) {
      case 'pine':
        shadow(); trunk(64, 92, 10, 22);
        g.fillStyle = '#2e6b45';
        [[64, 22, 44, 34], [64, 46, 34, 28], [64, 68, 24, 24]].forEach(function (t) {
          g.beginPath(); g.moveTo(t[0], t[1]); g.lineTo(t[0] - t[2] / 2, t[1] + t[3]); g.lineTo(t[0] + t[2] / 2, t[1] + t[3]); g.closePath(); g.fill();
        });
        g.fillStyle = 'rgba(255,255,255,.22)'; g.beginPath(); g.moveTo(64, 22); g.lineTo(50, 74); g.lineTo(58, 74); g.closePath(); g.fill();
        break;
      case 'tree':
        shadow(); trunk(64, 88, 12, 26);
        g.fillStyle = '#4a8f5c';
        [[50, 66, 22], [78, 66, 22], [64, 50, 24], [64, 76, 20]].forEach(function (c) {
          g.beginPath(); g.arc(c[0], c[1], c[2], 0, Math.PI * 2); g.fill();
        });
        g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.arc(56, 46, 12, 0, Math.PI * 2); g.fill();
        break;
      case 'mountain':
        shadow();
        g.fillStyle = '#8b8fa3'; g.beginPath(); g.moveTo(64, 18); g.lineTo(20, 104); g.lineTo(108, 104); g.closePath(); g.fill();
        g.fillStyle = '#6d7185'; g.beginPath(); g.moveTo(64, 18); g.lineTo(64, 104); g.lineTo(108, 104); g.closePath(); g.fill();
        g.fillStyle = '#eef2fa'; g.beginPath(); g.moveTo(64, 18); g.lineTo(48, 48); g.lineTo(58, 42); g.lineTo(64, 50); g.lineTo(70, 42); g.lineTo(80, 48); g.closePath(); g.fill();
        break;
      case 'hill':
        shadow();
        g.fillStyle = '#7ca06a'; g.beginPath(); g.moveTo(14, 104); g.quadraticCurveTo(64, 30, 114, 104); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 3; g.beginPath(); g.moveTo(34, 88); g.quadraticCurveTo(64, 46, 96, 88); g.stroke();
        break;
      case 'house':
        shadow();
        g.fillStyle = '#d9c9a8'; g.fillRect(38, 62, 52, 46);
        g.fillStyle = '#a0522d'; g.beginPath(); g.moveTo(30, 64); g.lineTo(64, 30); g.lineTo(98, 64); g.closePath(); g.fill();
        g.fillStyle = '#5b4632'; g.fillRect(58, 82, 14, 26);
        g.fillStyle = '#3a3f52'; g.fillRect(44, 72, 10, 10); g.fillRect(74, 72, 10, 10);
        break;
      case 'castle':
        shadow();
        g.fillStyle = '#9aa0b5'; g.fillRect(30, 56, 68, 52);
        [[30, 30], [98, 30], [58, 40]].forEach(function (t) {
          g.fillStyle = '#8b90a5'; g.fillRect(t[0], t[1], 14, 78);
          g.fillStyle = '#6d7185'; g.beginPath(); g.moveTo(t[0] - 3, t[1] + 2); g.lineTo(t[0] + 7, t[1] - 12); g.lineTo(t[0] + 17, t[1] + 2); g.closePath(); g.fill();
        });
        g.fillStyle = '#5b6070'; g.fillRect(56, 84, 16, 24);
        g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(34, 60, 8, 44);
        break;
      case 'tower':
        shadow();
        g.fillStyle = '#9aa0b5'; g.fillRect(52, 44, 24, 64);
        g.fillStyle = '#8b90a5'; g.beginPath(); g.moveTo(46, 46); g.lineTo(64, 24); g.lineTo(82, 46); g.closePath(); g.fill();
        g.fillStyle = '#5b6070'; g.fillRect(60, 72, 8, 12);
        g.strokeStyle = '#6b4a2f'; g.lineWidth = 3; g.beginPath(); g.moveTo(76, 24); g.lineTo(76, 10); g.stroke();
        g.fillStyle = '#e55353'; g.beginPath(); g.moveTo(76, 10); g.lineTo(92, 14); g.lineTo(76, 20); g.closePath(); g.fill();
        break;
      case 'tent':
        shadow();
        g.fillStyle = '#c97b4a'; g.beginPath(); g.moveTo(64, 34); g.lineTo(28, 100); g.lineTo(100, 100); g.closePath(); g.fill();
        g.fillStyle = '#a05a30'; g.beginPath(); g.moveTo(64, 34); g.lineTo(52, 100); g.lineTo(76, 100); g.closePath(); g.fill();
        g.strokeStyle = '#6b4a2f'; g.lineWidth = 4; g.beginPath(); g.moveTo(64, 34); g.lineTo(64, 100); g.stroke();
        break;
      case 'ship':
        shadow();
        g.fillStyle = '#6b4a2f'; g.beginPath(); g.moveTo(24, 84); g.quadraticCurveTo(64, 100, 104, 84); g.lineTo(96, 70); g.lineTo(32, 70); g.closePath(); g.fill();
        g.fillStyle = '#eef2fa'; g.beginPath(); g.moveTo(64, 16); g.quadraticCurveTo(90, 40, 68, 66); g.lineTo(60, 66); g.quadraticCurveTo(58, 40, 64, 16); g.closePath(); g.fill();
        g.fillStyle = '#c9d4ea'; g.beginPath(); g.moveTo(58, 30); g.quadraticCurveTo(42, 46, 56, 64); g.lineTo(60, 64); g.lineTo(60, 30); g.closePath(); g.fill();
        break;
      case 'bridge':
        g.strokeStyle = '#6b4a2f'; g.lineWidth = 9; g.beginPath(); g.moveTo(16, 62); g.quadraticCurveTo(64, 88, 112, 62); g.stroke();
        g.strokeStyle = '#8a6a44'; g.lineWidth = 5; g.beginPath(); g.moveTo(16, 54); g.quadraticCurveTo(64, 80, 112, 54); g.stroke();
        for (let bi = 24; bi <= 104; bi += 16) { g.strokeStyle = '#6b4a2f'; g.lineWidth = 4; g.beginPath(); g.moveTo(bi, 56); g.lineTo(bi, 78); g.stroke(); }
        break;
      case 'flag':
        shadow();
        g.strokeStyle = '#6b4a2f'; g.lineWidth = 6; g.beginPath(); g.moveTo(64, 112); g.lineTo(64, 16); g.stroke();
        g.fillStyle = '#e8a53a'; g.beginPath(); g.moveTo(64, 18); g.quadraticCurveTo(92, 24, 88, 40); g.quadraticCurveTo(80, 34, 64, 42); g.closePath(); g.fill();
        break;
      case 'ruins':
        shadow();
        g.fillStyle = '#9aa0b5';
        [[34, 62, 12, 46], [58, 50, 12, 58], [84, 70, 12, 38]].forEach(function (c) { g.fillRect(c[0], c[1], c[2], c[3]); });
        g.fillRect(30, 44, 44, 10);
        g.fillStyle = 'rgba(46,107,69,.6)';
        [[36, 40], [62, 38], [86, 64]].forEach(function (c) { g.beginPath(); g.arc(c[0], c[1], 7, 0, Math.PI * 2); g.fill(); });
        break;
      default:
        g.fillStyle = '#888'; g.font = '64px sans-serif'; g.textAlign = 'center'; g.fillText('❓', 64, 84);
    }
    _stampAssets[kind] = cv.toDataURL('image/png');
    return _stampAssets[kind];
  }
  function stampUrlFor(st) {
    return st.kind === 'custom' && st.img ? st.img : stampAssetUrl(st.kind || 'pine');
  }
  function stampPx(st) { return Math.max(16, st.size || stampSize); }
  /* Wonderdraft 式平滑路线：中点二次贝塞尔过点拟合 */
  function smoothPathD(pxp) {
    if (!pxp.length) return '';
    if (pxp.length < 3) return 'M ' + pxp.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L ');
    let d = 'M ' + pxp[0][0].toFixed(1) + ' ' + pxp[0][1].toFixed(1);
    for (let i = 1; i < pxp.length - 1; i++) {
      const mx = (pxp[i][0] + pxp[i + 1][0]) / 2, my = (pxp[i][1] + pxp[i + 1][1]) / 2;
      d += ' Q ' + pxp[i][0].toFixed(1) + ' ' + pxp[i][1].toFixed(1) + ' ' + mx.toFixed(1) + ' ' + my.toFixed(1);
    }
    const lastP = pxp[pxp.length - 1];
    d += ' L ' + lastP[0].toFixed(1) + ' ' + lastP[1].toFixed(1);
    return d;
  }
  async function loadStampImage(st) {
    const url = stampUrlFor(st);
    if (stampImgCache[url]) return stampImgCache[url];
    const im = new Image();
    await new Promise(function (resolve, reject) { im.onload = resolve; im.onerror = reject; im.src = url; });
    stampImgCache[url] = im;
    return im;
  }
  function refreshStampPanel() {
    const panel = document.getElementById('map-stamp-panel');
    if (!panel) return;
    if (mode !== 'stamp') { panel.style.display = 'none'; return; }
    panel.style.display = '';
    const customs = stampLib();
    panel.innerHTML =
      '<div class="stamp-row">' + STAMP_KINDS.map(function (k) {
        return '<button class="stamp-pick' + (stampSel.kind === k[0] ? ' on' : '') + '" data-action="map-stamp-pick" data-kind="' + k[0] + '" title="' + k[1] + '"><img src="' + stampAssetUrl(k[0]) + '" alt="' + k[1] + '"></button>';
      }).join('') +
      customs.map(function (u, i) {
        return '<button class="stamp-pick' + (stampSel.kind === 'custom' && stampSel.img === u ? ' on' : '') + '" data-action="map-stamp-pick" data-kind="custom" data-img="' + i + '" title="自定义图章"><img src="' + u + '" alt="自定义"></button>';
      }).join('') +
      '<button class="stamp-pick stamp-add" data-action="map-stamp-upload" title="上传自定义图章（透明底 PNG 效果最佳）">＋</button></div>' +
      '<div class="stamp-row stamp-opts"><label>大小 <input type="range" min="28" max="180" step="4" value="' + stampSize + '" data-action="map-stamp-size"></label><span class="e-sub">点击地图盖章 · Esc 退出</span></div>';
  }
  function stampLib() {
    return stampLibCache || [];
  }
  let stampLibCache = null;
  async function ensureStampLib() {
    if (stampLibCache) return stampLibCache;
    stampLibCache = (await WF.db.metaGet('mapStampsLib')) || [];
    return stampLibCache;
  }

  function drawOverlays() {
    /* 填充 entryCache（异步，下次绘制生效） */
    if (cur && cur.markers && cur.markers.some(function (m2) { return m2.entryId && !entryCache[m2.entryId]; })) {
      WF.db.all('entryIndex').catch(function () { return []; }).then(function (idx) {
        idx.forEach(function (r2) { entryCache[r2.id] = { type: r2.type, name: r2.name }; });
      });
    }
    const c = canvasEl();
    if (!c || !cur) return;
    const svg = c.querySelector('.map-overlay');
    const layer = c.querySelector('.markers-layer');
    const px = function (p) { return p / 100 * baseW; };
    const py = function (p) { return p / 100 * baseH; };
    const theme = mapPanel === 'draw' ? drawLayer() : mapPanel;
    let sh = '';
    /* 战棋网格叠加（激活 showGrid stub）：5% 细线 / 10% 粗线 */
    if (showGrid) {
      let gh = '';
      for (let gx = 0; gx <= 100; gx += 5) gh += '<line x1="' + px(gx).toFixed(1) + '" y1="0" x2="' + px(gx).toFixed(1) + '" y2="' + baseH + '" stroke="rgba(124,108,255,' + (gx % 10 ? '.10' : '.22') + ')" stroke-width="' + (gx % 10 ? 1 : 1.6) + '"/>';
      for (let gy = 0; gy <= 100; gy += 5) gh += '<line x1="0" y1="' + py(gy).toFixed(1) + '" x2="' + baseW + '" y2="' + py(gy).toFixed(1) + '" stroke="rgba(124,108,255,' + (gy % 10 ? '.10' : '.22') + ')" stroke-width="' + (gy % 10 ? 1 : 1.6) + '"/>';
      sh += '<g class="map-grid" pointer-events="none">' + gh + '</g>';
    }
    (cur.paths || []).forEach(function (p) {
      const pxp = p.points.map(function (pt) { return [px(pt[0]), py(pt[1])]; });
      const color = WF.esc(pathColor(p, theme));
      sh += '<path data-action="map-path-click" data-id="' + p.id + '" d="' + smoothPathD(pxp) + '" fill="none" stroke="' + color + '" stroke-width="' + (p.width || 3) + '"' + (theme === 'human' ? ' vector-effect="non-scaling-stroke"' : '') + ' stroke-linecap="round" stroke-linejoin="round"' + (p.style === 'dashed' ? ' stroke-dasharray="8 5"' : '') + ' style="cursor:pointer"/>';
      if (p.name && p.points.length) sh += '<text data-wf-skip x="' + px(p.points[0][0]).toFixed(1) + '" y="' + (py(p.points[0][1]) - 8).toFixed(1) + '" class="gedge-label" style="font-size:14px" fill="' + color + '">' + WF.esc(p.name) + '</text>';
    });
        (cur.regions || []).forEach(function (r) {
      const editing = editRegionId === r.id;
      const pts = r.points.map(function (p) { return px(p[0]).toFixed(1) + ',' + py(p[1]).toFixed(1); }).join(' ');
      const color = WF.esc(regionColor(r, theme));
      sh += '<polygon data-action="map-region-click" data-id="' + r.id + '" points="' + pts + '" fill="' + color + '" fill-opacity="' + (editing ? '0.32' : '0.18') + '" stroke="' + (editing ? '#f0b429' : color) + '" stroke-width="' + (editing ? '3' : '2') + '"' + (theme === 'human' ? ' vector-effect="non-scaling-stroke"' : '') + ' style="cursor:pointer"/>';
      const cx = r.points.reduce(function (a, p) { return a + px(p[0]); }, 0) / r.points.length;
      const cy = r.points.reduce(function (a, p) { return a + py(p[1]); }, 0) / r.points.length;
      sh += '<text data-wf-skip x="' + cx.toFixed(1) + '" y="' + cy.toFixed(1) + '" class="gedge-label" style="font-size:22px" fill="' + r.color + '">' + WF.esc(r.name) + '</text>';
      /* 顶点编辑模式：渲染可拖拽手柄 */
      if (editing) {
        r.points.forEach(function (p, pi) {
          sh += '<circle class="region-vtx" data-r="' + r.id + '" data-i="' + pi + '" cx="' + px(p[0]).toFixed(1) + '" cy="' + py(p[1]).toFixed(1) + '" r="9" fill="#f0b429" stroke="#fff" stroke-width="2.5" style="cursor:grab"/>';
        });
      }
    });
    if (pathDrawing && pathDrawing.points.length) {
      const pts = pathDrawing.points.map(function (p) { return px(p[0]).toFixed(1) + ',' + py(p[1]).toFixed(1); }).join(' ');
      sh += '<polyline points="' + pts + '" fill="none" stroke="#7c6cff" stroke-width="3" stroke-linecap="round" stroke-dasharray="6 4" opacity="0.7"/>';
      pathDrawing.points.forEach(function (p) {
        sh += '<circle cx="' + px(p[0]).toFixed(1) + '" cy="' + py(p[1]).toFixed(1) + '" r="4" fill="#7c6cff" stroke="#fff" stroke-width="1.5"/>';
      });
    }
        if (drawing && drawing.points.length) {
      const pts = drawing.points.map(function (p) { return px(p[0]).toFixed(1) + ',' + py(p[1]).toFixed(1); }).join(' ');
      sh += '<polygon points="' + pts + '" fill="#7c6cff" fill-opacity="0.2" stroke="#7c6cff" stroke-width="2" stroke-dasharray="7 5"/>';
      drawing.points.forEach(function (p) {
        sh += '<circle cx="' + px(p[0]).toFixed(1) + '" cy="' + py(p[1]).toFixed(1) + '" r="5" fill="#7c6cff" stroke="#fff" stroke-width="1.5"/>';
      });
    }
    /* 测距线（金色，段中点标距离，总长标在末端） */
    if (rulerPts.length) {
      const toLi = function (a, b) {
        const dx = (b[0] - a[0]) / 100 * 1600, dy = (b[1] - a[1]) / 100 * 1000;
        return Math.hypot(dx, dy);
      };
      let total = 0;
      for (let ri = 1; ri < rulerPts.length; ri++) {
        total += toLi(rulerPts[ri - 1], rulerPts[ri]);
        sh += '<line x1="' + px(rulerPts[ri - 1][0]).toFixed(1) + '" y1="' + py(rulerPts[ri - 1][1]).toFixed(1) +
          '" x2="' + px(rulerPts[ri][0]).toFixed(1) + '" y2="' + py(rulerPts[ri][1]).toFixed(1) +
          '" stroke="#f0b429" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="2 7"/>';
        const mx = (px(rulerPts[ri - 1][0]) + px(rulerPts[ri][0])) / 2, my = (py(rulerPts[ri - 1][1]) + py(rulerPts[ri][1])) / 2;
        sh += '<text x="' + mx.toFixed(1) + '" y="' + (my - 10).toFixed(1) + '" text-anchor="middle" style="font-size:22px;font-weight:700" fill="#b07d0e" stroke="#fffbe8" stroke-width="4" paint-order="stroke">' + toLi(rulerPts[ri - 1], rulerPts[ri]).toFixed(1) + ' 里</text>';
      }
      const last = rulerPts[rulerPts.length - 1];
      sh += '<circle cx="' + px(last[0]).toFixed(1) + '" cy="' + py(last[1]).toFixed(1) + '" r="6" fill="#f0b429" stroke="#fff" stroke-width="2"/>';
      if (rulerPts.length > 1) {
        sh += '<text x="' + px(last[0]).toFixed(1) + '" y="' + (py(last[1]) - 20).toFixed(1) + '" text-anchor="middle" style="font-size:26px;font-weight:700" fill="#8a6408" stroke="#fffbe8" stroke-width="5" paint-order="stroke">合计 ' + total.toFixed(1) + ' 里</text>';
      }
    }
    if (mapPanel === 'profile' && terrainBytes()) {
      const pts = profilePick || profilePoints();
      if (pts.length === 2) sh += '<line class="map-section-guide" x1="' + px(pts[0][0]) + '" y1="' + py(pts[0][1]) + '" x2="' + px(pts[1][0]) + '" y2="' + py(pts[1][1]) + '"/>';
      pts.forEach(function (p, i) { sh += '<circle class="map-section-guide" r="7" cx="' + px(p[0]) + '" cy="' + py(p[1]) + '"/><text class="map-section-guide" x="' + px(p[0]) + '" y="' + (py(p[1]) - 12) + '">' + (i ? 'B' : 'A') + '</text>'; });
    }
    svg.innerHTML = sh;
    renderMapLayer();

    layer.innerHTML =
      (cur.stamps || []).map(function (st) {
        return '<div class="map-stamp" data-action="map-stamp-click" data-id="' + st.id + '" style="left:' + st.x + '%;top:' + st.y + '%;width:' + stampPx(st) + 'px;height:' + stampPx(st) + 'px">' +
          '<img src="' + stampUrlFor(st) + '" alt="" draggable="false" style="transform:rotate(' + (st.rot || 0) + 'deg) scaleX(' + (st.flip ? -1 : 1) + ')"></div>';
      }).join('') +
      (cur.labels || []).map(function (l) {
        return '<div class="m-label" data-wf-skip data-action="map-label-click" data-id="' + l.id + '" style="left:' + l.x + '%;top:' + l.y + '%;color:' + l.color + ';font-size:' + (l.size || 18) + 'px">' + WF.esc(l.text) + '</div>';
      }).join('') +
      (cur.markers || []).map(function (mk) {
        if (!markerVisible(mk)) return '';
        return '<div class="marker' + (poiOpen === mk.id ? ' poi-active' : '') + '" data-action="map-marker-click" data-id="' + mk.id + '" style="left:' + mk.x + '%;top:' + mk.y + '%">' +
          '<div class="m-icon">' + (mk.icon || '📍') + '</div><div class="m-name" data-wf-skip>' + WF.esc(mk.name) + '</div></div>';
      }).join('') +
      '<div class="clusters-layer"></div>';

    const fin = document.getElementById('map-finish');
    const can = document.getElementById('map-cancel-region');
    const show = !!(drawing && drawing.points.length);
    const showPath = !!(pathDrawing && pathDrawing.points.length);
    const fp = document.getElementById('map-finish-path');
    const cp = document.getElementById('map-cancel-path');
    if (fp) fp.style.display = showPath ? '' : 'none';
    if (cp) cp.style.display = showPath ? '' : 'none';
    if (fin) fin.style.display = show ? '' : 'none';
    if (can) can.style.display = show ? '' : 'none';
    refreshStampPanel();
    applyChronClasses();
    scheduleClusters();
  }

  /* ---------- 地形、专题层、剖面与手绘 ---------- */
  function terrainBytes() {
    const t = cur && cur.terrain;
    if (!t || t.version !== 1 || !Number.isInteger(t.width) || !Number.isInteger(t.height) ||
        !Number.isInteger(t.seaLevel) || t.seaLevel < 0 || t.seaLevel > 255 ||
        t.width < 2 || t.height < 2 || t.width * t.height > 65536 || typeof t.data !== 'string') return null;
    if (terrainCache && terrainCache.t === t) return terrainCache;
    const size = t.width * t.height * 3;
    if (t.data.length !== Math.ceil(size / 3) * 4) return null;
    try {
      const raw = atob(t.data);
      if (raw.length !== size) return null;
      const out = Uint8Array.from(raw, function (ch) { return ch.charCodeAt(0); });
      terrainCache = { t: t, b: out, layers: new Map() };
      return terrainCache;
    } catch (e) { return null; }
  }
  function terrainAt(d, x, y) {
    const tx = WF.clamp(x, 0, 100) / 100 * (d.t.width - 1), ty = WF.clamp(y, 0, 100) / 100 * (d.t.height - 1);
    const x0 = Math.floor(tx), y0 = Math.floor(ty), x1 = Math.min(d.t.width - 1, x0 + 1), y1 = Math.min(d.t.height - 1, y0 + 1);
    const fx = tx - x0, fy = ty - y0;
    function v(px, py, ch) { return d.b[(py * d.t.width + px) * 3 + ch] || 0; }
    const e00 = v(x0, y0, 0), e10 = v(x1, y0, 0), e01 = v(x0, y1, 0), e11 = v(x1, y1, 0);
    const m00 = v(x0, y0, 1), m10 = v(x1, y0, 1), m01 = v(x0, y1, 1), m11 = v(x1, y1, 1);
    const e0 = e00 + (e10 - e00) * fx, e1 = e01 + (e11 - e01) * fx;
    const m0 = m00 + (m10 - m00) * fx, m1 = m01 + (m11 - m01) * fx;
    return { e: (e0 + (e1 - e0) * fy) / 255, m: (m0 + (m1 - m0) * fy) / 255, water: v(Math.round(tx), Math.round(ty), 2) };
  }
  const THEME_KEYS = {
    terrain: ['地形 · 相对海平面', [['#235474','深海'],['#397995','陆棚'],['#85b9c5','浅海'],['#70adca','湖泊'],['#a6c08d','低地'],['#baca93','丘陵 +7'],['#d4cc9b','台地 +15'],['#c0a882','高地 +24'],['#a18d7a','山地 +33'],['#c8c3bc','高山 +41'],['#f2f2ed','最高带 +45']]],
    climate: ['气候 · 模拟分带', [['#345671','海洋'],['#6491ad','湖泊'],['#c5d9f1','寒带'],['#8c9ebe','冷凉带'],['#d88646','干旱带'],['#e6c16b','半干旱带'],['#779fbd','温带湿润'],['#438b91','热带湿润']]],
    nature: ['自然 · 模拟地表', [['#527280','海洋'],['#7bb4a9','内陆水体'],['#cccaca','高山裸岩 / 雪地'],['#ab9fb5','苔原'],['#ba9469','荒漠'],['#a2b269','草原'],['#356b4f','森林'],['#5c9b76','湿地候选']]],
    human: ['人文 · 已记录分布', [['#d0dedf','水域'],['#ede9dc','陆地'],['#be5838','标记密集区'],['#73539b','区域边界'],['#545c74','路径']]]
  };
  function themeColor(theme, e, m, water, y, sea) {
    const rise = WFMapGen.relativeElevation(e, sea);
    const lat = Math.abs(y - .5) * 2;
    let band;
    if (theme === 'terrain') band = WFMapGen.terrainBand(e, sea, water);
    if (theme === 'climate') {
      const temp = 1 - lat * .84 - Math.max(0, rise) * 1.12;
      band = water ? water - 1 : temp < .27 ? 2 : temp < .42 ? 3 : m < .30 ? 4 : m < .49 ? 5 : temp < .68 ? 6 : 7;
    }
    if (theme === 'nature') {
      band = water ? water - 1 : rise > .34 ? 2 : lat + rise * 1.15 > .94 ? 3 : m < .27 ? 4 : m < .53 ? 5 : m > .74 && rise < .08 ? 7 : 6;
    }
    if (theme === 'human') band = water ? 0 : 1;
    return THEME_KEYS[theme][1][band][0];
  }
  function refreshThemeKey() {
    const el = document.getElementById('map-theme-key');
    if (!el) return;
    const theme = mapPanel === 'draw' ? drawLayer() : mapPanel;
    const key = THEME_KEYS[theme];
    el.hidden = !key;
    if (!key) return;
    const hasGrid = !!terrainBytes();
    el.innerHTML = '<strong>' + key[0] + '</strong>' +
      (!hasGrid && theme !== 'human' ? '<span>无自动地形数据 · 仅显示已有标注</span>' :
        key[1].filter(function (_, i) { return hasGrid || i > 1; }).map(function (item) {
          return '<span><i style="background:' + item[0] + '"></i>' + item[1] + '</span>';
        }).join('')) +
      (theme === 'human' && !(cur.markers || []).some(markerVisible) ? '<span>暂无可见标记</span>' : '');
  }
  function renderMapLayer() {
    const c = canvasEl(), canvas = c && c.querySelector('.map-layer-canvas');
    if (!canvas || !cur || !baseW || !baseH) return;
    const size = 960 / Math.max(baseW, baseH);
    const w = Math.max(1, Math.round(baseW * size)), h = Math.max(1, Math.round(baseH * size));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const g = canvas.getContext('2d'); g.clearRect(0, 0, w, h);
    const theme = mapPanel === 'draw' ? drawLayer() : mapPanel;
    drawMapLayers(g, w, h, theme, cur, terrainBytes(), true, imgEl());
    refreshThemeKey();
  }
  function drawMapLayers(g, w, h, theme, map, d, preview, base) {
    if (THEMES.includes(theme)) {
      if (d) g.drawImage(themeRaster(d, theme), 0, 0, w, h);
      if (theme === 'human') drawHumanLayer(g, w, h, map, d ? null : base);
      drawStrokes(g, w, h, map, theme, preview);
    }
    drawStrokes(g, w, h, map, 'draw', preview);
  }
  function themeRaster(d, theme) {
    let small = d.layers.get(theme);
    if (!small) {
        const iw = d.t.width, ih = d.t.height, src = d.b, sea = d.t.seaLevel / 255;
        const colors = new Map(THEME_KEYS[theme][1].map(function (item) { return [item[0], hexRgb(item[0])]; }));
        const raster = document.createElement('canvas'); raster.width = iw; raster.height = ih;
        const ctx = raster.getContext('2d'), image = ctx.createImageData(iw, ih);
        const elevations = theme === 'terrain' ? new Float64Array(iw * ih) : null;
        for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) {
          const i = (y * iw + x) * 3, e = src[i] / 255, m = src[i + 1] / 255;
          const water = src[i + 2] <= 2 ? src[i + 2] : 0;
          const col = colors.get(themeColor(theme, e, m, water, y / (ih - 1), sea));
          let shade = 1;
          if (elevations) {
            elevations[i / 3] = e;
            const dx = src[(y * iw + Math.min(iw - 1, x + 1)) * 3] - src[(y * iw + Math.max(0, x - 1)) * 3];
            const dy = src[(Math.min(ih - 1, y + 1) * iw + x) * 3] - src[(Math.max(0, y - 1) * iw + x) * 3];
            if (!water) shade = WF.clamp(1 - (dx + dy) * .005, .81, 1.14);
          } else if (theme === 'nature' && !water && (x * 13 + y * 23) % 17 < 2) shade = .94;
          const p = i / 3 * 4;
          image.data[p] = col[0] * shade; image.data[p + 1] = col[1] * shade;
          image.data[p + 2] = col[2] * shade; image.data[p + 3] = 255;
        }
        ctx.putImageData(image, 0, 0);
        small = raster;
        if (elevations) {
          small = document.createElement('canvas'); small.width = iw * 3; small.height = ih * 3;
          const tg = small.getContext('2d');
          tg.drawImage(raster, 0, 0, small.width, small.height);
          tg.translate(1.5, 1.5);
          WFMapGen.drawContours(tg, elevations, iw, ih, 3, 3, sea, .85, theme === 'terrain' ? ((cur && cur.visualStyle) || 'classic') : 'classic');
        }
        d.layers.set(theme, small);
    }
    return small;
  }
  function hexRgb(hex) {
    const h = String(hex || '#888888').replace('#', ''), n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function markerVisible(marker) {
    const entry = entryCache[marker.entryId];
    return !entry || !hiddenGroups.has(entry.type);
  }
  function drawHumanLayer(g, w, h, map, base) {
    g.save();
    if (base && base.complete && base.naturalWidth) {
      g.drawImage(base, 0, 0, w, h);
      g.fillStyle = 'rgba(244,241,232,.84)'; g.fillRect(0, 0, w, h);
    }
    const r = Math.max(8, Math.min(w, h) * .064);
    const markers = (map.markers || []).filter(function (m) { return markerVisible(m) && Number.isFinite(m.x) && Number.isFinite(m.y); });
    markers.forEach(function (m) {
      const x = m.x / 100 * w, y = m.y / 100 * h;
      const q = g.createRadialGradient(x, y, 0, x, y, r);
      q.addColorStop(0, 'rgba(190,88,56,.54)'); q.addColorStop(1, 'rgba(190,88,56,0)');
      g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
    });
    g.strokeStyle = '#be5838'; g.lineWidth = Math.max(1.4, w / 540);
    markers.forEach(function (m) {
      g.beginPath(); g.arc(m.x / 100 * w, m.y / 100 * h, Math.max(4, r * .24), 0, 2 * Math.PI); g.stroke();
    });
    g.restore();
  }
  function pathColor(p, theme) { return theme === 'human' ? '#545c74' : p.color || '#d49b43'; }
  function regionColor(r, theme) { return theme === 'human' ? '#73539b' : r.color || '#559977'; }
  function drawLayer() { return document.getElementById('map-draw-layer').value; }
  function drawStrokes(g, w, h, map, layer, preview) {
    const strokes = (map.strokes || []).filter(function (stroke) { return (stroke.layer || 'draw') === layer; });
    if (preview && drawStroke && drawStroke.layer === layer) strokes.push(drawStroke);
    if (!strokes.length) return;
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.lineCap = ctx.lineJoin = 'round';
    strokes.forEach(function (stroke) {
      const points = (stroke.points || []).filter(validPoint);
      if (!points.length) return;
      ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
      ctx.globalAlpha = stroke.erase ? 1 : WF.clamp(Number(stroke.alpha) || .85, .05, 1);
      ctx.strokeStyle = ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(stroke.color || '') ? stroke.color : '#e55353';
      ctx.lineWidth = Math.max(.5, (stroke.width || 8) * w / 1600);
      ctx.beginPath();
      if (points.length === 1) {
        ctx.arc(points[0][0] / 100 * w, points[0][1] / 100 * h, ctx.lineWidth / 2, 0, 2 * Math.PI); ctx.fill();
      } else {
        points.forEach(function (p, i) { ctx[i ? 'lineTo' : 'moveTo'](p[0] / 100 * w, p[1] / 100 * h); });
        ctx.stroke();
      }
    });
    g.drawImage(canvas, 0, 0);
  }
  function validPoint(p) { return Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]); }
  function profilePoints() {
    return Array.isArray(cur.profile) && cur.profile.length === 2 && cur.profile.every(validPoint) ? cur.profile : PROFILE_DEFAULT;
  }
  function showProfile() {
    const box = document.getElementById('map-profile');
    if (!box) return;
    const d = terrainBytes();
    box.style.display = '';
    if (!d) { box.innerHTML = '<b>地形剖面</b><div class="e-sub">当前地图没有高程数据。自动绘制的新地图可查看剖面。</div>'; return; }
    const [a, b] = profilePoints(), sea = d.t.seaLevel / 255;
    const values = Array.from({ length: 96 }, function (_, i) {
      const k = i / 95;
      const p = terrainAt(d, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k);
      return WFMapGen.relativeElevation(p.e, sea) * 100;
    });
    const low = Math.min(-5, ...values), high = Math.max(5, ...values);
    const y = function (v) { return 12 + (high - v) / (high - low) * 90; };
    const path = values.map(function (v, i) { return (i ? 'L' : 'M') + (42 + i / 95 * 302).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' ');
    const seaY = y(0).toFixed(1);
    const distance = Math.hypot((a[0] - b[0]) * 16, (a[1] - b[1]) * 10);
    box.innerHTML = '<b>地形剖面 A–B</b><span class="e-sub">相对高程 · 海平面为 0 · 距离约 ' + distance.toFixed(0) + ' 逻辑里</span>' +
      '<svg class="map-profile-svg" viewBox="0 0 360 120" role="img" aria-label="地形剖面曲线"><path d="' + path + ' L344 103 L42 103Z" fill="#65c6a044"/><path d="' + path + '" fill="none" stroke="#65c6a0" stroke-width="2"/>' +
      '<path d="M40 ' + seaY + ' H344" stroke="#8ec4e6" stroke-dasharray="4 4"/><g fill="#d6e6ec" font-size="10"><text x="3" y="13">' + high.toFixed(0) + '</text><text x="3" y="105">' + low.toFixed(0) + '</text><text x="42" y="115">A</text><text x="336" y="115">B</text></g></svg>' +
      '<div><button class="btn small" data-action="map-profile-pick">选取 A / B</button> <button class="btn small" data-action="map-profile-reset">恢复默认线</button></div>';
  }
  function loadThree() {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (!threeLoad) threeLoad = new Promise(function (resolve, reject) {
      const script = document.createElement('script');
      script.src = 'js/vendor/three-0.160.1.min.js';
      script.onload = function () { if (window.THREE) resolve(window.THREE); else reject(new Error('Three.js 加载失败')); };
      script.onerror = function () { script.remove(); reject(new Error('Three.js 加载失败')); };
      document.head.appendChild(script);
    }).catch(function (error) { threeLoad = null; throw error; });
    return threeLoad;
  }
  function closeTerrainView() {
    if (!terrainView) return;
    terrainView.dispose();
    terrainView = null;
  }
  async function show3d() {
    const box = document.getElementById('map-3d'), d = terrainBytes();
    if (!box) return;
    box.style.display = '';
    box.innerHTML = '<b>3D 地形</b><div class="e-sub" role="status">' + (d ? '正在加载地形…' : '当前地图没有高程数据。自动绘制的新地图可查看 3D 地形。') + '</div>';
    if (!d) return;
    const status = box.querySelector('[role="status"]');
    try {
      const T = await loadThree();
      if (!status.isConnected || mapPanel !== '3d' || !box.closest('main.active')) return;
      const cv = document.createElement('canvas');
      cv.className = 'map-3d-canvas'; cv.setAttribute('aria-label', '交互式三维地形');
      const renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'low-power' });
      const depth = 10 * (baseW && baseH ? baseH / baseW : d.t.height / d.t.width);
      const geometry = new T.PlaneGeometry(10, depth, 95, 59);
      geometry.rotateX(-Math.PI / 2);
      const texture = new T.CanvasTexture(themeRaster(d, 'terrain'));
      texture.colorSpace = T.SRGBColorSpace;
      const material = new T.MeshStandardMaterial({ map: texture, roughness: .92, side: T.DoubleSide });
      let frame = 0, observer;
      terrainView = { dispose: function () {
        cancelAnimationFrame(frame); if (observer) observer.disconnect();
        cv.remove(); geometry.dispose(); texture.dispose(); material.dispose(); renderer.dispose(); renderer.forceContextLoss();
      } };
      const pos = geometry.attributes.position, sea = d.t.seaLevel / 255;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getZ(i) / depth + .5;
        const p = terrainAt(d, (pos.getX(i) / 10 + .5) * 100, y * 100);
        pos.setY(i, WFMapGen.reliefHeight(p.e, sea, p.water === 1 || p.water === 2, 10));
      }
      geometry.computeVertexNormals();
      const scene = new T.Scene(); scene.background = new T.Color('#101b29');
      scene.add(new T.Mesh(geometry, material), new T.HemisphereLight('#effbff', '#665540', 2));
      const sun = new T.DirectionalLight('#fff4de', 2); sun.position.set(-5, 9, 4); scene.add(sun);
      const camera = new T.PerspectiveCamera(43, 1, .1, 80);
      let yaw = -.55, pitch = .63, distance = 14, drag = null;
      function redraw() {
        if (frame) return;
        frame = requestAnimationFrame(function () {
          frame = 0;
          camera.position.set(distance * Math.cos(pitch) * Math.sin(yaw), distance * Math.sin(pitch), distance * Math.cos(pitch) * Math.cos(yaw));
          camera.lookAt(0, .3, 0);
          renderer.render(scene, camera);
        });
      }
      function zoomTerrain(f) { distance = WF.clamp(distance * f, 6, 24); redraw(); }
      box.insertBefore(cv, status);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      function resizeTerrain() {
        const w = cv.clientWidth, h = cv.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); redraw();
      }
      if (typeof ResizeObserver !== 'undefined') { observer = new ResizeObserver(resizeTerrain); observer.observe(cv); }
      resizeTerrain();
      status.innerHTML = '<span>海平面 0 · 相对高程（非米制）</span> <button class="btn small" type="button" aria-label="放大三维地形">＋</button> <button class="btn small" type="button" aria-label="缩小三维地形">－</button>';
      const buttons = status.querySelectorAll('button');
      buttons[0].onclick = function () { zoomTerrain(.86); };
      buttons[1].onclick = function () { zoomTerrain(1.16); };
      cv.onpointerdown = function (e) { if (drag || e.button !== 0) return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch }; cv.setPointerCapture(e.pointerId); };
      cv.onpointermove = function (e) {
        if (!drag || drag.id !== e.pointerId) return;
        yaw = drag.yaw - (e.clientX - drag.x) * .012;
        pitch = WF.clamp(drag.pitch + (e.clientY - drag.y) * .008, .10, 1.48);
        redraw();
      };
      cv.onpointerup = cv.onpointercancel = cv.onlostpointercapture = function (e) { if (drag && drag.id === e.pointerId) drag = null; };
      cv.onwheel = function (e) { e.preventDefault(); zoomTerrain(e.deltaY < 0 ? .9 : 1.11); };
      cv.addEventListener('webglcontextlost', function () {
        if (!cv.isConnected) return;
        closeTerrainView(); status.textContent = '3D 渲染已中断，可重新打开 3D 或切回地形图。';
      });
      redraw();
    } catch (e) {
      closeTerrainView();
      if (status.isConnected) status.textContent = '当前设备无法启用 3D 渲染，可切换到地形图或剖面图。';
    }
  }
  WF.action('map-panel', function (el) {
    if (el.dataset.panel === 'draw' && (!cur || cur.worldId !== wid())) return;
    closeTerrainView();
    profilePick = null; drawStroke = null;
    mapPanel = el.dataset.panel || 'base';
    mode = 'pan'; drawing = null; pathDrawing = null; rulerPts = []; poiOpen = null;
    const poi = document.getElementById('map-poi'); if (poi) poi.style.display = 'none';
    if (THEMES.includes(mapPanel) && mapPanel !== 'human' && !terrainBytes()) WF.toast('当前地图没有自动地形数据，可在「手绘」中标注专题图层', 'warn');
    const edit = document.getElementById('map-edit-controls'); if (edit) edit.style.display = mapPanel === 'draw' ? 'flex' : 'none';
    const profile = document.getElementById('map-profile'); if (profile) profile.style.display = 'none';
    const three = document.getElementById('map-3d'); if (three) three.style.display = 'none';
    if (mapPanel === 'profile') showProfile();
    if (mapPanel === '3d') show3d();
    drawOverlays(); refreshHint();
  });
  WF.action('map-profile-pick', function () {
    if (!terrainBytes()) return;
    profilePick = []; refreshHint(); drawOverlays();
  });
  WF.action('map-profile-reset', async function () { if (!cur) return; profilePick = null; delete cur.profile; await save(); showProfile(); refreshHint(); drawOverlays(); });
  WF.role('map-draw-layer', function () { renderMapLayer(); });
  WF.action('map-draw-undo', async function () {
    if (!cur) return;
    const layer = drawLayer(), strokes = cur.strokes || [];
    for (let i = strokes.length - 1; i >= 0; i--) {
      if ((strokes[i].layer || 'draw') !== layer) continue;
      cur.strokes = strokes.filter(function (_, index) { return index !== i; }); await save(); renderMapLayer(); return;
    }
  });
  WF.action('map-draw-clear', async function () {
    if (!cur) return;
    const map = cur, layer = drawLayer(), strokes = map.strokes || [];
    if (!strokes.some(function (s) { return (s.layer || 'draw') === layer; })) return;
    if (!await WF.confirm('清空当前手绘图层的笔迹？') || cur !== map) return;
    cur.strokes = strokes.filter(function (s) { return (s.layer || 'draw') !== layer; }); await save(); renderMapLayer();
  });

  /* ---------- 标记聚类（缩放感知，>40 个标记时启用） ----------
     屏幕坐标近邻合并：彼此相距 <46px 的标记合成一枚计数芯片，点击芯片放大消散。
     芯片放在标记层内的逻辑坐标上，随画布一起平移缩放。 */
  let clusterTimer = 0;
  function scheduleClusters() {
    if (clusterTimer) clearTimeout(clusterTimer);
    /* 用 setTimeout 而非 rAF：后台标签页 rAF 冻结会导致簇不更新 */
    clusterTimer = setTimeout(function () { clusterTimer = 0; refreshClusters(); }, 40);
  }
  function refreshClusters() {
    const c = canvasEl();
    if (!c || !cur) return;
    const layer = c.querySelector('.clusters-layer');
    const v = vp();
    if (!layer || !v) return;
    const mks = (cur.markers || []).filter(markerVisible);
    /* 少量标记或已打开 POI 卡时不聚合 */
    if (mks.length <= 40) { layer.innerHTML = ''; c.querySelectorAll('.marker').forEach(function (m) { m.style.opacity = ''; }); return; }
    const vw = v.clientWidth || 800;
    const r = v.getBoundingClientRect();
    const TH = 46;
    /* 屏幕坐标：left% × baseW × zoom + panX（canvas transform 与视口对齐） */
    const pts = mks.map(function (mk) {
      return {
        id: mk.id, mk: mk,
        sx: (mk.x / 100 * baseW) * zoom + panX - r.left,
        sy: (mk.y / 100 * baseH) * zoom + panY - r.top
      };
    });
    const clusters = [];
    pts.forEach(function (p) {
      let hit = null;
      for (const cl of clusters) {
        if (Math.hypot(cl.sx - p.sx, cl.sy - p.sy) < TH) { hit = cl; break; }
      }
      if (hit) { hit.items.push(p); hit.sx = (hit.sx * (hit.items.length - 1) + p.sx) / hit.items.length; hit.sy = (hit.sy * (hit.items.length - 1) + p.sy) / hit.items.length; }
      else clusters.push({ sx: p.sx, sy: p.sy, items: [p] });
    });
    /* 只显示成员 ≥3 的簇；散点标记照常显示 */
    const big = clusters.filter(function (cl) { return cl.items.length >= 3; });
    const hidden = {};
    big.forEach(function (cl) { cl.items.forEach(function (p) { hidden[p.id] = true; }); });
    c.querySelectorAll('.marker').forEach(function (m) { m.style.opacity = hidden[m.dataset.id] ? '0' : ''; });
    layer.innerHTML = big.map(function (cl) {
      const lx = (cl.items.reduce(function (a, p) { return a + p.mk.x; }, 0) / cl.items.length);
      const ly = (cl.items.reduce(function (a, p) { return a + p.mk.y; }, 0) / cl.items.length);
      const n = cl.items.length;
      return '<div class="marker-cluster" data-action="map-cluster-zoom" data-x="' + lx.toFixed(2) + '" data-y="' + ly.toFixed(2) + '" style="left:' + lx.toFixed(2) + '%;top:' + ly.toFixed(2) + '%">' + n + '</div>';
    }).join('');
  }

  function refreshHint() {
    const h = document.getElementById('map-hint');
    if (h) h.textContent = profilePick ? (profilePick.length ? '点击剖面终点 B' : '点击剖面起点 A') : mapPanel === 'draw' ? '拖动绘制 · 笔迹自动保存' : hintText();
    const v = vp();
    if (v) {
      Array.from(v.classList).filter(function (name) { return name.startsWith('mode-'); }).forEach(function (name) { v.classList.remove(name); });
      v.classList.add('mode-' + (profilePick ? 'section' : mapPanel === 'draw' ? 'draw' : mode));
    }
    const st = document.getElementById('map-stage');
    if (st) st.querySelectorAll('[data-action="map-panel"], [data-action="map-mode"]').forEach(function (btn) {
      const active = btn.dataset.panel ? btn.dataset.panel === mapPanel : btn.dataset.mode === mode && mapPanel === 'base';
      btn.classList.toggle('active', active); btn.setAttribute('aria-pressed', String(active));
    });
  }

  /* ---------- 缩放/平移 ---------- */
  let mapUnit = WF.lang === 'zh' ? '里' : '公里';   /* 比例尺单位：里/公里/英里（点击比例尺切换）；英文界面默认公里，已保存的选择优先 */
  let viewSaveTimer = 0;
  function saveView() {
    /* 视图记忆（Kanka/Google Maps 式）：按逻辑坐标（1600×1000 逻辑里）保存中心+缩放，
       与底图副本（SD/HD）尺度无关，重开地图恢复上次位置 */
    if (!cur) return;
    clearTimeout(viewSaveTimer);
    viewSaveTimer = setTimeout(function () {
      try {
        const v = vp(); if (!v || !baseW) return;
        const r = v.getBoundingClientRect();
        const cx = (r.width / 2 - panX) / zoom * (1600 / baseW);
        const cy = (r.height / 2 - panY) / zoom * (1000 / baseH);
        /* O-87 视图未变化时跳过写入 */
        const key2 = 'mapview_' + (WF.app.worldId || '') + '_' + cur.id;
        const last2 = saveView.last = saveView.last || {};
        const prev2 = last2[key2];
        if (prev2 && Math.abs(prev2.cx - cx) < 0.5 && Math.abs(prev2.cy - cy) < 0.5 && Math.abs(prev2.z - zoom) < 0.005) return;
        last2[key2] = { cx: cx, cy: cy, z: zoom };
        WF.db.metaSet(key2, { cx: cx, cy: cy, z: zoom });
      } catch (e) { /* 忽略 */ }
    }, 700);
  }
  function apply() {
    if (baseW) saveView();
    const c = canvasEl();
    /* translate3d 强制 GPU 合成层：底图平移/缩放不触发 CPU 重绘 */
    if (c) c.style.transform = 'translate3d(' + panX + 'px,' + panY + 'px,0) scale(' + zoom + ')';
    scheduleClusters();
    updateScalebar();
    applyHD();
    updateMinimap();
  }

  /* ---------- 小地图 ---------- */
  function updateMinimap() {
    const mm = document.getElementById('map-minimap');
    if (!mm || !baseW) return;
    const img = mm.querySelector('img');
    if (displayUrl && img.src !== displayUrl) { img.src = displayUrl; }
    const v = vp();
    if (!v) return;
    const vpRect = v.getBoundingClientRect();
    const vx0 = -panX / zoom, vy0 = -panY / zoom;
    const vw = vpRect.width / zoom, vh = vpRect.height / zoom;
    const vpBox = mm.querySelector('.mm-viewport');
    if (vpBox) {
      vpBox.style.left = Math.max(0, vx0 / baseW * 100).toFixed(1) + '%';
      vpBox.style.top = Math.max(0, vy0 / baseH * 100).toFixed(1) + '%';
      vpBox.style.width = Math.min(100, vw / baseW * 100).toFixed(1) + '%';
      vpBox.style.height = Math.min(100, vh / baseH * 100).toFixed(1) + '%';
    }
  }

    /* 动态比例尺：底图 1 逻辑 px = 1 里；当前 base 尺度 = baseW/1600（副本 2、原图 4） */
  function updateScalebar() {
    const sb = document.getElementById('map-scale');
    if (!sb || !baseW) return;
    const bs = baseW / 1600 || 2;
    const li = 80 / (zoom * bs);
    if (mapUnit === '公里') {
      const km = li * 0.5;
      sb.querySelector('.msb-label').textContent = km >= 1
        ? (km >= 10 ? Math.round(km) : Math.round(km * 10) / 10) + ' 公里'
        : Math.max(0.1, Math.round(km * 100) / 100) + ' 公里';
      return;
    }
    if (mapUnit === '英里') {
      const mi = li * 0.3107;
      sb.querySelector('.msb-label').textContent = mi >= 1
        ? (mi >= 10 ? Math.round(mi) : Math.round(mi * 10) / 10) + ' 英里'
        : Math.max(0.1, Math.round(mi * 100) / 100) + ' 英里';
      return;
    }
    sb.querySelector('.msb-label').textContent = li >= 1
      ? (li >= 10 ? Math.round(li) : Math.round(li * 10) / 10) + ' 里'
      : Math.max(1, Math.round(li * 1000)) + ' 步';
  }
  /* 单位偏好预载（异步 meta → 同步缓存） */
  (function () {
    const loadUnit = function () {
      try { WF.db.metaGet('mapUnit').then(function (u) { if (u && u !== mapUnit) { mapUnit = u; updateScalebar(); } }); } catch (e) { /* 忽略 */ }
    };
    setTimeout(loadUnit, 800);
    try { WF.sync.onChange(loadUnit); } catch (e2) { /* 忽略 */ }
  })();
  WF.action('map-unit', function () {
    mapUnit = mapUnit === '里' ? '公里' : (mapUnit === '公里' ? '英里' : '里');
    try { WF.db.metaSet('mapUnit', mapUnit); } catch (e) { /* 忽略 */ }
    updateScalebar();
    WF.toast(WF.t('比例尺单位：{0}', WF.t(mapUnit)));
  });
  /* 高德式飞行定位：平滑居中 + 标记波纹 */
  function flyTo(mk) {
    const v = vp(); if (!v) return;
    const r = v.getBoundingClientRect();
    const c = canvasEl(); if (!c) return;
    const nz = WF.clamp(zoom * 1.6, 1.4, 2.6);
    const cx = mk.x / 100 * baseW, cy = mk.y / 100 * baseH;
    c.classList.add('fly');
    zoom = nz;
    panX = r.width / 2 - cx * nz;
    panY = r.height / 2 - cy * nz;
    apply();
    setTimeout(function () {
      c.classList.remove('fly');
      const ic = document.querySelector('.marker[data-id="' + mk.id + '"] .m-icon');
      if (ic) { ic.classList.add('pulse'); setTimeout(function () { ic.classList.remove('pulse'); }, 2300); }
    }, 650);
  }
  /* POI 底部信息卡 */
  async function showPoi(id) {
    poiOpen = id;
    const m = cur && cur.markers.find(function (x) { return x.id === id; });
    const box = document.getElementById('map-poi');
    if (!m || !box) { hidePoi(); return; }
    const entry = m.entryId ? await WF.db.get('entries', m.entryId) : null;
    const t = entry ? (WF.TYPES[entry.type] || WF.TYPES['其他']) : null;
    const li = Math.round(m.x / 100 * 1600) + ',' + Math.round(m.y / 100 * 1000);
    box.innerHTML = '<div class="map-poi-card">' +
      '<div class="mp-head"><span class="mp-icon">' + (m.icon || '📍') + '</span>' +
      '<div style="min-width:0;flex:1"><div class="mp-name" data-wf-skip>' + WF.esc(m.name) + '</div>' +
      '<div class="mp-sub">' + (t ? '<span class="type-badge" style="background:' + t.color + '">' + t.icon + ' ' + WF.typeLabelHtml(entry.type) + '</span> ' : '') + '📍 ' + li + ' 里 · ' + m.x.toFixed(1) + '%, ' + m.y.toFixed(1) + '%</div></div>' +
      '<button class="btn small ghost" data-action="map-poi-close">✕</button></div>' +
        (m.note ? '<div class="mp-entry" data-wf-skip>📝 ' + WF.esc(m.note) + '</div>' : '') +
(entry ? '<div class="mp-entry">' + WF.esc(WF.t('📖 关联条目：{0}{1}', '', '')) + '<b data-wf-skip>' + WF.esc(entry.name) + '</b>' + (entry.body ? '<span class="e-sub" data-wf-skip> — ' + WF.esc(WF.mdPlain(entry.body).slice(0, 70)) + '…</span>' : '') + '</div>' : '') +
      '<div class="mp-actions">' +
      (m.linkMapId ? '<button class="btn primary small" data-action="map-poi-drill" data-id="' + m.linkMapId + '" title="跳转到该标记链接的另一张地图（子地图钻取）">🗺️ 进入子地图</button>' : '') +
      (entry ? '<button class="btn primary small" data-action="map-poi-entry" data-id="' + entry.id + '">📖 查看条目</button>' : '') +
      '<button class="btn small" data-action="map-poi-edit" data-id="' + m.id + '">✏️ 编辑</button>' +
      '<button class="btn small danger" data-action="map-poi-del" data-id="' + m.id + '">🗑️ 删除</button>' +
      '</div></div>';
    box.style.display = 'block';
    drawOverlays();
  }
  function hidePoi() {
    poiOpen = null;
    const b = document.getElementById('map-poi');
    if (b) { b.style.display = 'none'; b.innerHTML = ''; }
    drawOverlays();
  }
  function fit() {
    const v = vp(); if (!v || !baseW) return;
    const r = v.getBoundingClientRect();
    zoom = WF.clamp(Math.min(r.width / baseW, r.height / baseH) * 0.96, 0.05, 2);
    panX = (r.width - baseW * zoom) / 2;
    panY = (r.height - baseH * zoom) / 2;
    apply();
  }
  function zoomAt(cx, cy, f) {
    const nz = WF.clamp(zoom * f, 0.08, 6);
    const wx = (cx - panX) / zoom, wy = (cy - panY) / zoom;
    panX = cx - wx * nz; panY = cy - wy * nz; zoom = nz;
    apply();
  }
  function vpCenter() {
    const v = vp(); if (!v) return { x: 0, y: 0 };
    const r = v.getBoundingClientRect();
    return { x: r.width / 2, y: r.height / 2 };
  }
  function evtPct(e) {
    const img = imgEl(); if (!img) return null;
    const r = img.getBoundingClientRect();
    if (!r.width) return null;
    return {
      x: WF.clamp((e.clientX - r.left) / r.width * 100, 0, 100),
      y: WF.clamp((e.clientY - r.top) / r.height * 100, 0, 100)
    };
  }

  /* ---------- 保存 ---------- */
  function refreshListCounts() {
    const item = document.querySelector('#map-list .map-item.active .e-sub');
    if (item && cur) item.textContent = (cur.markers || []).length + ' 标记 · ' + (cur.regions || []).length + ' 区域 · ' + (cur.paths || []).length + ' 路径';
  }
  async function save() {
    await WF.db.put('maps', cur);
    await WF.app.touchWorld();
    if (WF.wiki && WF.wiki.clearMapsIndex) WF.wiki.clearMapsIndex();
    refreshListCounts();
  }

  /* ---------- 动作 ---------- */
  WF.action('map-open', async function (el) {
    const m = await WF.db.get('maps', el.dataset.id);
    if (!m) return;
    setStage(m);
    document.querySelectorAll('#map-list .map-item').forEach(function (it) {
      it.classList.toggle('active', it.dataset.id === m.id);
    });
    /* 可选：打开后飞行定位到指定标记（wiki「出现在地图」跳转用） */
    if (el.dataset.flyMarker) {
      const mk = (m.markers || []).find(function (x) { return x.id === el.dataset.flyMarker || x.entryId === el.dataset.flyMarker; });
      if (mk) setTimeout(function () { flyTo(mk); }, 350);
    }
  });

  /* One owned map job. All writes retain the world captured before opening dialogs. */
  let mapJob = null;
  function newMapJob(worldId) {
    if (mapJob) mapJob.cancel();
    const controller = new AbortController();
    let progress = null, cancelWork = null, monitor = null;
    const job = {
      worldId: worldId, signal: controller.signal,
      cancel: function () {
        if (controller.signal.aborted) return;
        controller.abort(); clearInterval(monitor);
        if (cancelWork) cancelWork();
        if (progress) progress.finish();
      },
      check: function () {
        if (wid() !== worldId || mapJob !== job) job.cancel();
        if (controller.signal.aborted) { const err = new Error(WF.t('地图任务已取消或已切换世界')); err.name = 'AbortError'; throw err; }
      },
      stage: function (text, percent, abort) {
        job.check(); cancelWork = abort || null;
        if (!progress) progress = WF.progress.begin(text, { cancel: job.cancel });
        progress.update(text, percent);
      },
      wait: function (promise, timeout) {
        job.check();
        return new Promise(function (resolve, reject) {
          let done = false;
          const timer = setTimeout(function () { finish(new Error(WF.t('地图处理超时，请重试'))); job.cancel(); }, timeout || 60000);
          function aborted() { const e = new Error(WF.t('地图任务已取消或已切换世界')); e.name = 'AbortError'; finish(e); }
          function finish(err, value) {
            if (done) return; done = true; clearTimeout(timer);
            controller.signal.removeEventListener('abort', aborted);
            if (err) reject(err); else { try { job.check(); resolve(value); } catch (e) { reject(e); } }
          }
          controller.signal.addEventListener('abort', aborted, { once: true });
          Promise.resolve(promise).then(function (value) { finish(null, value); }, finish);
        });
      },
      finish: function () { clearInterval(monitor); if (progress) progress.finish(); if (mapJob === job) mapJob = null; }
    };
    mapJob = job;
    monitor = setInterval(function () { if (wid() !== worldId) job.cancel(); }, 200);
    return job;
  }
  async function readMapImage(src, job) {
    job.check();
    const image = new Image();
    let cleanup;
    const loaded = new Promise(function (resolve, reject) {
      function abort() { image.src = ''; reject(new Error(WF.t('已取消'))); }
      cleanup = function () { image.onload = image.onerror = null; job.signal.removeEventListener('abort', abort); };
      job.signal.addEventListener('abort', abort, { once: true });
      image.onload = function () { if (image.naturalWidth && image.naturalHeight) resolve(image); else reject(new Error(WF.t('地图底图读取失败'))); };
      image.onerror = function () { reject(new Error(WF.t('地图底图读取失败'))); };
      image.src = src;
    });
    try { return await job.wait(loaded, 30000); }
    finally { cleanup(); }
  }
  async function saveNewMap(m, job) {
    job.stage('正在保存地图…');
    await job.wait(WF.db.put('maps', m));
    job.check();
    await job.wait(WF.app.touchWorld());
    if (WF.wiki && WF.wiki.clearMapsIndex) WF.wiki.clearMapsIndex();
    job.stage('正在准备地图预览…');
    /* Decode the preview before declaring success; timeouts/errors are not success. */
    await readMapImage(m.image, job);
    job.check(); cur = m;
    await job.wait(render(job));
  }

  WF.action('map-new', async function (el, event, job) {
    if (!job.worldId) return;
    const res = await WF.openFormModal({
      title: '新建地图',
      fields: [
        { name: 'name', label: '地图名称', required: true, placeholder: '例如：艾瑟兰全图' },
        { name: 'img', label: '地图底图（留空自动生成海域底图，无需选文件）', type: 'file', raw: true }
      ], submitText: '创建'
    });
    if (!res || !res.name) return;
    job.check();
    job.stage(res.img ? '正在读取地图底图…' : '正在创建海域底图…');
    await job.wait(new Promise(function (r) { setTimeout(r, 60); }));
    let imgData = res.img || null, dims = { w: 1600, h: 1000 };
    if (imgData && typeof imgData !== 'string') {
      const file = imgData, reader = new FileReader();
      function stopReader() { if (reader.readyState === 1) reader.abort(); }
      job.signal.addEventListener('abort', stopReader, { once: true });
      try {
        imgData = await job.wait(new Promise(function (resolve, reject) {
          reader.onload = function () { resolve(reader.result); };
          reader.onerror = reader.onabort = function () { reject(new Error(WF.t('地图底图读取失败'))); };
          reader.readAsDataURL(file);
        }), 30000);
      } finally {
        job.signal.removeEventListener('abort', stopReader); stopReader();
        reader.onload = reader.onerror = reader.onabort = null;
      }
    }
    if (imgData) {
      const image = await readMapImage(imgData, job);
      dims = { w: image.naturalWidth, h: image.naturalHeight };
      if (Math.max(dims.w, dims.h) > 4096) {
        job.stage('正在压缩地图底图…');
        await job.wait(new Promise(function (r) { setTimeout(r, 30); }));
        const k = 4096 / Math.max(dims.w, dims.h), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(dims.w * k)); cv.height = Math.max(1, Math.round(dims.h * k));
        const ctx = cv.getContext('2d');
        if (!ctx) throw new Error(WF.t('画布创建失败'));
        ctx.drawImage(image, 0, 0, cv.width, cv.height);
        imgData = cv.toDataURL('image/jpeg', 0.9); dims = { w: cv.width, h: cv.height };
      }
    } else imgData = genSeaBase();
    if (!imgData || imgData === 'data:,') throw new Error(WF.t('地图底图读取失败'));
    const m = { id: WF.uid(), worldId: job.worldId, name: res.name, image: imgData, w: dims.w, h: dims.h, terrain: null, markers: [], regions: [], labels: [], strokes: [] };
    await saveNewMap(m, job);
    WF.toast('地图已创建', 'ok');
  });

  /* 程序化海域底图：深海渐变 + 波纹 + 暗角（创建地图留空底图时使用） */
  function genSeaBase() {
    const w = 1600, h = 1000;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#276598'); gr.addColorStop(0.5, '#3d86c2'); gr.addColorStop(1, '#275a87');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1.5;
    for (let y = 42; y < h; y += 54) {
      g.beginPath();
      for (let x = 0; x <= w; x += 24) {
        const yy = y + Math.sin(x * 0.02 + y * 0.13) * 5;
        if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy);
      }
      g.stroke();
    }
    const rg = g.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.72);
    rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(5,18,36,0.5)');
    g.fillStyle = rg; g.fillRect(0, 0, w, h);
    try { return cv.toDataURL('image/jpeg', 0.86); } catch (e) { return cv.toDataURL(); }
  }

  /* 根据当前世界的「地点」条目自动绘制一张手绘风地图 */
  WF.action('map-auto', async function (el, event, job) {
    if (!job.worldId) return;
    const all = (await WF.db.all('entries')).filter(function (x) { return x.worldId === job.worldId; });
    const locs = all.filter(function (x) { return x.type === '地点'; });
    if (!locs.length) { WF.toast('当前世界还没有「地点」条目，无法自动绘制', 'warn'); return; }
    const w = await WF.db.get('worlds', job.worldId);
    const res = await WF.openFormModal({
      title: '✨ 自动绘制地图',
      fields: [
        { name: 'name', label: '地图名称', value: WF.t('{0}全图', w ? w.name : WF.t('新世界')), required: true },
        { name: 'style', label: '版图形态', type: 'select', value: '0', options: [
          { value: '0', label: '随机大陆' }, { value: '1', label: '单一大岛' }, { value: '2', label: '群岛' }
        ] },
        { name: 'visualStyle', label: '制图材质', type: 'select', value: 'parchment', options: [
          { value: 'classic', label: '经典地形图' }, { value: 'parchment', label: '羊皮纸古地图' },
          { value: 'paper', label: '白纸现代地图' }, { value: 'nautical', label: '蓝色海图' }
        ] },
        { name: 'seed', label: '布局种子（改数字可换一种布局）', type: 'number', value: 0 }
      ],
      submitText: '🗺️ 开始绘制'
    });
    if (!res) return;
    job.check();
    const hintedPlaces = locs.map(function (l) { return { name: l.name, entryId: l.id, fields: l.fields || {}, body: l.body || '', hint: ruleHint(l), icon: '📍' }; });
    const reviewedPlaces = await reviewPlaceHints(locs, hintedPlaces, '确认地点方位与地形');
    if (!reviewedPlaces || !reviewedPlaces.length) { WF.toast('已取消地图生成或没有保留地点', 'warn'); return; }
    job.check();
    /* 势力范围：阵营条目通过关系边关联的地点归入其色域 */
    job.stage('正在准备地图数据…');
    await new Promise(function (r) { setTimeout(r, 60); }); /* 让进度条先渲染出来 */
    const edgesAll = await WF.db.all('edges');
    const byId = {};
    all.forEach(function (x) { byId[x.id] = x; });
    const factions = all.filter(function (x) { return x.type === '阵营'; }).map(function (f) {
      const members = [];
      edgesAll.forEach(function (ed) {
        if (ed.worldId !== job.worldId) return;
        if (ed.fromId === f.id) { const t = byId[ed.toId]; if (t && t.type === '地点' && members.indexOf(t.name) === -1) members.push(t.name); }
        if (ed.toId === f.id) { const t2 = byId[ed.fromId]; if (t2 && t2.type === '地点' && members.indexOf(t2.name) === -1) members.push(t2.name); }
      });
      return { name: f.name, members: members };
    }).filter(function (f) { return f.members.length; });
    job.stage('正在绘制地图…', null, function () { if (WF._mapGenAbort) WF._mapGenAbort(); });
    const gen = await job.wait(WF.autoMapImageSmart(res.name,
      reviewedPlaces,
      Number(res.style) || 0, Number(res.seed) || 0, factions,
      function (p, msg) { job.stage(msg || '正在绘制地图…', p, function () { if (WF._mapGenAbort) WF._mapGenAbort(); }); }, res.visualStyle), 310000);
    job.check();
    if (!gen) {
      if (WF._mapGenCancelFlag) { WF._mapGenCancelFlag = false; WF.toast('地图生成已取消', 'ok'); return; }
      WF.toast('地图生成失败（设备内存不足或超时），请重试或改用较小的版图风格', 'warn');
      return;
    }
    const m = { id: WF.uid(), worldId: job.worldId, name: res.name, image: gen.image, w: gen.w, h: gen.h, visualStyle: gen.visualStyle || res.visualStyle || 'classic', terrain: gen.terrain || null, markers: gen.markers, regions: [], labels: [], strokes: [] };
    await saveNewMap(m, job);
    WF.toast('已自动绘制「' + res.name + '」，放置 ' + gen.markers.length + ' 个标记', 'ok');
  });

  WF.action('map-auto-import', async function (locEntries, importWorldId, job) {
    if (!Array.isArray(locEntries) || !locEntries.length) return;
    const w = await WF.db.get('worlds', job.worldId);
    const hinted = locEntries.map(function (l) { return { name: l.name, entryId: l.id, fields: l.fields || {}, body: l.body || '', hint: ruleHint(l), icon: '📍' }; });
    const reviewed = await reviewPlaceHints(locEntries, hinted, '确认导入地点的方位');
    if (!reviewed || !reviewed.length) { WF.toast('已取消地图生成或没有保留地点', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '导入地点地图设置',
      fields: [
        { name: 'name', label: '地图名称', value: WF.t('{0}全图', w ? w.name : WF.t('新世界')), required: true },
        { name: 'style', label: '版图形态', type: 'select', value: '0', options: [{ value: '0', label: '随机大陆' }, { value: '1', label: '单一大岛' }, { value: '2', label: '群岛' }] },
        { name: 'visualStyle', label: '制图材质', type: 'select', value: 'parchment', options: [{ value: 'classic', label: '经典地形图' }, { value: 'parchment', label: '羊皮纸古地图' }, { value: 'paper', label: '白纸现代地图' }, { value: 'nautical', label: '蓝色海图' }] },
        { name: 'seed', label: '布局种子', type: 'number', value: 0 }
      ], submitText: '🗺️ 开始绘制'
    });
    if (!res) return;
    job.check();
    job.stage('正在准备地图数据…');
    job.stage('正在绘制地图…', null, function () { if (WF._mapGenAbort) WF._mapGenAbort(); });
    const gen = await job.wait(WF.autoMapImageSmart(res.name, reviewed, Number(res.style) || 0, Number(res.seed) || 0, null, function (p, msg) { job.stage(msg || '正在绘制地图…', p, function () { if (WF._mapGenAbort) WF._mapGenAbort(); }); }, res.visualStyle), 310000);
    job.check();
    if (!gen) {
      if (WF._mapGenCancelFlag) { WF._mapGenCancelFlag = false; WF.toast('地图生成已取消', 'ok'); return; }
      WF.toast('地图生成失败，已保留导入条目', 'warn');
      return;
    }
    const m = { id: WF.uid(), worldId: job.worldId, name: res.name, image: gen.image, w: gen.w, h: gen.h, visualStyle: gen.visualStyle || res.visualStyle || 'classic', terrain: gen.terrain || null, markers: gen.markers, regions: [], labels: [], strokes: [] };
    await saveNewMap(m, job);
    WF.toast('地图已生成，共 ' + gen.markers.length + ' 个已确认地点标记', 'ok');
  });

  /* ---------- 语义提示：规则兜底（不依赖 AI） ---------- */
  /* 非地理名（文档章节标题等）不参与方位/地形语义 */
  const NON_GEO = /^(第|[0-9０-９一二三四五六七八九十]+\s*[\.、．:：]|\d+\s*\.\s*\d+)|(总览|编年史|大事记|年表|附录|目录|简介|摘要|序章)$/;
  const SIDE_RULES = [
    ['northeast', /东北|东部.{0,8}北部|北部.{0,8}东部/], ['northwest', /西北|西部.{0,8}北部|北部.{0,8}西部/],
    ['southeast', /东南|东部.{0,8}南部|南部.{0,8}东部/], ['southwest', /西南|西部.{0,8}南部|南部.{0,8}西部/],
    ['center', /中部|中央|中心|中枢|腹地/], ['north', /北境|北部|北方|北麓|北岸|最北|北方诸境/],
    ['south', /南境|南部|南方|南麓|南岸|最南/], ['east', /东境|东部|东方|东麓|东岸|东陲|东海/],
    ['west', /西境|西部|西方|西麓|西岸|西陲|西海/]
  ];
  const SIDE_LABEL = { north:'北部', northeast:'东北', east:'东部', southeast:'东南', south:'南部', southwest:'西南', west:'西部', northwest:'西北', center:'中部', '':'未定' };
  const TERRAIN_LABEL = { mountain:'山地', forest:'森林', desert:'荒漠', lake:'湖泊/水域', plain:'平原' };
  /* ---------- 英文界面的规则识别：北部/北境… 换成 north / northern，港/湾… 换成 harbor / bay ---------- */
  const EN_MAP = WF.lang !== 'zh';
  const EN_FIELD_KEYS = ['location', 'position', 'direction', 'region', 'area', 'bearing', 'where', 'situated'];
  const EN_NON_GEO = /^(?:chapter|part|book|volume|section|act)\s+[0-9ivxlc]+|(?:overview|chronicle|chronology|timeline|appendix|contents|table of contents|introduction|summary|prologue|epilogue|glossary|index|notes)$/i;
  const EN_SIDE_RULES = [
    ['northeast', /\b(?:north[\s-]?east(?:ern)?|n\.?e\.)\b/i], ['northwest', /\b(?:north[\s-]?west(?:ern)?|n\.?w\.)\b/i],
    ['southeast', /\b(?:south[\s-]?east(?:ern)?|s\.?e\.)\b/i], ['southwest', /\b(?:south[\s-]?west(?:ern)?|s\.?w\.)\b/i],
    ['center', /\b(?:cent(?:er|re|ral)|middle|midlands?|heartlands?|heart of)\b/i],
    ['north', /\b(?:north(?:ern|ernmost|lands?)?|far north)\b/i], ['south', /\b(?:south(?:ern|ernmost|lands?)?|far south)\b/i],
    ['east', /\b(?:east(?:ern|ernmost|lands?)?|far east)\b/i], ['west', /\b(?:west(?:ern|ernmost|lands?)?|far west)\b/i]
  ];
  const EN_COAST = /\b(?:coasts?|coastal|coastline|seaside|shores?|shoreline|harbou?rs?|ports?|bays?|gulfs?|straits?|coves?|by the sea|on the sea)\b/i;
  const EN_TERRAIN_RULES = [
    ['mountain', /\b(?:mountains?|mountainous|peaks?|highlands?|ridges?|cliffs?|plateaus?|hills?)\b/i],
    ['forest', /\b(?:forests?|woods|woodlands?|jungles?|groves?|thickets?)\b/i],
    ['desert', /\b(?:deserts?|dunes?|wastelands?|arid|sands?)\b/i],
    ['lake', /\b(?:lakes?|lakeside|swamps?|marsh(?:es|lands?)?|wetlands?|river valleys?|riverside|by the river|on the river)\b/i]
  ];
  const EN_PLAIN = /\b(?:plains?|grasslands?|prairies?|steppes?|meadows?|fields?)\b/i;
  function ruleHintEn(l, h, fields) {
    if (EN_NON_GEO.test(String(l.name || '').trim())) { h.exclude = true; h.reason = '名称像章节标题'; return h; }
    const explicit = Object.keys(fields)
      .filter(function (k) { return EN_FIELD_KEYS.indexOf(String(k).trim().toLowerCase()) !== -1; })
      .map(function (k) { return fields[k] || ''; }).join(' ');
    const name = String(l.name || ''), body = String(l.body || '').slice(0, 1600);
    const text = explicit + ' ' + name + ' ' + body;
    const found = EN_SIDE_RULES.filter(function (r) { return r[1].test(text); });
    const fieldFound = EN_SIDE_RULES.filter(function (r) { return r[1].test(explicit); });
    const chosen = fieldFound.length ? fieldFound : found;
    if (chosen.length) {
      const em = (fieldFound.length ? explicit : (name + ' ' + body)).match(chosen[0][1]);
      h.side = chosen[0][0]; h.sideEvidence = em ? em[0] : '';
      const nameL = name.toLowerCase();
      h.sideSource = fieldFound.length ? '字段' : nameL.indexOf(String(h.sideEvidence).toLowerCase()) !== -1 ? '名称' : '正文';
      h.sideConflict = chosen.some(function (r) { return r[0] !== h.side; });
    }
    h.coast = EN_COAST.test(text);
    const tf = EN_TERRAIN_RULES.find(function (r) { return r[1].test(text); });
    if (tf) { const tm = text.match(tf[1]); h.terrain = tf[0]; h.terrainEvidence = tm ? tm[0] : ''; }
    else { const pm = text.match(EN_PLAIN); if (pm) { h.terrain = 'plain'; h.terrainEvidence = pm[0]; } else h.terrain = ''; }
    h.reason = h.side ? '识别到「' + h.sideEvidence + '」' : '未发现明确方位';
    if (h.sideConflict) h.reason += '；存在多个方位词，请确认';
    return h;
  }
  function ruleHint(l) {
    const h = {}, fields = l.fields || {};
    if (EN_MAP) return ruleHintEn(l, h, fields);
    if (NON_GEO.test(String(l.name || '').trim())) { h.exclude = true; h.reason = '名称像章节标题'; return h; }
    const explicit = ['位置','方位','地理位置','所属区域','区域','方向'].map(function (key) { return fields[key] || ''; }).join(' ');
    const name = String(l.name || ''), body = String(l.body || '').slice(0, 1600);
    const text = explicit + ' ' + name + ' ' + body;
    const found = SIDE_RULES.filter(function (r) { return r[1].test(text); });
    const fieldFound = SIDE_RULES.filter(function (r) { return r[1].test(explicit); });
    const chosen = fieldFound.length ? fieldFound : found;
    if (chosen.length) {
      h.side = chosen[0][0]; h.sideEvidence = (fieldFound.length ? explicit : (name + ' ' + body)).match(chosen[0][1])[0];
      h.sideSource = fieldFound.length ? '字段' : name.indexOf(h.sideEvidence) !== -1 ? '名称' : '正文';
      h.sideConflict = chosen.some(function (r) { return r[0] !== h.side; });
    }
    h.coast = /沿海|海岸|临海|靠海|海滨|港口|海湾|海峡/.test(text);
    const terrainRules = [
      ['mountain', /山地|群山|山脉|高原|山岭|峰峦|山间/], ['forest', /森林|林地|密林|丛林|树海/],
      ['desert', /荒漠|沙漠|戈壁|旱地/], ['lake', /湖泊|湖区|沼泽|湿地|河谷|河畔|沿河/]
    ];
    const tf = terrainRules.find(function (r) { return r[1].test(text); });
    if (tf) { h.terrain = tf[0]; h.terrainEvidence = text.match(tf[1])[0]; }
    else if (/平原|草原|旷野/.test(text)) { h.terrain = 'plain'; h.terrainEvidence = text.match(/平原|草原|旷野/)[0]; }
    else h.terrain = '';
    const locPhrase = explicit || text;
    h.reason = h.side ? '识别到「' + h.sideEvidence + '」' : '未发现明确方位';
    if (h.sideConflict) h.reason += '；存在多个方位词，请确认';
    return h;
  }
  function reviewPlaceHints(locs, hinted, title) {
    return new Promise(function (resolve) {
      const dlg = document.getElementById('wf-dialog'), token = (dlg.__wfToken || 0) + 1;
      dlg.__wfToken = token;
      const sideOptions = Object.keys(SIDE_LABEL).map(function (k) { return '<option value="' + k + '">' + SIDE_LABEL[k] + '</option>'; }).join('');
      const terrainOptions = [['','未指定'],['mountain','山地'],['forest','森林'],['desert','荒漠'],['lake','水域'],['plain','平原']].map(function (p) { return '<option value="' + p[0] + '">' + p[1] + '</option>'; }).join('');
      dlg.innerHTML = '<form method="dialog" class="dlg-form map-place-review"><h3>' + WF.esc(title || '确认地点方位') + '</h3><p class="e-sub">检查识别依据；方位会限制落点区域。取消或排除的地点不会生成标记。</p>' +
        '<div class="map-place-grid"><span>加入</span><span>地点 / 识别依据</span><span>方位</span><span>地形</span>' + locs.map(function (l, i) {
          const h = hinted[i].hint, evidence = [h.sideEvidence && '方位：' + h.sideEvidence, h.terrainEvidence && '地貌：' + h.terrainEvidence, h.coast && '临海'].filter(Boolean).join(' · ') || h.reason;
          const so = sideOptions.replace('<option value="' + (h.side || '') + '">', '<option value="' + (h.side || '') + '" selected>');
          const to = terrainOptions.replace('<option value="' + (h.terrain || '') + '">', '<option value="' + (h.terrain || '') + '" selected>');
          return '<label><input type="checkbox" name="include_' + i + '"' + (!h.exclude ? ' checked' : '') + '></label><span><b data-wf-skip>' + WF.esc(l.name) + '</b><small><span data-wf-skip>' + WF.esc(evidence) + '</span>' + (h.sideConflict ? ' · 待核对' : '') + '</small></span>' +
          '<select name="side_' + i + '" aria-label="' + WF.esc(WF.t('{0} 方位', l.name)) + '"' + (h.sideConflict ? ' class="needs-review"' : '') + '>' + so + '</select>' +
          '<select name="terrain_' + i + '" aria-label="' + WF.esc(WF.t('{0} 地形', l.name)) + '">' + to + '</select>';
        }).join('') + '</div><div class="dlg-btns"><button type="button" class="btn" data-review-cancel>取消</button><button type="submit" class="btn primary">确认并绘制</button></div></form>';
      /* 前一个弹窗的 close 事件可能仍在队列里；不要让它取消新开的地点审核。 */
      dlg.onclose = null;
      dlg.showModal();
      const form = dlg.querySelector('form');
      let settled = false;
      function finish(value) {
        if (settled || dlg.__wfToken !== token) return;
        settled = true;
        dlg.onclose = null;
        resolve(value);
        dlg.close();
      }
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        const accepted = [];
        locs.forEach(function (l, i) {
          if (!form.elements['include_' + i].checked) return;
          const previousSide = hinted[i].hint.side || '';
          const h = Object.assign({}, hinted[i].hint, { side: form.elements['side_' + i].value, terrain: form.elements['terrain_' + i].value });
          if (h.side !== previousSide) h.sideEvidence = h.side ? '用户确认' : '';
          if (!h.side) delete h.side;
          if (!h.terrain) delete h.terrain;
          accepted.push(Object.assign({}, hinted[i], { hint: h }));
        });
        finish(accepted);
      });
      dlg.querySelector('[data-review-cancel]').onclick = function () { finish(null); };
      setTimeout(function () {
        if (settled || dlg.__wfToken !== token) return;
        dlg.onclose = function () {
          if (settled || dlg.__wfToken !== token) return;
          settled = true; dlg.onclose = null; resolve(null);
        };
      }, 0);
    });
  }

  /* ---------- AI 语义绘制：本地 AI 模型读懂条目 → 规划方位 → 按语义落位 ---------- */
  WF.action('map-aisemantic', async function (el, event, job) {
    if (!job.worldId) return;
    const all = (await WF.db.all('entries')).filter(function (x) { return x.worldId === job.worldId; });
    const locs = all.filter(function (x) { return x.type === '地点'; });
    if (!locs.length) { WF.toast('当前世界还没有「地点」条目，无法绘制', 'warn'); return; }
    const w = await WF.db.get('worlds', job.worldId);
    const res = await WF.openFormModal({
      title: '🤖 AI 语义绘制',
      fields: [
        { name: 'name', label: '地图名称', value: (w ? w.name : '新世界') + ' · AI 语义图', required: true },
        { name: 'style', label: '版图形态', type: 'select', value: '0', options: [
          { value: '0', label: '随机大陆' }, { value: '1', label: '单一大岛' }, { value: '2', label: '群岛' }
        ] },
        { name: 'visualStyle', label: '制图材质', type: 'select', value: 'parchment', options: [
          { value: 'classic', label: '经典地形图' }, { value: 'parchment', label: '羊皮纸古地图' },
          { value: 'paper', label: '白纸现代地图' }, { value: 'nautical', label: '蓝色海图' }
        ] },
        { name: 'seed', label: '布局种子', type: 'number', value: 0 }
      ],
      submitText: '🗺️ 开始规划'
    });
    if (!res) return;
    job.check();

    /* 第一步：规则语义提示（字段证据优先），AI 仅补充缺失信息。 */
    const hinted = locs.map(function (l) { return { name: l.name, entryId: l.id, fields: l.fields || {}, body: l.body || '', hint: ruleHint(l), icon: '📍' }; });
    const byName = {};
    hinted.forEach(function (h) { byName[h.name] = h; });

    /* 第二步：已下载 AI 模型时，让模型补充/修正方位规划 */
    let aiApplied = false, note = '';
    const IS_MOBILE_DEV = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    job.stage('正在规划地图布局…');
    const cfg = await job.wait(WF.fileimport.getModelConfig());
    if (IS_MOBILE_DEV) {
      note = '手机设备跳过 AI 规划（防闪退），使用规则语义布局';
    } else if (cfg && cfg.modelId && cfg.modelId !== 'none' && cfg.downloaded) {
      try {
        const entriesText = locs.map(function (l) {
          return WF.lang === 'zh'
            ? '- ' + l.name + '（地点）：' + String(l.body || '').replace(/\s+/g, ' ').slice(0, 90)
            : '- ' + l.name + ' (location): ' + String(l.body || '').replace(/\s+/g, ' ').slice(0, 90);
        }).join('\n');
        job.stage('正在规划地图布局…', null, WF.fileimport.aiCancel);
        const plan = await job.wait(WF.fileimport.aiMapPlan(entriesText, cfg.modelId, function (msg) {
          job.stage(msg || '正在规划地图布局…', null, WF.fileimport.aiCancel);
        }), 180000);
        if (Array.isArray(plan) && plan.length) {
          const VALID_SIDE = ['north', 'south', 'east', 'west', 'center'];
          const VALID_TERRAIN = ['mountain', 'forest', 'desert', 'plain', 'lake'];
          let applied = 0;
          plan.forEach(function (p) {
            const h = byName[p.name];
            if (!h || typeof p !== 'object') return;
            if (NON_GEO.test(String(p.name || '').trim())) return;  /* 章节标题类不接受 AI 方位 */
            const before = JSON.stringify(h.hint);
            /* 0.5B 小模型输出噪声大：只接受合法枚举值，非法字段丢弃 */
            /* 只补缺不覆盖：名字/正文里明确写了「北境/南部」的地点，规则提示优先于模型输出 */
            if (VALID_SIDE.indexOf(p.side) !== -1 && !h.hint.side) h.hint.side = p.side;
            if (typeof p.coast === 'boolean' && h.hint.coast === undefined) h.hint.coast = p.coast;
            if (VALID_TERRAIN.indexOf(p.terrain) !== -1 && h.hint.terrain === undefined) h.hint.terrain = p.terrain;
            if (JSON.stringify(h.hint) !== before) applied++;
          });
          /* 仅当 AI 至少修正了一个地点才宣称应用，否则静默回退规则语义 */
          if (applied > 0) { aiApplied = true; note = 'AI 语义布局已应用（' + applied + ' 处）'; }
          else note = 'AI 规划与条目语义不符，使用规则语义';
        } else note = 'AI 未给出有效规划，使用规则语义';
      } catch (err) {
        job.check();
        if (/已取消/.test(err.message)) { note = '已取消 AI 规划，使用规则语义'; }
        else { note = 'AI 规划失败（' + (err.message || '') + '），使用规则语义'; }
      }
    } else {
      note = '未下载 AI 模型，使用规则语义（设置中下载后可用 AI 规划）';
    }

    job.check();
    job.stage('等待确认地点方位…');
    const reviewedHinted = await reviewPlaceHints(locs, hinted, '确认 AI 识别的地点方位');
    if (!reviewedHinted || !reviewedHinted.length) { WF.toast('已取消地图生成或没有保留地点', 'warn'); return; }
    /* 第三步：渲染（与自动绘制共用，势力范围同样生效） */
    const edgesAll = await WF.db.all('edges');
    const byId = {};
    all.forEach(function (x) { byId[x.id] = x; });
    const factions = all.filter(function (x) { return x.type === '阵营'; }).map(function (f) {
      const members = [];
      edgesAll.forEach(function (ed) {
        if (ed.worldId !== job.worldId) return;
        if (ed.fromId === f.id) { const t2 = byId[ed.toId]; if (t2 && t2.type === '地点' && members.indexOf(t2.name) === -1) members.push(t2.name); }
        if (ed.toId === f.id) { const t3 = byId[ed.fromId]; if (t3 && t3.type === '地点' && members.indexOf(t3.name) === -1) members.push(t3.name); }
      });
      return { name: f.name, members: members };
    }).filter(function (f) { return f.members.length; });

    job.stage('正在准备地图数据…');
    await new Promise(function (r) { setTimeout(r, 60); });
    job.stage('正在绘制地图…', null, function () { if (WF._mapGenAbort) WF._mapGenAbort(); });
    const gen = await job.wait(WF.autoMapImageSmart(res.name, reviewedHinted, Number(res.style) || 0, Number(res.seed) || 0, factions,
      function (p, msg) { job.stage(msg || '正在绘制地图…', p, function () { if (WF._mapGenAbort) WF._mapGenAbort(); }); }, res.visualStyle), 310000);
    job.check();
    if (!gen) {
      if (WF._mapGenCancelFlag) { WF._mapGenCancelFlag = false; WF.toast('地图生成已取消', 'ok'); return; }
      WF.toast('地图生成失败（设备内存不足或超时），请重试或改用「自动绘制」', 'warn');
      return;
    }
    const m = { id: WF.uid(), worldId: job.worldId, name: res.name, image: gen.image, w: gen.w, h: gen.h, visualStyle: gen.visualStyle || res.visualStyle || 'classic', terrain: gen.terrain || null, markers: gen.markers, regions: [], labels: [], strokes: [] };
    await saveNewMap(m, job);
    WF.toast('「' + res.name + '」已绘制：' + note, 'ok');
  });

  WF.action('map-ai', async function (el, event, job) {
    if (!job.worldId) return;
    if (typeof WF.aiImage !== 'object' || !WF.aiImage.generateRaw) { WF.toast('AI 绘图模块未加载', 'warn'); return; }
    const cfg = await WF.aiImage.getConfig();
    if (!cfg.baseUrl) {
      const res0 = await WF.openFormModal({
        title: '🪄 配置 AI 绘图接口（地图共用）',
        fields: [
          { name: 'backend', label: '接口类型', type: 'select', options: [
            { value: 'sd', label: 'SD-WebUI（本地 / 局域网 7860 端口）' },
            { value: 'openai', label: 'OpenAI 兼容（DALL·E / 中转 / 自托管）' }
          ]},
          { name: 'baseUrl', label: 'API 地址', placeholder: '例 http://127.0.0.1:7860 或 https://api.example.com' },
          { name: 'token', label: 'Key / Token（留空=无鉴权）' },
          { name: 'model', label: '模型名（OpenAI 通道）', value: 'dall-e-3' }
        ],
        submitText: '保存'
      });
      if (!res0 || !res0.baseUrl) return;
      await WF.aiImage.saveConfig({ backend: res0.backend, baseUrl: res0.baseUrl, token: res0.token || '', apiKey: res0.token || '', model: res0.model || 'dall-e-3', customPrompt: '' });
    }
    const all = (await WF.db.all('entries')).filter(function (x) { return x.worldId === job.worldId; });
    const locs = all.filter(function (x) { return x.type === '地点'; });
    const w = await WF.db.get('worlds', job.worldId);
    const res = await WF.openFormModal({
      title: '🪄 AI 生成地图',
      fields: [
        { name: 'name', label: '地图名称', value: (w ? w.name : '新世界') + ' · AI 绘制', required: true },
        { name: 'extra', label: '风格补充（可选）', placeholder: '例：羊皮纸古地图 / 卫星写实 / 水墨山水' }
      ],
      submitText: '🪄 开始生成'
    });
    if (!res) return;
    job.check();
    const prompt = 'fantasy world map, top-down cartography, entire continent with detailed coastlines, ' +
      'mountain ranges with snow caps, winding rivers to the sea, forests and deserts, hypsometric tinting with contour lines, ' +
      'parchment style, highly detailed, clean composition, no text, no labels, no letters, no watermark, no frame' +
      (res.extra ? ', ' + res.extra : '');
    job.stage('正在生成 AI 地图…');
    const out = await WF.aiImage.generateRaw(prompt, null, { signal: job.signal, deadline: Date.now() + 180000 });
    job.check();
    /* 标记按黄金角螺旋分布（AI 图无地形语义，保证不重叠） */
    const markers = locs.map(function (l, i) {
      const n = Math.max(locs.length, 1);
      const a = i * 2.39996322;
      const r = 16 + 26 * Math.sqrt((i + 0.5) / n);
      return {
        id: WF.uid(),
        x: +(50 + r * Math.cos(a) * 1.4).toFixed(2),
        y: +(50 + r * Math.sin(a)).toFixed(2),
        name: l.name, icon: '📍', color: '#c98f3f', entryId: l.id
      };
    });
    const m2 = { id: WF.uid(), worldId: job.worldId, name: res.name, image: out.url, w: 1024, h: 1024, terrain: null, markers: markers, regions: [], labels: [], strokes: [] };
    await saveNewMap(m2, job);
    WF.toast('AI 地图「' + res.name + '」已生成（' + out.backend + '），' + markers.length + ' 个标记', 'ok');
  });

  ['map-new', 'map-auto', 'map-auto-import', 'map-aisemantic', 'map-ai'].forEach(function (name) {
    const action = WF.actions[name];
    WF.actions[name] = async function (first, second) {
      const origin = name === 'map-auto-import' ? (second || wid()) : wid();
      if (!origin || origin !== wid()) return;
      const job = newMapJob(origin);
      try { return await action(first, second, job); }
      catch (err) {
        if (err.name === 'AbortError') WF.toast(WF.t('地图任务已取消或已切换世界'), 'warn');
        else WF.toast(WF.t('地图处理失败：{0}', err.message || err), 'warn');
      } finally { job.finish(); }
    };
  });

  /* Export preparation is bounded/cancellable; OS save/share dialogs deliberately are not
     timed out (a late native write must never trigger an automatic duplicate download). */
  function mapExportJob() {
    const controller = new AbortController();
    const task = WF.progress.begin('正在准备导出…', { cancel: function () { controller.abort(); } });
    return {
      stage: function (text, percent) { task.update(text, percent); },
      wait: function (promise, label, cleanup) {
        return new Promise(function (resolve, reject) {
          let done = false;
          const timer = setTimeout(function () { finish(new Error(WF.t('{0}超时，请重试', label))); }, 30000);
          function abort() { const err = new Error(WF.t('已取消')); err.name = 'AbortError'; finish(err); }
          function finish(err, value) {
            if (done) return; done = true; clearTimeout(timer);
            controller.signal.removeEventListener('abort', abort);
            if (cleanup) cleanup(!!err);
            if (err) reject(err); else resolve(value);
          }
          controller.signal.addEventListener('abort', abort, { once: true });
          Promise.resolve(promise).then(function (value) { finish(null, value); }, finish);
          if (controller.signal.aborted) abort();
        });
      },
      image: function (src, label) {
        const image = new Image();
        const loaded = new Promise(function (resolve, reject) {
          image.onload = function () {
            if (image.naturalWidth > 0 && image.naturalHeight > 0) resolve(image);
            else reject(new Error(WF.t('{0}失败', label)));
          };
          image.onerror = function () { reject(new Error(WF.t('{0}失败', label))); };
          image.src = src;
        });
        return this.wait(loaded, label, function (failed) { image.onload = image.onerror = null; if (failed) image.src = ''; });
      },
      finish: function () { controller.abort(); task.finish(); }
    };
  }
  function mapExportResult(result, success) {
    if (result && result.cancelled) WF.toast('已取消', 'warn');
    else if (result && (result.saved || result.shared)) WF.toast(success, 'ok');
    else if (result && result.dispatched) WF.toast('已发起下载，请检查下载列表', 'ok');
    else throw new Error(WF.t('文件保存未确认'));
    return result;
  }
  function mapExportError(err) {
    const cancelled = !!err && err.name === 'AbortError';
    const message = err && err.message || String(err);
    WF.toast(cancelled ? WF.t('已取消') : WF.t('导出失败：{0}', message), 'warn');
    return { saved: false, cancelled: cancelled, method: 'export', error: cancelled ? null : message };
  }
  WF.action('map-export', async function () {
    if (!cur || !cur.image) { WF.toast('当前没有可导出的地图', 'warn'); return { saved: false, cancelled: false, method: 'export', error: 'no-map' }; }
    let job;
    try {
        /* Snapshot data and visibility before any asynchronous decoding or save dialog. */
        const map = JSON.parse(JSON.stringify(cur));
        map.markers = (cur.markers || []).filter(markerVisible).map(function (m) {
          const copy = Object.assign({}, m); delete copy.entryId; return copy;
        });
        (map.stamps || []).forEach(function (s) { s.size = stampPx(s); });
        const overlays = !!(document.getElementById('map-export-overlays') || {}).checked;
        const terrain = overlays ? terrainBytes() : null;
        const theme = overlays ? (mapPanel === 'draw' ? drawLayer() : mapPanel) : 'base';
        /* themeRaster uses the current visual style: materialize it before navigation. */
        if (terrain && THEMES.includes(theme)) themeRaster(terrain, theme);
        job = mapExportJob(); job.stage('正在读取地图底图…', 10);
        const im = await job.image(map.image, '地图底图读取');
        const cap = 2048, k = Math.min(1, cap / Math.max(im.naturalWidth, im.naturalHeight));
        const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
        const g = cv.getContext('2d');
        if (!g) throw new Error(WF.t('画布创建失败'));
        job.stage('正在合成地图图层…', 35);
        g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(im, 0, 0, cv.width, cv.height);
        if (overlays) {
        drawMapLayers(g, cv.width, cv.height, theme, map, terrain, false, im);
        const x = function (percent) { return percent / 100 * cv.width; };
        const y = function (percent) { return percent / 100 * cv.height; };
        function trace(points) {
          g.beginPath();
          points.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](x(p[0]), y(p[1])); });
        }
        function text(content, color, size, left, top) {
          g.font = 'bold ' + Math.max(10, size) + 'px sans-serif';
          g.lineWidth = 3; g.strokeStyle = '#101b29'; g.fillStyle = color;
          g.strokeText(content, left, top); g.fillText(content, left, top);
        }
        (map.paths || []).forEach(function (p) {
          const pts = (p.points || []).filter(validPoint);
          if (pts.length < 2) return;
          const color = pathColor(p, theme);
          trace(pts); g.strokeStyle = color; g.lineWidth = Math.max(2, (p.width || 3) * k);
          g.setLineDash(p.style === 'dashed' ? [8, 5] : []); g.stroke(); g.setLineDash([]);
          if (p.name) text(p.name, color, 14 * k, x(pts[0][0]), y(pts[0][1]) - 6);
        });
        (map.regions || []).forEach(function (r) {
          const pts = (r.points || []).filter(validPoint);
          if (pts.length < 3) return;
          trace(pts); g.closePath(); g.fillStyle = g.strokeStyle = regionColor(r, theme);
          g.globalAlpha = .18; g.fill(); g.globalAlpha = 1; g.lineWidth = 2; g.stroke();
          const center = pts.reduce(function (sum, p) { return [sum[0] + p[0], sum[1] + p[1]]; }, [0, 0]);
          if (r.name) text(r.name, r.color || '#fff', 18 * k, x(center[0] / pts.length), y(center[1] / pts.length));
        });
        (map.labels || []).forEach(function (l) { text(l.text || '', l.color || '#fff', (l.size || 18) * k, x(l.x), y(l.y)); });
        /* 图章合成：加载去重后的素材图，按大小/旋转/镜像绘制 */
        const stamps = map.stamps || [];
        if (stamps.length) {
          job.stage('正在读取图章…', 55);
          const uniq = Object.create(null);
          stamps.forEach(function (s) { uniq[stampUrlFor(s)] = null; });
          await Promise.all(Object.keys(uniq).map(async function (u) {
            uniq[u] = await job.image(u, '图章读取');
          }));
          stamps.forEach(function (s) {
            const im = uniq[stampUrlFor(s)];
            if (!im) return;
            const w = Math.max(8, stampPx(s) * k);
            g.save();
            g.translate(x(s.x), y(s.y));
            g.rotate((s.rot || 0) * Math.PI / 180);
            g.scale(s.flip ? -1 : 1, 1);
            g.drawImage(im, -w / 2, -w / 2, w, w);
            g.restore();
          });
        }
        (map.markers || []).forEach(function (m) {
          text(m.icon || '📍', m.color || '#fff', Math.max(16, 24 * k), x(m.x), y(m.y));
          text(m.name || '', '#fff', 13 * k, x(m.x) + 9, y(m.y) + 14);
        });
        }
        job.stage('正在编码图片…', 80);
        const blob = await job.wait(new Promise(function (resolve) { cv.toBlob(resolve, 'image/jpeg', .9); }), '图片编码');
        if (!blob || !blob.size || blob.type !== 'image/jpeg') throw new Error(WF.t('图片编码失败'));
        job.finish(); /* Release owned progress before handing control to the system UI. */
        const result = await WF.download(WF.t('{0}-合成.jpg', map.name || WF.t('地图')), blob);
        return mapExportResult(result, WF.t('地图图片已导出'));
    } catch (e) { return mapExportError(e); }
    finally { if (job) job.finish(); }
  });

  /* ---------- 标记数据导出：CSV 表格 / Markdown 清单 ---------- */
  WF.action('map-export-poi', async function () {
    if (!cur || !(cur.markers || []).length) { WF.toast('当前地图还没有标记', 'warn'); return { saved: false, cancelled: false, method: 'export', error: 'no-markers' }; }
    let job;
    try {
    const map = JSON.parse(JSON.stringify(cur));
    const res = await WF.actionDialog('导出标记数据',
      '<p>把「' + (map.name ? '<span data-wf-skip>' + WF.esc(map.name) + '</span>' : WF.esc(WF.t('地图'))) + '」的全部 ' + (map.markers || []).length + ' 个标记导出为数据文件。</p>' +
      '<p class="e-sub">CSV 可用 Excel / WPS 打开；Markdown 清单保留 [[双链]]，可粘回条目图鉴。</p>',
      [
        { label: '取消', value: null, kind: 'ghost' },
        { label: '📄 CSV 表格', value: 'csv', kind: 'primary' },
        { label: '📝 Markdown 清单', value: 'md' }
      ]);
    if (!res) return { saved: false, cancelled: true, method: 'dialog' };
    if (res !== 'csv' && res !== 'md') throw new Error(WF.t('不支持的导出格式'));
    const mk = map.markers || [];
    const byId = Object.create(null);
    job = mapExportJob(); job.stage('正在准备标记数据…', 30);
    (await job.wait(WF.db.all('entries'), '标记数据读取')).forEach(function (e) {
      if (e.worldId === map.worldId) byId[e.id] = e;
    });
    const q = function (s) { return '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"'; };
    let blob, fname;
    if (res === 'csv') {
      let csv = '\ufeff' + WF.t('名称,图标,X,Y,关联条目,条目类型') + '\n';
      mk.forEach(function (m) {
        const en = m.entryId ? byId[m.entryId] : null;
        csv += [q(m.name), q(m.icon || ''), (Number(m.x) || 0).toFixed(2), (Number(m.y) || 0).toFixed(2), q(en ? en.name : ''), q(en ? WF.typeLabel(en.type) : '')].join(',') + '\n';
      });
      blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      fname = WF.t('{0}-标记.csv', map.name || WF.t('地图'));
    } else {
      let md = WF.t('# {0} · 标记清单\n\n共 {1} 个标记。', map.name || WF.t('地图'), mk.length) + '\n\n';
      mk.forEach(function (m) {
        const en = m.entryId ? byId[m.entryId] : null;
        md += '- ' + (m.icon || '📍') + ' **' + (m.name || WF.t('未命名')) + '**' +
          (en ? WF.t('（{0} · {1}）', WF.typeLabel(en.type), '[[' + en.name + ']]') : '') +
          WF.t(' `坐标 {0}, {1}`', (Number(m.x) || 0).toFixed(1), (Number(m.y) || 0).toFixed(1)) + '\n';
      });
      blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      fname = WF.t('{0}-标记.md', map.name || WF.t('地图'));
    }
    job.finish();
    const result = await WF.download(fname, blob);
    return mapExportResult(result, WF.t('已导出 {0} 个标记 → {1}', mk.length, fname));
    } catch (e) { return mapExportError(e); }
    finally { if (job) job.finish(); }
  });

  WF.action('map-delete', async function () {
    if (!cur) return;
    const ok = await WF.confirm('确定删除地图「' + cur.name + '」？其上所有标记与区域将一并删除。\n（可在 设置 → 回收站 恢复，保留 30 天）');
    if (!ok) return;
    await WF.db.trashPut('map', cur, { worldId: cur.worldId });
    await WF.db.del('maps', cur.id);
    await WF.app.touchWorld();
    if (WF.wiki && WF.wiki.clearMapsIndex) WF.wiki.clearMapsIndex();
    cur = null;
    WF.toast('已删除（30 天内可在回收站恢复）');
    render();
  });

  WF.action('map-style', async function () {
    if (!cur) return;
    const res = await WF.openFormModal({ title: '🎨 更换地图材质', fields: [{ name: 'visualStyle', label: '制图材质', type: 'select', value: cur.visualStyle || 'classic', options: [{ value: 'classic', label: '经典地形图' }, { value: 'parchment', label: '羊皮纸古地图' }, { value: 'paper', label: '白纸现代地图' }, { value: 'nautical', label: '蓝色海图' }] }], submitText: '保存' });
    if (!res || res.visualStyle === (cur.visualStyle || 'classic')) return;
    cur.visualStyle = res.visualStyle; await save(); WF.toast('材质设置已保存；重新生成底图后完全生效', 'ok'); render();
  });

  WF.action('map-rename', async function () {
    if (!cur) return;
    const res = await WF.openFormModal({ title: '重命名地图', fields: [{ name: 'name', label: '名称', value: cur.name, required: true }] });
    if (!res) return;
    cur.name = res.name;
    await save();
    render();
  });

  WF.action('map-mode', function (el) {
    if (mapPanel === 'draw' || mapPanel === 'profile' || mapPanel === '3d') WF.actions['map-panel']({ dataset: { panel: 'base' } });
    mode = el.dataset.mode;
    if (mode !== 'region' && drawing) { drawing = null; }
    if (mode !== 'path' && pathDrawing) { pathDrawing = null; }
    if (mode === 'grid') { showGrid = !showGrid; mode = 'pan'; drawOverlays(); refreshHint(); WF.toast(showGrid ? '网格已开启' : '网格已关闭'); return; }
    if (mode !== 'ruler') rulerPts = []; /* 离开测距模式清空测距线 */
    refreshHint(); drawOverlays();
    if (mode === 'stamp') ensureStampLib().then(function () { if (mode === 'stamp') refreshStampPanel(); });
  });

  WF.action('map-zoom', function (el) {
    const c = vpCenter();
    zoomAt(c.x, c.y, Number(el.dataset.f) || 1.2);
  });

  WF.action('map-fit', function () { fit(); });

  WF.action('map-finish-region', finishRegion);

  WF.action('map-finish-path', async function () {
    if (!pathDrawing || pathDrawing.points.length < 2) { WF.toast('路径至少需要 2 个点', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '🛤 保存路径',
      fields: [
        { name: 'name', label: '路径名称', required: true, placeholder: '例如：丝绸之路 / 朝圣之路' },
        { name: 'color', label: '颜色', type: 'color', value: '#e8a53a' },
        { name: 'width', label: '线宽', type: 'number', value: 3, min: 1, max: 10 },
        { name: 'style', label: '线型', type: 'select', value: 'solid', options: [{ value: 'solid', label: '实线' }, { value: 'dashed', label: '虚线' }] }
      ],
      submitText: '保存路径'
    });
    if (!res) return;
    cur.paths = cur.paths || [];
    cur.paths.push({ id: WF.uid(), name: res.name, color: res.color, width: res.width || 3, style: res.style || 'solid', points: pathDrawing.points });
    pathDrawing = null;
    await save(); drawOverlays(); refreshHint();
    WF.toast('路径「' + res.name + '」已保存', 'ok');
  });

  WF.action('map-cancel-path', function () { pathDrawing = null; drawOverlays(); refreshHint(); });
  WF.action('map-cancel-region', function () { drawing = null; drawOverlays(); refreshHint(); });

  /* ---------- 图章：挑选 / 上传 / 管理（对标 Wonderdraft symbols） ---------- */
  WF.action('map-stamp-pick', function (el) {
    if (el.dataset.kind === 'custom') {
      const u = stampLib()[Number(el.dataset.img) || 0];
      if (u) stampSel = { kind: 'custom', img: u };
    } else stampSel = { kind: el.dataset.kind || 'pine' };
    refreshStampPanel();
  });

  WF.action('map-stamp-upload', function () {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;width:1px;height:1px';
    document.body.appendChild(input);
    input.onchange = async function () {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      try {
        const raw = await WF.readFileAsDataURL(file);
        const url = await WF.compressImage(raw, 256, 0.85);
        const lib = await ensureStampLib();
        if (lib.indexOf(url) === -1) lib.push(url);
        while (lib.length > 24) lib.shift();
        await WF.db.metaSet('mapStampsLib', lib);
        stampSel = { kind: 'custom', img: url };
        refreshStampPanel();
        WF.toast('自定义图章已加入素材库（全地图通用）', 'ok');
      } catch (eU) { WF.toast('图章处理失败：' + (eU.message || '未知错误'), 'warn'); }
    };
    input.click();
  });

  WF.action('map-stamp-click', async function (el) {
    if (!cur) return;
    /* 刚拖拽完的图章不弹管理框 */
    if (el.dataset.id === movedStampId && Date.now() - movedStampAt < 450) return;
    const st = (cur.stamps || []).find(function (s) { return s.id === el.dataset.id; });
    if (!st) return;
    const act = await WF.actionDialog('🌲 图章管理',
      '<div style="text-align:center"><img src="' + stampUrlFor(st) + '" style="width:96px;height:96px;object-fit:contain"></div>' +
      '<p class="e-sub" style="text-align:center">调整大小 / 旋转 / 镜像，或删除。平移模式下也可直接拖动图章。</p>',
      [
        { label: '⚙️ 调整', value: 'edit', kind: 'primary' },
        { label: '🗑️ 删除', value: 'del', kind: 'danger' },
        { label: '关闭', value: null, kind: 'ghost' }
      ]);
    if (act === 'del') {
      const ok = await WF.confirm('删除这个图章？');
      if (!ok) return;
      cur.stamps = cur.stamps.filter(function (s) { return s.id !== st.id; });
      await save(); drawOverlays();
    } else if (act === 'edit') {
      const res = await WF.openFormModal({
        title: '调整图章',
        fields: [
          { name: 'size', label: '大小（底图像素，16-300）', type: 'number', value: st.size || 64, min: 16, max: 300 },
          { name: 'rot', label: '旋转角度', type: 'select', value: String(st.rot || 0), options: [{ value: '0', label: '0°' }, { value: '90', label: '90°' }, { value: '180', label: '180°' }, { value: '270', label: '270°' }] },
          { name: 'flip', label: '水平镜像', type: 'checkbox', value: !!st.flip }
        ]
      });
      if (!res) return;
      st.size = Math.max(16, Math.min(300, Number(res.size) || 64));
      st.rot = Number(res.rot) || 0;
      st.flip = !!res.flip;
      await save(); drawOverlays();
    }
  });

  /* ---------- 编年回放（对标 World Anvil Chronicles） ----------
     时间线×地图联动：滑杆推进年份，关联了带日期事件的标记依次点亮。 */
  function chronStop() {
    if (chron) { if (chron.timer) clearInterval(chron.timer); chron = null; }
    applyChronClasses();
    const panel = document.getElementById('map-chron-panel');
    if (panel) panel.style.display = 'none';
  }
  function applyChronClasses() {
    const layer = document.querySelector('.markers-layer');
    if (!layer) return;
    const activeMap = {};
    if (chron) chron.events.forEach(function (e) { if (e.year <= chron.cur) activeMap[e.markerId] = true; });
    layer.querySelectorAll('.marker').forEach(function (el) {
      const mkId = el.dataset.id;
      if (!chron) { el.classList.remove('chron-active', 'chron-future'); return; }
      const isEv = chron.events.some(function (e) { return e.markerId === mkId; });
      el.classList.toggle('chron-active', !!activeMap[mkId]);
      el.classList.toggle('chron-future', isEv && !activeMap[mkId]);
    });
  }
  function renderChronCaption() {
    const cap = document.querySelector('#map-chron-panel .chron-caption');
    if (!cap || !chron) return;
    const latest = chron.events.filter(function (e) { return e.year <= chron.cur; }).pop();
    cap.innerHTML = latest ? '<span data-wf-skip>📅 ' + WF.esc(latest.dateText) + ' · ' + WF.esc(latest.name) + '</span>' : '拖动时间轴开始';
  }
  function chronSync() {
    const slider = document.querySelector('#map-chron-panel [data-chron-slider]');
    if (slider) slider.value = chron.cur;
    const yb = document.querySelector('#map-chron-panel .chron-year');
    if (yb) yb.textContent = '纪元 ' + chron.cur + ' 年';
    applyChronClasses();
    renderChronCaption();
  }
  function renderChronPanel() {
    const panel = document.getElementById('map-chron-panel');
    if (!panel) return;
    if (!chron) { panel.style.display = 'none'; return; }
    panel.style.display = '';
    panel.innerHTML =
      '<div class="chron-row"><button class="btn small' + (chron.playing ? ' primary' : '') + '" data-action="map-chron-play">' + (chron.playing ? '⏸ 暂停' : '▶ 播放') + '</button>' +
      '<b class="chron-year">纪元 ' + chron.cur + ' 年</b>' +
      '<label class="e-sub">速度 <select class="chron-speed"><option value="1">1年/秒</option><option value="2">2年/秒</option><option value="4">4年/秒</option></select></label>' +
      '<button class="btn small" data-action="map-chron">✖</button></div>' +
      '<input type="range" class="chron-slider" min="' + chron.min + '" max="' + chron.max + '" value="' + chron.cur + '">' +
      '<div class="chron-caption"></div>';
    const slider = panel.querySelector('.chron-slider');
    slider.addEventListener('input', function () { chron.cur = Number(slider.value); chronSync(); });
    const spd = panel.querySelector('.chron-speed');
    spd.value = String(chron.speed);
    spd.addEventListener('change', function () {
      chron.speed = Number(spd.value) || 1;
      if (chron.playing) { clearInterval(chron.timer); chron.timer = setInterval(function () { chron.cur += 1; if (chron.cur > chron.max) chron.cur = chron.min + 1; chronSync(); }, 1000 / chron.speed); }
    });
    renderChronCaption();
  }
  WF.action('map-chron', async function () {
    if (!cur) return;
    if (chron) { chronStop(); WF.toast('编年回放已关闭'); return; }
    const allE = await WF.db.peekRaw('entries');
    const byId = {};
    allE.forEach(function (e) { byId[e.id] = e; });
    const events = [];
    (cur.markers || []).forEach(function (mk) {
      const en = mk.entryId ? byId[mk.entryId] : null;
      if (!en || en.type !== '事件') return;
      const d = WF.wiki.eventDateOf(en);
      if (!d.parsed || d.parsed.year == null) return;
      events.push({ year: d.parsed.year, markerId: mk.id, name: en.name, dateText: d.text });
    });
    if (!events.length) {
      WF.toast('编年回放需要「关联了带日期事件条目」的标记——给标记关联一个填了日期的事件条目（如「帝国历727年」）再试', 'warn');
      return;
    }
    events.sort(function (a, b) { return a.year - b.year; });
    chron = { events: events, min: events[0].year - 1, max: events[events.length - 1].year + 1, cur: events[0].year - 1, playing: false, timer: null, speed: 1 };
    renderChronPanel();
    applyChronClasses();
    WF.toast('⏳ 编年回放就绪：' + events.length + ' 个事件，点 ▶ 播放或拖动年份');
  });
  WF.action('map-chron-play', function () {
    if (!chron) return;
    if (chron.playing) {
      clearInterval(chron.timer);
      chron.playing = false;
      renderChronPanel();
      return;
    }
    chron.playing = true;
    chron.timer = setInterval(function () {
      chron.cur += 1;
      if (chron.cur > chron.max) chron.cur = chron.min + 1;
      chronSync();
    }, 1000 / chron.speed);
    renderChronPanel();
  });

  async function finishRegion() {
    if (!drawing || drawing.points.length < 3) { WF.toast('区域至少需要 3 个顶点', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '命名区域',
      fields: [{ name: 'name', label: '区域名称', required: true, placeholder: '例如：王国腹地' },
               { name: 'color', label: '颜色', type: 'color', value: '#10b981' }]
    });
    if (!res) return;
    cur.regions.push({ id: WF.uid(), name: res.name, color: res.color, points: drawing.points });
    drawing = null;
    await save(); drawOverlays(); refreshHint();
    WF.toast('区域已添加', 'ok');
  }

  /* 放置（点击舞台空白处） */
  WF.action('map-stage-click', async function (el, e) {
    if (!cur) return;
    /* UI 控件（搜索框/缩放钮/POI 卡等）不当作地图点击 */
    if (e && e.target && e.target.closest && e.target.closest('.map-ui')) return;
    const pct = evtPct(e); if (!pct) return;
    if (poiOpen) hidePoi();
    if (profilePick) {
      profilePick.push([pct.x, pct.y]);
      if (profilePick.length === 2) { cur.profile = profilePick; profilePick = null; await save(); showProfile(); }
      refreshHint(); drawOverlays(); return;
    }
    if (mapPanel === 'draw' || mapPanel === '3d') return;
    if (mode === 'marker') {
      const entries = (await WF.db.all('entries')).filter(function (x) { return x.worldId === wid(); });
      const res = await WF.openFormModal({
        title: '添加标记',
        fields: [
          { name: 'name', label: '标记名称', required: true, placeholder: '例如：晨风港' },
          { name: 'icon', label: '图标', type: 'select', value: '📍', options: ICONS.map(function (i) { return { value: i, label: i }; }) },
          { name: 'color', label: '颜色', type: 'color', value: '#f59e0b' },
                  { name: 'note', label: '备注（可选）', type: 'textarea', rows: 2, value: '' },
{ name: 'entry', label: '关联条目（可选）', type: 'select', value: '', options: [{ value: '', label: '（无）' }].concat(entries.map(function (x) { return { value: x.id, label: x.type + ' · ' + x.name }; })) }
        ]
      });
      if (!res) return;
      /* 标记继承条目类型颜色（对标 vvd 图钉跟随卡片类型色）：
         关联了条目且用户没有自选颜色（仍是表单默认值）时，自动取条目类型的颜色 */
      let mcolor = res.color;
      if (res.entry) {
        const en = entries.find(function (x) { return x.id === res.entry; });
        if (en && res.color === '#f59e0b' && WF.typeColor) mcolor = WF.typeColor(en.type);
      }
      cur.markers.push({ id: WF.uid(), x: pct.x, y: pct.y, name: res.name, icon: res.icon, color: mcolor, entryId: res.entry || null, note: res.note || '' });
      await save(); drawOverlays(); WF.toast('标记已放置', 'ok');
    } else if (mode === 'path') {
      if (!pathDrawing) pathDrawing = { points: [] };
      pathDrawing.points.push([pct.x, pct.y]);
      drawOverlays();
    } else if (mode === 'stamp') {
      /* 图章模式：读取面板实时大小后盖一个章 */
      const slider = document.querySelector('#map-stamp-panel input[type=range]');
      if (slider) stampSize = Number(slider.value) || stampSize;
      cur.stamps = cur.stamps || [];
      if (cur.stamps.length >= 300) { WF.toast('图章已达 300 个上限', 'warn'); return; }
      cur.stamps.push({ id: WF.uid(), x: pct.x, y: pct.y, kind: stampSel.kind, size: stampSize, rot: 0, flip: false, img: stampSel.kind === 'custom' ? stampSel.img : undefined });
      await save(); drawOverlays();
    } else if (mode === 'region') {
      if (!drawing) drawing = { points: [] };
      drawing.points.push([pct.x, pct.y]);
      drawOverlays();
    } else if (mode === 'label') {
      const res = await WF.openFormModal({
        title: '添加文字标签',
        fields: [
          { name: 'text', label: '文字', required: true, placeholder: '例如：迷雾海域' },
          { name: 'color', label: '颜色', type: 'color', value: '#e7ecf7' },
          { name: 'size', label: '字号', type: 'number', value: 20 }
        ]
      });
      if (!res) return;
      cur.labels.push({ id: WF.uid(), x: pct.x, y: pct.y, text: res.text, color: res.color, size: res.size || 20 });
      await save(); drawOverlays(); WF.toast('标签已放置', 'ok');
    } else if (mode === 'ruler') {
      rulerPts.push([pct.x, pct.y]);
      drawOverlays();
    }
  });

  /* 点击已有元素 */
  WF.action('map-marker-click', async function (el) {
    if (!cur) return;
    const m = cur.markers.find(function (x) { return x.id === el.dataset.id; });
    if (!m) return;
    if (mode === 'erase') {
      cur.markers = cur.markers.filter(function (x) { return x.id !== m.id; });
      await save(); drawOverlays(); WF.toast('已删除标记'); return;
    }
    showPoi(m.id);
  });

  /* POI 卡片动作 */
  WF.action('map-poi-close', function () { hidePoi(); });
  WF.action('map-poi-entry', function (el) { hidePoi(); WF.wiki.openEntry(el.dataset.id); });
  /* 子地图钻取：标记链接的其他地图，点击直接切入 */
  WF.action('map-poi-drill', function (el) {
    const target = el.dataset.id;
    hidePoi();
    const m2 = (cur && cur.markers || []).find(function (x) { return x.linkMapId === target; });
    WF.actions['map-open']({ dataset: { id: target } });
    const to = cur && cur.markers.find(function (x) { return x.entryId && m2 && x.entryId === m2.entryId; });
    WF.toast('已进入子地图', 'ok');
    if (to) setTimeout(function () { flyTo(to); }, 300);
  });
  WF.action('map-poi-edit', function (el) {
    const m = cur && cur.markers.find(function (x) { return x.id === el.dataset.id; });
    hidePoi();
    if (m) editMarker(m);
  });
  WF.action('map-poi-del', async function (el) {
    const ok = await WF.confirm('删除这个标记？');
    if (!ok) return;
    cur.markers = cur.markers.filter(function (x) { return x.id !== el.dataset.id; });
    hidePoi();
    await save();
    WF.toast('已删除标记');
  });

  /* 搜索定位 */
  WF.role('map-search', function (el) {
    const q = (el.value || '').trim().toLowerCase();
    const list = document.getElementById('map-search-list');
    if (!list) return;
    if (!q || !cur) { list.style.display = 'none'; list.innerHTML = ''; return; }
    const hits = cur.markers.filter(function (m) { return m.name.toLowerCase().indexOf(q) !== -1; }).slice(0, 8);
    list.innerHTML = hits.length
      ? hits.map(function (m) { return '<div class="map-search-item" data-wf-skip data-action="map-search-go" data-id="' + m.id + '">' + (m.icon || '📍') + ' ' + WF.esc(m.name) + '</div>'; }).join('')
      : '<div class="map-search-item empty">无匹配标记</div>';
    list.style.display = 'block';
  });
  WF.action('map-search-go', function (el) {
    const m = cur && cur.markers.find(function (x) { return x.id === el.dataset.id; });
    const list = document.getElementById('map-search-list');
    if (list) { list.style.display = 'none'; list.innerHTML = ''; }
    const inp = document.getElementById('map-search');
    if (inp) inp.value = '';
    if (!m) return;
    flyTo(m);
    setTimeout(function () { showPoi(m.id); }, 300);
  });

  /* 夜间图层 */
  WF.action('map-night', function (el) {
    const v = vp(); if (!v) return;
    const on = v.classList.toggle('night');
    el.classList.toggle('active', on);
  });

  async function editMarker(m) {
    const entries = (await WF.db.all('entries')).filter(function (x) { return x.worldId === wid(); });
    const maps = (await WF.db.all('maps')).filter(function (x) { return x.worldId === wid() && x.id !== (cur && cur.id); });
    const res = await WF.openFormModal({
      title: '编辑标记',
      fields: [
        { name: 'name', label: '名称', value: m.name, required: true },
        { name: 'icon', label: '图标', type: 'select', value: m.icon || '📍', options: ICONS.map(function (i) { return { value: i, label: i }; }) },
        { name: 'color', label: '颜色', type: 'color', value: m.color || '#f59e0b' },
                { name: 'note', label: '备注（DM 私有笔记）', type: 'textarea', rows: 2, value: m.note || '' },
{ name: 'entry', label: '关联条目', type: 'select', value: m.entryId || '', options: [{ value: '', label: '（无）' }].concat(entries.map(function (x) { return { value: x.id, label: x.type + ' · ' + x.name }; })) },
        { name: 'linkMap', label: '点击跳转到其他地图（子地图钻取）', type: 'select', value: m.linkMapId || '', options: [{ value: '', label: '（不跳转）' }].concat(maps.map(function (x) { return { value: x.id, label: x.name }; })) }
      ]
    });
    if (!res) return;
    m.name = res.name; m.icon = res.icon; m.color = res.color; m.entryId = res.entry || null;
    m.linkMapId = res.linkMap || null;
    await save(); drawOverlays();
  }

  /* 聚类芯片点击：以簇中心放大，散开后芯片自动消失 */
  document.addEventListener('click', function (e) {
    const mm = e.target.closest && e.target.closest('#map-minimap');
    if (!mm || mm.querySelector('.mm-viewport') === e.target) return;
    if (!baseW) return;
    const v = vp(); if (!v) return;
    const mmRect = mm.getBoundingClientRect();
    const px2 = (e.clientX - mmRect.left) / mmRect.width * 100;
    const py2 = (e.clientY - mmRect.top) / mmRect.height * 100;
    const cx = px2 / 100 * baseW, cy = py2 / 100 * baseH;
    const vr = v.getBoundingClientRect();
    panX = vr.width / 2 - cx * zoom;
    panY = vr.height / 2 - cy * zoom;
    apply();
  });

  WF.action('map-cluster-zoom', function (el) {
    const x = Number(el.dataset.x), y = Number(el.dataset.y);
    const v = vp(); if (!v) return;
    const r = v.getBoundingClientRect();
    const c = canvasEl(); if (!c) return;
    const cx = x / 100 * baseW, cy = y / 100 * baseH;
    const nz = WF.clamp(zoom * 1.9, 1.4, 4);
    c.classList.add('fly');
    zoom = nz;
    panX = r.width / 2 - cx * nz;
    panY = r.height / 2 - cy * nz;
    apply();
    setTimeout(function () { c.classList.remove('fly'); }, 400);
  });

  WF.action('map-label-click', async function (el) {
    if (!cur) return;
    if (movedLabelId === el.dataset.id && Date.now() - movedLabelAt < 500) { movedLabelId = ''; return; }
    const l = cur.labels.find(function (x) { return x.id === el.dataset.id; });
    if (!l) return;
    if (mode === 'erase') {
      cur.labels = cur.labels.filter(function (x) { return x.id !== l.id; });
      await save(); drawOverlays(); WF.toast('已删除标签'); return;
    }
    if (mode !== 'pan') return;
    const act = await WF.actionDialog('🏷 ' + l.text, '<p class="e-sub">文字标签</p>', [
      { label: '✏️ 编辑', value: 'edit', kind: 'primary' },
      { label: '🗑️ 删除', value: 'del', kind: 'danger' },
      { label: '关闭', value: null, kind: 'ghost' }
    ]);
    if (act === 'del') {
      cur.labels = cur.labels.filter(function (x) { return x.id !== l.id; });
      await save(); drawOverlays(); WF.toast('已删除标签');
    } else if (act === 'edit') {
      const res = await WF.openFormModal({
        title: '编辑标签',
        fields: [{ name: 'text', label: '文字', value: l.text, required: true },
                 { name: 'color', label: '颜色', type: 'color', value: l.color },
                 { name: 'size', label: '字号', type: 'number', value: l.size || 20 }]
      });
      if (!res) return;
      l.text = res.text; l.color = res.color; l.size = res.size || 20;
      await save(); drawOverlays();
    }
  });

  WF.action('map-path-click', async function (el) {
    if (!cur) return;
    const p = (cur.paths || []).find(function (x) { return x.id === el.dataset.id; });
    if (!p) return;
    if (mode === 'erase') {
      cur.paths = cur.paths.filter(function (x) { return x.id !== p.id; });
      await save(); drawOverlays(); WF.toast('已删除路径'); return;
    }
    if (mode !== 'pan') return;
    const act = await WF.actionDialog('🛤 ' + p.name, '<p>顶点 ' + p.points.length + ' · ' + (p.style === 'dashed' ? '虚线' : '实线') + '</p>', [
      { label: '🗑️ 删除', value: 'del', kind: 'danger' },
      { label: '关闭', value: null, kind: 'ghost' }
    ]);
    if (act === 'del') {
      cur.paths = cur.paths.filter(function (x) { return x.id !== p.id; });
      await save(); drawOverlays(); WF.toast('已删除路径');
    }
  });

  WF.action('map-region-click', async function (el) {
    if (!cur) return;
    const r = cur.regions.find(function (x) { return x.id === el.dataset.id; });
    if (!r) return;
    if (mode === 'erase') {
      cur.regions = cur.regions.filter(function (x) { return x.id !== r.id; });
      await save(); drawOverlays(); WF.toast('已删除区域'); return;
    }
    if (mode !== 'pan') return;
    /* 区域面积：顶点为百分比 → 逻辑坐标（1600×1000 里）鞋带公式 */
    const areaL = (function () {
      const pts = r.points || [];
      if (pts.length < 3) return 0;
      let acc = 0;
      for (let i = 0; i < pts.length; i++) {
        const p1 = pts[i], p2 = pts[(i + 1) % pts.length];
        acc += (p1.x * 16) * (p2.y * 10) - (p2.x * 16) * (p1.y * 10);
      }
      return Math.abs(acc) / 2;
    })();
    const areaTxt = areaL >= 10000 ? WF.t('{0} 万里²', (areaL / 10000).toFixed(1)) : WF.t('{0} 里²', Math.round(areaL));
    const act = await WF.actionDialog('⬡ ' + r.name, '<p class="e-sub">区域 · ' + r.points.length + ' 个顶点 · 面积 ≈ ' + areaTxt + '</p>', [
      { label: '🎯 顶点编辑', value: 'vtx', kind: 'primary' },
      { label: '✏️ 编辑', value: 'edit' },
      { label: '🗑️ 删除', value: 'del', kind: 'danger' },
      { label: '关闭', value: null, kind: 'ghost' }
    ]);
    if (act === 'vtx') {
      editRegionId = (editRegionId === r.id) ? null : r.id;
      drawOverlays();
      WF.toast(editRegionId ? '顶点编辑中：拖拽金色圆点调整边界，按 Esc 或再次点击完成' : '已退出顶点编辑', 'ok');
    } else if (act === 'del') {
      cur.regions = cur.regions.filter(function (x) { return x.id !== r.id; });
      await save(); drawOverlays(); WF.toast('已删除区域');
    } else if (act === 'edit') {
      const res = await WF.openFormModal({
        title: '编辑区域',
        fields: [{ name: 'name', label: '名称', value: r.name, required: true },
                 { name: 'color', label: '颜色', type: 'color', value: r.color }]
      });
      if (!res) return;
      r.name = res.name; r.color = res.color;
      await save(); drawOverlays();
    }
  });

  /* O-268 全屏动作 */
  WF.action('map-fs', function () {
    const v2 = vp();
    if (!v2) return;
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else v2.requestFullscreen();
    } catch (eFS) { WF.toast('当前环境不支持全屏', 'warn'); }
  });
  document.addEventListener('fullscreenchange', function () {
    setTimeout(function () { try { apply(); fit(); } catch (e) { /* 忽略 */ } }, 150);
  });

  /* O-269 小地图点击/拖拽导航 */
  (function () {
    let dragging = false;
    function nav(e2) {
      if (!cur || !baseW) return;
      const mm = document.getElementById('map-minimap');
      const img2 = mm && mm.querySelector('img');
      if (!mm || !img2) return;
      const r2 = img2.getBoundingClientRect();
      if (!r2.width) return;
      const rx = Math.min(1, Math.max(0, (e2.clientX - r2.left) / r2.width));
      const ry = Math.min(1, Math.max(0, (e2.clientY - r2.top) / r2.height));
      const wx = rx * baseW, wy = ry * baseH;
      const v2 = vp();
      if (!v2) return;
      const rr = v2.getBoundingClientRect();
      panX = rr.width / 2 - wx * zoom;
      panY = rr.height / 2 - wy * zoom;
      apply();
    }
    document.addEventListener('pointerdown', function (e2) {
      if (e2.target.closest && e2.target.closest('#map-minimap')) { dragging = true; e2.preventDefault(); nav(e2); }
    }, true);
    document.addEventListener('pointermove', function (e2) {
      if (dragging && e2.target.closest && e2.target.closest('#map-minimap')) nav(e2);
    }, true);
    document.addEventListener('pointerup', function () { dragging = false; }, true);
  })();

  /* O-130 空闲预热标记关联条目索引（首次点击标记零等待） */
  (window.requestIdleCallback ? requestIdleCallback : function (f) { setTimeout(f, 1500); })(function () {
    try { WF.db.all('entryIndex').then(function (idx) { idx.forEach(function (r2) { if (!entryCache[r2.id]) entryCache[r2.id] = { type: r2.type, name: r2.name }; }); }); } catch (e) { /* 忽略 */ }
  });

  /* O-76 窗口尺寸变化：刷新比例尺/小地图/HD 适配 */
  let rszTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(rszTimer);
    rszTimer = setTimeout(function () {
      if (!cur) return;
      try { updateScalebar(); updateMinimap(); applyHD(); } catch (e) { /* 忽略 */ }
    }, 200);
  });

  /* O-48 双击标记打开关联条目 / O-49 右键快速切标记模式 */
  document.addEventListener('dblclick', function (e2) {
    const mk = e2.target.closest && e2.target.closest('.marker');
    if (mk && cur && mk.dataset.id) {
      const m2 = cur.markers.find(function (x) { return x.id === mk.dataset.id; });
      if (m2 && m2.entryId && WF.wiki && WF.wiki.openEntry) { e2.preventDefault(); WF.wiki.openEntry(m2.entryId); }
    }
  });
  document.addEventListener('contextmenu', function (e2) {
    const v2 = e2.target.closest && e2.target.closest('.map-viewport');
    if (!v2 || mode !== 'pan') return;
    e2.preventDefault();
    const mb = document.querySelector('[data-action="map-mode"][data-mode="marker"]');
    if (mb) { mb.click(); WF.toast('已切换到标记模式：点击地图放置标记', 'ok'); }
  });

  /* ---------- 指针事件（平移 / 缩放 / 快捷键） ---------- */
  /* 双指捏合缩放（触摸设备）：需 .map-viewport{touch-action:none} 配合 */
  const mapPtrs = new Map();
  let pinchD = 0;
  document.addEventListener('pointerdown', function (e) {
    const v = e.target.closest('.map-viewport');
    if (!v || !cur || e.target.closest('.map-ui') || e.button !== 0 || profilePick || mapPanel === '3d') return;
    if (mapPanel === 'draw') {
      if (drawStroke) return;
      if ((cur.strokes || []).length >= 500) { WF.toast('已达到 500 笔，请撤销或清理一个图层后继续', 'warn'); return; }
      const p = evtPct(e); if (!p) return;
      const rect = imgEl().getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
      drawStroke = { pointer: e.pointerId, color: document.getElementById('map-draw-color').value,
        width: +document.getElementById('map-draw-width').value, alpha: document.getElementById('map-draw-alpha').value / 100,
        erase: document.getElementById('map-draw-erase').checked, layer: drawLayer(), points: [[p.x, p.y]] };
      v.setPointerCapture(e.pointerId); renderMapLayer(); return;
    }
    if (mode === 'pan') mapPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mapPtrs.size >= 2) {
      const pts = Array.from(mapPtrs.values());
      pinchD = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      panning = false; markerDrag = null;
      return;
    }
    const labelEl = e.target.closest('.m-label');
    if (labelEl && mode === 'pan') {
      const label = (cur.labels || []).find(function (x) { return x.id === labelEl.dataset.id; });
      if (label) {
        labelDrag = { id: label.id, el: labelEl, label: label, startX: e.clientX, startY: e.clientY, moved: false };
        labelEl.style.cursor = 'grabbing';
        e.preventDefault();
        return;
      }
    }
    const mkEl = e.target.closest('.marker');
    if (mkEl && mode === 'pan') {
      /* 标记拖拽：平移模式下按住标记直接拖动重定位 */
      const mid = mkEl.dataset.id;
      const mk = cur.markers.find(function (m) { return m.id === mid; });
      if (mk) {
        markerDrag = { id: mid, el: mkEl, marker: mk, startX: e.clientX, startY: e.clientY, moved: false };
        mkEl.style.cursor = 'grabbing';
        return;
      }
    }
    const stEl = e.target.closest('.map-stamp');
    if (stEl && mode === 'pan') {
      /* 图章拖拽：与标记同样的拖拽手感 */
      const st = (cur.stamps || []).find(function (s) { return s.id === stEl.dataset.id; });
      if (st) {
        stampDrag = { id: st.id, el: stEl, stamp: st, startX: e.clientX, startY: e.clientY, moved: false };
        e.preventDefault();
        return;
      }
    }
    if (mode === 'pan') {
      panning = true;
      panStart = { x: e.clientX - panX, y: e.clientY - panY };
    }
  });
  document.addEventListener('pointermove', function (e) {
    if (drawStroke) {
      if (drawStroke.pointer !== e.pointerId) return;
      const p = evtPct(e), points = drawStroke.points, last = points[points.length - 1];
      if (p && points.length < 1000 && Math.hypot(p.x - last[0], p.y - last[1]) > .16) {
        points.push([+p.x.toFixed(3), +p.y.toFixed(3)]);
        if (!drawFrame) drawFrame = requestAnimationFrame(function () { drawFrame = 0; renderMapLayer(); });
      }
      return;
    }
    if (mapPtrs.has(e.pointerId)) mapPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mapPtrs.size >= 2 && pinchD) {
      const pts = Array.from(mapPtrs.values());
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const v = document.querySelector('.map-viewport');
      if (v) {
        const r = v.getBoundingClientRect();
        zoomAt((pts[0].x + pts[1].x) / 2 - r.left, (pts[0].y + pts[1].y) / 2 - r.top, d / pinchD);
      }
      pinchD = d;
      return;
    }
    if (labelDrag) {
      const pct = evtPct(e);
      if (pct) {
        if (!labelDrag.moved && Math.hypot(e.clientX - labelDrag.startX, e.clientY - labelDrag.startY) > 5) labelDrag.moved = true;
        if (labelDrag.moved) {
          labelDrag.el.style.left = pct.x + '%';
          labelDrag.el.style.top = pct.y + '%';
          labelDrag.pct = pct;
        }
      }
      return;
    }
    if (markerDrag) {
      const v = document.querySelector('.map-viewport');
      if (!v) return;
      const pct = evtPct(e);
      if (pct) {
        if (!markerDrag.moved && Math.hypot(e.clientX - markerDrag.startX, e.clientY - markerDrag.startY) > 5) markerDrag.moved = true;
        if (markerDrag.moved) {
          markerDrag.el.style.left = pct.x + '%';
          markerDrag.el.style.top = pct.y + '%';
          markerDrag.pct = pct;
        }
      }
      return;
    }
    if (stampDrag) {
      const pct = evtPct(e);
      if (pct) {
        if (!stampDrag.moved && Math.hypot(e.clientX - stampDrag.startX, e.clientY - stampDrag.startY) > 5) stampDrag.moved = true;
        if (stampDrag.moved) {
          stampDrag.el.style.left = pct.x + '%';
          stampDrag.el.style.top = pct.y + '%';
          stampDrag.pct = pct;
        }
      }
      return;
    }
    if (!panning) return;
    panX = e.clientX - panStart.x;
    panY = e.clientY - panStart.y;
    apply();
  });
  /* ---------- 区域顶点编辑 ---------- */
  let editRegionId = null, vertexDrag = null;
  document.addEventListener('pointerdown', function (e) {
    const vtx = e.target.closest && e.target.closest('.region-vtx');
    if (!vtx || !cur) return;
    e.preventDefault();
    vertexDrag = { rId: vtx.dataset.r, pi: Number(vtx.dataset.i), moved: false };
    if (e.target.setPointerCapture) { try { e.target.setPointerCapture(e.pointerId); } catch (err) {} }
  });
  document.addEventListener('pointermove', function (e) {
    if (!vertexDrag || !cur) return;
    const region = cur.regions.find(function (r) { return r.id === vertexDrag.rId; });
    if (!region || !region.points[vertexDrag.pi]) return;
    const pct = evtPct(e);
    if (!pct) return;
    vertexDrag.moved = true;
    region.points[vertexDrag.pi][0] = Math.max(0, Math.min(100, pct.x));
    region.points[vertexDrag.pi][1] = Math.max(0, Math.min(100, pct.y));
    drawOverlays();
  });
  document.addEventListener('pointerup', function () {
    if (vertexDrag) {
      if (vertexDrag.moved) { save(); }
      vertexDrag = null;
    }
  });

  document.addEventListener('pointerup', function (e) {
    if (drawStroke) {
      if (drawStroke.pointer !== e.pointerId) return;
      const finished = drawStroke;
      const stroke = { color: finished.color, width: finished.width, alpha: finished.alpha, erase: finished.erase, layer: finished.layer, points: finished.points };
      cur.strokes = (cur.strokes || []).concat(stroke);
      drawStroke = null; renderMapLayer(); save().catch(function () { WF.toast('手绘保存失败', 'warn'); }); return;
    }
    if (mapPtrs.size) { mapPtrs.delete(e.pointerId); if (mapPtrs.size < 2) pinchD = 0; }
    if (labelDrag) {
      if (labelDrag.moved && labelDrag.pct) {
        labelDrag.label.x = labelDrag.pct.x;
        labelDrag.label.y = labelDrag.pct.y;
        movedLabelId = labelDrag.id; movedLabelAt = Date.now();
        save().catch(function () { WF.toast('标签位置保存失败', 'warn'); });
      }
      if (labelDrag.el) labelDrag.el.style.cursor = '';
      labelDrag = null;
      return;
    }
    if (markerDrag) {
      if (markerDrag.moved && markerDrag.pct) {
        markerDrag.marker.x = markerDrag.pct.x;
        markerDrag.marker.y = markerDrag.pct.y;
        save();
        drawOverlays();
      }
      if (markerDrag.el) markerDrag.el.style.cursor = '';
      markerDrag = null;
      return;
    }
    if (stampDrag) {
      if (stampDrag.moved && stampDrag.pct) {
        stampDrag.stamp.x = stampDrag.pct.x;
        stampDrag.stamp.y = stampDrag.pct.y;
        movedStampId = stampDrag.id; movedStampAt = Date.now();
        save();
        drawOverlays();
      }
      stampDrag = null;
      return;
    }
    panning = false;
  });
  document.addEventListener('pointercancel', function (e) {
    if (drawStroke && drawStroke.pointer === e.pointerId) { drawStroke = null; renderMapLayer(); }
    if (mapPtrs.size) { mapPtrs.delete(e.pointerId); if (mapPtrs.size < 2) pinchD = 0; }
    panning = false;
  });
  document.addEventListener('wheel', function (e) {
    const v = e.target.closest && e.target.closest('.map-viewport');
    if (!v || !cur || e.target.closest('.map-ui')) return;
    e.preventDefault();
    const r = v.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, { passive: false });
  document.addEventListener('dblclick', function (e) {
    const v = e.target.closest && e.target.closest('.map-viewport');
    if (v && cur && mode === 'pan') fit();
  });
  document.addEventListener('keydown', function (e) {
    if (!cur || !vp()) return;
    const tag = (e.target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape' && profilePick) { profilePick = null; refreshHint(); drawOverlays(); }
    if (e.key === 'Escape' && drawing) { drawing = null; drawOverlays(); }
    if (e.key === 'Escape' && pathDrawing) { pathDrawing = null; drawOverlays(); }
    if (e.key === 'Escape' && rulerPts.length) { rulerPts = []; drawOverlays(); }
    if (e.key === 'Escape' && editRegionId) { editRegionId = null; drawOverlays(); WF.toast('已退出顶点编辑'); }
    if (e.key === 'Escape' && poiOpen) hidePoi();
    if (e.key === 'Enter' && drawing) finishRegion();
    if (e.key === 'Enter' && pathDrawing) { WF.actions['map-finish-path'](); }
  });

  const mapMain = document.getElementById('view-map');
  if (mapMain) new MutationObserver(function () {
    if (!mapMain.classList.contains('active')) { closeTerrainView(); drawStroke = null; profilePick = null; }
  }).observe(mapMain, { attributes: true, attributeFilter: ['class'] });
  return { render: render };
})();
