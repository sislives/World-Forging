/* ============ 世界锻造 · 数据层（IndexedDB + 会话缓存 + 轻量索引 + 多窗口实时同步） ============ */
WF.db = (function () {
  const STORES = ['worlds', 'entries', 'maps', 'edges', 'meta', 'entryCovers', 'trash', 'entryIndex'];
  let db = null, opening = null;

  /* ---------- 会话级缓存 ----------
     entries / maps / edges 的整表读取是最热路径（每次视图渲染都会发生），
     IndexedDB 每次都要整表反序列化；这里加一层内存缓存：
     · 读：命中缓存，返回 structuredClone 深拷贝——调用方随便改也不会写脏缓存；
     · 写：本模块任何针对这三张表的写操作立即整体失效（写少读多，绝对一致）；
     · 跨窗口：监听 WF.sync，其他标签页有写入时同样失效。 */
  const CACHED = { entries: 1, maps: 1, edges: 1, entryIndex: 1 };
  const cache = {};   /* store -> { ready: Promise, raw: Array, idx: Map(id→obj) } */
  const clone = (typeof structuredClone === 'function')
    ? function (o) { return structuredClone(o); }
    : function (o) { return JSON.parse(JSON.stringify(o)); };
  function bust(store) { if (CACHED[store]) cache[store] = null; }
  /* 批量写模式：长循环期间抑制跨窗口广播（渲染风暴），结束时统一广播一次 */
  let bulkMode = false;
  function bustAll() { Object.keys(CACHED).forEach(function (s) { cache[s] = null; }); }

  function ensureCache(store) {
    if (cache[store]) return cache[store].ready.then(function () { return cache[store]; });
    const entry = { ready: null, raw: [], idx: new Map() };
    cache[store] = entry;
    entry.ready = (async function () {
      await open();
      let arr;
      try { arr = await req(tx(store, 'readonly').getAll()); }
      catch (e) { arr = []; }
      entry.raw = arr;
      entry.idx = new Map();
      arr.forEach(function (o) { entry.idx.set(o.id, o); });
    })().catch(function (e) { cache[store] = null; throw e; });
    return entry.ready.then(function () { return entry; });
  }

  /* ---------- 缓存增量维护（万级极限工程）----------
     写操作不再整体失效缓存，而是原位更新：单条保存后下一次渲染不再整表冷读
     （10k 条目冷读 881ms × 每次 render 曾是隐藏巨坑）。raw 中的对象是规范副本。 */
  function applyUpsert(store, obj) {
    const c = cache[store];
    if (!c || !obj || !obj.id) return;
    const cur = c.idx.get(obj.id);
    if (cur !== undefined) {
      const pos = c.raw.indexOf(cur);
      if (pos >= 0) c.raw[pos] = obj; else c.raw.push(obj);
    } else {
      c.raw.push(obj);
    }
    c.idx.set(obj.id, obj);
  }
  function applyRemove(store, id) {
    const c = cache[store];
    if (!c || !id) return;
    const cur = c.idx.get(id);
    if (cur !== undefined) {
      const pos = c.raw.indexOf(cur);
      if (pos >= 0) c.raw.splice(pos, 1);
      c.idx.delete(id);
    }
  }

  /* 本页写钩子（WF.sync 只通知其他窗口，本页订阅方需要同步感知自己的写）：
     put/putMany/del/delWhere/clearAll 后携带 (store, obj|id, kind) 触发。
     用于派生缓存的增量维护（如 wiki 搜索 haystack），异常绝不影响写主路径 */
  const writeCbs = [];
  function notifyWrite(store, obj, kind) {
    for (let i = 0; i < writeCbs.length; i++) { try { writeCbs[i](store, obj, kind); } catch (e) {} }
  }

  function open() {
    if (db) return Promise.resolve();
    if (opening) return opening;
    opening = new Promise(function (res, rej) {
      /* 超时保护：8 秒内未打开则强制重试 */
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) {
          settled = true;
          rej(new Error('IndexedDB 打开超时（8s）——请清除浏览器数据后重试'));
        }
      }, 8000);

      function doOpen(version) {
        var r = version ? indexedDB.open('worldforge', version) : indexedDB.open('worldforge');
        r.onupgradeneeded = function () {
          var d = r.result;
          STORES.forEach(function (s2) {
            if (!d.objectStoreNames.contains(s2)) {
              d.createObjectStore(s2, { keyPath: s2 === 'meta' ? 'key' : 'id' });
            }
          });
        };
        r.onsuccess = function () {
          if (settled) { r.result.close(); return; }
          const d = r.result;
          d.onversionchange = function () { d.close(); if (db === d) { db = null; opening = null; } };
          /* 老库缺 store 补齐：versionless open 不触发 upgrade，这里检测后主动升一级 */
          const missing = STORES.filter(function (s2) { return !d.objectStoreNames.contains(s2); });
          if (missing.length) {
            const ver = d.version;
            d.close();
            doOpen(ver + 1);
            return;
          }
          settled = true;
          clearTimeout(timer);
          db = d;
          res();
        };
        r.onerror = function () {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          rej(r.error || new Error('IndexedDB 打开失败'));
        };
        r.onblocked = function () {
          /* 版本升级被其他连接阻塞——不超时，等它关闭 */
          console.warn('DB 升级被阻塞，等待其他标签页关闭…');
        };
      }

      /* 第一次尝试：不指定版本（打开现有版本，避免升级阻塞） */
      doOpen(null);
    }).catch(function (e) {
      opening = null;
      throw e;
    });
    return opening;
  }


  function req(r) {
    return new Promise(function (res, rej) {
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }

  function tx(store, mode) { return db.transaction(store, mode).objectStore(store); }

  async function all(store) {
    if (!CACHED[store]) { await open(); return req(tx(store, 'readonly').getAll()); }
    const c = await ensureCache(store);
    return c.raw.map(clone);
  }

  async function get(store, id) {
    if (!CACHED[store]) { await open(); return req(tx(store, 'readonly').get(id)); }
    const c = await ensureCache(store);
    const o = c.idx.get(id);
    return o ? clone(o) : null;
  }

  async function put(store, obj) {
    await open();
    await req(tx(store, 'readwrite').put(obj));
    if (store === 'entries' && obj && obj.id) {
      await idxPut(obj);
      if (CACHED[store]) applyUpsert(store, obj);   /* 原位更新，不整表失效 */
    } else {
      bust(store);
    }
    notifyWrite(store, obj, 'put');
    WF.sync.notify();
    return obj;
  }

  async function putMany(store, arr) {
    await open();
    if (!arr || !arr.length) return;
    await new Promise(function (res, rej) {
      const t = db.transaction(store, 'readwrite'), os = t.objectStore(store);
      arr.forEach(function (o) { os.put(o); });
      t.oncomplete = res;
      t.onerror = function () { rej(t.error); };
    });
    if (store === 'entries') {
      /* 索引与主数据同一事务风格批量维护 */
      try {
        await new Promise(function (res) {
          const t = db.transaction('entryIndex', 'readwrite'), os = t.objectStore('entryIndex');
          arr.forEach(function (o) { if (o && o.id) os.put(projectEntry(o)); });
          t.oncomplete = res; t.onerror = res; t.onabort = res;
        });
      } catch (eIdx) { /* entryIndex store 可能不存在（低版本 DB），跳过 */ }
      if (CACHED[store]) arr.forEach(function (o) { if (o && o.id) applyUpsert(store, o); });
    } else {
      bust(store);
    }
    arr.forEach(function (o) { notifyWrite(store, o, 'put'); });
    WF.sync.notify();
  }

  async function del(store, id) {
    await open();
    await req(tx(store, 'readwrite').delete(id));
    if (store === 'entries') {
      await idxDel(id);
      if (CACHED[store]) applyRemove(store, id);
    } else {
      bust(store);
    }
    notifyWrite(store, id, 'del');
    WF.sync.notify();
  }

  /* 按条件批量删除（用于级联清理）。读取走缓存（拿的是克隆，删除按 id 定位不受影响） */
  async function delWhere(store, fn) {
    const arr = await all(store);
    const targets = arr.filter(fn);
    await open();
    await new Promise(function (res, rej) {
      const t = db.transaction(store, 'readwrite'), os = t.objectStore(store);
      targets.forEach(function (o) { os.delete(o.id); });
      t.oncomplete = res;
      t.onerror = function () { rej(t.error); };
    });
    if (store === 'entries' && targets.length) {
      try {
        await new Promise(function (res) {
          const t = db.transaction('entryIndex', 'readwrite'), os = t.objectStore('entryIndex');
          targets.forEach(function (o) { os.delete(o.id); });
          t.oncomplete = res; t.onerror = res; t.onabort = res;
        });
      } catch (eIdx) { /* entryIndex store 可能不存在，跳过 */ }
      if (CACHED[store]) targets.forEach(function (o) { applyRemove(store, o.id); });
    }
    if (targets.length) { if (!CACHED[store]) bust(store); targets.forEach(function (t) { notifyWrite(store, t.id, 'del'); }); WF.sync.notify(); }
    return targets.length;
  }

  async function metaGet(key) {
    const row = await get('meta', key);
    return row ? row.value : undefined;
  }
  async function metaSet(key, value) {
    await put('meta', { key: key, value: value });
  }

  /* ---------- 回收站（软删除） ----------
     删除条目/地图/世界时先整体存入 trash，30 天后启动时自动清理；
     恢复时若原 id 已被占用则分配新 id。 */
  const TRASH_TTL = 30 * 24 * 3600 * 1000;
  async function trashPut(kind, data, meta) {
    const rec = { id: WF.uid ? WF.uid() : 't' + Date.now(), kind: kind, data: data, deletedAt: Date.now() };
    if (meta) rec.meta = meta;
    await put('trash', rec);
    return rec;
  }
  async function trashList() {
    const all = await WF.db.all('trash');
    return all.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
  }
  async function trashRestore(id) {
    const rec = await get('trash', id);
    if (!rec) return null;
    const d = rec.data;
    if (rec.kind === 'entry') {
      if (!(await get('worlds', d.worldId))) return { ok: false, why: '所属世界已被删除' };
      if (await get('entries', d.id)) d.id = WF.uid ? WF.uid() : d.id + '-r';
      await put('entries', d);
    } else if (rec.kind === 'map') {
      if (!(await get('worlds', d.worldId))) return { ok: false, why: '所属世界已被删除' };
      if (await get('maps', d.id)) d.id = WF.uid ? WF.uid() : d.id + '-r';
      await put('maps', d);
    } else if (rec.kind === 'world') {
      if (await get('worlds', d.world.id)) d.world.id = WF.uid ? WF.uid() : d.world.id + '-r';
      await put('worlds', d.world);
      for (const e of (d.entries || [])) {
        e.worldId = d.world.id;
        if (await get('entries', e.id)) e.id = WF.uid ? WF.uid() : e.id + '-r';
        await put('entries', e);
      }
    } else return { ok: false, why: '未知类型' };
    await del('trash', id);
    return { ok: true };
  }
  async function trashPurgeOlderThan(ttl) {
    const limit = Date.now() - (ttl || TRASH_TTL);
    const n = await delWhere('trash', function (r) { return r.deletedAt < limit; });
    return n;
  }

  async function clearAll() {
    await open();
    for (const s of STORES) {
      if (s === 'entryCovers' || s === 'trash') continue;   /* 清空数据时保留回收站，给手滑留后悔药 */
      await new Promise(function (res, rej) {
        const t = db.transaction(s, 'readwrite');
        t.objectStore(s).clear();
        t.oncomplete = res;
        t.onerror = function () { rej(t.error); };
      });
    }
    bustAll();
    notifyWrite('*', null, 'bust');
    WF.sync.notify();
  }

  /* ---------- 只读零拷贝扫描（A2）----------
     返回缓存内的原始记录数组：调用方【只许读、不许改】——改了会写脏缓存。
     用于全量扫描型路径（搜索/统计/体检/跳转池），免去逐次深拷贝开销。 */
  async function peekRaw(store) {
    if (!CACHED[store]) { await open(); return req(tx(store, 'readonly').getAll()); }
    const c = await ensureCache(store);
    return c.raw;
  }

  /* ---------- 轻量索引（entryIndex）：列表/分组零 body 读取 ----------
     projectEntry 只保留列表渲染需要的字段（不含 body/cover 大字段） */
  function projectEntry(e) {
    return { id: e.id, worldId: e.worldId, name: e.name, type: e.type, tags: e.tags || [], updatedAt: e.updatedAt || 0, bodyChars: (e.body || '').length };
  }

  /* 索引自愈重建：主数据全量重新投影。返回条目数 */
  async function idxRebuild() {
    await open();
    let entries = [];
    try { entries = await peekRaw('entries'); } catch (e0) { entries = []; }
    try {
      await new Promise(function (res) {
        const t = db.transaction('entryIndex', 'readwrite');
        const os = t.objectStore('entryIndex');
        os.clear();
        entries.forEach(function (e) { if (e && e.id) os.put(projectEntry(e)); });
        t.oncomplete = res; t.onerror = res; t.onabort = res;
      });
    } catch (eIdx) { /* entryIndex store 可能不存在（低版本 DB） */ }
    bust('entryIndex');
    return entries.length;
  }

  /* 单条索引维护：put/del 的 entryIndex 同步（store 缺失时静默跳过，绝不阻塞主写路径） */
  async function idxPut(e) {
    await open();
    try {
      await new Promise(function (res) {
        const t = db.transaction('entryIndex', 'readwrite');
        t.objectStore('entryIndex').put(projectEntry(e));
        t.oncomplete = res; t.onerror = res; t.onabort = res;
      });
    } catch (eIdx) { /* entryIndex store 可能不存在（低版本 DB） */ }
    bust('entryIndex');
  }

  async function idxDel(id) {
    await open();
    try {
      await new Promise(function (res) {
        const t = db.transaction('entryIndex', 'readwrite');
        t.objectStore('entryIndex').delete(id);
        t.oncomplete = res; t.onerror = res; t.onabort = res;
      });
    } catch (eIdx) { /* entryIndex store 可能不存在 */ }
    bust('entryIndex');
  }

  setTimeout(function () { try { WF.sync.setBulkProbe(function () { return bulkMode; }); } catch (e) {} }, 0);

  /* 其他标签页有写入 → 本页三表缓存整体失效（WF.sync 定义于本文件下方，这里延迟挂载） */
  setTimeout(function () { try { WF.sync.onChange(bustAll); } catch (e) { /* 忽略 */ } }, 0);

  return { open: open, all: all, get: get, put: put, putMany: putMany, del: del, delWhere: delWhere, metaGet: metaGet, metaSet: metaSet, clearAll: clearAll,
    beginBulk: function () { bulkMode = true; }, endBulk: function () { bulkMode = false; WF.sync.notify(); },
    onWrite: function (cb) { if (cb) writeCbs.push(cb); },
    trashPut: trashPut, trashList: trashList, trashRestore: trashRestore, trashPurgeOlderThan: trashPurgeOlderThan, TRASH_TTL: TRASH_TTL,
    peekRaw: peekRaw, idxRebuild: idxRebuild, projectEntry: projectEntry, idxPut: idxPut, idxDel: idxDel };
})();

/* 跨窗口实时同步（BroadcastChannel，storage 事件兜底） */
WF.sync = (function () {
  const TAB = Math.random().toString(36).slice(2);
  let bc = null;
  try { bc = new BroadcastChannel('worldforge'); } catch (e) { /* 不支持则仅 storage 兜底 */ }
  const cbs = [];
  /* 批量写期间跳过广播（由 db.bulkMode 控制，经函数避免循环依赖） */
  let bulkProbe = function () { return false; };
  function setBulkProbe(fn) { bulkProbe = fn; }
  function fire() { cbs.forEach(function (cb) { cb(); }); }
  if (bc) bc.onmessage = function (e) { if (!e.data || e.data.tab !== TAB) fire(); };
  window.addEventListener('storage', function (e) { if (e.key === 'wf_sync_ping') fire(); });
  return {
    notify: function () {
      if (bulkProbe()) return;
      if (bc) { try { bc.postMessage({ tab: TAB, ts: Date.now() }); } catch (e) {} }
      try { localStorage.setItem('wf_sync_ping', String(Date.now())); } catch (e) {}
    },
    onChange: function (cb) { cbs.push(cb); },
    setBulkProbe: setBulkProbe
  };
})();

