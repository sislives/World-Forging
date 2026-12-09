/* 原生混合版：由用户发起的旧库迁移与返回键；网页数据层和 origin 保持原样。 */
WF.mobile = (function () {
  'use strict';
  const LOSS_NOTICE = '旧版可能已经丢失 meta（大纲、设置等）和 covers（封面），已丢失的数据无法找回。旧数据库始终保留，不会删除。';
  const state = { opened: false, loading: false, worlds: [], available: false, databaseVersion: null, warnings: 0, error: '', statuses: new Map(), errors: new Map() };
  let busy = false, backBound = false, backBusy = false, lastBack = null;

  function isNative() {
    const cap = window.Capacitor;
    try {
      return !!(cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() :
        typeof cap.getPlatform === 'function' && /^(android|ios)$/.test(cap.getPlatform())));
    } catch (_) { return false; }
  }
  function plugin(name) {
    if (!isNative()) return null;
    const cap = window.Capacitor;
    if (typeof cap.isPluginAvailable === 'function' && !cap.isPluginAvailable(name)) return null;
    if (cap.Plugins && cap.Plugins[name]) return cap.Plugins[name];
    return typeof cap.registerPlugin === 'function' ? cap.registerPlugin(name) : null;
  }
  function legacy() { return plugin('LegacyData'); }
  function statusKey(id) { return 'legacyMigration_' + id; }
  function backupKey(id) { return 'legacyBackup_' + id; }
  function safeError(stage, error) {
    // 原生错误可能包含 SQL、请求头或 Key；只显示阶段和白名单错误类别。
    const labels = { list: '读取旧世界列表失败', export: '读取旧世界原始数据失败', backup: '保存原始备份失败',
      confirm: '无法打开迁移确认', preserve: '原始数据未能保存在完整版，尚未导入',
      guard: '无法读取或记录迁移状态，已停止导入', import: '迁入未完成，可能已写入部分数据，请先检查完整版世界列表',
      mark: '世界已导入，但成功标记保存失败，请勿重复迁移' };
    const names = { QuotaExceededError: '（存储空间不足）', NotAllowedError: '（未获授权）',
      AbortError: '（操作已取消）', InvalidStateError: '（存储暂不可用）', LegacyPackError: '（旧数据格式不完整或世界 ID 不匹配）' };
    return (labels[stage] || '操作未完成') + (names[error && error.name] || '') + '。';
  }
  function packError() { const e = new Error('Invalid legacy pack'); e.name = 'LegacyPackError'; throw e; }
  function validateExport(result, id) {
    const p = result && result.pack;
    if (!p || p.format !== 'worldforge-world' || !p.world || String(p.world.id) !== id ||
      !['entries', 'maps', 'edges', 'meta', 'covers'].every(function (k) { return Array.isArray(p[k]); }) ||
      !result.sourceRows || !['worlds', 'entries', 'maps', 'edges', 'meta'].every(function (k) { return Array.isArray(result.sourceRows[k]); })) packError();
    return p;
  }
  function renderMigrationStatus(root) {
    if (!legacy()) return;
    root = root || document.getElementById('view-settings');
    if (!root) return;
    let card = root.querySelector('#legacy-migration-card');
    if (!card) {
      card = document.createElement('section');
      card.id = 'legacy-migration-card';
      card.className = 'settings-section';
      (root.querySelector('.settings-primary') || root).appendChild(card);
    }
    let html = '<div class="set-card"><h3>从原生测试版迁移数据</h3><p>' + LOSS_NOTICE + '</p>' +
      '<p>仅在你选择后读取或迁入；迁入会创建副本。建议先保存原始备份。</p>' +
      '<button class="btn" data-action="legacy-list"' + (busy || state.loading ? ' disabled' : '') + '>' +
      (state.loading ? '读取中…' : state.opened ? '刷新旧世界列表' : '查看旧世界列表') + '</button>';
    if (state.error) html += '<p role="alert">' + WF.esc(state.error) + '</p>';
    if (state.opened && !state.loading) {
      if (!state.error && !state.worlds.length) html += '<p>' + (state.available ? '未发现可迁移的旧世界。' : '未发现可读取的原生测试版数据。') + '</p>';
      if (state.databaseVersion != null) html += '<p>旧数据库版本：' + WF.esc(state.databaseVersion) + '</p>';
      if (state.warnings) html += '<p>旧库读取报告了 ' + state.warnings + ' 项提示；请保留原始备份。' + LOSS_NOTICE + '</p>';
      state.worlds.forEach(function (w) {
        const status = state.statuses.get(w.id);
        const blocked = status && ['importing', 'failed', 'done'].indexOf(status.state) !== -1;
        html += '<div class="set-card"><h4>' + WF.esc(w.name) + '</h4>';
        if (status) html += '<p role="status">' + WF.esc(status.state === 'done' ? '已迁入完整版；不会重复迁移。' :
          status.error || '上次迁移尚未确认完成；请先检查完整版世界列表，避免重复导入。') + '</p>';
        if (state.errors.has(w.id)) html += '<p role="alert">' + WF.esc(state.errors.get(w.id)) + '</p>';
        html += '<div class="set-row"><button class="btn" data-action="legacy-backup" data-id="' + WF.esc(w.id) + '"' + (busy ? ' disabled' : '') + '>保存原始备份</button>' +
          '<button class="btn primary" data-action="legacy-import" data-id="' + WF.esc(w.id) + '"' + (busy || blocked ? ' disabled' : '') + '>迁入完整版</button></div></div>';
      });
    }
    card.innerHTML = html + '</div>';
  }
  async function listWorlds() {
    const api = legacy();
    if (!api || busy || state.loading) return null;
    state.opened = true; state.loading = true; state.error = '';
    renderMigrationStatus();
    try {
      const result = await api.listWorlds();
      if (!result || typeof result.available !== 'boolean' || !Array.isArray(result.worlds)) packError();
      state.available = result.available;
      state.databaseVersion = typeof result.databaseVersion === 'number' ? result.databaseVersion : null;
      state.warnings = Array.isArray(result.warnings) ? result.warnings.length : 0;
      const seen = new Set();
      state.worlds = (result.available ? result.worlds : []).filter(function (w) {
        if (!w || (typeof w.id !== 'string' && typeof w.id !== 'number') || !String(w.id) || seen.has(String(w.id))) return false;
        seen.add(String(w.id)); return true;
      }).map(function (w) { return { id: String(w.id), name: String(w.name || '未命名世界') }; });
      for (const w of state.worlds) {
        const status = await WF.db.metaGet(statusKey(w.id));
        if (status) state.statuses.set(w.id, status);
      }
      return result;
    } catch (e) {
      state.worlds = []; state.available = false; state.error = safeError('list', e);
      return null;
    } finally { state.loading = false; renderMigrationStatus(); }
  }
  async function runWorld(id, migrate) {
    const api = legacy();
    id = String(id == null ? '' : id);
    if (!api || busy || state.loading || !state.available || !state.worlds.some(function (w) { return w.id === id; })) return null;
    busy = true;
    let stage = 'guard', attempted = false, importedId = null, status;
    renderMigrationStatus();
    try {
      if (migrate) {
        status = state.statuses.get(id) || await WF.db.metaGet(statusKey(id));
        if (status && ['done', 'importing', 'failed'].indexOf(status.state) !== -1) {
          state.statuses.set(id, status); return null;
        }
        // 迁移会切换当前世界，不能把未保存的编辑留在背后。
        if (WF.wiki && WF.wiki.editing) {
          state.statuses.set(id, { state: 'error', error: '请先保存或取消当前编辑，再迁入旧世界。' }); return null;
        }
        stage = 'confirm';
        if (!await WF.confirm('将此旧世界迁入完整版并创建副本。\n' + LOSS_NOTICE + '\n建议先保存原始备份。确定迁入？')) return null;
      }
      stage = 'export';
      const result = await api.exportWorld({ worldId: id });
      if (!migrate) {
        stage = 'backup';
        // 使用既有 FileSaver/下载通道，原始行不经过重排或脱敏转换。
        await WF.download('WorldForge-legacy-' + id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) + '.json',
          JSON.stringify(result, null, 2), 'application/json');
        state.errors.delete(id);
        return result;
      }
      const pack = validateExport(result, id);
      stage = 'preserve';
      const existingBackup = await WF.db.metaGet(backupKey(id));
      if (existingBackup == null) await WF.db.metaSet(backupKey(id), result.sourceRows);
      stage = 'guard';
      status = { state: 'importing', oldWorldId: id, startedAt: Date.now() };
      await WF.db.metaSet(statusKey(id), status);
      state.statuses.set(id, status);
      stage = 'import'; attempted = true;
      importedId = await WF.app.insertPack(pack);
      if (!importedId) throw new Error('Import did not return an id');
      stage = 'mark';
      status = { state: 'done', oldWorldId: id, newWorldId: importedId, completedAt: Date.now(),
        warnings: Array.isArray(result.warnings) ? result.warnings.length : 0 };
      state.statuses.set(id, status);
      await WF.db.metaSet(statusKey(id), status);
      state.errors.delete(id);
      if (WF.app.setWorld) {
        try { await WF.app.setWorld(importedId); } catch (_) { /* 数据已迁入；刷新视图失败不重试导入。 */ }
      }
      WF.toast('已迁入完整版；原始行和旧数据库均已保留。' + (status.warnings ? '旧库另有提示，请保留原始备份。' : ''), 'ok');
      return importedId;
    } catch (e) {
      const message = safeError(stage, e);
      status = { state: attempted ? 'failed' : 'error', oldWorldId: id, error: message, stage: stage, updatedAt: Date.now() };
      if (importedId) status.newWorldId = importedId;
      state.errors.set(id, message);
      if (migrate && (!state.statuses.has(id) || state.statuses.get(id).state !== 'done' || attempted)) {
        state.statuses.set(id, status);
        try { await WF.db.metaSet(statusKey(id), status); } catch (_) { /* 原 importing 标记仍阻止重复导入。 */ }
      }
      WF.toast(message, 'warn');
      return null;
    } finally { busy = false; renderMigrationStatus(); }
  }
  function saveOriginalBackup(id) { return runWorld(id, false); }
  function importWorld(id) { return runWorld(id, true); }

  async function handleBack(context, shell) {
    if (!isNative() || backBusy) return;
    backBusy = true;
    const previousBack = lastBack;
    lastBack = null;
    try {
      const dlg = document.querySelector('dialog[open]');
      if (dlg) { dlg.close(); return; }
      const overlay = document.querySelector('.immersive-overlay');
      if (overlay) {
        const close = overlay.querySelector('[data-action="immersive-close"]');
        if (close) close.click();
        return;
      }
      if (document.body.classList.contains('reading')) {
        const close = document.getElementById('reading-exit');
        if (close) close.click();
        else document.body.classList.remove('reading');
        return;
      }
      if (document.body.classList.contains('nav-open')) { document.body.classList.remove('nav-open'); return; }
      if (WF.wiki && WF.wiki.editing) {
        if (await WF.confirm('正在编辑的条目尚未保存，返回将丢失修改。确定取消编辑？')) {
          const cancel = document.querySelector('[data-action="wiki-cancel"]');
          if (cancel) cancel.click();
        }
        return;
      }
      const split = document.querySelector('.split.detail-open');
      if (split) { split.classList.remove('detail-open'); return; }
      if (context.getView() !== 'home') { context.show('home'); return; }
      const now = Date.now();
      if (previousBack !== null && now - previousBack < 2000) {
        if (shell && typeof shell.exitApp === 'function') await shell.exitApp();
      } else {
        lastBack = now;
        WF.toast('再按一次返回键退出（2 秒内）');
      }
    } catch (_) { WF.toast('返回操作未完成，请使用页面按钮重试。', 'warn'); }
    finally { backBusy = false; }
  }
  function bindBack(context) {
    if (backBound || !isNative()) return;
    const shell = plugin('MobileShell') || plugin('App');
    if (!shell || typeof shell.addListener !== 'function') return;
    backBound = true;
    try {
      Promise.resolve(shell.addListener('backButton', function () { return handleBack(context, shell); }))
        .catch(function () { backBound = false; });
    } catch (_) { backBound = false; }
  }
  WF.action('legacy-list', listWorlds);
  WF.action('legacy-backup', function (el) { return saveOriginalBackup(el.dataset.id); });
  WF.action('legacy-import', function (el) { return importWorld(el.dataset.id); });
  return { isNative: isNative, renderMigrationStatus: renderMigrationStatus, listWorlds: listWorlds,
    saveOriginalBackup: saveOriginalBackup, importWorld: importWorld, bindBack: bindBack };
})();
