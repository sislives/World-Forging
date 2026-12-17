/* ============ 世界锻造 · 条目类型 / 模板 / 示例世界 ============ */

/* 模块级颜色工具（autoMapImage / charCard 共享） */
function hex2rgb(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function rgb2hex(r, gg, b) { return '#' + [r, gg, b].map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); }).join(''); }
function shade(h, amt) { const rgb = hex2rgb(h); return rgb2hex(rgb[0] + amt, rgb[1] + amt, rgb[2] + amt); }
function mixWhite(h, k) { const rgb = hex2rgb(h); return rgb2hex(rgb[0] + (255 - rgb[0]) * k, rgb[1] + (255 - rgb[1]) * k, rgb[2] + (255 - rgb[2]) * k); }

/* 条目类型 */
WF.TYPES = {
  '角色': { icon: '🧑', color: '#f59e0b' },
  '地点': { icon: '🏔️', color: '#10b981' },
  '阵营': { icon: '⚔️', color: '#6366f1' },
  '物品': { icon: '💎', color: '#0ea5e9' },
  '事件': { icon: '⚡', color: '#ef4444' },
  '其他': { icon: '📌', color: '#94a3b8' },
  '货币': { icon: '🪙', color: '#b88938' },
  '自然': { icon: '🌿', color: '#3a9471' },
  '物种': { icon: '🦋', color: '#5683a6' },
  '文明': { icon: '🏛️', color: '#a45e52' },
  '社会': { icon: '⚖️', color: '#7a6b9b' },
  '信仰': { icon: '⛪', color: '#c98f3d' },
  '力量体系': { icon: '✨', color: '#8f6bd4' },
  '知识': { icon: '📚', color: '#5e8fa4' },
  '职业': { icon: '🔨', color: '#8a7a5e' },
  '语言': { icon: '🗣️', color: '#6d9b78' }
};

/* 各类型默认字段 */
WF.FIELDS = {
  '角色': [['种族', ''], ['职业', ''], ['年龄', ''], ['外貌', ''], ['性格', ''], ['身世', ''], ['喜好', ''], ['弱点', '']],
  '地点': [['所属区域', ''], ['气候', '']],
  '阵营': [['领袖', ''], ['据点', '']],
  '物品': [['持有者', ''], ['稀有度', '']],
  '事件': [['日期', '']],
  '货币': [['发行主体', ''], ['基本单位', ''], ['基准价值', ''], ['流通区域', ''], ['当前价值', '']],
  '自然': [['类别', ''], ['气候带', ''], ['分布区域', ''], ['季节变化', '']],
  '物种': [['分类层级', ''], ['栖息地', ''], ['食性', ''], ['寿命', ''], ['保护状态', '']],
  '文明': [['文明性质', ''], ['核心区域', ''], ['主要族群', ''], ['政治结构', ''], ['繁荣时期', '']],
  '社会': [['社会性质', ''], ['统治阶级', ''], ['阶层结构', ''], ['权力继承', ''], ['主要矛盾', '']],
  '信仰': [['信仰对象', ''], ['主神/教义', ''], ['信徒构成', ''], ['仪式与节日', ''], ['圣地', '']],
  '力量体系': [['力量来源', ''], ['等级划分', ''], ['修炼/获得方式', ''], ['限制与代价', ''], ['代表人物', '']],
  '知识': [['知识领域', ''], ['传承方式', ''], ['掌握者', ''], ['失传与禁忌', '']],
  '职业': [['职业定位', ''], ['技能要求', ''], ['所属组织', ''], ['社会地位', '']],
  '语言': [['语系归属', ''], ['书写系统', ''], ['音系特点', ''], ['使用范围', ''], ['借词来源', '']],
  '其他': []
};

/* 英文界面：内置类型名、字段名在别的句子里出现时也要能译（如「🧑 角色」） */
if (WF.lang !== 'zh' && window.WF_I18N && WF_I18N.en && window.WF_I18N_CORE) {
  var terms = Object.keys(WF.TYPES);
  Object.keys(WF.FIELDS).forEach(function (k) {
    WF.FIELDS[k].forEach(function (f) { terms.push(f[0]); });
  });
  /* 状态这类固定取值虽然存在数据里，但只来自界面提供的选项，在别的句子里出现时同样翻译 */
  ['草稿', '完善中', '已完成', '未设置', '计划中', '写作中', '未回收', '已回收', '主线', '支线', '未定', '周期'].forEach(function (s) { terms.push(s); });
  WF_I18N_CORE.registerTerms(terms);
  Object.keys(WF.TYPES).forEach(function (t) {
    if (!WF_I18N.en[t]) return;
    WF_I18N.en[WF.TYPES[t].icon + ' ' + t] = WF.TYPES[t].icon + ' ' + WF_I18N.en[t];
    /* 图例、统计里带数量的写法：「🧑 角色 5」 */
    WF_I18N.en[WF.TYPES[t].icon + ' ' + t + ' {0}'] = WF.TYPES[t].icon + ' ' + WF_I18N.en[t] + ' {0}';
  });
  WF_I18N_CORE.touch();
}

