/* ============ 示例世界丰富化：首次加载时注入深度内容 ============ */
(function () {
  /* 英文界面：示例世界换成英文内容（名称、条目、关系一一对应） */
  const EN_SAMPLE = (typeof WF !== 'undefined' && WF.lang !== 'zh' && window.WF_I18N && WF_I18N.en && WF_I18N.en['@content'] && WF_I18N.en['@content'].sample) || null;
  const RICH_ENTRIES = EN_SAMPLE ? EN_SAMPLE.entries : [
  {
    "name": "艾莉娅·晨风",
    "type": "角色",
    "tags": [
      "主角",
      "人类",
      "法师"
    ],
    "fields": {
      "种族": "人类",
      "职业": "大法师",
      "年龄": "28",
      "阵营": "秘银商会"
    },
    "body": "## 外貌\n银白长发及腰，琥珀色眼眸。穿深紫色法师袍，腰间挂着家传的青铜罗盘。\n\n## 性格\n外冷内热，话少但每句都分量十足。对信任的人会展现意外的温柔。\n\n## 背景\n出身晨风港渔民家庭，十二岁那年目睹流星坠落龙脊山脉，从此觉醒魔法天赋。被秘银商会前任会长收为弟子。\n\n## 目标\n追查大灾变的真相，阻止商会的黑暗计划。"
  },
  {
    "name": "埃德温·黑帆",
    "type": "角色",
    "tags": [
      "反派",
      "前会长"
    ],
    "fields": {
      "种族": "人类",
      "职业": "前秘银商会会长",
      "年龄": "54",
      "阵营": "秘银商会(已叛离)"
    },
    "body": "## 外貌\n灰白短发，左脸有一道从眉骨到下颌的旧疤。常年穿黑色商会礼服。\n\n## 性格\n城府极深，善于操纵人心。表面温文尔雅，实则冷酷无情。\n\n## 背景\n曾将秘银商会带到鼎盛，但在一次龙脊山脉远征中发现了某种远古力量，从此性格大变。将会长之位\"让\"给傀儡后暗中操控。\n\n## 目标\n利用大灾变的遗产重塑世界秩序。"
  },
  {
    "name": "凯恩·石拳",
    "type": "角色",
    "tags": [
      "盟友",
      "矮人",
      "战士"
    ],
    "fields": {
      "种族": "矮人",
      "职业": "铁匠/战士",
      "年龄": "142",
      "阵营": "无"
    },
    "body": "## 外貌\n棕红色大胡子编成辫子，手臂上全是锻炉烫伤的疤痕。背一把比人还高的战锤。\n\n## 性格\n豪爽暴躁，酒品极差。但对朋友肝胆相照，一旦认定绝不背弃。\n\n## 背景\n来自铁须氏族的流亡者，在晨风港开了一家铁匠铺。与艾莉娅是忘年之交，为她打造了法杖的金属部件。"
  },
  {
    "name": "月影",
    "type": "角色",
    "tags": [
      "盟友",
      "精灵",
      "游侠"
    ],
    "fields": {
      "种族": "精灵",
      "职业": "游侠/斥候",
      "年龄": "312",
      "阵营": "银月哨卫(已解散)"
    },
    "body": "## 外貌\n银灰色长发，翠绿瞳孔在暗处会微微发光。身穿 Forest 绿色皮甲，动作轻盈如猫。\n\n## 性格\n沉默寡言，警惕心极强。习惯在夜间行动，对森林了如指掌。\n\n## 背景\n最后一位银月哨卫。大灾变摧毁了精灵的家园后独自流浪，以追踪和侦察为生。"
  },
  {
    "name": "索伦·星语",
    "type": "角色",
    "tags": [
      "中立",
      "学者"
    ],
    "fields": {
      "种族": "人类",
      "职业": "星象学者",
      "年龄": "39",
      "阵营": "星语塔"
    },
    "body": "## 外貌\n瘦削，戴一副铜框单片眼镜，手指沾满墨水。总是抱着厚重的古书。\n\n## 性格\n好奇心极强，为追求知识可以不顾一切。说话文绉绉的，偶尔冒出没人听得懂的古语。\n\n## 背景\n星语塔的最后一位学者，毕生研究大灾变与星辰运行的关系。他可能是唯一知道流星真正来历的人。"
  },
  {
    "name": "星语塔",
    "type": "地点",
    "tags": [
      "学术",
      "地标"
    ],
    "fields": {
      "位置": "晨风港高处",
      "建立": "第三纪元 987 年"
    },
    "body": "## 概述\n一座摇摇欲坠的高塔，曾经是大陆上最伟大的观星之所。塔顶的青铜望远镜至今仍能运转。\n\n## 现状\n索伦·星语是唯一的居住者。塔内堆满了星图、古籍和各种奇怪的仪器。"
  },
  {
    "name": "铁须锻炉",
    "type": "地点",
    "tags": [
      "商业",
      "矮人"
    ],
    "fields": {
      "位置": "晨风港低层",
      "建立": "第三纪元 1010 年"
    },
    "body": "## 概述\n晨风港最热闹的铁匠铺，炉火日夜不熄。凯恩·石拳的手艺在港口无人不晓。\n\n## 特色\n除了常规武器护甲，凯恩还能锻造附着魔法的金属部件——这在商会垄断秘银的大环境下极为稀有。"
  },
  {
    "name": "迷雾森林",
    "type": "地点",
    "tags": [
      "危险",
      "自然"
    ],
    "fields": {
      "位置": "龙脊山脉南麓",
      "危险等级": "高"
    },
    "body": "## 概述\n龙脊山脉南麓的原始森林，终年被浓雾笼罩。大灾变后森林中出现了变异的动植物。\n\n## 危险\n- 雾中会迷失方向\n- 变异狼群在夜间出没\n- 深处有传说中的雾灵"
  },
  {
    "name": "秘银矿坑",
    "type": "地点",
    "tags": [
      "商会",
      "资源"
    ],
    "fields": {
      "位置": "龙脊山脉东段",
      "控制者": "秘银商会"
    },
    "body": "## 概述\n大陆上最大的秘银矿脉，也是商会财富与权力的根基。矿坑深达数百尺，底层似乎触及了什么不该触及的东西。\n\n## 传闻\n- 深层矿工听到了奇怪的低语\n- 大灾变当晚矿坑发出了蓝光\n- 商会封锁了最底层的入口"
  },
  {
    "name": "银月哨卫(已解散)",
    "type": "阵营",
    "tags": [
      "已解散",
      "精灵"
    ],
    "fields": {
      "状态": "已解散",
      "鼎盛时期": "约300人"
    },
    "body": "## 简介\n曾经守护龙脊山脉西麓的精灵游侠组织。大灾变中损失惨重，被迫解散。\n\n## 遗产\n月影是最后的成员。他们的巡逻路线和森林知识仍是无价之宝。"
  },
  {
    "name": "星语塔学者联盟",
    "type": "阵营",
    "tags": [
      "学术",
      "中立"
    ],
    "fields": {
      "成员": "约20人",
      "立场": "中立"
    },
    "body": "## 简介\n散布大陆各地的学者松散联盟，致力于保存大灾变前的知识。\n\n## 立场\n拒绝卷入任何势力斗争，但对分享知识持开放态度——只要你能证明自己值得信任。"
  },
  {
    "name": "晨风罗盘",
    "type": "物品",
    "tags": [
      "传家宝",
      "魔法"
    ],
    "fields": {
      "持有者": "艾莉娅·晨风",
      "类型": "魔法罗盘"
    },
    "body": "## 描述\n艾莉娅家传的青铜罗盘，表面刻着已失传的航海文字。大灾变当晚开始自行旋转，指向龙脊山脉。\n\n## 能力\n似乎能感知魔力波动。"
  },
  {
    "name": "星语者的星图",
    "type": "物品",
    "tags": [
      "关键道具",
      "学术"
    ],
    "fields": {
      "持有者": "索伦·星语",
      "类型": "古代星图"
    },
    "body": "## 描述\n一张巨大的羊皮纸星图，记录了大灾变前后百年间的星空变化。上面标注着一个 suspicious 的星座——坠星。\n\n## 重要性\n可能是理解大灾变成因的关键。"
  },
  {
    "name": "秘银商会会长遇刺",
    "type": "事件",
    "tags": [
      "政治",
      "转折"
    ],
    "fields": {
      "日期": "第三纪元 1034 年",
      "结果": "傀儡会长上台"
    },
    "body": "## 经过\n前任会长埃德温·黑帆在一次宴会中\"被刺杀\"，实际是他自导自演的退位计划。傀儡会长上台后，埃德温在幕后操控一切。\n\n## 影响\n商会政策急剧转向，开始秘密研究大灾变遗产。"
  },
  {
    "name": "精灵家园毁灭",
    "type": "事件",
    "tags": [
      "大灾变",
      "悲剧"
    ],
    "fields": {
      "日期": "第三纪元 1024 年",
      "结果": "银月哨卫解散"
    },
    "body": "## 经过\n大灾变引发的魔力风暴席卷了龙脊山脉西麓的精灵聚居地。森林燃烧了七天七夜。\n\n## 影响\n数十万精灵流离失所。银月哨卫几乎全军覆没，只有月影等少数人幸存。"
  }
];
  /* 示例世界的名字以「示例」或 Sample 开头 */
  function isSampleName(name) { return /^(示例|Sample\b)/.test(String(name || '')); }
  const RICH_RELS = EN_SAMPLE ? EN_SAMPLE.rels : [["艾莉娅·晨风","埃德温·黑帆","师徒(已反目)"],["艾莉娅·晨风","凯恩·石拳","忘年之交"],["艾莉娅·晨风","月影","战友"],["艾莉娅·晨风","索伦·星语","情报交换"],["艾莉娅·晨风","秘银商会","调查对象"],["艾莉娅·晨风","晨风港","出生地"],["埃德温·黑帆","秘银商会","幕后操控者"],["凯恩·石拳","艾莉娅晨风","挚友"],["月影","迷雾森林","栖息地"],["索伦·星语","星语塔","居住地"],["索伦·星语","星语者的星图","持有者"],["艾莉娅·晨风","晨风罗盘","持有者"],["秘银商会","秘银矿坑","控制者"]];

  /* 在应用初始化后检查并注入 */
  document.addEventListener('DOMContentLoaded', function () {
    setTimeout(async function () {
      try {
        await new Promise(r => setTimeout(r, 1500));
        if (typeof WF === 'undefined' || !WF.db) return;
        /* 清理历史污染：非示例世界里被误注入的示例条目（与内置示例同名且正文逐字一致才删，用户改过的不动） */
        try {
          const allWorlds = await WF.db.all('worlds');
          for (const w2 of allWorlds) {
            if (!isSampleName(w2.name)) continue;
            const es = (await WF.db.all('entries')).filter(e => e.worldId === w2.id);
            const victims = [];
            es.forEach(e => {
              const proto = RICH_ENTRIES.find(r => r.name === e.name);
              if (proto && (e.body || '') === (proto.body || '')) victims.push(e.id);
            });
            if (!victims.length) continue;
            await WF.db.delWhere('entries', e => victims.indexOf(e.id) !== -1);
            const relLabels = RICH_RELS.map(r => r[2]);
            await WF.db.delWhere('edges', x => x.worldId === w2.id && (victims.indexOf(x.fromId) !== -1 || victims.indexOf(x.toId) !== -1) && relLabels.indexOf(x.label) !== -1);
            console.log('[WorldForge] 已清理被误注入的示例内容（' + w2.name + '）：' + victims.length + ' 条');
          }
        } catch (eClean) { console.warn('[WorldForge] 污染清理失败:', eClean); }
        const wid = WF.app.worldId;
        if (!wid) return;
        /* 注入门禁：仅内置示例世界做示例内容兜底——绝不触碰用户自建世界 */
        const curW = await WF.db.get('worlds', wid);
        if (!curW || !isSampleName(curW.name)) return;
        const entries = await WF.db.all('entries');
        const worldEntries = entries.filter(e => e.worldId === wid);
        if (worldEntries.length >= 20) return; /* 已丰富，跳过 */
        const existing = {};
        worldEntries.forEach(e => existing[e.name] = true);
        /* 注入新条目 */
        const newEntries = [];
        RICH_ENTRIES.forEach(function (r) {
          /* 修复：数据对象属性是 name/type，此前误读 r.n/r.t（undefined）——
             导致新环境注入的 15 个条目全部 name=null */
          if (!r.name) return;
          if (existing[r.name]) return;
          const t = WF.TYPES[r.type] || WF.TYPES['其他'];
          newEntries.push({
            id: WF.uid(), worldId: wid, name: r.name, type: r.type, tags: r.tags || [],
            fields: r.fields || {}, body: r.body || '',
            cover: WF.makeCover(r.name, t.color, t.icon),
            favorite: false, createdAt: Date.now(), updatedAt: Date.now()
          });
        });
        if (!newEntries.length) return;
        await WF.db.putMany('entries', newEntries);
        /* 建立关系 */
        const nameToId = {};
        worldEntries.forEach(e => nameToId[e.name] = e.id);
        newEntries.forEach(e => nameToId[e.name] = e.id);
        const newEdges = [];
        RICH_RELS.forEach(function (rel) {
          const fromId = nameToId[rel[0]], toId = nameToId[rel[1]];
          if (!fromId || !toId) return;
          const dup = worldEntries.length && false;
          newEdges.push({ id: WF.uid(), worldId: wid, fromId: fromId, toId: toId, label: rel[2] });
        });
        if (newEdges.length) await WF.db.putMany('edges', newEdges);
        await WF.app.touchWorld();
        console.log('[WorldForge] 示例世界已丰富化：新增 ' + newEntries.length + ' 条目, ' + newEdges.length + ' 条关系');
        WF.wiki.render();
      } catch (e) { console.warn('[WorldForge] 示例丰富化失败:', e); }
    }, 1500);
  });
})();
