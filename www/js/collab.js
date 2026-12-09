/* ============ 世界锻造 · 共创空间（多人在线同步） ============
   依赖 server.js（Node + ws）。会话期间拦截 WF.db 的写入：
   本地增删改 → 广播给房间；远端操作 → 写入本地库并刷新视图。
   冲突策略：按条目级时间戳 Last-Write-Wins。
   未连接时完全不介入，应用保持纯离线可用。 ============ */
WF.collab = (function () {
  const SYNC_STORES = ['worlds', 'entries', 'maps', 'edges', 'entryCovers'];

  let ws = null;
  let code = '';          /* 当前房间码 */
  let name = '';          /* 我的昵称 */
  let uid = WF.uid();     /* 客户端标识（成员列表去重用） */
  let applying = false;   /* 正在应用远端数据（抑制再广播） */
  let members = [];
  let chatLog = [];
  let serverBase = '';    /* 例 192.168.1.100:8766 或 wss://your.domain.com */
  let roomPass = '';       /* 当前房间密码（重连时要用） */


  /* ---------- 拦截 WF.db（保存原始实现） ---------- */
  const rawPut = WF.db.put, rawPutMany = WF.db.putMany,
        rawDel = WF.db.del, rawDelWhere = WF.db.delWhere, rawAll = WF.db.all;

  function active() { return !!(ws && ws.readyState === 1 && code); }
  function send(obj) { if (active()) { try { ws.send(JSON.stringify(obj)); } catch (e) {} } }
  /* 房间建立前的握手消息（create/join）不能走 active() 守卫——此时 code 还没拿到 */
  function sendHandshake(obj) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch (e) {} } }

  /* 房间绑定的世界 id：房间只同步这一个世界，其他世界的本地改动绝不外泄（防世界观互相渗透） */
  let roomWorldId = '';

  function sendOp(store, id, data) {
    if (!active() || applying) return;
    if (SYNC_STORES.indexOf(store) === -1) return;
    /* 世界作用域过滤：条目/地图/关系只推房间世界；worlds 只推房间世界本尊 */
    if (roomWorldId) {
      if (store === 'worlds' && data && data.id !== roomWorldId) return;
      if (store !== 'worlds' && data && data.worldId && data.worldId !== roomWorldId) return;
    }
    /* 用数据自身的 updatedAt 作为版本：重连补发旧数据时服务器可按 LWW 正确忽略 */
    const ts = (data && data.updatedAt) || Date.now();
    send({ t: 'op', op: { s: store, k: id, d: data || null, ts: ts, by: name } });
  }

  WF.db.put = async function (store, obj) {
    const r = await rawPut(store, obj);
    sendOp(store, obj && obj.key != null && store === 'meta' ? null : (obj && obj.id), obj);
    return r;
  };
  WF.db.putMany = async function (store, arr) {
    const r = await rawPutMany(store, arr || []);
    (arr || []).forEach(function (o) { sendOp(store, o && o.id, o); });
    return r;
  };
  WF.db.del = async function (store, id) {
    const r = await rawDel(store, id);
    sendOp(store, id, null);
    return r;
  };
  WF.db.delWhere = async function (store, fn) {
    const before = await rawAll(store);
    const targets = before.filter(fn).map(function (o) { return o.id; });
    const n = await rawDelWhere(store, fn);
    targets.forEach(function (id) { sendOp(store, id, null); });
    return n;
  };

  /* ---------- 连接 / 房间 ---------- */
  /* 地址规范化：支持 ws:// wss:// 前缀；IP/localhost 走 ws://，域名默认 wss://（云端） */
  function normalizeServer(input) {
    let s = String(input || '').trim().replace(/\/+$/, '');
    if (!s) return '';
    if (/^wss?:\/\//i.test(s)) return s;
    if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?$/i.test(s) || /^\[?[0-9a-f:]+\]?(:\d+)?$/i.test(s)) return 'ws://' + s;
    return 'wss://' + s;
  }
  function wsUrl() {
    return normalizeServer(serverBase);
  }

  let userLeaving = false;  /* 主动退出时不触发自动重连 */
  let reconnectTimer = null;
  let keepAliveTimer = null;

  function disconnect(silent) {
    userLeaving = true;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    stopKeepAlive();
    if (ws) { try { ws.close(); } catch (e) {} ws = null; }
    code = ''; members = []; chatLog = []; roomWorldId = '';
    if (!silent) { WF.toast('已退出共创房间'); render(); }
    setStatusDot();
  }

  function stopKeepAlive() {
    if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
  }
  function startKeepAlive() {
    stopKeepAlive();
    /* 应用层心跳：20s 一次，防止后台标签页/中间设备静默断链 */
    keepAliveTimer = setInterval(function () {
      if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify({ t: 'ping' })); } catch (e) {} }
    }, 20000);
  }

  /* 断线自动重连：指数退避，最多 6 次；成功后双向合并。
     reconnecting 守卫防止旧 socket 的 close 事件叠加重连链 */
  let reconnecting = false;
  function scheduleReconnect() {
    if (userLeaving || !code || reconnecting) return;
    reconnecting = true;
    let attempt = 0;
    const tryOnce = function () {
      if (userLeaving || !code) { reconnecting = false; return; }
      attempt++;
      if (attempt > 10) {
        reconnecting = false;
        WF.toast('重连失败（已重试 10 次）。可稍后手动重新加入（房间码 ' + code + '）', 'warn');
        code = ''; members = []; render(); setStatusDot(); return;
      }
      WF.toast('连接断开，正在重连（' + attempt + '/10）…', 'warn');
      connect().then(function () {
        reconnecting = false;
        sendHandshake({ t: 'join', uid: uid, name: name, code: code, pass: roomPass });
        /* joined 回执到达后 pushLocalNewer 会把离线期间的本地改动推上去 */
      }).catch(function () {
        reconnectTimer = setTimeout(tryOnce, Math.min(2000 * attempt, 15000));
      });
    };
    reconnectTimer = setTimeout(tryOnce, 1500);
  }

  /* 重连后：把本地比服务器新的数据推上去（服务器按 LWW 决定去留）——只推房间世界的数据 */
  async function pushLocalNewer() {
    if (!active()) return;
    for (const store of SYNC_STORES) {
      const arr = await rawAll(store);
      for (const item of arr) {
        if (!item || !item.id) continue;
        if (roomWorldId) {
          if (store === 'worlds' && item.id !== roomWorldId) continue;
          if (store !== 'worlds' && item.worldId && item.worldId !== roomWorldId) continue;
        }
        sendOp(store, item.id, item);
      }
    }
  }

  function connect() {
    return new Promise(function (res, rej) {
      /* 换新连接前摘掉旧 socket 的回调，避免其 close 触发重连/状态清空 */
      if (ws) { ws.onclose = null; ws.onmessage = null; ws.onerror = null; try { ws.close(); } catch (e) {} }
      try { ws = new WebSocket(wsUrl()); } catch (e) { rej(e); return; }
      const timer = setTimeout(function () { try { ws.close(); } catch (e) {} rej(new Error('连接超时')); }, 6000);
      ws.onopen = function () { clearTimeout(timer); res(); };
      ws.onerror = function () { clearTimeout(timer); rej(new Error('无法连接 ' + serverBase)); };
      ws.onclose = function () {
        stopKeepAlive();
        if (userLeaving) return;
        if (code) { scheduleReconnect(); setStatusDot(); }
      };
      ws.onmessage = onMessage;
    });
  }

  async function packCurrentWorld() {
    const wid = WF.app.worldId;
    if (!wid) return null;
    const w = await WF.db.get('worlds', wid);
    if (!w) return null;
    return {
      worlds: [w],
      entries: (await rawAll('entries')).filter(function (e) { return e.worldId === wid; }),
      maps: (await rawAll('maps')).filter(function (m) { return m.worldId === wid; }).map(function (m) { return Object.assign({}, m, { image: '' }); }),
      edges: (await rawAll('edges')).filter(function (x) { return x.worldId === wid; })
    };
  }

  async function createRoom() {
    userLeaving = false;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    serverBase = (document.getElementById('collab-server') || {}).value || serverBase;
    name = (document.getElementById('collab-name') || {}).value || name;
    const pass = (document.getElementById('collab-pass-create') || {}).value || '';
    if (!serverBase) { WF.toast('请填写服务器地址', 'warn'); return; }
    if (!name) { WF.toast('请填写你的昵称', 'warn'); return; }
    const snap = await packCurrentWorld();
    if (!snap) { WF.toast('请先选择或创建一个世界，再开房间', 'warn'); return; }
    roomWorldId = WF.app.worldId; /* 房间绑定当前世界：只同步它 */
    try { await connect(); } catch (e) { WF.toast(e.message, 'warn'); return; }
    roomPass = pass;
    await WF.db.metaSet('collabLast', { server: serverBase, name: name });
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    sendHandshake({ t: 'create', uid: uid, name: name, pass: pass, snap: snap, ts: Date.now() });
    /* joined 回执在 onMessage 里处理 */
  }

  async function joinRoom() {
    userLeaving = false;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    serverBase = (document.getElementById('collab-server') || {}).value || serverBase;
    name = (document.getElementById('collab-name') || {}).value || name;
    let rc = (document.getElementById('collab-code') || {}).value || '';
    rc = rc.trim().toUpperCase();
    const pass = (document.getElementById('collab-pass-join') || {}).value || '';
    if (!serverBase) { WF.toast('请填写服务器地址', 'warn'); return; }
    if (!name) { WF.toast('请填写你的昵称', 'warn'); return; }
    if (rc.length < 4) { WF.toast('请填写 6 位房间码', 'warn'); return; }
    try { await connect(); } catch (e) { WF.toast(e.message, 'warn'); return; }
    roomPass = pass;
    await WF.db.metaSet('collabLast', { server: serverBase, name: name });
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    sendHandshake({ t: 'join', uid: uid, name: name, code: rc, pass: pass });
  }

  /* ---------- 入站消息（串行化：上一条完全处理完才处理下一条，避免 joined/members 竞态） ---------- */
  let msgChain = Promise.resolve();
  function onMessage(ev) {
    let m = null;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    msgChain = msgChain.then(function () { return handleMsg(m); })
      .catch(function (e) { console.warn('消息处理失败:', m.t, e); });
  }

  async function handleMsg(m) {
    if (m.t === 'joined') {
      const isRejoin = !!code && code === m.code;
      userLeaving = false;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      code = m.code;
      startKeepAlive();
      await applySnapshot(m.snapshot || {});
      if (isRejoin) await pushLocalNewer();   /* 重连：把离线期间的本地改动推上去 */
      chatLog = m.chat || [];
      members = m.members || [];
      WF.toast('已进入共创房间 ' + code + '（' + members.length + ' 人在线）', 'ok');
      render();
      setStatusDot();
      return;
    }

    if (m.t === 'op') {
      applyOp(m.op || {});
      return;
    }

    if (m.t === 'members') {
      const joinedSomeone = m.list.length > members.length;
      members = m.list || [];
      if (joinedSomeone && members.length > 1) {
        const latest = members[members.length - 1];
        if (latest && latest.id !== uid) WF.toast('👥 ' + (latest.name || '有人') + ' 加入了房间', 'ok');
      }
      renderMembers();
      return;
    }

    if (m.t === 'chat') {
      chatLog.push(m.chat || { from: '?', text: '' });
      if (chatLog.length > 50) chatLog = chatLog.slice(-50);
      renderChat();
      return;
    }

    if (m.t === 'error') { WF.toast(m.msg || '房间错误', 'warn'); disconnect(true); }
  }

  async function applySnapshot(snap) {
    applying = true;
    try {
      let snapWorldId = '';
      /* 房间世界 = 快照中的第一条世界记录；旧版房间可能混入多个世界的数据，按此过滤 */
      const worldArr = Array.isArray(snap.worlds) ? snap.worlds : [];
      if (worldArr.length && worldArr[0] && worldArr[0].id) snapWorldId = worldArr[0].id;
      roomWorldId = snapWorldId;
      for (const store of SYNC_STORES) {
        let arr = Array.isArray(snap[store]) ? snap[store] : [];
        /* 世界作用域过滤：只接收房间世界的数据（worlds 只保留房间世界本尊） */
        if (snapWorldId) {
          arr = arr.filter(function (d) {
            if (!d) return false;
            if (store === 'worlds') return d.id === snapWorldId;
            return !d.worldId || d.worldId === snapWorldId;
          });
        }
        if (!arr.length) continue;
        /* LWW 保护：本地更新时间戳更新的条目不被远端快照覆盖（重连合并场景） */
        const locals = await rawAll(store);
        const localMap = {};
        locals.forEach(function (l) { if (l && l.id) localMap[l.id] = l; });
        const toWrite = arr.filter(function (d) {
          if (!d || !d.id) return false;
          const local = localMap[d.id];
          return !local || ((d.updatedAt || 0) >= (local.updatedAt || 0));
        });
        if (toWrite.length) await rawPutMany(store, toWrite);
        if (store === 'worlds' && toWrite[0]) snapWorldId = toWrite[0].id;
      }
      roomWorldId = snapWorldId;
      if (roomWorldId && WF.app.worldId !== roomWorldId) await WF.app.setWorld(roomWorldId);
    } catch (e) { console.warn('快照应用失败:', e); }
    applying = false;
    WF.sync.notify();
  }

  async function applyOp(op) {
    if (SYNC_STORES.indexOf(op.s) === -1 || !op.k) return;
    /* 防御：房间外的世界数据一律拒收（旧版客户端可能仍会广播） */
    if (roomWorldId && op.d) {
      if (op.s === 'worlds' && op.d.id !== roomWorldId) return;
      if (op.s !== 'worlds' && op.d.worldId && op.d.worldId !== roomWorldId) return;
    }
    applying = true;
    try {
      if (op.d) await rawPut(op.s, op.d);
      else await rawDel(op.s, op.k);
    } catch (e) { console.warn('远端操作应用失败:', e); }
    applying = false;
    WF.sync.notify();
  }

  /* ---------- 面板渲染 ---------- */
  function esc(s) { return WF.esc(s); }

  async function render() {
    const v = document.getElementById('view-collab');
    if (!v) return;
    if (!active()) {
      const last = await WF.db.metaGet('collabLast') || {};
      const defServer = location.protocol.startsWith('http') ? location.host : (last.server || '');
      /* 邀请链接 hash 预填：#join=房间码 */
      const mJoin = location.hash.match(/join=([A-Za-z0-9]{4,8})/);
      const invitedCode = mJoin ? mJoin[1].toUpperCase() : '';
      let banner = '';
      if (invitedCode) {
        banner = '<div class="collab-invite-banner">📨 收到加入邀请：房间 <b>' + esc(invitedCode) + '</b>' +
          '（服务器 ' + esc(defServer) + '）——填好昵称后点「加入房间」即可</div>';
      }
      let roomListHtml = '';
      if (defServer) {
        roomListHtml = '<div class="collab-btnrow"><button class="btn small" data-action="collab-list-rooms">🔍 查看该服务器上的房间</button><div id="collab-roomlist"></div></div>';
      }
      v.innerHTML =
        '<div class="collab-wrap">' +
        '<div class="page-head"><h2>🤝 共创空间</h2><p>和朋友实时共建同一个世界：一人开房间，其他人凭房间码加入，条目 / 地图 / 关系的改动实时同步给所有人。支持局域网与云端部署。</p></div>' +
        '<div class="card collab-card">' +
        banner +
        '<label class="dlg-label">服务器地址' +
        '<input type="text" id="collab-server" value="' + esc(defServer) + '" placeholder="局域网：192.168.1.100:8766 ｜ 云端：wss://你的域名"></label>' +
        '<label class="dlg-label">你的昵称' +
        '<input type="text" id="collab-name" value="' + esc(last.name || '') + '" placeholder="朋友们看到的称呼"></label>' +
        '<div class="collab-btnrow">' +
        '<label class="dlg-label">房间密码（可选，防陌生人）' +
        '<input type="text" id="collab-pass-create" placeholder="留空 = 无密码"></label>' +
        '<button class="btn primary" data-action="collab-create">🏠 用当前世界开房间</button>' +
        '</div>' +
        '<div class="collab-joinrow">' +
        '<input type="text" id="collab-code" maxlength="6" placeholder="房间码" style="text-transform:uppercase" value="' + esc(invitedCode) + '">' +
        '<input type="text" id="collab-pass-join" placeholder="密码（如有）">' +
        '<button class="btn" data-action="collab-join">🚪 加入房间</button>' +
        '</div>' +
        roomListHtml +
        '<div class="help-md collab-help">' +
        '<p><b>局域网（最快上手）：</b> 房主电脑运行 <code>node server.js</code>，选好世界并开房间，' +
        '朋友填入房主的局域网地址（启动时会打印）+ 房间码加入。</p>' +
        '<p><b>云端（跨互联网）：</b> 把 <code>server.js</code> 部署到云服务器或免费 PaaS，' +
        '地址填 <code>wss://你的域名</code>（域名自动走加密 wss）。房主无需开机，云端 7×24 在线。部署教程见项目 <code>deploy/DEPLOY.md</code>。</p>' +
        '<p>⚠️ 同步按「后写的算」合并冲突；房间无人后自动落盘，凭房间码可再聚。公开部署请务必设房间密码。</p>' +
        '</div>' +
        '</div></div>';
      return;
    }

    /* 已连接面板 */
    v.innerHTML =
      '<div class="collab-wrap">' +
      '<div class="page-head"><h2>🤝 共创空间</h2><p>在线同步中 —— 所有改动实时广播给房间里的每个人。</p></div>' +
      '<div class="card collab-card collab-live">' +
      '<div class="collab-roomline">' +
      '<span class="collab-code-label">房间码</span>' +
      '<span class="collab-code" id="collab-code-big">' + esc(code) + '</span>' +
      '<button class="btn small" data-action="collab-copy">📋 复制</button>' +
      '<button class="btn small" data-action="collab-invite">🔗 邀请</button>' +
      '<button class="btn small danger" data-action="collab-leave">退出</button>' +
      '</div>' +
      '<div class="collab-sec"><div class="box-label">在线成员（<span id="collab-mcount">' + members.length + '</span>）</div>' +
      '<div class="collab-members" id="collab-members"></div></div>' +
      '<div class="collab-sec"><div class="box-label">房间聊天</div>' +
      '<div class="collab-chat" id="collab-chat"></div>' +
      '<div class="collab-chatrow">' +
      '<input type="text" id="collab-chat-input" placeholder="说点什么…（回车发送）">' +
      '<button class="btn small" data-action="collab-send">发送</button>' +
      '</div></div>' +
      '</div></div>';
    renderMembers();
    renderChat();
    const ci = document.getElementById('collab-chat-input');
    if (ci) ci.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); WF.actions['collab-send'](); }
    });
  }

  function renderMembers() {
    const box = document.getElementById('collab-members');
    const cnt = document.getElementById('collab-mcount');
    if (cnt) cnt.textContent = members.length;
    if (!box) return;
    box.innerHTML = members.map(function (m) {
      const me = m.id === uid;
      return '<span class="collab-member' + (me ? ' me' : '') + '">' +
        (me ? '🧑‍💻 ' : '👤 ') + esc(m.name || '匿名') + (me ? '（我）' : '') + '</span>';
    }).join('') || '<span class="muted">暂无成员</span>';
  }

  function renderChat() {
    const box = document.getElementById('collab-chat');
    if (!box) return;
    box.innerHTML = chatLog.map(function (c) {
      return '<div class="collab-msg"><b>' + esc(c.from) + '：</b>' + esc(c.text) + '</div>';
    }).join('') || '<div class="muted">还没有消息，打个招呼吧～</div>';
    box.scrollTop = box.scrollHeight;
  }

  function setStatusDot() {
    const btn = document.querySelector('.nav-btn[data-view="collab"]');
    if (btn) btn.classList.toggle('live', active());
  }

  /* ---------- 动作注册 ---------- */
  WF.action('collab-create', function () { createRoom(); });
  WF.action('collab-join', function () { joinRoom(); });
  WF.action('collab-leave', function () { disconnect(); });
  /* 生成局域网邀请链接（含全部 LAN IP 变体） */
  WF.action('collab-invite', async function () {
    if (!active()) { WF.toast('先开房间再生成邀请', 'warn'); return; }
    let ips = [];
    try {
      const r = await fetch('/api/info');
      const info = await r.json();
      ips = info.ips || [];
    } catch (e) { /* 非同源时取不到，退化为当前 host */ }
    const proto = 'http://';
    const port = location.port || '';
    const links = [];
    if (ips.length) ips.forEach(function (ip) { links.push(proto + ip + (port ? ':' + port : '') + '/#join=' + code); });
    links.push(location.origin + '/#join=' + code);
    const primary = links[0];
    const html = '<div class="help-md collab-help">' +
      '<p>把这个链接发给同一局域网的朋友（微信/QQ 均可），打开后自动填好房间码：</p>' +
      links.map(function (lk, i) { return '<p style="word-break:break-all"><b>' + (i === 0 ? '推荐' : '备用') + '：</b><code>' + esc(lk) + '</code></p>'; }).join('') +
      '<p>手机 App 用户：直接在共创空间填服务器地址 <code>' + esc(serverBase || (location.host)) + '</code> 与房间码 <code>' + esc(code) + '</code>。</p>' +
      '</div>';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(primary).catch(function () {});
    }
    WF.actionDialog('📨 邀请朋友加入「' + esc(code) + '」', html, [
      { label: '关闭', value: null, kind: 'primary' }
    ]);
  });

  /* 查看服务器上的活跃房间 */
  WF.action('collab-list-rooms', async function () {
    const box = document.getElementById('collab-roomlist');
    const srv = (document.getElementById('collab-server') || {}).value || serverBase;
    if (!box) return;
    box.innerHTML = '<div class="collab-muted">查询中…</div>';
    try {
      const resp = await fetch((srv.startsWith('http') ? srv.replace(/\/+$/, '') : 'http://' + srv) + '/api/rooms');
      const data = await resp.json();
      const list = data.rooms || [];
      if (!list.length) { box.innerHTML = '<div class="collab-muted">该服务器暂无活跃房间</div>'; return; }
      box.innerHTML = '<div class="collab-muted">活跃房间：</div>' + list.map(function (r2) {
        return '<div class="collab-roomrow" data-code="' + esc(r2.code) + '">' +
          '<b>' + esc(r2.code) + '</b> · ' + esc(r2.worldName || '未知世界') +
          ' · ' + r2.members + ' 人' + (r2.hasPass ? ' 🔒' : '') +
          ' <button class="btn small" data-action="collab-pick-room" data-code="' + esc(r2.code) + '" data-pass="' + (r2.hasPass ? '1' : '') + '">填入</button></div>';
      }).join('');
    } catch (e) {
      box.innerHTML = '<div class="collab-muted">查询失败：' + esc(String(e).slice(0, 80)) + '</div>';
    }
  });

  WF.action('collab-pick-room', function (el) {
    const inp = document.getElementById('collab-code');
    if (inp) { inp.value = el.dataset.code; inp.focus(); }
  });

  WF.action('collab-copy', function () {
    const text = '【世界锻造·共创房间】房间码 ' + code + '，服务器 ' + serverBase + '。打开世界锻造 → 共创空间，填入即可加入！';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { WF.toast('房间信息已复制，发给朋友吧', 'ok'); },
        function () { WF.toast('复制失败，请手动记录：' + code, 'warn'); });
    } else { WF.toast('房间码：' + code + '（请手动记录）'); }
  });
  WF.action('collab-send', function () {
    const el = document.getElementById('collab-chat-input');
    if (!el) return;
    const text = el.value.trim();
    if (!text) return;
    send({ t: 'chat', name: name, text: text });
    chatLog.push({ from: name, text: text, ts: Date.now() });
    el.value = '';
    renderChat();
  });

  return { render: render };
})();