/* 条目模板 */
WF.TEMPLATES = [
  {
    id: 'char', label: '角色档案', type: '角色',
    body: '## 外貌\n（发色、瞳色、体型、标志性装扮……）\n\n## 性格\n（口头禅、行事风格、内心矛盾……）\n\n## 背景故事\n（出生地、重要经历、当前目标……）\n\n## 人际关系\n- 与 [[某人]] 的关系：\n\n## 能力\n- '
  },
  {
    id: 'dnd5e', label: 'D&D 5e 角色卡', type: '角色',
    body: '## 属性面板\n| 属性 | 数值 |\n| --- | --- |\n| 力量 | 10 |\n| 敏捷 | 10 |\n| 体质 | 10 |\n| 智力 | 10 |\n| 感知 | 10 |\n| 魅力 | 10 |\n\n**护甲等级 AC：** 10　**生命值 HP：** 4\n**速度：** 30尺　**先攻：** +0\n\n## 特性与专长\n- \n\n## 装备\n- \n\n## 背景与羁绊\n- '
  },
  {
    id: 'faction', label: '势力档案', type: '阵营',
    body: '## 简介\n\n## 目标与理念\n- \n\n## 组织结构\n- 领袖：\n- 核心成员：\n\n## 领地与据点\n- \n\n## 对外关系\n- 与 [[某势力]]：\n\n## 传闻'
  },
  {
    id: 'place', label: '地点档案', type: '地点',
    body: '## 概述\n\n## 地理与气候\n\n## 居民与政权\n\n## 重要场所\n- \n\n## 旅行风险\n- \n\n## 当地传闻\n- '
  },
  {
    id: 'item', label: '物品档案', type: '物品',
    body: '## 外观\n\n## 来源与历史\n\n## 能力与代价\n- 效果：\n- 代价：\n\n## 当前持有者\n- '
  },
  {
    id: 'event', label: '事件记录', type: '事件',
    body: '## 起因\n\n## 经过\n\n## 结果\n\n## 深远影响\n- '
  },
  {
    id: 'route', label: '贸易路线', type: '其他',
    body: '## 起点 → 终点\n\n## 主要商品\n- \n\n## 行程与补给\n- 单程约：\n- 补给点：\n\n## 关税与风险\n- '
  },
  {
    id: 'xiuxian', label: '修仙角色', type: '角色',
    body: '## 灵根\n（金木水火土、天灵根/伪灵根……）\n\n## 修为境界\n练气 __ 层\n\n## 功法\n- 主修：\n- 辅修：\n\n## 法宝\n- \n\n## 宗门\n\n## 性格与道心\n\n## 人际关系\n- 与 [[某人]]：'
  },
  {
    id: 'scifi-char', label: '科幻角色', type: '角色',
    body: '## 基本信息\n| 项目 | 数据 |\n| --- | --- |\n| 种族/改造 | |\n| 职业 | |\n| 阵营 | |\n| 年龄 | |\n\n## 属性\n- 力量/体质：\n- 智力/感知：\n- 科技/网络：\n\n## 装备\n- 武器：\n- 载具/义体：\n\n## 背景故事\n'
  },
  {
    id: 'cthulhu-char', label: '克苏鲁调查员', type: '角色',
    body: '## COC 属性\n| 属性 | 值 |\n| --- | --- |\n| STR | |\n| CON | |\n| SIZ | |\n| DEX | |\n| APP | |\n| INT | |\n| POW | |\n| EDU | |\n\n**SAN：** 99　**HP：** \n**职业：** \n**教育：** \n\n## 背景描述\n\n## 重要之人与场所\n- \n\n## 荒诞特质（狂躁）\n- '
  },
  {
    id: 'faction-adv', label: '势力详设', type: '阵营',
    body: '## 概述\n\n## 意识形态\n\n## 领导层\n| 职位 | 人名 |\n| --- | --- |\n\n## 军事力量\n| 兵种 | 数量 |\n| --- | --- |\n\n## 经济与资源\n\n## 外交关系\n| 势力 | 关系 |\n| --- | --- |\n\n## 内部矛盾\n\n## 历史大事件\n- '
  },
  {
    id: 'place-adv', label: '地点详设', type: '地点',
    body: '## 基本信息\n| 项目 | 详情 |\n| --- | --- |\n| 人口 | |\n| 政体 | |\n| 气候 | |\n| 主要出口 | |\n\n## 地图标记\n- \n\n## 区块描述\n### 上城区\n### 市集\n### 下城区\n\n## 当地NPC\n- '
  },
  {
    id: 'event-adv', label: '事件详录', type: '事件',
    body: '## 事件概述\n\n## 时间线\n- 起点：\n- 发展：\n- 高潮：\n- 结局：\n\n## 涉及人物\n- \n\n## 后果与影响\n- \n\n## 伏笔与钩子\n- '
  },
  {
    id: 'quest', label: '任务/章节大纲', type: '其他',
    body: '## 任务名称\n\n## 前置条件\n- \n\n## 目标\n1. \n2. \n\n## 遭遇/场景\n- \n\n## 奖励\n- \n\n## 后续影响\n- '
  },
  {
    id: 'xiuxian-sect', label: '修仙宗门', type: '阵营',
    body: '## 宗门简介\n\n## 立场\n（正道/魔道/中立）\n\n## 宗主与长老\n- \n\n## 镇宗功法\n- \n\n## 山门与领地\n- \n\n## 与他宗关系\n- '
  },
  {
    id: 'species', label: '物种图鉴', type: '物种',
    body: '## 分类与识别\n- 界/门/纲/目/科/属/种：\n- 外形与辨识特征：\n\n## 生理与生态\n- 寿命与繁殖：\n- 食性与天敌：\n- 栖息地与分布：\n- 季节迁徙：\n\n## 行为与文化\n- 社会结构：\n- 能力与适应：\n- 与其他物种/文明的关系：\n\n## 亚种与保护\n- 亚种：\n- 威胁与保护状态：'
  },
  {
    id: 'currency', label: '货币与价值沿革', type: '货币',
    body: '## 发行与流通\n- 发行主体：[[势力或文明]]\n- 流通区域：[[地点]]\n- 发行原因与信用基础：\n\n## 面额与单位\n| 面额 | 单位名称 | 材质/形式 | 换算关系 |\n| --- | --- | --- | --- |\n| 1 | | | |\n\n## 经济影响\n- 稀缺性与储备：\n- 通胀/贬值/币制改革：\n- 对贸易与阶层的影响：'
  },
  {
    id: 'nature', label: '自然与生态档案', type: '自然',
    body: '## 地貌与地质\n- 成因：\n- 海拔/水文：\n\n## 气候与季节\n- 温度与降水：\n- 季节规律：\n- 极端事件：[[事件]]\n\n## 自然风貌与分布\n- 群系/生物群落：\n- 分布区域：[[地点]]\n- 资源与生态服务：\n\n## 生态变化\n- 自然演替：\n- 人类活动影响：\n- 关联物种：[[物种]]',
    fields: [['主要地貌', ''], ['水文特征', ''], ['生态状态', '']]
  },
  {
    id: 'civilization', label: '文明档案', type: '文明',
    body: '## 文明概览\n- 文明性质/发展阶段：\n- 核心区域：[[地点]]\n- 主要族群：[[物种]]\n\n## 政治与统治\n- 政治结构：\n- 统治阶级与合法性：\n- 权力交接：\n\n## 社会与文化\n- 语言/信仰/知识：\n- 职业与力量体系：\n- 经济基础与货币：[[货币]]\n\n## 历史沿革\n- 兴起：\n- 转折事件：[[事件]]\n- 当代矛盾与前景：',
    fields: [['发展阶段', ''], ['技术水平', ''], ['主导信仰', '']]
  },
  {
    id: 'society', label: '社会结构与统治阶级', type: '社会',
    body: '## 社会性质\n- 社会形态：\n- 生产与财产关系：\n- 法律/习俗：\n\n## 阶层结构\n| 阶层 | 权利与义务 | 财富/资源来源 | 流动渠道 |\n| --- | --- | --- | --- |\n| 统治阶级 | | | |\n| | | | |\n\n## 权力结构\n- 统治阶级：\n- 统治机构：\n- 权力继承/制衡：\n- 被统治群体：\n\n## 社会矛盾与变迁\n- 核心矛盾：\n- 改革/革命/事件：[[事件]]\n- 对相邻文明的影响：[[文明]]',
    fields: [['统治阶级', ''], ['社会性质', ''], ['阶层数量', '']]
  },
  {
    id: 'magic', label: '魔法/力量体系', type: '力量体系',
    body: '## 力量的来源\n\n## 等级与阶段\n- \n\n## 修炼/获得方式\n- \n\n## 限制与代价\n- \n\n## 与社会的关系\n- \n\n## 著名体系持有者\n- '
  },
  {
    id: 'deity', label: '神祇/信仰', type: '信仰',
    body: '## 神名与尊号\n\n## 神职与领域\n- \n\n## 教义与戒律\n- \n\n## 圣所与祭仪\n- \n\n## 神职人员与信徒\n- \n\n## 显圣与神迹\n- \n\n## 与其他神祇的关系\n- '
  },
  {
    id: 'worldbible', label: '世界背景总纲', type: '其他',
    body: '## 世界概述\n\n## 时代与纪元\n- \n\n## 地理格局\n- \n\n## 种族与文明\n- \n\n## 力量体系\n- \n\n## 核心冲突\n- \n\n## 关键历史事件\n- '
  },
  {
    id: 'continent', label: '大陆/区域志', type: '地点',
    body: '## 概述\n\n## 地形与气候\n- \n\n## 国家与势力\n- \n\n## 重要地点\n- \n\n## 物产与经济\n- \n\n## 传说与禁忌\n- '
  },
  {
    id: 'order', label: '军团/骑士团', type: '阵营',
    body: '## 成立背景\n\n## 编制与 ranks\n- \n\n## 徽记与誓言\n- \n\n## 装备与战法\n- \n\n## 驻地与据点\n- \n\n## 著名战绩\n- '
  },
  {
    id: 'cuisine', label: '饮食文化', type: '其他',
    body: '## 主食与食材\n- \n\n## 代表菜肴\n- \n\n## 饮食礼仪\n- \n\n## 特色饮品\n- \n\n## 节令食俗\n- '
  },
  {
    id: 'language', label: '语言/文字', type: '语言',
    body: '## 语系与使用范围\n- \n\n## 书写系统\n- \n\n## 音系特点\n- \n\n## 常用词汇\n- \n\n## 俗语与谚语\n- \n\n## 历史演变\n- '
  },
  {
    id: 'oath', label: '誓言/誓约', type: '其他',
    body: '## 誓言全文\n> （原文，可放进仪式对白）\n\n## 立誓者与见证\n- \n\n## 立誓场合\n- \n\n## 违誓的代价\n- \n\n## 与剧情的关联\n- '
  },
  {
    id: 'treaty', label: '条约/盟约', type: '其他',
    body: '## 缔约各方\n- [[ ]]（阵营）\n\n## 签署时间与地点\n- \n\n## 核心条款\n1. \n2. \n3. \n\n## 隐藏条款 / 附加密约\n- \n\n## 履行状况与裂痕\n- '
  },
  {
    id: 'familyline', label: '家族世系', type: '社会',
    body: '## 家族概述\n\n## 世系表\n- 第一代：[[ ]] ── [[ ]]\n- 第二代：\n- 第三代：\n\n## 家训与传承之物\n- \n\n## 家族秘辛\n- \n\n## 与其他势力的姻亲/仇怨\n- '
  },
  {
    id: 'relic', label: '宝物传说', type: '物品',
    body: '## 宝物描述\n\n## 来历与流转\n- 始于：\n- 经手：\n- 现在何处：\n\n## 传说能力\n- \n\n## 诅咒 / 代价\n- \n\n## 寻宝线索\n- '
  }
];

/* 只翻译应用内置的类型 / 字段名；用户自定义名称即使命中词库也保持原文。 */
(function () {
  const types = new Set(Object.keys(WF.TYPES));
  const fields = Object.create(null);
  Object.keys(WF.FIELDS).forEach(function (type) {
    fields[type] = new Set(WF.FIELDS[type].map(function (f) { return f[0]; }));
  });
  WF.TEMPLATES.forEach(function (template) {
    (template.fields || []).forEach(function (f) { fields[template.type].add(f[0]); });
  });
  WF.typeLabel = function (type) { return types.has(type) ? WF.t(type) : type; };
  WF.fieldLabel = function (type, key) { return fields[type] && fields[type].has(key) ? WF.t(key) : key; };
})();

