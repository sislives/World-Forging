/* ============ 世界锻造 · 自定义类型系统（对标 vvd 卡片类型 / Card Types） ============
   内置六大类型之外，每个世界可以自由添加自己的类型（名称 + 图标 + 颜色），
   条目图鉴筛选、关系图谱、导入预览、地图标记等全部自动跟随。
   实现：meta 表存 customTypes_<世界id>，内存镜像 WF.typeMirror 供同步访问。 ============ */
(function () {
  WF.typeMirror = {};   /* 类型名 -> {icon, color, custom} */

  WF.refreshTypes = async function (wid) {
    wid = wid || WF.app.worldId;
    const mirror = {};
    Object.keys(WF.TYPES).forEach(function (k) {
      mirror[k] = { icon: WF.TYPES[k].icon, color: WF.TYPES[k].color, custom: false };
    });
    if (wid) {
      try {
        const custom = (await WF.db.metaGet('customTypes_' + wid)) || [];
        (Array.isArray(custom) ? custom : []).forEach(function (c) {
          if (c && c.name && !WF.TYPES[c.name]) {
            mirror[c.name] = { icon: c.icon || '🏷️', color: c.color || '#8b90a5', custom: true, tpl: { tplFields: c.tplFields || [], tplBody: c.tplBody || '' } };
          }
        });
      } catch (e) { /* 读取失败不阻塞 */ }
    }
    WF.typeMirror = mirror;
  };

  /* 全部类型（内置 + 当前世界自定义），同步返回（依赖镜像已刷新） */
  WF.allTypes = function () {
    return Object.keys(WF.typeMirror).map(function (k) {
      return { name: k, icon: WF.typeMirror[k].icon, color: WF.typeMirror[k].color, custom: WF.typeMirror[k].custom };
    });
  };

  /* 同步取图标 / 颜色：未知类型回落「其他」 */
  WF.typeIcon = function (t) {
    const d = WF.typeMirror[t] || WF.TYPES[t];
    return (d || WF.TYPES['其他']).icon;
  };
  WF.typeColor = function (t) {
    const d = WF.typeMirror[t] || WF.TYPES[t];
    return (d || WF.TYPES['其他']).color;
  };

  /* Render built-in UI labels in the selected language, but keep custom/unknown names opaque. */
  WF.isBuiltinType = function (type) {
    return Object.prototype.hasOwnProperty.call(WF.TYPES, type);
  };
  WF.typeLabelHtml = function (type) {
    return WF.isBuiltinType(type) ? WF.esc(WF.typeLabel(type)) : '<span data-wf-skip>' + WF.esc(type) + '</span>';
  };

  /* ---------- 自定义类型 CRUD（设置页调用） ---------- */
  WF.customTypeList = async function (wid) {
    wid = wid || WF.app.worldId;
    try { return (await WF.db.metaGet('customTypes_' + wid)) || []; } catch (e) { return []; }
  };
  WF.customTypeAdd = async function (name, icon, color) {
    const wid = WF.app.worldId;
    if (!wid) { WF.toast('请先选择世界', 'warn'); return false; }
    name = String(name || '').trim();
    if (!name) { WF.toast('请填写类型名称', 'warn'); return false; }
    if (name.length > 24) { WF.toast(WF.t('类型名不超过 24 个字符'), 'warn'); return false; }
    const list = await WF.customTypeList(wid);
    if (WF.TYPES[name] || list.some(function (c) { return c.name === name; })) { WF.toast(WF.t('类型「{0}」已存在', name), 'warn'); return false; }
    list.push({ name: name, icon: icon || '🏷️', color: color || '#8b90a5' });
    await WF.db.metaSet('customTypes_' + wid, list);
    await WF.refreshTypes(wid);
    return true;
  };
  /* 删除自定义类型：其条目全部归入「其他」，避免成为孤儿类型 */
  WF.customTypeDel = async function (name) {
    const wid = WF.app.worldId;
    const list = await WF.customTypeList(wid);
    const next = list.filter(function (c) { return c.name !== name; });
    await WF.db.metaSet('customTypes_' + wid, next);
    const entries = (await WF.db.all('entries')).filter(function (e) { return e.worldId === wid && e.type === name; });
    for (const e of entries) { e.type = '其他'; await WF.db.put('entries', e); }
    await WF.refreshTypes(wid);
    return entries.length;
  };

  /* ---------- 类型模板（对标 vvd Card Templates） ----------
     为自定义类型预设字段默认值与正文骨架：新建该类型条目时自动带出。 */
  WF.customTypeSetTpl = async function (name, tpl) {
    const wid = WF.app.worldId;
    const list = await WF.customTypeList(wid);
    const rec = list.find(function (c) { return c.name === name; });
    if (!rec) return false;
    rec.tplFields = tpl.tplFields || [];
    rec.tplBody = tpl.tplBody || '';
    await WF.db.metaSet('customTypes_' + wid, list);
    await WF.refreshTypes(wid);
    return true;
  };
  /* 新建条目时应用类型模板：返回 { fields, body }（无模板则原样） */
  WF.applyTypeTemplate = function (type, fields, body) {
    const rec = (WF.typeMirror[type] && WF.typeMirror[type].tpl) || null;
    if (!rec) return { fields: fields, body: body };
    const out = Object.assign({}, fields);
    (rec.tplFields || []).forEach(function (f) {
      if (f.k && out[f.k] == null) out[f.k] = f.v || '';
    });
    const outBody = (!body || !body.trim()) && rec.tplBody ? rec.tplBody : body;
    return { fields: out, body: outBody };
  };
})();
