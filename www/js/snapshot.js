/* ============ 世界锻造 · 自动快照（数据安全闭环） ============
   回收站保「删除」，快照保「改坏」：每天首次打开时把当前世界的
   world + entries + edges + 故事大纲（纯文本，不含地图大图）打包存入 meta，
   环形保留最近 3 份；设置页可查看与一键恢复。 ============ */
(function () {
  const RING = 3;
  const INTERVAL = 24 * 3600 * 1000;   /* 每 24h 一次 */
  const PREFIX = 'snap_';
  const LAST = 'snapLastAt_';

  async function takeSnapshot(wid, force) {
    if (!wid) return 0;
    const last = (await WF.db.metaGet(LAST + wid)) || 0;
    if (!force && Date.now() - last < INTERVAL) return 0;
    const [world, entries, edges, outline] = await Promise.all([
      WF.db.get('worlds', wid),
      WF.db.all('entries'),
      WF.db.all('edges'),
      WF.db.metaGet('storyOutline_' + wid)
    ]);
    if (!world) return 0;
    const snap = {
      at: Date.now(),
      world: world,
      entries: entries.filter(function (e) { return e.worldId === wid; }).map(function (e) {
        /* 剥离封面/缩略图/图集大图（体积大头）：恢复时保留当前封面与图集，快照为文本级回滚 */
        const c = Object.assign({}, e); delete c.cover; delete c.coverThumb;
        if (Array.isArray(c.gallery) && c.gallery.length) c.galleryCount = c.gallery.length; delete c.gallery;
        return c;
      }),
      edges: edges.filter(function (x) { return x.worldId === wid; }),
      outline: outline || null
    };
    /* 环形：取出当前世界已有的快照，丢最旧的，塞入新的 */
    const metas = await WF.db.all('meta');
    const mine = metas.filter(function (m) {
      const k = String(m.key);
      return k.indexOf(PREFIX) === 0 && k.slice(PREFIX.length).indexOf(wid) !== -1;
    }).sort(function (a, b) { return (b.value && b.value.at || 0) - (a.value && a.value.at || 0); });
    const slot = mine.length >= RING ? mine[RING - 1].key : (PREFIX + wid + '_' + Date.now());
    await WF.db.metaSet(slot, snap);
    await WF.db.metaSet(LAST + wid, Date.now());
    return snap.entries.length;
  }

  WF.snapshotList = async function (wid) {
    wid = wid || WF.app.worldId;
    const metas = await WF.db.all('meta');
    return metas.filter(function (m) {
      const k = String(m.key);
      return k.indexOf(PREFIX) === 0 && k.slice(PREFIX.length).indexOf(wid || '') !== -1 && m.value && m.value.world;
    }).map(function (m) {
      return { key: m.key, at: m.value.at, entryCount: (m.value.entries || []).length, edgeCount: (m.value.edges || []).length, bytes: JSON.stringify(m.value).length };
    }).sort(function (a, b) { return b.at - a.at; });
  };

  /* 恢复：把快照里的条目/关系写回世界（按 id 覆盖；快照里没有的现存条目不动——只做安全合并回滚） */
  WF.snapshotRestore = async function (key) {
    const snap = (await WF.db.metaGet(key));
    if (!snap) return { ok: false, why: '快照不存在' };
    const wid = snap.world.id;
    if (!(await WF.db.get('worlds', wid))) return { ok: false, why: '原世界已被删除，请先重新创建同名世界再恢复' };
    let n = 0;
    for (const e of (snap.entries || [])) {
      const cur = await WF.db.get('entries', e.id);
      /* 只恢复比当前记录旧的改写：快照场景是「改坏了」，直接以快照为准 */
      if (!cur || cur.updatedAt <= Date.now()) {
          /* 封面/图集以当前为准（快照已剥离大图）：文本级回滚 */
          const current = cur || {};
          const merged = Object.assign({}, e, { worldId: wid, cover: current.cover || '', coverThumb: current.coverThumb || '' });
          if (Array.isArray(current.gallery)) merged.gallery = current.gallery;
          delete merged.galleryCount;
          await WF.db.put('entries', merged); n++;
        }
    }
    for (const x of (snap.edges || [])) {
      await WF.db.put('edges', Object.assign({}, x, { worldId: wid }));
      n++;
    }
    if (snap.outline) await WF.db.metaSet('storyOutline_' + wid, snap.outline);
    if (WF.wiki && WF.wiki.clearMapsIndex) WF.wiki.clearMapsIndex();
    await WF.app.touchWorld();
    return { ok: true, restored: n };
  };

  WF.snapshotTake = takeSnapshot;

  WF.action('snapshot-open', async function () {
    const list = await WF.snapshotList();
    const fmt = function (n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB'; };
    const rows = list.map(function (s) {
      return '<div style="display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px dashed var(--border)">' +
        '<span style="flex:1">🕐 <b>' + WF.fmtDate(s.at) + '</b> <span class="e-sub">' + s.entryCount + ' 条目 · ' + s.edgeCount + ' 关系 · ' + fmt(s.bytes) + '</span></span>' +
        '<button class="btn small primary" data-action="snapshot-restore" data-key="' + WF.esc(s.key) + '">↩️ 恢复</button></div>';
    }).join('');
    const html = list.length
      ? '<p>每个世界保留最近 <b>3</b> 份每日快照（条目/关系/大纲，不含地图图片）。</p><p class="e-sub">恢复会以快照内容覆盖现存同名条目——适合「批量改坏了想回滚」的场景。</p>' + rows
      : '<p>还没有快照。每天首次打开应用时会自动为当前世界生成一份（保留最近 3 份）。</p>';
    WF.actionDialog('🗂️ 自动快照', html, [{ label: '关闭', value: null, kind: 'ghost' }]);
  });
  WF.action('snapshot-restore', async function (el) {
    const ok = await WF.confirm('以快照内容覆盖当前世界的同名条目与关系？现存但快照中没有的条目不受影响。');
    if (!ok) return;
    const r = await WF.snapshotRestore(el.dataset.key);
    if (!r.ok) { WF.toast('恢复失败：' + r.why, 'warn'); return; }
    WF.toast('已恢复 ' + r.restored + ' 条记录', 'ok');
    document.getElementById('wf-dialog').close();
    if (WF.app && WF.app.refresh) WF.app.refresh();
  });
})();