/* 英文界面：模板的标签与正文换成英文（模板 id、条目类型不变） */
(function () {
  if (WF.lang === 'zh') return;
  var content = window.WF_I18N && WF_I18N.en && WF_I18N.en['@content'];
  var en = content && content.templates;
  if (!en) return;
  WF.TEMPLATES.forEach(function (t) {
    var e = en[t.id];
    if (!e) return;
    t.label = e.label;
    t.body = e.body;
  });
})();

/* 生成条目封面图（canvas → dataURL） */
WF.makeCover = function (title, color, icon) {
  const c = document.createElement('canvas');
  c.width = 480; c.height = 280;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 480, 280);
  grad.addColorStop(0, color || '#7c6cff');
  grad.addColorStop(1, '#141a2b');
  g.fillStyle = grad;
  g.fillRect(0, 0, 480, 280);
  /* 装饰圆 */
  g.globalAlpha = 0.12;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.arc(60 + i * 95, 40 + (i % 2) * 190, 46, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  g.font = '92px "Segoe UI Emoji","Microsoft YaHei"';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(icon || '📌', 240, 120);
  /* 标题条 */
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.fillRect(0, 210, 480, 70);
  g.fillStyle = '#ffffff';
  g.font = 'bold 30px "Microsoft YaHei","Segoe UI"';
  g.fillText(String(title || '').slice(0, 14), 240, 246);
  return c.toDataURL('image/jpeg', 0.88);
};

/* 生成示例世界地图（canvas 手绘风）
   外层：高清档失败（内存不足等）自动降级 3200×2000 重试一次 */

/* 同步兜底：Worker 不可用时在主线程生成（会短暂阻塞 UI） */
function mapCanvasFactory() {
  return function (w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
}
function encodeMapOut(out) {
  return { image: out.canvas.toDataURL('image/jpeg', 0.84), w: out.w, h: out.h, markers: out.markers, diag: out.diag, terrain: out.terrain, visualStyle: out.visualStyle };
}
WF.autoMapImage = function (mapName, locations, style, seed, factions, visualStyle) {
  try {
    return encodeMapOut(WFMapGen.generate(mapName, locations, style, seed, factions, false, { createCanvas: mapCanvasFactory(), lang: WF.lang }, visualStyle));
  } catch (err) {
    console.warn('高清档地图生成失败，降级 3200×2000 重试:', err);
    return encodeMapOut(WFMapGen.generate(mapName, locations, style, seed, factions, true, { createCanvas: mapCanvasFactory(), lang: WF.lang }, visualStyle));
  }
};

/* 仅用 Worker：桌面失败后仅重试一次低分辨率 Worker；绝不自动阻塞主线程。
   返回 Promise<{image, w, h, markers, diag}>，数据形状与 WF.autoMapImage 完全一致。 */
WF.autoMapImageSmart = function (mapName, locations, style, seed, factions, onProgress, visualStyle) {
  /* 先结算旧任务，再重置新任务的取消标志；只 terminate 会让旧 Promise 永久 pending。 */
  var previous = WF.autoMapImageSmart._active;
  if (previous) previous.abort(false);
  WF._mapGenCancelFlag = false;
  return new Promise(function (resolve) {
    var settled = false, wk = null, watchdog = null, retried = false;
    var t0 = Date.now(), lastMsg = t0;
    WF._mapGenError = null;
    var IS_MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    var task = { abort: abort };
    WF.autoMapImageSmart._active = task;
    WF._mapGenAbort = abort;

    function releaseWorker() {
      if (wk) {
        wk.onmessage = wk.onerror = wk.onmessageerror = null;
        try { wk.terminate(); } catch (e) { /* 忽略 */ }
        if (WF._mapGenWk === wk) WF._mapGenWk = null;
        wk = null;
      }
    }
    function cleanup() {
      if (watchdog !== null) { clearInterval(watchdog); watchdog = null; }
      releaseWorker();
      if (WF.autoMapImageSmart._active === task) WF.autoMapImageSmart._active = null;
      if (WF._mapGenAbort === abort) WF._mapGenAbort = null;
    }
    /* Every terminal path settles once and releases callbacks, Worker and watchdog. */
    function settle(out, why) {
      if (settled) return;
      if (WF.autoMapImageSmart._active === task && WF._mapGenCancelFlag) { out = null; why = null; }
      settled = true;
      cleanup();
      if (why) { WF._mapGenError = String(why); console.warn('Worker 地图生成不可用:', why); }
      resolve(out);
    }
    function abort(userCancelled) {
      if (settled) return;
      /* 自动替换任务不算用户取消；旧 abort 引用也不能修改新任务的标志。 */
      if (userCancelled !== false && WF.autoMapImageSmart._active === task) WF._mapGenCancelFlag = true;
      settle(null, null, false);
    }
    function fail(why) {
      if (settled) return;
      if (WF._mapGenCancelFlag) { abort(); return; }
      if (!IS_MOBILE && !retried && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && Date.now() - t0 < 300000) {
        retried = true; releaseWorker();
        if (onProgress) { try { onProgress(0, '正在以较低分辨率重试…'); } catch (e) { /* ignore */ } }
        start(true); return;
      }
      settle(null, why || 'Worker 生成失败');
    }
    function start(reduced) {
      try {
      wk = new Worker(WF.workerUrl('js/mapgen-worker.js'));
      WF._mapGenWk = wk;
      var currentWorker = wk;
      wk.onmessage = function (ev) {
        if (settled || wk !== currentWorker) return;
        if (WF._mapGenCancelFlag) { abort(); return; }
        var d = ev.data || {};
        if (d.type === 'progress') {
          lastMsg = Date.now();
          if (onProgress) { try { onProgress(d.p, d.msg); } catch (e) { /* 忽略 */ } }
          return;
        }
        if (d.type === 'done') settle(d.out, null, false);
        else if (d.type === 'error') fail(d.message);
      };
      wk.onerror = function (e) { if (wk === currentWorker) fail(e && e.message); };
      wk.onmessageerror = function () { if (wk === currentWorker) fail('Worker 消息读取失败'); };
      wk.postMessage({ payload: { mapName: mapName, locations: locations, style: style, seed: seed, factions: factions, visualStyle: visualStyle, res2: reduced, lang: WF.lang } });
      } catch (e) { fail(String(e && e.message || e)); }
    }
    if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      settle(null, '当前浏览器不支持 Worker 或 OffscreenCanvas，请升级浏览器后重试'); return;
    }
    /* A desktop retry shares the original total deadline, never restarts it. */
    watchdog = setInterval(function () {
      if (settled) return;
      if (WF._mapGenCancelFlag) { abort(); return; }
      var now = Date.now();
      if (now - t0 >= (IS_MOBILE ? 150000 : 300000) || now - lastMsg >= 90000) {
        settle(null, '地图生成超时，请重试');
      }
    }, 1000);
    start(false);
  });
};


