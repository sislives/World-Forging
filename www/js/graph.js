/* ============ 世界锻造 · 关系图谱（力导向布局 + 缩放平移 + 多图谱视图） ============ */
WF.graph = (function () {

  function wid() { return WF.app.worldId; }
  let nodeIdx = null;   /* O-120 节点 id → 节点 索引（render 时重建） */
  const _colorCache = {};
  function typeColor(t) {
    /* O-74 颜色记忆化：paint 每帧数百次查询 → Map 直取 */
    if (_colorCache[t]) return _colorCache[t];
    const v = WF.typeColor ? WF.typeColor(t) : (WF.TYPES[t] || WF.TYPES['其他']).color;
    _colorCache[t] = v;
    return v;
  }
  function typeIcon(t) { return WF.typeIcon ? WF.typeIcon(t) : (WF.TYPES[t] || WF.TYPES['其他']).icon; }

  let nodes = [], edges = [], svg = null;
  let useCanvas = false, cvEl = null;   /* Canvas 渲染模式：>600 节点自动启用 */
  /* SVG 拖拽轻量更新：节点 <g> 与边元素句柄缓存 + 邻接表（paint 时重建） */
  let nEls = [], eEls = {}, svgAdj = null;
  const hiddenTypes = new Set();   /* 图例点击隐藏的类型（对比 LegendKeeper 图层筛选） */
  /* 统计缓存：拓扑不变时跳过连通分量 BFS（拖拽/缩放路径每帧免算） */
  let statKey = '', statText = '';
  let pages = [];          /* 人物专属关系图页面栈：[{id, depth}] */
  let mode = 'entry';      /* entry=条目图 | faction=阵营视角 | ego=中心视图 */
  let egoId = null, egoDepth = 1;
  let focusId = null;      /* 关系链聚焦 */

  /* 分图视图与缩放状态 */
  let views = [];          /* 自定义分图：{id,name,types[],tags[],centerId,depth} */
  let curViewKey = 'all';  /* 'all' | 'type:X' | 'view:<id>' */
  let vb = null, autoVB = null, panState = null;
  let justDragged = false;   /* 节点拖拽结束后的短暂标记：抑制误触发点击 */
  var showLabels = true;
  var graphSearch = '';   /* 边标签显示开关 */

  async function loadViews() {
    views = (await WF.db.metaGet('graphViews')) || [];
    if (!Array.isArray(views)) views = [];
    try { showLabels = (await WF.db.metaGet('graphShowLabels')) !== false; } catch (eL2) { /* 忽略 */ }
  }
  function saveViews() { return WF.db.metaSet('graphViews', views); }
  function curView() {
    if (curViewKey.indexOf('view:') === 0) return views.find(function (v) { return v.id === curViewKey.slice(5); }) || null;
    return null;
  }

  /* ---------- 边/节点索引互转 ---------- */
  function edgesWithIds() {
    return edges.map(function (e) {
      return { data: e.data, aId: (nodes[e.a] || {}).id, bId: (nodes[e.b] || {}).id, w: e.w };
    });
  }
  function rebuildFromIds(list) {
    const nidx = {};
    nodes.forEach(function (n, i) { nidx[n.id] = i; });
    edges = list.filter(function (e) { return nidx[e.aId] != null && nidx[e.bId] != null; })
      .map(function (e) { return { data: e.data, a: nidx[e.aId], b: nidx[e.bId], w: e.w }; });
  }

  /* ---------- 子图：中心展开 ---------- */
  function applyEgo(centerId, depth) {
    const asIds = edgesWithIds();
    const adj = {};
    asIds.forEach(function (e) {
      (adj[e.aId] = adj[e.aId] || []).push(e.bId);
      (adj[e.bId] = adj[e.bId] || []).push(e.aId);
    });
    if (!nodes.some(function (n) { return n.id === centerId; })) return;
    const keepSet = {};
    keepSet[centerId] = true;
    let frontier = [centerId];
    for (let d = 0; d < depth; d++) {
      const next = [];
      frontier.forEach(function (id) {
        (adj[id] || []).forEach(function (nb) { if (!keepSet[nb]) { keepSet[nb] = true; next.push(nb); } });
      });
      frontier = next;
    }
    nodes = nodes.filter(function (n) { return keepSet[n.id]; });
    nodes.forEach(function (n) { if (n.id === centerId) n.center = true; });
    rebuildFromIds(asIds);
  }

  /* ---------- 子图：阵营聚合 ---------- */
  function applyFaction(allR) {
    const factions = nodes.filter(function (n) { return n.entry.type === '阵营'; });
    const fidx = {};
    factions.forEach(function (n, i) { fidx[n.id] = i; });
    const agg = {};
    const key = function (x, y) { return x < y ? x + '|' + y : y + '|' + x; };
    allR.forEach(function (x) {
      const fa = fidx[x.fromId], fb = fidx[x.toId];
      if (fa == null || fb == null) return;
      const k = key(x.fromId, x.toId);
      agg[k] = agg[k] || { a: fa, b: fb, labels: [], bridges: 0 };
      if (x.label && agg[k].labels.indexOf(x.label) === -1) agg[k].labels.push(x.label);
    });
    const memberOf = {};
    allR.forEach(function (x) {
      const fIn = fidx[x.fromId] != null, fOut = fidx[x.toId] != null;
      if (fIn === fOut) return;
      const member = fIn ? x.toId : x.fromId;
      const fac = fIn ? x.fromId : x.toId;
      (memberOf[member] = memberOf[member] || []).push(fac);
    });
    Object.keys(memberOf).forEach(function (m) {
      const fs2 = [...new Set(memberOf[m])];
      for (let i = 0; i < fs2.length; i++)
        for (let j = i + 1; j < fs2.length; j++) {
          const k = key(fs2[i], fs2[j]);
          agg[k] = agg[k] || { a: fidx[fs2[i]], b: fidx[fs2[j]], labels: [], bridges: 0 };
          agg[k].bridges++;
        }
    });
    nodes = factions;
    nodes.forEach(function (n) { n.big = true; });
    edges = Object.values(agg).map(function (g2) {
      const labels = g2.labels.slice();
      if (g2.bridges > 0) labels.push('成员纽带 ×' + g2.bridges);
      return { data: { id: 'agg-' + g2.a + '-' + g2.b, label: labels.join(' / ') || '关联' }, a: g2.a, b: g2.b, w: 1 + g2.bridges };
    });
  }

  /* ---------- 子图：分图过滤 ---------- */
  function applyViewFilter() {
    let types = null, tags = null, centerId = null, depth = 1;
    if (curViewKey.indexOf('type:') === 0) types = [curViewKey.slice(5)];
    const vw = curView();
    if (vw) {
      if (vw.types && vw.types.length) types = vw.types;
      if (vw.tags && vw.tags.length) tags = vw.tags;
      centerId = vw.centerId || null;
      depth = vw.depth || 1;
    }
    if (!types && !tags && !centerId) return;
    const asIds = edgesWithIds();
    if (types) nodes = nodes.filter(function (n) { return types.indexOf(n.entry.type) !== -1; });
    if (tags) nodes = nodes.filter(function (n) { return (n.entry.tags || []).some(function (tg) { return tags.indexOf(tg) !== -1; }); });
    rebuildFromIds(asIds);
    if (centerId) applyEgo(centerId, depth);
  }

  /* ---------- 渲染 ---------- */
  async function render() {
    const v = document.getElementById('view-graph');
    if (!wid()) { v.innerHTML = WF.app.noWorldHtml(); return; }
    await loadViews();
    vb = null; autoVB = null;
    /* O-119 并行读取 / O-124 edges 零拷贝 */
    const [_pe, _pr] = await Promise.all([WF.db.peekRaw('entries'), WF.db.peekRaw('edges')]);
    const allE = _pe.filter(function (e) { return e.worldId === wid(); });
    const allR = _pr.filter(function (x) { return x.worldId === wid(); });

    if (!allE.length) {
      const inner = '<div class="empty" style="padding-top:120px"><div class="big">🕸️</div><p>先创建一些条目，再来这里编织关系网。</p>' +
        '<button class="btn primary" data-action="wiki-new" style="align-self:center">＋ 新建条目</button></div>';
      v.innerHTML = '<div class="view-head"><div><h1><span class="he-e">🕸️ </span>关系图谱</h1><div class="sub">拖拽节点 · 点击节点打开条目 · 点击连线编辑</div></div>' +
        '<div class="head-actions"><button class="btn primary" data-action="graph-add-rel">＋ 添加关系</button> ' +
        '<button class="btn" data-action="graph-export" title="导出为 SVG 文件">🖼️ 导出</button>' +
        '<button class="btn" data-action="graph-relayout">🔄 重新布局</button></div></div>' +
        '<div class="graph-wrap">' + inner + '</div>';
      return;
    }

    /* 分图 chips */
    const presentTypes = [];
    allE.forEach(function (e) { if (presentTypes.indexOf(e.type) === -1) presentTypes.push(e.type); });
    let chips = '<button class="chip' + (curViewKey === 'all' ? ' on' : '') + '" data-action="graph-view" data-key="all">🌐 全景</button>';
    presentTypes.forEach(function (tp) {
      chips += '<button class="chip' + (curViewKey === 'type:' + tp ? ' on' : '') + '" data-action="graph-view" data-key="type:' + WF.esc(tp) + '">' + typeIcon(tp) + ' ' + WF.typeLabelHtml(tp) + '</button>';
    });
    views.forEach(function (vw2) {
      chips += '<button class="chip' + (curViewKey === 'view:' + vw2.id ? ' on' : '') + '" data-action="graph-view" data-key="view:' + vw2.id + '">📌 ' + '<span data-wf-skip>' + WF.esc(vw2.name) + '</span></button>';
    });
    chips += '<button class="chip" data-action="graph-new-view">＋ 新图谱</button>';
    const vw = curView();
    const viewOps = vw
      ? '<button class="btn small" data-action="graph-rename-view">✏️ 改名</button>' +
        '<button class="btn small danger" data-action="graph-del-view">🗑️ 删除此图谱</button>'
      : '';

    const page = curPage();
    const subj = page ? allE.find(function (e) { return e.id === page.id; }) : null;
    let barHtml;
    if (page && subj) {
      barHtml = '<div class="graph-pagebar">' +
        '<button class="btn" data-action="graph-back">← 返回' + (pages.length > 1 ? '（第 ' + pages.length + ' 层）' : '') + '</button>' +
        '<span class="graph-pagetitle"><span data-wf-skip>' + typeIcon(subj.type) + ' ' + WF.esc(subj.name) + '</span> 的专属关系图</span>' +
        '<button class="btn small" data-action="graph-page-depth">' + (page.depth === 1 ? '🔭 看二度关系' : (page.depth === 2 ? '🔭🔥 看三度关系' : '🎯 收回一度')) + '</button>' +
        '<button class="btn small" data-action="graph-page-open">📖 打开条目</button>' +
        '</div>';
    } else {
      barHtml = '<div class="chip-row graph-views">' + chips + viewOps + '</div>';
    }

    /* O-267 图例计数源 */
    const _lgc = {};
    allE.forEach(function (e2) { _lgc[e2.type] = (_lgc[e2.type] || 0) + 1; });
    v.innerHTML =
      '<div class="view-head"><div><h1><span class="he-e">🕸️ </span>关系图谱</h1>' +
      '<div class="sub">' + allE.length + ' 个条目 · ' + allR.length + ' 条关系 · 滚轮缩放 / 拖空白平移 / 双击空白复位 · 点人物进入其专属关系图</div></div>' +
      '<div class="head-actions">' +
      '<button class="btn" data-action="graph-zoom-out" title="缩小">🔍−</button>' +
      '<span class="graph-zoom-pct" id="graph-zoom-pct">100%</span>' +
      '<input class="search-box" id="graph-node-search" placeholder="🔍 搜索节点高亮" style="width:170px;margin:0 6px" autocomplete="off">' +
      '<span class="e-sub" style="margin:0 8px" id="graph-stats"></span>' +
      '<button class="btn" data-action="graph-zoom-in" title="放大">🔍＋</button>' +
      '<button class="btn" data-action="graph-fit" title="适应窗口">⛶ 适应</button>' +
      '<button class="btn" data-action="graph-import-links" title="扫描全部条目正文中的 [[双链]]，自动生成关系（已存在的自动跳过）">🔗 从双链导入</button>' +
      '<button class="btn" data-action="graph-ai-rel" title="让 AI 阅读条目正文，为没有关系的条目补全关系（预览后一键入图）">🤝 AI 补全关系</button>' +
      '<button class="btn primary" data-action="graph-add-rel">＋ 添加关系</button>' +
      '<button class="btn" data-action="graph-ego">🎯 中心视图</button>' +
      '<button class="btn" data-action="graph-family">🌳 ' + (mode === 'family' ? '返回力导向图' : '家族树') + '</button>' +
      '<button class="btn" data-action="graph-mode">🏛️ ' + (mode === 'faction' ? '返回条目视角' : '阵营视角') + '</button>' +
      '<button class="btn" data-action="graph-labels">' + (showLabels ? '🏷️ 隐藏标签' : '🏷️ 显示标签') + '</button>' +
      '<button class="btn" data-action="graph-relayout">🔄 重新布局</button>' +
      '<button class="btn" data-action="graph-export" title="导出为 SVG / PNG / 竖版长图">🖼️ 导出</button></div></div>' +
      barHtml +
      '<div class="legend">' + WF.allTypes().map(function (td) {
        return '<span class="lg-item' + (hiddenTypes.has(td.name) ? ' off' : '') + '" data-action="graph-legend-toggle" data-type="' + WF.esc(td.name) + '" title="点击隐藏/显示该类型节点"><span class="dot" style="background:' + td.color + '"></span>' + td.icon + ' ' + WF.typeLabelHtml(td.name) + (_lgc[td.name] ? ' ' + _lgc[td.name] : '') + '</span>';
      }).join('') + '</div>' +
      '<div class="graph-wrap"><svg id="graph-svg" class="graph-svg" preserveAspectRatio="xMidYMid meet"></svg></div>';

    svg = document.getElementById('graph-svg');
    /* 家族树模式：独立渲染器接管画布，不走力导向管线 */
    if (mode === 'family') {
      await renderFamilyTree();
      return;
    }
    const sInp = document.getElementById('graph-node-search');
    if (sInp) {
      if (sInp.value !== (graphSearch || '')) sInp.value = graphSearch || '';
      sInp.oninput = WF.debounce(function () { graphSearch = sInp.value.trim(); paint(); }, 140);
    }
    nodes = allE.map(function (e, i) {
      const a = (i / allE.length) * Math.PI * 2;
      return { id: e.id, entry: e, x: 600 + Math.cos(a) * 260, y: 400 + Math.sin(a) * 200 };
    });
    nodeIdx = null;   /* O-120 拓扑变化后重建 */
    const idx = {};
    nodes.forEach(function (n, i) { idx[n.id] = i; });
    edges = allR.filter(function (x) { return idx[x.fromId] != null && idx[x.toId] != null; })
      .map(function (x) { return { data: x, a: idx[x.fromId], b: idx[x.toId], w: 1 }; });

    if (page && subj) {
      applyEgo(page.id, page.depth);
    } else if (mode === 'ego' && egoId) applyEgo(egoId, egoDepth);
    if (mode === 'faction') {
      applyFaction(allR);
      if (!nodes.length) {
        svg = null;
        document.querySelector('#view-graph .graph-wrap').innerHTML =
          '<div class="empty" style="padding-top:80px"><div class="big">🏛️</div><p>当前世界还没有「阵营」类条目。</p>' +
          '<p class="e-sub">把条目类型设为阵营后，这里会自动汇总阵营之间的关系。</p></div>';
        return;
      }
    }
    applyViewFilter();

    if (!nodes.length) {
      svg = null;
      document.querySelector('#view-graph .graph-wrap').innerHTML =
        '<div class="empty" style="padding-top:80px"><div class="big">🕸️</div><p>这个图谱里还没有节点。</p>' +
        '<p class="e-sub">换个图谱，或调整该图谱的过滤条件。</p></div>';
      return;
    }

    focusId = null;
    bindCanvasGestures(svg);
    paint();   /* 先画初始极坐标散点——大图布局在子线程进行，完成后自动重绘 */
    layout().then(function () { paint(); });
    if (mode === 'faction' && !edges.length) {
      const wrap = document.querySelector('#view-graph .graph-wrap');
      if (wrap) wrap.insertAdjacentHTML('beforebegin',
        '<div class="e-sub" style="margin:4px 0 8px">💡 还没有阵营间的关系。给两个阵营条目直接建立关系，或让同一个成员连接两个阵营（自动显示「成员纽带 ×N」）。</div>');
    }
  }

  /* ---------- 家族树（对标 World Anvil family trees） ----------
     从关系边识别亲属称谓（父子/母女/夫妻/兄妹…），夫妻合并单元，
     按世代分层布局：长辈在上、晚辈在下，叶子居中于子女之上。 */
  const KIN_DOWN = ['父子', '父女', '母子', '母女', '养子', '养女', '继子', '继女'];
  const KIN_UP = ['父亲', '母亲', '爸爸', '妈妈', '养父', '养母', '老爹', '老娘'];
  const KIN_COUPLE = ['夫妻', '配偶', '丈夫', '妻子', '爱人', '道侣'];
  const KIN_SIB = ['兄弟', '姐妹', '兄妹', '姐弟', '哥哥', '弟弟', '姐姐', '妹妹', '孪生'];
  function kinClassOf(label) {
    const s = String(label || '').trim();
    if (!s) return null;
    for (let i = 0; i < KIN_COUPLE.length; i++) if (s.indexOf(KIN_COUPLE[i]) !== -1) return 'couple';
    for (let i = 0; i < KIN_SIB.length; i++) if (s.indexOf(KIN_SIB[i]) !== -1) return 'sib';
    for (let i = 0; i < KIN_DOWN.length; i++) if (s.indexOf(KIN_DOWN[i]) === 0) return 'down';
    for (let i = 0; i < KIN_UP.length; i++) if (s.indexOf(KIN_UP[i]) === 0) return 'up';
    return kinClassOfEn(s);
  }
  /* 英文界面：亲属称谓按英文词识别（son / daughter / father / mother / husband / wife / brother / sister…）。
     「son」是晚辈、「son of」是长辈，方向与中文写法一致：父子 = 由父指向子。 */
  const KIN_EN = {
    down: /\b(?:sons?|daughters?|children|child|stepsons?|stepdaughters?|stepchild(?:ren)?|grandsons?|granddaughters?|adopted (?:son|daughter|child))\b/,
    up: /\b(?:fathers?|mothers?|parents?|dad|mom|mum|stepfathers?|stepmothers?|grandfathers?|grandmothers?|guardians?)\b/,
    couple: /\b(?:husbands?|wifes?|wives|spouses?|married|marriage|consorts?|mates?|wedded)\b/,
    sib: /\b(?:brothers?|sisters?|siblings?|twins?|half[- ](?:brother|sister))\b/
  };
  function kinClassOfEn(label) {
    const s = String(label || '').toLowerCase().replace(/_+/g, ' ');
    const down = KIN_EN.down.test(s), up = KIN_EN.up.test(s);
    if (down || up) {
      const of = /\b(?:of|to)\b/.test(s);
      if (down && !up) return of ? 'up' : 'down';
      if (up && !down) return of ? 'down' : 'up';
      return 'down';
    }
    if (KIN_EN.couple.test(s)) return 'couple';
    if (KIN_EN.sib.test(s)) return 'sib';
    return null;
  }

  async function renderFamilyTree() {
    const [_pe, _pr] = await Promise.all([WF.db.peekRaw('entries'), WF.db.peekRaw('edges')]);
    const people = _pe.filter(function (e) { return e.worldId === wid(); });
    const pidx = {};
    people.forEach(function (p) { pidx[p.id] = p; });
    const parentOf = {}, childOf = {}, coupleOf = {};
    const ensure = function (o, k) { if (!o[k]) o[k] = []; return o[k]; };
    let kinEdges = 0;
    const inTree = {};
    _pr.forEach(function (x) {
      if (x.worldId !== wid()) return;
      const a = pidx[x.fromId], b = pidx[x.toId];
      if (!a || !b || a.id === b.id) return;
      const cls = kinClassOf(x.label);
      if (!cls) return;
      kinEdges++;
      inTree[a.id] = true; inTree[b.id] = true;
      if (cls === 'down') {
        const pa = ensure(parentOf, b.id), ca = ensure(childOf, a.id);
        if (pa.indexOf(a.id) === -1) pa.push(a.id);
        if (ca.indexOf(b.id) === -1) ca.push(b.id);
      } else if (cls === 'up') {
        const pb = ensure(parentOf, a.id), cb = ensure(childOf, b.id);
        if (pb.indexOf(b.id) === -1) pb.push(b.id);
        if (cb.indexOf(a.id) === -1) cb.push(a.id);
      } else if (cls === 'couple') {
        const ua = ensure(coupleOf, a.id), ub = ensure(coupleOf, b.id);
        if (ua.indexOf(b.id) === -1) ua.push(b.id);
        if (ub.indexOf(a.id) === -1) ub.push(a.id);
      }
      /* 兄弟姐妹：仅计入参与网络，世代随共同父母自然对齐 */
    });
    const treeIds = Object.keys(inTree);
    const wrap = document.querySelector('#view-graph .graph-wrap');
    if (!treeIds.length || !kinEdges) {
      if (wrap) wrap.innerHTML = '<div class="empty" style="padding-top:90px;display:flex;flex-direction:column"><div class="big">🌳</div><p>还没有可识别的亲属关系。</p>' +
        '<p class="e-sub">给两个「角色」条目建立关系，描述写「父子 / 母女 / 夫妻 / 兄妹」等称谓，就会自动长成家谱。</p>' +
        '<button class="btn primary" data-action="graph-add-rel" style="align-self:center">＋ 添加关系</button></div>';
      return;
    }
    /* 世代：无父母为 0，否则 max(父母世代)+1；夫妻对齐到较大世代 */
    const gen = {};
    const calcGen = function (id, seen) {
      if (gen[id] != null) return gen[id];
      if (seen[id]) return 0;
      seen[id] = true;
      let g = 0;
      (parentOf[id] || []).forEach(function (pid) {
        if (!inTree[pid]) return;
        g = Math.max(g, calcGen(pid, seen) + 1);
      });
      delete seen[id];
      gen[id] = g;
      return g;
    };
    treeIds.forEach(function (id) { calcGen(id, {}); });
    const spouse = {};
    treeIds.forEach(function (id) {
      (coupleOf[id] || []).forEach(function (sp) {
        if (inTree[sp]) {
          (spouse[id] = spouse[id] || []).push(sp);
          if (gen[id] != null && gen[sp] != null) {
            const g = Math.max(gen[id], gen[sp]);
            gen[id] = g; gen[sp] = g;
          }
        }
      });
    });
    const isPrimary = {};
    treeIds.forEach(function (id) {
      (spouse[id] || []).forEach(function (sp) {
        if (spouse[sp] && spouse[sp].indexOf(id) !== -1 && id < sp) isPrimary[id] = true;
      });
    });
    /* 布局：根 = 无父母的主单元；叶子按序取 x，内部取子女中点；夫妻贴右侧 */
    const pos = {}, placed = {};
    const childrenOf = function (id) { return (childOf[id] || []).filter(function (c) { return inTree[c]; }); };
    const H_SPACING = 190, V_SPACING = 150, NODE_W = 158, NODE_H = 52;
    let leafCursor = 0;
    const layoutPerson = function (id, seen) {
      if (placed[id] || seen[id]) return;
      seen[id] = true;
      const sp = (spouse[id] || []).filter(function (s) { return inTree[s] && s !== id; })[0];
      const kids = [], kidSeen = {};
      childrenOf(id).forEach(function (c) { if (!kidSeen[c]) { kidSeen[c] = 1; kids.push(c); } });
      if (sp) childrenOf(sp).forEach(function (c) { if (!kidSeen[c]) { kidSeen[c] = 1; kids.push(c); } });
      const myGen = Math.max(gen[id], sp ? gen[sp] : gen[id]);
      const kidTargets = kids.filter(function (k) { return gen[k] === myGen + 1; });
      let x;
      if (!kidTargets.length) x = leafCursor++;
      else {
        const seen2 = {};
        kidTargets.forEach(function (k) { layoutPerson(k, seen2); });
        const xs = kidTargets.map(function (k) { return pos[k] ? pos[k].x : null; }).filter(function (v) { return v != null; });
        x = xs.length ? xs.reduce(function (s2, v) { return s2 + v; }, 0) / xs.length : leafCursor++;
      }
      pos[id] = { x: x, y: myGen };
      placed[id] = true;
      if (sp && inTree[sp] && !placed[sp]) { pos[sp] = { x: x + 0.86, y: myGen }; placed[sp] = true; }
    };
    const roots = treeIds.filter(function (id) {
      return (isPrimary[id] || !(spouse[id] || []).length) && !(parentOf[id] || []).some(function (p) { return inTree[p]; });
    });
    const seenTop = {};
    roots.forEach(function (r) { layoutPerson(r, seenTop); });
    treeIds.forEach(function (id) {
      if (!placed[id]) { pos[id] = { x: leafCursor++, y: gen[id] }; placed[id] = true; }
    });
    /* 绘制 */
    const px = function (x) { return x * H_SPACING + 60; };
    const py = function (y) { return y * V_SPACING + 56; };
    let maxX = 0, maxY = 0;
    treeIds.forEach(function (id) { if (pos[id]) { maxX = Math.max(maxX, pos[id].x); maxY = Math.max(maxY, pos[id].y); } });
    const W = (maxX + 1) * H_SPACING + 110, H = (maxY + 1) * V_SPACING + 70;
    let sh = '';
    for (let g2 = 0; g2 <= maxY; g2++) {
      sh += '<text x="12" y="' + (py(g2) + 30) + '" font-size="13" fill="currentColor" opacity=".45">' + WF.esc(WF.t('第 {0} 代', g2 + 1)) + '</text>';
    }
    treeIds.forEach(function (id) {
      const pa = pos[id]; if (!pa) return;
      childrenOf(id).forEach(function (k) {
        const pk = pos[k]; if (!pk) return;
        const x0 = px(pa.x) + NODE_W / 2, y0 = py(pa.y) + NODE_H;
        const x1 = px(pk.x) + NODE_W / 2, y1 = py(pk.y);
        const yMid = (y0 + y1) / 2;
        sh += '<path d="M ' + x0.toFixed(1) + ' ' + y0.toFixed(1) + ' L ' + x0.toFixed(1) + ' ' + yMid.toFixed(1) + ' L ' + x1.toFixed(1) + ' ' + yMid.toFixed(1) + ' L ' + x1.toFixed(1) + ' ' + y1.toFixed(1) + '" fill="none" stroke="#7c6cff" stroke-width="2" opacity=".6"/>';
      });
      (spouse[id] || []).forEach(function (sp) {
        if (id > sp) return;
        const pb = pos[sp]; if (!pb) return;
        sh += '<line x1="' + (px(pa.x) + NODE_W).toFixed(1) + '" y1="' + (py(pa.y) + NODE_H / 2).toFixed(1) + '" x2="' + px(pb.x).toFixed(1) + '" y2="' + (py(pb.y) + NODE_H / 2).toFixed(1) + '" stroke="#e8a53a" stroke-width="3.5"/>';
      });
    });
    treeIds.forEach(function (id) {
      const pa = pos[id]; if (!pa) return;
      const p = pidx[id];
      const color = typeColor(p.type);
      const nm = String(p.name || ''); const nmShort = nm.length > 9 ? nm.slice(0, 8) + '…' : nm;
      sh += '<g class="fam-node" data-action="fam-open" data-id="' + id + '">' +
        '<rect x="' + px(pa.x).toFixed(1) + '" y="' + py(pa.y).toFixed(1) + '" width="' + NODE_W + '" height="' + NODE_H + '" rx="11" fill="rgba(124,108,255,.10)" stroke="' + color + '" stroke-width="2"/>' +
        '<text data-wf-skip x="' + (px(pa.x) + 16).toFixed(1) + '" y="' + (py(pa.y) + 24).toFixed(1) + '" font-size="16">' + typeIcon(p.type) + '</text>' +
        '<text data-wf-skip x="' + (px(pa.x) + 40).toFixed(1) + '" y="' + (py(pa.y) + 24).toFixed(1) + '" font-size="14.5" font-weight="600">' + WF.esc(nmShort) + '</text>' +
        (p.fields && String(p.fields['年龄'] || '').trim() ? '<text data-wf-skip x="' + (px(pa.x) + 40).toFixed(1) + '" y="' + (py(pa.y) + 42).toFixed(1) + '" font-size="11" opacity=".6">' + WF.esc(String(p.fields['年龄']).slice(0, 14)) + '</text>' : '') +
        '</g>';
    });
    svg.setAttribute('viewBox', '0 0 ' + W.toFixed(0) + ' ' + H.toFixed(0));
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    svg.innerHTML = sh;
    WF.toast('🌳 家族树：' + treeIds.length + ' 名成员 · ' + kinEdges + ' 条亲属关系', 'ok');
  }

  WF.action('fam-open', function (el) {
    WF.wiki.openEntry(el.dataset.id);
  });

  WF.action('graph-family', function () {
    mode = mode === 'family' ? 'entry' : 'family';
    egoId = null;
    render();
  });

  /* ---------- 力导向布局 ---------- */
  function layout(randomize) {
    const n = nodes.length;
    if (randomize || !nodes.some(function (nd) { return typeof nd.x === 'number'; })) {
      /* 初始极坐标：连通分量各占一个角向，节点按度数分环（黄金角散布），避免开局扎堆 */
      const adj = {};
      edges.forEach(function (e) {
        (adj[e.a] = adj[e.a] || []).push(e.b);
        (adj[e.b] = adj[e.b] || []).push(e.a);
      });
      const comp = new Array(n).fill(-1);
      let nc = 0;
      for (let s = 0; s < n; s++) {
        if (comp[s] >= 0) continue;
        const bq = [s]; comp[s] = nc;
        for (let qi = 0; qi < bq.length; qi++) {
          (adj[bq[qi]] || []).forEach(function (b2) { if (comp[b2] < 0) { comp[b2] = nc; bq.push(b2); } });
        }
        nc++;
      }
      const deg = new Array(n).fill(0);
      edges.forEach(function (e) { deg[e.a]++; deg[e.b]++; });
      nodes.forEach(function (nd, i) {
        const ring = deg[i] >= 3 ? 0 : (deg[i] >= 1 ? 1 : 2);
        const a2 = i * 2.399963 + comp[i] * 1.05;
        const rr2 = ring === 0 ? 70 : ring === 1 ? 220 : 350;
        nd.x = 600 + Math.cos(a2) * rr2 * (0.78 + Math.random() * 0.4);
        nd.y = 400 + Math.sin(a2) * rr2 * (0.72 + Math.random() * 0.4);
      });
    }
    /* 温度冷却：前期大幅展开、后期精细收敛，布局更整齐 */
    const ITER = n > 300 ? 90 : (n > 150 ? 140 : 220);   /* 节点多时自动降迭代，保证大图不卡 */
    /* 大图布局子线程化：>800 节点时迭代循环迁入 Worker，主线程零阻塞；
       失败/超时自动回退主线程同步路径（下方 else 分支共用）。 */
    if (n > 800 && typeof Worker !== 'undefined') {
      return layoutViaWorker(ITER);
    }
    layoutIterations(ITER);
    return Promise.resolve();
  }

  /* 大图布局子线程：发送快照，回传坐标；失败/超时保持原位置回退 */
  function layoutViaWorker(iter) {
    return new Promise(function (resolve) {
      let wk;
      try { wk = new Worker(WF.workerUrl('js/layout-worker.js')); } catch (e) { resolve(); return; }
      const pts = nodes.map(function (nd) { return [nd.x, nd.y]; });
      const es = edges.map(function (e) { return [e.a, e.b]; });
      const timer = setTimeout(function () { try { wk.terminate(); } catch (e2) {} resolve(); }, 30000);
      wk.onmessage = function (ev) {
        clearTimeout(timer);
        try { wk.terminate(); } catch (e3) {}
        const out = ev.data && ev.data.pts;
        if (out && out.length === nodes.length) {
          nodes.forEach(function (nd, i) { nd.x = out[i][0]; nd.y = out[i][1]; });
        }
        resolve();
      };
      wk.onerror = function () { clearTimeout(timer); try { wk.terminate(); } catch (e4) {} resolve(); };
      wk.postMessage({ pts: pts, edges: es, iter: iter });
    });
  }

  /* 迭代循环（主线程版）：网格斥力 + 弹簧 + 向心 */
  function layoutIterations(ITER) {
    const n = nodes.length;
    const CELL = 320, CELL2 = CELL * CELL;                /* 斥力半径 = 网格尺寸，九邻域覆盖 */
    const useGrid = n > 120;                              /* 小图直接双循环（成本已低），大图走网格 */
    for (let it = 0; it < ITER; it++) {
      /* 温度冷却：前期大幅展开、后期精细收敛，布局更整齐 */
      const temp = 1 - it / ITER;
      const tK = 0.18 + temp * temp * 2.4;
      if (useGrid) {
        /* 空间网格分桶：斥力只查半径 320 内近邻，O(n²) → O(n·k)，500 节点布局从 ~330ms 降至 <80ms */
        const grid = new Map();
        for (let i = 0; i < n; i++) {
          const gx = Math.floor(nodes[i].x / CELL) + 4096, gy = Math.floor(nodes[i].y / CELL) + 4096;
          const key = gx * 8192 + gy;
          const arr = grid.get(key);
          if (arr) arr.push(i); else grid.set(key, [i]);
        }
        for (let i = 0; i < n; i++) {
          const a = nodes[i];
          const gx = Math.floor(a.x / CELL) + 4096, gy = Math.floor(a.y / CELL) + 4096;
          for (let ox = -1; ox <= 1; ox++) {
            for (let oy = -1; oy <= 1; oy++) {
              const cell = grid.get((gx + ox) * 8192 + (gy + oy));
              if (!cell) continue;
              for (let ci = 0; ci < cell.length; ci++) {
                const j = cell[ci];
                if (j <= i) continue;   /* 每对只处理一次 */
                const b = nodes[j];
                let dx = a.x - b.x, dy = a.y - b.y;
                let d2 = dx * dx + dy * dy;
                if (d2 >= CELL2) continue;   /* 半径外：免 sqrt 免算力 */
                if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
                const d = Math.sqrt(d2);
                const f = Math.min((320 - d) * 0.028, 8) * tK / d;
                a.x += dx * f; a.y += dy * f;
                b.x -= dx * f; b.y -= dy * f;
              }
            }
          }
        }
      } else {
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const a = nodes[i], b = nodes[j];
            let dx = a.x - b.x, dy = a.y - b.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
            const d = Math.sqrt(d2);
            const f = Math.min((320 - d) * 0.028, 8) * tK / d;
            if (d < 320) {
              a.x += dx * f; a.y += dy * f;
              b.x -= dx * f; b.y -= dy * f;
            }
          }
        }
      }
      edges.forEach(function (e) {
        const a = nodes[e.a], b = nodes[e.b];
        if (!a || !b) return;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
        const f = (d - 150) * 0.02 * tK;
        a.x += dx / d * f; a.y += dy / d * f;
        b.x -= dx / d * f; b.y -= dy / d * f;
      });
      nodes.forEach(function (nd) {
        nd.x += (600 - nd.x) * 0.012;
        nd.y += (400 - nd.y) * 0.012;
      });
    }
  }

  function truncate(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; }

  /* ---------- 绘制 ---------- */
  function paint() {
    if (!svg) return;
    /* 搜索高亮：匹配的节点放大+发光，其余变暗 */
    const searchQ = (graphSearch || '').toLowerCase();
    const hasSearch = searchQ.length > 0;
    const matched = {};
    if (hasSearch) {
      nodes.forEach(function (nd) {
        const nm = ((nd.entry.name || '') + ' ' + (nd.entry.aliases || []).join(' ')).toLowerCase();
        const tg = Array.isArray(nd.entry.tags) ? nd.entry.tags.join('|').toLowerCase() : '';
        if (nm.indexOf(searchQ) >= 0 || tg.indexOf(searchQ) >= 0) matched[nd.id] = true;
      });
    }
    /* 更新统计显示（拓扑键缓存：拖拽/缩放每帧直接复用，不重算连通分量 BFS） */
    const statEl = document.getElementById('graph-stats');
    if (statEl) {
      const tkey = nodes.length + '|' + edges.length + '|' + (nodes[0] ? nodes[0].id : '') + '|' + (edges[0] ? edges[0].data.id : '');
      if (tkey !== statKey) {
        statKey = tkey;
        const sadj = {};
        edges.forEach(function (e) {
          if (!nodes[e.a] || !nodes[e.b]) return;
          (sadj[e.a] = sadj[e.a] || []).push(e.b);
          (sadj[e.b] = sadj[e.b] || []).push(e.a);
        });
        const comp = new Array(nodes.length).fill(-1);
        let nc = 0;
        const sizes = [];
        for (let s = 0; s < nodes.length; s++) {
          if (comp[s] >= 0) continue;
          const bq = [s]; comp[s] = nc; let size = 0;
          for (let qi = 0; qi < bq.length; qi++) {
            size++;
            (sadj[bq[qi]] || []).forEach(function (b2) { if (comp[b2] < 0) { comp[b2] = nc; bq.push(b2); } });
          }
          sizes.push(size);
          nc++;
        }
        const isolates = sizes.filter(function (s2) { return s2 === 1; }).length;
        const mainSize = sizes.length ? Math.max.apply(null, sizes) : 0;
        const bits = ['🔗 ' + nodes.length + ' 节点 · ' + edges.length + ' 关系'];
        if (nodes.length > 1) {
          bits.push(nc === 1 ? '全网连通' : nc + ' 个互不连通的群体（最大 ' + mainSize + ' · 孤立 ' + isolates + '）');
        }
        bits.push(nodes.length > 600 ? 'Canvas 模式' : 'SVG 模式');
        /* O-102 类型分布前二 */
        const cnt102 = {};
        nodes.forEach(function (n3) { cnt102[n3.entry.type] = (cnt102[n3.entry.type] || 0) + 1; });
        const top102 = Object.keys(cnt102).sort(function (a3, b3) { return cnt102[b3] - cnt102[a3]; }).slice(0, 2);
        if (top102.length) bits.push('主力：' + top102.map(function (t3) { return WF.t(t3) + '×' + cnt102[t3]; }).join(' / '));
        statText = bits.join(' · ');
      }
      statEl.textContent = statText;
    }
    let minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    nodes.forEach(function (nd) {
      minx = Math.min(minx, nd.x); miny = Math.min(miny, nd.y);
      maxx = Math.max(maxx, nd.x); maxy = Math.max(maxy, nd.y);
    });
    const pad = 90;
    minx -= pad; miny -= pad; maxx += pad; maxy += pad;
    autoVB = { x: minx, y: miny, w: Math.max(maxx - minx, 400), h: Math.max(maxy - miny, 300) };
    if (!vb) vb = { x: autoVB.x, y: autoVB.y, w: autoVB.w, h: autoVB.h };

    let keep = null;
    if (focusId && mode !== 'ego') {
      keep = {};
      edges.forEach(function (e) {
        const aId = nodes[e.a] && nodes[e.a].id, bId = nodes[e.b] && nodes[e.b].id;
        if (aId === focusId || bId === focusId) { keep[aId] = true; keep[bId] = true; }
      });
      keep[focusId] = true;
    }

    nodes.forEach(function (n) { n.deg = 0; });
    edges.forEach(function (e) {
      if (nodes[e.a]) nodes[e.a].deg = (nodes[e.a].deg || 0) + 1;
      if (nodes[e.b]) nodes[e.b].deg = (nodes[e.b].deg || 0) + 1;
    });
    nodes.forEach(function (n) { n.rad = (n.big ? 26 : 17) + Math.min(n.deg || 0, 6) * 1.6; });

    /* Canvas 模式：>600 节点自动启用（SVG 每节点 ~5 个 DOM 元素，千级节点会拖垮渲染） */
    useCanvas = nodes.length > 600;
    if (useCanvas) { paintCanvas(keep, matched, hasSearch); return; }
    /* 切回 SVG 模式（过滤后节点变少）时隐藏 Canvas */
    if (cvEl) cvEl.style.display = 'none';
    if (svg) svg.style.display = '';

    let sh = '';
    eEls = {}; svgAdj = {};
    edges.forEach(function (e, ei) {
      const a = nodes[e.a], b = nodes[e.b];
      if (!a || !b) return;
      (svgAdj[e.a] = svgAdj[e.a] || []).push(ei);
      (svgAdj[e.b] = svgAdj[e.b] || []).push(ei);
      const dim = (keep && !(keep[a.id] && keep[b.id])) || (hasSearch && !matched[a.id] && !matched[b.id]) ||
        (hiddenTypes.size && (hiddenTypes.has(a.entry.type) || hiddenTypes.has(b.entry.type)));
      const lw = 2 + (e.w ? (e.w - 1) * 1.6 : 0);
      const op = dim ? ' opacity=".08"' : '';
      const gm = edgeGeom(ei);
      sh += '<path class="gedge" data-ei="' + ei + '"' + op + ' stroke-width="' + lw + '" d="' + gm.dpath + '" fill="none"/>' +
        '<polygon class="gedge-arrow" data-ei="' + ei + '"' + op + ' points="' + gm.arrow + '"/>' +
        '<path class="gedge-hit" data-ei="' + ei + '" data-action="graph-edge-click" data-id="' + e.data.id + '" d="' + gm.dpath + '" fill="none"/>' +
        '<text class="gedge-label" data-wf-skip data-ei="' + ei + '"' + (showLabels ? op : ' display="none"') + ' x="' + gm.lx + '" y="' + gm.ly + '">' + WF.esc(truncate(e.data.label, 14)) + '</text>';
    });
    nodes.forEach(function (nd, i) {
      const c = typeColor(nd.entry.type);
      const isFocus = focusId === nd.id || nd.center;
      const isHit = !!matched[nd.id];
      const dim = (keep && !keep[nd.id]) || (hasSearch && !isHit) || hiddenTypes.has(nd.entry.type);
      const R = nd.rad || (nd.big ? 26 : 19);
      /* 节点用 transform 定位（子元素归零）：拖拽时改 1 个属性即完成移动，
         无需触碰圆/图标/标签的绝对坐标 */
      const halo = isFocus ? '<circle r="' + (R + 9) + '" fill="none" stroke="' + c + '" stroke-width="3" opacity=".85"/>' :
        (isHit ? '<circle r="' + (R + 7) + '" fill="none" stroke="#f59e0b" stroke-width="3" opacity=".95"/>' : '');
      const op = dim ? ' opacity=".16"' : '';
      /* 大图性能：>400 节点时名称文字只渲染焦点/搜索命中/收藏节点（SVG 文本是 DOM 大头），
         其余靠 <title> 悬停查看，平移缩放更流畅 */
      const showLabel = nodes.length <= 400 || isFocus || isHit || nd.entry.favorite;
      sh += '<g class="gnode"' + op + ' transform="translate(' + nd.x + ' ' + nd.y + ')" data-idx="' + i + '" data-action="graph-node-click" data-id="' + nd.id + '">' +
        '<title data-wf-skip>' + WF.esc(nd.entry.name + ' · ' + (WF.typeLabel ? WF.typeLabel(nd.entry.type) : nd.entry.type) + (nd.deg ? WF.t(' · {0} 条关系', nd.deg) : '')) + '</title>' +
        halo +
        '<circle r="' + R + '" fill="' + c + '" stroke="' + (isFocus ? '#ffffff' : 'rgba(0,0,0,.35)') + '" stroke-width="' + (isFocus ? 2.5 : 1) + '"/>' +
        '<text y="7" font-size="22">' + (nd.big ? '🏛️' : typeIcon(nd.entry.type)) + '</text>' +
        (showLabel ? '<text data-wf-skip y="' + (R + 20) + '" style="paint-order:stroke;stroke:var(--panel);stroke-width:4px;font-weight:600">' + WF.esc(truncate(nd.entry.name, 10)) + '</text>' : '') +
        '</g>';
    });
    svg.innerHTML = sh;
    /* 元素句柄缓存：拖拽轻量更新只碰这些句柄，不再全量重建 DOM */
    nEls = [];
    svg.querySelectorAll('g.gnode').forEach(function (g) { nEls[Number(g.dataset.idx)] = g; });
    ['gedge', 'gedge-hit', 'gedge-arrow', 'gedge-label'].forEach(function (cls) {
      svg.querySelectorAll('.' + cls + '[data-ei]').forEach(function (el) {
        const ei = Number(el.dataset.ei);
        const row = eEls[ei] = eEls[ei] || {};
        row[cls === 'gedge' ? 'path' : cls === 'gedge-hit' ? 'hit' : cls === 'gedge-arrow' ? 'arrow' : 'label'] = el;
      });
    });
    const oldBar = document.getElementById('graph-node-actions');
    if (oldBar && focusId) { /* 保留，focusId 变化时重建 */ }
    setViewBox();
    updatePct();
  }

  /* ---------- 边几何（paint 与拖拽更新共用同一套曲线/箭头计算） ---------- */
  function edgeGeom(ei) {
    const e = edges[ei]; const a = nodes[e.a], b = nodes[e.b];
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const off = Math.min(Math.max(dist * 0.14, 14), 48) * (ei % 2 ? 1 : -1);
    const cx2 = (a.x + b.x) / 2 - dy / dist * off;
    const cy2 = (a.y + b.y) / 2 + dx / dist * off;
    const dpath = 'M ' + a.x + ' ' + a.y + ' Q ' + cx2 + ' ' + cy2 + ' ' + b.x + ' ' + b.y;
    const tbx = b.x - cx2, tby = b.y - cy2;
    const tl = Math.hypot(tbx, tby) || 1;
    const ux = tbx / tl, uy = tby / tl;
    const Rb = b.rad || 19;
    const tipX = b.x - ux * (Rb + 2), tipY = b.y - uy * (Rb + 2);
    const wx = -uy, wy = ux;
    const arrow = tipX.toFixed(1) + ',' + tipY.toFixed(1) + ' ' +
      (tipX - ux * 9 + wx * 4.5).toFixed(1) + ',' + (tipY - uy * 9 + wy * 4.5).toFixed(1) + ' ' +
      (tipX - ux * 9 - wx * 4.5).toFixed(1) + ',' + (tipY - uy * 9 - wy * 4.5).toFixed(1);
    const lx = (a.x + 2 * cx2 + b.x) / 4, ly = (a.y + 2 * cy2 + b.y) / 4;
    return { dpath: dpath, arrow: arrow, lx: lx.toFixed(1), ly: (ly - 6).toFixed(1) };
  }

  /* 拖拽节点时的轻量重绘：1 个 <g> transform + 相邻边 4 项属性（对比旧版全量
     innerHTML 重建，千节点图每帧 DOM 写从 ~5000 次降到 ~10 次） */
  function paintNodeMove(idx) {
    if (useCanvas || !svg) return;
    const nd = nodes[idx];
    if (!nd) return;
    const g = nEls[idx];
    if (g) g.setAttribute('transform', 'translate(' + nd.x + ' ' + nd.y + ')');
    const list = svgAdj && svgAdj[idx];
    if (!list) return;
    for (let k = 0; k < list.length; k++) updateEdgeDom(list[k]);
  }
  function updateEdgeDom(ei) {
    const row = eEls[ei]; if (!row) return;
    const gm = edgeGeom(ei); if (!gm) return;
    if (row.path) row.path.setAttribute('d', gm.dpath);
    if (row.hit) row.hit.setAttribute('d', gm.dpath);
    if (row.arrow) row.arrow.setAttribute('points', gm.arrow);
    if (row.label) { row.label.setAttribute('x', gm.lx); row.label.setAttribute('y', gm.ly); }
  }

  /* ---------- Canvas 渲染（>600 节点）：同一套布局/高亮逻辑，DOM 换成位图 ----------
     交互：点击=最近节点命中、拖拽=移动节点、滚轮/拖空白=平移缩放（vb 复用）。 */
  let lastPaint = { keep: null, matched: null, hasSearch: false };
  function paintCanvas(keep, matched, hasSearch) {
    lastPaint = { keep: keep, matched: matched, hasSearch: hasSearch };
    if (!svg) return;
    const wrap = svg.parentElement;
    if (!wrap) return;
    /* 重渲染后旧 canvas 已脱离 DOM：重建并重新绑手势 */
    if (!cvEl || !cvEl.isConnected) {
      cvEl = document.createElement('canvas');
      cvEl.id = 'graph-canvas';
      cvEl.className = 'graph-svg';
      wrap.insertBefore(cvEl, svg);
      bindCanvasGestures(cvEl);
    }
    svg.style.display = 'none';
    cvEl.style.display = 'block';
    const v = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cvEl.width !== Math.round(v.width * dpr) || cvEl.height !== Math.round(v.height * dpr)) {
      cvEl.width = Math.max(1, Math.round(v.width * dpr));
      cvEl.height = Math.max(1, Math.round(v.height * dpr));
      cvEl.style.width = v.width + 'px';
      cvEl.style.height = v.height + 'px';
    }
    const g = cvEl.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, v.width, v.height);
    const bodyBg = getComputedStyle(document.body).getPropertyValue('--panel').trim() || '#ffffff';
    const labelColor = getComputedStyle(document.body).getPropertyValue('--text').trim() || '#222';
    g.fillStyle = bodyBg;
    g.fillRect(0, 0, v.width, v.height);
    if (!vb) return;
    const sx = function (x) { return (x - vb.x) / vb.w * v.width; };
    const sy = function (y) { return (y - vb.y) / vb.h * v.height; };
    /* 边（含箭头）。视口剔除：双端皆在视口外（含余量）时跳过绘制 */
    const mX = vb.w * 0.15, mY = vb.h * 0.15;
    const vx0 = vb.x - mX, vx1 = vb.x + vb.w + mX, vy0 = vb.y - mY, vy1 = vb.y + vb.h + mY;
    const inView = function (nd) { return nd.x >= vx0 && nd.x <= vx1 && nd.y >= vy0 && nd.y <= vy1; };
    edges.forEach(function (e, ei) {
      const a = nodes[e.a], b = nodes[e.b];
      if (!a || !b) return;
      if (!inView(a) && !inView(b)) return;
      const dim = (keep && !(keep[a.id] && keep[b.id])) || (hasSearch && !matched[a.id] && !matched[b.id]) ||
        (hiddenTypes.size && (hiddenTypes.has(a.entry.type) || hiddenTypes.has(b.entry.type)));
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy) || 1;
      const off = Math.min(Math.max(dist * 0.14, 14), 48) * (ei % 2 ? 1 : -1);
      const cx2 = (a.x + b.x) / 2 - dy / dist * off;
      const cy2 = (a.y + b.y) / 2 + dx / dist * off;
      g.strokeStyle = dim ? 'rgba(130,130,150,0.10)' : 'rgba(124,108,255,0.5)';
      g.lineWidth = Math.max(1, 2 * v.width / vb.w);
      g.beginPath();
      g.moveTo(sx(a.x), sy(a.y));
      g.quadraticCurveTo(sx(cx2), sy(cy2), sx(b.x), sy(b.y));
      g.stroke();
      /* 箭头 */
      const tbx = b.x - cx2, tby = b.y - cy2;
      const tl = Math.hypot(tbx, tby) || 1;
      const ux = tbx / tl, uy = tby / tl;
      const Rb = b.rad || 19;
      const tipX = sx(b.x - ux * (Rb + 2)), tipY = sy(b.y - uy * (Rb + 2));
      const wx = -uy, wy = ux;
      const asz = 9 * v.width / vb.w;
      g.fillStyle = dim ? 'rgba(130,130,150,0.10)' : 'rgba(124,108,255,0.65)';
      g.beginPath();
      g.moveTo(tipX, tipY);
      g.lineTo(tipX - ux * asz + wx * asz * 0.5, tipY - uy * asz + wy * asz * 0.5);
      g.lineTo(tipX - ux * asz - wx * asz * 0.5, tipY - uy * asz - wy * asz * 0.5);
      g.closePath();
      g.fill();
    });
    /* 节点。视口剔除：视口外且非焦点/搜索命中的节点跳过（万级 LOD）
       O-75 大半径节点先画，小节点覆盖其上（重叠时层级更自然） */
    const drawOrder = nodes.map(function (n2, i2) { return i2; }).sort(function (a2, b2) { return (nodes[b2].rad || 0) - (nodes[a2].rad || 0); });
    drawOrder.forEach(function (ni2) {
      const nd = nodes[ni2];
      const c = typeColor(nd.entry.type);
      const isFocus = focusId === nd.id || nd.center;
      const isHit = !!matched[nd.id];
      const dim = (keep && !keep[nd.id]) || (hasSearch && !isHit) || hiddenTypes.has(nd.entry.type);
      if (!isFocus && !isHit && !inView(nd)) return;
      const R = (nd.rad || (nd.big ? 26 : 19)) * v.width / vb.w;
      const X = sx(nd.x), Y = sy(nd.y);
      g.globalAlpha = dim ? 0.16 : 1;
      if (isFocus || isHit) {
        g.beginPath();
        g.arc(X, Y, R + (isFocus ? 9 : 7), 0, 7);
        g.strokeStyle = isFocus ? c : '#f59e0b';
        g.lineWidth = 3;
        g.stroke();
      }
      g.beginPath();
      g.arc(X, Y, R, 0, 7);
      g.fillStyle = c;
      g.fill();
      g.lineWidth = isFocus ? 2.5 : 1;
      g.strokeStyle = isFocus ? '#ffffff' : 'rgba(0,0,0,.35)';
      g.stroke();
      g.font = '22px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(nd.big ? '🏛️' : typeIcon(nd.entry.type), X, Y);
      const showLabel = nodes.length <= 400 || isFocus || isHit || nd.entry.favorite;
      if (showLabel) {
        g.font = '600 13px "Microsoft YaHei", sans-serif';
        g.fillStyle = labelColor;
        g.fillText(truncate(nd.entry.name, 10), X, Y + R + 13);
      }
      g.globalAlpha = 1;
    });
  }

  function setViewBox() {
    if (svg && vb) svg.setAttribute('viewBox', vb.x + ' ' + vb.y + ' ' + vb.w + ' ' + vb.h);
    if (useCanvas && cvEl) paintCanvas(lastPaint.keep, lastPaint.matched, lastPaint.hasSearch);
  }
  function updatePct() {
    const el = document.getElementById('graph-zoom-pct');
    if (el && vb && autoVB) el.textContent = Math.round(autoVB.w / vb.w * 100) + '%';
  }

  /* ---------- 缩放 / 平移 ---------- */
  function zoomAt(cx, cy, f) {
    if (!vb || !autoVB) return;
    const nw = WF.clamp(vb.w * f, autoVB.w * 0.06, autoVB.w * 6);
    const rf = nw / vb.w;
    vb.x = cx - (cx - vb.x) * rf;
    vb.y = cy - (cy - vb.y) * rf;
    vb.w = nw;
    vb.h = vb.h * rf;
    setViewBox();
    updatePct();
  }
  function zoomCenter(f) {
    if (!vb) return;
    zoomAt(vb.x + vb.w / 2, vb.y + vb.h / 2, f);
  }

  function bindCanvasGestures(surface) {
    const el = surface || svg;
    if (!el || el.dataset.gesturesBound) return;
    el.dataset.gesturesBound = '1';
    let nodeDrag = null;   /* { idx, lastX, lastY, moved } 节点拖拽 */
    let dragRaf = 0;
    /* 双指捏合缩放（触摸设备）：pointer 事件无法阻止页面滚动，配合 CSS touch-action:none 生效 */
    const ptrs = new Map();
    let pinchD = 0;
    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      const p = svgPoint(e);
      zoomAt(p.x, p.y, e.deltaY < 0 ? 0.86 : 1.16);
    }, { passive: false });
    el.addEventListener('pointerdown', function (e) {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size >= 2) {
        /* 第二根手指落下 → 进入捏合，终止一切单指手势 */
        const pts = Array.from(ptrs.values());
        pinchD = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        nodeDrag = null; panState = null;
        if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
        return;
      }
      const gn = e.target.closest && e.target.closest('.gnode');
      if (gn) {
        /* 节点拖拽：移动超过阈值才算拖，否则保留点击行为 */
        nodeDrag = { idx: Number(gn.dataset.idx), sx: e.clientX, sy: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
        if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
        return;
      }
      if (useCanvas && el === cvEl) {
        /* Canvas：命中节点 = 拖拽；否则平移 */
        const idx = canvasHit(e);
        if (idx >= 0) {
          nodeDrag = { idx: idx, sx: e.clientX, sy: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
          if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
          return;
        }
        if (vb) panState = { sx: e.clientX, sy: e.clientY, vx: vb.x, vy: vb.y };
        if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
        return;
      }
      if (e.target.closest && e.target.closest('.gedge-hit')) return;
      panState = { sx: e.clientX, sy: e.clientY, vx: vb.x, vy: vb.y };
      if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) {} }
    });
    el.addEventListener('pointermove', function (e) {
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size >= 2 && pinchD) {
        const pts = Array.from(ptrs.values());
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        const p1 = svgPoint({ clientX: pts[0].x, clientY: pts[0].y });
        const p2 = svgPoint({ clientX: pts[1].x, clientY: pts[1].y });
        zoomAt((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, d / pinchD);
        pinchD = d;
        return;
      }
      if (nodeDrag) {
        if (!nodeDrag.moved && Math.abs(e.clientX - nodeDrag.sx) + Math.abs(e.clientY - nodeDrag.sy) > 5) nodeDrag.moved = true;
        if (!nodeDrag.moved) return;
        const nd = nodes[nodeDrag.idx];
        if (!nd) return;
        const dx = e.clientX - nodeDrag.lastX, dy = e.clientY - nodeDrag.lastY;
        if (vb) {
          const rect = el.getBoundingClientRect();
          const scale = vb.w / Math.max(rect.width, 1);
          nd.x += dx * scale; nd.y += dy * scale;
        } else { nd.x += dx; nd.y += dy; }
        nodeDrag.lastX = e.clientX; nodeDrag.lastY = e.clientY;
        /* rAF 节流重绘：SVG 模式只更新被拖节点 + 相邻边（不再全量重建 DOM）；
           Canvas 模式照旧全量重绘位图。松手后 endGesture 仍做一次完整 paint 校准包围盒 */
        if (!dragRaf) {
          const di = nodeDrag.idx;
          dragRaf = requestAnimationFrame(function () { dragRaf = 0; if (useCanvas) paint(); else paintNodeMove(di); });
        }
        return;
      }
      if (!panState || !vb) return;
      const rect = el.getBoundingClientRect();
      const scale = vb.w / Math.max(rect.width, 1);
      vb.x = panState.vx - (e.clientX - panState.sx) * scale;
      vb.y = panState.vy - (e.clientY - panState.sy) * scale;
      setViewBox();
    });
    const endGesture = function (e) {
      if (e && e.pointerId != null && ptrs.has(e.pointerId)) {
        ptrs.delete(e.pointerId);
        if (ptrs.size < 2) pinchD = 0;
      }
      if (nodeDrag) {
        if (nodeDrag.moved) {
          /* 拖拽后的 click 不再触发节点打开 */
          justDragged = true;
          setTimeout(function () { justDragged = false; }, 350);
          if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
          paint();
        }
        nodeDrag = null;
      }
      panState = null;
    };
    el.addEventListener('pointerup', endGesture);
    el.addEventListener('pointercancel', endGesture);
    el.addEventListener('dblclick', function (e) {
      const gn = e.target.closest && e.target.closest('.gnode');
      if (gn && gn.dataset.id) { justDragged = false; WF.wiki.openEntry(gn.dataset.id); return; }
      vb = null;
      paint();
    });
    /* Canvas：点击 = 最近节点命中 → 复用节点点击动作；悬停改指针 */
    if (el.tagName === 'CANVAS') {
      el.addEventListener('click', function (e) {
        if (justDragged) return;
        const idx = canvasHit(e);
        if (idx >= 0 && nodes[idx]) WF.actions['graph-node-click']({ dataset: { id: nodes[idx].id } });
      });
      el.addEventListener('pointermove', function (e) {
        if (nodeDrag || panState) return;
        el.style.cursor = canvasHit(e) >= 0 ? 'pointer' : 'grab';
      });
    }
  }

  function svgPoint(e) {
    /* Canvas 模式：从 vb 换算；SVG 模式：屏幕 CTM 逆变换 */
    if (useCanvas && cvEl) {
      const rect = cvEl.getBoundingClientRect();
      return {
        x: vb.x + (e.clientX - rect.left) / Math.max(rect.width, 1) * vb.w,
        y: vb.y + (e.clientY - rect.top) / Math.max(rect.height, 1) * vb.h
      };
    }
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  /* Canvas 模式命中：屏幕坐标 → 最近节点索引（阈值 = 节点半径 + 6px） */
  function canvasHit(e) {
    if (!cvEl || !vb) return -1;
    const rect = cvEl.getBoundingClientRect();
    const lx = vb.x + (e.clientX - rect.left) / Math.max(rect.width, 1) * vb.w;
    const ly = vb.y + (e.clientY - rect.top) / Math.max(rect.height, 1) * vb.h;
    let best = -1, bestD = 1e9;
    nodes.forEach(function (nd, i) {
      const d = Math.hypot(nd.x - lx, nd.y - ly);
      const lim = (nd.rad || 19) + 6;
      if (d < lim && d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  /* 节点选中后显示联动操作（跳时间线/跳条目/跳地图） */
  function showNodeActions(id) {
    /* 移除旧的操作面板 */
    const old = document.getElementById('graph-node-actions');
    if (old) old.remove();
    const nd = nodes.find(function (n) { return n.id === id; });
    if (!nd || !nd.entry) return;
    const isChar = nd.entry.type === '角色';
    const isEvent = nd.entry.type === '事件';
    const bar = document.createElement('div');
    bar.id = 'graph-node-actions';
    bar.style.cssText = 'position:absolute;top:8px;left:50%;transform:translateX(-50%);display:flex;gap:6px;z-index:20;background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:6px 12px;box-shadow:0 2px 8px rgba(0,0,0,.2);flex-wrap:wrap;justify-content:center';
    bar.innerHTML = '<b data-wf-skip style="align-self:center;margin-right:4px;font-size:13px">' + typeIcon(nd.entry.type) + ' ' + WF.esc(nd.entry.name) + '</b>' +
      '<button class="btn small" data-action="graph-nav-wiki" data-id="' + id + '">📖 条目</button>' +
      (isChar ? '<button class="btn small" data-action="graph-nav-timeline" data-id="' + id + '">⏳ 时间线</button>' : '') +
      (isEvent ? '<button class="btn small" data-action="graph-nav-timeline" data-id="' + id + '">⏳ 时间线</button>' : '') +
      '<button class="btn small ghost" data-action="graph-nav-close">✕</button>';
    const wrap = svg ? svg.closest('.graph-wrap') : null;
    if (wrap) {
      wrap.style.position = 'relative';
      wrap.appendChild(bar);
    }
  }
  WF.action('graph-nav-wiki', function (el) {
    WF.wiki.openEntry(el.dataset.id);
  });
  WF.action('graph-nav-timeline', function (el) {
    WF.app.show('timeline');
  });
  WF.action('graph-nav-close', function () {
    const bar = document.getElementById('graph-node-actions');
    if (bar) bar.remove();
    focusId = null;
    paint();
  });

  /* ---------- 动作 ---------- */
  function curPage() { return pages.length ? pages[pages.length - 1] : null; }

  WF.action('graph-node-click', async function (el) {
    if (justDragged) return;   /* 拖拽松手后冒泡的 click 不当作点击 */
    const id = el.dataset.id;
    const page = curPage();
    if (page && page.id === id) { WF.wiki.openEntry(id); return; }
    /* O-120 Map 索引替换线性扫描 */
    if (!nodeIdx) nodeIdx = new Map(nodes.map(function (n2, i2) { return [n2.id, n2]; }));
    const nd = nodeIdx.get(id);
    if (nd && nd.entry && nd.entry.type === '角色') {
      pages.push({ id: id, depth: page ? page.depth : 1 });
      focusId = null;
      render();
      return;
    }
    if (focusId !== id) { focusId = id; paint(); return; }
    showNodeActions(id);
    WF.wiki.openEntry(id);
  });

  WF.action('graph-back', function () {
    pages.pop();
    focusId = null;
    render();
  });
  WF.action('graph-page-depth', function () {
    const page = curPage();
    if (!page) return;
    page.depth = page.depth === 1 ? 2 : (page.depth === 2 ? 3 : 1);
    render();
  });
  WF.action('graph-page-open', function () {
    const page = curPage();
    if (page) WF.wiki.openEntry(page.id);
  });

  document.addEventListener('click', function (e) {
    if (!svg || !focusId) return;
    if (e.target === svg || (e.target.closest && e.target.closest('.graph-wrap') && !e.target.closest('.gnode') && !e.target.closest('.gedge-hit') && !e.target.closest('button') && !e.target.closest('dialog'))) {
      focusId = null; paint();
    }
  });

  /* 图例点击：隐藏/显示某类型节点 */
  WF.action('graph-legend-toggle', function (el) {
    const t2 = el.dataset.type;
    if (hiddenTypes.has(t2)) hiddenTypes.delete(t2); else hiddenTypes.add(t2);
    el.classList.toggle('off', hiddenTypes.has(t2));
    paint();
  });

  /* O-164 图谱节点右键菜单 */
  if (svg) svg.addEventListener('contextmenu', function (e2) {
    const gn = e2.target.closest && e2.target.closest('.gnode');
    if (!gn || !gn.dataset.id) return;
    e2.preventDefault();
    const nid = gn.dataset.id;
    (async function () {
      const act2 = await WF.actionDialog('🎯 节点操作', '<p>对该节点执行…</p>', [
        { label: '📖 打开条目', value: 'open', kind: 'primary' },
        { label: '🎯 设为中心视图', value: 'ego' },
        { label: '关闭', value: null, kind: 'ghost' }
      ]);
      if (act2 === 'open') WF.wiki.openEntry(nid);
      else if (act2 === 'ego') { egoId = nid; egoDepth = 2; mode = 'ego'; render(); }
    })();
  });

  WF.action('graph-zoom-in', function () { zoomCenter(0.8); });
  WF.action('graph-zoom-out', function () { zoomCenter(1.25); });
  WF.action('graph-fit', function () { vb = null; paint(); });

  WF.action('graph-labels', function () {
    showLabels = !showLabels;
    try { WF.db.metaSet('graphShowLabels', showLabels); } catch (eL) { /* 忽略 */ }
    render();
  });

  /* 导出图谱为 SVG 文件 */
  WF.action('graph-export', async function () {
    /* Canvas 模式：直接导出位图（SVG 元素是空的） */
    if (useCanvas && cvEl) {
      cvEl.toBlob(function (pngBlob) {
        WF.download(WF.t('关系图谱.png'), pngBlob, 'image/png');
      }, 'image/png');
      return;
    }
    const svgEl = document.querySelector('.graph-svg');
    if (!svgEl) return;
    const res = await WF.actionDialog('🖼️ 导出图谱', '<p>选择导出格式：SVG 矢量无限清晰；PNG 位图兼容性最好；竖版长图适合手机查看与群聊分享。</p>',
      [
        { label: '🖼️ PNG 图片', value: 'png', kind: 'primary' },
        { label: '🔖 SVG 矢量', value: 'svg' },
        { label: '📱 竖版长图', value: 'long' },
        { label: '取消', value: null, kind: 'ghost' }
      ]);
    if (!res) return;
    const clone = svgEl.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.style.background = '#fff';
    const str = new XMLSerializer().serializeToString(clone);
    if (res === 'svg') {
      WF.download(WF.t('关系图谱.svg'), str, 'image/svg+xml');
      return;
    }
    /* PNG：SVG → Image → 2x Canvas → PNG（中文字体由系统渲染，兼容性最好） */
    if (res === 'long') {
      /* 竖版长图（学习织网“一键导出高清关系长图”）：羊皮纸版式 + 标题 + 类型图例 */
      let worldName = '';
      try { const wrec = await WF.db.get('worlds', wid()); worldName = wrec ? wrec.name : ''; } catch (eW) { /* 忽略 */ }
      const svgBlob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = function () {
        const gw = img.width || 1200, gh = img.height || 800;
        const W = 1080, pad = 44;
        const innerW = W - pad * 2;
        const s = Math.min(1, innerW / gw);
        const innerH = Math.round(gh * s);
        const headH = 130, footH = 120;
        const H = Math.min(4200, Math.max(1500, innerH + headH + footH));
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        g.fillStyle = '#f7f3e8'; g.fillRect(0, 0, W, H);
        g.strokeStyle = '#b9a06a'; g.lineWidth = 4; g.strokeRect(14, 14, W - 28, H - 28);
        g.strokeStyle = 'rgba(185,160,106,.45)'; g.lineWidth = 1.5; g.strokeRect(22, 22, W - 44, H - 44);
        g.fillStyle = '#3a2f1d'; g.textAlign = 'center';
        g.font = 'bold 32px serif';
        g.fillText(WF.t('🕸️ {0}关系图谱', worldName ? worldName + ' · ' : ''), W / 2, 68);
        g.font = '15px sans-serif'; g.fillStyle = '#6a5a3a';
        g.fillText(WF.t('{0} 个条目 · {1} 条关系', nodes.length, edges.length), W / 2, 98);
        const gw2 = Math.round(gw * s), gh2 = Math.round(gh * s);
        const gx = Math.round((W - gw2) / 2), gy = headH;
        g.drawImage(img, gx, gy, gw2, gh2);
        /* 类型图例 */
        const counts = {};
        nodes.forEach(function (n) { const t = n.entry.type || '其他'; counts[t] = (counts[t] || 0) + 1; });
        const keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 12);
        let y = Math.min(gy + gh2 + 44, H - footH + 20);
        g.font = '14px sans-serif';
        let lineX = pad + 26;
        keys.forEach(function (t) {
          const label = (WF.typeIcon ? WF.typeIcon(t) : '') + ' ' + t + ' ×' + counts[t];
          const w = g.measureText(label).width + 40;
          if (lineX + w > W - pad) { lineX = pad + 26; y += 28; }
          if (y > H - 46) return;
          g.textAlign = 'left';
          g.fillStyle = typeColor(t);
          g.beginPath(); g.arc(lineX + 8, y - 5, 7, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#3a2f1d'; g.fillText(label, lineX + 22, y);
          lineX += w;
        });
        g.textAlign = 'center'; g.font = '12px sans-serif'; g.fillStyle = '#8a7a5e';
        g.fillText(WF.t('世界锻造 WorldForge · {0}', new Date().toLocaleDateString(WF.locale())), W / 2, H - 32);
        URL.revokeObjectURL(url);
        c.toBlob(function (pngBlob) { WF.download(WF.t('关系图谱长图.png'), pngBlob, 'image/png'); }, 'image/png');
      };
      img.onerror = function () { URL.revokeObjectURL(url); WF.toast('长图渲染失败，请改用 PNG 导出', 'warn'); };
      img.src = url;
      return;
    }
    const svgBlob = new Blob([str], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = function () {
      const scale = 2;
      const c = document.createElement('canvas');
      c.width = (img.width || 1200) * scale;
      c.height = (img.height || 800) * scale;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(function (pngBlob) {
        WF.download(WF.t('关系图谱.png'), pngBlob, 'image/png');
      }, 'image/png');
    };
    img.onerror = function () { URL.revokeObjectURL(url); WF.toast('PNG 渲染失败，请改用 SVG 导出', 'warn'); };
    img.src = url;
  });

  WF.action('graph-view', function (el) {
    curViewKey = el.dataset.key || 'all';
    mode = 'entry'; egoId = null;
    render();
  });

  WF.action('graph-new-view', async function () {
    const allE = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    const res = await WF.openFormModal({
      title: '📌 新建关系图谱',
      fields: [
        { name: 'name', label: '图谱名称', required: true, placeholder: '例：主角团关系网 / 商会权力图' },
        { name: 'scope', label: '包含的条目类型', type: 'select', value: 'all', options: [
          { value: 'all', label: '全部类型' }
        ].concat(WF.allTypes().map(function (td) { return { value: td.name, label: WF.t('{0} 仅{1}', td.icon, td.name) }; })) },
        { name: 'tags', label: '标签过滤（逗号分隔，留空=不限）', placeholder: '例：主角, 反派' },
        { name: 'center', label: '中心节点（可选：只展开它的关系链）', type: 'select', value: '', options: [{ value: '', label: '（不使用）' }].concat(allE.map(function (e) { return { value: e.id, label: typeIcon(e.type) + ' ' + e.name }; })) },
        { name: 'depth', label: '中心展开范围', type: 'select', value: '1', options: [{ value: '1', label: '一度关联' }, { value: '2', label: '二度关联' }] }
      ],
      submitText: '创建图谱'
    });
    if (!res) return;
    const nw = {
      id: WF.uid(), name: res.name,
      types: res.scope === 'all' ? [] : [res.scope],
      tags: String(res.tags || '').split(/[,，、\s]+/).filter(function (x) { return x; }),
      centerId: res.center || null,
      depth: Number(res.depth) || 1
    };
    views.push(nw);
    await saveViews();
    curViewKey = 'view:' + nw.id;
    mode = 'entry'; egoId = null;
    render();
    WF.toast('图谱「' + nw.name + '」已创建', 'ok');
  });

  WF.action('graph-rename-view', async function () {
    const vw2 = curView();
    if (!vw2) return;
    const res = await WF.openFormModal({
      title: '重命名图谱',
      fields: [{ name: 'name', label: '名称', value: vw2.name, required: true }]
    });
    if (!res) return;
    vw2.name = res.name;
    await saveViews();
    render();
  });

  WF.action('graph-del-view', async function () {
    const vw2 = curView();
    if (!vw2) return;
    const ok = await WF.confirm('删除图谱「' + vw2.name + '」？（条目与关系不受影响）');
    if (!ok) return;
    views = views.filter(function (x) { return x.id !== vw2.id; });
    await saveViews();
    curViewKey = 'all';
    render();
  });

  WF.action('graph-ego', async function () {
    const allE = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    if (!allE.length) { WF.toast('先创建条目', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '🎯 中心视图',
      fields: [
        { name: 'center', label: '中心条目', type: 'select', required: true, options: allE.map(function (e) { return { value: e.id, label: typeIcon(e.type) + ' ' + e.name }; }) },
        { name: 'depth', label: '展开范围', type: 'select', value: '1', options: [{ value: '1', label: '一度关联（直接关系）' }, { value: '2', label: '二度关联（朋友的朋友）' }] }
      ],
      submitText: '展开'
    });
    if (!res) return;
    egoId = res.center; egoDepth = Number(res.depth) || 1; mode = 'ego';
    curViewKey = 'all';
    render();
  });

  WF.action('graph-mode', function () {
    mode = mode === 'faction' ? 'entry' : 'faction';
    egoId = null;
    render();
  });

  /* 🤝 AI 补全关系：阅读条目正文 → 关系提取 → 名称对齐 → 预览 → 一键入图 */
  WF.action('graph-ai-rel', async function () {
    if (!wid()) return;
    const allE = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    if (allE.length < 2) { WF.toast('至少需要两个条目', 'warn'); return; }
    const allR = (await WF.db.peekRaw('edges')).filter(function (x) { return x.worldId === wid(); });
    const deg = {};
    allR.forEach(function (x) { deg[x.fromId] = (deg[x.fromId] || 0) + 1; deg[x.toId] = (deg[x.toId] || 0) + 1; });
    /* 优先毫无关系的孤岛条目；正文总量预算 20000 字（约 12 段并发分析） */
    const noEdge = allE.filter(function (e) { return !(deg[e.id] > 0) && String(e.body || '').length >= 30; });
    const pool = (noEdge.length ? noEdge : allE).slice(0, 30);
    let budget = 0;
    const picked = [];
    pool.forEach(function (e) {
      const len = String(e.body || '').length;
      if (budget + len > 20000) return;
      budget += len;
      picked.push(e);
    });
    if (!picked.length) { WF.toast('没有带正文的条目可供分析——先给条目写点内容', 'warn'); return; }
    const cfg = await WF.db.metaGet('cloudApiConfig');
    if (!cfg || !cfg.baseUrl || !cfg.apiKey) { WF.toast('请先在设置里配置云端 API', 'warn'); return; }
    const text = picked.map(function (e) {
      return '【' + e.name + '（' + (e.type || '') + '）】\n' + String(e.body || '').slice(0, 900);
    }).join('\n\n');
    let items = null;
    try {
      items = await WF.fileimport.cloudAnalyze(text, function (m) {
        WF.progress.show(m || 'AI 正在阅读条目并提炼关系…', { cancel: WF.fileimport.cloudCancel });
      });
    } catch (eA) {
      WF.progress.hide(300);
      if (!/已取消/.test(eA.message || '')) WF.toast('AI 分析失败：' + (eA.message || '未知错误'), 'warn');
      return;
    }
    WF.progress.hide(300);
    /* 名称对齐到现有条目；已存在的关系自动跳过 */
    const byName = {};
    allE.forEach(function (e) { if (e.name) byName[String(e.name).toLowerCase()] = e; });
    const pairKey = function (a, b) { return a < b ? a + '|' + b : b + '|' + a; };
    const existing = {};
    allR.forEach(function (x) { existing[pairKey(x.fromId, x.toId)] = true; });
    const props = [], seen = {};
    (items || []).forEach(function (it) {
      const from = byName[String(it.name || '').toLowerCase()];
      if (!from) return;
      (it.rels || []).forEach(function (r) {
        const to = byName[String(r.target || '').toLowerCase()];
        if (!to || to.id === from.id) return;
        const k = pairKey(from.id, to.id);
        if (existing[k] || seen[k]) return;
        seen[k] = true;
        props.push({ fromId: from.id, toId: to.id, label: String(r.label || '关联').slice(0, 20), fromName: from.name, toName: to.name });
      });
    });
    if (!props.length) { WF.toast('AI 没有发现新的关系——孤岛条目的正文可能太短，多写点细节再试', 'warn'); return; }
    const show = props.slice(0, 24);
    const act = await WF.actionDialog('🤝 AI 建议补全 ' + props.length + ' 条关系',
      '<ul style="margin:6px 0;padding-left:18px;max-height:40vh;overflow:auto">' + show.map(function (p) {
        return '<li data-wf-skip>' + WF.esc(p.fromName) + ' —[' + WF.esc(p.label) + ']→ ' + WF.esc(p.toName) + '</li>';
      }).join('') + '</ul><p class="e-sub">只收录正文中明确提到的关系；已存在的关系自动跳过。</p>',
      [
        { label: '✅ 全部添加', value: 'add', kind: 'primary' },
        { label: '取消', value: null, kind: 'ghost' }
      ]);
    if (act !== 'add') return;
    for (const p of props) {
      await WF.db.put('edges', { id: WF.uid(), worldId: wid(), fromId: p.fromId, toId: p.toId, label: p.label });
    }
    await WF.app.touchWorld();
    render();
    WF.toast('🤝 已添加 ' + props.length + ' 条 AI 建议关系', 'ok');
  });

  WF.action('graph-add-rel', async function () {
    const allE = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    if (allE.length < 2) { WF.toast('至少需要两个条目才能建立关系', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '添加关系',
      fields: [
        { name: 'from', label: '起始条目', type: 'select', required: true, options: allE.map(function (e) { return { value: e.id, label: typeIcon(e.type) + ' ' + e.name }; }) },
        { name: 'to', label: '指向条目', type: 'select', required: true, options: allE.map(function (e) { return { value: e.id, label: typeIcon(e.type) + ' ' + e.name }; }) },
        { name: 'label', label: '关系描述', required: true, placeholder: '例如：师徒 / 敌对 / 隶属于……' }
      ]
    });
    if (!res || res.from === res.to) { if (res) WF.toast('不能和自己建立关系', 'warn'); return; }
    await WF.db.put('edges', { id: WF.uid(), worldId: wid(), fromId: res.from, toId: res.to, label: res.label });
    await WF.app.touchWorld();
    render();
    WF.toast('关系已添加', 'ok');
  });

  /* 从双链导入关系：扫描全部条目正文中的 [[双链]]，两个条目互相引用即生成关系（无向合并去重） */
  WF.action('graph-import-links', async function () {
    const allE = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    if (allE.length < 2) { WF.toast('至少需要两个条目', 'warn'); return; }
    const byName = {};
    allE.forEach(function (e) { if (e.name) byName[e.name.toLowerCase()] = e; });
    const allR = (await WF.db.all('edges')).filter(function (x) { return x.worldId === wid(); });
    const pairKey = function (a, b) { return a < b ? a + '|' + b : b + '|' + a; };
    const existing = {};
    allR.forEach(function (x) { existing[pairKey(x.fromId, x.toId)] = true; });
    const seenPairs = {};
    const toCreate = [];
    allE.forEach(function (e) {
      if (!e.body || !e.name) return;
      const re = /\[\[\s*([^\]|]+?)\s*(\|[^\]]*)?\]\]/g;
      let m;
      while ((m = re.exec(e.body))) {
        const target = byName[m[1].toLowerCase()];
        if (!target || target.id === e.id) continue;
        const key = pairKey(e.id, target.id);
        if (existing[key] || seenPairs[key]) continue;
        seenPairs[key] = true;
        toCreate.push({ fromId: e.id, toId: target.id, label: WF.t('互引') });
      }
    });
    if (!toCreate.length) {
      WF.actionDialog('🔗 从双链导入关系', '<p>扫描完成：正文中的 [[双链]] 对应的关系都已存在，没有新增。</p>' +
        '<p class="e-sub">在条目正文中用 [[条目名]] 引用其他条目，再回来执行导入，就能一键织网。</p>',
        [{ label: '知道了', value: null, kind: 'ghost' }]);
      return;
    }
    const act = await WF.actionDialog('🔗 从双链导入关系',
      '<p>扫描发现 <b>' + toCreate.length + '</b> 对尚未建立关系的双链引用：</p>' +
      '<ul style="margin:8px 0 12px;padding-left:18px">' + toCreate.slice(0, 12).map(function (c) {
        const a = allE.find(function (e) { return e.id === c.fromId; });
        const b = allE.find(function (e) { return e.id === c.toId; });
        return '<li data-wf-skip>' + WF.esc(a ? a.name : '?') + ' ↔ ' + WF.esc(b ? b.name : '?') + '</li>';
      }).join('') + (toCreate.length > 12 ? '<li>…等 ' + toCreate.length + ' 对</li>' : '') + '</ul>' +
      '<p class="e-sub">关系描述统一为「互引」，之后可点击连线修改；已存在的关系不会重复创建。</p>',
      [
        { label: '🔗 创建 ' + toCreate.length + ' 条关系', value: 'yes', kind: 'primary' },
        { label: '取消', value: null, kind: 'ghost' }
      ]);
    if (act !== 'yes') return;
    for (const c of toCreate) {
      await WF.db.put('edges', { id: WF.uid(), worldId: wid(), fromId: c.fromId, toId: c.toId, label: c.label });
    }
    await WF.app.touchWorld();
    render();
    WF.toast('已从双链创建 ' + toCreate.length + ' 条关系', 'ok');
  });

  WF.action('graph-edge-click', async function (el) {
    const edge = await WF.db.get('edges', el.dataset.id);
    if (!edge) return;
    const allE = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === wid(); });
    const from = allE.find(function (e) { return e.id === edge.fromId; });
    const to = allE.find(function (e) { return e.id === edge.toId; });
    const act = await WF.actionDialog('🔗 关系：' + edge.label,
      '<p data-wf-skip>' + WF.esc(from ? from.name : '?') + ' ——<b>' + WF.esc(edge.label) + '</b>—— ' + WF.esc(to ? to.name : '?') + '</p>', [
      { label: '✏️ 编辑描述', value: 'edit', kind: 'primary' },
      { label: '🔄 反转方向', value: 'flip' },
      { label: '🗑️ 删除', value: 'del', kind: 'danger' },
      { label: '关闭', value: null, kind: 'ghost' }
    ]);
    if (act === 'edit') {
      const res = await WF.openFormModal({ title: '编辑关系描述', fields: [{ name: 'label', label: '描述', value: edge.label, required: true }] });
      if (!res) return;
      edge.label = res.label;
      await WF.db.put('edges', edge);
      render();
    } else if (act === 'flip') {
      const tmp = edge.fromId; edge.fromId = edge.toId; edge.toId = tmp;
      await WF.db.put('edges', edge);
      render();
    } else if (act === 'del') {
      await WF.db.del('edges', edge.id);
      await WF.app.touchWorld();
      render();
      WF.toast('已删除');
    }
  });

  WF.action('graph-relayout', function () {
    if (nodes.length > 3000) WF.toast('大图重排中——子线程进行，可继续操作', 'ok');
    vb = null;
    paint();   /* 先画初始极坐标散点，布局在后台完成后重绘 */
    layout(true).then(function () { paint(); });
  });

  return { render: render };
})();
