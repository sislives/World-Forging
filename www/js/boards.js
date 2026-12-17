/* ============ 世界锻造 · 灵感板 ============
   自由画布：拖拽卡片 + 连线 + 平移缩放 + 持久化。
   数据仍为 {id, worldId, name, cards, connections}。 */
WF.boards = (function () {
  let cur = null, boards = [], worldId = null, renderSeq = 0;
  let zoom = 1, panX = 0, panY = 0;
  let dragCard = null, panState = null, selectedCard = null, connecting = null;
  let suppressedClick = null, search = '';
  const writes = new Map();
  function wid() { return WF.app.worldId; }
  function esc(s) { return WF.esc(s); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function current(board) { return !!board && board === cur && board.worldId === wid() && worldId === wid(); }
  function resetInteraction() {
    if (dragCard && dragCard.el) dragCard.el.style.cursor = '';
    dragCard = null; panState = null; connecting = null; suppressedClick = null;
  }
  function resetBoard() {
    resetInteraction(); selectedCard = null; search = ''; zoom = 1; panX = 0; panY = 0;
  }
  function syncWorld() {
    if (worldId === wid()) return;
    worldId = wid(); cur = null; boards = []; resetBoard();
  }
  /* 每个世界串行读改写；在 await 前固定身份和快照，不能把旧画板写进新世界。 */
  function save(board) {
    if (!board || !board.worldId) return Promise.resolve();
    const snapshot = clone(board), key = 'boards_' + board.worldId;
    const pending = (writes.get(key) || Promise.resolve()).catch(function () {}).then(async function () {
      const all = (await WF.db.metaGet(key)) || [];
      const idx = all.findIndex(function (b) { return b.id === snapshot.id && b.worldId === snapshot.worldId; });
      if (idx >= 0) all[idx] = snapshot; else all.push(snapshot);
      await WF.db.metaSet(key, all);
    });
    writes.set(key, pending);
    pending.then(function () { if (writes.get(key) === pending) writes.delete(key); }, function () {});
    return pending;
  }
  function persist(board) {
    return save(board).catch(function (err) { WF.toast(String(err && err.message || err), 'error'); });
  }
  function transform() {
    const cnv = document.getElementById('board-canvas');
    if (cnv) cnv.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')';
  }
  function applySearch() {
    const box = document.getElementById('board-cards');
    if (!box || !current(cur)) return;
    const kw = search.trim().toLowerCase();
    let shown = 0;
    box.querySelectorAll('.board-card').forEach(function (el) {
      const c = cur.cards.find(function (item) { return item.id === el.dataset.id; });
      const visible = !kw || (c && String(c.text || '').toLowerCase().indexOf(kw) !== -1);
      el.style.display = visible ? '' : 'none';
      if (visible) shown++;
    });
    const count = document.getElementById('board-count');
    if (count) count.textContent = kw ? WF.t('命中 {0} / {1}', shown, cur.cards.length) : WF.t('共 {0} 卡', cur.cards.length);
    renderLines();
  }

  async function render() {
    const seq = ++renderSeq;
    syncWorld();
    const requestedWorld = worldId;
    const v = document.getElementById('view-boards');
    if (!v) return;
    if (!requestedWorld) { v.innerHTML = WF.app.noWorldHtml(); return; }
    await (writes.get('boards_' + requestedWorld) || Promise.resolve()).catch(function () {});
    const loaded = (await WF.db.metaGet('boards_' + requestedWorld)) || [];
    if (seq !== renderSeq || requestedWorld !== wid()) return;
    boards = loaded.filter(function (b) { return b.worldId === requestedWorld; }).map(function (b) {
      return cur && b.id === cur.id ? cur : b;
    });
    if (!cur || !boards.some(function (b) { return b.id === cur.id; })) { cur = boards[0] || null; resetBoard(); }
    resetInteraction();
    let html = '<div class="view-head"><div><h1><span class="he-e">🎨 </span>灵感板</h1>' +
      '<div class="sub">自由画布——拖拽卡片、画连线、可视化你的世界结构</div></div><div class="head-actions">';
    if (boards.length) {
      html += '<select id="board-select" data-role="board-select" style="max-width:180px">';
      boards.forEach(function (b) { html += '<option value="' + esc(b.id) + '"' + (cur && cur.id === b.id ? ' selected' : '') + ' data-wf-skip>' + esc(b.name) + '</option>'; });
      html += '</select>';
    }
    html += '<button class="btn primary" data-action="board-create">＋ 新建画板</button>';
    if (cur) html += '<button class="btn" data-action="board-add-card">＋ 卡片</button><button class="btn" data-action="board-add-entry-card">📖 条目卡</button>';
    html += '</div></div>';
    if (!cur) {
      v.innerHTML = html + '<div class="empty" style="padding-top:100px"><div class="big">🎨</div><p>创建一个画板，开始可视化你的世界。</p><button class="btn primary" data-action="board-create">＋ 新建画板</button></div>';
      return;
    }
    const board = cur;
    html += '<div id="board-toolbar" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 10px">' +
      '<input id="board-find" class="search-box" placeholder="🔍 搜卡片内容" style="max-width:240px" value="' + esc(search) + '">' +
      '<span class="e-sub" id="board-count"></span><span style="flex:1"></span><button class="btn small" data-action="board-export">📤 导出文本</button></div>' +
      '<div class="board-viewport" id="board-viewport"><div class="board-canvas" id="board-canvas">' +
      '<svg class="board-connections" id="board-lines"></svg><div class="board-cards" id="board-cards"></div></div></div>';
    const sc = board.cards.find(function (c) { return c.id === selectedCard; });
    if (sc) {
      html += '<div class="board-sidepanel"><div class="box-label">卡片</div>' +
        '<textarea class="board-card-text" id="board-card-text" data-wf-skip rows="4" placeholder="输入内容…">' + esc(sc.text) + '</textarea>' +
        '<label class="dlg-label">颜色 <input type="color" id="board-card-color" value="' + esc(sc.color || '#7c6cff') + '"></label>' +
        (sc.entryId ? '<p class="e-sub">📖 关联：<span data-wf-skip>' + esc(sc.text) + '</span></p>' : '') +
        '<div style="display:flex;gap:6px;margin-top:8px"><button class="btn small" data-action="board-card-connect" data-id="' + esc(sc.id) + '">🔗 连线到…</button>' +
        '<button class="btn small danger" data-action="board-card-del" data-id="' + esc(sc.id) + '">🗑️ 删除</button></div></div>';
    }
    v.innerHTML = html;
    renderCards(); applySearch(); transform();
    const vp = document.getElementById('board-viewport');
    const cnv = document.getElementById('board-canvas');
    const live = function () { return seq === renderSeq && current(board); };
    vp.addEventListener('wheel', function (e) {
      if (!live()) return;
      e.preventDefault();
      const rect = vp.getBoundingClientRect(), oldZoom = zoom;
      zoom = WF.clamp(zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.2, 3);
      panX = e.clientX - rect.left - (e.clientX - rect.left - panX) * zoom / oldZoom;
      panY = e.clientY - rect.top - (e.clientY - rect.top - panY) * zoom / oldZoom;
      transform();
    }, { passive: false });
    vp.addEventListener('pointerdown', function (e) {
      if (!live() || (e.button != null && e.button !== 0)) return;
      suppressedClick = null;
      const el = e.target.closest('.board-card');
      if (el) {
        if (connecting) return;
        const card = board.cards.find(function (c) { return c.id === el.dataset.id; });
        if (!card) return;
        dragCard = { board: board, id: card.id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, origX: card.x, origY: card.y, moved: false, el: el };
        el.style.cursor = 'grabbing';
      } else {
        panState = { board: board, pointerId: e.pointerId, x: e.clientX - panX, y: e.clientY - panY };
      }
    });
    vp.addEventListener('dblclick', function (e) {
      if (!live() || e.target.closest('.board-card')) return;
      const rect = vp.getBoundingClientRect();
      createCard(board, (e.clientX - rect.left - panX) / zoom, (e.clientY - rect.top - panY) / zoom, '', '#7c6cff', 'note');
    });
    const sel = document.getElementById('board-select');
    sel.addEventListener('change', function () { if (live()) WF.actions['board-select'](sel); });
    document.getElementById('board-find').addEventListener('input', function (e) { if (live()) { search = e.target.value; applySearch(); } });
    const textEl = document.getElementById('board-card-text');
    if (textEl) textEl.addEventListener('input', function () {
      if (!live() || !sc) return;
      sc.text = textEl.value;
      /* 不延迟读取可变的 selectedCard/cur；每次输入即生成持久化快照。 */
      persist(board);
      const el = Array.from(cnv.querySelectorAll('.board-card')).find(function (c) { return c.dataset.id === sc.id; });
      if (el) el.querySelector('.board-card-body').textContent = sc.text;
      applySearch();
    });
    const colorEl = document.getElementById('board-card-color');
    if (colorEl) colorEl.addEventListener('input', function () {
      if (!live() || !sc) return;
      sc.color = colorEl.value; persist(board); renderCards(); applySearch();
    });
  }

  function renderCards() {
    const box = document.getElementById('board-cards');
    if (!box || !current(cur)) return;
    box.innerHTML = cur.cards.map(function (c) {
      return '<div class="board-card' + (c.id === selectedCard ? ' selected' : '') + '" data-id="' + esc(c.id) + '" data-action="board-card-click" style="left:' + c.x + 'px;top:' + c.y + 'px;width:' + (c.w || 160) + 'px;min-height:' + (c.h || 60) + 'px;border-color:' + esc(c.color || '#7c6cff') + '">' +
        '<div class="board-card-body" data-wf-skip>' + esc(c.text || WF.t('（空）')) + '</div></div>';
    }).join('');
  }
  function renderLines() {
    const svg = document.getElementById('board-lines');
    if (!svg || !current(cur)) return;
    const kw = search.trim().toLowerCase();
    function visible(c) { return c && (!kw || String(c.text || '').toLowerCase().indexOf(kw) !== -1); }
    let html = '';
    cur.connections.forEach(function (conn) {
      const from = cur.cards.find(function (c) { return c.id === conn.from; });
      const to = cur.cards.find(function (c) { return c.id === conn.to; });
      if (!visible(from) || !visible(to)) return;
      const x1 = from.x + (from.w || 160) / 2, y1 = from.y + (from.h || 60) / 2;
      const x2 = to.x + (to.w || 160) / 2, y2 = to.y + (to.h || 60) / 2;
      html += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + esc(conn.color || '#7c6cff') + '" stroke-width="2" opacity="0.6"/>';
      if (conn.label) html += '<text data-wf-skip x="' + (x1 + x2) / 2 + '" y="' + ((y1 + y2) / 2 - 5) + '" text-anchor="middle" fill="#8b90a5" font-size="11">' + esc(conn.label) + '</text>';
    });
    if (connecting) {
      const from = cur.cards.find(function (c) { return c.id === connecting.fromId; });
      if (from) html += '<circle cx="' + (from.x + (from.w || 160) / 2) + '" cy="' + (from.y + (from.h || 60) / 2) + '" r="6" fill="#f59e0b"/>';
    }
    svg.innerHTML = html; svg.setAttribute('width', '5000'); svg.setAttribute('height', '5000');
  }
  /* 文档级监听器只注册一次；重绘/切世界不再累积拖拽写入。 */
  document.addEventListener('pointermove', function (e) {
    if (panState && e.pointerId === panState.pointerId) {
      if (!current(panState.board)) { resetInteraction(); return; }
      panX = e.clientX - panState.x; panY = e.clientY - panState.y; transform();
    }
    if (!dragCard || e.pointerId !== dragCard.pointerId) return;
    if (!current(dragCard.board)) { resetInteraction(); return; }
    const dx = (e.clientX - dragCard.startX) / zoom, dy = (e.clientY - dragCard.startY) / zoom;
    if (!dragCard.moved && Math.abs(dx) <= 3 && Math.abs(dy) <= 3) return;
    dragCard.moved = true;
    const card = dragCard.board.cards.find(function (c) { return c.id === dragCard.id; });
    if (!card) return;
    card.x = dragCard.origX + dx; card.y = dragCard.origY + dy;
    dragCard.el.style.left = card.x + 'px'; dragCard.el.style.top = card.y + 'px'; renderLines();
  });
  function endPointer(e) {
    if (panState && e.pointerId === panState.pointerId) panState = null;
    if (!dragCard || e.pointerId !== dragCard.pointerId) return;
    const drag = dragCard; dragCard = null; drag.el.style.cursor = '';
    if (drag.moved) { suppressedClick = drag.id; persist(drag.board); }
  }
  document.addEventListener('pointerup', endPointer);
  document.addEventListener('pointercancel', endPointer);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !current(cur) || (!selectedCard && !connecting)) return;
    selectedCard = null; resetInteraction(); render();
  });

  async function createCard(board, x, y, text, color, type, entryId) {
    if (!current(board)) return;
    const card = { id: WF.uid(), x: Math.round(x), y: Math.round(y), w: 160, h: 60, type: type || 'note', text: text || '', color: color || '#7c6cff', entryId: entryId || null };
    board.cards.push(card); selectedCard = card.id;
    await persist(board);
    if (current(board)) await render();
    return card;
  }
  WF.action('board-create', async function () {
    syncWorld();
    const requestedWorld = wid();
    if (!requestedWorld) return;
    const res = await WF.openFormModal({ title: '🎨 新建画板', fields: [{ name: 'name', label: '画板名称', required: true, placeholder: '例如：势力关系图 / 主线流程' }], submitText: '创建' });
    if (!res || requestedWorld !== wid()) return;
    const board = { id: WF.uid(), worldId: requestedWorld, name: res.name, cards: [], connections: [] };
    cur = board; resetBoard();
    await persist(board);
    if (current(board)) await render();
  });
  WF.action('board-select', function (el) {
    if (worldId !== wid()) return;
    const board = boards.find(function (b) { return b.id === el.value && b.worldId === wid(); });
    if (!board || board === cur) return;
    cur = board; resetBoard(); return render();
  });
  WF.action('board-export', function () {
    if (!current(cur)) return;
    const board = clone(cur);
    const lines = [board.name, ''];
    board.cards.forEach(function (c) { lines.push(c.text || '', ''); });
    board.connections.forEach(function (c) {
      const from = board.cards.find(function (card) { return card.id === c.from; });
      const to = board.cards.find(function (card) { return card.id === c.to; });
      if (from && to) lines.push(from.text + ' → ' + to.text + (c.label ? ' (' + c.label + ')' : ''));
    });
    return WF.download((board.name || WF.t('灵感板')).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') + '.txt', lines.join('\n'), 'text/plain;charset=utf-8');
  });
  WF.action('board-add-card', function () { return createCard(cur, 100 + Math.random() * 200, 100 + Math.random() * 200, '新卡片', '#7c6cff', 'note'); });
  WF.action('board-add-entry-card', async function () {
    const board = cur;
    if (!current(board)) return;
    const es = await WF.db.peekRaw('entries');
    if (!current(board)) return;
    const mine = es.filter(function (e) { return e.worldId === board.worldId; });
    const res = await WF.openFormModal({ title: '📖 添加条目卡', fields: [{ name: 'entry', label: '选择条目', type: 'select', required: true, options: mine.map(function (e) { return { value: e.id, label: e.type + ' · ' + e.name }; }) }], submitText: '添加' });
    if (!res || !current(board)) return;
    const en = mine.find(function (e) { return e.id === res.entry; });
    if (en) return createCard(board, 100 + Math.random() * 300, 100 + Math.random() * 200, en.name, WF.typeColor(en.type) || '#7c6cff', 'entry', en.id);
  });
  WF.action('board-card-click', async function (el) {
    const board = cur;
    if (!current(board)) return;
    const id = el.dataset.id;
    if (suppressedClick === id) { suppressedClick = null; return; }
    if (!board.cards.some(function (c) { return c.id === id; })) return;
    if (connecting) {
      const fromId = connecting.fromId; connecting = null;
      if (id !== fromId && board.cards.some(function (c) { return c.id === fromId; }) && !board.connections.some(function (c) { return c.from === fromId && c.to === id; })) {
        board.connections.push({ id: WF.uid(), from: fromId, to: id, label: '', color: '#7c6cff' });
        await persist(board);
      }
      if (!current(board)) return;
    }
    selectedCard = id; return render();
  });
  WF.action('board-card-del', async function () {
    const board = cur, id = selectedCard;
    if (!current(board) || !id) return;
    board.cards = board.cards.filter(function (c) { return c.id !== id; });
    board.connections = board.connections.filter(function (c) { return c.from !== id && c.to !== id; });
    selectedCard = null; connecting = null;
    await persist(board);
    if (current(board)) return render();
  });
  WF.action('board-card-connect', function () {
    if (!current(cur) || !selectedCard) return;
    connecting = { fromId: selectedCard }; renderLines();
    WF.toast('点击另一张卡片完成连线', 'ok');
  });
  return { render: render };
})();