WF.aiImage = (function () {

  async function getConfig() {
    return (await WF.db.metaGet('aiImageConfig')) || {};
  }
  async function saveConfig(cfg) {
    await WF.db.metaSet('aiImageConfig', cfg);
  }

  /* ---------- 提示词构建 ---------- */
  function buildPrompt(parsed, en) {
    const base = 'masterpiece, best quality, highly detailed, 1girl, solo, portrait, upper body';
    const style = 'anime, cel shading, pastel background, soft lighting';
    const parts = [base, style];
    if (en.hairColor && en.hairLen) parts.push(en.hairColor + ' ' + en.hairLen);
    else if (en.hairColor) parts.push(en.hairColor + ' hair');
    else if (en.hairLen) parts.push(en.hairLen);
    if (en.eyes) parts.push(en.eyes);
    if (en.cloth) parts.push(en.cloth);
    if (en.catEars) parts.push(en.catEars);
    if (en.glasses) parts.push(en.glasses);
    if (en.ahoge) parts.push(en.ahoge);
    if (en.expr) parts.push(en.expr);
    parts.push('sharp focus, looking at viewer, beautiful face');
    return parts.join(', ');
  }
  function buildNegative() {
    return 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, 3d, realistic, photorealistic';
  }

  /* ---------- SD-WebUI 通道 ---------- */
  async function callSdWebUi(cfg, prompt, negative, signal) {
    var base = cfg.baseUrl.replace(/\/+$/, '');
    /* baseUrl 可直接给到 http://host:7860，也可给到 …/sdapi/v1（避免重复拼接） */
    var url = /sdapi\/v1$/.test(base) ? base + '/txt2img' : base + '/sdapi/v1/txt2img';
    var payload = {
      prompt: prompt,
      negative_prompt: negative,
      width: cfg.width || 640,
      height: cfg.height || 640,
      steps: Math.min(Number(cfg.steps) || 20, 60),
      cfg_scale: Number(cfg.cfg_scale) || 7,
      sampler_name: cfg.sampler_name || 'DPM++ 2M',
      seed: -1
    };
    var opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal };
    if (cfg.token) opts.headers['Authorization'] = 'Bearer ' + cfg.token;
    opts.body = JSON.stringify(payload);
    var resp = await fetch(url, opts);
    if (!resp.ok) throw new Error('SD API ' + resp.status + ': ' + (await resp.text()).slice(0, 200));
    var data = await resp.json();
    var img = data.images && data.images[0];
    if (!img) throw new Error('SD returned no images');
    return 'data:image/png;base64,' + img;
  }

  /* ---------- OpenAI 兼容通道 ---------- */
  async function callOpenAi(cfg, prompt, signal) {
    var base = (cfg.baseUrl.replace(/\/+$/, '') || 'https://api.openai.com');
    var url = base + '/v1/images/generations';
    var payload = { model: cfg.model || 'dall-e-3', prompt: prompt, n: 1, size: '1024x1024' };
    var opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal };
    if (cfg.token) opts.headers['Authorization'] = 'Bearer ' + cfg.token;
    else if (cfg.apiKey) opts.headers['api-key'] = cfg.apiKey;
    opts.body = JSON.stringify(payload);
    var resp = await fetch(url, opts);
    if (!resp.ok) throw new Error('OpenAI API ' + resp.status + ': ' + (await resp.text()).slice(0, 200));
    var data = await resp.json();
    var item = data.data && data.data[0];
    if (!item) throw new Error('No image returned');
    if (item.url) return item.url;
    if (item.b64_json) return 'data:image/png;base64,' + item.b64_json;
    throw new Error('Unsupported response format');
  }

  /* ---------- 统一入口 ---------- */
  async function generate(entry, onProgress) {
    var cfg = await getConfig();
    if (!cfg || !cfg.baseUrl) throw new Error('未配置 AI 绘图接口。请先点击「配置 API」填写地址与 Key。');
    var parsed = WF.charCard && WF.charCard.lastParsed || null;
    var en = parsed && parsed.en || {};
    var prompt = cfg.customPrompt ? cfg.customPrompt : buildPrompt(parsed || {}, en);
    if (onProgress) onProgress('正在生成人设…');
    var isSd = /sdapi\/v1|:7860/.test(cfg.baseUrl);
    var url;
    try {
      url = isSd ? await callSdWebUi(cfg, prompt, buildNegative()) : await callOpenAi(cfg, prompt);
    } catch (e) { throw new Error('AI 绘图失败：' + e.message); }
    return { url: url, prompt: prompt, backend: isSd ? 'sd-webui' : 'openai' };
  }

  /* 直接用自定义提示词生成（地图等场景） */
  async function generateRaw(prompt, onProgress, options) {
    /* Existing (prompt, callback) calls work; (prompt, {signal, deadline}) is also accepted.
       deadline is an absolute timestamp in milliseconds; default bound is three minutes. */
    if (onProgress && typeof onProgress === 'object') { options = onProgress; onProgress = null; }
    options = options || {};
    var controller = new AbortController(), timer = null, rejectAbort;
    var stop = new Promise(function (_, reject) { rejectAbort = reject; });
    function abort() {
      controller.abort();
      var err = new Error(WF.t('已取消')); err.name = 'AbortError'; rejectAbort(err);
    }
    var signal = options.signal;
    if (signal) signal.addEventListener('abort', abort, { once: true });
    var deadline = Number.isFinite(options.deadline) ? options.deadline : Date.now() + 180000;
    timer = setTimeout(function () {
      controller.abort();
      var err = new Error(WF.t('AI 地图请求超时，请重试')); err.name = 'TimeoutError'; rejectAbort(err);
    }, Math.max(0, deadline - Date.now()));
    if ((signal && signal.aborted) || deadline <= Date.now()) {
      if (signal && signal.aborted) abort();
      else { controller.abort(); var expired = new Error(WF.t('AI 地图请求超时，请重试')); expired.name = 'TimeoutError'; rejectAbort(expired); }
    }
    try {
      return await Promise.race([stop, (async function () {
        if (controller.signal.aborted) return await stop;
        var cfg = await getConfig();
        if (controller.signal.aborted) return await stop;
        if (!cfg || !cfg.baseUrl) throw new Error('未配置 AI 绘图接口。请先在条目详情的「⚙」或此处配置 API 地址与 Key。');
        if (onProgress) onProgress('正在生成…');
        var isSd = /sdapi\/v1|:7860/.test(cfg.baseUrl);
        var url = isSd ? await callSdWebUi(cfg, prompt, buildNegative(), controller.signal) : await callOpenAi(cfg, prompt, controller.signal);
        return { url: url, prompt: prompt, backend: isSd ? 'sd-webui' : 'openai' };
      })()]);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }

  return { getConfig: getConfig, saveConfig: saveConfig, generate: generate, generateRaw: generateRaw, buildPrompt: buildPrompt, buildNegative: buildNegative };
})();

