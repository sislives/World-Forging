/* ============ 世界锻造 · 灵感工坊（灵感碎片 / 世界观检查清单 / 灵感骰子） ============
   碎片与清单按世界隔离存于 meta('ideas_<worldId>') / meta('wbcheck_<worldId>')。 ============ */
WF.studio = (function () {

  let tab = 'ideas';        /* ideas | check | dice */
  var ideaSearch = '';      /* 碎片搜索关键词 */
  let checkStyle = 'fantasy'; /* fantasy | daily */
  let diceStyle = 'fantasy';  /* fantasy | daily */
  let cardStyle = 'fantasy';  /* fantasy | daily */
  let ideas = null, ideasForWorld = null;
  let checked = null, checkedForWorld = null;
  let lastRoll = null;

  function wid() { return WF.app.worldId; }
  function esc(s) { return WF.esc(s); }

  async function loadIdeas() {
    if (ideas && ideasForWorld === wid()) return ideas;
    ideas = (await WF.db.metaGet('ideas_' + wid())) || [];
    ideasForWorld = wid();
    return ideas;
  }
  async function saveIdeas() { await WF.db.metaSet('ideas_' + wid(), ideas || []); }
  async function loadChecked() {
    if (checked && checkedForWorld === wid()) return checked;
    checked = (await WF.db.metaGet('wbcheck_' + wid())) || [];
    checkedForWorld = wid();
    return checked;
  }
  async function saveChecked() { await WF.db.metaSet('wbcheck_' + wid(), checked || []); }

  /* ---------- 世界观检查清单（静态题库） ---------- */
  const CHECK_RULES = { group: '🌍 世界法则（奇幻/架空世界）', items: [
    ['law1', '这个世界的核心超自然规则是什么？代价是什么？'],
    ['law2', '魔法/力量的来源与上限？谁在管理它？'],
    ['law3', '有什么是这个世界绝对做不到的事？'],
    ['law4', '科技/力量的水平如何影响普通人的生活？']
  ]};
  const CHECK_RULES_DAILY = { group: '🏘️ 世界质感（日常世界）', items: [
    ['dai1', '故事舞台（城市/小镇/学校）有什么独特的气质与规矩？'],
    ['dai2', '主角的日常动线：家、学校/职场、常去的店是怎样的？'],
    ['dai3', '身边有哪些有味道的固定配角（店主、邻居、老师、常客）？'],
    ['dai4', '季节、节日、地区活动会如何影响故事节奏？']
  ]};
  const CHECK = [
    { group: '🗺️ 地理与自然', items: [
      ['geo1', '故事发生地的布局：从市中心到边缘有哪些区域？'],
      ['geo2', '重要的地点（学校/店铺/公园/事故现场）彼此距离与关系？'],
      ['geo3', '有哪些反复出现的标志性场所？'],
      ['geo4', '天气与季节变化会如何介入剧情？']
    ]},
    { group: '🏛️ 历史与关系', items: [
      ['his1', '主要角色之间过去发生过什么（恩怨、约定、误会）？'],
      ['his2', '学校/职场/社区里的权力结构与非正式圈子？'],
      ['his3', '最近发生过什么动摇日常的事件？'],
      ['his4', '有哪些被掩盖的往事（可做伏笔）？']
    ]},
    { group: '🗿 文化与氛围', items: [
      ['cul1', '角色的口头禅、流行语、聊天话题？'],
      ['cul2', '他们吃什么、玩什么、追什么？'],
      ['cul3', '节日、考试季、假期等时间节点？'],
      ['cul4', '有哪些独特的仪式感（放学后的散步、周末的聚餐）？']
    ]},
    { group: '💰 经济与日常', items: [
      ['eco1', '角色们的零花钱/工资水平？能负担什么？'],
      ['eco2', '日常开销与打工/工作的细节？'],
      ['eco3', '家庭结构：和谁住、家里什么氛围？'],
      ['eco4', '上学/上班路上有什么固定见闻？']
    ]}
  ];

  /* ---------- 灵感骰子词库（奇幻/冒险 与 日常/现实 两套） ---------- */
  const DICE_FANTASY = [
    ['触发事件', ['一位陌生人到来', '一封没有署名的信', '禁地的大门被打开', '一场禁忌仪式失败', '一批货物离奇失踪', '一场迟到的婚礼', '多年未见的老友重逢', '夜空出现异象', '一张通缉令贴满全城', '村里的孩子接连做同一个梦', '井水在一夜之间变红', '一位贵族当街乞讨']],
    ['核心冲突', ['谎言即将被拆穿', '两方争夺同一件东西', '旧怨在新的土壤重燃', '上级的命令违背良心', '隐藏的身份暴露在即', '关键资源即将耗尽', '誓言与欲望背道而驰', '最信任的盟友倒戈', '秘密被不该知道的人目击', '一场误会越描越黑', '救人还是救己只能选一']],
    ['转折方向', ['真相反转：受害方才是布局者', '牺牲者以意料之外的方式归来', '敌人成了唯一的盟友', '胜利同时埋下更大的祸根', '时间比想象的少得多', '隐藏的血脉/身世揭晓', '死去的人留下活着的遗嘱', '因果倒转：因在果之后', '毕生的信念当场崩塌', '幕后的敌人比想象中庞大得多']]
  ];
  const DICE_DAILY = [
    ['触发事件', ['转学生突然出现', '一条深夜发来的短信', '社团面临废部', '捡到一本别人的日记', '常去的奶茶店要关门', '青梅竹马说要搬家', '学园祭筹备开始', '天台的门忘了锁', '兼职排班表突然变更', '班里开始流传一张纸条', '修学旅行分组公布', '家里的店来了新常客']],
    ['核心冲突', ['告白被当成了玩笑', '约定与重要考试撞期', '社团预算被砍到零', '好友喜欢上同一个人', '家人反对继续社团', '兼职与排练时间冲突', '谣言在班级里传开', '秘密被同学发现', '两人竞选同一个职位', '毕业倒计时带来的不安', '与父母的期望背道而驰', '竞赛的对手是最好的朋友']],
    ['转折方向', ['误会的源头竟是善意', '暗恋的人其实早就知道', '看似冷漠的人最贴心', '输掉比赛却赢得更重要的东西', '要搬家的人决定留下', '日记的主人另有其人', '老师当年也是废部社团的成员', '一场大吵让关系更近了一步', '名额意外落到了自己头上', '最平凡的日常里藏着小小的奇迹']]
  ];
  /* 英文界面：两套词库换成英文，结构相同（格子与类别仍用中文键，只换内容和显示） */
  const EN_BANKS = WF.lang === 'zh' ? null : {
    diceFantasy: [
      [
        "Trigger",
        [
          "A stranger arrives",
          "An unsigned letter",
          "The gates of a forbidden place swing open",
          "A forbidden ritual fails",
          "A shipment vanishes without trace",
          "A wedding that starts too late",
          "An old friend turns up after years away",
          "Something strange appears in the night sky",
          "Wanted posters cover the city",
          "The village children keep having the same dream",
          "The well water turns red overnight",
          "A noble begs in the street"
        ]
      ],
      [
        "Core conflict",
        [
          "A lie is about to be exposed",
          "Two sides want the same thing",
          "An old grudge flares up in new ground",
          "An order from above goes against conscience",
          "A hidden identity is about to come out",
          "A vital resource is running out",
          "An oath pulls against a desire",
          "The most trusted ally changes sides",
          "The wrong person witnesses a secret",
          "A misunderstanding grows worse with every explanation",
          "Save another or save yourself: only one is possible"
        ]
      ],
      [
        "Turn",
        [
          "The truth is reversed: the victim was the one pulling the strings",
          "The one who was lost returns in a way nobody expected",
          "The enemy becomes the only ally",
          "Victory plants the seed of a greater disaster",
          "There is far less time than anyone thought",
          "A hidden bloodline or parentage comes to light",
          "The dead leave behind a living will",
          "Cause and effect swap places: the effect comes first",
          "A lifelong belief collapses on the spot",
          "The enemy behind it all is far bigger than anyone imagined"
        ]
      ]
    ],
    diceDaily: [
      [
        "Trigger",
        [
          "A new student appears out of nowhere",
          "A text message arrives late at night",
          "The club is about to be shut down",
          "Someone finds a diary that is not theirs",
          "The usual tea shop is closing",
          "A childhood friend says they are moving away",
          "Preparations for the school festival begin",
          "The rooftop door was left unlocked",
          "The part-time shift rota changes without warning",
          "A note starts going round the class",
          "The groups for the school trip are announced",
          "The family shop gets a new regular"
        ]
      ],
      [
        "Core conflict",
        [
          "A confession is taken as a joke",
          "A promise clashes with an important exam",
          "The club budget is cut to nothing",
          "Two friends fall for the same person",
          "The family wants the club to stop",
          "Part-time shifts clash with rehearsals",
          "A rumor spreads through the class",
          "A classmate discovers the secret",
          "Two people run for the same post",
          "Graduation is getting closer, and so is the unease",
          "What they want goes against their parents' hopes",
          "The rival in the contest is their best friend"
        ]
      ],
      [
        "Turn",
        [
          "The misunderstanding began with kindness",
          "The person they liked knew all along",
          "The one who seems cold cares the most",
          "Losing the match wins something that matters more",
          "The one who was moving away decides to stay",
          "The diary belongs to someone else",
          "The teacher was in a club that was shut down too",
          "A big row brings them closer",
          "The place falls to them by chance",
          "The most ordinary day hides a small miracle"
        ]
      ]
    ],
    card: {
      "姓名": [
        "Aveline Thorne",
        "Corvin Ashford",
        "Liora Vane",
        "Kael Dunmore",
        "Wren Halvard",
        "Sera Nightingale",
        "Edmund Hale",
        "Isolde Marsh",
        "Rowan Blackwood",
        "Petra Ironquill",
        "Ossian Vale",
        "Maera Duskwell",
        "Tobias Fenwick",
        "Nell Copperfield",
        "Ansel Gray",
        "Vesper Linden",
        "Hadrian Wolfe",
        "Odile Fairweather",
        "Cassian Rook",
        "Briony Harrow"
      ],
      "身份": [
        "wandering swordmaster",
        "court apothecary",
        "border scout",
        "impoverished noble",
        "caravan guard",
        "priest of a forbidden faith",
        "academy auditor",
        "bounty hunter",
        "ferry keeper",
        "innkeeper at a way station",
        "blacksmith's apprentice",
        "traveling bard",
        "imperial tax collector",
        "gardener of rare herbs",
        "tomb robber",
        "harbor customs officer",
        "village healer",
        "stage fighter in a theater troupe",
        "pawnbroker",
        "guide for a merchant train"
      ],
      "外貌": [
        "long silver-white hair and a mole at the corner of the left eye",
        "bronze skin and arms covered in old scars",
        "thin and pale, with calluses on the fingertips",
        "fiery red curls and a face full of freckles",
        "one eye, covered by a bone patch",
        "tall and stooped, with a voice like a bell",
        "white hair at a young age and a weathered face",
        "an old burn across one side of the face",
        "a silver ring on every finger",
        "a family tattoo at the collarbone",
        "always veiled, showing only the eyes",
        "missing the top joint of one little finger",
        "tiny bells wound into the hair that chime when walking",
        "a slight limp but a perfectly steady step",
        "eyes of an unusual color",
        "an old arrow scar across the brow",
        "small in build but remarkably agile",
        "never without a pair of worn gloves"
      ],
      "性格": [
        "hearty on the surface, suspicious underneath",
        "quiet, but fiercely protective of their own",
        "proud of their talent and unable to stand anyone better",
        "timid in the way of someone too kind",
        "drinks like a fish and never gets drunk",
        "holds grudges but keeps their word",
        "seems cowardly and is in fact frighteningly calm",
        "controlling, and insists on doing everything personally",
        "kind but stubborn to the point of obsession",
        "careless about everything, frightening when serious",
        "values the rules more than their life",
        "says exactly what each listener wants to hear",
        "impossibly stubborn about promises",
        "slow to warm up and quick with a sharp tongue",
        "a born onlooker",
        "stingy with money, lavish with friends",
        "driven to win down to the bone"
      ],
      "愿望": [
        "find the sister lost years ago",
        "buy back the family's old house",
        "see the legendary inland sea with their own eyes",
        "make someone apologize properly for what happened back then",
        "save enough to open a shop of their own",
        "be accepted by their home town again",
        "learn how their teacher really died",
        "live without the family name",
        "live to eighty",
        "leave a name in the royal chronicles",
        "protect the companions they have now",
        "find out who they really are",
        "win back what was taken from their school, piece by piece",
        "die in the land closest to home"
      ],
      "秘密": [
        "cannot read",
        "carries the birthmark from a wanted poster",
        "stole from an employer and never paid it back",
        "is the child of an enemy spy",
        "has been deaf in the right ear for three years",
        "signed a contract that must never be mentioned",
        "keeps a banned book hidden",
        "sends money to an enemy every month in secret",
        "has never told anyone their real name",
        "once survived a battle by playing dead",
        "knows a little forbidden witchcraft",
        "owes a fortune to a loan shark",
        "has a right hand that is not their own",
        "saw something they should never have seen"
      ]
    },
    cardDaily: {
      "姓名": [
        "Maya Chen",
        "Oliver Brooks",
        "Priya Nair",
        "Theo Lindqvist",
        "Hana Sato",
        "Lucas Ferreira",
        "Amara Okafor",
        "Finn Gallagher",
        "Sofia Marino",
        "Ethan Walsh",
        "Leila Haddad",
        "Noah Kim",
        "Chloe Dubois",
        "Mateo Alvarez",
        "Zoe Bennett",
        "Arjun Mehta",
        "Grace Osei",
        "Leo Tanaka"
      ],
      "身份": [
        "transfer student",
        "university club president",
        "community librarian",
        "night clerk at a convenience store",
        "coffee shop trainee",
        "student nurse",
        "courier",
        "primary school teacher",
        "freelance illustrator",
        "kitchen hand",
        "junior programmer",
        "community volunteer",
        "flower shop owner",
        "radio editor",
        "repair shop apprentice",
        "graduate studying for exams"
      ],
      "外貌": [
        "shoulder-length hair and thin-rimmed glasses",
        "curly hair and freckles across the nose",
        "usually in a denim jacket washed almost white",
        "neat short hair and dimples when smiling",
        "always carrying an old canvas bag",
        "lightly tanned, with a watch-shaped mark on the wrist",
        "a fringe that always covers the eyebrows",
        "fingertips stained with paint that will not wash off",
        "untidy hair and faint shadows under the eyes",
        "tall, and used to walking with head down",
        "usually in a baseball cap, with spotless shoes",
        "tidy cuffs and a work badge pinned to the chest",
        "a scar on the cheek from childhood",
        "usually in sportswear, with a plaster on one hand"
      ],
      "性格": [
        "slow to warm up, but remembers friends' little habits",
        "speaks plainly, then worries about having hurt someone",
        "lists everything first and still procrastinates sometimes",
        "laughs easily in company and goes quiet when alone",
        "competitive, but congratulates a rival sincerely",
        "bad at saying no and learning to set limits",
        "complains about the trouble and acts faster than anyone",
        "gets nervous easily but prepares with great care",
        "loves joking and takes promises seriously",
        "looks after others and rarely asks for help",
        "shy with strangers and talkative with friends",
        "thrifty, but saves up for what they love"
      ],
      "愿望": [
        "get into the university of their choice",
        "save the deposit for a place of their own",
        "open a neighborhood coffee shop",
        "help the family's little shop through hard times",
        "hold a first solo exhibition",
        "get back in touch with a friend lost years ago",
        "get one chance to perform properly",
        "find a job that leaves room for life",
        "take their parents on a trip",
        "learn to turn down unreasonable overtime",
        "take the club to the stage before graduation",
        "finish a first half marathon",
        "say the apology that was put off for too long",
        "get a story of their own published"
      ],
      "秘密": [
        "is quietly preparing to change course and has not told the family",
        "runs an anonymous art account with a modest following",
        "still keeps the note a friend wrote before moving away",
        "lost a borrowed book and never dared admit it",
        "practices singing every week while claiming not to like singing",
        "is saving for a hearing aid for a family member",
        "once failed an exam and has pretended not to care",
        "has secretly applied for a job in another city",
        "wrote that unsigned thank-you letter",
        "has been working a second job at weekends",
        "says they do not want to enter, but the form was filled in long ago",
        "feeds the neighbor's stray cat and hides it from a flatmate who fears cats"
      ]
    }
  };
  function dicePool() {
    if (EN_BANKS) return diceStyle === 'daily' ? EN_BANKS.diceDaily : EN_BANKS.diceFantasy;
    return diceStyle === 'daily' ? DICE_DAILY : DICE_FANTASY;
  }

  function roll() {
    const parts = dicePool().map(function (group) {
      const arr = group[1];
      return arr[Math.floor(Math.random() * arr.length)];
    });
    lastRoll = { parts: parts, text: WF.t('「{0}」＋「{1}」→ {2}。', parts[0], parts[1], parts[2]) };
    return lastRoll;
  }

  /* ---------- 人设抽卡（六格随机 + 锁定重抽，奇幻 / 日常词库） ---------- */
  const CARD_SLOTS = ['姓名', '身份', '外貌', '性格', '愿望', '秘密'];
  const CARD_POOLS = {
    '姓名': ['苏映雪', '沈砚', '洛九歌', '祁无咎', '顾青梧', '云归晚', '温既明', '薛惊鸿', '纪停云', '裴少淮', '阮眠', '谢重楼', '虞清欢', '商陆', '宫辞', '桑晚意', '霍去疾', '秦九章', '闻人夜', '白鹭洲'],
    '身份': ['流浪剑客', '宫廷药师', '边境哨官', '没落贵族', '商队护卫', '异教祭司', '学院旁听生', '赏金猎人', '渡口船娘', '驿站掌柜', '铁匠学徒', '吟游诗人', '帝国税吏', '灵植园丁', '遗迹盗掘者', '港口缉私官', '山村巫祝', '戏班武生', '当铺朝奉', '马帮向导'],
    '外貌': ['银白色长发，左眼角有泪痣', '古铜肤色，满臂旧疤', '纤瘦苍白，指尖有薄茧', '火红卷发，一脸雀斑', '独眼，戴骨质眼罩', '高大驼背，声如洪钟', '少年白，面相沧桑', '半张脸有旧烧伤', '十指皆戴银环', '锁骨有家族刺青', '常年蒙面，只露双眼', '断了一截小指', '发间缠着细铃，走路有轻响', '走路微跛却步伐极稳', '瞳色异于常人', '眉骨有一道旧箭疤', '身形矮小却异常灵活', '总戴着一副破手套'],
    '性格': ['表面豪爽，内心多疑', '沉默寡言但极护短', '恃才傲物，见不得别人比他好', '老好人式的怯懦', '嗜酒如命却千杯不醉', '记仇但讲信用', '表面胆小，实则冷静得可怕', '控制欲强，事必躬亲', '慈祥但偏执', '玩世不恭，认真起来吓人', '规矩比命重', '见人说人话，滴水不漏', '对承诺异常执拗', '慢热毒舌', '天生的旁观者', '护财如命却挥金待友', '胜负心是刻在骨子里的'],
    '愿望': ['找到失散多年的妹妹', '赎回家族抵押的老宅', '亲眼看看传说中的内海', '让某人为当年的事正式道歉', '攒钱开一间自己的铺子', '被故乡重新接纳', '查明师父的死因', '摆脱家族姓氏活下去', '活到八十岁', '在王城史册里留下名字', '护住现在这群同伴', '弄清自己到底是谁', '把师门的东西一件件找回来', '死在离家最近的土地上'],
    '秘密': ['其实不识字', '身上带着通缉令上的胎记', '偷过东家的钱，一直没还', '是敌国探子的后代', '早在三年前就聋了右耳', '签过一份不能提的卖身契', '藏着一本禁书', '每月偷偷给仇人寄钱', '真名从没告诉过任何人', '曾在战场上装死逃生', '会一点被禁止的巫术', '欠了地下钱庄一大笔债', '右手不是自己的', '见过不该看的那一幕']
  };
  const CARD_DAILY = {
    '姓名': CARD_POOLS['姓名'],
    '身份': ['高中转学生', '大学社团社长', '社区图书管理员', '便利店夜班店员', '咖啡店学徒', '实习护士', '快递员', '小学老师', '自由插画师', '餐馆帮厨', '刚入职的程序员', '社区志愿者', '花店店主', '电台编辑', '维修店学徒', '备考的应届毕业生'],
    '外貌': ['齐肩短发，戴细框眼镜', '自然卷发，鼻梁上有雀斑', '常穿洗得发白的牛仔外套', '短发利落，笑起来有酒窝', '总背着一只旧帆布包', '皮肤晒得微黑，手腕有手表晒痕', '刘海总是遮住眉毛', '指尖沾着洗不净的颜料', '头发微乱，眼下有淡淡黑眼圈', '个子高挑，走路习惯低着头', '常戴棒球帽，鞋子擦得很干净', '袖口整齐，胸前别着工作证', '脸颊有一道小时候留下的疤', '常穿运动服，手上贴着创可贴'],
    '性格': ['慢热，但会记住朋友的小习惯', '说话直率，事后又怕伤到别人', '遇事先列清单，偶尔也会拖延', '在人前爱笑，独处时安静', '好胜却愿意认真祝贺对手', '不善拒绝，正在学习表达界限', '嘴上嫌麻烦，行动总是很快', '容易紧张，准备工作却很细致', '爱开玩笑，谈到承诺很认真', '习惯照顾别人，很少主动求助', '对陌生人拘谨，对朋友话很多', '节俭，但愿意为爱好攒钱'],
    '愿望': ['考上心仪的大学', '攒够独自租房的押金', '开一家社区咖啡店', '帮家里的小店渡过难关', '完成第一场个人画展', '和多年疏远的朋友重新联系', '获得一次正式演出的机会', '找到能兼顾生活的工作', '陪父母完成一次旅行', '学会拒绝不合理的加班', '带社团完成毕业前的演出', '跑完人生第一场半程马拉松', '把拖了很久的道歉说出口', '让自己写的故事正式发表'],
    '秘密': ['悄悄准备转专业，还没告诉家人', '匿名经营着一个小有关注的绘画账号', '一直留着好友搬家前写的纸条', '曾弄丢朋友借来的书，至今没敢承认', '每周都会去练歌，却说自己不喜欢唱歌', '正在攒钱给家人买助听器', '曾经考试失利，却一直假装毫不在意', '偷偷报名了外地的招聘面试', '那封没有署名的感谢信是自己写的', '周末一直在打第二份工', '对外说不想参赛，其实报名表早就填好了', '帮邻居照顾流浪猫，却瞒着怕猫的室友']
  };
  function cardPool() {
    if (EN_BANKS) return cardStyle === 'daily' ? EN_BANKS.cardDaily : EN_BANKS.card;
    return cardStyle === 'daily' ? CARD_DAILY : CARD_POOLS;
  }
  function cardStyleLabel() { return cardStyle === 'daily' ? WF.t('日常 / 现实') : WF.t('奇幻 / 冒险'); }
  let cardDraw = null;   /* {vals:{}, locks:{}} */
  function cardRoll() {
    if (!cardDraw) cardDraw = { vals: {}, locks: {} };
    CARD_SLOTS.forEach(function (s) {
      if (!cardDraw.locks[s]) {
        const arr = cardPool()[s];
        cardDraw.vals[s] = arr[Math.floor(Math.random() * arr.length)];
      }
    });
    return cardDraw;
  }
  function cardHtml() {
    if (!cardDraw) cardRoll();
    const d = cardDraw;
    return '<div class="card collab-card">' +
      '<div class="box-label">🎴 人设抽卡 <span class="e-sub" style="margin-left:8px">点格子前的 🔒 锁定，再抽就不会动它——像抽卡一样凑出一套心动的人设</span></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
      '<button class="chip' + (cardStyle === 'fantasy' ? ' on' : '') + '" data-action="st-style" data-which="card" data-style="fantasy">🏰 奇幻 / 冒险</button>' +
      '<button class="chip' + (cardStyle === 'daily' ? ' on' : '') + '" data-action="st-style" data-which="card" data-style="daily">🏘️ 日常 / 现实</button>' +
      '</div>' +
      '<p class="e-sub" style="margin:8px 0 12px">当前风格：' + cardStyleLabel() + '。切换风格时保留锁定格（含手动改写），未锁定格按新词库重抽；生成条目的标签与补充提示按当前风格。</p>' +
      '<div style="display:flex;gap:10px;margin:12px 0;flex-wrap:wrap">' +
      CARD_SLOTS.map(function (s) {
        const locked = !!d.locks[s];
        return '<div class="pcard' + (locked ? ' pcard-lock' : '') + '" style="flex:1;min-width:170px">' +
          '<div style="display:flex;align-items:center;gap:6px"><b style="font-size:12px;opacity:.7">' + WF.t(s) + '</b>' +
          '<button class="btn small" data-action="st-card-lock" data-slot="' + s + '" title="' + (locked ? '解锁' : '锁定这一格') + '">' + (locked ? '🔒' : '🔓') + '</button></div>' +
          '<div style="margin-top:6px;font-size:13.5px;min-height:38px;cursor:text" data-action="st-card-edit" data-slot="' + s + '" title="点击手动改写这一格"><span data-wf-skip>' + esc(d.vals[s] || '…') + '</span></div></div>';
      }).join('') + '</div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
      '<button class="btn primary" data-action="st-card-roll">🎴 重抽未锁定</button>' +
      '<button class="btn" data-action="st-card-clear">🔓 全部解锁</button>' +
      '<button class="btn" data-action="st-card-toentry">📖 生成角色条目</button>' +
      '</div></div>';
  }
  WF.action('st-card-roll', function () { cardRoll(); render(); });
  WF.action('st-card-lock', function (el) {
    if (!cardDraw) cardRoll();
    const s = el.dataset.slot;
    cardDraw.locks[s] = !cardDraw.locks[s];
    render();
  });
  WF.action('st-card-clear', function () {
    if (cardDraw) cardDraw.locks = {};
    render();
  });
  /* 点击格子文字手动改写（锁定状态下也能微调） */
  WF.action('st-card-edit', async function (el) {
    if (!cardDraw) cardRoll();
    const s = el.dataset.slot;
    const res = await WF.openFormModal({
      title: WF.t('改写「{0}」', WF.t(s)),
      fields: [{ name: 'text', label: '内容（可自由发挥，不拘词库）', type: 'textarea', rows: 3, value: cardDraw.vals[s] || '', required: true }]
    });
    if (!res) return;
    cardDraw.vals[s] = String(res.text).slice(0, 120);
    render();
  });
  WF.action('st-card-toentry', async function () {
    if (!cardDraw) cardRoll();
    const v = Object.assign({}, cardDraw.vals);
    const styleLabel = cardStyleLabel();
    const styleTag = cardStyle === 'daily' ? WF.t('日常') : WF.t('奇幻');
    const growthHint = cardStyle === 'daily' ? WF.t('补充学业、工作、家庭与人际关系……') : WF.t('补充经历、阵营、冒险与立场……');
    const res = await WF.openFormModal({
      title: '📖 抽卡结果转为角色条目（' + styleLabel + '）',
      fields: [{ name: 'name', label: '角色名（可改）', required: true, value: v['姓名'] }]
    });
    if (!res || !res.name) return;
    const t = WF.TYPES['角色'];
    const body = WF.t('## 外貌\n{0}\n\n## 性格\n{1}\n\n## 愿望\n{2}\n\n## 成长空间\n（由{3}人设抽卡生成，{4}）', v['外貌'], v['性格'], v['愿望'], styleLabel, growthHint);
    const entry = {
      id: WF.uid(), worldId: wid(), name: res.name, type: '角色', tags: [WF.t('抽卡'), styleTag],
      fields: { '身份': v['身份'], '性格': v['性格'], '外貌': v['外貌'] },
      cover: WF.makeCover(res.name, t.color, t.icon),
      body: body,
      secrets: [{ id: WF.uid(), title: WF.t('秘密（抽卡生成）'), body: v['秘密'], createdAt: Date.now() }],
      favorite: false, createdAt: Date.now(), updatedAt: Date.now()
    };
    await WF.db.put('entries', entry);
    await WF.app.touchWorld();
    WF.toast(WF.t('🎴 已生成{0}角色「{1}」——秘密已自动放进伏笔 / 机密（默认模糊）', styleLabel, res.name), 'ok');
    WF.wiki.openEntry(entry.id);
  });

  /* ---------- 渲染 ---------- */
  async function render() {
    const v = document.getElementById('view-studio');
    if (!v) return;
    if (!wid()) { v.innerHTML = WF.app.noWorldHtml(); return; }
    const TABS = [['ideas', '💡 灵感碎片'], ['check', '✅ 世界观检查清单'], ['dice', '🎲 灵感骰子'], ['card', '🎴 人设抽卡']];
    let html =
      '<div class="collab-wrap" style="max-width:860px">' +
      '<div class="page-head"><h2>💡 灵感工坊</h2><p>写手的速记本与工具箱——随手记、查漏、找灵感。</p></div>' +
      '<div class="ol-tabs">' + TABS.map(function (tb) {
        return '<button class="chip' + (tab === tb[0] ? ' on' : '') + '" data-action="st-tab" data-tab="' + tb[0] + '">' + tb[1] + '</button>';
      }).join('') + '</div>';

    if (tab === 'ideas') {
      const list = await loadIdeas();
      const q = ideaSearch.toLowerCase();
      const filtered = q ? list.filter(function (i) { return i.text.toLowerCase().indexOf(q) !== -1; }) : list;
      const open = filtered.filter(function (i) { return !i.done; });
      const done = filtered.filter(function (i) { return i.done; });
      html +=
        '<div class="card collab-card">' +
        '<div class="box-label">💡 灵感碎片（' + open.length + ' 条待处理' + (done.length ? ' · ' + done.length + ' 条已消化' : '') + '）</div>' +
        '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<input type="text" id="st-idea-input" placeholder="随手记一句：一个设定、一段对话、一个画面…（Enter 快速添加）" style="flex:1">' +
        '<button class="btn primary" data-action="st-idea-add">＋ 记下</button></div>' +
        '<input type="text" id="st-idea-search" placeholder="🔍 搜索碎片…" style="margin-top:8px;width:100%" autocomplete="off" value="' + esc(ideaSearch) + '">' +
        (list.length ? '<div style="margin-top:12px">' +
          open.map(function (i) { return ideaRow(i); }).join('') +
          (done.length ? '<div class="box-label" style="margin:14px 0 8px">📥 已消化</div>' + done.map(function (i) { return ideaRow(i); }).join('') : '') +
          '</div>' : '<p class="e-sub" style="margin-top:10px">灵感稍纵即逝——先记下来，再决定它是一段正文、一个条目还是一个伏笔。</p>') +
        '</div>';
    } else if (tab === 'check') {
      const ck = await loadChecked();
      const groups = [checkStyle === 'daily' ? CHECK_RULES_DAILY : CHECK_RULES].concat(CHECK);
      const total = groups.reduce(function (n, g) { return n + g.items.length; }, 0);
      const doneN = groups.reduce(function (n, g) { return n + g.items.filter(function (it) { return ck.indexOf(it[0]) !== -1; }).length; }, 0);
      const pct = total ? Math.round(doneN / total * 100) : 0;
      html += '<div class="card collab-card">' +
        '<div class="box-label">✅ 世界观完成度 <span style="float:right">' + doneN + '/' + total + ' · ' + pct + '%</span></div>' +
        '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<button class="chip' + (checkStyle === 'fantasy' ? ' on' : '') + '" data-action="st-style" data-which="check" data-style="fantasy">🏰 奇幻 / 架空</button>' +
        '<button class="chip' + (checkStyle === 'daily' ? ' on' : '') + '" data-action="st-style" data-which="check" data-style="daily">🏘️ 日常 / 现实</button>' +
        '</div>' +
        '<div style="height:8px;background:var(--panel2);border-radius:4px;margin:10px 0 4px;overflow:hidden"><div style="height:100%;width:' + pct + '%;background:linear-gradient(90deg,var(--accent),var(--accent2));border-radius:4px;transition:width .3s"></div></div>' +
        groups.map(function (g) {
          return '<div style="margin-top:16px"><b>' + g.group + '</b>' +
            g.items.map(function (it) {
              const on = ck.indexOf(it[0]) !== -1;
              return '<label class="st-check" data-action="st-check" data-id="' + it[0] + '">' +
                '<span class="st-check-box' + (on ? ' on' : '') + '">' + (on ? '✓' : '') + '</span>' +
                '<span' + (on ? ' style="opacity:.55"' : '') + '>' + it[1] + '</span></label>';
            }).join('') + '</div>';
        }).join('') +
        '<p class="e-sub" style="margin-top:14px">清单只负责提问——答案写在条目图鉴里，勾掉这里的勾。</p>' +
        '</div>';
    } else if (tab === 'card') {
      html += cardHtml();
    } else {
      html += '<div class="card collab-card">' +
        '<div class="box-label">🎲 灵感骰子</div>' +
        '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<button class="chip' + (diceStyle === 'fantasy' ? ' on' : '') + '" data-action="st-style" data-which="dice" data-style="fantasy">🏰 奇幻 / 冒险</button>' +
        '<button class="chip' + (diceStyle === 'daily' ? ' on' : '') + '" data-action="st-style" data-which="dice" data-style="daily">🏘️ 日常 / 现实</button>' +
        '</div>' +
        '<p class="e-sub" style="margin:8px 0 12px">触发事件 × 核心冲突 × 转折方向，随机掷出一个故事种子。</p>' +
        '<div class="st-dice-card">' + (lastRoll ? '<span data-wf-skip>' + esc(lastRoll.text) + '</span>' : esc(WF.t('点击下方按钮，掷出你的下一个故事…'))) + '</div>' +
        '<div style="display:flex;gap:10px;margin-top:12px">' +
        '<button class="btn primary" data-action="st-dice-roll">🎲 再掷一次</button>' +
        (lastRoll ? '<button class="btn" data-action="st-dice-save">💾 存为灵感碎片</button>' : '') +
        '</div></div>';
    }

    html += '</div>';
    v.innerHTML = html;
    const inp = document.getElementById('st-idea-input');
    if (inp) inp.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') WF.actions['st-idea-add']();
    });
    const searchInp = document.getElementById('st-idea-search');
    if (searchInp) {
      searchInp.addEventListener('input', WF.debounce(function () {
        ideaSearch = searchInp.value.trim().toLowerCase();
        render();
      }, 200));
      /* 重渲染后恢复焦点与光标位置，避免每敲一个字就失焦 */
      if (ideaSearch) { searchInp.focus(); searchInp.setSelectionRange(searchInp.length, searchInp.length); }
    }
  }

  function ideaRow(i) {
    return '<div class="fs-row' + (i.done ? ' fs-done' : '') + '">' +
      '<div style="min-width:0;flex:1"><div class="e-name" style="word-break:break-all" data-wf-skip>' + esc(i.text) + '</div>' +
      '<div class="e-sub">' + WF.fmtDate(i.createdAt) + '</div></div>' +
      '<button class="btn small" data-action="st-idea-done" data-id="' + i.id + '" title="' + (i.done ? '标回待处理' : '标记已消化') + '">' + (i.done ? '↩️' : '✅') + '</button>' +
      '<button class="btn small" data-action="st-idea-toentry" data-id="' + i.id + '" title="转为条目">📖</button>' +
      '<button class="btn small danger" data-action="st-idea-del" data-id="' + i.id + '">✕</button>' +
      '</div>';
  }

  /* ---------- 动作 ---------- */
  WF.action('st-tab', function (el) { tab = el.dataset.tab || 'ideas'; render(); });

  /* 清单/骰子/抽卡风格切换（奇幻 / 日常） */
  WF.action('st-style', function (el) {
    const style = el.dataset.style === 'daily' ? 'daily' : 'fantasy';
    if (el.dataset.which === 'card') {
      if (cardStyle !== style) {
        cardStyle = style;
        cardRoll();
      }
    } else {
      if (el.dataset.which === 'check') checkStyle = style;
      else diceStyle = style;
      lastRoll = null;
    }
    render();
  });

  WF.action('st-idea-add', async function () {
    const inp = document.getElementById('st-idea-input');
    const text = (inp && inp.value || '').trim();
    if (!text) { WF.toast('先写下灵感内容', 'warn'); return; }
    await loadIdeas();
    ideas.unshift({ id: WF.uid(), text: text, createdAt: Date.now(), done: false });
    await saveIdeas();
    render();
  });

  WF.action('st-idea-done', async function (el) {
    await loadIdeas();
    const it = ideas.find(function (x) { return x.id === el.dataset.id; });
    if (!it) return;
    it.done = !it.done;
    await saveIdeas();
    render();
  });

  WF.action('st-idea-del', async function (el) {
    await loadIdeas();
    ideas = ideas.filter(function (x) { return x.id !== el.dataset.id; });
    await saveIdeas();
    render();
  });

  /* 碎片转正式条目 */
  WF.action('st-idea-toentry', async function (el) {
    await loadIdeas();
    const it = ideas.find(function (x) { return x.id === el.dataset.id; });
    if (!it) return;
    const res = await WF.openFormModal({
      title: '📖 转为条目',
      fields: [
        { name: 'name', label: '条目名称', required: true, value: it.text.slice(0, 24) },
        { name: 'type', label: '类型', type: 'select', value: '其他', options: Object.keys(WF.TYPES).map(function (t) { return { value: t, label: WF.TYPES[t].icon + ' ' + t }; }) }
      ],
      submitText: '创建'
    });
    if (!res || !res.name) return;
    const t = WF.TYPES[res.type] || WF.TYPES['其他'];
    await WF.db.put('entries', {
      id: WF.uid(), worldId: wid(), name: res.name, type: res.type, tags: [WF.t('灵感')],
      fields: {}, cover: WF.makeCover(res.name, t.color, t.icon),
      body: WF.t('{0}\n\n（由灵感碎片转入，可继续补充。）', it.text),
      favorite: false, createdAt: Date.now(), updatedAt: Date.now()
    });
    await WF.app.touchWorld();
    it.done = true;
    await saveIdeas();
    WF.toast(WF.t('已创建条目「{0}」，灵感标记为已消化', res.name), 'ok');
    render();
  });

  WF.action('st-check', async function (el) {
    await loadChecked();
    const id = el.dataset.id;
    const idx = checked.indexOf(id);
    if (idx === -1) checked.push(id); else checked.splice(idx, 1);
    await saveChecked();
    render();
  });

  WF.action('st-dice-roll', function () { roll(); render(); });

  WF.action('st-dice-save', async function () {
    if (!lastRoll) return;
    await loadIdeas();
    ideas.unshift({ id: WF.uid(), text: '🎲 ' + lastRoll.text, createdAt: Date.now(), done: false });
    await saveIdeas();
    WF.toast('已存入灵感碎片', 'ok');
    tab = 'ideas';
    render();
  });

  return { render: render };
})();

/* O-254 灵感工坊导出（wrapper 注入工具行） */
document.addEventListener('DOMContentLoaded', function () {
  setTimeout(function () {
    if (!WF.studio || !WF.studio.render) return;
    const _sr = WF.studio.render;
    WF.studio.render = async function () {
      const r2 = await _sr.apply(this, arguments);
      try {
        const v2 = document.getElementById('view-studio');
        if (!v2 || document.getElementById('studio-toolbar2')) return r2;
        const bar2 = document.createElement('div');
        bar2.id = 'studio-toolbar2';
        bar2.style.cssText = 'display:flex;gap:8px;align-items:center;margin:0 0 10px';
        bar2.innerHTML = '<button class="btn small" data-action="studio-export">📤 导出灵感与清单</button>';
        v2.insertBefore(bar2, v2.firstChild);
      } catch (e2) { /* 忽略 */ }
      return r2;
    };
  }, 300);
});