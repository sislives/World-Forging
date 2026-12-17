/* ============ 世界锻造 · 条目图鉴（Wiki） ============ */
WF.wiki = (function () {
  let sel = null, editing = false, previewOpen = false;
  let filter = { q: '', type: '', sort: 'date', tag: '', view: 'cozy', scope: 'all', fav: false };
  const STATUS_COLOR = { '草稿': '#8b90a5', '完善中': '#e8a53a', '已完成': '#3fb26f' };
  let savedScrollTop = 0;            /* 跨视图切换的列表滚动记忆 */
  let refCounts = null;              /* 名称 → 被 [[引用]] 次数（惰性重算） */
  let nameLC = null;                 /* O-73 名称排序键缓存（id → lowercase） */
  let refDirty = true;               /* 条目写入后置脏 */
  let batchMode = false;             /* 批量管理模式：列表单击改为勾选 */
  let searchCache = null;            /* 搜索 haystack 缓存（Map<id, string>） */
  /* 缓存增量维护：本页写（onWrite）按 id 原位更新/删除；跨窗口写（sync）整体重建。
     此前缓存从不失效——编辑正文后搜索仍命中旧词、新词搜不到 */
  try {
    WF.db.onWrite(function (store, obj, kind) {
      if (store !== 'entries') return;
      refDirty = true;
      nameLC = null;
      if (kind === 'bust') searchCache = null;
      else if (searchCache && kind === 'del') searchCache.delete(obj);
      else if (searchCache && obj && obj.id) searchCache.set(obj.id, searchText(obj));
    });
    WF.sync.onChange(function () { searchCache = null; refDirty = true; nameLC = null; });
  } catch (e) { /* db/sync 未就绪时忽略 */ }
  const batchSel = new Set();        /* 已勾选的条目 id */
  const groupCollapsed = new Set();  /* 分组折叠状态（分组名） */
  let draftCover; /* undefined=未改动；null=已移除；字符串=新封面 */
  let shellRenderSeq = 0, listRenderSeq = 0;

  function wid() { return WF.app.worldId; }
  /* raw=true 时返回缓存原始数组（零拷贝）——仅供只读渲染路径使用，严禁修改返回的条目。
     worldId 过滤在 raw 路径同样执行（浅过滤只重建数组，条目对象仍是零拷贝引用）：
     否则新建/切换世界后列表会混入其他世界（示例世界）的条目 */
  async function loadEntries(raw) {
    const wid2 = wid();
    if (raw && WF.db.peekRaw) {
      const arr = await WF.db.peekRaw('entries');
      return wid2 ? arr.filter(function (e) { return e.worldId === wid2; }) : [];
    }
    const all = await WF.db.all('entries');
    return all.filter(function (e) { return e.worldId === wid2; });
  }
  function typeMeta(type) {
    if (WF.typeMirror && Object.prototype.hasOwnProperty.call(WF.typeMirror, type)) return WF.typeMirror[type];
    if (Object.prototype.hasOwnProperty.call(WF.TYPES, type)) return WF.TYPES[type];
    return WF.TYPES['其他'];
  }
  function typeIcon(t) { return typeMeta(t).icon; }
  function typeColor(t) {
    const color = typeMeta(t).color;
    return /^#[\da-f]{6}$/i.test(color) ? color : WF.TYPES['其他'].color;
  }
  function fieldSearchText(e) {
    return Object.keys(e.fields || {}).map(function (k) { return k + ' ' + e.fields[k]; }).join(' ');
  }
  function searchText(e) {
    return [e.name, (e.tags || []).join(' '), fieldSearchText(e), e.body || ''].join(' ').toLowerCase();
  }

  function eventDate(event) {
    const date = event && event.fields && event.fields['日期'];
    return date == null ? '' : String(date).trim();
  }

  /* ---------- 智能日期解析（对标 LegendKeeper 时间线排序） ----------
     支持奇幻纪年写法：帝国历727年 / 公元前1024年3月5日 / 裂光战争前3年 /
     727年春 / 3月5日 / 03-05 / 727-03-05 等。
     返回 { era, year, month, day, key }，key 为可排序字符串；无法解析返回 null。 */
  const SEASON_MONTH = { '春': 3, '夏': 6, '秋': 9, '冬': 12 };
  /* 英文写法：Year 727 of the Empire / Third Age 1024 / 1024 BCE / 3 May 1024 / spring 727 */
  const EN_MONTH = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  /* 不含 fall：「the Fall」这类名字里也会出现 */
  const EN_SEASON = { spring: 3, summer: 6, autumn: 9, winter: 12 };
  const EN_MON = '((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)';
  function parseSingleDateEn(raw) {
    const s = String(raw).toLowerCase().replace(/\s+/g, ' ').trim();
    let year = null, month = null, day = null;
    let dayText = null;
    let m = s.match(/(\d{1,5})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})/);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) { year = Number(m[1]); month = Number(m[2]); day = Number(m[3]); }
    if (month == null && (m = s.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + EN_MON + '\\.?(?:\\s*,?\\s*(\\d{1,5}))?')))) { day = Number(m[1]); month = EN_MONTH[m[2].slice(0, 3)]; if (m[3]) year = Number(m[3]); }
    if (month == null && (m = s.match(new RegExp('\\b' + EN_MON + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s*,?\\s*(\\d{1,5}))?')))) { month = EN_MONTH[m[1].slice(0, 3)]; day = Number(m[2]); dayText = m[2]; if (m[3]) year = Number(m[3]); }
    if (month == null && (m = s.match(new RegExp('\\b' + EN_MON + '\\.?,?\\s+(\\d{1,5})\\b')))) { month = EN_MONTH[m[1].slice(0, 3)]; year = Number(m[2]); }
    if (month == null) {
      for (const k in EN_SEASON) {
        if (new RegExp('\\b' + k + '\\b').test(s)) { month = EN_SEASON[k]; break; }
      }
    }
    if (year == null && (m = s.match(/(\d{1,5})\s*(?:bce?\b|years?\s+before\b)/))) year = -Number(m[1]);
    if (year == null && (m = s.match(/\byears?\s+(\d{1,5})/))) year = Number(m[1]);
    if (year == null && (m = s.match(/\b(\d{1,5})\s*(?:ad|ce)\b/))) year = Number(m[1]);
    if (year == null) {
      /* 「May 3」里的 3 是日不是年 */
      const nums = (s.match(/\d{1,5}/g) || []).filter(function (n) { return n !== dayText; });
      if (nums.length === 1) year = Number(nums[0]);
    }
    if (!(month >= 1 && month <= 12)) month = null;
    if (day != null && (day < 1 || day > 31)) day = null;
    if (year == null && month == null) return null;
    /* 纪年：去掉日期数字、月份与季节后剩下的文字 */
    const era = s
      .replace(/\d{1,5}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}/, ' ')
      .replace(new RegExp('\\b' + EN_MON + '\\.?', 'g'), ' ')
      .replace(/\b\d{1,5}(?:st|nd|rd|th)?\b/g, ' ')
      .replace(/\b(?:bce?|ce|ad|years?|before|of|spring|summer|autumn|winter)\b/g, ' ')
      .replace(/^\W+|\W+$/g, '')
      .replace(/\s+/g, ' ')
      .replace(/^(?:of|in)\s+(?:the\s+)?/, '')
      .replace(/^year\s+(?:of\s+(?:the\s+)?)?|^year\s+|\s+year$/, '')
      .trim()
      .slice(0, 24);
    return { era: /[a-z]/.test(era) ? era : '', year: year, month: month, day: day };
  }
  /* 单点日期解析（时间跨度由 parseEventDate 包装处理） */
  function parseSingleDate(raw) {
    /* 纪年前缀：…历 / …纪元（帝国历/魔法历/第三纪元…），无纪年排在有纪年之前 */
    const eraM = raw.match(/[\u4e00-\u9fa5A-Za-z]{1,6}(?:历|纪元)/);
    let era = eraM ? eraM[0] : '';
    /* 年份：「前/公元前/西元前 N 年」取负年 */
    let year = null;
    let m = raw.match(/(?:前|公元\s*前|西元\s*前)[^\d-]{0,4}(\d{1,5})\s*年/);
    if (m) year = -Number(m[1]);
    if (year == null) {
      m = raw.match(/(\d{1,5})\s*年/);
      if (m) year = Number(m[1]);
    }
    /* 月日：ISO 年-月-日 → X月X日 → MM-DD → 季节 */
    let month = null, day = null;
    m = raw.match(/(\d{3,5})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})/);
    if (m) {
      if (year == null) year = Number(m[1]);
      month = Number(m[2]); day = Number(m[3]);
    }
    if (month == null) {
      m = raw.match(/(\d{1,2})\s*月(?:\s*(\d{1,2})\s*[日号])?/);
      if (m) { month = Number(m[1]); day = m[2] ? Number(m[2]) : null; }
    }
    if (month == null) {
      m = raw.match(/(\d{1,2})[-/.](\d{1,2})/);
      if (m) { month = Number(m[1]); day = Number(m[2]); }
    }
    if (month == null) {
      for (const s in SEASON_MONTH) {
        if (raw.indexOf(s) !== -1) { month = SEASON_MONTH[s]; break; }
      }
    }
    if (month != null && (month < 1 || month > 12)) month = null;
    if (day != null && (day < 1 || day > 31)) day = null;
    /* 中文写法没有读出年份和月份时，再试英文写法 */
    if (year == null && month == null) {
      const en = parseSingleDateEn(raw);
      if (!en) return null;
      era = en.era; year = en.year; month = en.month; day = en.day;
    }
    const pad = function (n, w) { let s = String(Math.abs(Number(n) || 0)); while (s.length < w) s = '0' + s; return s; };
    const yr = year == null ? 0 : year;
    /* 负年（前N年）编码为 0+差值、正年为 1+补零，保证“前5年 < 前3年 < 1年 < 727年”时序正确 */
    const yearKey = yr < 0 ? '0' + pad(99999 - (-yr), 5) : '1' + pad(yr, 5);
    const key = (era ? '1' + era : '0') + '|' + yearKey + '|' + pad(month || 0, 2) + '|' + pad(day || 0, 2);
    return { era: era, year: year, month: month, day: day, key: key };
  }
  /* 区间感知的日期解析：「A 至 B」「A年-B年」「A年~B年」——支持“持续了N年的战争”式跨度，
     返回 { era, year, month, day, key, endYear?, endKey? }，key 按起点排序 */
  function parseEventDate(str) {
    const raw = String(str == null ? '' : str).trim();
    if (!raw) return null;
    let startRaw = raw, endRaw = '';
    const rm1 = raw.match(/^(.{1,40}?)\s*至\s*(.{1,40})$/);
    if (rm1 && /[年月日\d]/.test(rm1[2])) { startRaw = rm1[1]; endRaw = rm1[2]; }
    else {
      const rm2 = raw.match(/^(.{1,40}?)\s*年\s*[~～—–－-]\s*(\d{1,5})\s*年\s*$/);
      if (rm2 && /[年月日\d]/.test(rm2[1])) { startRaw = rm2[1] + '年'; endRaw = rm2[2] + '年'; }
    }
    if (!endRaw) {
      /* 英文区间：Year 727 to 735 / 727–735 / Year 727-735；完整的年-月-日不拆 */
      const iso = /^\d{1,5}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}$/.test(raw);
      const re3 = raw.match(/^(.{1,40}?)\s*(?:to|until|through|–|—|~)\s*(.{1,40})$/i);
      const re4 = iso ? null : raw.match(/^([A-Za-z][^0-9]{0,40}\d{1,5})\s*-\s*(\d{1,5})$/);
      const rm3 = re3 || re4;
      if (rm3 && /\d/.test(rm3[1]) && /\d/.test(rm3[2])) { startRaw = rm3[1]; endRaw = rm3[2]; }
    }
    const start = parseSingleDate(startRaw);
    if (!start) {
      if (endRaw) { const e2 = parseSingleDate(endRaw); if (e2) { e2.endYear = e2.year; e2.endKey = e2.key; return e2; } }
      return null;
    }
    if (endRaw) {
      const end = parseSingleDate(endRaw);
      if (end && end.year != null) {
        start.endYear = end.year;
        start.endKey = end.key;
        if (!start.era && end.era) start.era = end.era;
      }
    }
    return start;
  }

  /* 从条目名称/正文自动嗅探日期字符串（导入补全与时间线兜底共用） */
  function guessEventDate(e) {
    if (!e) return '';
    const body = WF.mdPlain ? WF.mdPlain(e.body || '') : String(e.body || '');
    const srcs = [String(e.name || ''), body.slice(0, 600)];
    const pats = [
      /[\u4e00-\u9fa5A-Za-z]{1,6}(?:历|纪元)\s*\d{1,5}\s*年(?:\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?)?/,
      /(?:前|公元\s*前|西元\s*前)\s*\d{1,5}\s*年/,
      /\d{1,5}\s*年\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?/,
      /\d{1,5}\s*年/,
      /\d{3,5}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}/,
      /\d{1,2}\s*月\s*\d{1,2}\s*[日号]/
    ];
    const patsEn = [
      /\byears?\s+\d{1,5}(?:\s+of\s+(?:the\s+)?[A-Za-z][A-Za-z' ]{1,24}?)?(?=[.,;:!?)\]]|$)/i,
      /\b\d{1,5}\s*(?:BCE?\b|years\s+before\b)/i,
      /\b[A-Za-z][A-Za-z' ]{0,24}?(?:Age|Era|Reckoning|Calendar)\s+\d{1,5}\b/,
      new RegExp('\\b' + EN_MON + '\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{1,5}\\b'),
      new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)?\\s+' + EN_MON + '\\.?,?\\s+\\d{1,5}\\b'),
      /\b\d{3,5}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}\b/
    ];
    for (const src of srcs) {
      if (!src) continue;
      for (const p of pats) {
        const m = src.match(p);
        if (m) return m[0].replace(/\s+/g, '');
      }
      /* 英文正文里的日期写法（保留原有的空格） */
      for (const p of patsEn) {
        const m = src.match(p);
        if (m) return m[0].trim();
      }
    }
    return '';
  }

  /* 事件的最终日期：优先「日期」字段，缺失时自动从名称/正文提取 */
  function eventDateOf(e) {
    const direct = eventDate(e);
    if (direct) return { text: direct, parsed: parseEventDate(direct), guessed: false };
    const guess = guessEventDate(e);
    if (guess) return { text: guess, parsed: parseEventDate(guess), guessed: true };
    return { text: '', parsed: null, guessed: false };
  }

  function compareEventDates(a, b) {
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    const pa = parseEventDate(a), pb = parseEventDate(b);
    if (pa && pb) return pa.key < pb.key ? -1 : pa.key > pb.key ? 1 : 0;
    if (pa) return -1;
    if (pb) return 1;
    return String(a).localeCompare(String(b), WF.locale(), { numeric: true });
  }
  function eventIndex(entries) {
    return new Map(entries.filter(function (e) { return e.type === '事件'; }).map(function (e) { return [e.id, e]; }));
  }
  function linkedEvent(e, events, id) {
    const event = events.get(id);
    return event && event.worldId === e.worldId ? event : null;
  }
  function currencyRecords(e) {
    return Array.isArray(e.currencyHistory) ? e.currencyHistory.filter(function (row) { return row && typeof row === 'object' && !Array.isArray(row); }) : [];
  }
  function currencyHistory(e, events) {
    if (e.type !== '货币') return [];
    return currencyRecords(e).map(function (record, index) {
      const event = linkedEvent(e, events, record.eventId);
      return { record: record, event: event, date: eventDate(event), index: index };
    }).sort(function (a, b) { return compareEventDates(a.date, b.date) || a.index - b.index; });
  }
  function latestCurrencyValue(e, history) {
    const manual = e.fields && e.fields['当前价值'];
    if ((manual != null && String(manual).trim()) || !history.length || !history[history.length - 1].date) return '';
    const value = history[history.length - 1].record.value;
    return value == null ? '' : String(value).trim();
  }
  function currencySearchText(e, events) {
    if (e.type !== '货币') return '';
    const records = currencyRecords(e);
    if (!records.length) return '';
    return ['价值沿革', '变更后价值', '兑换对象/比价', '触发事件', '说明'].concat(records.map(function (record) {
      const event = linkedEvent(e, events, record.eventId);
      return [record.value, record.exchange, record.note, event && event.name, eventDate(event)].join(' ');
    })).join(' ');
  }
  function formatCurrencyHistory(e, events, plain) {
    const history = currencyHistory(e, events);
    if (!history.length) return '';
    const text = function (value) {
      const line = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
      return plain ? line : line.replace(/[&<>]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]; })
        .replace(/[\\`*_\[\]~]/g, '\\$&');
    };
    const latest = latestCurrencyValue(e, history);
    const lines = [plain ? WF.t('价值沿革') : '**' + WF.t('价值沿革') + '**'];
    if (latest) lines.push('', WF.t(plain ? '当前价值（按事件日期）：' : '**当前价值（按事件日期）**：') + text(latest));
    lines.push('');
    history.forEach(function (row) {
      const record = row.record;
      lines.push(WF.t('- {0} · {1} · 变更后价值：{2}{3}{4}', text(row.date || WF.t('未定日期')), text(row.event ? row.event.name : WF.t('关联事件不可用')),
        text(record.value), record.exchange ? ' ' + WF.t('· 兑换对象/比价：{0}', text(record.exchange)) : '', record.note ? ' ' + WF.t('· 说明：{0}', text(record.note)) : ''));
    });
    return lines.join('\n');
  }
  function currencyHistoryMarkdown(e, events) {
    return formatCurrencyHistory(e, events, false);
  }

  /* ---------- 词表（学习 Campfire Languages：自创语言/术语/度量衡词汇表，任意条目可挂） ---------- */
  let lexQ = '';
  function renderLexRows(lexicon, q) {
    const qq = String(q || '').trim().toLowerCase();
    const rows = qq ? lexicon.filter(function (l) { return (l.word + ' ' + (l.meaning || '') + ' ' + (l.note || '')).toLowerCase().indexOf(qq) !== -1; }) : lexicon;
    if (!rows.length) return '<p class="e-sub" style="margin:0">' + (qq ? '没有匹配「<span data-wf-skip>' + WF.esc(qq) + '</span>」的词条' : '还没有词条——点下方「添加词条」开始攒词汇。') + '</p>';
    return rows.map(function (l) {
      return '<div class="lex-row"><b class="lex-word" data-wf-skip>' + WF.esc(l.word) + '</b>' +
        '<span class="lex-meaning" data-wf-skip>' + WF.esc(l.meaning || '') + '</span>' +
        (l.note ? '<span class="lex-note" data-wf-skip>' + WF.esc(l.note) + '</span>' : '') +
        '<span class="secret-ops"><span class="del" data-action="wiki-lex-edit" data-lid="' + WF.esc(l.id) + '" title="编辑">✏️</span>' +
        '<span class="del" data-action="wiki-lex-del" data-lid="' + WF.esc(l.id) + '" title="删除">✕</span></span></div>';
    }).join('');
  }

  /* ---------- 能力雷达图（对标织网 App 的 OC 属性雷达） ----------
     entry.stats=[{name,value}]，3-8 个维度，值 0-100。纯 SVG 渲染，无依赖。 */
  function buildRadarSvg(stats, color) {
    const n = stats.length;
    if (n < 3) return '';
    const cx = 130, cy = 118, R = 86;
    const pt = function (i, frac) {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
      return [cx + Math.cos(ang) * R * frac, cy + Math.sin(ang) * R * frac];
    };
    let svg = '';
    [0.25, 0.5, 0.75, 1].forEach(function (f) {
      const pts = stats.map(function (_, i) { return pt(i, f).map(function (x) { return x.toFixed(1); }).join(','); }).join(' ');
      svg += '<polygon points="' + pts + '" fill="none" stroke="rgba(124,108,255,' + (f === 1 ? '.4' : '.15') + ')"/>';
    });
    stats.forEach(function (s, i) {
      const p = pt(i, 1);
      svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="rgba(124,108,255,.2)"/>';
      const lp = pt(i, 1.24);
      const anchor = Math.abs(lp[0] - cx) < 12 ? 'middle' : (lp[0] > cx ? 'start' : 'end');
      svg += '<text data-wf-skip x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + 4).toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" fill="currentColor" opacity=".75">' + WF.esc(s.name) + ' ' + Math.round(Number(s.value) || 0) + '</text>';
    });
    const val = function (s) { return Math.max(0, Math.min(100, Number(s.value) || 0)) / 100; };
    const dataPts = stats.map(function (s, i) { return pt(i, val(s)).map(function (x) { return x.toFixed(1); }).join(','); }).join(' ');
    svg += '<polygon points="' + dataPts + '" fill="' + color + '55" stroke="' + color + '" stroke-width="2"/>';
    stats.forEach(function (s, i) { const p = pt(i, val(s)); svg += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3" fill="' + color + '"/>'; });
    return '<svg class="radar-svg" viewBox="0 0 260 236" width="260" height="236" role="img" aria-label="能力雷达图">' + svg + '</svg>';
  }

  /* ---------- 视图外壳 ---------- */
  async function render() {
    const seq = ++shellRenderSeq, worldId = wid();
    const v = document.getElementById('view-wiki');
    if (!wid()) { v.innerHTML = WF.app.noWorldHtml(); return; }
    /* O-125 外壳缓存：同世界重复进入只刷列表/详情，不重建外壳 DOM */
    if (v.dataset.shellFor === wid() && v.querySelector('#wiki-list') && !filter.shellDirty) {
      const pool0 = await loadEntriesOnce();
      if (seq !== shellRenderSeq || worldId !== wid()) return;
      requestAnimationFrame(function () { if (seq === shellRenderSeq && worldId === wid()) renderTagChips(pool0); });
      await Promise.all([renderList(pool0), renderDetail(pool0)]);
      return;
    }
    v.dataset.shellFor = wid(); filter.shellDirty = false;
    /* 排序/视图偏好持久化（对标 Notion 视图记忆） */
    try {
      const _s = await WF.db.metaGet('wikiSort_' + worldId);
      if (seq !== shellRenderSeq || worldId !== wid()) return;
      if (_s && ['date', 'name', 'type', 'group'].indexOf(_s) !== -1) filter.sort = _s;
      const _v = await WF.db.metaGet('wikiView_' + worldId);
      if (seq !== shellRenderSeq || worldId !== wid()) return;
      if (_v && ['cozy', 'compact', 'gallery'].indexOf(_v) !== -1) filter.view = _v;
    } catch (eM) { /* 忽略 */ }
    if (seq !== shellRenderSeq || worldId !== wid()) return;
    v.innerHTML =
      '<div class="view-head"><div><h1><span class="he-e">📖 </span>条目图鉴</h1>' +
      '<div class="sub">条目数量不限 · 支持 [[双链]] 与 Markdown</div></div>' +
      '<div class="head-actions"><button class="btn primary" data-action="wiki-new">＋ 新建条目</button>' +
      '<button class="btn" data-action="export-world-md" title="导出当前世界为 Markdown 文稿，可在其他设备用「导入文档」(.md) 重新导入，实现手机与电脑的文档统一">📤 导出为文档</button></div></div>' +
      '<div class="split"><div class="side-list">' +
      '<div class="search-wrap"><input class="search-box" data-role="wiki-search" list="wiki-search-hist" placeholder="🔍 搜索名称 / 标签 / 字段 / 正文…" value="' + WF.esc(filter.q) + '">' +
      '<datalist id="wiki-search-hist"></datalist>' +
      '<button class="search-clear" data-action="wiki-clear-q" title="清空搜索">✕</button></div>' +
      '<div class="chip-row" id="wiki-tags"></div>' +
      '<div class="chip-row" id="wiki-chips"></div>' +
      '<div class="chip-row" style="gap:6px">' +
      '<button class="chip' + (filter.fav ? ' on' : '') + '" data-action="wiki-fav-filter" title="只看收藏">⭐</button>' +
      '<button class="chip' + (filter.scope === 'name' ? ' on' : '') + '" data-action="wiki-scope" title="搜索仅匹配名称和标签">🔤</button>' +
      '<span class="e-sub" style="margin-right:2px">排序</span>' +
      [['date', '🕐 时间'], ['name', '🔤 名称'], ['type', '📂 类型'], ['group', '📁 分组']].map(function (s) {
        return '<button class="chip' + (filter.sort === s[0] ? ' on' : '') + '" data-action="wiki-sort" data-sort="' + s[0] + '">' + s[1] + '</button>';
      }).join('') +
      '<span class="view-tg">' +
      [['cozy', '📋', '舒适视图'], ['compact', '☰', '紧凑单行'], ['gallery', '▦', '画廊卡片']].map(function (v2) {
        return '<button class="chip' + (filter.view === v2[0] ? ' on' : '') + '" data-action="wiki-view" data-mode="' + v2[0] + '" title="' + v2[2] + '">' + v2[1] + '</button>';
      }).join('') + '</span>' +
      '<span style="flex:1"></span>' +
      '<button class="chip" data-action="wiki-stats" title="条目统计">📊</button>' +
      '<button class="chip' + (batchMode ? ' on' : '') + '" data-action="wiki-batch-mode" title="批量管理：多选后批量加/移除标签或删除">☑ 批量</button></div>' +
      '<div class="list-scroll" id="wiki-list"></div>' +
      '<div class="e-sub" id="wiki-count"></div>' +
      '</div><div class="detail-panel" id="wiki-detail"></div></div>';
    /* O-71 骨架屏：列表数据到达前先铺 shimmer 占位 */
    const skBox = document.getElementById('wiki-list');
    if (skBox && !skBox.querySelector('.entry-item')) {
      skBox.innerHTML = '<div class="sk"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div>';
    }
    /* O-82 标签面板与列表/详情并行渲染 */
    /* O-118 标签面板与列表/详情共享同一次读取 */
    const pool117 = await loadEntriesOnce();
    if (seq !== shellRenderSeq || worldId !== wid()) return;
    requestAnimationFrame(function () { if (seq === shellRenderSeq && worldId === wid()) renderTagChips(pool117); });
    await Promise.all([renderList(pool117), renderDetail(pool117)]);
  }

  /* O-117 并发读取去重：同帧多次 loadEntries 共享同一 Promise */
  const pendingEntries = new Map();
  function loadEntriesOnce() {
    const worldId = wid();
    if (!pendingEntries.has(worldId)) {
      pendingEntries.set(worldId, loadEntries(true).finally(function () { pendingEntries.delete(worldId); }));
    }
    return pendingEntries.get(worldId);
  }
  /* 标签面板：统计全库标签，单击筛选 / 再击取消 */
  async function renderTagChips(pool) {
    const box = document.getElementById('wiki-tags');
    if (!box) return;
    const worldId = wid();
    const entries = pool || (await loadEntriesOnce());
    if (worldId !== wid() || box !== document.getElementById('wiki-tags')) return;
    const counts = Object.create(null);
    entries.forEach(function (e) {
      (e.tags || []).forEach(function (tg) { tg = String(tg).trim(); if (tg) counts[tg] = (counts[tg] || 0) + 1; });
    });
    const tags = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b, WF.locale()); });
    if (!tags.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
    box.style.display = '';
    box.innerHTML = '<span class="e-sub" style="margin-right:2px">🏷️</span>' + tags.map(function (tg) {
      const on = filter.tag === tg;
      return '<button class="chip' + (on ? ' on' : '') + '" data-action="wiki-tag" data-tag="' + WF.esc(tg) + '" title="' + WF.esc(WF.t('筛选标签：{0}（{1} 条）', tg, counts[tg])) + '">' +
        '<span data-wf-skip>' + WF.esc(tg) + '</span> <span class="e-sub">' + counts[tg] + '</span></button>';
    }).join('');
  }

  function renderChips(entries) {
    const box = document.getElementById('wiki-chips');
    if (!box) return;
    const types = new Set(WF.allTypes().map(function (t) { return t.name; }));
    entries.forEach(function (e) { types.add(e.type || '其他'); });
    if (!types.has(filter.type)) filter.type = '';
    const chips = [{ v: '', label: '全部' }].concat(Array.from(types, function (type) {
      return { v: type, label: WF.esc(typeIcon(type)) + ' ' + WF.typeLabelHtml(type) };
    }));
    box.innerHTML = chips.map(function (c) {
      const active = filter.type === c.v;
      const style = active && c.v ? ' style="background:' + typeColor(c.v) + '"' : '';
      return '<button class="chip' + (active ? ' active' : '') + '"' + style + ' data-action="wiki-filter" data-type="' + WF.esc(c.v) + '">' + c.label + '</button>';
    }).join('');
  }

  let listLimit = (window.innerWidth <= 950 ? 100 : 200);   /* O-132 移动端首屏步进小、桌面大 */
  function matchesFilter(e, q, events) {
    if (filter.fav && !e.favorite) return false;
    if (filter.type && (e.type || '其他') !== filter.type) return false;
    if (filter.tag && (e.tags || []).indexOf(filter.tag) === -1) return false;
    if (!q) return true;
    if (filter.scope === 'name') {
      return ((e.name || '') + ' ' + (e.tags || []).join(' ')).toLowerCase().indexOf(q) !== -1;
    }
    if (!searchCache) searchCache = new Map();
    if (!searchCache.has(e.id)) searchCache.set(e.id, searchText(e));
    return searchCache.get(e.id).includes(q) || currencySearchText(e, events).toLowerCase().includes(q);
  }

  async function renderList(pool) {
    const seq = ++listRenderSeq, worldId = wid();
    const box = document.getElementById('wiki-list');
    const cnt = document.getElementById('wiki-count');
    if (!box) return;
    const prevScroll = box.scrollTop;
    const q = (filter.q || '').trim().toLowerCase();
    const entries = pool || (await loadEntries(true));
    if (seq !== listRenderSeq || worldId !== wid() || box !== document.getElementById('wiki-list')) return;
    renderChips(entries);
    if (q.length >= 2) {
      try {
        let h2 = JSON.parse(localStorage.getItem('wf_search_hist') || '[]');
        if (h2.indexOf(q) === -1) { h2.unshift(q); h2 = h2.slice(0, 6); localStorage.setItem('wf_search_hist', JSON.stringify(h2)); }
      } catch (eH) { /* 忽略 */ }
    }
    const events = q && filter.scope !== 'name' ? eventIndex(entries) : null;
    const list = entries.filter(function (e) { return matchesFilter(e, q, events); }).sort(function (a, b) {
      if (filter.sort === 'name') {
        /* O-73 排序键缓存：避免每次全量 localeCompare */
        if (!nameLC) nameLC = new Map();
        if (!nameLC.has(a.id)) nameLC.set(a.id, (a.name || '').toLowerCase());
        if (!nameLC.has(b.id)) nameLC.set(b.id, (b.name || '').toLowerCase());
        return nameLC.get(a.id).localeCompare(nameLC.get(b.id), WF.locale());
      }
      if (filter.sort === 'type') {
        /* O-129 类型键缓存 */
        if (!nameLC) nameLC = new Map();
        if (!nameLC.has('t' + a.id)) nameLC.set('t' + a.id, a.type || '');
        if (!nameLC.has('t' + b.id)) nameLC.set('t' + b.id, b.type || '');
        return nameLC.get('t' + a.id).localeCompare(nameLC.get('t' + b.id), WF.locale()) || (b.updatedAt - a.updatedAt);
      }
      if (filter.sort === 'group') {
        const ga = String(a.group || '').trim(), gb = String(b.group || '').trim();
        if (!ga && gb) return 1;          /* 未分组排最后 */
        if (ga && !gb) return -1;
        if (ga !== gb) return ga.localeCompare(gb, WF.locale());
        return (b.favorite - a.favorite) || (b.updatedAt - a.updatedAt);
      }
      return (b.favorite - a.favorite) || (b.updatedAt - a.updatedAt);
    });
    const shown = list.slice(0, listLimit);
    /* 搜索命中高亮：<mark> 包裹名称中的匹配段 */
    const hl = function (name) {
      if (!q) return WF.esc(name);
      const i = String(name).toLowerCase().indexOf(q);
      if (i < 0) return WF.esc(name);
      return WF.esc(String(name).slice(0, i)) + '<mark>' + WF.esc(String(name).slice(i, i + q.length)) + '</mark>' + WF.esc(String(name).slice(i + q.length));
    };
    /* 批量模式：顶部操作条 + 勾选态样式 */
    const batchBar = batchMode
      ? '<div class="batch-bar">' +
        '<button class="btn small" data-action="wiki-batch-all">全选</button>' +
        '<button class="btn small" data-action="wiki-batch-none">清空</button>' +
        '<span class="e-sub">已选 ' + batchSel.size + '</span>' +
        '<button class="btn small primary" data-action="wiki-batch-addtag" ' + (batchSel.size ? '' : 'disabled') + ' title="给选中条目添加标签">＋ 标签</button>' +
        '<button class="btn small" data-action="wiki-batch-rmtag" ' + (batchSel.size ? '' : 'disabled') + ' title="从选中条目移除标签">− 标签</button>' +
        '<button class="btn small" data-action="wiki-batch-group" ' + (batchSel.size ? '' : 'disabled') + ' title="批量设置分组">📁 分组</button>' +
        '<button class="btn small" data-action="wiki-batch-status" ' + (batchSel.size ? '' : 'disabled') + ' title="批量设置状态">🚦 状态</button>' +
        '<button class="btn small" data-action="wiki-batch-type" ' + (batchSel.size ? '' : 'disabled') + ' title="批量转换类型">🔀 类型</button>' +
        '<button class="btn small" data-action="wiki-batch-export" ' + (batchSel.size ? '' : 'disabled') + ' title="导出所选条目为合并 Markdown">📤 导出</button>' +
        '<button class="btn small danger" data-action="wiki-batch-del" ' + (batchSel.size ? '' : 'disabled') + '>🗑️ 删除</button>' +
        '</div>'
      : '';
    if (refDirty || !refCounts) {
      refCounts = new Map();
      try {
        const re2 = /\[\[\s*([^\]\|]+?)\s*(\|[^\]]*)?\]\]/g;
        entries.forEach(function (e2) {
          const b2 = e2.body || '';
          if (b2.indexOf('[[') === -1) return;
          let m3; re2.lastIndex = 0;
          while ((m3 = re2.exec(b2))) {
            const nm = m3[1];
            refCounts.set(nm, (refCounts.get(nm) || 0) + 1);
          }
        });
      } catch (eR) { /* 忽略 */ }
      refDirty = false;
    }
    const snippetOf = function (e) { return (e.body || '').slice(0, 160).replace(/\s+/g, ' ').trim().slice(0, 64); };
    const shortDate = function (ts) { const d2 = new Date(ts || Date.now()); const p2 = function (x) { return (x < 10 ? '0' : '') + x; }; return p2(d2.getMonth() + 1) + '-' + p2(d2.getDate()); };
    const rowHtml = function (e) {
      const checked = batchSel.has(e.id);
      const color = typeColor(e.type);
      const thumb = e.coverThumb || e.cover;
      const snip = snippetOf(e).replace(/^#{1,6}\s+/, '').replace(/\[\[|\]\]/g, '');
      const refN = refCounts ? (refCounts.get(e.name) || 0) : 0;
      return '<div class="entry-item' + (e.id === sel && !batchMode ? ' active' : '') + (batchMode && checked ? ' batch-on' : '') + '" data-action="wiki-select" data-id="' + e.id + '" data-ic="' + WF.esc(String(e.name || '').trim().charAt(0).toUpperCase()) + '" title="' + WF.esc(WF.t('{0} · 更新于 {1}{2}', WF.typeLabel(e.type || '其他'), WF.fmtDate(e.updatedAt), refN ? ' ' + WF.t('· 被引用 {0} 次', refN) : '')) + '">' +
        (batchMode ? '<span class="batch-check">' + (checked ? '✓' : '') + '</span>' : '') +
        (thumb ? '<img class="ei-thumb" src="' + thumb + '" alt="" loading="lazy" decoding="async">' :
          '<span class="ei-thumb ei-thumb-icon" style="background:' + color + '26">' + WF.esc(typeIcon(e.type)) + '</span>') +
        '<div class="ei-main">' +
        '<div class="ei-title"><span data-wf-skip>' + (e.favorite ? '<span class="ei-star">⭐</span>' : '') + hl(e.name) + '</span></div>' +
        '<div class="ei-snip" data-wf-skip>' + (snip ? WF.esc(snip) : '<span class="ei-none">' + WF.esc(WF.t('暂无正文')) + '</span>') + '</div></div>' +
        '<div class="ei-meta">' +
        (e.status ? '<span class="ei-status" style="color:' + (STATUS_COLOR[e.status] || '#8b90a5') + '">● ' + WF.esc(e.status) + '</span>' : '') +
        '<span class="ei-pill" style="background:' + color + '1f;color:' + color + '">' + WF.typeLabelHtml(e.type || '其他') + '</span>' +
        '<span class="ei-date">' + (refN > 0 ? '<span class="ei-ref" title="被 ' + refN + ' 条条目引用">🔗' + refN + '</span>' : '') + shortDate(e.updatedAt) + '</span></div>' +
        '</div>';
    };
    let rowsHtml = shown.map(function (e) { return rowHtml(e); }).join('');
    if (filter.sort === 'group') {
      const groups = new Map();
      shown.forEach(function (e) {
        const group = String(e.group || '').trim();
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push(rowHtml(e));
      });
      rowsHtml = Array.from(groups, function ([group, arr]) {
        const collapsed = groupCollapsed.has(group);
        return '<div class="group-head' + (collapsed ? ' closed' : '') + '" data-action="wiki-group-toggle" data-g="' + WF.esc(group) + '">' +
          (collapsed ? '📂' : '📁') + ' ' + (group ? '<span data-wf-skip>' + WF.esc(group) + '</span>' : WF.esc(WF.t('未分组'))) +
          '<span class="e-sub">' + arr.length + ' 条</span></div>' +
          (collapsed ? '' : arr.join(''));
      }).join('');
    }
    /* 名称排序时的首字索引条（通讯录式快速跳转） */
    let alphaBar = '';
    if (filter.sort === 'name' && list.length > 8 && !batchMode) {
      const chars = [];
      const seenC = {};
      list.forEach(function (e) {
        const ch = String(e.name || '').trim().charAt(0).toUpperCase();
        if (ch && !seenC[ch]) { seenC[ch] = 1; chars.push(ch); }
      });
      if (chars.length > 1) alphaBar = '<div class="alpha-bar">' + chars.map(function (ch) {
        return '<span class="ab-ch" data-wf-skip data-action="wiki-jump-ic" data-ic="' + WF.esc(ch) + '">' + WF.esc(ch) + '</span>';
      }).join('') + '</div>';
    }
    box.innerHTML = alphaBar + batchBar + (list.length ? rowsHtml +
    (list.length > shown.length
      ? '<button class="btn" data-action="wiki-more" style="width:100%;margin-top:8px">显示更多（还有 ' + (list.length - shown.length) + ' 条）</button>'
      : '')
    : (batchBar || '') + (entries.length
      ? '<div class="empty"><div class="big">📭</div><p>没有匹配的条目</p></div>'
      : '<div class="empty"><div class="big">🌱</div><p>这个世界还是一片空白</p>' +
        '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px">' +
        '<button class="btn primary" data-action="wiki-new">＋ 新建条目</button>' +
        '<button class="btn" data-action="import-doc">📥 导入文档一键成条</button></div>' +
        '<p class="e-sub" style="margin-top:10px">提示：也可以去「交互地图」→「根据地点自动绘制」生成世界底图</p></div>'));
    /* 保持滚动位置：批量勾选时列表重渲染不应跳回顶部 */
    requestAnimationFrame(function () {
      if (prevScroll > 0) box.scrollTop = prevScroll; else if (savedScrollTop > 0) box.scrollTop = savedScrollTop;
    });
    box.onscroll = function () { savedScrollTop = box.scrollTop; };
    try {
      const dl2 = document.getElementById('wiki-search-hist');
      if (dl2) {
        let h2 = [];
        try { h2 = JSON.parse(localStorage.getItem('wf_search_hist') || '[]'); } catch (eH) { h2 = []; }
        dl2.innerHTML = h2.map(function (w2) { return '<option value="' + WF.esc(w2) + '"></option>'; }).join('');
      }
    } catch (eD) { /* 忽略 */ }
    /* 应用当前视图样式（舒适/紧凑/画廊） */
    box.classList.remove('v-compact', 'v-gallery');
    if (filter.view === 'compact') box.classList.add('v-compact');
    if (filter.view === 'gallery') box.classList.add('v-gallery');
    if (cnt) cnt.textContent = '共 ' + WF.fmtN(list.length) + ' 条 · 无上限' + (batchMode ? ' · 批量模式：点条目勾选' : '');
  }
  let moreBusy = false;
  WF.action('wiki-more', function () {
    if (moreBusy) return;
    moreBusy = true;
    listLimit += 200;   /* O-126 步进 150→200，减少全量重建次数 */
    setTimeout(function () { moreBusy = false; }, 120);
    renderList();
  });

  /* ---------- 批量管理 ---------- */
  WF.action('wiki-batch-mode', function () {
    batchMode = !batchMode;
    filter.shellDirty = true;
    if (!batchMode) batchSel.clear();
    renderList();
    const btn = document.querySelector('[data-action="wiki-batch-mode"]');
    if (btn) btn.classList.toggle('on', batchMode);
  });
  WF.action('wiki-batch-all', function () {
    /* 全选 = 当前过滤结果全选（与所见一致） */
    (async function () {
      const entries = await loadEntries(true);
      const q = filter.q.trim().toLowerCase();
      const events = q && filter.scope !== 'name' ? eventIndex(entries) : null;
      entries.forEach(function (e) {
        if (matchesFilter(e, q, events)) batchSel.add(e.id);
      });
      renderList();
    })();
  });
  WF.action('wiki-batch-none', function () { batchSel.clear(); renderList(); });
  async function batchApplyTags(add) {
    if (!batchSel.size) return;
    const res = await WF.openFormModal({
      title: WF.t(add ? '给 {0} 个条目添加标签' : '从 {0} 个条目移除标签', batchSel.size),
      fields: [{ name: 'tags', label: '标签（逗号分隔，可多个）', required: true }],
      submitText: add ? '＋ 添加' : '− 移除'
    });
    if (!res || !res.tags) return;
    const tags = res.tags.split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!tags.length) return;
    let n = 0;
    WF.db.beginBulk();
    for (const id of batchSel) {
      const e = await WF.db.get('entries', id);
      if (!e) continue;
      if (add) {
        e.tags = e.tags || [];
        tags.forEach(function (tg) { if (e.tags.indexOf(tg) === -1) e.tags.push(tg); });
      } else {
        e.tags = (e.tags || []).filter(function (tg) { return tags.indexOf(tg) === -1; });
      }
      e.updatedAt = Date.now();
      await WF.db.put('entries', e);
      n++;
    }
    await WF.app.touchWorld();
    WF.toast(WF.t(add ? '已为 {0} 个条目添加标签' : '已从 {0} 个条目移除标签', n), 'ok');
    renderTagChips();
    renderList();
    renderDetail();
  }
  /* 分组折叠开关（LegendKeeper 式归档浏览） */
  WF.action('wiki-group-toggle', function (el) {
    const g = el.dataset.g;
    if (groupCollapsed.has(g)) groupCollapsed.delete(g); else groupCollapsed.add(g);
    renderList();
  });

  function withTemplateFields(type, fields, tpl) {
    const merged = Object.assign(Object.create(null), fields);
    const defaults = (Object.prototype.hasOwnProperty.call(WF.FIELDS, type) ? WF.FIELDS[type] : []).concat((tpl && tpl.fields) || []);
    defaults.forEach(function ([name, value]) {
      if (merged[name] == null || !String(merged[name]).trim()) merged[name] = value == null ? '' : value;
    });
    return merged;
  }
  const defaultLoreTemplates = new Map([['货币', 'currency'], ['自然', 'nature'], ['物种', 'species'], ['文明', 'civilization'], ['社会', 'society']]);

  /* 套用模板：正文追加/替换（替换自动备份到历史），并补齐空字段 */
  WF.action('wiki-apply-tpl', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const tpls = WF.TEMPLATES.filter(function (t) { return t.type === e.type; })
      .concat(WF.TEMPLATES.filter(function (t) { return t.type === '其他' && t.type !== e.type; }));
    if (!tpls.length) { WF.toast('暂无可用模板', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '📄 套用模板到「' + e.name + '」',
      fields: [
        { name: 'tpl', label: '模板', type: 'select', value: tpls[0].id, options: tpls.map(function (t) { return { value: t.id, label: t.label + '（' + t.type + '）' }; }) },
        { name: 'mode', label: '应用方式', type: 'select', value: 'append', options: [
          { value: 'append', label: '追加到正文末尾（保留现有内容）' },
          { value: 'replace', label: '替换正文（旧文自动备份到历史）' }
        ] }
      ],
      submitText: '套用'
    });
    if (!res || !res.tpl) return;
    const tpl = tpls.find(function (t) { return t.id === res.tpl; });
    if (!tpl) return;
    if (res.mode === 'replace') {
      if ((e.body || '').trim()) {
        const hist = e.hist || [];
        hist.unshift({ at: Date.now(), body: e.body });
        while (hist.length > 5) hist.pop();
        e.hist = hist;
      }
      e.body = tpl.body;
    } else {
      e.body = (e.body || '').replace(/\s+$/, '') + (e.body ? '\n\n' : '') + tpl.body;
    }
    e.fields = withTemplateFields(e.type, e.fields, tpl);
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    editing = true;
    await render();
    WF.toast('模板已套用，可继续编辑', 'ok');
  });

  /* O-245 大纲导出 Markdown */
  WF.action('ol-export-md', async function () {
    const data = await WF.db.metaGet('storyOutline_' + WF.app.worldId);
    if (!data || !(data.volumes || []).length) { WF.toast('大纲为空', 'warn'); return; }
    const L = ['# ' + WF.t('故事大纲') + '\n'];
    if (data.synopsis) L.push('> ' + String(data.synopsis).replace(/\n/g, '\n> ') + '\n');
    (data.volumes || []).forEach(function (v2) {
      L.push('\n## 📚 ' + (v2.title || WF.t('未命名卷')) + '\n');
      if (v2.summary) L.push(v2.summary + '\n');
      (v2.chapters || []).forEach(function (ch) {
        L.push('\n### ' + (ch.title || WF.t('未命名章')) + WF.t('（{0}）', WF.t(ch.status || '计划中')) + '\n');
        if (ch.outline) L.push(ch.outline + '\n');
      });
    });
    WF.download(WF.t('故事大纲-{0}.md', WF.fmtDate(Date.now())), L.join('\n'), 'text/markdown');
    WF.toast('大纲已导出', 'ok');
  });

  /* O-44 复制条目 Markdown / O-45 复制纯文本摘要 */
  WF.action('wiki-copy-md', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const L = ['# ' + e.name + '\n', WF.t('> 类型：{0} {1}', typeIcon(e.type), WF.typeLabel(e.type || '其他')) + '\n'];
    if ((e.tags || []).length) L.push(WF.t('> 标签：{0}', e.tags.map(function (tg) { return '#' + tg; }).join(' ')) + '\n');
    const fk = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k]).trim(); });
    fk.forEach(function (k) { L.push(WF.t('- **{0}**：{1}', WF.fieldLabel(e.type, k), e.fields[k])); });
    const history = currencyHistoryMarkdown(e, eventIndex(await loadEntries(true)));
    if (history) L.push('\n' + history + '\n');
    if ((e.body || '').trim()) L.push('\n' + e.body.trim());
    try { await navigator.clipboard.writeText(L.join('\n')); WF.toast('Markdown 已复制到剪贴板', 'ok'); }
    catch (eC) { WF.download(e.name + '.md', L.join('\n')); }
  });
  WF.action('wiki-share-text', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const history = formatCurrencyHistory(e, eventIndex(await loadEntries(true)), true);
    const txt = e.name + WF.t('（{0}）', WF.typeLabel(e.type)) + '\n' + WF.mdPlain(e.body || '').slice(0, 200) +
      (history ? '\n\n' + history : '');
    try { await navigator.clipboard.writeText(txt); WF.toast('摘要已复制，可直接粘贴分享', 'ok'); }
    catch (eC) { WF.toast('复制失败', 'warn'); }
  });

  /* 批量设置分组 */
  /* O-149 批量转换类型 */
  WF.action('wiki-batch-type', async function () {
    if (!batchSel.size) return;
    const res = await WF.openFormModal({
      title: '🔀 批量转换类型（已选 ' + batchSel.size + ' 条）',
      fields: [{ name: 'type', label: '目标类型', type: 'select', required: true, options: WF.allTypes().map(function (t) { return { value: t.name, label: t.icon + ' ' + t.name }; }) }],
      submitText: '转换'
    });
    if (!res || !res.type) return;
    WF.db.beginBulk();
    for (const id of batchSel) {
      const e2 = await WF.db.get('entries', id);
      if (!e2) continue;
      e2.type = res.type;
      await WF.db.put('entries', e2);
    }
    WF.db.endBulk();
    filter.shellDirty = true;
    await render();
    WF.toast('已转换为「' + res.type + '」', 'ok');
  });

  /* O-150 批量导出所选条目（合并 Markdown） */
  WF.action('wiki-batch-export', async function () {
    if (!batchSel.size) return;
    const L = [WF.t('# 导出所选条目') + '\n', WF.t('> 导出于 {0} · 共 {1} 条', WF.fmtDate(Date.now()), batchSel.size) + '\n'];
    const events = eventIndex(await loadEntries(true));
    for (const id of batchSel) {
      const e2 = await WF.db.get('entries', id);
      if (!e2) continue;
      L.push('\n---\n\n## ' + typeIcon(e2.type) + ' ' + e2.name + '\n');
      const fk = Object.keys(e2.fields || {}).filter(function (k) { return String(e2.fields[k]).trim(); });
      fk.forEach(function (k) { L.push(WF.t('- **{0}**：{1}', WF.fieldLabel(e2.type, k), e2.fields[k])); });
      const history = currencyHistoryMarkdown(e2, events);
      if (history) L.push('\n' + history + '\n');
      if ((e2.body || '').trim()) L.push('\n' + e2.body.trim() + '\n');
    }
    WF.download(WF.t('所选条目-{0}.md', WF.fmtDate(Date.now())), L.join('\n'), 'text/markdown');
    WF.toast(WF.t('已导出 {0} 条合并文档', batchSel.size), 'ok');
  });

  /* O-151 一键清理空条目 */
  WF.action('wiki-clean-empty', async function () {
    const entries = await loadEntries(true);
    const empties = entries.filter(function (e2) {
      return e2.worldId === wid() && !currencyRecords(e2).length && !(e2.body || '').trim() && !Object.keys(e2.fields || {}).some(function (k) { return String(e2.fields[k]).trim(); }) && !(e2.tags || []).length && !(e2.cover || e2.coverThumb);
    });
    if (!empties.length) { WF.toast('没有空条目，很干净！', 'ok'); return; }
    const ok = await WF.confirm('发现 ' + empties.length + ' 个空条目（无正文/字段/标签/封面）。全部移入回收站？');
    if (!ok) return;
    WF.db.beginBulk();
    for (const e2 of empties) {
      await WF.db.trashPut('entry', e2, { worldId: e2.worldId });
      await WF.db.del('entries', e2.id);
    }
    WF.db.endBulk();
    await render();
    WF.toast('已清理 ' + empties.length + ' 个空条目', 'ok');
  });

  /* O-153 合并到其他条目 */
  WF.action('wiki-merge-into', async function () {
    if (!sel) return;
    const src = await WF.db.get('entries', sel);
    if (!src) return;
    const others = (await loadEntries(true)).filter(function (e2) { return e2.id !== sel; });
    if (!others.length) { WF.toast('没有可合并的目标条目', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '🔀 把「' + src.name + '」合并到…',
      fields: [
        { name: 'to', label: '目标条目', type: 'select', required: true, options: others.map(function (e2) { return { value: e2.id, label: typeIcon(e2.type) + ' ' + e2.name }; }) },
        { name: 'keep', label: '本条处理后', type: 'select', value: 'trash', options: [{ value: 'trash', label: '移入回收站' }, { value: 'keep', label: '保留不动' }] }
      ],
      submitText: '合并'
    });
    if (!res || !res.to) return;
    const dst = await WF.db.get('entries', res.to);
    if (!dst) return;
    const ok = await WF.confirm('把「' + src.name + '」的内容并入「' + dst.name + '」？\n正文将追加为独立章节，字段与标签并入目标。');
    if (!ok) return;
    const clone = JSON.parse(JSON.stringify(dst));
    clone.body = (clone.body || '').replace(/\s+$/, '') + WF.t('\n\n## 来自「{0}」\n\n', src.name) + (src.body || '').trim();
    Object.keys(src.fields || {}).forEach(function (k) {
      clone.fields = clone.fields || {};
      if (!(k in clone.fields) || !String(clone.fields[k]).trim()) clone.fields[k] = src.fields[k];
    });
    (src.tags || []).forEach(function (tg) { clone.tags = clone.tags || []; if (clone.tags.indexOf(tg) === -1) clone.tags.push(tg); });
    clone.updatedAt = Date.now();
    await WF.db.put('entries', clone);
    if (res.keep !== 'keep') {
      await WF.db.trashPut('entry', src, { worldId: src.worldId });
      await WF.db.del('entries', src.id);
    }
    sel = clone.id;
    filter.shellDirty = true;
    await render();
    WF.toast('已合并到「' + dst.name + '」', 'ok');
  });

  /* O-154 全局名称替换（含 [[引用]] 同步） */
  WF.action('wiki-rename-global', async function () {
    const pool2 = await loadEntries(true);
    const res = await WF.openFormModal({
      title: '🔁 全局名称替换（含 [[引用]] 同步）',
      fields: [
        { name: 'old', label: '原名（精确匹配）', required: true },
        { name: 'new', label: '新名称', required: true }
      ],
      submitText: '下一步'
    });
    if (!res || !res.old || !res.new) return;
    const old2 = String(res.old).trim(), new2 = String(res.new).trim();
    if (old2 === new2) return;
    const escOld = old2.replace(/[.*+?^()|[\]\\]/g, '\\$&');
    const refRe = new RegExp('\\[\\[\\s*' + escOld + '\\s*(\\|[^\\]]*)?\\]\\]', 'g');
    const nameHits = pool2.filter(function (e2) { return e2.name === old2; });
    let refCount2 = 0;
    pool2.forEach(function (e2) { const m2 = (e2.body || '').match(refRe); if (m2) refCount2 += m2.length; });
    const ok2 = await WF.confirm('条目重命名 ' + nameHits.length + ' 个；正文 [[引用]] 将改写 ' + refCount2 + ' 处。继续？');
    if (!ok2) return;
    WF.db.beginBulk();
    for (const e2 of nameHits) {
      const c2 = JSON.parse(JSON.stringify(e2));
      c2.name = new2;
      await WF.db.put('entries', c2);
    }
    for (const e2 of pool2) {
      if (!(e2.body || '').match(refRe)) continue;
      const c2 = JSON.parse(JSON.stringify(e2));
      c2.body = c2.body.replace(refRe, '[[' + new2 + '$1]]');
      await WF.db.put('entries', c2);
    }
    WF.db.endBulk();
    await render();
    WF.toast('替换完成：' + nameHits.length + ' 个条目名 / ' + refCount2 + ' 处引用', 'ok');
  });

  WF.action('wiki-batch-group', async function () {
    if (!batchSel.size) return;
    const entries = await loadEntries(true);
    const seen = {};
    entries.forEach(function (e2) { const g = String(e2.group || '').trim(); if (g) seen[g] = 1; });
    const names = Object.keys(seen);
    const res = await WF.openFormModal({
      title: '📁 批量分组（已选 ' + batchSel.size + ' 条）',
      fields: [
        { name: 'mode', label: '方式', type: 'select', value: 'set', options: [
          { value: 'set', label: '设为下方分组' },
          { value: 'clear', label: '清除分组' }
        ] },
        { name: 'group', label: '分组名称' + (names.length ? '（现有：' + names.slice(0, 6).join('、') + (names.length > 6 ? '…' : '') + '）' : ''), placeholder: '例如：北境家族 / 第一卷' }
      ],
      submitText: '应用'
    });
    if (!res) return;
    WF.db.beginBulk();
    for (const id of batchSel) {
      const e2 = await WF.db.get('entries', id);
      if (!e2) continue;
      e2.group = res.mode === 'clear' ? '' : String(res.group || '').trim();
      await WF.db.put('entries', e2);
    }
    WF.db.endBulk();
    await render();
    WF.toast('分组已更新', 'ok');
  });

  WF.action('wiki-batch-addtag', function () { batchApplyTags(true); });
  WF.action('wiki-batch-rmtag', function () { batchApplyTags(false); });
  WF.action('wiki-batch-del', async function () {
    if (!batchSel.size) return;
    const ok = await WF.confirm('确定删除选中的 ' + batchSel.size + ' 个条目？相关关系将一并删除，地图标记解除关联。\n（可在 设置 → 回收站 恢复，保留 30 天）');
    if (!ok) return;
    const maps = (await WF.db.all('maps')).filter(function (m) { return m.worldId === wid(); });
    let mapsChanged = false;
    for (const id of batchSel) {
      const e = await WF.db.get('entries', id);
      if (e) await WF.db.trashPut('entry', e, { worldId: e.worldId });
      await WF.db.delWhere('edges', function (x) { return x.fromId === id || x.toId === id; });
      maps.forEach(function (m) {
        (m.markers || []).forEach(function (mk) { if (mk.entryId === id) { mk.entryId = null; mapsChanged = true; } });
      });
      await WF.db.del('entries', id);
    }
    WF.db.endBulk();
    if (mapsChanged) await WF.db.putMany('maps', maps);
    if (sel && batchSel.has(sel)) { sel = null; editing = false; }
    await WF.app.touchWorld();
    WF.toast('已删除 ' + batchSel.size + ' 个条目', 'ok');
    batchSel.clear();
    renderTagChips();
    await renderList();
    await renderDetail();
  });

  WF.action('wiki-tag', function (el) {
    const tg = el.dataset.tag || '';
    filter.tag = (filter.tag === tg) ? '' : tg;
    listLimit = 150;
    renderTagChips();
    renderList();
  });
  WF.action('wiki-sort', function (el) {
    filter.sort = el.dataset.sort || 'date';
    filter.shellDirty = true;
    listLimit = 150;
    savedScrollTop = 0;
    try { WF.metaSetSoon('wikiSort_' + wid(), filter.sort); } catch (eS) { /* 忽略 */ }
    renderList();
  });

  /* 视图切换（舒适/紧凑/画廊）+ 持久化 */
  WF.action('wiki-view', function (el) {
    filter.view = el.dataset.mode || 'cozy';
    filter.shellDirty = true;
    listLimit = 150;
    savedScrollTop = 0;
    try { WF.metaSetSoon('wikiView_' + wid(), filter.view); } catch (eV) { /* 忽略 */ }
    document.querySelectorAll('.view-tg .chip').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === filter.view); });
    renderList();
  });

  /* 清空搜索 */
  WF.action('wiki-clear-q', function () {
    filter.q = ''; listLimit = 150; savedScrollTop = 0;
    const inp = document.querySelector('[data-role="wiki-search"]');
    if (inp) inp.value = '';
    renderList();
  });

  /* 只看收藏 */
  WF.action('wiki-fav-filter', function (el) {
    filter.fav = !filter.fav;
    el.classList.toggle('on', filter.fav);
    listLimit = 150; savedScrollTop = 0;
    renderList();
  });

  /* 搜索范围：全部 / 仅名称标签 */
  WF.action('wiki-scope', function (el) {
    filter.scope = filter.scope === 'name' ? 'all' : 'name';
    el.classList.toggle('on', filter.scope === 'name');
    listLimit = 150; savedScrollTop = 0;
    renderList();
  });

  /* 首字索引跳转 */
  WF.action('wiki-jump-ic', function (el) {
    const row = document.querySelector('.entry-item[data-ic="' + (el.dataset.ic || '').replace(/"/g, '') + '"]');
    if (row) row.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  /* 批量设置状态 */
  WF.action('wiki-batch-status', async function () {
    if (!batchSel.size) return;
    const res = await WF.openFormModal({
      title: '🚦 批量设置状态（已选 ' + batchSel.size + ' 条）',
      fields: [
        { name: 'status', label: '状态', type: 'select', value: '', options: [
          { value: '', label: '（清除状态）' },
          { value: '草稿', label: '草稿' },
          { value: '完善中', label: '完善中' },
          { value: '已完成', label: '已完成' }
        ] }
      ],
      submitText: '应用'
    });
    if (!res) return;
    WF.db.beginBulk();
    for (const id of batchSel) {
      const e2 = await WF.db.get('entries', id);
      if (!e2) continue;
      e2.status = res.status || '';
      await WF.db.put('entries', e2);
    }
    WF.db.endBulk();
    await render();
    WF.toast('状态已更新', 'ok');
  });

  function renderCurrencyHistory(e, pool) {
    if (e.type !== '货币') return '';
    const history = currencyHistory(e, eventIndex(pool));
    const latest = latestCurrencyValue(e, history);
    const entryAttr = ' data-entry-id="' + WF.esc(e.id) + '"';
    return '<section class="ed-section"><h3>价值沿革</h3>' +
      (latest ? '<p>当前价值（按事件日期）：<strong data-wf-skip>' + WF.esc(latest) + '</strong></p>' : '') +
      (history.length ? history.map(function (row) {
        const record = row.record;
        const recordAttr = entryAttr + ' data-record-id="' + WF.esc(record.id) + '"';
        return '<div class="rel-row" style="flex-wrap:wrap;overflow-wrap:anywhere">' +
          '<span class="e-sub"' + (row.date ? ' data-wf-skip' : '') + '>' + WF.esc(row.date || '未定日期') + '</span>' +
          (row.event ? '<button type="button" class="btn small" data-action="wiki-currency-open-event" data-id="' + WF.esc(row.event.id) + '"><span data-wf-skip>' + WF.esc(row.event.name) + '</span></button>' : '<span class="e-sub">关联事件不可用</span>') +
          '<strong>' + WF.esc(WF.t('变更后价值：')) + '<span data-wf-skip>' + WF.esc(record.value) + '</span></strong>' +
          '<span style="margin-left:auto;display:flex;gap:4px">' +
          '<button type="button" class="btn small" data-action="wiki-currency-edit"' + recordAttr + '>编辑</button>' +
          '<button type="button" class="btn small danger" data-action="wiki-currency-delete"' + recordAttr + '>删除</button></span>' +
          (record.exchange ? '<div style="flex-basis:100%">' + WF.t('兑换对象/比价：{0}', '<span data-wf-skip>' + WF.esc(record.exchange) + '</span>') + '</div>' : '') +
          (record.note ? '<div style="flex-basis:100%;white-space:pre-wrap">' + WF.t('说明：{0}', '<span data-wf-skip>' + WF.esc(record.note) + '</span>') + '</div>' : '') + '</div>';
      }).join('') : '<p class="e-sub">还没有价值变更记录。</p>') +
      '<button type="button" class="btn small" data-action="wiki-currency-add"' + entryAttr + '>＋ 记录价值变更</button></section>';
  }

  function isCurrentCurrency(e, worldId) {
    return e && e.type === '货币' && e.worldId === worldId && worldId === wid();
  }
  async function saveCurrencyHistory(e, records) {
    e.currencyHistory = records;
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    if (e.worldId !== wid()) return;
    await WF.app.touchWorld();
    await renderList();
    if (sel === e.id && !editing) await renderDetail();
    WF.toast('价值沿革已更新', 'ok');
  }
  async function editCurrencyHistory(el, edit) {
    const entryId = el.dataset.entryId, recordId = el.dataset.recordId, worldId = wid();
    const e = await WF.db.get('entries', entryId);
    if (!isCurrentCurrency(e, worldId)) return;
    const record = edit ? currencyRecords(e).find(function (row) { return row.id === recordId; }) : null;
    if (edit && !record) return;
    const options = Array.from(eventIndex(await loadEntries(true)).values()).sort(function (a, b) {
      return compareEventDates(eventDate(a), eventDate(b)) || String(a.name).localeCompare(String(b.name), WF.locale());
    }).map(function (event) {
      return { value: event.id, label: event.name + ' · ' + (eventDate(event) || '未定日期') };
    });
    if (worldId !== wid()) return;
    if (!options.length) { WF.toast('请先在当前世界创建事件，再关联价值变更。', 'warn'); return; }
    const res = await WF.openFormModal({
      title: edit ? '编辑价值变更' : '记录价值变更',
      fields: [
        { name: 'eventId', label: '触发事件（使用该事件日期）', type: 'select', required: true,
          value: record && record.eventId, options: [{ value: '', label: '请选择当前世界的事件' }].concat(options) },
        { name: 'value', label: '变更后价值', required: true, value: record && record.value, placeholder: '例如：基准价值的 0.75 倍' },
        { name: 'exchange', label: '兑换对象/比价（可选）', value: record && record.exchange, placeholder: '例如：1 银铢 = 12 铜钱' },
        { name: 'note', label: '说明（可选）', type: 'textarea', rows: 3, value: record && record.note }
      ]
    });
    if (!res) return;
    const value = String(res.value == null ? '' : res.value).trim();
    if (!value) { WF.toast('请填写变更后价值。', 'warn'); return; }
    const event = res.eventId && await WF.db.get('entries', res.eventId);
    const current = await WF.db.get('entries', entryId);
    if (!isCurrentCurrency(current, worldId)) return;
    if (!event || event.type !== '事件' || event.worldId !== worldId) {
      WF.toast('请选择当前世界中可用的事件。', 'warn'); return;
    }
    const records = currencyRecords(current);
    const index = edit ? records.findIndex(function (row) { return row.id === recordId; }) : records.length;
    if (index < 0) { WF.toast('这条价值记录已被删除。', 'warn'); return; }
    records[index] = { id: edit ? recordId : WF.uid(), eventId: event.id, value: value, exchange: res.exchange || '', note: res.note || '' };
    await saveCurrencyHistory(current, records);
  }
  WF.action('wiki-currency-add', function (el) { return editCurrencyHistory(el, false); });
  WF.action('wiki-currency-edit', function (el) { return editCurrencyHistory(el, true); });
  WF.action('wiki-currency-delete', async function (el) {
    const entryId = el.dataset.entryId, recordId = el.dataset.recordId, worldId = wid();
    if (!await WF.confirm('删除这条价值变更记录？')) return;
    const e = await WF.db.get('entries', entryId);
    if (!isCurrentCurrency(e, worldId)) return;
    const records = currencyRecords(e);
    const remaining = records.filter(function (row) { return row.id !== recordId; });
    if (remaining.length !== records.length) await saveCurrencyHistory(e, remaining);
  });
  WF.action('wiki-currency-open-event', async function (el) {
    const event = await WF.db.get('entries', el.dataset.id);
    if (event && event.type === '事件' && event.worldId === wid()) await openEntry(event.id);
    else WF.toast('关联事件不可用。', 'warn');
  });

  /* ---------- 详情 ---------- */
  async function renderDetail(poolPre) {
    const d = document.getElementById('wiki-detail');
    if (!d) return;
    if (!sel) {
      if (window.innerWidth <= 950) { var sp0 = document.querySelector('.split'); if (sp0) sp0.classList.remove('detail-open'); }
      d.innerHTML = '<div class="empty"><div class="big">📖</div><p>选择一个条目，或新建条目开始构建你的世界。</p>' +
        '<button class="btn primary" data-action="wiki-new">＋ 新建条目</button></div>';
      return;
    }
    const entryId = sel;
    const e = await WF.db.get('entries', entryId);
    if (sel !== entryId) return;
    if (!e || e.worldId !== wid()) { sel = null; editing = false; return renderDetail(); }
    const split = d.closest('.split');
    if (split && window.innerWidth <= 950) split.classList.add('detail-open');

    if (editing) return renderEdit(d, e);

    const fields = Object.keys(e.fields || {}).filter(function (key) {
      return e.type !== '货币' || key !== '当前价值' || String(e.fields[key] == null ? '' : e.fields[key]).trim();
    });
    const secrets = Array.isArray(e.secrets) ? e.secrets.filter(Boolean) : [];
    const stats = Array.isArray(e.stats) ? e.stats.filter(function (s) { return s && s.name; }) : [];
    const gallery = Array.isArray(e.gallery) ? e.gallery.filter(Boolean) : [];
    const growth = Array.isArray(e.growthLog) ? e.growthLog.filter(Boolean) : [];
    const lexicon = Array.isArray(e.lexicon) ? e.lexicon.filter(function (l) { return l && l.word; }) : [];
    const rels = await getRels(e);
    /* 该条目作为标记出现在哪些地图上（走内存索引，避免每次打开条目都整表克隆地图大图） */
    const mapIdx = await mapsIndex();
    const onMaps = mapIdx.filter(function (mm) {
      return mm.entryIds.indexOf(e.id) !== -1;
    }).map(function (mm) { return { id: mm.id, name: mm.name }; });
    /* 条目列表整表读取一次，反向链接与相关条目共用（O-117 复用预取池） */
    const pool = poolPre || (await loadEntriesOnce());
    /* 反向链接：哪些条目的正文用 [[本条目名]] 引用了它 */
    const escRe = function (s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
    const bkRe = new RegExp('\\[\\[\\s*' + escRe(e.name) + '\\s*\\]\\]');
    const backlinks = e.name ? pool.filter(function (x) {
      return x.id !== e.id && x.body && bkRe.test(x.body);
    }) : [];
    /* 相关条目：被本条目引用 / 共享标签 / 同图共现（排除已在反链与关系里的，避免重复） */
    const bkIds = {}; backlinks.forEach(function (bk) { bkIds[bk.id] = true; });
    const relIds = {}; rels.forEach(function (r) { relIds[r.other.id] = true; });
    const myTags = e.tags || [];
    const onMapIds = {}; onMaps.forEach(function (mm) { onMapIds[mm.id] = true; });
    const related = pool.filter(function (x) {
      return x.id !== e.id && !bkIds[x.id] && !relIds[x.id];
    }).map(function (x) {
      let score = 0; const why = [];
      if (e.body && x.name && e.body.indexOf('[[' + x.name + ']]') !== -1) { score += 4; why.push(WF.esc(WF.t('本条目引用'))); }
      const shared = (x.tags || []).filter(function (tg) { return myTags.indexOf(tg) !== -1; });
      if (shared.length) { score += shared.length * 2; why.push(WF.t('共享标签 {0}', '<span data-wf-skip>' + WF.esc(shared.slice(0, 2).join('/')) + '</span>')); }
      if (mapIdx.some(function (mm) { return onMapIds[mm.id] && mm.entryIds.indexOf(x.id) !== -1; })) { score += 1; why.push(WF.esc(WF.t('同图共现'))); }
      return { x: x, score: score, why: why };
    }).filter(function (r) { return r.score > 0; })
      .sort(function (a, b) { return b.score - a.score || (b.x.updatedAt - a.x.updatedAt); })
      .slice(0, 8);
    if (sel !== entryId || e.worldId !== wid() || editing) return;
    const color = typeColor(e.type);

    var mobileBack = window.innerWidth <= 950 ? '<button class="wiki-back-btn" data-action="wiki-back-list">← 返回列表</button>' : '';
    /* 详情页 v2：干净头部（标题+类型+收藏）、次要动作收进 ⋯ 菜单、属性卡、区块卡片化 */
    d.innerHTML = mobileBack +
      (e.cover ? '<div class="ed-hero"><img src="' + e.cover + '" alt="" fetchpriority="high" onerror="this.remove()"></div>'
        : (e.coverThumb ? '<div class="ed-hero"><img src="' + e.coverThumb + '" alt="" fetchpriority="high" onerror="this.remove()"></div>' : '')) +
      (gallery.length ? '<div class="ed-gallery">' + gallery.map(function (g, gi) {
        return '<span class="ed-gthumb" data-action="wiki-gallery-view" data-gi="' + gi + '" title="点击查看大图"><img src="' + g + '" alt="图集' + (gi + 1) + '" loading="lazy">' +
          '<span class="del" data-action="wiki-gallery-del" data-gi="' + gi + '" title="删除此图">✕</span></span>';
      }).join('') + (gallery.length < 9 ? '<button class="ed-gadd" data-action="wiki-gallery-add" title="添加立绘 / 服设 / 场景图（最多 9 张）">＋</button>' : '') + '</div>' : '') +
      '<div class="ed-head">' +
      '<div class="ed-titleline"><h1 class="ed-title" data-wf-skip>' + WF.esc(e.name) + '</h1>' +
      '<span class="type-badge" style="background:' + color + '">' + WF.esc(typeIcon(e.type)) + ' ' + WF.typeLabelHtml(e.type || '其他') + '</span>' +
      (e.status ? '<span class="type-badge ed-status" style="background:' + (STATUS_COLOR[e.status] || '#8b90a5') + '">' + WF.esc(e.status) + '</span>' : '') +
      '<button class="ed-star" data-action="wiki-fav" title="收藏">' + (e.favorite ? '⭐' : '☆') + '</button></div>' +
      (((e.tags || []).length || String(e.group || '').trim()) ? '<div class="ed-tags">' +
        (String(e.group || '').trim() ? '<span class="tag ed-group-tag" data-action="wiki-tag" data-tag="' + WF.esc(e.group.trim()) + '" title="点击筛选">📁 <span data-wf-skip>' + WF.esc(e.group.trim()) + '</span></span>' : '') +
        (e.tags || []).map(function (tg) { return '<span class="tag" data-action="wiki-tag" data-tag="' + WF.esc(tg) + '" title="点击筛选该标签"><span data-wf-skip># ' + WF.esc(tg) + '</span></span>'; }).join('') + '</div>' : '') +
      ((e.aliases || []).length ? '<div class="e-sub ed-alias">🔗 别名：' + e.aliases.map(function (al) {
        return '<span class="tag" data-action="wiki-tag" data-tag="' + WF.esc(al) + '" title="点击按此别名搜索"><span data-wf-skip>' + WF.esc(al) + '</span></span>';
      }).join('') + '</div>' : '') +
      '</div>' +
      (e.goal ? '<div class="goal-wrap"><div class="goal-bar"><div style="width:' + Math.min(100, Math.round(((e.body || '').replace(/\s/g, '').length) / e.goal * 100)) + '%"></div></div><span class="e-sub">' + ((e.body || '').replace(/\s/g, '').length) + ' / ' + e.goal + ' 字</span></div>' : '') +
      '<div class="ed-actions">' +
      '<button class="btn primary" data-action="wiki-edit">✏️ 编辑</button>' +
      '<div class="ed-more"><button class="btn" data-action="wiki-more-menu">⋯ 更多</button>' +
      '<div class="ed-menu" hidden>' +
      '<button class="btn" data-action="wiki-charcard">🎨 生成人设图</button>' +
      '<button class="btn" data-action="wiki-aiimage">🪄 AI 绘图生成封面</button>' +
      '<button class="btn" data-action="wiki-aiimage-config">⚙ AI 绘图接口配置</button>' +
      '<button class="btn" data-action="wiki-dup">📋 以此为模板复制</button>' +
      '<button class="btn" data-action="wiki-export-one">📤 导出为 Markdown</button>' +
      '<button class="btn" data-action="wiki-apply-tpl">📄 套用模板</button>' +
      '<button class="btn" data-action="wiki-secret-add">🤫 添加伏笔 / 机密</button>' +
      '<button class="btn" data-action="wiki-stats-edit">📊 能力雷达 / 属性图</button>' +
      '<button class="btn" data-action="wiki-gallery-add">🖼️ 图集添加图片</button>' +
      '<button class="btn" data-action="wiki-ai-expand">✨ AI 扩写</button>' +
      '<button class="btn" data-action="wiki-ai-polish">🪄 AI 润色</button>' +
      '<button class="btn" data-action="wiki-reading">📖 阅读模式</button>' +
      '<button class="btn" data-action="wiki-print">🖨️ 打印 / 导出 PDF</button>' +
      '<button class="btn" data-action="wiki-growth-add">🌱 成长日志</button>' +
      '<button class="btn" data-action="wiki-radar-pk">⚔️ 属性 PK</button>' +
      '<button class="btn" data-action="wiki-lex-add">📖 词表添加词条</button>' +
      '<button class="btn" data-action="wiki-place-tree">🗺️ 地点层级树</button>' +
      '<button class="btn" data-action="wiki-consistency">🧪 设定一致性体检</button>' +
      '<button class="btn" data-action="wiki-lang-name">🎲 用此语言起名</button>' +
      '<button class="btn" data-action="wiki-consts">🌐 世界常数</button>' +
      '<button class="btn" data-action="wiki-copy-md">📋 复制为 Markdown</button>' +
      '<button class="btn" data-action="wiki-share-text">🔗 复制纯文本摘要</button>' +
      '<button class="btn" data-action="wiki-merge-into">🔀 合并到其他条目</button>' +
      '<button class="btn" data-action="wiki-rename-global">🔁 全局名称替换</button>' +
      ((e.hist || []).length ? '<button class="btn" data-action="wiki-hist">🕘 修改历史（' + e.hist.length + '）</button>' : '') +
      '<button class="btn danger" data-action="wiki-delete">🗑️ 删除条目</button>' +
      '</div></div></div>' +
      (fields.length ? '<div class="ed-fields" data-action="wiki-edit" title="点击编辑字段">' + fields.map(function (k) {
        return '<div class="ef-row"><span class="ef-k" data-wf-skip>' + WF.esc(WF.fieldLabel(e.type, k)) + '</span><span class="ef-v" data-wf-skip>' + WF.esc(e.fields[k]) + '</span></div>';
      }).join('') + '</div>' : '') +
      (stats.length >= 3 ? '<div class="ed-section"><h3>📊 能力雷达</h3>' +
        '<div class="radar-wrap" data-action="wiki-stats-edit" title="点击编辑维度与数值">' + buildRadarSvg(stats, color) + '</div></div>' : '') +
      renderCurrencyHistory(e, pool) +
      buildTocHtml(e.body) +
      '<div class="prose">' + WF.md(e.body) + '</div>' +
      (secrets.length ? '<div class="ed-section ed-secrets"><h3>🤫 伏笔 / 机密（' + secrets.length + '）</h3>' +
        '<div class="e-sub" style="margin:0 0 8px">阅读时默认模糊隐藏，点击单条揭示——演示与分享时防剧透。</div>' +
        secrets.map(function (s) {
          return '<div class="secret-item" data-action="wiki-secret-toggle" data-sid="' + WF.esc(s.id) + '" title="点击揭示 / 再点隐藏">' +
            '<div class="secret-head"><span class="secret-badge">🤫</span><span class="secret-title"' + (s.title ? ' data-wf-skip' : '') + '>' + WF.esc(s.title || '未命名伏笔') + '</span>' +
            '<span class="secret-ops"><span class="del" data-action="wiki-secret-edit" data-sid="' + WF.esc(s.id) + '" title="编辑">✏️</span>' +
            '<span class="del" data-action="wiki-secret-del" data-sid="' + WF.esc(s.id) + '" title="删除">✕</span></span></div>' +
            '<div class="secret-body blurred">' + WF.md(s.body || '') + '</div></div>';
        }).join('') + '</div>' : '') +
      ((lexicon.length || e.type === '语言') ? '<div class="ed-section"><h3>📖 词表（' + lexicon.length + '）</h3>' +
        '<div class="e-sub" style="margin:0 0 8px">词条 → 含义 → 备注。自创语言、术语、度量衡都可用。（任意条目都可挂词表）</div>' +
        (lexicon.length > 4 ? '<input type="text" id="wiki-lex-search" placeholder="🔍 搜词条…" style="width:100%;margin-bottom:8px" autocomplete="off" value="' + WF.esc(lexQ) + '">' : '') +
        '<div id="wiki-lex-rows">' + renderLexRows(lexicon, lexQ) + '</div>' +
        '<button class="btn small" data-action="wiki-lex-add" style="margin-top:10px">＋ 添加词条</button></div>' : '') +
      (growth.length ? '<div class="ed-section"><h3>🌱 成长日志（' + growth.length + '）</h3>' +
        growth.slice().sort(function (a, b) { return compareEventDates(a.date, b.date); }).map(function (g2) {
          return '<div class="growth-item" style="border-left:3px solid ' + color + '">' +
            '<span class="growth-date">📅 ' + (g2.date ? '<span data-wf-skip>' + WF.esc(g2.date) + '</span>' : WF.esc(WF.t('未记日期'))) + '</span>' +
            '<div class="growth-text">' + WF.md(g2.text || '') + '</div>' +
            '<span class="secret-ops"><span class="del" data-action="wiki-growth-edit" data-gid="' + WF.esc(g2.id) + '" title="编辑">✏️</span>' +
            '<span class="del" data-action="wiki-growth-del" data-gid="' + WF.esc(g2.id) + '" title="删除">✕</span></span></div>';
        }).join('') + '</div>' : '') +
      (backlinks.length ? '<div class="ed-section"><h3>🔗 被引用（' + backlinks.length + '）</h3>' +
        backlinks.map(function (bk) {
          return '<div class="rel-row"><a data-action="wiki-rel-open" data-id="' + bk.id + '">' + typeIcon(bk.type) + ' <span data-wf-skip>' + WF.esc(bk.name) + '</span></a></div>';
        }).join('') + '</div>' : '') +
      (onMaps.length ? '<div class="ed-section"><h3>🗺️ 出现在地图</h3>' + onMaps.map(function (mm) {
        return '<a class="ed-maplink" data-wf-skip data-action="wiki-open-map" data-id="' + mm.id + '" data-fly-entry="' + e.id + '">' + WF.esc(mm.name) + '</a>';
      }).join('') + '<div class="e-sub" style="margin-top:6px">点击打开地图并飞行定位到本条目的标记</div></div>' : '') +
      (related.length ? '<div class="ed-section"><h3>✨ 相关条目</h3>' +
        related.map(function (r) {
          return '<div class="rel-row"><a data-action="wiki-rel-open" data-id="' + r.x.id + '">' + typeIcon(r.x.type) + ' <span data-wf-skip>' + WF.esc(r.x.name) + '</span></a>' +
            '<span class="e-sub" style="margin-left:auto;text-align:right">' + r.why.join(' · ') + '</span></div>';
        }).join('') + '</div>' : '') +
      '<div class="ed-section"><h3>🕸️ 关系（' + rels.length + '）</h3>' +
      (rels.length ? rels.map(function (r) {
        return '<div class="rel-row"><span class="rel-badge"' + (r.edge.label ? ' data-wf-skip' : '') + '>' + WF.esc(r.edge.label || '关联') + '</span>' +
          '<a data-action="wiki-rel-open" data-id="' + r.other.id + '">' + typeIcon(r.other.type) + ' <span data-wf-skip>' + WF.esc(r.other.name) + '</span></a>' +
          '<span class="del" data-action="wiki-del-rel" data-id="' + r.edge.id + '" title="删除此关系">✕</span></div>';
      }).join('') : '<p class="e-sub" style="margin:0">暂无关系。</p>') +
      '<button class="btn small" data-action="wiki-add-rel" style="margin-top:10px">＋ 添加关系</button></div>' +
      '<div class="e-sub ed-foot">创建于 ' + WF.fmtDate(e.createdAt) + ' · 更新于 ' + WF.fmtRel(e.updatedAt) + ' · 正文 ' + WF.fmtN((e.body || '').replace(/\s/g, '').length) + ' 字 · ⏱ 约 ' + Math.max(1, Math.round(((e.body || '').replace(/\s/g, '').length) / 400)) + ' 分钟读完</div>';

    /* 自动链接提及（对标 vvd Auto-Link Mentions）：正文里出现其他条目名时，
       自动变成可点击的双链（设置 → 写作偏好 可关闭）。先于悬停预览执行，提及也能获得悬停摘要。 */
    try {
      const mentionOn = (await WF.db.metaGet('autoLinkMentions')) !== false;
      if (mentionOn) {
        const prose = d.querySelector('.prose');
        if (prose) autoLinkMentions(prose, pool, e);
      }
    } catch (err) { /* 忽略 */ }

    /* 词表搜索框：过滤词条行（局部重渲染，不重建详情） */
    const lexInp = document.getElementById('wiki-lex-search');
    if (lexInp) {
      lexInp.addEventListener('input', WF.debounce(function () {
        lexQ = lexInp.value.trim().toLowerCase();
        const rowsBox = document.getElementById('wiki-lex-rows');
        if (rowsBox) rowsBox.innerHTML = renderLexRows(lexicon, lexQ);
      }, 160));
      if (lexQ) lexInp.focus();
    }

    /* O-43 目录滚动 spy：高亮当前所在章节 */
    try {
      const panel2 = document.querySelector('#wiki-detail.detail-panel') || d;
      const links2 = d.querySelectorAll('.toc-link');
      const heads2 = d.querySelectorAll('.prose h2, .prose h3');
      if (links2.length && heads2.length) {
        let tid = null;
        panel2.addEventListener('scroll', function () {
          let cur2 = -1;
          const top2 = panel2.scrollTop + 90;
          heads2.forEach(function (h2, hi) { if (h2.offsetTop + panel2.scrollTop - panel2.offsetTop < top2 || h2.getBoundingClientRect().top - panel2.getBoundingClientRect().top < 90) cur2 = hi; });
          links2.forEach(function (lk, li) { lk.classList.toggle('cur', li === cur2); });
        }, { passive: true });
      }
    } catch (eSpy) { /* 忽略 */ }

    /* 双链悬停预览：鼠标停在 [[双链]] 上显示目标条目的类型与摘要 */
    setTimeout(function () {
      if (!document.body.contains(d)) return;
      d.querySelectorAll('.prose a.wikilink').forEach(function (a) {
        const t = pool.find(function (x) { return x.name === a.dataset.target; });
        if (!t) return;
        const snippet = (t.body || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        a.title = typeIcon(t.type) + ' ' + t.type + (snippet ? '\n' + snippet + (snippet.length >= 80 ? '…' : '') : '（暂无正文）');
      });
    }, 0);
  }

  /* ---------- 正文目录导航（长条目 H2/H3 快速跳转） ---------- */
  function buildTocHtml(body) {
    const lines = String(body || '').split('\n');
    const heads = [];
    lines.forEach(function (ln) {
      const m = ln.match(/^\s*(#{2,3})\s+(.+?)\s*$/);
      if (m) heads.push({ lv: m[1].length, text: m[2].replace(/[*\[\]]/g, '').trim() });
    });
    if (heads.length < 3) return '';   /* 少于 3 个标题不出 TOC */
    return '<div class="entry-toc"><div class="entry-toc-title">📑 目录（' + heads.length + '）</div><div class="entry-toc-list">' +
      heads.map(function (h, i) {
        return '<a class="toc-link' + (h.lv === 3 ? ' lv3' : '') + '" data-wf-skip data-toc-i="' + i + '">' + WF.esc(h.text) + '</a>';
      }).join('') + '</div></div>';
  }
  /* 点击 TOC：滚动到 prose 内第 i 个标题（渲染后按同序标注锚点） */
  document.addEventListener('click', function (ev) {
    const link = ev.target.closest && ev.target.closest('.toc-link');
    if (!link) return;
    const i = Number(link.dataset.tocI);
    const prose = document.querySelector('#wiki-detail .prose');
    if (!prose) return;
    const heads = prose.querySelectorAll('h2, h3');
    const target = heads[i];
    if (target) { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); target.style.color = 'var(--accent)'; setTimeout(function () { target.style.color = ''; }, 1600); }
  });

  /* ---------- 实体检测（对标 vvd Entity Detection） ----------
  function detectEntities(body, existingNames) {
    const segments = String(body || '').match(/[\u4e00-\u9fff]{2,6}/g) || [];
    const freq = {};
    segments.forEach(function (s) { freq[s] = (freq[s] || 0) + 1; });
    const STOP = ['一个', '这个', '那个', '什么', '如何', '可以', '已经', '如果', '因为', '所以', '但是', '而且', '然后', '之后', '这些', '那些', '他们', '她们', '自己', '这里', '那里', '还是', '或者', '不过', '只是', '正是', '就是', '不是', '有的', '每个', '已经', '所有', '因此', '以及', '并且', '此时', '此刻', '当时', '后来', '最终', '同时', '另外', '其中', '其他', '某些', '各种', '每个', '任何', '没有', '不会', '不能', '不会', '不停', '不断', '一直', '一起', '一定', '一般', '一些', '一种', '一次', '一异', '一切'];
    return Object.keys(freq).filter(function (w) {
      if (freq[w] < 2) return false;
      if (existingNames.has(w)) return false;
      if (w.length < 2 || w.length > 6) return false;
      if (STOP.indexOf(w) !== -1) return false;
      const head = w.charAt(0), tail = w.charAt(w.length - 1);
      if ('的地得了吗呢吧是在和与或'.indexOf(head) !== -1) return false;
      if ('的地得了吗呢吧了着是在'.indexOf(tail) !== -1) return false;
      return true;
    }).sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 8)
      .map(function (w) { return { word: w, count: freq[w] }; });
  }

  function renderEntityBar(container, suggestions) {
    if (!suggestions || !suggestions.length) return;
    const bar = document.createElement('div');
    bar.className = 'entity-bar';
    bar.innerHTML = '<div class="box-label" style="margin:0 0 4px">🔍 检测到可能的未创建条目</div>' +
      suggestions.map(function (s) {
        return '<button type="button" class="btn small entity-chip" data-entity-name="' + WF.esc(s.word) + '" title="出现 ' + s.count + ' 次">＋ <span data-wf-skip>' + WF.esc(s.word) + '</span> <span class="e-sub">×' + s.count + '</span></button>';
      }).join('');
    container.appendChild(bar);
    bar.querySelectorAll('.entity-chip').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const name = btn.dataset.entityName;
        const e = {
          id: WF.uid(), worldId: wid(), name: name, type: '其他', tags: [],
          fields: {}, cover: WF.makeCover(name, (WF.TYPES['其他'] || WF.TYPES['其他']).color, '📌'),
          body: '（待补充）', favorite: false, createdAt: Date.now(), updatedAt: Date.now()
        };
        await WF.db.put('entries', e);
        btn.remove();
        WF.toast('已创建条目「' + name + '」', 'ok');
        renderList(true);
        if (!bar.querySelector('.entity-chip')) bar.remove();
      });
    });
  }

  /* ---------- 自动链接提及 ----------
     TreeWalker 扫描文本节点，条目名按长度降序联合正则一次替换；
     跳过已有链接/代码块，避免嵌套污染。生成 <a class="wikilink mention">，
     复用全局双链点击委托与悬停预览，零额外接线。 */
  function autoLinkMentions(prose, pool, self) {
    if (!prose) return;
    const lowerMap = {};
    const names = [];
    pool.filter(function (x) { return x.id !== self.id; }).forEach(function (x) {
      if (!x.name || x.name.length < 2 || x.name.length > 20) return;
      if (names.indexOf(x.name) === -1) { lowerMap[x.name.toLowerCase()] = x.name; names.push(x.name); }
      /* 别名同样参与提及识别（对标 vvd aliases）：别名 → 主名 */
      (x.aliases || []).forEach(function (al) {
        const a = String(al).trim();
        if (a.length >= 2 && a.length <= 20 && names.indexOf(a) === -1) {
          lowerMap[a.toLowerCase()] = x.name;
          names.push(a);
        }
      });
    });
    names.sort(function (a, b) { return b.length - a.length; });
    if (!names.length) return;
    const escRe = function (s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
    const re = new RegExp('(' + names.map(escRe).join('|') + ')', 'g');
    const testRe = new RegExp('(' + names.map(escRe).join('|') + ')');
    const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        const p = n.parentElement;
        if (!p || p.closest('a, code, pre, .wikilink, .mention, script, style')) return NodeFilter.FILTER_REJECT;
        return testRe.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    const hits = [];
    while (walker.nextNode()) hits.push(walker.currentNode);
    hits.forEach(function (node) {
      const text = node.nodeValue;
      re.lastIndex = 0;
      const frag = document.createDocumentFragment();
      let last = 0, m, changed = false;
      while ((m = re.exec(text))) {
        changed = true;
        if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
        const a = document.createElement('a');
        a.className = 'wikilink mention';
        a.dataset.target = lowerMap[m[0].toLowerCase()] || m[0];
        a.textContent = m[0];
        frag.appendChild(a);
        last = m.index + m[0].length;
      }
      if (changed) {
        frag.appendChild(document.createTextNode(text.slice(last)));
        node.parentNode.replaceChild(frag, node);
      }
    });
  }

  /* 地图标记索引缓存：避免每次打开条目都整表克隆地图大图（数 MB 字符串） */
  let mapIdxCache = null, mapIdxFor = null;
  async function mapsIndex() {
    if (mapIdxCache && mapIdxFor === wid()) return mapIdxCache;
    const all = await WF.db.all('maps');
    mapIdxCache = all.filter(function (m) { return m.worldId === wid(); }).map(function (m) {
      return {
        id: m.id, name: m.name,
        entryIds: (m.markers || []).map(function (mk) { return mk.entryId; }).filter(Boolean)
      };
    });
    mapIdxFor = wid();
    return mapIdxCache;
  }
  function clearMapsIndex() { mapIdxCache = null; }
  WF.sync.onChange(function () { mapIdxCache = null; });

  async function getRels(e) {
    /* O-123/O-136 N+1 读取合并：edges/entries 各一次零拷贝读 + Map 索引 */
    const all = await WF.db.peekRaw('edges');
    const pool = await loadEntriesOnce();
    const byId = {};
    pool.forEach(function (p) { byId[p.id] = p; });
    const mine = all.filter(function (x) { return x.worldId === wid() && (x.fromId === e.id || x.toId === e.id); });
    const out = [];
    for (const x of mine) {
      const otherId = x.fromId === e.id ? x.toId : x.fromId;
      const other = byId[otherId];
      if (other) out.push({ edge: x, other: other });
    }
    return out;
  }

  /* ---------- 编辑表单 ---------- */
  function renderEdit(d, e) {
    const fieldRows = Object.keys(e.fields || {}).map(function (k) {
      return '<div class="field-row"><input class="f-k" value="' + WF.esc(k) + '" placeholder="字段名">' +
        '<input class="f-v" value="' + WF.esc(e.fields[k]) + '" placeholder="内容">' +
        '<button class="btn small" data-action="wiki-remove-field">✕</button></div>';
    }).join('');

    d.innerHTML =
      '<div class="edit-grid">' +
      '<label>名称<input class="f-name" value="' + WF.esc(e.name) + '"></label>' +
      '<label>类型<select class="f-type">' + Array.from(new Set(WF.allTypes().map(function (t) { return t.name; }).concat(e.type || '其他'))).map(function (type) {
        return '<option value="' + WF.esc(type) + '"' + (type === (e.type || '其他') ? ' selected' : '') + (WF.isBuiltinType(type) ? '' : ' data-wf-skip') + '>' + WF.esc(typeIcon(type) + ' ' + WF.typeLabel(type)) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="full">别名（用逗号分隔，正文提及别名也会自动链接）<input class="f-alias" value="' + WF.esc((e.aliases || []).join(', ')) + '" placeholder="例如：龙王, 焰鳞"></label>' +
      '<label class="full">标签（用逗号分隔）<input class="f-tags" value="' + WF.esc((e.tags || []).join(', ')) + '"></label>' +
      '<label class="full">分组（用于列表折叠归档，可留空）<input class="f-group" value="' + WF.esc(e.group || '') + '" placeholder="例如：北境家族 / 第一卷"></label>' +
      '<label>状态<select class="f-status">' + ['', '草稿', '完善中', '已完成'].map(function (s2) {
        return '<option value="' + s2 + '"' + ((e.status || '') === s2 ? ' selected' : '') + '>' + (s2 || '（未设置）') + '</option>';
      }).join('') + '</select></label>' +
      '<label class="full">字数目标（可选，详情页显示进度条）<input class="f-goal" type="number" min="0" step="100" value="' + (e.goal || '') + '" placeholder="例如：2000"></label>' +
      '<label class="full">封面图片<input type="file" data-role="wiki-cover" accept="image/*">' +
      (draftCover === null ? '<span class="e-sub">封面已移除（保存后生效）</span>'
        : '<img class="cover-preview" src="' + (draftCover || e.cover || e.coverThumb || '') + '" style="' + ((draftCover || e.cover || e.coverThumb) ? '' : 'display:none') + '">') +
      (e.cover || draftCover ? '<button class="btn small" data-action="wiki-clear-cover" style="margin-top:4px">移除封面</button>' : '') +
      '</label>' +
      '</div>' +
      '<div style="margin:6px 0 10px"><b>自定义字段</b> <span class="e-sub">（如：种族 / 年龄 / 日期…）</span>' +
      '<div id="field-rows" style="margin-top:8px">' + fieldRows + '</div>' +
      '<button class="btn small" data-action="wiki-add-field">＋ 添加字段</button></div>' +
      '<div style="margin:14px 0 6px"><b>正文</b>（Markdown，支持 [[条目名]] 双链）</div>' +
      '<div class="md-toolbar">' +
      '<button data-action="wiki-md" data-md="h2">H2</button>' +
      '<button data-action="wiki-md" data-md="bold"><b>B</b></button>' +
      '<button data-action="wiki-md" data-md="italic"><i>I</i></button>' +
      '<button data-action="wiki-md" data-md="list">• 列表</button>' +
      '<button data-action="wiki-md" data-md="quote">❝ 引用</button>' +
      '<button data-action="wiki-md" data-md="table">▦ 表格</button>' +
      '<button data-action="wiki-md" data-md="wikilink">[[双链]]</button>' +
      '<button data-action="wiki-md" data-md="image">🖼 图片</button>' +
      '<button data-action="wiki-preview" id="wiki-preview-btn">👁 预览</button>' +
      '</div>' +
      '<textarea class="f-body" rows="16">' + WF.esc(e.body || '') + '</textarea>' +
      '<div style="display:flex;gap:10px;margin-top:6px;align-items:center">' +
      '<span class="e-sub" id="wiki-body-wc"></span>' +
      '<span class="e-sub">上次保存：' + WF.fmtRel(e.updatedAt) + '</span>' +
      '<button class="btn small" data-action="wiki-fullscreen" title="全屏写作——沉浸模式">⛶ 全屏写作</button>' +
      '</div>' +
      '<div style="display:flex;gap:10px;margin-top:14px">' +
      '<button class="btn primary" data-action="wiki-save">💾 保存</button>' +
      '<button class="btn" data-action="wiki-cancel">取消</button></div>';

    /* 编辑草稿：名称/标签/正文防抖存 localStorage，异常退出后自动恢复 */
    const dk = 'wf_draft_' + e.id;
    try {
      const saved = JSON.parse(localStorage.getItem(dk) || 'null');
      if (saved) {
        const nm = d.querySelector('.f-name'), bd = d.querySelector('.f-body'), tg = d.querySelector('.f-tags');
        if (nm && saved.name != null) nm.value = saved.name;
        if (bd && saved.body != null) bd.value = saved.body;
        if (tg && saved.tags != null) tg.value = saved.tags;
        WF.toast('已恢复上次未保存的编辑草稿', 'ok');
      }
    } catch (err) { /* 草稿读取失败不影响编辑 */ }
    const saveDraft = WF.debounce(function () {
      try {
        const nm = d.querySelector('.f-name'), bd = d.querySelector('.f-body'), tg = d.querySelector('.f-tags');
        localStorage.setItem(dk, JSON.stringify({ name: nm ? nm.value : '', body: bd ? bd.value : '', tags: tg ? tg.value : '', t: Date.now() }));
      } catch (err) { /* 存储异常忽略 */ }
    }, 400);
    d.addEventListener('input', saveDraft);
    /* 剪贴板贴图：截图后直接 Ctrl+V 进正文——自动压缩并插入 Markdown 图片 */
    (function () {
      const ta = d.querySelector('.f-body');
      if (!ta) return;
      ta.addEventListener('paste', function (ev) {
        const items = ev.clipboardData && ev.clipboardData.items;
        if (!items) return;
        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (it.type && it.type.indexOf('image') === 0) {
            ev.preventDefault();
            const file = it.getAsFile();
            if (!file) return;
            WF.readFileAsDataURL(file).then(function (url) {
              return WF.compressImage(url, 1200, 0.82);
            }).then(function (small) {
              const pos = ta.selectionStart || ta.value.length;
              const insert = '\n![贴图](' + small + ')\n';
              ta.setRangeText(insert, pos, ta.selectionEnd || pos, 'end');
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              WF.toast('贴图已插入（自动压缩）', 'ok');
            }).catch(function () { WF.toast('贴图读取失败', 'warn'); });
            return;
          }
        }
      });
    })();
    /* 实时字数统计 */
    const wcEl = d.querySelector('#wiki-body-wc');
    const updateWC = function () {
      const bd2 = d.querySelector('.f-body');
      if (bd2 && wcEl) wcEl.textContent = '📝 ' + (bd2.value.replace(/\s/g, '').length) + ' 字';
    };
    updateWC();
    d.addEventListener('input', updateWC);

    /* 双链自动补全：正文输入 [[xxx 时在框下列出条目名候选，点击补全为 [[名字]] */
    const bdEl = d.querySelector('.f-body');
    if (bdEl) {
      d.style.position = 'relative';
      const ac = document.createElement('div');
      ac.className = 'wiki-ac';
      ac.style.display = 'none';
      d.appendChild(ac);
      const closeAc = function () { ac.style.display = 'none'; ac.innerHTML = ''; };
      const placeAc = function () {
        ac.style.top = (bdEl.offsetTop + bdEl.offsetHeight - 2) + 'px';
        ac.style.left = bdEl.offsetLeft + 'px';
        ac.style.width = bdEl.offsetWidth + 'px';
      };
      bdEl.addEventListener('input', function () {
        const pos = bdEl.selectionStart;
        const m2 = bdEl.value.slice(0, pos).match(/\[\[([^\][]*)$/);
        if (!m2) { closeAc(); return; }
        const q = m2[1].trim().toLowerCase();
        loadEntries(true).then(function (list) {
          const cands = list.filter(function (en) {
            return en.id !== e.id && (!q || en.name.toLowerCase().indexOf(q) !== -1);
          }).slice(0, 8);
          if (!cands.length) { closeAc(); return; }
          ac.innerHTML = cands.map(function (en) {
            return '<button type="button" class="wiki-ac-item" data-name="' + WF.esc(en.name) + '">' + typeIcon(en.type) + ' <span data-wf-skip>' + WF.esc(en.name) + '</span></button>';
          }).join('');
          placeAc();
          ac.style.display = 'block';
        });
      });
      ac.addEventListener('mousedown', function (ev) {
        const btn = ev.target.closest('.wiki-ac-item');
        if (!btn) return;
        ev.preventDefault();
        const pos = bdEl.selectionStart;
        bdEl.value = bdEl.value.slice(0, pos).replace(/\[\[([^\][]*)$/, '[[' + btn.dataset.name + ']]') + bdEl.value.slice(pos);
        bdEl.dispatchEvent(new Event('input', { bubbles: true }));
        bdEl.focus();
        closeAc();
      });
      bdEl.addEventListener('blur', function () { setTimeout(closeAc, 150); });
    }
  }

  /* 全屏写作模式：全屏正文编辑（复用沉浸写作样式） */
  WF.action('wiki-fullscreen', function () {
    const d = document.getElementById('wiki-detail');
    const body = d.querySelector('.f-body');
    if (!body) return;
    const nm = d.querySelector('.f-name');
    const ov = document.createElement('div');
    ov.className = 'immersive-overlay';
    ov.innerHTML =
      '<div class="immersive-bar">' +
      '<span class="immersive-title" data-wf-skip>📝 ' + WF.esc(nm ? nm.value : WF.t('条目')) + '</span>' +
      '<span class="immersive-wc" id="immersive-wc"></span>' +
      '<button class="btn small" data-action="immersive-close">✕ 退出全屏（Esc）</button>' +
      '</div>' +
      '<textarea class="immersive-ta" placeholder="全屏写作模式——专心写就好。"></textarea>';
    document.body.appendChild(ov);
    const ita = ov.querySelector('.immersive-ta');
    ita.value = body.value;
    ita.addEventListener('input', function () {
      body.value = ita.value;
      body.dispatchEvent(new Event('input', { bubbles: true }));
      ov.querySelector('.immersive-wc').textContent = (ita.value.replace(/\s/g, '').length) + ' 字';
    });
    ov.querySelector('.immersive-wc').textContent = (ita.value.replace(/\s/g, '').length) + ' 字';
    let lastScrollTop116 = 0;
    const dp116 = document.querySelector('.detail-panel');
    if (dp116) lastScrollTop116 = dp116.scrollTop;
    function closeIt() {
      ov.remove();
      document.removeEventListener('keydown', escH);
      /* O-116 退出沉浸模式后恢复详情滚动位置 */
      const dp2 = document.querySelector('.detail-panel');
      if (dp2 && lastScrollTop116) dp2.scrollTop = lastScrollTop116;
    }
    function escH(e) { if (e.key === 'Escape') { e.stopPropagation(); closeIt(); } }
    ov.querySelector('[data-action="immersive-close"]').addEventListener('click', closeIt);
    document.addEventListener('keydown', escH, true);
    setTimeout(function () { ita.focus(); }, 60);
  });

  /* 单条目导出为格式化 Markdown 文件 */
  WF.action('wiki-export-one', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const t = WF.TYPES[e.type] || WF.TYPES['其他'];
    const L = [];
    L.push('# ' + e.name + '\n');
    L.push(WF.t('> 类型：{0} {1}', t.icon, WF.typeLabel(e.type)) + '\n');
    if (String(e.group || '').trim()) L.push(WF.t('> 分组：{0}', e.group.trim()) + '\n');
    if ((e.tags || []).length) L.push(WF.t('> 标签：{0}', e.tags.map(function (tg) { return '#' + tg; }).join(' ')) + '\n');
    const fk = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k]).trim(); });
    if (fk.length) {
      L.push('');
      fk.forEach(function (k) { L.push(WF.t('- **{0}**：{1}', WF.fieldLabel(e.type, k), e.fields[k])); });
    }
    const history = currencyHistoryMarkdown(e, eventIndex(await loadEntries(true)));
    if (history) L.push('\n' + history + '\n');
    L.push('');
    if (e.body) L.push(String(e.body).trim() + '\n');
    WF.download(e.name + '.md', L.join('\n'));
    WF.toast('已导出条目文档', 'ok');
  });

  /* ---------- 动作 ---------- */
  WF.action('wiki-new', async function () {
    if (!wid()) return;
    const worldId = wid();
    const res = await WF.openFormModal({
      title: '新建条目',
      fields: [
        { name: 'name', label: '名称', required: true, placeholder: '例如：晨风港' },
        {
          name: 'type', label: '类型', type: 'select', value: '角色',
          options: WF.allTypes().map(function (t) { return { value: t.name, label: t.icon + ' ' + t.name }; }),
          onChange: function (type, form) {
            const tpl = form.elements['tpl'];
            const opts = WF.TEMPLATES.filter(function (t) { return t.type === type; });
            tpl.innerHTML = '<option value="">' + (typeMeta(type).custom ? '（使用类型模板）' : '（空白）') + '</option>' + opts.map(function (t) {
              return '<option value="' + WF.esc(t.id) + '">' + WF.esc(t.label) + '</option>';
            }).join('');
            tpl.value = defaultLoreTemplates.get(type) || '';
          }
        },
        {
          name: 'tpl', label: '模板（可选）', type: 'select', value: '',
          options: [{ value: '', label: '（空白）' }].concat(
            WF.TEMPLATES.filter(function (t) { return t.type === '角色'; }).map(function (t) { return { value: t.id, label: t.label }; }))
        },
        { name: 'tags', label: '标签（逗号分隔）', placeholder: '主角, 法师' },
        { name: 'group', label: '分组（可选，列表可按分组折叠归档）', placeholder: '例如：北境家族 / 第一卷' }
      ]
    });
    if (!res || worldId !== wid()) return;
    const type = res.type || '其他';
    const tpl = WF.TEMPLATES.find(function (t) { return t.id === res.tpl && t.type === type; });
    const fields = withTemplateFields(type, null, tpl);
    /* 类型模板（自定义类型的预设字段 + 正文骨架）自动应用 */
    const applied = WF.applyTypeTemplate ? WF.applyTypeTemplate(type, fields, tpl ? tpl.body : '') : { fields: fields, body: tpl ? tpl.body : '' };
    const e = {
      id: WF.uid(), worldId: wid(), name: res.name, type: type,
      tags: res.tags ? res.tags.split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean) : [],
      group: String(res.group || '').trim(),
      fields: applied.fields, cover: WF.makeCover(res.name, typeColor(type), typeIcon(type)),
      body: applied.body, favorite: false, createdAt: Date.now(), updatedAt: Date.now()
    };
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    sel = e.id; editing = true; previewOpen = false; draftCover = undefined;
    await render();
    setTimeout(function () {
      const ni = document.querySelector('#wiki-detail .f-name');
      if (ni) ni.focus();
    }, 150);
    WF.toast('条目已创建', 'ok');
  });

  WF.action('wiki-select', async function (el) {
    if (batchMode) {
      /* O-234 批量模式：局部更新勾选态，不全量重绘 */
      const id = el.dataset.id;
      const on = !batchSel.has(id);
      if (on) batchSel.add(id); else batchSel.delete(id);
      el.classList.toggle('batch-on', on);
      const chk = el.querySelector('.batch-check');
      if (chk) chk.textContent = on ? '✓' : '';
      const cnt234 = document.querySelector('.batch-bar .e-sub');
      if (cnt234) cnt234.textContent = '已选 ' + batchSel.size;
      document.querySelectorAll('.batch-bar [data-action="wiki-batch-addtag"], .batch-bar [data-action="wiki-batch-rmtag"], .batch-bar [data-action="wiki-batch-type"], .batch-bar [data-action="wiki-batch-export"], .batch-bar [data-action="wiki-batch-group"], .batch-bar [data-action="wiki-batch-status"], .batch-bar [data-action="wiki-batch-del"]').forEach(function (b) { b.disabled = !batchSel.size; });
      return;
    }
    sel = el.dataset.id; editing = false; previewOpen = false; draftCover = undefined;
    var sp2 = document.querySelector('.split');
    if (sp2 && window.innerWidth <= 950) sp2.classList.add('detail-open');
    renderList();
    renderDetail();
  });

  /* ---------- 条目统计 ---------- */
  WF.action('wiki-stats', async function () {
    const entries = await loadEntries(true);
    if (!entries.length) { WF.toast('当前世界还没有条目', 'warn'); return; }
    const byType = Object.create(null);
    let totalChars = 0, favCount = 0, coverCount = 0, linkedCount = 0;
    const tagCounts = Object.create(null);
    entries.forEach(function (e) {
      const type = e.type || '其他';
      byType[type] = (byType[type] || 0) + 1;
      totalChars += (e.body || '').replace(/\s/g, '').length;
      if (e.favorite) favCount++;
      if (e.cover || e.coverThumb) coverCount++;
      if ((e.body || '').indexOf('[[') !== -1) linkedCount++;
      (e.tags || []).forEach(function (tg) { tg = String(tg).trim(); if (tg) tagCounts[tg] = (tagCounts[tg] || 0) + 1; });
    });
    const topTags = Object.keys(tagCounts).sort(function (a, b) { return tagCounts[b] - tagCounts[a]; }).slice(0, 10);
    const maxN = Math.max.apply(null, Object.values(byType));
    let html = '<table class="field-table" style="width:100%">' +
      '<tr><td>条目总数</td><td><b>' + entries.length + '</b></td></tr>' +
      '<tr><td>正文总字数</td><td><b>' + totalChars.toLocaleString(WF.locale()) + '</b> 字</td></tr>' +
      '<tr><td>收藏 / 有封面 / 有双链</td><td>' + favCount + ' / ' + coverCount + ' / ' + linkedCount + '</td></tr>' +
      '</table>' +
      '<div class="box-label" style="margin:14px 0 8px">按类型分布</div>' +
      Object.keys(byType).sort(function (a, b) { return byType[b] - byType[a]; }).map(function (tp) {
        return '<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">' +
          '<span style="width:110px;flex:none">' + WF.esc(typeIcon(tp)) + ' ' + WF.typeLabelHtml(tp) + '</span>' +
          '<span style="flex:1;height:10px;background:var(--panel2);border-radius:5px;overflow:hidden">' +
          '<span style="display:block;height:100%;width:' + Math.round(byType[tp] / maxN * 100) + '%;background:' + typeColor(tp) + '"></span></span>' +
          '<span class="e-sub" style="width:36px;text-align:right">' + WF.fmtN(byType[tp]) + '</span></div>';
      }).join('');
    const top5 = entries.slice().sort(function (a, b) { return (b.body || '').length - (a.body || '').length; }).slice(0, 5)
      .filter(function (e) { return (e.body || '').length > 0; });
    if (top5.length) {
      html += '<div class="box-label" style="margin:14px 0 8px">📝 正文最大 TOP5</div>';
      top5.forEach(function (e) {
        html += '<div style="display:flex;gap:8px;align-items:center;padding:3px 0;font-size:13px"><span data-wf-skip style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + WF.esc(typeIcon(e.type)) + ' ' + WF.esc(e.name) + '</span><span class="e-sub">' + WF.fmtN((e.body || '').replace(/\s/g, '').length) + ' 字</span></div>';
      });
    }
    if (topTags.length) {
      html += '<div class="box-label" style="margin:14px 0 8px">标签 TOP10</div>' +
        topTags.map(function (tg) { return '<span class="tag" style="margin:0 6px 6px 0"># <span data-wf-skip>' + WF.esc(tg) + '</span> ×' + tagCounts[tg] + '</span>'; }).join('');
    }
    const actCsv = await WF.actionDialog('📊 条目统计', html, [
      { label: '📄 导出统计 CSV', value: 'csv', kind: 'primary' },
      { label: '🧹 清理空条目', value: 'clean' },
      { label: '🏷️ 标签管理', value: 'tags' },
      { label: '📦 类型模板导出', value: 'tpl-exp' },
      { label: '📥 类型模板导入', value: 'tpl-imp' },
      { label: '关闭', value: null, kind: 'ghost' }
    ]);
    if (actCsv === 'clean') { WF.actions['wiki-clean-empty'](); return; }
    /* O-224 自定义类型（含模板字段/正文骨架）导出与导入 */
    if (actCsv === 'tpl-exp') {
      const list224 = await WF.db.customTypeList(WF.app.worldId);
      if (!list224.length) { WF.toast('当前世界还没有自定义类型', 'warn'); return; }
      WF.download(WF.t('自定义类型模板.json'), JSON.stringify({ format: 'worldforge-tpl', types: list224 }, null, 2), 'application/json');
      WF.toast(WF.t('已导出 {0} 个自定义类型', list224.length), 'ok');
      return;
    }
    if (actCsv === 'tpl-imp') {
      const inp2 = document.createElement('input');
      inp2.type = 'file';
      inp2.accept = '.json,application/json';
      inp2.style.position = 'fixed';
      inp2.style.left = '-9999px';
      inp2.addEventListener('change', function () {
        const f2 = inp2.files && inp2.files[0];
        if (!f2) return;
        f2.text().then(function (tx) {
          const j2 = JSON.parse(tx);
          const list2 = (j2 && j2.types) || (Array.isArray(j2) ? j2 : null);
          if (!list2) { WF.toast('不是类型模板文件', 'warn'); return; }
          (function run(i2) {
            if (i2 >= list2.length) { WF.toast('模板导入完成', 'ok'); return; }
            const t2 = list2[i2];
            const metaKey = 'customTypes_' + WF.app.worldId;
            WF.db.metaGet(metaKey).then(function (cur) {
              const arr2 = cur || [];
              const exists2 = arr2.some(function (x) { return x.name === t2.name; }) || WF.TYPES[t2.name];
              if (!exists2) arr2.push({ name: t2.name, icon: t2.icon || '🏷️', color: t2.color || '#8b90a5', tplFields: t2.tplFields || [], tplBody: t2.tplBody || '' });
              WF.db.metaSet(metaKey, arr2).then(function () { run(i2 + 1); });
            });
          })(0);
        }).catch(function () { WF.toast('文件解析失败', 'warn'); });
      });
      document.body.appendChild(inp2);
      inp2.click();
      setTimeout(function () { inp2.remove(); }, 5000);
      return;
    }
    /* O-152 标签管理 */
    if (actCsv === 'tags') {
      const allTags = Object.keys(tagCounts);
      if (!allTags.length) { WF.toast('当前世界还没有标签', 'warn'); return; }
      const r2 = await WF.openFormModal({
        title: '🏷️ 标签管理（全库 ' + allTags.length + ' 个标签）',
        fields: [
          { name: 'old', label: '原标签', type: 'select', required: true, options: allTags.map(function (t2) { return { value: t2, label: t2 + '（' + tagCounts[t2] + ' 条）' }; }) },
          { name: 'new', label: '新标签名（留空 = 删除该标签）', placeholder: '输入新名字以重命名' }
        ],
        submitText: '应用'
      });
      if (!r2 || !r2.old) return;
      const nn = String(r2.new || '').trim();
      const pool2 = await loadEntries(true);
      const hits2 = pool2.filter(function (e2) { return (e2.tags || []).indexOf(r2.old) !== -1; });
      const ok2 = await WF.confirm(nn ? '将 ' + hits2.length + ' 条中的「' + r2.old + '」重命名为「' + nn + '」？' : '将从 ' + hits2.length + ' 条中删除标签「' + r2.old + '」？');
      if (!ok2) return;
      WF.db.beginBulk();
      for (const e2 of hits2) {
        const clone2 = JSON.parse(JSON.stringify(e2));
        clone2.tags = nn ? clone2.tags.map(function (tg) { return tg === r2.old ? nn : tg; }) : clone2.tags.filter(function (tg) { return tg !== r2.old; });
        await WF.db.put('entries', clone2);
      }
      WF.db.endBulk();
      await render();
      WF.toast('标签已更新', 'ok');
      return;
    }
    /* O-70 统计导出 CSV */
    if (actCsv === 'csv') {
      const rows2 = [[WF.t('类型'), WF.t('数量')], [WF.t('总条目'), entries.length], [WF.t('总字数'), totalChars], [WF.t('收藏'), favCount], [WF.t('含双链'), linkedCount], [WF.t('有封面'), coverCount], ['']];
      Object.keys(byType).forEach(function (tp) { rows2.push([tp, byType[tp]]); });
      rows2.push(['']);
      rows2.push([WF.t('标签'), WF.t('数量')]);
      Object.keys(tagCounts).forEach(function (tg) { rows2.push([tg, tagCounts[tg]]); });
      const csv = '\ufeff' + rows2.map(function (r2) { return r2.map(function (c2) { return '"' + String(c2).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
      WF.download(WF.t('条目统计.csv'), csv, 'text/csv');
    }
  });

  WF.action('wiki-filter', async function (el) {
    filter.type = el.dataset.type || '';
    renderList();
  });

  const searchDebounced = WF.debounce(function (worldId, value) {
    if (worldId !== wid() || value !== filter.q) return;
    /* O-128 页面不可见时暂存渲染，可见后执行 */
    if (document.hidden) { pendingRender = true; return; }
    renderList();
  }, 180);
  WF.role('wiki-search', function (el, event) {
    filter.q = el.value;
    listLimit = 150; savedScrollTop = 0;
    ++listRenderSeq;
    if (event && event.isComposing) return;
    searchDebounced(wid(), filter.q);
  });

  WF.action('wiki-back-list', function () {
    sel = null; editing = false; previewOpen = false;
    var sp = document.querySelector('.split');
    if (sp) sp.classList.remove('detail-open');
    renderList();
  });

  /* 详情页 ⋯ 菜单：开关 + 点外面/点完菜单项自动收起 */
  WF.action('wiki-more-menu', function (el) {
    const menu = el.parentElement && el.parentElement.querySelector('.ed-menu');
    if (menu) menu.hidden = !menu.hidden;
  });
  document.addEventListener('click', function (e) {
    const mi = e.target.closest && e.target.closest('.ed-menu .btn');
    if (mi) { const mm = mi.closest('.ed-menu'); if (mm) mm.hidden = true; return; }
    const inMore = e.target.closest && e.target.closest('.ed-more');
    document.querySelectorAll('.ed-menu').forEach(function (m) {
      if (inMore && m.parentElement === inMore) return;
      m.hidden = true;
    });
  });

  let pendingRender = false;
  document.addEventListener('visibilitychange', function () {
    /* O-128 回到前台执行暂存的渲染 */
    if (!document.hidden && pendingRender) { pendingRender = false; renderList(); }
  });

  /* O-188 搜索框回车：打开第一条命中结果 */
  document.addEventListener('keydown', function (e2) {
    if (e2.key !== 'Enter') return;
    const inp2 = document.activeElement;
    if (!inp2 || inp2.getAttribute('data-role') !== 'wiki-search') return;
    const first = document.querySelector('#wiki-list .entry-item');
    if (first) { first.click(); inp2.blur(); }
  });

  /* O-177 正文编辑器 Tab 缩进 */
  document.addEventListener('keydown', function (e2) {
    if (e2.key !== 'Tab') return;
    const ta2 = document.querySelector('#wiki-detail .f-body');
    if (!ta2 || document.activeElement !== ta2) return;
    e2.preventDefault();
    const s2 = ta2.selectionStart, epos = ta2.selectionEnd;
    ta2.value = ta2.value.slice(0, s2) + '  ' + ta2.value.slice(epos);
    ta2.selectionStart = ta2.selectionEnd = s2 + 2;
    ta2.dispatchEvent(new Event('input', { bubbles: true }));
  });

  /* O-39 双击条目直接进入编辑 */
  document.addEventListener('dblclick', function (e2) {
    const it = e2.target.closest && e2.target.closest('.entry-item');
    if (!it || batchMode) return;
    sel = it.dataset.id; editing = true; previewOpen = false; draftCover = undefined;
    var sp2 = document.querySelector('.split');
    if (sp2 && window.innerWidth <= 950) sp2.classList.add('detail-open');
    renderDetail();
  });
  /* O-40 批量模式 Shift 点击范围勾选 */
  let lastBatchIdx = -1;
  document.addEventListener('click', function (e2) {
    if (!batchMode) return;
    const it = e2.target.closest && e2.target.closest('.entry-item');
    if (!it) return;
    const items = Array.prototype.slice.call(document.querySelectorAll('#wiki-list .entry-item'));
    const idx = items.indexOf(it);
    if (e2.shiftKey && lastBatchIdx >= 0) {
      const a = Math.min(lastBatchIdx, idx), b = Math.max(lastBatchIdx, idx);
      for (let k = a; k <= b; k++) if (items[k]) batchSel.add(items[k].dataset.id);
      e2.stopPropagation(); e2.preventDefault();
      renderList();
      return;
    }
    lastBatchIdx = idx;
  }, true);

  /* O-37 Esc 取消编辑 / O-38 Esc 清空搜索 */
  document.addEventListener('keydown', function (e2) {
    if (e2.key !== 'Escape') return;
    if (document.querySelector('.immersive-overlay')) return;   /* 沉浸模式自处理 */
    if (WF.wiki.editing) {
      const bc = document.querySelector('[data-action="wiki-cancel"]');
      if (bc) { e2.stopPropagation(); bc.click(); }
      return;
    }
    const ae2 = document.activeElement;
    if (ae2 && ae2.getAttribute && ae2.getAttribute('data-role') === 'wiki-search' && ae2.value) {
      WF.actions['wiki-clear-q']();
    }
  }, true);

  /* 空闲预热搜索缓存：首次搜索不再整表 toLowerCase 顿卡 */
  if (window.requestIdleCallback) {
    try {
      requestIdleCallback(function () {
        loadEntries(true).then(function (arr) {
          if (!searchCache) searchCache = new Map();
          arr.forEach(function (e) {
            if (!searchCache.has(e.id)) searchCache.set(e.id, searchText(e));
          });
        }).catch(function () {});
      }, { timeout: 4000 });
    } catch (e0) { /* 老浏览器忽略 */ }
  }

  WF.action('wiki-edit', async function () {
    editing = true; previewOpen = false; draftCover = undefined;
    renderDetail();
  });

  WF.action('wiki-cancel', async function () {
    try { localStorage.removeItem('wf_draft_' + sel); } catch (err) { /* 忽略 */ }
    editing = false; previewOpen = false; draftCover = undefined;
    renderDetail();
  });

  WF.action('wiki-save', async function () {
    if (WF.wiki.__saving) return;
    WF.wiki.__saving = true;
    try {
    const d = document.getElementById('wiki-detail');
    const e = await WF.db.get('entries', sel);
    if (!d || !e) return;
    const name = d.querySelector('.f-name').value.trim();
    if (!name) { WF.toast('名称不能为空', 'warn'); return; }
    /* 写作统计：正文字数差值入账（对 vvd 写作激励的本地实现） */
    const newBody = d.querySelector('.f-body').value;
    try { WF.wstatTrack(wid(), (newBody || '').replace(/\s/g, '').length - (e.body || '').replace(/\s/g, '').length); } catch (err) { /* 忽略 */ }
    /* 版本历史：正文有实质改动时，把旧正文压入环形历史（保留 5 份，总量 300KB 上限） */
    try {
      if ((e.body || '') !== (newBody || '') && (e.body || '').trim()) {
        const hist = e.hist || [];
        hist.unshift({ at: Date.now(), body: e.body });
        while (hist.length > 5) hist.pop();
        /* 超限丢最旧 */
        let total = hist.reduce(function (n, h) { return n + h.body.length; }, 0);
        while (total > 300000 && hist.length > 1) total -= hist.pop().body.length;
        e.hist = hist;
      }
    } catch (err) { /* 忽略 */ }
    e.name = name;
    e.type = d.querySelector('.f-type').value;
    e.tags = d.querySelector('.f-tags').value.split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean);
    e.aliases = (d.querySelector('.f-alias') ? d.querySelector('.f-alias').value : '').split(/[,，、]/).map(function (s) { return s.trim(); }).filter(Boolean);
    e.group = (d.querySelector('.f-group') ? d.querySelector('.f-group').value.trim() : String(e.group || '').trim());
    e.status = d.querySelector('.f-status') ? d.querySelector('.f-status').value : (e.status || '');
    e.goal = d.querySelector('.f-goal') ? (Number(d.querySelector('.f-goal').value) || 0) : (e.goal || 0);
    e.body = d.querySelector('.f-body').value;
    const fields = {};
    d.querySelectorAll('.field-row').forEach(function (r) {
      const k = r.querySelector('.f-k').value.trim();
      if (k) fields[k] = r.querySelector('.f-v').value.trim();
    });
    e.fields = fields;
    if (draftCover !== undefined) e.cover = draftCover;
    /* 封面被移除时同步清理独立存储与缩略图 */
    if (draftCover === null || (draftCover === '' && e.coverThumb)) {
      e.coverThumb = '';
      try { WF.db.del('entryCovers', e.id); } catch (err) { /* ignore */ }
    }
    e.updatedAt = Date.now();
    const sp = await WF.splitCover(e);      /* 大封面拆入 entryCovers，记录只留缩略图 */
    if (sp.coverRec) await WF.db.put('entryCovers', sp.coverRec);
    /* 重名提醒（不阻断保存） */
    try {
      const dup = (await WF.db.peekRaw('entries')).find(function (x) { return x.worldId === wid() && x.id !== e.id && String(x.name || '').trim() === name; });
      if (dup) WF.toast('⚠️ 已存在同名条目「' + name + '」', 'warn');
    } catch (errD) { /* 忽略 */ }
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    try { localStorage.removeItem('wf_draft_' + sel); } catch (err) { /* 忽略 */ }
    editing = false; previewOpen = false; draftCover = undefined;
    await render();
    WF.toast('已保存', 'ok');
    /* O-178 字数目标达成庆祝 */
    try {
      if (e.goal && newBody && (newBody.replace(/\s/g, '').length) >= e.goal && !e.__goalHit) {
        WF.toast('🎉 字数目标达成！' + WF.fmtN(newBody.replace(/\s/g, '').length) + ' / ' + e.goal + ' 字', 'ok');
        e.__goalHit = true;
      }
      if (e.goal && (!newBody || newBody.replace(/\s/g, '').length < e.goal)) e.__goalHit = false;
      await WF.db.put('entries', e);
    } catch (eG) { /* 忽略 */ }
    } finally { WF.wiki.__saving = false; }
    /* 实体检测建议 */
    try {
      const existingSet = new Set((await loadEntries(true)).map(function (x) { return x.name; }));
      const suggestions = detectEntities(e.body, existingSet);
      if (suggestions.length) renderEntityBar(document.querySelector('.detail-panel'), suggestions);
    } catch (err) { /* 检测失败不阻塞 */ }
  });

  /* ---------- AI 绘图（SD-WebUI / OpenAI 兼容） ---------- */
  WF.action('wiki-aiimage', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    if (typeof WF.aiImage !== 'object') { WF.toast('AI 绘图模块未加载', 'warn'); return; }
    const cfg = await WF.aiImage.getConfig();
    if (!cfg.baseUrl) {
      /* 首次：弹配置表单 */
      const res = await WF.openFormModal({
        title: '🪄 配置 AI 绘图接口',
        fields: [
          { name: 'backend', label: '接口类型', type: 'select', options: [
            { value: 'sd', label: 'SD-WebUI（本地 / 局域网 7860 端口）' },
            { value: 'openai', label: 'OpenAI 兼容（DALL·E / 中转 / 自托管）' }
          ]},
          { name: 'baseUrl', label: 'API 地址（含端口，不含路径）', placeholder: '例 http://127.0.0.1:7860 或 https://api.example.com' },
          { name: 'token', label: 'Key / Token（留空=无鉴权）', placeholder: 'sk-… 或空' },
          { name: 'model', label: '模型名（OpenAI 通道，SD 忽略）', placeholder: 'dall-e-3 / gpt-image-1' },
          { name: 'customPrompt', label: '自定义提示词（留空=按描述自动生成）', type: 'textarea', rows: 3 }
        ],
        submitText: '保存并生成'
      });
      if (!res) return;
      await WF.aiImage.saveConfig({
        backend: res.backend,
        baseUrl: res.baseUrl || '',
        token: res.token || '',
        apiKey: res.token || '',
        model: res.model || 'dall-e-3',
        customPrompt: res.customPrompt || ''
      });
    }
    WF.toast('AI 绘图开始，请稍候（可能 10~60 秒）…');
    try {
      const out = await WF.aiImage.generate(e, function (msg) { WF.toast(msg); });
      e.cover = out.url;
      e.updatedAt = Date.now();
      await WF.db.put('entries', e);
      await WF.app.touchWorld();
      renderDetail();
      WF.toast('AI 人设图已生成（' + out.backend + '）', 'ok');
    } catch (err) {
      WF.toast(err.message, 'warn');
    }
  });
  WF.action('wiki-aiimage-config', async function () {
    const cfg = await WF.aiImage.getConfig();
    const res = await WF.openFormModal({
      title: '🪄 配置 AI 绘图接口',
      fields: [
        { name: 'backend', label: '接口类型', type: 'select', value: cfg.backend || 'sd', options: [
          { value: 'sd', label: 'SD-WebUI（本地 / 局域网 7860 端口）' },
          { value: 'openai', label: 'OpenAI 兼容（DALL·E / 中转 / 自托管）' }
        ]},
        { name: 'baseUrl', label: 'API 地址', value: cfg.baseUrl || '', placeholder: '例 http://127.0.0.1:7860' },
        { name: 'token', label: 'Key / Token', value: cfg.token || '' },
        { name: 'model', label: '模型名（OpenAI 通道）', value: cfg.model || 'dall-e-3' },
        { name: 'customPrompt', label: '自定义提示词（留空=自动生成）', type: 'textarea', rows: 3, value: cfg.customPrompt || '' }
      ],
      submitText: '保存'
    });
    if (!res) return;
    await WF.aiImage.saveConfig({
      backend: res.backend, baseUrl: res.baseUrl || '', token: res.token || '',
      apiKey: res.token || '', model: res.model || 'dall-e-3', customPrompt: res.customPrompt || ''
    });
    WF.toast('AI 绘图配置已保存', 'ok');
  });

  /* 生成人设示意图并设为封面 */
  WF.action('wiki-charcard', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    if (typeof WF.charCard !== 'function') { WF.toast('人设生成器未加载', 'warn'); return; }
    e.cover = WF.charCard(e);
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    renderDetail();
    const traits = (WF.charCard.lastTraits || []).filter(Boolean);
    WF.toast('人设示意图已生成' + (traits.length ? '（按描述绘制：' + traits.join('、') + '）' : '') , 'ok');
  });

  /* 复制条目：以当前条目为模板创建副本 */
  WF.action('wiki-dup', async function () {
    if (!sel) return;
    const src = await WF.db.get('entries', sel);
    if (!src) return;
    const nid = WF.uid();
    const copy = Object.assign({}, src, {
      id: nid,
      name: src.name + '（副本）',
      cover: WF.makeCover(src.name + '（副本）', (WF.TYPES[src.type] || WF.TYPES['其他']).color, (WF.TYPES[src.type] || WF.TYPES['其他']).icon),
      favorite: false,
      createdAt: Date.now(), updatedAt: Date.now()
    });
    await WF.db.put('entries', copy);
    await WF.app.touchWorld();
    sel = nid; editing = false;
    await render();
    WF.toast('已创建副本「' + WF.esc(copy.name) + '」', 'ok');
  });

  WF.action('wiki-delete', async function () {
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const wc175 = (e.body || '').replace(/\s/g, '').length;
    const ok = await WF.confirm('确定删除条目「' + e.name + '」？' + (wc175 ? '\n将删除 ' + WF.fmtN(wc175) + ' 字内容。' : '') + '\n相关关系将一并删除，地图标记将解除关联。\n（可在 设置 → 回收站 恢复，保留 30 天）');
    if (!ok) return;
    await WF.db.trashPut('entry', e, { worldId: e.worldId });
    await WF.db.delWhere('edges', function (x) { return x.fromId === e.id || x.toId === e.id; });
    const maps = (await WF.db.all('maps')).filter(function (m) { return m.worldId === e.worldId; });
    let changed = false;
    maps.forEach(function (m) {
      (m.markers || []).forEach(function (mk) { if (mk.entryId === e.id) { mk.entryId = null; changed = true; } });
    });
    if (changed) await WF.db.putMany('maps', maps);
    await WF.db.del('entries', e.id);
    await WF.app.touchWorld();
    sel = null; editing = false;
    WF.toast('已删除（30 天内可在回收站恢复）');
    await render();
  });

  /* 正文版本历史：回看旧版本并一键恢复（恢复前当前版本自动入史，可撤销） */
  WF.action('wiki-hist', async function () {
    const e = await WF.db.get('entries', sel);
    if (!e || !(e.hist || []).length) { WF.toast('没有历史版本', 'warn'); return; }
    const curSetH = {};
    String(e.body || '').split('\n').forEach(function (l2) { curSetH[l2] = 1; });
    const rows = e.hist.map(function (h, i) {
      const hLines = String(h.body).split('\n');
      let goneH = 0; hLines.forEach(function (l2) { if (l2.trim() && !curSetH[l2]) goneH++; });
      return '<div style="padding:8px 0;border-bottom:1px solid var(--border)">' +
        '<div style="display:flex;align-items:center;gap:8px"><b>' + WF.fmtDate(h.at) + '</b>' +
        '<span class="e-sub">' + h.body.replace(/\s/g, '').length + ' 字 · ' + goneH + ' 行已不在当前版</span>' +
        '<span style="flex:1"></span>' +
        '<button class="btn small primary" data-hist-i="' + i + '">↩️ 恢复此版本</button></div>' +
        '<div class="e-sub" data-wf-skip style="margin-top:4px;max-height:52px;overflow:hidden;line-height:1.6">' + WF.esc(h.body.replace(/\s+/g, ' ').trim().slice(0, 120)) + '…</div></div>';
    }).join('');
    WF.actionDialog('🕘 「' + e.name + '」正文历史', '<p class="e-sub">保留最近 5 份改动前的正文。恢复前会把当前版本存回历史，可随时再撤销。</p>' + rows,
      [{ label: '关闭', value: null, kind: 'ghost' }]);
    /* 版本恢复按钮：直接在弹窗上监听 */
    const dlg = document.getElementById('wf-dialog');
    dlg.querySelectorAll('[data-hist-i]').forEach(function (btn) {
      btn.addEventListener('click', async function () {
        const i = Number(btn.dataset.histI);
        const cur = await WF.db.get('entries', e.id);
        if (!cur) return;
        const version = cur.hist[i];
        if (!version) return;
        /* 当前版本入史（可撤销），再写入选中版本 */
        cur.hist.splice(i, 1);
        cur.hist.unshift({ at: Date.now(), body: cur.body });
        while (cur.hist.length > 5) cur.hist.pop();
        cur.body = version.body;
        cur.updatedAt = Date.now();
        await WF.db.put('entries', cur);
        dlg.close();
        WF.toast('已恢复该版本（当前版本已存入历史）', 'ok');
        renderList();
        renderDetail();
      });
    });
  });

  WF.action('wiki-fav', async function () {
    /* O-101 快速路径：只切星号字符，不全量重渲染（v2 详情按钮为 .ed-star） */
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    e.favorite = !e.favorite;
    await WF.db.put('entries', e);
    const star = document.querySelector('.ed-star');
    if (star) star.textContent = e.favorite ? '⭐' : '☆';
    renderList(); /* 列表需要刷新收藏排序 */
  });

  WF.action('wiki-add-field', function () {
    const list = document.getElementById('field-rows');
    if (!list) return;
    const row = document.createElement('div');
    row.className = 'field-row';
    row.innerHTML = '<input class="f-k" placeholder="字段名"><input class="f-v" placeholder="内容">' +
      '<button class="btn small" data-action="wiki-remove-field">✕</button>';
    list.appendChild(row);
    row.querySelector('.f-k').focus();
  });

  WF.action('wiki-remove-field', function (el) {
    const row = el.closest('.field-row');
    if (row) row.remove();
  });

  WF.action('wiki-clear-cover', function () {
    draftCover = null;
    renderDetail();
  });

  WF.role('wiki-cover', function (el) {
    const file = el.files && el.files[0];
    if (!file) return;
    WF.readFileAsDataURL(file).then(function (url) {
      return WF.compressImage(url, 1200, 0.85);
    }).then(function (url) {
      draftCover = url;
      const img = document.querySelector('#wiki-detail .cover-preview');
      if (img) { img.src = url; img.style.display = ''; }
      WF.toast('封面已选择（已压缩存储），保存后生效', 'ok');
    });
  });

  WF.action('wiki-md', async function (el) {
    const d = document.getElementById('wiki-detail');
    const ta = d && d.querySelector('.f-body');
    if (!ta) return;
    const kind = el.dataset.md;
    if (kind === 'image') {
      const res = await WF.openFormModal({ title: '插入图片（无数量/大小限制）', fields: [{ name: 'img', label: '选择图片', type: 'file', required: true }], submitText: '插入' });
      if (!res || !res.img) return;
      insertAtCursor(ta, '\n![](' + res.img + ')\n');
      return;
    }
    if (kind === 'table') { insertAtCursor(ta, '\n| 表头1 | 表头2 |\n| --- | --- |\n| 内容 | 内容 |\n'); return; }
    const map = {
      h2: ['\n## ', '\n'], bold: ['**', '**'], italic: ['*', '*'],
      list: ['\n- ', ''], quote: ['\n> ', ''], wikilink: ['[[', ']]']
    };
    const b = map[kind] || ['', ''];
    insertAtCursor(ta, b[0], b[1]);
  });

  function insertAtCursor(ta, before, after) {
    after = after || '';
    const s = ta.selectionStart, e2 = ta.selectionEnd;
    const selText = ta.value.slice(s, e2);
    ta.value = ta.value.slice(0, s) + before + selText + after + ta.value.slice(e2);
    ta.focus();
    const pos = s + before.length + selText.length + after.length;
    ta.setSelectionRange(pos, pos);
  }

  WF.action('wiki-preview', function () {
    const d = document.getElementById('wiki-detail');
    const ta = d && d.querySelector('.f-body');
    if (!ta) return;
    const btn = document.getElementById('wiki-preview-btn');
    const pv = d.querySelector('.body-preview');
    if (pv) {
      pv.remove(); ta.style.display = '';
      if (btn) btn.textContent = '👁 预览';
    } else {
      const div = document.createElement('div');
      div.className = 'prose body-preview';
      div.innerHTML = WF.md(ta.value);
      ta.after(div);
      ta.style.display = 'none';
      if (btn) btn.textContent = '✏️ 返回编辑';
    }
  });

  WF.action('wiki-add-rel', async function () {
    if (!sel) return;
    const self = await WF.db.get('entries', sel);
    const others = (await loadEntries(true)).filter(function (e) { return e.id !== sel; });
    if (!others.length) { WF.toast('当前世界还没有其他条目', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '添加关系：' + self.name,
      fields: [
        { name: 'to', label: '关联条目', type: 'select', required: true, options: others.map(function (e) { return { value: e.id, label: typeIcon(e.type) + ' ' + e.name }; }) },
        { name: 'label', label: '关系描述（可点选常用项或自由输入）', type: 'datalist', required: true, placeholder: '师徒 / 敌对 / 挚友 / 父子 / 上下级 / 位于……', options: ['亲属', '敌对', '挚友', '恋人', '师徒', '上下级', '同盟', '隶属', '竞争', '仇人', '父子', '母子', '兄妹', '主仆', '位于'] }
      ]
    });
    if (!res) return;
    await WF.db.put('edges', { id: WF.uid(), worldId: wid(), fromId: sel, toId: res.to, label: res.label });
    await WF.app.touchWorld();
    renderDetail();
    WF.toast('关系已添加', 'ok');
  });

  WF.action('wiki-del-rel', async function (el) {
    const ok = await WF.confirm('删除这条关系？');
    if (!ok) return;
    await WF.db.del('edges', el.dataset.id);
    renderDetail();
  });

  /* ---------- 伏笔 / 机密（对标 Kanka & LegendKeeper secrets） ----------
     数据存 entry.secrets=[{id,title,body,createdAt}]，阅读时模糊、点击揭示。 */
  WF.action('wiki-secret-toggle', function (el) {
    const body = el.querySelector('.secret-body');
    if (body) body.classList.toggle('blurred');
  });

  /* 正文提示块 [!secret] 点击揭示（markdown.js 渲染） */
  WF.action('md-secret-toggle', function (el) {
    el.classList.toggle('md-secret');
  });

  /* 任务清单勾选写回正文（Obsidian 式）：
     详情页点复选框 → 翻转正文中对应行的 [ ]/[x] 并保存；编辑态预览只看不写 */
  document.addEventListener('change', async function (e) {
    const box = e.target;
    if (!box || !box.matches || !box.matches('.md-task input[type="checkbox"]')) return;
    if (!sel || editing) return;
    const lineNo = Number(box.dataset.srcLine);
    if (!Number.isFinite(lineNo)) return;
    const en = await WF.db.get('entries', sel);
    if (!en || typeof en.body !== 'string') return;
    const lines = en.body.replace(/\r\n?/g, '\n').split('\n');
    if (lines[lineNo] == null) return;
    const flipped = lines[lineNo].replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/, function (m0, p1) {
      return p1 + '[' + (box.checked ? 'x' : ' ') + ']';
    });
    if (flipped === lines[lineNo]) return;
    lines[lineNo] = flipped;
    en.body = lines.join('\n');
    en.updatedAt = Date.now();
    await WF.db.put('entries', en);
    await WF.app.touchWorld();
    WF.toast(box.checked ? '✅ 任务完成' : '↩️ 任务已恢复', 'ok');
  });

  WF.action('wiki-secret-add', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const res = await WF.openFormModal({
      title: '添加伏笔 / 机密：' + e.name,
      fields: [
        { name: 'title', label: '标题', placeholder: '例如：真正的幕后主使', required: true },
        { name: 'body', label: '内容（支持 Markdown，阅读时默认模糊隐藏）', type: 'textarea', rows: 6, placeholder: '写下只有你知道的真相……' }
      ]
    });
    if (!res) return;
    e.secrets = Array.isArray(e.secrets) ? e.secrets : [];
    e.secrets.push({ id: WF.uid(), title: res.title, body: res.body || '', createdAt: Date.now() });
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    renderDetail();
    WF.toast('伏笔已添加（阅读时默认模糊隐藏）', 'ok');
  });

  WF.action('wiki-secret-edit', async function (el) {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e || !Array.isArray(e.secrets)) return;
    const s = e.secrets.find(function (x) { return x && x.id === el.dataset.sid; });
    if (!s) return;
    const res = await WF.openFormModal({
      title: '编辑伏笔：' + e.name,
      fields: [
        { name: 'title', label: '标题', value: s.title || '', required: true },
        { name: 'body', label: '内容（支持 Markdown）', type: 'textarea', rows: 6, value: s.body || '' }
      ]
    });
    if (!res) return;
    s.title = res.title;
    s.body = res.body || '';
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    renderDetail();
    WF.toast('伏笔已更新', 'ok');
  });

  WF.action('wiki-secret-del', async function (el) {
    if (!sel) return;
    const ok = await WF.confirm('删除这条伏笔？删除后不可恢复。');
    if (!ok) return;
    const e = await WF.db.get('entries', sel);
    if (!e || !Array.isArray(e.secrets)) return;
    e.secrets = e.secrets.filter(function (x) { return x && x.id !== el.dataset.sid; });
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    renderDetail();
    WF.toast('伏笔已删除', 'ok');
  });

  /* ---------- 能力雷达编辑（维度名 + 数值两组逗号分隔输入） ---------- */
  WF.action('wiki-stats-edit', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const cur = Array.isArray(e.stats) ? e.stats : [];
    const res = await WF.openFormModal({
      title: '能力雷达：' + e.name,
      fields: [
        { name: 'axes', label: '维度名（逗号分隔，3-8 个）', value: cur.map(function (s) { return s.name; }).join(', '), placeholder: '力量, 敏捷, 智力, 魅力, 体质, 意志' },
        { name: 'values', label: '数值（0-100，逗号分隔，与维度一一对应）', value: cur.map(function (s) { return s.value; }).join(', '), placeholder: '80, 65, 90, 70, 60, 75' }
      ]
    });
    if (!res) return;
    const names = String(res.axes).split(/[,，、]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    const values = String(res.values).split(/[,，、]+/).map(function (s) { return parseFloat(s.trim()); });
    if (names.length < 3) { WF.toast('至少 3 个维度才能绘制雷达图', 'warn'); return; }
    e.stats = names.slice(0, 8).map(function (nm, i) {
      return { name: nm.slice(0, 8), value: Math.max(0, Math.min(100, Math.round(values[i] || 0))) };
    });
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    renderDetail();
    WF.toast('能力雷达已更新', 'ok');
  });

  /* ---------- AI 写作助手（对标 Notion AI：扩写 / 润色，走已配置的云端 API） ---------- */
  function aiExtractText(data) {
    let c = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (Array.isArray(c)) c = c.map(function (p) { return p.text || ''; }).join('');
    return typeof c === 'string' ? c.trim() : '';
  }
  async function aiCompose(e, system, userPrompt) {
    const cfg = await WF.db.metaGet('cloudApiConfig');
    if (!cfg || !cfg.baseUrl || !cfg.apiKey) { WF.toast('请先在设置里配置云端 API（⚙️ 设置 → ☁️ 云端 API 分析）', 'warn'); return null; }
    const body = String(e.body || '').slice(0, 3000);
    const fields = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k] || '').trim(); })
      .map(function (k) { return (WF.lang === 'zh' ? k + '：' : WF.fieldLabel(e.type, k) + ': ') + String(e.fields[k]).slice(0, 60); }).slice(0, 8).join(WF.lang === 'zh' ? '；' : '; ');
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: userPrompt(e.name, e.type || '其他', fields, body) }
    ];
    try {
      const t0 = Date.now();
      const data = await WF.fileimport.cloudRequest(cfg, messages, function (m) {
        WF.progress.show((m || 'AI 正在创作…') + '（' + Math.round((Date.now() - t0) / 1000) + ' 秒）', { cancel: WF.fileimport.cloudCancel });
      }, 120000, 1600);
      WF.progress.hide(300);
      const out = aiExtractText(data);
      if (!out) { WF.toast('AI 没有返回内容，请重试或换个模型', 'warn'); return null; }
      return out.replace(/^```(?:markdown|md)?\s*\n?/i, '').replace(/\n?```\s*$/, '');
    } catch (eAI) {
      WF.progress.hide(300);
      if (!/已取消/.test(eAI.message || '')) WF.toast('AI 创作失败：' + (eAI.message || '未知错误'), 'warn');
      return null;
    }
  }
  function aiSuggestDialog(title, out, extraButtons) {
    return WF.actionDialog(title,
      '<div class="prose ai-suggest-prose" style="max-height:46vh;overflow:auto">' + WF.md(out) + '</div>',
      extraButtons);
  }
  async function aiCopyOrAppend(e, out, act, mode) {
    if (act === 'append') {
      e.body = (String(e.body || '').trim() + '\n\n' + out).trim();
      e.updatedAt = Date.now();
      await WF.db.put('entries', e);
      await WF.app.touchWorld();
      renderDetail();
      WF.toast('AI 产出已追加到正文', 'ok');
    } else if (act === 'replace') {
      e.body = out;
      e.updatedAt = Date.now();
      await WF.db.put('entries', e);
      await WF.app.touchWorld();
      renderDetail();
      WF.toast('正文已被 AI 润色稿替换', 'ok');
    } else if (act === 'copy') {
      try { await navigator.clipboard.writeText(out); WF.toast('已复制到剪贴板', 'ok'); } catch (eC) { WF.toast('复制失败，请在预览中手动选择', 'warn'); }
    }
  }

  /* 英文界面：给模型的提示词换成英文（条目类型、字段名也换成英文） */
  const WIKI_PROMPTS = {
    expandSys: 'You are an experienced writer of worldbuilding settings and fiction. Output Markdown body text only: no explanation, no preamble, no code fences. Keep the style consistent with the existing content and never contradict the existing setting.',
    expandUser: function (name, type, fields, body) {
      return 'Continue and expand the body of the worldbuilding entry "' + name + '" (type: ' + type + (fields ? ', ' + fields : '') + '). Requirements:\n' +
        '1. Continue the setting and tone of the existing body;\n' +
        '2. Write 300 to 500 words covering detail, conflict, secrets and relationships with others;\n' +
        '3. Output only the new body text (you may use ## subheadings).\n\n[EXISTING BODY]\n' + (body || '(none yet; write about 400 words freely from the name and type)');
    },
    polishSys: 'You are an experienced editor. Polish the given worldbuilding text: fix awkward wording and make it more vivid and literary, while keeping every fact, name and setting strictly unchanged and the length close to the original. Output the Markdown body only, with no explanation or code fences.',
    polishUser: function (name, type, body) {
      return 'Polish the body of the worldbuilding entry "' + name + '" (type: ' + type + '):\n\n' + body;
    },
    checkSys: 'Output only a JSON array. Task: find setting problems in [WORLD MATERIAL] where things contradict each other: timeline conflicts, or ages, numbers and place names that do not match. Each element is {"issue":"description of the contradiction","entries":["entry A","entry B"]}. Output [] when there are no contradictions. Do not report differences in writing style, only hard contradictions.'
  };

  WF.action('wiki-ai-expand', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const out = await aiCompose(e,
      WF.lang === 'zh' ? '你是资深世界观与小说设定作家。直接输出 Markdown 正文，不要任何解释、前言或代码块围栏。风格与已有内容保持一致，不得与已有设定矛盾。' : WIKI_PROMPTS.expandSys,
      function (name, type, fields, body) {
        if (WF.lang !== 'zh') return WIKI_PROMPTS.expandUser(name, WF.typeLabel(type), fields, body);
        return '请为世界观条目「' + name + '」（类型：' + type + (fields ? '；' + fields : '') + '）续写与扩写正文。要求：\n' +
          '1. 延续已有正文的设定与口吻；\n' +
          '2. 从细节、冲突、秘密、与他人的关系等角度展开 300-500 字；\n' +
          '3. 只输出新增正文（可用 ## 小标题分段）。\n\n【已有正文】\n' + (body || '（暂无，请根据名称与类型自由创作约 400 字）');
      });
    if (!out) return;
    const act = await aiSuggestDialog('✨ AI 扩写建议（' + out.length + ' 字）', out, [
      { label: '➕ 追加到正文', value: 'append', kind: 'primary' },
      { label: '📋 仅复制', value: 'copy' },
      { label: '丢弃', value: null, kind: 'ghost' }
    ]);
    await aiCopyOrAppend(e, out, act, 'expand');
  });

  WF.action('wiki-ai-polish', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    if (!String(e.body || '').trim()) { WF.toast('正文是空的，先写点内容再润色（或用 AI 扩写）', 'warn'); return; }
    const out = await aiCompose(e,
      WF.lang === 'zh' ? '你是资深中文编辑。对给定世界观设定文本做润色：修正语病、增强画面感与文学性，严格保留全部事实、名称与设定，长度与原文相近。直接输出 Markdown 正文，不要任何解释或代码块围栏。' : WIKI_PROMPTS.polishSys,
      function (name, type, fields, body) {
        if (WF.lang !== 'zh') return WIKI_PROMPTS.polishUser(name, WF.typeLabel(type), body);
        return '请润色世界观条目「' + name + '」（类型：' + type + '）的正文：\n\n' + body;
      });
    if (!out) return;
    const act = await aiSuggestDialog('🪄 AI 润色建议（' + out.length + ' 字）', out, [
      { label: '✅ 替换正文', value: 'replace', kind: 'primary' },
      { label: '➕ 追加到正文', value: 'append' },
      { label: '📋 仅复制', value: 'copy' },
      { label: '丢弃', value: null, kind: 'ghost' }
    ]);
    await aiCopyOrAppend(e, out, act, 'polish');
  });

  /* ---------- 阅读模式：隐藏全部编辑控件，纯净演示/阅读 ---------- */
  WF.action('wiki-reading', function () {
    const on = !document.body.classList.contains('reading');
    document.body.classList.toggle('reading', on);
    let btn = document.getElementById('reading-exit');
    if (on && !btn) {
      btn = document.createElement('button');
      btn.id = 'reading-exit';
      btn.className = 'btn';
      btn.textContent = '✖ 退出阅读模式';
      btn.addEventListener('click', function () {
        document.body.classList.remove('reading');
        btn.remove();
        WF.toast('已退出阅读模式', 'ok');
      });
      document.body.appendChild(btn);
    } else if (!on && btn) btn.remove();
    WF.toast(on ? '📖 阅读模式：编辑控件已隐藏，伏笔与机密保持模糊' : '已退出阅读模式', 'ok');
  });

  /* 打印 / 导出 PDF（机密保持模糊不出纸） */
  WF.action('wiki-print', function () {
    WF.toast('🖨️ 打印预览中——伏笔与机密保持模糊，选「另存为 PDF」即可导出', 'ok');
    setTimeout(function () { window.print(); }, 350);
  });

  /* ---------- 成长日志（织网式角色时间节点记录） ---------- */
  WF.action('wiki-growth-add', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const res = await WF.openFormModal({
      title: '🌱 添加成长节点：' + e.name,
      fields: [
        { name: 'date', label: '时间节点（自由格式）', placeholder: '例如：帝国历727年 / 727-03-05 / 第三纪元1024年' },
        { name: 'text', label: '发生了什么（支持 Markdown）', type: 'textarea', rows: 4, required: true, placeholder: '觉醒了血脉之力 / 晋升银月哨卫统领……' }
      ]
    });
    if (!res) return;
    e.growthLog = Array.isArray(e.growthLog) ? e.growthLog : [];
    e.growthLog.push({ id: WF.uid(), date: res.date || '', text: res.text });
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    renderDetail();
    WF.toast('成长节点已记录', 'ok');
  });

  WF.action('wiki-growth-edit', async function (el) {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e || !Array.isArray(e.growthLog)) return;
    const g = e.growthLog.find(function (x) { return x && x.id === el.dataset.gid; });
    if (!g) return;
    const res = await WF.openFormModal({
      title: '🌱 编辑成长节点',
      fields: [
        { name: 'date', label: '时间节点', value: g.date || '' },
        { name: 'text', label: '发生了什么（支持 Markdown）', type: 'textarea', rows: 4, value: g.text || '', required: true }
      ]
    });
    if (!res) return;
    g.date = res.date || '';
    g.text = res.text;
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    renderDetail();
    WF.toast('成长节点已更新', 'ok');
  });

  WF.action('wiki-growth-del', async function (el) {
    if (!sel) return;
    const ok = await WF.confirm('删除这个成长节点？');
    if (!ok) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    e.growthLog = (e.growthLog || []).filter(function (g) { return g && g.id !== el.dataset.gid; });
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    renderDetail();
    WF.toast('节点已删除', 'ok');
  });

  /* ---------- 词表增删改 ---------- */
  WF.action('wiki-lex-add', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    const res = await WF.openFormModal({
      title: '📖 添加词条：' + e.name,
      fields: [
        { name: 'word', label: '词条', required: true, placeholder: '例如：Vaelthara / 银辉历' },
        { name: 'meaning', label: '含义', required: true },
        { name: 'note', label: '备注（发音 / 词源 / 用法，可选）', type: 'textarea', rows: 2 }
      ]
    });
    if (!res) return;
    e.lexicon = Array.isArray(e.lexicon) ? e.lexicon : [];
    e.lexicon.push({ id: WF.uid(), word: res.word.slice(0, 40), meaning: res.meaning.slice(0, 120), note: String(res.note || '').slice(0, 200) });
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    await WF.app.touchWorld();
    renderDetail();
    WF.toast('词条已添加', 'ok');
  });

  WF.action('wiki-lex-edit', async function (el) {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e || !Array.isArray(e.lexicon)) return;
    const l = e.lexicon.find(function (x) { return x && x.id === el.dataset.lid; });
    if (!l) return;
    const res = await WF.openFormModal({
      title: '📖 编辑词条：' + l.word,
      fields: [
        { name: 'word', label: '词条', required: true, value: l.word || '' },
        { name: 'meaning', label: '含义', required: true, value: l.meaning || '' },
        { name: 'note', label: '备注', type: 'textarea', rows: 2, value: l.note || '' }
      ]
    });
    if (!res) return;
    l.word = res.word.slice(0, 40);
    l.meaning = res.meaning.slice(0, 120);
    l.note = String(res.note || '').slice(0, 200);
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    renderDetail();
    WF.toast('词条已更新', 'ok');
  });

  WF.action('wiki-lex-del', async function (el) {
    if (!sel) return;
    const ok = await WF.confirm('删除这个词条？');
    if (!ok) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    e.lexicon = (e.lexicon || []).filter(function (x) { return x && x.id !== el.dataset.lid; });
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    renderDetail();
    WF.toast('词条已删除', 'ok');
  });

  /* ---------- 地点层级树（学习 Campfire/织网嵌套地图） ----------
     依据「所属区域」字段自动建立 大陆→区域→地点 层级，可折叠，点击直达条目。 */
  WF.action('wiki-place-tree', async function () {
    const pool = (await loadEntriesOnce()).filter(function (e) { return e.type === '地点'; });
    if (!pool.length) { WF.toast('当前世界还没有「地点」条目', 'warn'); return; }
    const byName = {};
    pool.forEach(function (p) { if (p.name) byName[p.name] = p; });
    const parentOf = {};
    pool.forEach(function (p) {
      const region = String((p.fields && p.fields['所属区域']) || '').trim();
      if (!region) return;
      let par = byName[region];
      if (!par) par = pool.find(function (q) { return q.id !== p.id && q.name && region.indexOf(q.name) !== -1; });
      if (par && par.id !== p.id) parentOf[p.id] = par.id;
    });
    /* 断环：向上走出环时斩断最后一个回边 */
    pool.forEach(function (p) {
      let cur = p.id, hops = 0;
      while (parentOf[cur] && hops < 60) { cur = parentOf[cur]; hops++; }
      if (parentOf[cur] === p.id) delete parentOf[p.id];
    });
    const childrenOf = function (id) { return pool.filter(function (p) { return parentOf[p.id] === id; }); };
    const renderNode = function (p, depth) {
      const kids = childrenOf(p.id);
      let count = 0;
      const walk = function (id) { childrenOf(id).forEach(function (k) { count++; walk(k.id); }); };
      walk(p.id);
      const label = typeIcon(p.type) + ' ' + (p.name || '未命名');
      const inner = kids.map(function (k) { return renderNode(k, depth + 1); }).join('');
      if (!kids.length) return '<div class="ptree-leaf" style="padding-left:' + (depth * 18 + 8) + 'px"><a data-wf-skip data-action="wiki-rel-open" data-id="' + p.id + '">' + WF.esc(label) + '</a></div>';
      return '<details class="ptree-node"' + (depth < 2 ? ' open' : '') + '><summary style="padding-left:' + (depth * 18 + 4) + 'px"><a data-wf-skip data-action="wiki-rel-open" data-id="' + p.id + '">' + WF.esc(label) + '</a><span class="e-sub">（下辖 ' + count + '）</span></summary>' + inner + '</details>';
    };
    const roots = pool.filter(function (p) { return !parentOf[p.id]; });
    const treeHtml = roots.map(function (r) { return renderNode(r, 0); }).join('') ||
      '<p class="e-sub">没有可识别的层级——给地点填「所属区域」字段（填上级地点名）即可自动成树。</p>';
    await WF.actionDialog('🗺️ 地点层级树（' + pool.length + ' 个地点）',
      '<p class="e-sub">依据「所属区域」字段自动嵌套；点击名称直达条目；点三角展开/收起。</p>' +
      '<div style="max-height:50vh;overflow:auto;margin-top:6px">' + treeHtml + '</div>',
      [{ label: '关闭', value: null, kind: 'primary' }]);
  });

  /* ---------- 设定一致性体检（AI 分段检查截取资料，走已配置云端 API） ---------- */
  WF.action('wiki-consistency', async function () {
    const cfg = await WF.db.metaGet('cloudApiConfig');
    if (!cfg || !cfg.baseUrl || !cfg.apiKey) { WF.toast('请先在设置里配置云端 API', 'warn'); return; }
    const entries = await loadEntriesOnce();
    const pool = entries.filter(function (e) { return String(e.body || '').length >= 20; });
    if (pool.length < 3) { WF.toast('带正文的条目太少——先多写一点再体检', 'warn'); return; }
    const blocks = [];
    let buf = '', bufEntries = 0, bufChars = 0, totalChars = 0;
    pool.forEach(function (e) {
      const ftext = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k] || '').trim(); }).slice(0, 6)
        .map(function (k) { return k + '：' + String(e.fields[k]).slice(0, 60); }).join('；');
      const body = String(e.body || '').replace(/\s+/g, ' ');
      totalChars += body.length;
      const excerpt = body.slice(0, 900);
      const blk = '【' + e.name + '（' + (e.type || '') + (ftext ? '；' + ftext : '') + '）】' + excerpt;
      if (buf.length + blk.length > 3000 && buf) {
        blocks.push({ text: buf, entries: bufEntries, chars: bufChars });
        buf = ''; bufEntries = 0; bufChars = 0;
      }
      buf += (buf ? '\n\n' : '') + blk;
      bufEntries++; bufChars += excerpt.length;
    });
    if (buf) blocks.push({ text: buf, entries: bufEntries, chars: bufChars });
    const totalBlocks = blocks.length;
    if (blocks.length > 8) blocks.length = 8;
    const sentEntries = blocks.reduce(function (n, b) { return n + b.entries; }, 0);
    const sentChars = blocks.reduce(function (n, b) { return n + b.chars; }, 0);
    WF.progress.show('🧪 AI 正在分段检查 ' + sentEntries + ' 个条目的截取资料（' + blocks.length + ' 段）…', { cancel: WF.fileimport.cloudCancel });
    const all = [];
    let checkedBlocks = 0, checkedEntries = 0, checkedChars = 0, failedBlocks = 0;
    for (let bi = 0; bi < blocks.length; bi++) {
      try {
        const data = await WF.fileimport.cloudRequest(cfg, [
          { role: 'system', content: WF.lang === 'zh' ? '只输出 JSON 数组。任务：找出【世界资料】中互相矛盾、时间线冲突、年龄/数值/地名对不上的设定问题。每个元素 {"issue":"矛盾描述","entries":["条目A","条目B"]}。没有发现矛盾就输出 []。不要报文风问题，只报硬性矛盾。' : WIKI_PROMPTS.checkSys },
          { role: 'user', content: WF.lang === 'zh' ? '【世界资料】\n' + blocks[bi].text : '[WORLD MATERIAL]\n' + blocks[bi].text }
        ], function (m) { WF.progress.show((m || '检查中') + ' · 第 ' + (bi + 1) + '/' + blocks.length + ' 段', { cancel: WF.fileimport.cloudCancel }); }, 90000, 1000);
        let c = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        if (Array.isArray(c)) c = c.map(function (p) { return p && p.text || ''; }).join('');
        const t = String(c || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
        try {
          const arr = JSON.parse(t);
          if (!Array.isArray(arr) || !arr.every(function (x) {
            return x && typeof x.issue === 'string' && x.issue.trim() && Array.isArray(x.entries) &&
              x.entries.every(function (name) { return typeof name === 'string'; });
          })) throw new Error('体检结果格式无效');
          all.push.apply(all, arr);
          checkedBlocks++; checkedEntries += blocks[bi].entries; checkedChars += blocks[bi].chars;
        } catch (eP) { failedBlocks++; }
      } catch (eC) {
        WF.progress.hide(300);
        if (!/已取消/.test(eC.message || '')) WF.toast('体检中断：' + (eC.message || '未知错误'), 'warn');
        return;
      }
    }
    WF.progress.hide(300);
    const seen = {}, issues = [];
    all.forEach(function (x) {
      if (!x || !x.issue) return;
      const k = String(x.issue).slice(0, 60).toLowerCase();
      if (seen[k]) return;
      seen[k] = true;
      issues.push(x);
    });
    const coverage = '<p class="e-sub">覆盖范围：当前世界共 ' + entries.length + ' 个条目，其中正文至少 20 字的候选条目 ' + pool.length +
      ' 个；本次提交 ' + sentEntries + '/' + pool.length + ' 个候选条目、' + blocks.length + '/' + totalBlocks + ' 段、正文 ' + sentChars + '/' + totalChars +
      ' 字。取得有效分析结果：' + checkedEntries + ' 个条目、' + checkedBlocks + '/' + blocks.length + ' 段、正文 ' + checkedChars + '/' + totalChars +
      ' 字。字数按空白合并后的正文字符数统计，不含标题和字段。</p>' +
      '<p class="e-sub">每条正文最多截取前 900 字，每次最多检查前 8 段；超出部分及正文不足 20 字的条目未检查。字段仅附前 6 项、每项值前 60 字。各段独立检查，不保证发现跨段矛盾。</p>' +
      (failedBlocks ? '<p class="e-sub">有 ' + failedBlocks + ' 段返回格式无效或解析失败，未计入有效分析，不能据此判断这些段没有矛盾。</p>' : '');
    if (!issues.length) {
      const result = failedBlocks ? '本次检查不完整：未形成可报告的疑点，不能据此判断没有矛盾。' : '本次取得有效分析结果的截取资料中，未发现明显的硬性矛盾。';
      await WF.actionDialog('🧪 一致性体检报告', '<p>' + result + '</p>' + coverage, [{ label: '关闭', value: null, kind: 'primary' }]);
      return;
    }
    await WF.actionDialog('🧪 一致性体检：发现 ' + issues.length + ' 个疑点',
      coverage + '<div style="max-height:46vh;overflow:auto">' + issues.slice(0, 20).map(function (x) {
        return '<div class="fs-row"><div style="flex:1;min-width:0"><div class="e-name">⚠️ ' + WF.esc(String(x.issue).slice(0, 180)) + '</div>' +
          (Array.isArray(x.entries) && x.entries.length ? '<div class="e-sub">相关条目：<span data-wf-skip>' + WF.esc(x.entries.join('、').slice(0, 100)) + '</span></div>' : '') + '</div></div>';
      }).join('') + '</div><p class="e-sub">AI 仅提示疑点，最终判断请结合原文；文风差异不计入。</p>',
      [{ label: '关闭', value: null, kind: 'primary' }]);
  });

  /* ---------- 世界常数（World Anvil Variables 式：{{常数名}} 全局替换） ---------- */
  WF.action('wiki-consts', async function () {
    const wid2 = wid();
    if (!wid2) return;
    const rows = (await WF.db.metaGet('worldConst_' + wid2)) || [];
    const fields = [];
    const base = rows.length ? rows : [{ key: '', value: '' }];
    base.forEach(function (r, i) {
      fields.push({ name: 'k' + i, label: '常数名 ' + (i + 1) + '（正文用 {{名称}} 引用）', value: r.key, placeholder: '如：货币单位' });
      fields.push({ name: 'v' + i, label: '值', value: r.value, placeholder: '如：银月币' });
    });
    fields.push({ name: 'k' + base.length, label: '＋ 新常数名', placeholder: '如：纪年 / 大陆名 / 货币单位' });
    fields.push({ name: 'v' + base.length, label: '＋ 新值', placeholder: '如：帝国历' });
    const res = await WF.openFormModal({
      title: '🌐 世界常数（{{常数名}} 改一处全书更新）',
      fields: fields,
      submitText: '保存并全局替换'
    });
    if (!res) return;
    const out = [];
    for (let i = 0; i <= base.length; i++) {
      const k = String(res['k' + i] == null ? '' : res['k' + i]).trim();
      const v = String(res['v' + i] == null ? '' : res['v' + i]).trim();
      if (k && v) out.push({ key: k.slice(0, 30), value: v.slice(0, 120) });
    }
    await WF.db.metaSet('worldConst_' + wid2, out);
    WF.worldConst = Object.create(null);
    out.forEach(function (r) { WF.worldConst[r.key.toLowerCase()] = r.value; });
    if (WF.mdFlushCache) WF.mdFlushCache();
    renderDetail();
    WF.toast('🌐 世界常数已保存——正文里的 {{常数名}} 已全局更新', 'ok');
  });

  /* ---------- 用此语言起名（语言条目词表 → 音节采样生成） ---------- */
  WF.action('wiki-lang-name', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e || e.type !== '语言') { WF.toast('请在「语言」类型的条目上使用', 'warn'); return; }
    const lex = Array.isArray(e.lexicon) ? e.lexicon : [];
    const pool = [];
    lex.forEach(function (l) {
      const w = String(l.word || '');
      for (let i = 0; i + 2 <= w.length; i += 2) pool.push(w.slice(i, i + 2));
    });
    if (!pool.length) { WF.toast('先在词表里添加几个词条——名字会从词条音节里生长出来', 'warn'); return; }
    const res = await WF.openFormModal({
      title: '🎲 用「' + e.name + '」起名',
      fields: [{ name: 'n', label: '生成数量（1-30）', type: 'number', value: 10, min: 1, max: 30 }]
    });
    if (!res) return;
    const count = Math.max(1, Math.min(30, Number(res.n) || 10));
    const names = [];
    let attempts = 0;
    while (names.length < count && attempts < 400) {
      attempts++;
      let nm = '';
      const syl = 2 + (Math.random() < 0.4 ? 1 : 0);
      for (let i = 0; i < syl; i++) nm += pool[Math.floor(Math.random() * pool.length)];
      if (names.indexOf(nm) === -1) names.push(nm);
    }
    const joined = names.join('\n');
    const act = await WF.actionDialog('🎲 「' + e.name + '」风格的名字',
      '<div class="ai-suggest-prose" data-wf-skip style="max-height:44vh;overflow:auto;white-space:pre-line;font-size:14px;line-height:1.9">' + WF.esc(joined) + '</div>' +
      '<p class="e-sub" style="margin-top:8px">音节取自本条目词表中的词条（' + pool.length + ' 个音节池）。</p>',
      [
        { label: '📋 复制全部', value: 'copy', kind: 'primary' },
        { label: '关闭', value: null, kind: 'ghost' }
      ]);
    if (act === 'copy') {
      try { await navigator.clipboard.writeText(joined); WF.toast('已复制 ' + names.length + ' 个名字', 'ok'); } catch (eC) { WF.toast('复制失败，请手动选择', 'warn'); }
    }
  });

  /* ---------- 属性 PK（双人对战雷达，学习织网/轻创集的属性 PK） ---------- */
  function buildRadarPkSvg(axes, va, vb, colorA, colorB) {
    const n = axes.length;
    const cx = 150, cy = 125, R = 92;
    const pt = function (i, frac) {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
      return [cx + Math.cos(ang) * R * frac, cy + Math.sin(ang) * R * frac];
    };
    let svg = '';
    [0.25, 0.5, 0.75, 1].forEach(function (f) {
      const pts = axes.map(function (_, i) { return pt(i, f).map(function (x) { return x.toFixed(1); }).join(','); }).join(' ');
      svg += '<polygon points="' + pts + '" fill="none" stroke="rgba(124,108,255,' + (f === 1 ? '.4' : '.15') + ')"/>';
    });
    axes.forEach(function (nm, i) {
      const p = pt(i, 1);
      svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="rgba(124,108,255,.2)"/>';
      const lp = pt(i, 1.22);
      const anchor = Math.abs(lp[0] - cx) < 14 ? 'middle' : (lp[0] > cx ? 'start' : 'end');
      svg += '<text data-wf-skip x="' + lp[0].toFixed(1) + '" y="' + (lp[1] + 4).toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" fill="currentColor" opacity=".75">' + WF.esc(nm) + '</text>';
    });
    const clip = function (v) { return Math.max(0, Math.min(100, Number(v) || 0)); };
    [[va, colorA], [vb, colorB]].forEach(function (pair) {
      const pts = pair[0].map(function (v, i) { return pt(i, clip(v) / 100).map(function (x) { return x.toFixed(1); }).join(','); }).join(' ');
      svg += '<polygon points="' + pts + '" fill="' + pair[1] + '33" stroke="' + pair[1] + '" stroke-width="2"/>';
    });
    return '<svg viewBox="0 0 300 260" width="300" height="260">' + svg + '</svg>';
  }

  WF.action('wiki-radar-pk', async function () {
    const pool = (await loadEntriesOnce()).filter(function (x) { return Array.isArray(x.stats) && x.stats.length >= 3; });
    if (pool.length < 2) { WF.toast('需要至少两个配置了能力雷达（3 维以上）的条目才能 PK', 'warn'); return; }
    const opts = pool.map(function (x) { return { value: x.id, label: typeIcon(x.type) + ' ' + x.name }; });
    const res = await WF.openFormModal({
      title: '⚔️ 属性 PK：选择两个条目',
      fields: [
        { name: 'a', label: '挑战者', type: 'select', required: true, options: opts },
        { name: 'b', label: '应战者', type: 'select', required: true, options: opts }
      ]
    });
    if (!res) return;
    if (res.a === res.b) { WF.toast('要选两个不同的条目', 'warn'); return; }
    const A = pool.find(function (x) { return x.id === res.a; });
    const B = pool.find(function (x) { return x.id === res.b; });
    const axes = A.stats.map(function (s) { return s.name; });
    const clip = function (v) { return Math.max(0, Math.min(100, Number(v) || 0)); };
    const va = A.stats.map(function (s) { return clip(s.value); });
    const vb = axes.map(function (nm) {
      const f = B.stats.find(function (s) { return s.name === nm; });
      return f ? clip(f.value) : 0;
    });
    const svg = buildRadarPkSvg(axes, va, vb, typeColor(A.type), typeColor(B.type));
    const sumA = va.reduce(function (s2, v) { return s2 + v; }, 0);
    const sumB = vb.reduce(function (s2, v) { return s2 + v; }, 0);
    const verdict = sumA === sumB ? WF.t('🤝 势均力敌！') : WF.t('🏆 {0} 综合占优', WF.esc(sumA > sumB ? A.name : B.name));
    const act = await WF.actionDialog(WF.t('⚔️ 属性 PK：{0} vs {1}', A.name, B.name),
      '<div style="display:flex;justify-content:center">' + svg + '</div>' +
      '<div style="display:flex;justify-content:space-around;font-size:13px;margin:6px 0;flex-wrap:wrap">' +
      '<span style="color:' + typeColor(A.type) + '">' + WF.t('■ {0} · 总分 {1}', WF.esc(A.name), sumA) + '</span>' +
      '<span style="color:' + typeColor(B.type) + '">' + WF.t('■ {0} · 总分 {1}', WF.esc(B.name), sumB) + '</span></div>' +
      '<p style="text-align:center;font-weight:700;margin:6px 0">' + verdict + '</p>' +
      '<p class="e-sub" style="text-align:center">应战者缺少的维度按 0 计。参战条目先在 ⋯ 菜单「能力雷达」里配好维度。</p>',
      [
        { label: '🖼️ 保存分享图', value: 'save', kind: 'primary' },
        { label: '关闭', value: null, kind: 'ghost' }
      ]);
    if (act === 'save') {
      const cv = document.createElement('canvas');
      cv.width = 760; cv.height = 720;
      const g = cv.getContext('2d');
      g.fillStyle = '#12131a'; g.fillRect(0, 0, 760, 720);
      g.textAlign = 'center';
      g.fillStyle = '#e7ecf7';
      g.font = 'bold 28px sans-serif'; g.fillText(WF.t('⚔️ 属性 PK'), 380, 52);
      g.font = '16px sans-serif'; g.fillStyle = '#b9aeff';
      g.fillText(A.name + ' vs ' + B.name, 380, 84);
      /* 雷达（与 buildRadarPkSvg 同几何） */
      const n = axes.length, cx = 380, cy = 360, R = 185;
      const pt = function (i, frac) {
        const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
        return [cx + Math.cos(ang) * R * frac, cy + Math.sin(ang) * R * frac];
      };
      g.strokeStyle = 'rgba(124,108,255,.35)';
      [0.25, 0.5, 0.75, 1].forEach(function (f) {
        g.beginPath();
        axes.forEach(function (_, i) { const p = pt(i, f); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
        g.closePath(); g.stroke();
      });
      axes.forEach(function (nm, i) {
        const p = pt(i, 1);
        g.strokeStyle = 'rgba(124,108,255,.25)';
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(p[0], p[1]); g.stroke();
        const lp = pt(i, 1.14);
        g.fillStyle = '#c9d0e4'; g.font = '15px sans-serif';
        g.textAlign = Math.abs(lp[0] - cx) < 20 ? 'center' : (lp[0] > cx ? 'left' : 'right');
        g.fillText(nm, lp[0], lp[1] + 5);
      });
      g.textAlign = 'center';
      [[va, typeColor(A.type)], [vb, typeColor(B.type)]].forEach(function (pair) {
        g.globalAlpha = .2; g.fillStyle = pair[1];
        g.beginPath();
        pair[0].forEach(function (v, i) { const p = pt(i, Math.max(0, Math.min(100, v)) / 100); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
        g.closePath(); g.fill();
        g.globalAlpha = 1; g.strokeStyle = pair[1]; g.lineWidth = 3; g.stroke(); g.lineWidth = 1;
      });
      g.font = 'bold 15px sans-serif';
      g.fillStyle = typeColor(A.type);       g.fillText(WF.t('■ {0} · 总分 {1}', A.name, sumA), 380, 596);
      g.fillStyle = typeColor(B.type);       g.fillText(WF.t('■ {0} · 总分 {1}', B.name, sumB), 380, 624);
      g.fillStyle = '#e8a53a'; g.font = 'bold 17px sans-serif';
      g.fillText(sumA === sumB ? WF.t('🤝 势均力敌！') : WF.t('🏆 {0} 综合占优', sumA > sumB ? A.name : B.name), 380, 662);
      g.fillStyle = '#8b90a5'; g.font = '12px sans-serif';
      g.fillText(WF.t('世界锻造 WorldForge · 缺失维度按 0 计'), 380, 696);
      cv.toBlob(function (blob) {
        if (blob) WF.download(WF.t('属性PK_{0}_vs_{1}.png', A.name, B.name), blob);
        WF.toast('🖼️ 分享图已保存', 'ok');
      }, 'image/png');
    }
  });

  /* ---------- 图集（对标织网的多张立绘/服设图片） ---------- */
  WF.action('wiki-gallery-add', async function () {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e) return;
    e.gallery = Array.isArray(e.gallery) ? e.gallery : [];
    if (e.gallery.length >= 9) { WF.toast('图集最多 9 张', 'warn'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;width:1px;height:1px';
    document.body.appendChild(input);
    input.onchange = async function () {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      try {
        const raw = await WF.readFileAsDataURL(file);
        const url = await WF.compressImage(raw, 900, 0.82);
        e.gallery.push(url);
        e.updatedAt = Date.now();
        await WF.db.put('entries', e);
        await WF.app.touchWorld();
        renderDetail();
        WF.toast('已加入图集（' + e.gallery.length + '/9）', 'ok');
      } catch (eG) { WF.toast('图片处理失败：' + (eG.message || '未知错误'), 'warn'); }
    };
    input.click();
  });

  WF.action('wiki-gallery-del', async function (el) {
    if (!sel) return;
    const ok = await WF.confirm('从图集删除这张图片？');
    if (!ok) return;
    const e = await WF.db.get('entries', sel);
    if (!e || !Array.isArray(e.gallery)) return;
    e.gallery.splice(Number(el.dataset.gi) || 0, 1);
    e.updatedAt = Date.now();
    await WF.db.put('entries', e);
    renderDetail();
  });

  WF.action('wiki-gallery-view', async function (el) {
    if (!sel) return;
    const e = await WF.db.get('entries', sel);
    if (!e || !Array.isArray(e.gallery)) return;
    const url = e.gallery[Number(el.dataset.gi) || 0];
    if (!url) return;
    await WF.actionDialog('🖼️ 图集大图', '<img src="' + url + '" style="max-width:100%;max-height:60vh;border-radius:8px;display:block;margin:0 auto">', [
      { label: '关闭', value: true, kind: 'primary' }
    ]);
  });

  WF.action('wiki-rel-open', function (el) {
    openEntry(el.dataset.id);
  });

  /* 跳转到标记了本条目的地图（可带标记飞行定位） */
  WF.action('wiki-open-map', function (el) {
    const entryId = el.dataset.flyEntry || null;
    var sp0 = document.querySelector('.split');
    if (sp0) sp0.classList.remove('detail-open');
    WF.app.show('map');
    setTimeout(function () { WF.actions['map-open']({ dataset: { id: el.dataset.id, flyMarker: entryId || el.dataset.flyMarker || '' } }); }, 60);
  });

  /* ---------- 供外部调用 ---------- */
  async function openEntry(id) {
    const already = (document.querySelector('main.active') || {}).id === 'view-wiki';
    if (sel !== id) lexQ = '';
    sel = id; editing = false; previewOpen = false; draftCover = undefined;
    /* O-84 已在图鉴视图：只刷新列表高亮与详情，免去整页重建 */
    if (already) { renderList(); renderDetail(); }
    else WF.app.show('wiki');
  }

  async function openByName(name) {
    const entries = await loadEntries(true);
    const hit = entries.find(function (e) { return e.name === name; }) ||
      entries.find(function (e) { return e.name.toLowerCase() === String(name).toLowerCase(); });
    if (hit) return openEntry(hit.id);
    const ok = await WF.confirm('条目「' + name + '」不存在，是否创建？');
    if (!ok) return;
    const t = WF.TYPES['其他'];
    const e = {
      id: WF.uid(), worldId: wid(), name: name, type: '其他', tags: [],
      fields: {}, cover: WF.makeCover(name, t.color, t.icon),
      body: '（待补充）', favorite: false, createdAt: Date.now(), updatedAt: Date.now()
    };
    await WF.db.put('entries', e);
    openEntry(e.id);
  }

  /* 双链点击（全局委托） */
  document.addEventListener('click', function (e) {
    const wl = e.target.closest('a.wikilink');
    if (wl) { openByName(wl.dataset.target); }
  });

  return {
    render: render,
    openEntry: openEntry,
    openByName: openByName,
    clearMapsIndex: clearMapsIndex,
    eventDate: eventDate,
    compareEventDates: compareEventDates,
    parseEventDate: parseEventDate,
    guessEventDate: guessEventDate,
    eventDateOf: eventDateOf,
    eventIndex: eventIndex,
    fieldSearchText: fieldSearchText,
    currencySearchText: currencySearchText,
    currencyHistory: currencyHistory,
    latestCurrencyValue: latestCurrencyValue,
    currencyHistoryMarkdown: currencyHistoryMarkdown,
    setSearch: function (q) {
      filter.q = String(q || '');
      listLimit = 150; savedScrollTop = 0;
      const input = document.querySelector('[data-role="wiki-search"]');
      if (input) input.value = filter.q;
    },
    get editing() { return editing; }
  };
})();