/* ============ 二次元人设卡（恢复） ============ */
WF.charCard = function (entry) {
  const W = 640, H = 250;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');

  function hex2rgb(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function rgb2hex(r, gg, b) { return '#' + [r, gg, b].map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); }).join(''); }
  function shade(h, amt) { const rgb = hex2rgb(h); return rgb2hex(rgb[0] + amt, rgb[1] + amt, rgb[2] + amt); }
  function mixWhite(h, k) { const rgb = hex2rgb(h); return rgb2hex(rgb[0] + (255 - rgb[0]) * k, rgb[1] + (255 - rgb[1]) * k, rgb[2] + (255 - rgb[2]) * k); }
  function ell(x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); }
  function star(x, y, r, col, rot) {
    g.save(); g.translate(x, y); g.rotate(rot || 0); g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, -r); g.quadraticCurveTo(0, 0, r, 0); g.quadraticCurveTo(0, 0, 0, r);
    g.quadraticCurveTo(0, 0, -r, 0); g.quadraticCurveTo(0, 0, 0, -r);
    g.fill(); g.restore();
  }
  function petal(x, y, r, col, rot) {
    g.save(); g.translate(x, y); g.rotate(rot || 0); g.fillStyle = col;
    g.beginPath(); g.ellipse(0, 0, r, r * 0.62, 0, 0, 7); g.fill();
    g.restore();
  }
  function heart(x, y, s, col) {
    g.save(); g.translate(x, y); g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, s * 0.35);
    g.bezierCurveTo(-s, -s * 0.35, -s * 0.5, -s, 0, -s * 0.35);
    g.bezierCurveTo(s * 0.5, -s, s, -s * 0.35, 0, s * 0.35);
    g.fill(); g.restore();
  }

  let seed = 0;
  const nm = String(entry.name || '');
  for (let i = 0; i < nm.length; i++) { seed ^= nm.charCodeAt(i); seed = Math.imul(seed, 16777619); }
  seed >>>= 0;
  function rand() { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }

  const t = WF.TYPES[entry.type] || WF.TYPES['其他'];
  const accent = t.color || '#7c6cff';

  const EN_COLOR = { '银白': 'silver', '雪白': 'white', '乌黑': 'black', '黑': 'black', '金': 'blonde', '红': 'red', '赤': 'red', '蓝': 'blue', '紫': 'purple', '棕': 'brown', '褐': 'brown', '灰': 'gray', '绿': 'green', '白': 'white' };
  const EN_LEN = { long: 'long hair', short: 'short hair', twin: 'twin tails', pony: 'ponytail' };
  const EN_CLOTH = { '裙': 'dress', '袍': 'robe', '衣': 'clothes', '甲': 'armor', '装': 'outfit', '披风': 'cape', '斗篷': 'cloak', '衫': 'shirt' };
  const EN_EYE = { '冰蓝': 'ice-blue eyes', '金': 'golden eyes', '蓝': 'blue eyes', '红': 'red eyes', '紫': 'purple eyes', '绿': 'green eyes', '银': 'silver eyes', '黑': 'black eyes' };

  function parseTraits(en) {
    const text = [en.body || ''].concat(Object.values(en.fields || {})).join(' ');
    const tr = { hairColor: null, hairLen: null, hood: false, clothColor: null, eyeColor: null, gender: null,
      catEars: false, glasses: false, ahoge: rand() < 0.35, expr: 'neutral', matched: [] };
    const findEarliest = function (pairs) {
      let best = null, bestPos = 1e9;
      pairs.forEach(function (pair) {
        const m = text.match(new RegExp(pair[0]));
        if (m && m.index < bestPos) { bestPos = m.index; best = pair[1]; }
      });
      return best;
    };
    tr.hairColor = findEarliest([
      ['银白色?(长发|马尾)', '#e6e9f2'], ['雪白', '#f0f3fa'], ['银白色?短发', '#e6e9f2'],
      ['白色?(长发|马尾)', '#f2f2f8'], ['白色?短发', '#f2f2f8'], ['乌黑', '#232733'],
      ['金色?(长发|马尾)', '#f0c05a'], ['金色?短发', '#f0c05a'], ['黑长直', '#2a2e3c'], ['黑色?长发', '#2a2e3c'], ['黑色?短发', '#2a2e3c'], ['黑发', '#2a2e3c'],
      ['黑色?(双)?马尾', '#2a2e3c'], ['银白色?(双)?马尾', '#e6e9f2'], ['蓝色?(双)?马尾', '#6aa8e8'], ['金色?(双)?马尾', '#f0c05a'],
      ['红(色)?(长发|马尾)', '#e06a6a'], ['赤(色)?长发', '#d05a4a'], ['蓝(色)?长发', '#6aa8e8'], ['紫(色)?(长发|马尾)', '#b48ae0'],
      ['棕(色)?长发', '#a8764a'], ['褐(色)?长发', '#96684a'], ['灰(色)?长发', '#aab2c4'], ['绿(色)?长发', '#58b890'],
      ['红(色)?短发', '#e06a6a'], ['蓝(色)?短发', '#6aa8e8'], ['紫(色)?短发', '#b48ae0'], ['棕(色)?短发', '#a8764a'],
      ['白发', '#f2f2f8'], ['金发', '#f0c05a'], ['银发', '#e6e9f2'], ['蓝发', '#6aa8e8'], ['红发', '#e06a6a'], ['紫发', '#b48ae0']
    ]);
    if (/(长头发|长发|及腰|过肩)/.test(text)) tr.hairLen = 'long';
    else if (/(短头发|短发)/.test(text)) tr.hairLen = 'short';
    else if (/(双马尾)/.test(text)) tr.hairLen = 'twin';
    else if (/(高马尾|马尾)/.test(text)) tr.hairLen = 'pony';
    if (/(兜帽|连帽|斗篷)/.test(text)) { tr.hood = true; }
    if (/(猫耳|猫娘|兽耳)/.test(text)) { tr.catEars = true; }
    if (/(眼镜)/.test(text)) { tr.glasses = true; }
    if (/(呆毛)/.test(text)) { tr.ahoge = true; }
    if (/(冷酷|冰山|外冷|冷漠|无表情|高冷)/.test(text)) tr.expr = 'cool';
    else if (/(微笑|爱笑|温柔|笑容|可爱)/.test(text)) tr.expr = 'smile';
    tr.clothColor = findEarliest([
      ['白色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#f4f6fb'], ['黑色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#3a4152'],
      ['红色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#f08a8a'], ['绯红色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#f08a8a'],
      ['蓝色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#8ab4e8'], ['青色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#7ad0cc'],
      ['紫色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#b49ae0'], ['金色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#f2cc7a'],
      ['银色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#d8dfea'], ['灰色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#b8c0d0'],
      ['绿色?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)', '#8ad0aa']
    ]);
    const clothKw = text.match(/(白|黑|红|绯|蓝|青|紫|金|银|灰|绿)(色)?(连)?(裙|袍|衣|甲|装|披风|斗篷|衫)/);
    tr.clothType = clothKw ? clothKw[4] : null;
    tr.eyeColor = findEarliest([
      ['冰蓝(色)?(瞳|眸|眼睛)', '#8ad0f0'], ['金(色)?(瞳|眸|眼睛)', '#f2c05a'], ['蓝(色)?(瞳|眸|眼睛)', '#6aa8e8'],
      ['红(色)?(瞳|眸|眼睛)', '#f08a8a'], ['紫(色)?(瞳|眸|眼睛)', '#b48ae0'], ['绿(色)?(瞳|眸|眼睛)', '#58b890'],
      ['银(色)?(瞳|眸|眼睛)', '#d8dfea'], ['黑(色)?(瞳|眸|眼睛)', '#3a4152']
    ]);
    if (en.fields && String(en.fields['性别'] || '').trim()) tr.gender = String(en.fields['性别']).trim();
    else {
      const fg = findEarliest([['少女', '女'], ['女子', '女'], ['女孩', '女'], ['女人', '女'], ['她', '女']]);
      const mg = findEarliest([['少年', '男'], ['男子', '男'], ['男孩', '男'], ['男人', '男'], ['他', '男']]);
      if (fg != null && (mg == null || fg <= mg)) tr.gender = '女';
      else if (mg != null) tr.gender = '男';
    }
    const hairKw = text.match(/(银白|雪白|乌黑|黑|金|红|赤|蓝|紫|棕|褐|灰|绿|白)(色)?(长|短)?(发|头发|双马尾|马尾)/);
    if (hairKw) tr.matched.push(hairKw[0]);
    if (tr.hairLen === 'twin' && !tr.matched.some(function (x) { return x.includes('马尾'); })) tr.matched.push('双马尾');
    else if (tr.hairLen === 'pony' && !tr.matched.some(function (x) { return x.includes('马尾'); })) tr.matched.push('马尾');
    if (tr.hood) tr.matched.push('兜帽');
    if (tr.catEars) tr.matched.push('猫耳');
    if (tr.glasses) tr.matched.push('眼镜');
    if (tr.ahoge) tr.matched.push('呆毛');
    if (clothKw) {
      let cw = clothKw[0];
      const tail = text.substr(clothKw.index + clothKw[0].length, 1);
      if (cw.endsWith('连裙')) cw = cw.replace('连裙', '连衣裙');
      else if (cw.endsWith('连衣') && tail === '裙') cw += tail;
      tr.matched.push(cw);
    }
    const eyeKw = text.match(/(冰蓝|金|蓝|红|紫|绿|银|黑)(色)?(瞳|眸|眼睛)/);
    if (eyeKw) tr.matched.push(eyeKw[0]);
    if (tr.expr === 'cool') tr.matched.push('冷');
    if (tr.expr === 'smile') tr.matched.push('笑');
    tr.matched = [...new Set(tr.matched)];
    tr.en = {};
    if (hairKw) tr.en.hairColor = EN_COLOR[hairKw[1]] || '';
    if (tr.hairLen) tr.en.hairLen = EN_LEN[tr.hairLen] || '';
    if (clothKw) tr.en.cloth = ((EN_COLOR[clothKw[1]] || '') + ' ' + (EN_CLOTH[clothKw[4]] || '')).trim();
    if (eyeKw) tr.en.eyes = EN_EYE[eyeKw[1]] || '';
    if (tr.catEars) tr.en.catEars = 'cat ears, animal ear flaps';
    if (tr.glasses) tr.en.glasses = 'glasses';
    if (tr.ahoge) tr.en.ahoge = 'ahoge';
    if (tr.expr === 'cool') tr.en.expr = 'expressionless, cool';
    if (tr.expr === 'smile') tr.en.expr = 'smile';
    tr.en.gender = (en.fields && String(en.fields['性别'] || '') === '男') ? '1boy' : (String(en.fields['性别'] || '') === '女' ? '1girl' : '');
    return tr;
  }
  const tr = parseTraits(entry);
  WF.charCard.lastTraits = tr.matched;
  WF.charCard.lastParsed = tr;
  const female = tr.gender !== '男';

  /* ---------- 粉彩明亮背景 ---------- */
  const theme = female
    ? { bg1: '#ffeef6', bg2: '#e8f0ff', deco1: '#ffd3e8', deco2: '#d8e6ff', petal: '#ffc9e0', star: '#ffe9a8', panel: 'rgba(255,255,255,.92)', txt: '#3a4152' }
    : { bg1: '#e8f2ff', bg2: '#f0eaff', deco1: '#d0e6ff', deco2: '#e6dcff', petal: '#a8d4ff', star: '#ffd88a', panel: 'rgba(255,255,255,.92)', txt: '#3a4152' };
  const bgg = g.createLinearGradient(0, 0, W, H);
  bgg.addColorStop(0, theme.bg1); bgg.addColorStop(1, theme.bg2);
  g.fillStyle = bgg; g.fillRect(0, 0, W, H);
  [[80, 60, 46], [230, 40, 30], [40, 190, 34], [270, 200, 40], [560, 40, 34], [600, 200, 30]].forEach(function (circ, i) {
    g.fillStyle = i % 2 ? theme.deco1 : theme.deco2; g.globalAlpha = 0.55;
    g.beginPath(); g.arc(circ[0], circ[1], circ[2], 0, 7); g.fill();
  });
  g.globalAlpha = 1;
  [[300, 30, 7, 0.4], [350, 90, 6, -0.8], [520, 60, 7, 0.9], [590, 130, 6, -0.5], [420, 34, 6, 1.2], [70, 120, 6, -1]].forEach(function (pp) {
    petal(pp[0], pp[1], pp[2], theme.petal, pp[3]);
  });
  [[330, 150, 5], [505, 105, 6], [60, 60, 5], [250, 118, 4]].forEach(function (ss, i) {
    star(ss[0], ss[1], ss[2], theme.star, i * 0.6);
  });
  if (female) { heart(282, 42, 7, '#ffb8d8'); heart(310, 66, 5, '#ffd3e8'); }

  const fk = Object.keys(entry.fields || {}).filter(function (k) { return String(entry.fields[k] == null ? '' : entry.fields[k]).trim() !== '' && k !== '性别'; }).slice(0, 4);

  if (entry.type === '角色') {
    const skinTones = ['#ffe9d6', '#fcdcc0', '#f5cba4', '#eab892'];
    const skin = skinTones[Math.floor(rand() * skinTones.length)];
    const skinSh = shade(skin, -26);
    const hair = tr.hairColor || ['#7c6cff', '#f0a5c8', '#5fa8d3', '#58b890', '#f0c05a', '#e06a6a'][Math.floor(rand() * 6)];
    const cloth = tr.clothColor || ['#a8c8f0', '#f0b8d0', '#b0e0d0', '#c0b0ea'][Math.floor(rand() * 4)];
    const hairHi = mixWhite(hair, 0.55), hairSh = shade(hair, -34);
    let style = Math.floor(rand() * 3);
    if (tr.hood) style = 3;
    else if (tr.hairLen === 'long') style = 1;
    else if (tr.hairLen === 'pony' || tr.hairLen === 'twin') style = 2;
    else if (tr.hairLen === 'short') style = 0;

    const hx = 152;
    const hy = 64;
    const chinY = hy + 46;
    const neckY = chinY + 10;
    const shoulderY = neckY + 16;
    const sw = female ? 108 : 122;
    const isDress = tr.clothType === '裙' || tr.clothType === '连';
    const clothSh = shade(cloth, -26);

    const FACE = {
      oval:   { W2: 40, cheekY: 34, chinW: 14, chinH: 48 },
      sharp:  { W2: 38, cheekY: 30, chinW: 8,  chinH: 52 },
      round:  { W2: 46, cheekY: 40, chinW: 16, chinH: 44 },
      square: { W2: 43, cheekY: 38, chinW: 30, chinH: 45 }
    }[faceShape || 'oval'];
    const shapeText = [entry.body || ''].concat(Object.values(entry.fields || {})).join(' ');
    let faceShape;
    if (/(圆脸|娃娃脸|包子脸)/.test(shapeText)) faceShape = 'round';
    else if (/(瓜子脸|尖脸|锥子脸)/.test(shapeText)) faceShape = 'sharp';
    else if (/(方脸|国字脸)/.test(shapeText)) faceShape = 'square';
    else { const roll = rand(); faceShape = roll < 0.4 ? 'oval' : roll < 0.6 ? 'sharp' : roll < 0.8 ? 'round' : 'square'; }
    const FS = FACE;

    /* 后发 */
    g.fillStyle = hairSh;
    const longBack = style === 1 || tr.hairLen === 'twin';
    if (longBack) {
      g.beginPath();
      g.moveTo(hx - 58, hy - 38);
      g.quadraticCurveTo(hx - 96, hy + 40, hx - 86, H);
      g.lineTo(hx + 86, H);
      g.quadraticCurveTo(hx + 96, hy + 40, hx + 58, hy - 38);
      g.quadraticCurveTo(hx, hy - 76, hx - 58, hy - 38);
      g.fill();
    } else if (style === 'bob') {
      g.beginPath();
      g.moveTo(hx - 54, hy - 26);
      g.quadraticCurveTo(hx - 66, hy + 34, hx - 46, chinY + 14);
      g.quadraticCurveTo(hx, chinY + 28, hx + 46, chinY + 14);
      g.quadraticCurveTo(hx + 66, hy + 34, hx + 54, hy - 26);
      g.quadraticCurveTo(hx, hy - 72, hx - 54, hy - 26);
      g.fill();
    } else if (style !== 'bun') {
      g.beginPath();
      g.moveTo(hx - 54, hy - 26);
      g.quadraticCurveTo(hx - 60, hy + 10, hx - 40, hy + 34);
      g.quadraticCurveTo(hx, hy + 46, hx + 40, hy + 34);
      g.quadraticCurveTo(hx + 60, hy + 10, hx + 54, hy - 26);
      g.quadraticCurveTo(hx, hy - 72, hx - 54, hy - 26);
      g.fill();
    }
    if (style === 'twin') {
      g.fillStyle = hair;
      g.beginPath(); g.ellipse(hx - 62, hy + 16, 18, 58, -0.3, 0, 7); g.fill();
      g.beginPath(); g.ellipse(hx + 62, hy + 16, 18, 58, 0.3, 0, 7); g.fill();
    }
    if (style === 'pony') {
      g.fillStyle = hair;
      g.beginPath(); g.ellipse(hx + 66, hy + 26, 20, 60, 0.5, 0, 7); g.fill();
    }
    if (style === 'bun') {
      g.fillStyle = hair;
      g.beginPath(); g.arc(hx + 2, hy - 50, 20, 0, 7); g.fill();
      g.fillStyle = hairHi; g.globalAlpha = 0.45;
      g.beginPath(); g.arc(hx - 3, hy - 54, 8, 0, 7); g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = shade(hair, -30); g.lineWidth = 3;
      g.beginPath(); g.moveTo(hx - 10, hy - 38); g.lineTo(hx - 6, hy - 44); g.stroke();
    }

    /* 手臂 */
    g.fillStyle = clothSh;
    [[-1], [1]].forEach(function (sgn) {
      const sx = hx + sgn * (sw - 4);
      g.beginPath();
      g.moveTo(sx - 14 * sgn, shoulderY + 8);
      g.quadraticCurveTo(sx + 12 * sgn, 176, sx + 4 * sgn, H + 8);
      g.lineTo(sx + 40 * sgn, H + 8);
      g.quadraticCurveTo(sx + 32 * sgn, 182, sx + 20 * sgn, shoulderY + 12);
      g.closePath(); g.fill();
    });

    /* 躯干 */
    g.fillStyle = cloth;
    g.beginPath();
    g.moveTo(hx - sw, H + 8);
    g.quadraticCurveTo(hx - sw + 6, shoulderY + 22, hx - 44, shoulderY);
    g.lineTo(hx + 44, shoulderY);
    g.quadraticCurveTo(hx + sw - 6, shoulderY + 22, hx + sw, H + 8);
    g.closePath(); g.fill();
    if (isDress) {
      g.fillStyle = cloth;
      g.beginPath();
      g.moveTo(hx - 70, 206);
      g.lineTo(hx - sw + 6, H + 8);
      g.lineTo(hx + sw - 6, H + 8);
      g.lineTo(hx + 70, 206);
      g.closePath(); g.fill();
      g.strokeStyle = clothSh; g.lineWidth = 2;
      [-46, 0, 46].forEach(function (off) {
        g.beginPath(); g.moveTo(hx + off * 0.35, 208); g.quadraticCurveTo(hx + off * 0.75, 224, hx + off, H + 6); g.stroke();
      });
      g.fillStyle = mixWhite(female ? '#f0a5c8' : '#8ab4e8', 0.3);
      g.fillRect(hx - 72, 198, 144, 11);
      /* 蕾丝裙摆边 */
      g.fillStyle = '#ffffff';
      for (let lx2 = hx - sw + 20; lx2 <= hx + sw - 20; lx2 += 20) {
        g.beginPath(); g.arc(lx2, H - 3, 10, Math.PI, 0); g.fill();
      }
    } else {
      g.fillStyle = mixWhite(shade(accent, -20), 0.55);
      g.fillRect(hx - sw + 12, 204, (sw - 12) * 2, 12);
      g.fillStyle = '#ffffff';
      g.fillRect(hx - 7, 201, 14, 18);
      g.fillStyle = mixWhite(cloth, 0.55);
      [176, 193, 210, 227].forEach(function (y) { g.beginPath(); g.arc(hx, y, 2.4, 0, 7); g.fill(); });
    }

    /* 脖子 */
    g.fillStyle = skinSh;
    g.fillRect(hx - 14, neckY - 4, 28, 26);
    g.fillStyle = skin;
    g.beginPath(); g.ellipse(hx, neckY - 2, 17, 10, 0, 0, 7); g.fill();

    /* 下巴投影 */
    g.save(); g.globalAlpha = 0.16; g.fillStyle = '#8a4a3a';
    g.beginPath(); g.ellipse(hx, shoulderY + 4, 28, 7, 0, 0, 7); g.fill();
    g.restore();

    /* 脸（四种脸型） */
    g.fillStyle = skin;
    g.beginPath();
    const W2 = FS.W2;
    g.moveTo(hx - W2, hy - 6);
    g.quadraticCurveTo(hx - W2 - 3, hy + FS.cheekY - 14, hx - W2 + 15, hy + FS.cheekY);
    if (faceShape === 'square') {
      g.quadraticCurveTo(hx - W2 + 8, hy + FS.chinH, hx - FS.chinW, hy + FS.chinH + 1);
      g.lineTo(hx + FS.chinW, hy + FS.chinH + 1);
      g.quadraticCurveTo(hx + W2 - 8, hy + FS.chinH, hx + W2 - 15, hy + FS.cheekY);
    } else if (faceShape === 'round') {
      g.quadraticCurveTo(hx - W2 + 10, hy + FS.chinH + 6, hx - 10, hy + FS.chinH + 4);
      g.quadraticCurveTo(hx, hy + FS.chinH + 6, hx + 10, hy + FS.chinH + 4);
      g.quadraticCurveTo(hx + W2 - 10, hy + FS.chinH + 6, hx + W2 - 15, hy + FS.cheekY);
    } else if (faceShape === 'sharp') {
      g.quadraticCurveTo(hx - W2 + 4, hy + FS.chinH - 10, hx - FS.chinW, hy + FS.chinH);
      g.quadraticCurveTo(hx - 3, hy + FS.chinH + 4, hx, hy + FS.chinH);
      g.quadraticCurveTo(hx + 3, hy + FS.chinH + 4, hx + FS.chinW, hy + FS.chinH);
      g.quadraticCurveTo(hx + W2 - 4, hy + FS.chinH - 10, hx + W2 - 15, hy + FS.cheekY);
    } else {
      g.quadraticCurveTo(hx - W2 + 6, hy + FS.chinH - 6, hx - 13, hy + FS.chinH);
      g.quadraticCurveTo(hx - 4, hy + FS.chinH + 4, hx + 4, hy + FS.chinH);
      g.quadraticCurveTo(hx + 14, hy + FS.chinH - 6, hx + W2 - 15, hy + FS.cheekY);
    }
    g.quadraticCurveTo(hx + W2 + 3, hy + FS.cheekY - 14, hx + W2, hy - 6);
    g.quadraticCurveTo(hx + W2, hy - 34, hx, hy - 36);
    g.quadraticCurveTo(hx - W2, hy - 34, hx - W2, hy - 6);
    g.fill();

    /* 腮红 */
    if (female || tr.expr === 'smile') {
      g.save(); g.globalAlpha = 0.5; g.strokeStyle = '#ffb0c0'; g.lineWidth = 2; g.lineCap = 'round';
      [[hx - 26, hy + 16], [hx + 20, hy + 16]].forEach(function (p2) {
        for (let i = 0; i < 3; i++) {
          g.beginPath(); g.moveTo(p2[0] - 5 + i * 4, p2[1] + 4); g.lineTo(p2[0] - 0 + i * 4, p2[1] - 3); g.stroke();
        }
      });
      g.restore();
    }

    /* 眼睛 */
    function drawEye(ex) {
      const iris = tr.eyeColor || mixWhite(accent, 0.05);
      g.fillStyle = '#ffffff'; ell(ex, hy + 8, 10.5, 13.5);
      g.fillStyle = '#dceefc'; ell(ex, hy + 15, 9, 7);
      const ir = g.createLinearGradient(0, hy - 3, 0, hy + 21);
      ir.addColorStop(0, shade(iris, -55)); ir.addColorStop(0.5, iris); ir.addColorStop(1, mixWhite(iris, 0.5));
      g.fillStyle = ir; ell(ex, hy + 9, 8, 11.5);
      g.fillStyle = '#1a1e30'; ell(ex, hy + 10, 3.7, 5.8);
      g.strokeStyle = mixWhite(iris, 0.75); g.lineWidth = 2.4; g.lineCap = 'round';
      g.beginPath(); g.arc(ex, hy + 8, 6, 0.5, Math.PI - 0.5); g.stroke();
      g.fillStyle = '#ffffff'; ell(ex - 2.8, hy + 3, 3, 3.8);
      g.fillStyle = 'rgba(255,255,255,.85)'; ell(ex + 3.2, hy + 14, 1.8, 2.2);
      star(ex + 3, hy + 2, 2.2, 'rgba(255,255,255,.9)', 0.4);
      const wing = (ex < hx ? -1 : 1);
      g.strokeStyle = '#20242f'; g.lineWidth = 4.2; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(ex - 10 * (wing < 0 ? 1 : 0.35), hy - 1);
      g.quadraticCurveTo(ex, hy - 7, ex + 10 * (wing > 0 ? 1 : 0.35), hy - 1);
      g.stroke();
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(ex + wing * 10, hy - 1); g.lineTo(ex + wing * 14.5, hy - 5.5); g.stroke();
      g.strokeStyle = 'rgba(32,36,47,.4)'; g.lineWidth = 1.4;
      g.beginPath(); g.arc(ex, hy + 2, 12, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      g.strokeStyle = 'rgba(32,36,47,.28)'; g.lineWidth = 1.3;
      g.beginPath(); g.arc(ex, hy + 6, 10, 0.4, Math.PI - 0.4); g.stroke();
    }
    drawEye(hx - 21); drawEye(hx + 21);

    /* 眉毛 */
    g.strokeStyle = shade(hair, -20); g.lineWidth = female ? 2.4 : 3.2; g.lineCap = 'round';
    const browY = tr.expr === 'cool' ? hy - 12 : hy - 15;
    g.beginPath();
    if (tr.expr === 'cool') { g.moveTo(hx - 30, browY + 3); g.lineTo(hx - 14, browY); g.moveTo(hx + 14, browY); g.lineTo(hx + 30, browY + 3); }
    else { g.moveTo(hx - 30, browY + 1); g.quadraticCurveTo(hx - 22, browY - 3, hx - 14, browY + 1); g.moveTo(hx + 14, browY + 1); g.quadraticCurveTo(hx + 22, browY - 3, hx + 30, browY + 1); }
    g.stroke();

    /* 鼻 */
    g.fillStyle = shade(skin, -34);
    g.beginPath(); g.arc(hx + 0.5, hy + 23, 1.5, 0, 7); g.fill();

    /* 嘴 */
    if (tr.expr === 'smile') {
      g.fillStyle = '#e8756f';
      g.beginPath(); g.moveTo(hx - 6, hy + 31); g.quadraticCurveTo(hx, hy + 39, hx + 6, hy + 31);
      g.quadraticCurveTo(hx, hy + 34, hx - 6, hy + 31); g.fill();
      g.fillStyle = '#c9565c';
      g.beginPath(); g.moveTo(hx - 3, hy + 34); g.quadraticCurveTo(hx, hy + 37, hx + 3, hy + 34);
      g.quadraticCurveTo(hx, hy + 36, hx - 3, hy + 34); g.fill();
    } else if (tr.expr === 'cool') {
      g.strokeStyle = '#d4777a'; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(hx - 5, hy + 33); g.lineTo(hx + 5, hy + 31.5); g.stroke();
    } else {
      g.strokeStyle = '#d4777a'; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.arc(hx, hy + 27, 6, 0.4, Math.PI - 0.4); g.stroke();
    }

    /* 脸侧阴影 */
    g.save(); g.globalAlpha = 0.13; g.fillStyle = '#c46a5a';
    g.beginPath();
    g.moveTo(hx + W2 - 12, hy + 2);
    g.quadraticCurveTo(hx + W2 + 2, hy + 20, hx + 14, chinY - 2);
    g.quadraticCurveTo(hx + W2 - 14, hy + 16, hx + W2 - 12, hy + 2);
    g.closePath(); g.fill();
    g.restore();

    /* 刘海 */
    g.fillStyle = hair;
    g.beginPath();
    g.moveTo(hx - W2 - 3, hy - 12);
    g.quadraticCurveTo(hx - W2 - 5, hy - 44, hx, hy - 48);
    g.quadraticCurveTo(hx + W2 + 5, hy - 44, hx + W2 + 3, hy - 12);
    const tips = style === 'bob' ? [-38, -22, -6, 10, 26, 40] : [-36, -19, -3, 11, 27, 40];
    for (let i = 0; i < tips.length; i++) {
      const txp = hx + tips[i], ty = hy + (i % 2 === 0 ? 0 : -8);
      g.quadraticCurveTo(txp + 6, hy - 22, txp, ty);
      if (i < tips.length - 1) g.quadraticCurveTo(txp - 6, hy - 28, hx + tips[i + 1], hy - 20);
    }
    g.closePath(); g.fill();
    /* 侧发 */
    g.fillStyle = hair;
    g.beginPath(); g.ellipse(hx - W2 - 2, hy + 8, 8, style === 'bob' ? 26 : 32, 0.06, 0, 7); g.fill();
    g.beginPath(); g.ellipse(hx + W2 + 2, hy + 8, 8, style === 'bob' ? 26 : 32, -0.06, 0, 7); g.fill();
    g.fillStyle = mixWhite(hair, 0.4); g.globalAlpha = 0.6;
    g.beginPath(); g.ellipse(hx - W2 - 4, hy - 6, 3, 16, 0.05, 0, 7); g.fill();
    g.beginPath(); g.ellipse(hx + W2 + 4, hy - 6, 3, 16, -0.05, 0, 7); g.fill();
    g.globalAlpha = 1;
    /* 天使环 */
    g.save(); g.globalAlpha = 0.75; g.strokeStyle = hairHi; g.lineWidth = 3.4; g.lineCap = 'round';
    g.beginPath(); g.arc(hx, hy - 12, 34, Math.PI * 1.15, Math.PI * 1.66); g.stroke();
    g.globalAlpha = 0.45; g.lineWidth = 2.2;
    g.beginPath(); g.arc(hx, hy - 8, 40, Math.PI * 1.2, Math.PI * 1.58); g.stroke();
    g.restore();
    g.save(); g.globalAlpha = 0.3; g.strokeStyle = hairSh; g.lineWidth = 1.4;
    [-24, -5, 12, 28].forEach(function (off) {
      g.beginPath(); g.moveTo(hx + off * 0.5, hy - 42); g.quadraticCurveTo(hx + off, hy - 22, hx + off * 0.9, hy - 4); g.stroke();
    });
    g.restore();

    /* 胸前前发束 */
    if (style === 'long' || style === 'twin') {
      g.fillStyle = hair;
      g.beginPath();
      g.moveTo(hx - 44, hy - 10); g.quadraticCurveTo(hx - 54, hy + 56, hx - 40, H);
      g.lineTo(hx - 25, H); g.quadraticCurveTo(hx - 35, hy + 36, hx - 29, hy - 8);
      g.closePath(); g.fill();
      g.beginPath();
      g.moveTo(hx + 44, hy - 10); g.quadraticCurveTo(hx + 54, hy + 56, hx + 40, H);
      g.lineTo(hx + 25, H); g.quadraticCurveTo(hx + 35, hy + 36, hx + 29, hy - 8);
      g.closePath(); g.fill();
      g.fillStyle = hairHi; g.globalAlpha = 0.5;
      g.beginPath(); g.ellipse(hx - 36, hy + 36, 4, 28, 0.05, 0, 7); g.fill();
      g.beginPath(); g.ellipse(hx + 36, hy + 36, 4, 28, -0.05, 0, 7); g.fill();
      g.globalAlpha = 1;
    }

    /* 呆毛 */
    if (tr.ahoge) {
      g.strokeStyle = hair; g.lineWidth = 4; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(hx + 2, hy - 44);
      g.quadraticCurveTo(hx + 10, hy - 66, hx + 26, hy - 60);
      g.quadraticCurveTo(hx + 12, hy - 60, hx + 8, hy - 46);
      g.stroke();
      g.strokeStyle = hairHi; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(hx + 4, hy - 48); g.quadraticCurveTo(hx + 10, hy - 62, hx + 22, hy - 58); g.stroke();
    }

    /* 猫耳 */
    if (tr.catEars) {
      [[hx - 28, -14], [hx + 28, 14]].forEach(function (pair) {
        const ex2 = pair[0], tilt = pair[1];
        g.fillStyle = hair;
        g.beginPath();
        g.moveTo(ex2 - 13, hy - 42);
        g.quadraticCurveTo(ex2 + tilt * 0.4, hy - 84, ex2 + 15 + tilt * 0.3, hy - 48);
        g.quadraticCurveTo(ex2 + 6, hy - 42, ex2 - 13, hy - 42);
        g.fill();
        g.fillStyle = '#ffc9d8';
        g.beginPath();
        g.moveTo(ex2 - 6, hy - 45);
        g.quadraticCurveTo(ex2 + tilt * 0.3, hy - 72, ex2 + 9, hy - 48);
        g.quadraticCurveTo(ex2 + 3, hy - 44, ex2 - 6, hy - 45);
        g.fill();
      });
    }

    /* 兜帽 */
    if (tr.hood) {
      g.fillStyle = clothSh;
      g.beginPath();
      g.arc(hx, hy + 10, 80, Math.PI * 0.78, Math.PI * 2.22);
      g.quadraticCurveTo(hx, hy + 70, hx - 84 * Math.cos(0.22 * Math.PI), hy + 44);
      g.fill();
      g.strokeStyle = mixWhite(cloth, 0.5); g.lineWidth = 3;
      g.beginPath(); g.arc(hx, hy + 10, 76, Math.PI * 0.9, Math.PI * 2.1); g.stroke();
    }

    /* 眼镜 */
    if (tr.glasses) {
      g.save(); g.strokeStyle = '#5a6178'; g.lineWidth = 2.4;
      g.strokeRect(hx - 32, hy - 1, 25, 20);
      g.strokeRect(hx + 7, hy - 1, 25, 20);
      g.beginPath(); g.moveTo(hx - 7, hy + 7); g.lineTo(hx + 7, hy + 7); g.stroke();
      g.beginPath(); g.moveTo(hx - 32, hy + 6); g.lineTo(hx - 46, hy + 2); g.moveTo(hx + 32, hy + 6); g.lineTo(hx + 46, hy + 2); g.stroke();
      g.globalAlpha = 0.16; g.fillStyle = '#dceefc';
      g.fillRect(hx - 32, hy - 1, 25, 20); g.fillRect(hx + 7, hy - 1, 25, 20);
      g.restore();
    }

    /* 侧缘光 */
    g.save(); g.globalAlpha = 0.65; g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(hx - 62, hy + 40); g.quadraticCurveTo(hx - 80, hy + 110, hx - 76, H - 4);
    g.stroke();
    g.restore();
  } else {
    /* ---------- 徽章（居左） ---------- */
    const cx = 150, cy = H / 2, R = 78;
    g.save();
    g.strokeStyle = accent; g.lineWidth = 5; g.globalAlpha = 0.9;
    g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    g.globalAlpha = 0.14; g.fillStyle = accent;
    g.beginPath(); g.arc(cx, cy, R - 6, 0, 7); g.fill();
    g.globalAlpha = 1;
    g.font = '72px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(t.icon, cx, cy + 6);
    g.restore();
  }

  /* ---------- 右侧信息面板 ---------- */
  g.save();
  g.fillStyle = theme.panel;
  g.strokeStyle = '#ffffff'; g.lineWidth = 3;
  function rr(x, y, w2, h2, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w2, y, x + w2, y + h2, r);
    g.arcTo(x + w2, y + h2, x, y + h2, r); g.arcTo(x, y + h2, x, y, r);
    g.arcTo(x, y, x + w2, y, r); g.closePath();
  }
  rr(306, 18, 316, 214, 16); g.fill(); g.stroke();
  g.fillStyle = accent; g.globalAlpha = 0.85;
  rr(306, 18, 8, 214, 4); g.fill();
  g.globalAlpha = 1;
  g.restore();

  const tx = 330;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = theme.txt;
  g.font = 'bold 32px "Microsoft YaHei","Segoe UI"';
  const name = nm.length > 13 ? nm.slice(0, 13) + '…' : nm;
  g.fillText(name, tx, 62);
  g.fillStyle = accent; g.fillRect(tx, 74, 64, 4);

  g.font = 'bold 15px "Microsoft YaHei","Segoe UI"';
  const pill = t.icon + ' ' + WF.typeLabel(entry.type);
  const pw = g.measureText(pill).width + 22;
  g.fillStyle = accent;
  rr(tx, 88, pw, 26, 13); g.fill();
  g.fillStyle = '#ffffff';
  g.fillText(pill, tx + 11, 106);

  if (entry.tags && entry.tags.length) {
    g.font = '14px "Microsoft YaHei","Segoe UI"';
    g.fillStyle = '#7a86a0';
    g.fillText('# ' + entry.tags.slice(0, 4).join('　# '), tx, 136);
  }

  g.font = '15px "Microsoft YaHei","Segoe UI"';
  g.fillStyle = '#5a6478';
  fk.forEach(function (k, i) {
    g.fillText(WF.t('{0}：{1}', WF.fieldLabel(entry.type, k), String(entry.fields[k]).slice(0, 20)), tx, 162 + i * 24);
  });

  if (entry.type === '角色' && tr.matched.length) {
    g.font = 'bold 13px "Microsoft YaHei","Segoe UI"';
    g.fillStyle = '#2bb8a0';
    g.fillText(WF.t('✨ 已按描述绘制：{0}', WF.lang === 'zh' ? tr.matched.slice(0, 4).join('、') :
      Object.keys(tr.en).map(function (k) { return tr.en[k]; }).filter(Boolean).slice(0, 4).join(', ')), tx, H - 40);
  }

  g.font = '11.5px "Segoe UI"';
  g.fillStyle = '#9aa4b8';
  g.fillText(WF.t('世界锻造 · 人设示意图'), tx, H - 18);

  heart(608, 36, 7, female ? '#ffb8d8' : '#a8c8f0');
  star(592, 214, 5, theme.star, 0.5);

  g.strokeStyle = '#ffffff'; g.lineWidth = 5;
  g.strokeRect(4, 4, W - 8, H - 8);
  g.strokeStyle = accent; g.globalAlpha = 0.5; g.lineWidth = 1.6;
  g.strokeRect(10, 10, W - 20, H - 20);
  g.globalAlpha = 1;

  /* 整卡有底色无透明需求，JPEG 省约 80% 体积 */
  return c.toDataURL('image/jpeg', 0.9);
};
