/* ============ 世界锻造 · 写作统计（今日字数 / 连续天数 / 7 日图表） ============
   挂在条目保存与大纲正文保存的钩子上：每次保存计算正文字数差值，
   记入 meta `wstat_<世界id>` = { days: { 'YYYY-MM-DD': {p: 新增, m: 删除} } }，
   保留最近 90 天。给创作者最朴素的反馈：今天写了多少字。 ============ */
(function () {
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* 记录一次字数差值（正=新写，负=删减） */
  WF.wstatTrack = async function (wid, delta) {
    if (!wid || !delta) return;
    try {
      const key = 'wstat_' + wid;
      const data = (await WF.db.metaGet(key)) || { days: {} };
      const ds = todayStr();
      if (!data.days[ds]) data.days[ds] = { p: 0, m: 0 };
      if (delta > 0) data.days[ds].p += delta; else data.days[ds].m += -delta;
      /* 90 天滚动清理 */
      const keys = Object.keys(data.days).sort();
      while (keys.length > 90) delete data.days[keys.shift()];
      await WF.db.metaSet(key, data);
    } catch (e) { /* 统计失败不阻塞保存 */ }
  };

  /* 读取：今日新增 / 连续写作天数 / 最近 7 天序列 */
  WF.wstatRead = async function (wid) {
    const data = ((await WF.db.metaGet('wstat_' + wid)) || { days: {} }).days;
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const rec = data[ds] || { p: 0, m: 0 };
      days.push({ ds: ds, label: (d.getMonth() + 1) + '/' + d.getDate(), plus: rec.p, minus: rec.m });
    }
    /* 连续天数：从今天（或昨天）往回数有产出的天 */
    let streak = 0;
    const has = function (offset) {
      const d = new Date(Date.now() - offset * 86400000);
      const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      return data[ds] && data[ds].p > 0;
    };
    if (has(0)) { streak = 1; for (let i = 1; has(i); i++) streak++; }
    else if (has(1)) { streak = 1; for (let i = 2; has(i); i++) streak++; }
    const today = days[days.length - 1];
    const total = Object.keys(data).reduce(function (n, k) { return n + (data[k].p || 0); }, 0);
    return { today: today, days: days, streak: streak, total: total };
  };

  /* 7 日迷你条形图 HTML（大纲统计页 / 首页共用） */
  WF.wstatBarsHtml = function (stat) {
    if (!stat) return '';
    const max = Math.max.apply(null, [1].concat(stat.days.map(function (d) { return d.plus; })));
    return '<div style="display:flex;align-items:flex-end;gap:6px;height:56px;margin:8px 0 2px">' +
      stat.days.map(function (d) {
        const h = Math.round(d.plus / max * 46) + 4;
        const today = d.ds === stat.today.ds;
        return '<div style="flex:1;text-align:center" title="' + d.ds + '：+' + d.plus + ' 字 / 删 ' + d.minus + ' 字">' +
          '<div style="height:' + h + 'px;background:' + (d.plus ? (today ? 'var(--accent)' : 'var(--accent2)') : 'var(--panel2)') + ';border-radius:3px;margin:0 auto;width:70%"></div>' +
          '<div class="e-sub" style="font-size:10px;margin-top:3px">' + d.label + '</div></div>';
      }).join('') + '</div>';
  };
})();
