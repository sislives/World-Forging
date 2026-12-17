/* ============ 世界锻造 · 世界日历系统（对标 Fantasy Calendar / World Anvil） ============
   自定义月份/星期/纪元/月相 + 时间线事件叠加到日历格。
   每个世界可定义独特的历法体系（如"三月亮历"——13 月 28 天）。 ============ */
WF.calendar = (function () {
  let cal = null;           /* 当前历法配置 */
  let viewYear = 0, viewMonth = 0;   /* 当前查看的年/月（0-based month） */
  let selectedDate = null;   /* 选中的日期 {y, m, d} */
  let calWorld = null, renderSeq = 0, loadPromise = null;
  const writes = new Map();
  function ready() {
    const view = document.getElementById('view-calendar');
    return !!cal && calWorld === WF.app.worldId && view && view.dataset.calendarWorldId === calWorld;
  }

  /* 默认历法模板 */
  const DEFAULT_MONTHS = [
    { name: '春之月', days: 30 }, { name: '生长月', days: 30 },
    { name: '盛夏月', days: 32 }, { name: '炎之月', days: 30 },
    { name: '收获月', days: 31 }, { name: '秋之月', days: 30 },
    { name: '落叶月', days: 30 }, { name: '寒霜月', days: 28 },
    { name: '冬之月', days: 28 }, { name: '沉眠月', days: 30 },
    { name: '复苏月', days: 28 }, { name: '新春月', days: 29 }
  ];
  const DEFAULT_WEEKDAYS = ['月曜', '火曜', '水曜', '风曜', '雷曜', '星曜', '空曜'];
  const DEFAULT_MOONS = [{ name: '银月', cycle: 30 }, { name: '血月', cycle: 90 }];
  /* 英文界面：新历法用英文的月份、星期、月亮与纪元名；已经保存的历法不受影响 */
  const DEFAULT_EN = WF.lang === 'zh' ? null : {
    months: [['Newleaf', 30], ['Greentide', 30], ['High Summer', 32], ['Embermoon', 30], ['Harvest', 31], ['Goldfall', 30],
      ['Leaffall', 30], ['Frostmoon', 28], ['Deep Winter', 28], ['Stillmoon', 30], ['Thawmoon', 28], ['Firstbloom', 29]],
    weekdays: ['Moonday', 'Fireday', 'Waterday', 'Windday', 'Thunderday', 'Starday', 'Skyday'],
    moons: [['Silver Moon', 30], ['Blood Moon', 90]],
    era: 'New Era'
  };

  function esc(s) { return WF.esc(s); }
  const sClone = (typeof structuredClone === 'function') ? structuredClone : function (o) { return JSON.parse(JSON.stringify(o)); };

  /* ---------- 数据 ---------- */
  async function loadCal(wid) {
    await (writes.get(wid) || Promise.resolve()).catch(function () {});
    let loaded = await WF.db.metaGet('calendar_' + wid);
    if (!loaded) {
      /* 默认历法；加载未完成时切世界，也只能保存到原来的键。 */
      loaded = {
        months: sClone(DEFAULT_EN ? DEFAULT_EN.months.map(function (m) { return { name: m[0], days: m[1] }; }) : DEFAULT_MONTHS),
        weekdays: (DEFAULT_EN ? DEFAULT_EN.weekdays : DEFAULT_WEEKDAYS).slice(),
        moons: sClone(DEFAULT_EN ? DEFAULT_EN.moons.map(function (m) { return { name: m[0], cycle: m[1] }; }) : DEFAULT_MOONS),
        eraName: DEFAULT_EN ? DEFAULT_EN.era : '新纪元',
        startYear: 1024
      };
      await saveCal(wid, loaded);
    }
    return loaded;
  }
  function saveCal(wid, config) {
    wid = wid || calWorld;
    config = config || cal;
    if (!wid || !config) return Promise.resolve();
    const snapshot = sClone(config);
    const pending = (writes.get(wid) || Promise.resolve()).catch(function () {}).then(function () {
      return WF.db.metaSet('calendar_' + wid, snapshot);
    });
    writes.set(wid, pending);
    pending.then(function () { if (writes.get(wid) === pending) writes.delete(wid); }, function () {});
    return pending;
  }

  /* 计算某年某月的第 d 天对应的总天数偏移 */
  function getDayOffset(year, month, day) {
    let total = (year - (cal.startYear == null ? 1024 : cal.startYear)) * yearLength();
    for (let m = 0; m < month; m++) total += cal.months[m].days;
    return total + day - 1;
  }
  function yearLength() {
    return cal.months.reduce(function (s, m) { return s + m.days; }, 0);
  }

  /* 月相计算（基于周期） */
  function moonPhase(moon, dayOffset) {
    const phase = (((dayOffset % moon.cycle) + moon.cycle) % moon.cycle) / moon.cycle * 8;
    const icons = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
    return icons[Math.floor(phase) % 8];
  }

  /* ---------- 渲染 ---------- */
  async function render() {
    const seq = ++renderSeq, wid = WF.app.worldId;
    const v = document.getElementById('view-calendar');
    if (!v) return;
    if (calWorld !== wid) {
      calWorld = wid; cal = null; loadPromise = null;
      viewYear = 0; viewMonth = 0; selectedDate = null;
      delete v.dataset.calendarWorldId;
    }
    if (!wid) { v.innerHTML = WF.app.noWorldHtml(); return; }
    if (!cal) {
      if (!loadPromise) loadPromise = loadCal(wid);
      const loaded = await loadPromise;
      if (seq !== renderSeq || wid !== WF.app.worldId) return;
      cal = loaded;
      viewYear = cal.startYear == null ? 1024 : cal.startYear;
      viewMonth = 0;
    }
    const config = cal, year = viewYear, month = viewMonth;
    /* 获取时间线事件；只有最新的世界/月份请求能提交 DOM。 */
    const entries = await WF.db.peekRaw('entries');
    if (seq !== renderSeq || wid !== WF.app.worldId || config !== cal || year !== viewYear || month !== viewMonth) return;
    const events = entries.filter(function (e) {
      return e.worldId === wid && e.type === '事件';
    });

    /* 事件按日期匹配到日历格：统一走智能日期解析（字段为空时也会从名称/正文嗅探） */
    const dateEvents = {};
    events.forEach(function (e) {
      const d = WF.wiki.eventDateOf ? (WF.wiki.eventDateOf(e).text || '') : ((e.fields && e.fields['日期']) || '');
      const p = WF.wiki.parseEventDate ? WF.wiki.parseEventDate(d) : null;
      if (p && p.month != null && p.day != null) {
        const key = (p.month - 1) + '-' + p.day;
        if (!dateEvents[key]) dateEvents[key] = [];
        dateEvents[key].push(e);
      }
    });

    let html = '<div class="view-head"><div><h1><span class="he-e">📅 </span>世界日历</h1>' +
      '<div class="sub">' + WF.t('{0} · {1} 个月 · 每周 {2} 天 · {3} 个月亮', '<span data-wf-skip>' + esc(cal.eraName) + '</span>', cal.months.length, cal.weekdays.length, cal.moons.length) + '</div></div>' +
      '<div class="head-actions">' +
      '<button class="btn" data-action="cal-settings">⚙️ 历法设置</button>' +
      '</div></div>';

    /* 年/月导航 */
    html += '<div class="cal-nav">' +
      '<button class="btn" data-action="cal-prev-month">◀</button>' +
      '<span class="cal-title">' + WF.t('{0} · {1} {2} 年', '<span data-wf-skip>' + esc(viewMonth < cal.months.length ? cal.months[viewMonth].name : '?') + '</span>', '<span data-wf-skip>' + esc(cal.eraName) + '</span>', viewYear) + '</span>' +
      '<button class="btn" data-action="cal-next-month">▶</button>' +
      '<button class="btn" data-action="cal-prev-year" title="上一年">◀◀</button>' +
      '<button class="btn" data-action="cal-next-year" title="下一年">▶▶</button>' +
      '</div>';

    /* 星期表头 */
    html += '<div class="cal-weekdays" style="grid-template-columns:repeat(' + Math.max(1, cal.weekdays.length) + ',minmax(0,1fr))">' +
      cal.weekdays.map(function (w) { return '<div class="cal-wd" data-wf-skip>' + esc(w) + '</div>'; }).join('') +
      '</div>';

    /* 月相指示 */
    if (cal.moons.length) {
      html += '<div class="cal-moons">' + cal.moons.map(function (m) {
        return '<span class="cal-moon" data-wf-skip>' + moonPhase(m, getDayOffset(viewYear, viewMonth, 15)) + ' ' + esc(m.name) + '</span>';
      }).join('') + '</div>';
    }

    /* 日历格 */
    const monthDays = cal.months[viewMonth] ? cal.months[viewMonth].days : 30;
    const wdCount = Math.max(1, cal.weekdays.length);
    /* 把第一年第一月的第一天作为星期表头第一个星期。 */
    const firstDayOfWeek = wdCount ? ((getDayOffset(viewYear, viewMonth, 1) % wdCount) + wdCount) % wdCount : 0;
    const slots = firstDayOfWeek + monthDays;

    html += '<div class="cal-grid" style="grid-template-columns:repeat(' + wdCount + ',minmax(0,1fr))">';
    for (let slot = 0; slot < Math.ceil(slots / wdCount) * wdCount; slot++) {
        const d = slot - firstDayOfWeek + 1;
        if (d < 1 || d > monthDays) { html += '<div class="cal-day empty"></div>'; continue; }
        const evList = (dateEvents[viewMonth + '-' + d] || []);
        const moonIcons = cal.moons.map(function (m) { return moonPhase(m, getDayOffset(viewYear, viewMonth, d)); }).join('');
        html += '<div class="cal-day" data-action="cal-day-click" data-d="' + d + '">' +
          '<span class="cal-dnum">' + d + '</span>' +
          (moonIcons ? '<span class="cal-moons-mini">' + moonIcons + '</span>' : '') +
          (evList.length ? '<div class="cal-events">' + evList.slice(0, 3).map(function (e) {
            return '<div class="cal-ev" data-wf-skip data-action="timeline-open" data-id="' + esc(e.id) + '" title="' + esc(WF.t('{0}（点击打开条目）', e.name)) + '">' + esc(e.name.slice(0, 12)) + '</div>';
          }).join('') + (evList.length > 3 ? '<span class="e-sub">+' + (evList.length - 3) + '</span>' : '') + '</div>' : '') +
          '</div>';
    }
    html += '</div>';

    /* O-104 无事件提示 / 时间线事件汇总 */
    if (!Object.keys(dateEvents).length) {
      html += '<div class="e-sub" style="margin-top:10px">💡 给「事件」条目的「日期」字段填 月-日（如 3-14），事件会自动出现在对应格子里。</div>';
    }
    if (Object.keys(dateEvents).length) {
      html += '<div class="cal-events-summary"><div class="box-label">📅 时间线事件（按日期分布）</div>';
      Object.keys(dateEvents).sort().forEach(function (key) {
        const evts = dateEvents[key];
        html += '<div style="padding:4px 0;border-bottom:1px dashed var(--border)"><b>' + key + '</b>: ' +
          evts.map(function (e) { return '<span data-wf-skip>' + esc(e.name) + '</span>'; }).join('、') + '</div>';
      });
      html += '</div>';
    }

    /* 历法设置面板：只拼接一次，避免整张日历和操作控件重复显示。 */
    html += '<details class="cal-set-wrap" style="margin-top:10px"><summary style="cursor:pointer;font-weight:600">⚙️ 历法设置（点击展开）</summary>' + renderSettings() + '</details>';

    v.innerHTML = html;
    v.dataset.calendarWorldId = wid;
  }

  function renderSettings() {
    let html = '<div class="cal-settings-panel"><div class="box-label">⚙️ 历法设置</div>';
    html += '<p class="e-sub" style="margin:4px 0 8px">自定义月份/星期/月亮/纪元。修改后自动保存。</p>';
    /* 月份编辑 */
    html += '<b>月份（' + cal.months.length + ' 个）</b><div class="cal-edit-list">';
    cal.months.forEach(function (m, i) {
      html += '<div style="display:flex;gap:4px;margin:2px 0">' +
        '<input class="cal-edit cal-month-name" data-i="' + i + '" value="' + esc(m.name) + '" style="width:100px">' +
        '<input type="number" class="cal-edit cal-month-days" data-i="' + i + '" value="' + m.days + '" min="1" max="365" style="width:60px" title="天数"> 天</div>';
    });
    html += '</div>';
    /* 星期编辑 */
    html += '<b>星期（' + cal.weekdays.length + ' 天）</b><div style="display:flex;gap:4px;flex-wrap:wrap;margin:4px 0">';
    cal.weekdays.forEach(function (w, i) {
      html += '<input class="cal-edit cal-wd" data-i="' + i + '" value="' + esc(w) + '" style="width:70px">';
    });
    html += '</div>';
    /* 月亮 */
    html += '<b>月亮（' + cal.moons.length + ' 个）</b><div class="cal-edit-list">';
    cal.moons.forEach(function (m, i) {
      html += '<div style="display:flex;gap:4px;margin:2px 0">' +
        '<input class="cal-edit cal-moon-name" data-i="' + i + '" value="' + esc(m.name) + '" style="width:80px">' +
        '<span style="align-self:center">周期</span>' +
        '<input type="number" class="cal-edit cal-moon-cycle" data-i="' + i + '" value="' + m.cycle + '" min="1" style="width:60px"> 天</div>';
    });
    html += '</div>';
    /* 纪元 */
    html += '<div style="display:flex;gap:6px;align-items:center;margin:8px 0">' +
      '<b>纪元名称</b><input class="cal-edit cal-era" value="' + esc(cal.eraName) + '" style="width:120px">' +
      '<b>起始年份</b><input type="number" class="cal-edit cal-year" value="' + cal.startYear + '" style="width:80px"></div>';
    html += '<div style="display:flex;gap:6px;margin-top:10px">' +
      '<button class="btn small primary" data-action="cal-save-settings">💾 保存历法</button>' +
      '<button class="btn small" data-action="cal-add-month">＋ 加月</button>' +
      '<button class="btn small" data-action="cal-add-moon">＋ 加月亮相</button></div>';
    html += '</div>';
    return html;
  }

  /* ---------- 动作 ---------- */
  WF.action('cal-prev-month', function () {
    if (!ready()) return;
    viewMonth--;
    if (viewMonth < 0) { viewMonth = cal.months.length - 1; viewYear--; }
    render();
  });
  WF.action('cal-next-month', function () {
    if (!ready()) return;
    viewMonth++;
    if (viewMonth >= cal.months.length) { viewMonth = 0; viewYear++; }
    render();
  });
  WF.action('cal-prev-year', function () { if (ready()) { viewYear--; return render(); } });
  WF.action('cal-next-year', function () { if (ready()) { viewYear++; return render(); } });
  WF.action('cal-day-click', function (el) {
    if (!ready()) return;
    const d = el.dataset.d;
    selectedDate = { y: viewYear, m: viewMonth, d: Number(d) };
    WF.toast('选中 ' + (cal.months[viewMonth] ? cal.months[viewMonth].name : '') + ' ' + d + ' 日', 'ok');
  });
  WF.action('cal-settings', function () {
    const view = document.getElementById('view-calendar');
    const details = view && view.querySelector('.cal-set-wrap');
    if (!details) return;
    details.open = true;
    const panel = details.querySelector('.cal-settings-panel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* 历法设置保存（事件委托） */
  document.addEventListener('change', function (e) {
    if (!e.target.closest('.cal-settings-panel')) return;
    if (!ready()) return;
    const el = e.target;
    if (el.classList.contains('cal-month-name')) cal.months[Number(el.dataset.i)].name = el.value;
    if (el.classList.contains('cal-month-days')) cal.months[Number(el.dataset.i)].days = Math.max(1, Number(el.value) || 30);
    if (el.classList.contains('cal-wd')) cal.weekdays[Number(el.dataset.i)] = el.value;
    if (el.classList.contains('cal-moon-name')) cal.moons[Number(el.dataset.i)].name = el.value;
    if (el.classList.contains('cal-moon-cycle')) cal.moons[Number(el.dataset.i)].cycle = Math.max(1, Number(el.value) || 30);
    if (el.classList.contains('cal-era')) cal.eraName = el.value;
    if (el.classList.contains('cal-year')) cal.startYear = Number(el.value) || 1024;
    saveCal();
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.cal-settings-panel') || !ready()) return;
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.dataset.action === 'cal-add-month') {
      cal.months.push({ name: '新月 ' + (cal.months.length + 1), days: 30 });
      saveCal(); render();
    }
    if (el.dataset.action === 'cal-add-moon') {
      cal.moons.push({ name: '新月 ' + (cal.moons.length + 1), cycle: 30 });
      saveCal(); render();
    }
    if (el.dataset.action === 'cal-save-settings') {
      /* 从 inputs 收集 */
      document.querySelectorAll('.cal-month-name').forEach(function (inp) {
        const i = Number(inp.dataset.i);
        if (cal.months[i]) cal.months[i].name = inp.value;
      });
      document.querySelectorAll('.cal-month-days').forEach(function (inp) {
        const i = Number(inp.dataset.i);
        if (cal.months[i]) cal.months[i].days = Math.max(1, Number(inp.value) || 30);
      });
      document.querySelectorAll('.cal-wd').forEach(function (inp) {
        const i = Number(inp.dataset.i);
        if (cal.weekdays[i]) cal.weekdays[i] = inp.value;
      });
      document.querySelectorAll('.cal-moon-name').forEach(function (inp) {
        const i = Number(inp.dataset.i);
        if (cal.moons[i]) cal.moons[i].name = inp.value;
      });
      document.querySelectorAll('.cal-moon-cycle').forEach(function (inp) {
        const i = Number(inp.dataset.i);
        if (cal.moons[i]) cal.moons[i].cycle = Math.max(1, Number(inp.value) || 30);
      });
      document.querySelectorAll('.cal-era').forEach(function (inp) { cal.eraName = inp.value; });
      document.querySelectorAll('.cal-year').forEach(function (inp) { cal.startYear = Number(inp.value) || 1024; });
      const savedWorld = calWorld, savedConfig = cal;
      saveCal().then(function () {
        if (savedWorld !== WF.app.worldId || savedConfig !== cal) return;
        WF.toast('历法已保存', 'ok'); render();
      });
    }
  });

  return { render: render };
})();
