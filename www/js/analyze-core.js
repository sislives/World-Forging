/* ============ 世界锻造 · 导入规则分析核心（主线程与 Worker 共用） ============
   纯函数集合：分节解析 / 字段投票 / 类型评分 / 变体合并 / 章节标题过滤 / 句式主语挖掘。
   环境无关：无 DOM 依赖；自定义类型经 ruleAnalyze(text, typeNames) 注入。
   注意：mineSubjectSentences / guessType / trimSubject 为 ruleAnalyze 的嵌套助手。 ============ */
(function (root) {
  'use strict';
var KEYWORDS = {
    '角色': [
      '法师','战士','女王','国王','王子','公主','骑士','刺客','猎人','牧师','僧侣','盗贼',
      '吟游诗人','德鲁伊','术士','圣骑士','武僧','游侠','领主','伯爵','男爵',
      '将军','统帅','船长','水手','佣兵','铁匠','商人','学者','巫师','先知','祭司',
      '守护者','使者','间谍','叛徒','英雄','反派','主角','同伴','随从','仆人','侍女',
      '种族','职业','年龄','外貌','性格','背景','能力','技能','等级','属性'
    ],
    '地点': [
      '城市','港口','港','山脉','山','森林','林','沙漠','草原','草原','湖泊','湖','河流','河',
      '海洋','海','岛屿','岛','洞穴','地下城','城堡','要塞','堡垒','村庄','村','小镇','镇',
      '废墟','遗迹','神殿','寺庙','教堂','塔楼','高塔','酒馆','旅馆','集市','广场','码头',
      '灯塔','矿坑','工坊','学院','图书馆','墓地','国境','边境','关隘','峡谷','悬崖','瀑布',
      '沼泽','冻原','荒野','密林','深海','大陆','地区','区域','地带','王国腹地','北境',
      '气候','地形','居民','政权','特产','危险','所属区域','位于','坐标','面积','海拔'
    ],
    '阵营': [
      '商会','公会','联盟','帝国','王国','共和国','联邦','军团','教团','宗门',
      '帮派','家族','氏族','部落','组织','势力','派系','议会','朝廷','内阁',
      '领袖','据点','目标','理念','章程','成员','规矩','信条','纲领',
      '垄断','结盟','对抗','附属','叛离','效忠','征伐'
    ],
    '物品': [
      '剑','盾','弓','枪','斧','锤','匕首','法杖','魔杖','卷轴','药水','护符',
      '盔甲','头盔','护腕','靴子','斗篷','戒指','项链','腰带','披风','护肩',
      '宝石','矿石','金属','木材','布料','皮革','食物','水源','火种',
      '持有者','稀有度','来历','效果','代价','耐久','附魔','鉴定'
    ],
    '事件': [
      '战争','战役','冲突','叛乱','革命','政变','入侵','围攻','决斗','暗杀',
      '条约','盟约','和议','割地','赔款','联姻','继承','加冕','篡位',
      '灾难','瘟疫','饥荒','洪水','地震','陨落','灾变','浩劫','末日',
      '诞辰','庆典','祭祀','集会','远征','探险','发现','发明','突破',
      '日期','起因','经过','结果','影响','前因','后果',
      '流星','坠入','坠落','引发','爆发','降临','发生','爆发','席卷',
      '大灾变','大灾','长冬','风暴','陨石','陨坑','毁灭','重生','复兴'
    ]
  };

  /* ---------- 英文文本（规则分析的英文第一版） ----------
     按 Markdown 标题分节；类型由英文关键词、英文字段名和名字结尾投票决定。
     中文那套句式挖掘（「X 位于…」「X 说道」）对英文不启用。 ---------- */
  var KEYWORDS_EN = {
    '角色': [
      'mage','wizard','sorcerer','sorceress','warrior','knight','queen','king','prince','princess','emperor','empress',
      'assassin','hunter','priest','priestess','monk','thief','bard','druid','paladin','ranger','lord','lady','duke',
      'duchess','count','countess','baron','general','captain','sailor','mercenary','blacksmith','smith','merchant',
      'scholar','prophet','healer','guardian','messenger','spy','traitor','hero','villain','protagonist','companion',
      'servant','apprentice','mentor','race','class','age','appearance','personality','background','abilities','skills',
      'born','childhood','his','her','she','he'
    ],
    '地点': [
      'city','harbor','harbour','port','mountains','mountain','forest','woods','desert','grassland','plains','lake',
      'river','ocean','sea','island','isle','cave','cavern','dungeon','castle','fortress','citadel','village','town',
      'ruins','temple','shrine','church','tower','tavern','inn','market','square','docks','lighthouse','mine','mines',
      'workshop','academy','library','border','pass','canyon','cliff','waterfall','swamp','marsh','tundra','wilderness',
      'continent','region','climate','terrain','population','located','stands','lies','valley','bay','coast','coastal',
      'capital','district','bridge','gate','walls','hills','peak','peaks','shore'
    ],
    '阵营': [
      'guild','alliance','empire','kingdom','republic','federation','legion','cult','sect','gang','clan','tribe',
      'organization','organisation','faction','council','court','senate','leader','headquarters','members','charter',
      'creed','doctrine','ideology','monopoly','allied','allies','vassal','allegiance','brotherhood','sisterhood',
      'consortium','company','syndicate','league','founded','banner','sworn'
    ],
    '物品': [
      'sword','shield','bow','spear','axe','hammer','dagger','staff','wand','scroll','potion','amulet','talisman',
      'armor','armour','helmet','cloak','ring','necklace','belt','gem','ore','metal','timber','leather','holder',
      'rarity','origin','effect','cost','enchanted','enchantment','artifact','relic','forged','crafted','wielded',
      'blade','crown','orb','tome','compass','heirloom'
    ],
    '事件': [
      'war','battle','conflict','rebellion','revolution','coup','invasion','siege','duel','assassination','treaty',
      'pact','truce','marriage','succession','coronation','disaster','plague','famine','flood','earthquake','cataclysm',
      'catastrophe','meteor','impact','eruption','outbreak','festival','celebration','expedition','discovery',
      'invention','date','cause','outcome','aftermath','consequences','fell','erupted','storm','crater','uprising',
      'massacre','signed'
    ]
  };
  /* 英文字段名 → 类型（按小写比较） */
  var FIELD_TYPE_MAP_EN = {
    race: '角色', gender: '角色', sex: '角色', age: '角色', occupation: '角色', class: '角色', profession: '角色',
    personality: '角色', appearance: '角色', role: '角色', title: '角色', alias: '角色', aliases: '角色',
    background: '角色', likes: '角色', weaknesses: '角色', abilities: '角色', skills: '角色', species: '角色',
    location: '地点', position: '地点', area: '地点', population: '地点', government: '地点', climate: '地点',
    exports: '地点', founded: '地点', established: '地点', elevation: '地点', terrain: '地点', danger: '地点', region: '地点',
    members: '阵营', stance: '阵营', status: '阵营', headquarters: '阵营', creed: '阵营', leader: '阵营', leaders: '阵营',
    base: '阵营', allegiance: '阵营', ideology: '阵营', 'controlled by': '阵营', 'at their height': '阵营',
    holder: '物品', owner: '物品', 'current holder': '物品', origin: '物品', material: '物品', rarity: '物品', weight: '物品',
    power: '物品', kind: '物品',
    date: '事件', outcome: '事件', result: '事件', cause: '事件', casualties: '事件', duration: '事件'
  };
  /* 「Type:」字段的值直接决定类型 */
  var TYPE_VALUE_EN = {
    character: '角色', person: '角色', npc: '角色', protagonist: '角色', place: '地点', location: '地点', city: '地点',
    region: '地点', faction: '阵营', organization: '阵营', organisation: '阵营', group: '阵营', item: '物品',
    object: '物品', artifact: '物品', event: '事件'
  };
  var CHAPTER_EN = [
    [/\b(?:characters?|cast|protagonists?|people|persons|heroes)\b/i, '角色'],
    [/\b(?:geography|locations?|places?|maps?|regions?|lands?|atlas)\b/i, '地点'],
    [/\b(?:factions?|organizations?|organisations?|powers|guilds?|kingdoms?|houses|nations?)\b/i, '阵营'],
    [/\b(?:chronicle|chronology|timeline|history|events?)\b/i, '事件'],
    [/\b(?:items?|artifacts?|relics?|equipment|objects?)\b/i, '物品']
  ];
  /* 文档结构类标题（Chapter 3 / Overview / Appendix…），不是世界实体 */
  var EN_NON_GEO = /^(?:chapter|part|book|volume|section|act|appendix\s*[a-z]?)\s*[0-9ivxlc]+|(?:overview|chronicle|chronology|timeline|appendix|contents|table of contents|introduction|summary|prologue|epilogue|glossary|index|notes|preface|afterword|foreword)$/i;
  /* 名字以地理词或组织词结尾：Iron Hills / Mistveil Forest / Mithril Consortium */
  var EN_GEO_END = /\b(?:mountains?|forest|woods?|desert|plains?|river|lake|sea|ocean|island|isle|caves?|caverns?|castle|fortress|keep|citadel|tower|temple|tavern|mines?|ruins?|coast|bay|strait|peninsula|highlands?|hills?|valley|vale|marsh|swamp|bridge|gate|pass|harbor|harbour|port|city|town|village|reach|fell|moor|shire|lands?|realm|peaks?|ridge|cliffs?|ford|crossing|fields?|gardens?|grove|road|wall|market|square|abbey|monastery|docks?)\s*$/i;
  var EN_ORG_END = /\b(?:guild|order|empire|kingdom|republic|federation|legion|cult|church|sect|clan|tribe|council|alliance|league|company|syndicate|brotherhood|sisterhood|consortium|circle|court|assembly|house|union|society|conclave|covenant)\b\s*$/i;
  /* 名字本身像物品或事件：The Dawnwind Compass / Battle of the Ford / Treaty of Ashford */
  var EN_ITEM_END = /\b(?:sword|blade|shield|crown|ring|orb|staff|tome|compass|amulet|stone|gem|horn|chalice|helm|relic|scroll|lantern|key|mirror|scepter|sceptre|hammer|bow|dagger|grimoire)\s*$/i;
  var EN_EVENT_NAME = /^(?:the\s+)?(?:war|battle|fall|siege|treaty|rise|founding|coronation|destruction|assassination|massacre|rebellion|plague|cataclysm|sacking|burning|pact|council|truce|uprising|great\s+\w+|night|day)\s+of\b|\b(?:war|battle|rebellion|massacre|plague|cataclysm|uprising)\s*$/i;
  var EN_PERSON_TITLE = /^(?:king|queen|prince|princess|lord|lady|sir|dame|emperor|empress|high priest|high priestess|archmage|captain|general|master|elder|chief|father|mother|saint|duke|duchess|count|countess|baron|baroness)\s+\S/i;

  /* ---------- 按 Markdown 标题分段 ----------
     每个标题（#~######）开启一个新段：标题行 + 其下内容直到下一个标题。
     正文为空的段（如文档总标题）丢弃，避免产生空条目。 */
  function parseByHeadings(text) {
    var lines = String(text || '').split('\n');
    var segments = [];
    var current = null;
    for (var i = 0; i < lines.length; i++) {
      if (/^#{1,6}\s+\S/.test(lines[i])) {
        if (current) segments.push(current.join('\n'));
        current = [lines[i]];
      } else {
        if (!current) current = [];
        current.push(lines[i]);
      }
    }
    if (current) segments.push(current.join('\n'));
    /* 保留全部段：空 body 的章标题用于章上下文跟踪（ruleAnalyze 内跳过条目化） */
    return segments;
  }

  /* ---------- 条目合并：同名（含变体）条目合并为一个 ----------
     名称归一化：去掉间隔号/空格/点号并转小写（"艾莉娅·晨风"="艾莉娅 晨风"="艾莉娅晨风"）。
     合并规则：正文拼接去重段、标签取并集、字段取首个非空、类型按出现次数投票、
     名称保留最长的变体形式。 */
  function normName(n) {
    return String(n || '').replace(/[·・．.\s]/g, '').toLowerCase();
  }
  /* 章节标题类非地理名：文档结构（第X章 / 数字编号 / 编年史 / 总览…），不是世界实体 */
  const NON_GEO_RE = /^(第\s*[0-9０-９一二三四五六七八九十百千]+|[0-9０-９]+(\.[0-9０-９]+)*|[0-9０-９一二三四五六七八九十百千]+\s*[\.、．:：])|(编年史|大事记|年表|总览|附录|目录|简介|摘要|序章|序言|后记|梗概|时间|事件|术语|路线|人物档案|关系网|剧情钩子|大陆地图|线)$/;
  function isNonGeoName(n) {
    const s = String(n || '').trim();
    return NON_GEO_RE.test(s) || EN_NON_GEO.test(s);
  }
  /* 出口过滤：章节标题类名字（编年史/总览/第X章/数字编号…）一律丢弃——它们是文档结构，不是世界实体 */
  function filterNonGeo(items) {
    return (items || []).filter(function (it) {
      return !(it && isNonGeoName(it.name));
    });
  }
  function mergeItems(items) {
    /* 把一个候选项折叠进已有分组 */
    function foldInto(g, it, isSeed) {
      if (!isSeed) {
        if (g._variants.indexOf(it.name) === -1) g._variants.push(it.name);
      }
      g._votes[it.type || '其他'] = (g._votes[it.type || '其他'] || 0) + 1;
      if (it._typeForce) g._typeForce = it._typeForce;
      /* 正文：拼接互不包含的段落 */
      var nb = String(it.body || '').trim();
      if (nb) {
        var gp = g.body.trim();
        if (!gp) g.body = nb;
        else if (gp.indexOf(nb.slice(0, 40)) === -1 && nb.indexOf(gp.slice(0, 40)) === -1) {
          if (g.body.length + nb.length + 2 < 6000) g.body = g.body + '\n\n' + nb;
        }
      }
      (it.tags || []).forEach(function (t) { if (g.tags.indexOf(t) === -1) g.tags.push(t); });
      Object.keys(it.fields || {}).forEach(function (k) {
        if (!g.fields[k] && it.fields[k]) g.fields[k] = it.fields[k];
      });
      /* 关系（云端 AI 抽取）：按 对象+关系短语 去重合并，每实体上限 12 条 */
      (it.rels || []).forEach(function (r) {
        if (!r || !r.target || !r.label) return;
        var dup = (g.rels || []).some(function (x) {
          return normName(x.target) === normName(r.target) && x.label === r.label;
        });
        if (!dup && g.rels.length < 12) g.rels.push({ target: String(r.target).slice(0, 50), label: String(r.label).slice(0, 20) });
      });
    }
    var groups = [], byKey = {};
    (items || []).forEach(function (it) {
      if (!it || !it.name) return;
      var key = normName(it.name);
      if (!key) return;
      var gi = byKey[key];
      if (gi === undefined) {
        var g = {
          name: it.name, type: it.type, body: '',
          tags: [], fields: {}, rels: [],
          _score: it._score || 0, _included: it._included !== false,
          _variants: [it.name], _votes: {},
          _typeForce: it._typeForce || null
        };
        foldInto(g, it, true);
        byKey[key] = groups.length;
        groups.push(g);
      } else {
        foldInto(groups[gi], it, false);
      }
    });
    /* 第二轮：同类型的前缀名合并（"艾莉娅" ⊂ "艾莉娅晨风"；不同类型不并，避免误吞） */
    var merged2 = true;
    while (merged2) {
      merged2 = false;
      for (var a = 0; a < groups.length && !merged2; a++) {
        for (var b = 0; b < groups.length; b++) {
          if (a === b) continue;
          var ka = normName(groups[a].name), kb = normName(groups[b].name);
          if (ka.length < 2 || kb.length < 2) continue;
          if (groups[a].type !== groups[b].type) continue;
          if (kb.indexOf(ka) === 0 || ka.indexOf(kb) === 0) {
            /* 较短名为主干吸收较长名；若较长名更完整则以它为组名 */
            var keep = ka.length <= kb.length ? groups[a] : groups[b];
            var drop = keep === groups[a] ? groups[b] : groups[a];
            foldInto(keep, { name: keep.name, type: keep.type, body: drop.body, tags: drop.tags, fields: drop.fields, rels: drop.rels }, false);
            keep._variants = keep._variants.concat(drop._variants);
            Object.keys(drop._votes).forEach(function (t) { keep._votes[t] = (keep._votes[t] || 0) + drop._votes[t]; });
            groups.splice(groups.indexOf(drop), 1);
            /* 名称保留最长变体 */
            keep._variants.forEach(function (v) { if (v.length > keep.name.length) keep.name = v; });
            merged2 = true;
            break;
          }
        }
      }
    }
    groups.forEach(function (g) {
      /* 类型按票数定 */
      var best = g.type, bestN = -1;
      Object.keys(g._votes).forEach(function (t) {
        if (g._votes[t] > bestN) { bestN = g._votes[t]; best = t; }
      });
      g.type = best;
      /* 章节 类型强制：
         人物档案章 → 角色（强，不被挖掘票覆盖）；
         术语表章 → 仅纠"地点"误判（黑咳症/未完成之人这类术语被误判为地点），
         且带地理字的真地点（大裂痕）保留；阵营/事件/角色/物品有强证据，一律不覆盖 */
      if (g._typeForce === '角色' || g._typeForce === '地点' || g._typeForce === '事件' || g._typeForce === '物品') g.type = g._typeForce;
      else if (g._typeForce === '其他' && g.type === '地点' && !/[痕原海山城村镇林关湾岛屿崖谷峡漠泽滩泉瀑桥塔门殿庙祠寺井丘坡巅坝渠礁洲]/.test(g.name)) g.type = '其他';
      g._variants.forEach(function (v) { if (v.length > g.name.length) g.name = v; });
      delete g._votes; delete g._variants;
    });
    return groups;
  }

  /* ---------- 规则分析：分段 + 关键词匹配 ---------- */
  /* 字段名 → 类型映射（强信号：结构化字段行直接投票定类型） */
  var FIELD_TYPE_MAP = {
    '种族': '角色', '性别': '角色', '年龄': '角色', '职业': '角色', '性格': '角色', '外貌': '角色', '身份': '角色', '职务': '角色', '称号': '角色', '别名': '角色', '修为': '角色', '境界': '角色', '武功': '角色', '爱好': '角色', '身世': '角色', '喜好': '角色', '弱点': '角色', '能力': '角色',
    '位置': '地点', '坐落': '地点', '面积': '地点', '人口': '地点', '政府': '地点', '气候': '地点', '特产': '地点', '危险等级': '地点', '建立': '地点', '建立于': '地点', '海拔': '地点', '地形': '地点',
    '成员': '阵营', '立场': '阵营', '状态': '阵营', '鼎盛时期': '阵营', '控制者': '阵营', '总部': '阵营', '信条': '阵营', '领袖': '阵营', '据点': '阵营', '从属': '阵营',
    '持有者': '物品', '出处': '物品', '材质': '物品', '品阶': '物品', '品级': '物品', '重量': '物品', '威力': '物品',
    '日期': '事件', '结果': '事件', '起因': '事件', '经过': '事件', '导火索': '事件', '伤亡': '事件', '持续时间': '事件', '爆发于': '事件'
  };
  /* Markdown 管道表格展开：| a | b | 行 → 「## 首列 + 表头：值」块（规则分析的字段解析可直接消费） */
  function expandMdTables(text) {
    var lines = String(text || '').split('\n');
    var out = [], i = 0;
    function splitRow(s) {
      return s.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(function (c) { return c.trim(); });
    }
    while (i < lines.length) {
      if (/^\s*\|.*\|\s*$/.test(lines[i]) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        var headers = splitRow(lines[i]);
        i += 2;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          var cells = splitRow(lines[i]);
          if (cells[0]) {
            out.push('## ' + cells[0]);
            for (var ci = 1; ci < cells.length; ci++) {
              if (!cells[ci]) continue;
              out.push((headers[ci] || ('列' + (ci + 1))) + '：' + cells[ci]);
            }
            out.push('');
          }
          i++;
        }
        continue;
      }
      out.push(lines[i]);
      i++;
    }
    return out.join('\n');
  }
  function ruleAnalyze(text, typeNames) {
  typeNames = typeNames || [];
    text = expandMdTables(text); /* 表格先行展开 */
    /* 策略 1：按 Markdown 标题分组（标题 + 其下所有内容直到下一个同级/更高级标题） */
    var headingSegments = parseByHeadings(text);

    var results = [];
    var curChapter = '', bestTypeForced = null;
    headingSegments.forEach(function (seg, segIndex) {
      seg = seg.trim();
      if (!seg) return;

      /* 尝试从标题行提取名称 */
      var name = '';
      var body = seg;
      var titleMatch = seg.match(/^#{1,6}\s+(.+)/);
      var rawHeading = '';
      if (titleMatch) {
        rawHeading = titleMatch[1].replace(/[#*_\[\]]/g, '').trim();
        name = rawHeading;
        body = seg.replace(/^#{1,6}\s+.+\n?/, '').trim();
      } else {
        var firstLine = seg.split('\n')[0].trim();
        if (firstLine.length <= 30 && firstLine.length > 0) {
          name = firstLine;
          body = seg.split('\n').slice(1).join('\n').trim();
        }
      }

      if (!name) return;      /* 无名段（首行是长句）不生成低质量回退条目，交给模式句挖掘 */

      /* 无标题引导段（文档封面/卷首语，通常是短行堆）不条目化 */
      if (!titleMatch && body.length < 100) return;

      /* 编号前缀剥离：「1. 艾德里安」「4.1 圣焰教会」→ 真名（此前整条被当纯编号丢弃，损失全部编号条目） */
      /* 章上下文：一级标题更新当前章；目录型章（总纲/地图/关系网/钩子/编年史等）下的
         编号小节标题是文档结构而非实体 → 跳过；人物档案章下的编号标题 → 强制角色 */
      if (titleMatch && /^#\s/.test(seg)) curChapter = name;
      var isNumberedSub = /^[0-9０-９]+(?:\.[0-9０-９]+)+\s*/.test(rawHeading) || /^第?\s*[0-9０-９一二三四五六七八九十百千零两]+\s*[.、:：]\s*/.test(rawHeading);
      if (titleMatch && isNumberedSub && !/^#\s/.test(seg)) {
        if (/(总纲|地图|关系网|钩子|编年史|大事记|总览|目录|术语表)/.test(curChapter)) return;
        if (/人物/.test(curChapter) && body.length > 20) bestTypeForced = '角色';
      }
      /* 术语表章下的条目：名称后缀 + 正文关键词智能判型（术语表本身不透露类型） */
      if (titleMatch && /术语表?\s*$/.test(curChapter) && body.length > 0) {
        bestTypeForced = (function (nm, bd) {
          /* 事件类：战争/灾难/天象/仪式/计划/条约 */
          if (/(战争|战役|叛乱|政变|之变|起义|灾难|瘟疫|灾变|之日|之夜|纪元|同辉|之潮|封印|密约|之盟|条约|计划|实验|仪式|庆典)$/.test(nm)) return '事件';
          /* 物品类：名称后缀或正文明确提到武器/道具 */
          if (/(戒指|之剑|神剑|法杖|卷轴|护符|铠甲|罗盘|宝珠|圣物|令牌|项链|之刃|之弓|之盾|之书|之珠|长弓|之弦)$/.test(nm)) return '物品';
          if (bd && /(精灵长弓|佩剑|魔杖|圣剑|家徽|信物|法宝)/.test(bd)) return '物品';
          /* 地点类：地理字结尾 */
          if (/[痕原海山城村镇森林关湾岛屿崖谷峡漠泽滩泉瀑桥塔门殿庙祠寺井丘坡巅坝渠礁洲]$/.test(nm)) return '地点';
          return '其他';
        })(name, body);
      }
      var stripped = name.replace(/^[0-9０-９]+(?:\.[0-9０-９]+)+\s*/, '').replace(/^第?\s*[0-9０-９一二三四五六七八九十百千零两]+\s*(?:[.、:：)）]|\s)\s*/, '').trim();
      if (stripped && !/^[0-9０-９\s]*$/.test(stripped)) name = stripped;
      /* 括号尾注剥到 body：「艾德里安·维斯珀（主角）」→ 名字干净，注释保留 */
      var brk = name.match(/（([^）]{1,14})）\s*$/) || name.match(/\(([^)]{1,14})\)\s*$/);
      if (brk) {
        name = name.replace(/[（\(][^）)]{1,14}[）)]\s*$/, '').trim();
        if (name) body = '【' + brk[1] + '】\n' + body;
      }
      /* 中文名内空格：「双 月 之 下」→「双月之下」 */
      for (var sp = 0; sp < 3; sp++) name = name.replace(/([\u4e00-\u9fa5·「」])\s+([\u4e00-\u9fa5·「」])/g, '$1$2');

      /* 跳过太短的段（可能只是文档总标题） */
      if (body.length < 5 && !titleMatch) return;
      /* 有标题但正文为空 = 纯结构性章标题（一、世界总纲）：更新章上下文后跳过 */
      if (titleMatch && !body.length) {
        if (/^#\s/.test(seg)) curChapter = name;
        return;
      }
      /* 文档首段为引导段（封面/卷首语）且无标题 → 跳过条目化（mining 兜底） */
      if (!titleMatch && seg === headingSegments[0]) return;

      /* 字段行解析：「k：v」/「k: v」（种族：人类 / 位置：东部海岸 / 持有者：艾莉娅…）
         字段行从正文中剥离（避免与正文重复），同时用字段投票决定类型 */
      var fields = {};
      var fieldVotes = {};
      var kept = [];
      body.split('\n').forEach(function (ln) {
        /* 英文字段名可以带一个空格（Controlled by: …） */
        var fm = ln.match(/^\s*([^\s：:]{1,8})\s*[:：]\s*(.{1,80})\s*$/) || ln.match(/^\s*([A-Za-z][A-Za-z]* [A-Za-z][A-Za-z]*)\s*[:：]\s*(.{1,80})\s*$/);
        if (fm && !/^(标签|注意|备注|说明|提示|note|notes|example|e\.g\.)$/i.test(fm[1])) {
          var fk = fm[1].trim(), fv = fm[2].trim();
          if (fk && fv && !/[。！？!?]/.test(fv)) {
            var fkLow = fk.toLowerCase();
            if (fk === '名称' || fk === '名字' || fk === '本名' || fk === '全名' || fkLow === 'name' || fkLow === 'full name') {
              if (!titleMatch) name = name || fv;
              return;
            }
            fields[fk] = fv;
            /* 「类型/分类/类别」字段的值直接决定类型（同义词归一，权重最高）——
               修复：此前字段名『类型』固定投给物品，导致「类型：角色」被误判为物品 */
            if (fk === '类型' || fk === '分类' || fk === '类别' || fkLow === 'type' || fkLow === 'kind' || fkLow === 'category') {
              /* 自定义类型优先：值正好是当前世界的自定义类型名 → 直接投给它 */
              if (typeNames.indexOf(fv.trim()) !== -1) {
                fieldVotes[fv.trim()] = (fieldVotes[fv.trim()] || 0) + 8;
              } else {
                const SYN = { '角色': '角色', '人物': '角色', '主角': '角色', '配角': '角色', 'npc': '角色', '地点': '地点', '场景': '地点', '城市': '地点', '地区': '地点', '阵营': '阵营', '势力': '阵营', '组织': '阵营', '门派': '阵营', '公会': '阵营', '物品': '物品', '道具': '物品', '装备': '物品', '宝物': '物品', '神器': '物品', '事件': '事件', '大事记': '事件', '历史': '事件', '战役': '事件' };
                const low = fv.trim().toLowerCase();
                let voted = false;
                for (const sk in SYN) {
                  if (low === sk || low.indexOf(sk) !== -1) { fieldVotes[SYN[sk]] = (fieldVotes[SYN[sk]] || 0) + 6; voted = true; break; }
                }
                if (!voted && TYPE_VALUE_EN[low]) fieldVotes[TYPE_VALUE_EN[low]] = (fieldVotes[TYPE_VALUE_EN[low]] || 0) + 6;
              }
            } else {
              var ft = FIELD_TYPE_MAP[fk] || FIELD_TYPE_MAP_EN[fkLow];
              if (ft) fieldVotes[ft] = (fieldVotes[ft] || 0) + 2;
            }
            return;
          }
        }
        kept.push(ln);
      });
      body = kept.join('\n').trim();

      /* 关键词匹配得分 */
      var scores = {};
      for (var type in KEYWORDS) {
        var kw = KEYWORDS[type];
        var score = 0;
        [KEYWORDS[type], KEYWORDS_EN[type]].forEach(function (list) {
          (list || []).forEach(function (k) {
            /* 英文关键词按整词匹配，避免 sea 命中 search */
            var regex = k.charCodeAt(0) < 128 ? new RegExp('\\b' + k + '\\b', 'gi') : new RegExp(k, 'gi');
            var matches = seg.match(regex);
            if (matches) score += matches.length;
          });
        });
        scores[type] = score;
      }
      /* 字段投票并入（字段是强信号，权重高于关键词） */
      for (var ft2 in fieldVotes) {
        scores[ft2] = (scores[ft2] || 0) + fieldVotes[ft2] * 3;
      }

      /* 章节类型强投票：作者用「人物档案」「七大势力」「编年史」这类章节名声明了实体类别，
       权重高于关键词（作者自己的结构是最强的分类证据），仍可被字段投票覆盖 */
      if (/人物|主角|角色/.test(curChapter)) scores['角色'] = (scores['角色'] || 0) + 4;
      if (/地图|地理|疆域|山川/.test(curChapter)) scores['地点'] = (scores['地点'] || 0) + 4;
      if (/势力|组织|阵营|教派|门派|王国list/.test(curChapter)) scores['阵营'] = (scores['阵营'] || 0) + 4;
      if (/编年史|大事记|年表|时间线/.test(curChapter)) scores['事件'] = (scores['事件'] || 0) + 4;
      CHAPTER_EN.forEach(function (c) { if (c[0].test(curChapter)) scores[c[1]] = (scores[c[1]] || 0) + 4; });

      /* 选得分最高的类型 */
      var bestType = '其他';
      var bestScore = 0;
      for (var t in scores) {
        if (scores[t] > bestScore) {
          bestScore = scores[t];
          bestType = t;
        }
      }

      /* 完全没匹配时的启发式规则 */
      if (bestScore === 0) {
        if (fields['种族'] || fields['职业'] || fields['性别']) bestType = '角色';
        else if (fields['位置'] || fields['面积']) bestType = '地点';
        else if (fields['日期'] || fields['结果']) bestType = '事件';
        else if (/人名|名字|称呼/.test(seg)) bestType = '角色';
        else if (/位于|坐标|面积/.test(seg)) bestType = '地点';
        else if (/时间|发生|事件/.test(seg)) bestType = '事件';
        else {
          /* 英文段：关键词得分相同（都是 0）时再按字段名与名字结尾判断 */
          const gEn = guessTypeEn(name, seg);
          if (gEn !== '其他') bestType = gEn;
        }
      }
      if (!dm) {
        /* 英文标题里的时间：Year 1034 of the Third Age / 1024 BCE */
        const dmEn = name.match(/\byears?\s+\d{1,5}(?:\s+of\s+(?:the\s+)?[A-Za-z][A-Za-z' ]{1,24}?)?(?=[\s,;:!?)\]]|$)|\b\d{1,5}\s*(?:BCE?|CE|AD)\b|\b[A-Za-z][A-Za-z' ]{0,24}?(?:Age|Era|Reckoning|Calendar)\s+\d{1,5}\b/i);
        if (dmEn) {
          fields['日期'] = dmEn[0].trim();
          scores['事件'] = (scores['事件'] || 0) + 4;
        }
      }

      /* 编年史行：标题里的时间提取为「日期」字段——时间线按日期真实排序，不再全是未定日期 */
      var dm = name.match(/((?:帝国历|裂痕纪元|[RE]\.?E\.?|公元|新历|神历)?\s*[0-9０-９]+\s*年(?:\s*（[^）]{1,14}）)?|元\s*年|同年前夕)/);
      if (dm) {
        fields['日期'] = dm[1].replace(/\s+/g, ' ').trim();
        scores['事件'] = (scores['事件'] || 0) + 4;
      }

      /* 提取标签 */
      var tags = [];
      var tagMatch = seg.match(/标签[：:]\s*(.+)/i) || seg.match(/^\s*tags?\s*[:：]\s*(.+)/im);
      if (tagMatch) {
        tags = tagMatch[1].split(/[,，、\s]+/).filter(function (t) { return t.length > 0 && t.length <= 10; });
      }

      var typeForce = null;
      if (bestTypeForced) { typeForce = bestTypeForced; bestType = bestTypeForced; bestTypeForced = null; }
      results.push({
        name: name,
        type: bestType,
        _typeForce: typeForce,
        body: body || seg,
        tags: tags,
        fields: fields,
        _score: bestScore + 3, /* 标题结构分：作者显式写的实体保底中置信 */
        _included: true
      });
    });

    /* 模式句挖掘：从「X 位于/是/坐落在…」句式中提取主语实体（无标题文本的主要识别手段，
     比滑窗 n-gram 干净得多） */
  var NAME_STOP_CHARS = '的了是在和与也就都不而你们我他她它这那哪个把被对于从向其或比很更最又再即当成着吧吗啊呢么由此由于且然而虽但如因为所所以还然后于是其实其实之间之间更加非常时后前里中内外进处则就皆均都也又才只更太很曾已将让使到从往于之';
  /* 组合尾缀黑名单：以这些词结尾的高频组合是通用短语而非专名 */
  var TAIL_BLOCK = ['变化', '发生', '出现', '开始', '发展', '成为', '成了', '来说', '而言', '之后', '之前', '以来', '出来', '起来', '过去', '时候', '深处', '附近', '方向', '一带', '周围', '之间', '中心', '地带', '地区', '区域', '旁边', '边上', '之中', '之内', '一边', '一角', '世界', '世世', '代代', '年年', '日日', '夜夜', '不断', '从来', '始终', '渐渐', '慢慢', '终于', '突然', '曾经', '永远', '依旧', '仍然', '边缘', '郊外', '外围', '内部', '附近'];
  /* 主语名修剪：剪掉尾缀短语与尾字虚词（"大灾变"的"变"保留，"发生变化"被剪成"发生"后丢弃） */
  function trimSubject(nm) {
    while (nm.length > 2) {
      const tail2 = nm.slice(-2);
      if (TAIL_BLOCK.indexOf(tail2) !== -1) { nm = nm.slice(0, -2); continue; }
      if (NAME_STOP_CHARS.indexOf(nm.charAt(nm.length - 1)) !== -1) { nm = nm.slice(0, -1); continue; }
      break;
    }
    return nm;
  }
  /* 主语动词表（按长度降序，同位置优先最长动词） */
  var SUBJ_VERBS = ['坐落于', '矗立于', '耸立于', '屹立于', '散布在', '分布在', '分布于', '曾经是', '曾是', '是一座座', '是一座', '是一片', '是一家', '是一场', '是一名', '是一位', '是一处', '坐落在', '坐落着', '位于', '地处', '绵延', '垄断', '统治', '掌控', '横跨', '拥有', '出产', '见证', '守护', '俯瞰着', '俯瞰', '毗邻', '临近', '远离', '控制', '连接', '矗立', '耸立', '屹立', '扼守', '镇守', '环绕', '流经', '流过', '穿过', '贯穿', '横贯', '通往', '通向', '直达', '紧邻', '相隔', '面向', '背靠', '盛产', '归属于', '隶属于', '成立于', '修建于', '兴建于', '发源于', '诞生于', '开创', '建立', '创建', '被称作', '被称为', '名为', '叫做', '改变了', '改变', '是'];
  function mineSubjectSentences(text) {
    var sents = String(text).split(/[。！？!?]+/);
    var subj = {};
    sents.forEach(function (s0) {
      var s = s0.trim();
      if (s.length < 8) return;
      /* 找句首 2~10 字范围内最早出现的动词；同位置取最长 */
      var best = -1, bestV = '';
      for (var vi = 0; vi < SUBJ_VERBS.length; vi++) {
        var i = s.indexOf(SUBJ_VERBS[vi]);
        if (i < 2 || i > 10) continue;
        if (best === -1 || i < best || (i === best && SUBJ_VERBS[vi].length > bestV.length)) { best = i; bestV = SUBJ_VERBS[vi]; }
      }
      if (best === -1) return;
      var nm = trimSubject(s.slice(0, best).split(/[，。、；：！？"'「『]/)[0]);
      if (/从未|不曾|已经|曾经|仍然|依旧|永远|从来|依然|忽然|突然|正在|即将|快要|终于|渐渐|慢慢|一直|始终|暂时|暂时|先前|此前|此前|此后|后来|随后|接着|最终|最后|最初|起初|当初/.test(nm)) return; /* 名字是带副词的从句而非专名 */
      if (isNonGeoName(nm)) return;
      if (nm.length < 2) return;
      if (NAME_STOP_CHARS.indexOf(nm.charAt(nm.length - 1)) !== -1) return; /* 尾字虚词剪掉 */
      if (nm.charAt(0) === '是' || nm.charAt(0) === '在') return;
      (subj[nm] = subj[nm] || []).push(s + '。');
    });
    return Object.keys(subj).map(function (k) {
      return { name: k, sents: subj[k].slice(0, 4) };
    }).filter(function (e) { return e.sents.join('').length > 8; });
  }

  /* 按上下文猜类型（人称证据优先 → 角色；再地点/阵营/物品/事件） */
  function guessType(name, ctx) {
    if (/(女王|国王|公主|王子|大主教|主教|公爵|伯爵|男爵|侯爵|亲王|领主|大公|夫人|陛下)$/.test(name)) return '角色';
    if (/[她他]的|[她他它是]是|是一位|是一名|年轻时|老者|少女|少年|出身于|出生于.*家庭/.test(ctx) && !/港|城|镇|村|山|林|河|岛|堡/.test(name)) return '角色';
    if (/[港湾山岭峰崖森林林漠沙滩湖泊河城村镇岛礁码头海岬泉瀑海峡原泽野谷洲井殿庙祠寺堂壁隘关桥门塬坝渠丘坡巅礁林]/.test(name) || /位于|坐落|港口|城市|海峡/.test(ctx)) return '地点';
    if (/王国|帝国|公会|商会|教团|教会|公国|诸邦|商盟|骑士|联盟|部族|部落|氏族|军团|议会|学院|神殿|圣殿|寺庙|王庭|朝廷|势力|组织/.test(name + ctx)) return '阵营';
    if (/剑|杖|书|石|杯|珠|神器|宝物|罗盘|护符|铠甲|戒指|卷轴/.test(name + ctx)) return '物品';
    if (/战争|叛乱|灾难|婚礼|加冕|毁灭|诞生|起义|签署|条约|纪元|爆发|陨落/.test(ctx)) return '事件';
    return guessTypeEn(name, ctx);
  }

  /* 英文名字与正文的类型线索：名字结尾最可靠，其次人名头衔，正文关键词按出现次数计分 */
  function guessTypeEn(name, ctx) {
    const s = String(name || ''), c = String(ctx || '');
    if (!/[A-Za-z]{2,}/.test(s + c)) return '其他';
    if (EN_EVENT_NAME.test(s)) return '事件';
    if (EN_ITEM_END.test(s)) return '物品';
    if (EN_ORG_END.test(s)) return '阵营';
    if (EN_GEO_END.test(s)) return '地点';
    if (EN_PERSON_TITLE.test(s)) return '角色';
    const count = function (re, text) { const m = text.match(new RegExp(re.source, re.flags.indexOf('g') === -1 ? re.flags + 'g' : re.flags)); return m ? m.length : 0; };
    const hits = [
      ['阵营', count(/\b(?:guild|alliance|empire|kingdom|republic|legion|cult|sect|clan|tribe|faction|council|members|headquarters|leader|charter|creed|doctrine|allegiance|brotherhood|consortium|syndicate|league)\b/gi, c)],
      ['地点', count(/\b(?:city|town|village|harbor|harbour|port|forest|mountains?|river|lake|island|isle|castle|fortress|tower|temple|tavern|mine|coast|bay|valley|region|climate|terrain|population|located|stands|lies|capital|district|walls|gate|bridge)\b/gi, c)],
      ['物品', count(/\b(?:sword|shield|bow|axe|hammer|dagger|staff|wand|scroll|potion|amulet|armor|armour|helmet|cloak|ring|necklace|gem|relic|artifact|blade|crown|orb|tome|compass|enchanted|forged|crafted|wielded|heirloom)\b/gi, c)],
      ['事件', count(/\b(?:war|battle|conflict|rebellion|revolution|siege|assassination|treaty|pact|coronation|disaster|plague|famine|cataclysm|catastrophe|meteor|outbreak|festival|expedition|aftermath|consequences|erupted|massacre|uprising)\b/gi, c)],
      ['角色', count(/\b(?:born|childhood|son|daughter|father|mother|brother|sister|wife|husband|apprentice|mentor|teacher|friend|rival|personality|appearance|age|race|class|occupation|skills?|abilities|she|he|her|his|him|they|their)\b/gi, c)]
    ];
    let best = '其他', bestN = 0;
    hits.forEach(function (h) { if (h[1] > bestN) { bestN = h[1]; best = h[0]; } });
    return best;
  }

  /* 通用泛称黑名单：这些高频词不是专名 */
  var GENERIC_NAME_RE = /^(?:老人|老者|男人|女人|男子|女子|少年|少女|青年|中年|孩子|小孩|众人|大家|人群|路人|士兵|卫兵|守卫|商人|旅人|村民|居民|船员|水手|学徒|弟子|他们|我们|你们|自己|这位|那位|什么|如何|今天|昨天|明天|现在|过去|未来|世界|地方|位置|方向|时候|瞬间|刹那|一切|所有|整个|这里|那里|哪里|东西|东西|话|声音|身影|目光|眼神|表情|语气|生活|故事|历史|传说|秘密|力量|命运|时代|清晨|夜晚|白天|黄昏|黎明|夜晚|正午|午后|深夜)$/;
  /* 地理 / 组织后缀（长后缀在前，保证贪心匹配最长） */
  var GEO_SUFFIX = '山脉|群岛|半岛|平原|森林|沙漠|草原|荒野|冻原|沼泽|盆地|高地|丘陵|流域|海峡|海湾|海岬|码头|大陆|王国|帝国|公国|联盟|公会|商会|学院|教团|神殿|圣殿|寺庙|议会|军团|部落|氏族|遗迹|遗址|要塞|堡垒|关隘|城|镇|村|港|山|峰|岭|谷|河|江|湖|海|岛|林|溪|泉|湾|滩|崖|桥|塔|门|关|洲|市';
  var ORG_SUFFIX = /(王国|帝国|公国|联盟|公会|商会|学院|教团|神殿|圣殿|寺庙|议会|军团|部落|氏族)$/;
  /* 前缀类排除虚词/指示词/标点：避免「少年在暮色森+林」这类吞虚词匹配消耗真名 */
  var GEO_PREFIX_CLS = '[^的了是在着有个座条位于们这那哪个之其该每另各此她它，。、；：！？（）【】《》"\'\'\\s\\d]';
  var GEO_TOKEN_RE = new RegExp(GEO_PREFIX_CLS + '{1,6}(?:' + GEO_SUFFIX + ')', 'g');
  var GEO_END_RE = new RegExp('(?:' + GEO_SUFFIX + ')$'); /* 非全局副本：供 test 用（/g 正则有 lastIndex 陷阱） */
  var OBJ_VERBS = '来到|抵达|进入|回到|离开|路过|途经|经过|前往|赶往|逃往|迁往|定居于|隐居于|藏身于|驻扎在|驻扎于|生活在|困在|葬身于|死于|接近|靠近|冲向|飞向|驶向|奔赴|退往|撤往';
  var SPEECH_VERBS = '说道|问道|答道|喊道|叫道|笑道|叹道|骂道|吼道|低声道|轻声道|沉声道|淡淡道|苦笑道|开口道|喃喃道|喃喃|嘀咕|呢喃|低语|开口|点头|摇头|皱眉|说|道';

  /* 后缀词挖掘：全文出现 ≥2 次的「XX城/镇/港/山/王国…」高频地名/组织名（高精度） */
  function mineSuffixTokens(text) {
    var t = String(text);
    var cnt = {};
    var m;
    GEO_TOKEN_RE.lastIndex = 0;
    while ((m = GEO_TOKEN_RE.exec(t))) {
      var tok = m[0];
      if (/^[这那哪之其该每另各此]/.test(tok)) continue; /* 指示词开头的不是专名 */
      if (/[的了在是了着有个座条位们]./.test(tok) || /[的了在是了着有个座条位们]/.test(tok.slice(0, -1))) continue; /* 中间含虚词的不是专名 */
      if (GENERIC_NAME_RE.test(tok)) continue;
      cnt[tok] = (cnt[tok] || 0) + 1;
    }
    return Object.keys(cnt).map(function (k) {
      return { name: k, freq: cnt[k], type: ORG_SUFFIX.test(k) ? '阵营' : '地点', sents: [] };
    }).filter(function (e) { return e.freq >= 2 && !isNonGeoName(e.name); })
      .sort(function (x, y) { return y.freq - x.freq; }).slice(0, 15);
  }

  /* 宾语挖掘：「来到/抵达/生活在 X」——叙事中的移动动词宾语（人物到达的地方） */
  function mineObjectMentions(text) {
    var sents = String(text).split(/[。！？!?]+/);
    var found = {};
    var re = new RegExp('(?:' + OBJ_VERBS + ')([\u4e00-\u9fa5·A-Za-z0-9]{2,10})', 'g');
    sents.forEach(function (s) {
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        var nm = trimSubject(m[1]);
        if (!nm || nm.length < 2) continue;
        if (GENERIC_NAME_RE.test(nm)) continue;
        if (isNonGeoName(nm)) continue;
        if (/^[他她它你我谁]/.test(nm)) continue;
        if (!found[nm]) found[nm] = { name: nm, freq: 0, sents: [] };
        found[nm].freq++;
        if (found[nm].sents.length < 3 && found[nm].sents.indexOf(s) === -1) found[nm].sents.push(s + '。');
      }
    });
    return Object.keys(found).map(function (k) { return found[k]; })
      .filter(function (e) { return e.freq >= 2 || GEO_END_RE.test(e.name); })
      .sort(function (x, y) { return y.freq - x.freq; }).slice(0, 10);
  }

  /* 说话人挖掘：「X 说/道/笑道」——小说中出现说话行为的主语大概率是角色（最高精度的人物信号） */
  var TITLE_PREFIX = /^(?:大|老|小)?(?:主教|祭司|法师|牧师|德鲁伊|骑士|团长|副会长|会长|院长|副院长|船长|将军|统帅|大臣|宰相|长老|大长老|爵士|侯爵|伯爵|男爵|公爵|亲王|王子|公主|国王|女王|皇帝|皇后|陛下|殿下|大人|夫人|小姐|少爷|先生|女士|师傅|师父|师尊|导师|教官|队长|副队长|首领|头领|族长|家主|掌门|长老)+(?=[\u4e00-\u9fa5]{2,})/;
  /* 咬牙/低头等伴随动作短语 → 统一替换成「着」，避免吞进名字 */
  var GESTURE_RE = /咬着牙|咬了咬牙|红着脸|低着头|抬起头|低下头|闭上眼|睁开眼|叹了口气|叹口气|深吸一口气|顿了顿|想了想|沉默了片刻|笑了笑|苦笑了一下|点了点头|点了点头/g;
  function mineSpeechSubjects(text) {
    var t = String(text).replace(GESTURE_RE, '着');
    var cnt = {}, ex = {};
    var re = new RegExp('([\u4e00-\u9fa5·A-Za-z0-9]{2,8}?)[着了]{0,2}(?:' + SPEECH_VERBS + ')(?:[：:""「『，。！？]|$)', 'g');
    var m;
    while ((m = re.exec(t))) {
      var nm = trimSubject(m[1]);
      if (!nm || nm.length < 2) continue;
      nm = nm.replace(TITLE_PREFIX, ''); /* 老祭司莫瑞斯 → 莫瑞斯 */
      if (!nm || nm.length < 2) continue;
      if (GENERIC_NAME_RE.test(nm)) continue;
      if (isNonGeoName(nm)) continue;
      if (/^[他她它你我谁这那]/.test(nm)) continue;
      if (/[的地得着了过是在则就都也]/.test(nm.charAt(nm.length - 1))) continue;
      cnt[nm] = (cnt[nm] || 0) + 1;
      if (!ex[nm]) ex[nm] = [];
      if (ex[nm].length < 2) ex[nm].push(m[0]);
    }
    return Object.keys(cnt).map(function (k) {
      return { name: k, freq: cnt[k], type: '角色', sents: ex[k].map(function (s) { return s + '。'; }) };
    }).filter(function (e) { return e.freq >= 2 || (e.freq === 1 && e.name.length <= 4); })
      .sort(function (x, y) { return y.freq - x.freq; }).slice(0, 12);
  }

    /* 召回兜底：标题/首行识别不足 15 条时，用四路句式挖掘从正文补实体
       （主语句式 → 地理后缀高频词 → 移动动词宾语 → 说话人高频名），总上限 40 */
    if (results.length < 15 && text.length > 400) {
      var mined = 0, MINE_CAP = 40;
      function pushMined(e, type, score) {
        if (mined >= MINE_CAP) return;
        if (/[「」『』《》]/.test(e.name) || /^第.+[幕章回节场]/.test(e.name)) return; /* 剧情幕次/带引号的非专名 */
        var dup = results.some(function (r) {
          var a = normName(r.name), b = normName(e.name);
          return a === b || (a.length > 1 && b.length > 1 && (a.indexOf(b) !== -1 || b.indexOf(a) !== -1));
        });
        if (dup) return;
        var body = (e.sents || []).join('\n').trim();
        results.push({ name: e.name, type: type || guessType(e.name, body || e.name), body: body, tags: [], fields: {}, _score: score, _included: true });
        mined++;
      }
      /* ① 主语句式（原有，最高精度） */
      mineSubjectSentences(text).slice(0, 24).forEach(function (e) {
        var body = e.sents.join('\n').trim();
        if (body.length < 8) return;
        pushMined(e, null, 3); /* 主语句式高精度 */
      });
      /* ② 地理/组织后缀高频词（全文 ≥2 次） */
      mineSuffixTokens(text).forEach(function (e) { pushMined(e, e.type, 3); }); /* 高频后缀词高精度 */
      /* ③ 移动动词宾语（到达/生活在…） */
      mineObjectMentions(text).forEach(function (e) { pushMined(e, guessType(e.name, (e.sents || []).join('')), 2); });
      /* ④ 说话人高频名 → 角色 */
      mineSpeechSubjects(text).forEach(function (e) { pushMined(e, '角色', e.freq >= 2 ? 3 : 1); }); /* 多次说话=高置信 */
    }

    /* 后缀类型终审：名字后缀强类型信号（跨来源投票纠偏）；带 · 前缀的复合区域名不参与 */
    results.forEach(function (r) {
      var nm = r.name || '';
      if (nm.indexOf('·') !== -1 || nm.indexOf('・') !== -1) return;
      if (/(公会|商会|教会|王国|帝国|公国|军团|议会|学院|教团|联盟|部落|氏族|诸邦|组织|商队|骑士团|使团)$/.test(nm)) r.type = '阵营';
      else if (/(女王|国王|公主|王子|大主教|主教|公爵|伯爵|男爵|侯爵|亲王|领主|大公|夫人|陛下)$/.test(nm)) r.type = '角色';
      else if (/(律|禁法|禁术|守誓|法则|戒律|之约|计划)$/.test(nm)) { if (r.type === '物品' || r.type === '地点') r.type = '其他'; }
    });

    /* 结构性 junk 过滤 + 类型修正 */
    results = results.filter(function (r) {
      if (!r.name) return false;
      if (r.name.indexOf('→') !== -1) return false;                 /* 道路/路线标题不是实体 */
      if (/^(时间|事件|术语|路线|同年前夕)$/.test(r.name)) return false; /* 表头行 */
      /* 编年史年份行（帝国历 727 年 / R.E. 12 年 / 裂痕纪元 元年）→ 事件 */
      if (/(帝国历|纪元|R\.?E\.?|公元)|元\s*年|同\s*年/.test(r.name) || /[0-9０-９]+\s*年/.test(r.name)) r.type = '事件';
      return true;
    });

    /* 去重合并 + 章节标题过滤 */
    return filterNonGeo(mergeItems(results));
  }
  root.WFAnalyze = {
    ruleAnalyze: ruleAnalyze,
    expandMdTables: expandMdTables,
    mergeItems: mergeItems,
    filterNonGeo: filterNonGeo,
    normName: normName,
    isNonGeoName: isNonGeoName,
  };
})(typeof self !== 'undefined' ? self : this);
