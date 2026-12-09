/* ============ 世界锻造 · 灵感板（对标 LegendKeeper Boards / Obsidian Canvas） ============
   自由画布：拖拽卡片 + 连线 + 平移缩放 + 持久化。
   卡片类型：📝 自由笔记 | 📖 条目引用（联动 wiki）| 🏷️ 分组标题
   连线：SVG 直线，有标签/颜色。 ============ */
WF.boards = (function () {
  let cur = null;            /* 当前画布对象 {id, worldId, name, cards, connections} */
  let zoom = 1, panX = 0, panY = 0;
  let dragCard = null;       /* {id, startX, startY, origX, origY, moved} */
  let panState = null;
  let selectedCard = null;
  let connecting = null;     /* {fromId} 连线模式 */
  const entryCache = {};

  function wid() { return WF.app.worldId; }

  /* ---------- 数据 ---------- */
  async function load() {
    const wid2 = wid();
    if (!wid2) return;
    const boards = (await WF.db.metaGet('boards_' + wid()) .then(function(v){return v||[];})).filter(function (b) { return b.worldId === wid2; });
    if (!cur) cur = boards[0] || null;
  }
  /* O-249/O-250 工具行事件绑定与刷新 */
  function bindBoardTools() {
    if (boardToolBound) return;
    boardToolBound = true;
    document.addEventListener('input', function (e2) {
      if (e2.target.id !== 'board-find') return;
      const kw2 = e2.target.value.trim().toLowerCase();
      const box2 = document.getElementById('board-cards');
      if (!box2) return;
      let shown2 = 0, total2 = 0;
      box2.querySelectorAll('.board-card').forEach(function (card2) {
        const txt2 = (card2.textContent || '').toLowerCase();
        const ok2 = !kw2 || txt2.indexOf(kw2) !== -1;
        card2.style.display = ok2 ? '' : 'none';
        total2++; if (ok2) shown2++;
      });
      const cEl = document.getElementById('board-count');
      if (cEl) cEl.textContent = kw2 ? '命中 ' + shown2 + ' / ' + total2 : '共 ' + total2 + ' 卡';
    });
  }
  async function save() {
    if (!cur) return;
    const wid2 = wid();
    const all = (await WF.db.metaGet('boards_' + wid2)) || [];
    const idx = all.findIndex(function (b) { return b.id === cur.id; });
    if (idx >= 0) all[idx] = cur; else all.push(cur);
    await WF.db.metaSet('boards_' + wid2, all);
  }
  async function createBoard(name) {
    const wid2 = wid();
    const b = { id: WF.uid(), worldId: wid2, name: name, cards: [], connections: [] };
    const all = (await WF.db.metaGet('boards_' + wid2)) || [];
    all.push(b);
    await WF.db.metaSet('boards_' + wid2, all);
    cur = b;
    return b;
  }

  /* ---------- 渲染 ---------- */
  function esc(s) { return WF.esc(s); }

  /* O-249/O-250 灵感板工具行（搜索/计数/导出） */
  let boardToolBound = false;
  async function render() {
    const v = document.getElementById('view-boards');
    if (!v) return;
    if (!wid()) { v.innerHTML = WF.app.noWorldHtml(); return; }
    await load();
    const boards = (await WF.db.metaGet('boards_' + wid()) .then(function(v){return v||[];})).filter(function (b) { return b.worldId === wid(); });

    /* O-249/O-250 工具行（渲染后插入到视图顶部） */
    const boardToolbarHtml = '<div id="board-toolbar" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 10px">' +
      '<input id="board-find" class="search-box" placeholder="🔍 搜卡片内容" style="max-width:240px">' +
      '<span class="e-sub" id="board-count"></span>' +
      '<span style="flex:1"></span>' +
      '<button class="btn small" data-action="board-export">📤 导出文本</button>' +
      '</div>';
    let html = '<div class="view-head"><div><h1><span class="he-e">🎨 </span>灵感板</h1>' +
      '<div class="sub">自由画布——拖拽卡片、画连线、可视化你的世界结构</div></div>' +
      '<div class="head-actions">';
    if (boards.length) {
      html += '<select id="board-select" data-role="board-select" style="max-width:180px">';
      boards.forEach(function (b) { html += '<option value="' + b.id + '"' + (cur && cur.id === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>'; });
      html += '</select>';
    }
    html += '<button class="btn primary" data-action="board-create">＋ 新建画板</button>';
    if (cur) html += '<button class="btn" data-action="board-add-card">＋ 卡片</button><button class="btn" data-action="board-add-entry-card">📖 条目卡</button>';
    html += '</div></div>';

    if (!boards.length) {
      html += '<div class="empty" style="padding-top:100px"><div class="big">🎨</div><p>创建一个画板，开始可视化你的世界。</p><button class="btn primary" data-action="board-create">＋ 新建画板</button></div>';
      v.innerHTML = html;
      return;
    }

    if (!cur) { cur = boards[0]; }
    html += '<div class="board-viewport" id="board-viewport">' +
      '<div class="board-canvas" id="board-canvas">' +
      '<svg class="board-connections" id="board-lines"></svg>' +
      '<div class="board-cards" id="board-cards"></div>' +
      '</div></div>';

    /* 卡片选择侧栏 */
    if (selectedCard) {
      const sc = cur.cards.find(function (c) { return c.id === selectedCard; });
      if (sc) {
        html += '<div class="board-sidepanel">' +
          '<div class="box-label">卡片</div>' +
          '<textarea class="board-card-text" id="board-card-text" rows="4" placeholder="输入内容…">' + esc(sc.text) + '</textarea>' +
          '<label class="dlg-label">颜色 <input type="color" id="board-card-color" value="' + (sc.color || '#7c6cff') + '"></label>' +
          (sc.entryId ? '<p class="e-sub">📖 关联：' + esc(sc.text) + '</p>' : '') +
          '<div style="display:flex;gap:6px;margin-top:8px">' +
          '<button class="btn small" data-action="board-card-connect" data-id="' + sc.id + '">🔗 连线到…</button>' +
          '<button class="btn small danger" data-action="board-card-del" data-id="' + sc.id + '">🗑️ 删除</button>' +
          '</div></div>';
      }
    }

    v.innerHTML = html;
    /* O-249 工具行插入 + 绑定 + 计数 */
    v.insertAdjacentHTML('afterbegin', boardToolbarHtml);
    bindBoardTools();
    try {
      const cEl2 = document.getElementById('board-count');
      if (cEl2 && cur) cEl2.textContent = '共 ' + (cur.cards || []).length + ' 卡';
    } catch (e2) { /* 忽略 */ }

    /* 缩放/平移绑定 */
    const vp = document.getElementById('board-viewport');
    const cnv = document.getElementById('board-canvas');
    if (!vp || !cnv) {
      const cEl3 = document.getElementById('board-count');
      if (cEl3 && cur) cEl3.textContent = '共 ' + (cur.cards || []).length + ' 卡';
      return;
    }

    cnv.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')';

    /* 渲染卡片 */
    renderCards();
    renderLines();

    /* 缩放 */
    vp.addEventListener('wheel', function (e) {
      e.preventDefault();
      zoom = WF.clamp(zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.2, 3);
      cnv.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')';
      renderLines();
    }, { passive: false });

    /* 平移 */
    vp.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.board-card') || e.target.closest('.board-conn-hit')) return;
      panState = { x: e.clientX - panX, y: e.clientY - panY };
    });
    vp.addEventListener('pointermove', function (e) {
      if (!panState) return;
      panX = e.clientX - panState.x;
      panY = e.clientY - panState.y;
      cnv.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')';
      renderLines();
    });
    document.addEventListener('pointerup', function () { panState = null; });

    /* 双击空白创建卡片 */
    vp.addEventListener('dblclick', function (e) {
      if (e.target.closest('.board-card')) return;
      const rect = cnv.getBoundingClientRect();
      const x = (e.clientX - rect.left) / zoom;
      const y = (e.clientY - rect.top) / zoom;
      createCard(x, y, '', '#7c6cff', 'note');
    });

    /* 卡片拖拽 */
    cnv.addEventListener('pointerdown', function (e) {
      const card = e.target.closest('.board-card');
      if (!card) return;
      const id = card.dataset.id;
      const c = cur.cards.find(function (x) { return x.id === id; });
      if (!c) return;
      dragCard = { id: id, startX: e.clientX, startY: e.clientY, origX: c.x, origY: c.y, moved: false, el: card };
      card.style.cursor = 'grabbing';
    });
    document.addEventListener('pointermove', function (e) {
      if (!dragCard) return;
      const dx = (e.clientX - dragCard.startX) / zoom;
      const dy = (e.clientY - dragCard.startY) / zoom;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragCard.moved = true;
      const c = cur.cards.find(function (x) { return x.id === dragCard.id; });
      if (!c) return;
      c.x = dragCard.origX + dx;
      c.y = dragCard.origY + dy;
      const el = document.querySelector('.board-card[data-id="' + dragCard.id + '"]');
      if (el) { el.style.left = c.x + 'px'; el.style.top = c.y + 'px'; }
      renderLines();
    });
    document.addEventListener('pointerup', function () {
      if (dragCard) {
        if (dragCard.moved) save();
        if (dragCard.el) dragCard.el.style.cursor = '';
        dragCard = null;
      }
    });

    /* 角色选择 */
    const sel = document.getElementById('board-select');
    if (sel) sel.addEventListener('change', function () {
      cur = boards.find(function (b) { return b.id === sel.value; }) || null;
      panX = 0; panY = 0; zoom = 1;
      selectedCard = null;
      render();
    });

    /* 文本编辑 */
    const textEl = document.getElementById('board-card-text');
    if (textEl) textEl.addEventListener('input', WF.debounce(function () {
      const c = cur.cards.find(function (x) { return x.id === selectedCard; });
      if (!c) return;
      c.text = textEl.value;
      save();
      const el2 = document.querySelector('.board-card[data-id="' + selectedCard + '"] .board-card-body');
      if (el2) el2.textContent = textEl.value;
    }, 300));
    const colorEl = document.getElementById('board-card-color');
    if (colorEl) colorEl.addEventListener('input', function () {
      const c = cur.cards.find(function (x) { return x.id === selectedCard; });
      if (!c) return;
      c.color = colorEl.value;
      save();
      const el2 = document.querySelector('.board-card[data-id="' + selectedCard + '"]');
      if (el2) el2.style.borderColor = colorEl.value;
    });

    /* Esc 取消选择 */
    document.addEventListener('keydown', function boardEsc(e) {
      if (e.key === 'Escape' && selectedCard && document.getElementById('view-boards')) {
        selectedCard = null;
        render();
      }
      if (document.getElementById('view-boards')) {
        document.removeEventListener('keydown', boardEsc);
      }
    });
  }

  function renderCards() {
    const box = document.getElementById('board-cards');
    if (!box || !cur) return;
    box.innerHTML = (cur.cards || []).map(function (c) {
      const isSel = c.id === selectedCard;
      return '<div class="board-card' + (isSel ? ' selected' : '') + '" data-id="' + c.id + '" data-action="board-card-click" style="left:' + c.x + 'px;top:' + c.y + 'px;width:' + (c.w || 160) + 'px;min-height:' + (c.h || 60) + 'px;border-color:' + (c.color || '#7c6cff') + '">' +
        '<div class="board-card-body">' + esc(c.text || '（空）') + '</div>' +
        '</div>';
    }).join('');
    /* 条目卡用 entryCache 的类型着色 */
    box.querySelectorAll('.board-card').forEach(function (el) {
      el.addEventListener('click', function () {
        selectedCard = el.dataset.id;
        render();
      });
    });
  }

  function renderLines() {
    const svg = document.getElementById('board-lines');
    if (!svg || !cur) return;
    let sh = '';
    (cur.connections || []).forEach(function (conn) {
      const from = cur.cards.find(function (c) { return c.id === conn.from; });
      const to = cur.cards.find(function (c) { return c.id === conn.to; });
      if (!from || !to) return;
      const x1 = from.x + (from.w || 160) / 2, y1 = from.y + 30;
      const x2 = to.x + (to.w || 160) / 2, y2 = to.y + 30;
      sh += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + (conn.color || '#7c6cff') + '" stroke-width="2" opacity="0.6"/>';
      if (conn.label) {
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        sh += '<text x="' + mx + '" y="' + (my - 5) + '" text-anchor="middle" fill="#8b90a5" font-size="11">' + esc(conn.label) + '</text>';
      }
    });
    /* 连线模式预览 */
    if (connecting) {
      const from = cur.cards.find(function (c) { return c.id === connecting.fromId; });
      if (from) sh += '<circle cx="' + (from.x + 80) + '" cy="' + (from.y + 30) + '" r="6" fill="#f59e0b" opacity="0.8"/>';
    }
    svg.innerHTML = sh;
    svg.setAttribute('width', '5000');
    svg.setAttribute('height', '5000');
  }

  /* ---------- 卡片 CRUD ---------- */
  async function createCard(x, y, text, color, type, entryId) {
    if (!cur) return;
    const card = { id: WF.uid(), x: Math.round(x), y: Math.round(y), w: 160, h: 60, type: type || 'note', text: text || '', color: color || '#7c6cff', entryId: entryId || null };
    cur.cards.push(card);
    selectedCard = card.id;
    await save();
    render();
    return card;
  }

  /* ---------- 动作 ---------- */
  WF.action('board-create', async function () {
    const res = await WF.openFormModal({
      title: '🎨 新建画板',
      fields: [{ name: 'name', label: '画板名称', required: true, placeholder: '例如：势力关系图 / 主线流程' }],
      submitText: '创建'
    });
    if (!res) return;
    await createBoard(res.name);
    render();
  });

  WF.action('board-add-card', async function () {
    if (!cur) return;
    await createCard(100 + Math.random() * 200, 100 + Math.random() * 200, '新卡片', '#7c6cff', 'note');
  });

  WF.action('board-add-entry-card', async function () {
    if (!cur) return;
    const es = await WF.db.peekRaw('entries');
    const mine = es.filter(function (e) { return e.worldId === wid(); });
    const res = await WF.openFormModal({
      title: '📖 添加条目卡',
      fields: [{ name: 'entry', label: '选择条目', type: 'select', required: true, options: mine.map(function (e) { return { value: e.id, label: e.type + ' · ' + e.name }; }) }],
      submitText: '添加'
    });
    if (!res) return;
    const en = mine.find(function (e) { return e.id === res.entry; });
    if (!en) return;
    await createCard(100 + Math.random() * 300, 100 + Math.random() * 200, en.name, (WF.typeColor(en.type) || '#7c6cff'), 'entry', en.id);
  });

  WF.action('board-card-del', async function () {
    if (!cur || !selectedCard) return;
    cur.cards = cur.cards.filter(function (c) { return c.id !== selectedCard; });
    cur.connections = cur.connections.filter(function (c) { return c.from !== selectedCard && c.to !== selectedCard; });
    selectedCard = null;
    await save();
    render();
  });

  WF.action('board-card-connect', function () {
    if (!selectedCard) return;
    connecting = { fromId: selectedCard };
    WF.toast('点击另一张卡片完成连线', 'ok');
    /* 下一张卡片点击时完成连线 */
    const handler = async function (e) {
      const card = e.target.closest && e.target.closest('.board-card');
      document.removeEventListener('click', handler);
      if (!card || !connecting) { connecting = null; return; }
      const toId = card.dataset.id;
      if (toId === connecting.fromId) { connecting = null; return; }
      if (!cur) return;
      cur.connections.push({ id: WF.uid(), from: connecting.fromId, to: toId, label: '', color: '#7c6cff' });
      await save();
      connecting = null;
      selectedCard = null;
      render();
    };
    setTimeout(function () { document.addEventListener('click', handler); }, 100);
  });

  return { render: render };
})();

/* 侧栏视图切换支持 */
if (typeof WF !== 'undefined' && WF.app) {
  /* boards.js 在 app.js 之后加载时此段不执行（app.js 已定义 show），
     需要在 app.js 的 switch 里加 boards case。此处仅导出 render。 */
}
