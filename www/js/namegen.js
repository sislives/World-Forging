/* ============ 世界锻造 · 取名器（多国名字随机生成，含中文释义与中文译名） ============
   支持：中文 / 日本 / 韩国 / 英语 / 俄罗斯 / 法国，可选性别，可一键存为角色条目。
   外国名附中文译名（音译/汉字写法）与中文释义（多含义全列）。纯本地词库，离线可用。
   cn 结构：m/f/n = 名字译名；sur = 姓氏译名；俄语用 cnM/cnF 数组与姓氏数组按位对应。 ============ */
WF.namegen = (function () {
  /* 收藏夹：⭐ 标记的好名字，localStorage 持久化 */
  var favs = [];
  try { favs = JSON.parse(localStorage.getItem('namegen_favs') || '[]'); } catch (e) { favs = []; }
  function saveFavs() { try { localStorage.setItem('namegen_favs', JSON.stringify(favs)); } catch (e) { /* ignore */ } }

  /* O-252 收藏导出/清空（包装 render 注入工具行） */
  document.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () {
      if (!WF.namegen || !WF.namegen.render) return;
      const _nr = WF.namegen.render;
      WF.namegen.render = async function () {
        const r2 = await _nr.apply(this, arguments);
        try {
          const v2 = document.getElementById('view-namegen');
          if (!v2) return r2;
          let bar2 = document.getElementById('ng-toolbar2');
          if (!bar2) {
            bar2 = document.createElement('div');
            bar2.id = 'ng-toolbar2';
            bar2.style.cssText = 'display:flex;gap:8px;align-items:center;margin:0 0 10px';
            v2.insertBefore(bar2, v2.firstChild);
          }
          if (!bar2.dataset.built) {
            bar2.dataset.built = '1';
            bar2.innerHTML =
              '<span class="e-sub" id="ng-fav-count">⭐ 收藏 ' + favs.length + '</span>' +
              '<button class="btn small" data-action="namegen-fav-export">📤 导出收藏</button>' +
              '<button class="btn small" data-action="namegen-fav-clear" data-confirm="1">🗑️ 清空收藏</button>';
          } else {
            const c2 = bar2.querySelector('#ng-fav-count');
            if (c2) c2.textContent = '⭐ 收藏 ' + favs.length;
          }
        } catch (e2) { /* 忽略 */ }
        return r2;
      };
    }, 300);
  });

  /* ---------- 词库 ---------- */
  const DATA = {
    '中文': {
      icon: '🀄',
      surnames: ['李','王','张','刘','陈','杨','赵','黄','周','吴','徐','孙','马','朱','胡','林','郭','何','高','罗',
        '郑','梁','谢','宋','唐','许','韩','冯','邓','曹','彭','曾','萧','田','董','袁','潘','蒋','蔡','余',
        '苏','叶','吕','魏','薛','阎','沈','秦','顾','盛','楚','霍','温','季','裴','陆','云','白','莫'],
      male: ['浩然','子轩','俊杰','宇航','铭泽','晨曦','嘉树','云舟','景行','思远','启铭','书白','既明','闻笛','砚清',
        '凌霄','望舒','承宇','牧遥','修远','靖淮','疏桐','沛然','砚舟','步崖','扶摇','惊鸿','照野','行舟','听澜',
        '谢风','折柳','长歌','青崖','暮山','孤城','寒江','星野','远山','起澜'],
      female: ['雨桐','诗涵','梦琪','雪宁','芷若','清婉','疏影','晚晴','初棠','念安','若璃','苏晚','云絮','映月','采薇',
        '静姝','灵犀','知夏','书瑶','锦瑟','海棠','暮雪','初雪','春晓','烟萝','枕月','蝶衣','流萤','落雁','惊蛰',
        '枕星','素秋','青黛','听雨','凝霜','枕流','撷芳','拾翠','拂衣','叩香'],
      neutral: ['之遥','亦安','允铭','若愚','望舒','白舟','一苇','既白'],
      mean: {
        '浩然': ['浩然正气；广阔无边'], '子轩': ['才子之车；气度不凡'], '俊杰': ['才智出众的豪杰'],
        '宇航': ['遨游宇宙'], '铭泽': ['铭记恩泽'], '晨曦': ['清晨的阳光'], '嘉树': ['美好的树木'],
        '云舟': ['云中之舟；逍遥远行'], '景行': ['光明大道；品德高尚'], '思远': ['思虑深远'], '启铭': ['开启铭刻；受人铭记'],
        '书白': ['书卷清白'], '既明': ['既已明理'], '闻笛': ['听见笛声；风雅'], '砚清': ['砚墨清雅'],
        '凌霄': ['直上云霄；志向高远'], '望舒': ['神话中为月驾车者；月光'], '承宇': ['承载天地'],
        '牧遥': ['牧野辽阔'], '修远': ['路漫漫其修远兮'], '靖淮': ['安定淮水；平定'], '疏桐': ['稀疏的梧桐'],
        '沛然': ['充沛盛大'], '砚舟': ['砚与舟；文墨行舟'], '步崖': ['行于高崖'], '扶摇': ['扶摇直上九万里'],
        '惊鸿': ['惊飞的鸿雁；形容轻捷优美'], '照野': ['照耀原野'], '行舟': ['扬帆行舟'], '听澜': ['静听波澜'],
        '谢风': ['感谢清风；风雅'], '折柳': ['折柳送别；情谊'], '长歌': ['放声长歌'], '青崖': ['青翠山崖'],
        '暮山': ['暮色中的山'], '孤城': ['孤立的城池'], '寒江': ['寒冷的江面；清冷孤高'], '星野': ['星空与原野'],
        '远山': ['远处的山峦'], '起澜': ['泛起波澜'],
        '雨桐': ['细雨中的梧桐'], '诗涵': ['诗意涵养'], '梦琪': ['梦幻的美玉'], '雪宁': ['雪中安宁'],
        '芷若': ['香草杜若；高洁'], '清婉': ['清丽婉约'], '疏影': ['稀疏梅影；清雅'], '晚晴': ['晚来天晴'],
        '初棠': ['初开的棠花'], '念安': ['思念与安宁'], '若璃': ['如琉璃般剔透'], '苏晚': ['复苏于晚'],
        '云絮': ['云中飞絮；轻盈'], '映月': ['映照月光'], '采薇': ['采摘薇菜；隐逸'], '静姝': ['娴静美好'],
        '灵犀': ['心有灵犀；心意相通'], '知夏': ['知夏之暖'], '书瑶': ['书卷美玉'], '锦瑟': ['锦瑟华年'],
        '海棠': ['海棠花'], '暮雪': ['傍晚的雪'], '初雪': ['第一场雪'], '春晓': ['春日的清晨'],
        '烟萝': ['烟雾中的藤萝；缥缈'], '枕月': ['枕着月光'], '蝶衣': ['蝴蝶般的衣裳'], '流萤': ['飞舞的萤火'],
        '落雁': ['落雁之容；极美'], '惊蛰': ['节气名；万物苏醒'], '枕星': ['枕着星辰'], '素秋': ['素净的秋天'],
        '青黛': ['青黑色的眉黛'], '听雨': ['静听雨声'], '凝霜': ['凝结的霜'], '枕流': ['枕着溪流；高洁'],
        '撷芳': ['采摘芳华'], '拾翠': ['拾取翠羽'], '拂衣': ['拂袖而去；洒脱'], '叩香': ['轻叩芳香'],
        '之遥': ['遥远之处'], '亦安': ['也自安宁'], '允铭': ['允诺铭记'], '若愚': ['大智若愚'],
        '白舟': ['白色小舟'], '一苇': ['一苇渡江；轻舟'], '既白': ['东方既白；黎明']
      }
    },
    '日本': {
      icon: '🎋',
      surnames: ['佐藤','鈴木','高橋','田中','渡辺','伊藤','山本','中村','小林','加藤','吉田','沢田','星野','神谷','綾瀬',
        '桜井','霧島','天宮','雪代','白石','黒崎','日暮','藤宮','如月','水瀬','橘','楓','綾小路','一之瀬','月見里'],
      male: ['翔太','悠斗','蓮','陽翔','拓海','颯太','大翔','奏太','陸','蒼','湊','律','岳','圭吾','健太','直樹',
        '剛','誠','遥','啓','修二','慎','峻','凌','勲','慧','渉','明人','壮真','旭'],
      female: ['さくら','葵','美咲','凛','陽菜','結衣','愛','芽衣','真由','千歳','詩織','澪','七海','花音','柚葉',
        '千夏','紫月','雫','星華','澄','寧々','藤花','雪乃','細雪','朝霧','汐里','初音','宵子','夜々子','茉莉'],
      neutral: ['千尋','澪','律','湊','蒼','朔'],
      cn: { 'さくら': '樱' },
      mean: {
        '翔太': ['翱翔的少年'], '悠斗': ['悠闲从容'], '蓮': ['莲花'], '陽翔': ['朝阳中飞翔'], '拓海': ['开拓大海'],
        '颯太': ['疾风般的少年'], '大翔': ['展翅高飞'], '奏太': ['奏乐的少年'], '陸': ['陆地、稳重大地'], '蒼': ['苍蓝、苍天'],
        '湊': ['港湾、汇聚之处'], '律': ['律动、法则'], '岳': ['高山'], '圭吾': ['正直的圭玉'], '健太': ['健康强壮'],
        '直樹': ['正直之树'], '剛': ['刚强'], '誠': ['诚实'], '遥': ['遥远、悠远'], '啓': ['启迪、黎明'],
        '修二': ['修身'], '慎': ['谨慎'], '峻': ['峻岭、严峻'], '凌': ['凌云'], '勲': ['功勋'], '慧': ['聪慧'], '渉': ['渡越江河'],
        '明人': ['明亮之人'], '壮真': ['壮丽真挚'], '旭': ['朝阳'],
        'さくら': ['樱花'], '葵': ['葵花、向往光明'], '美咲': ['美丽绽放'], '凛': ['凛然、清冽'], '陽菜': ['明媚的阳光'],
        '結衣': ['结缘之衣'], '愛': ['爱'], '芽衣': ['初萌的芽'], '真由': ['真挚的理由'], '千歳': ['千年岁月'],
        '詩織': ['如诗般编织'], '澪': ['水路、航道'], '七海': ['七片海洋、辽阔'], '花音': ['花之歌'], '柚葉': ['柚树叶'],
        '千夏': ['千个夏天'], '紫月': ['紫色的月亮'], '雫': ['水滴'], '星華': ['星之光华'], '澄': ['清澈'],
        '寧々': ['安宁'], '藤花': ['紫藤花'], '雪乃': ['白雪'], '細雪': ['细雪纷飞'], '朝霧': ['晨雾'],
        '汐里': ['潮汐之乡'], '初音': ['初春的声音'], '宵子': ['夜晚出生的孩子'], '夜々子': ['夜之子'], '茉莉': ['茉莉花'],
        '千尋': ['千寻之深'], '朔': ['新月、初始']
      }
    },
    '韩国': {
      icon: '🥢',
      surnames: ['김','이','박','최','정','강','조','윤','장','임','한','오','서','신','권','황','안','송','류','전',
        '홍','고','문','양','손','배','백','허','심','남궁','선우','제갈','사공','독고'],
      cnSur: ['金','李','朴','崔','郑','姜','赵','尹','张','林','韩','吴','徐','申','权','黄','安','宋','柳','田',
        '洪','高','文','梁','孙','裴','白','许','沈','南宫','鲜于','诸','司空','独孤'],
      male: ['민준','서준','도윤','예준','시우','하준','지호','주원','준서','건우','우진','현우','재윤','민재',
        '정훈','성민','우주','연우','은우','태양','지운','로운','이준','승우','재민'],
      female: ['서윤','하윤','지우','민서','수아','하은','지유','채원','다은','윤서','나윤','유나','예은','수빈','소율',
        '가은','하린','지아','라온','새별','나리','봄','이든','가온','다솜'],
      neutral: ['지우','하린','이든','가온','세라','다솜'],
      cn: {
        '민준': '敏俊', '서준': '瑞俊', '도윤': '道允', '예준': '艺俊', '시우': '时雨', '하준': '夏俊',
        '지호': '智浩', '주원': '周元', '준서': '俊瑞', '건우': '建宇', '우진': '宇珍', '현우': '贤宇',
        '재윤': '在润', '민재': '敏宰', '정훈': '正勋', '성민': '成民', '우주': '宇宙', '연우': '莲雨',
        '은우': '银宇', '태양': '太阳', '지운': '智云', '로운': '卢云', '이준': '李准', '승우': '承宇', '재민': '在民',
        '서윤': '瑞润', '하윤': '夏润', '지우': '智雨', '민서': '敏瑞', '수아': '秀雅', '하은': '夏恩',
        '지유': '智柔', '채원': '采媛', '다은': '多恩', '윤서': '润瑞', '나윤': '娜允', '유나': '宥娜',
        '예은': '艺恩', '수빈': '秀彬', '소율': '素律', '가은': '佳恩', '하린': '夏麟', '지아': '智雅',
        '라온': '拉温', '새별': '新星', '나리': '奈莉', '봄': '春', '이든': '怡登', '가온': '加温', '다솜': '多松'
      },
      mean: {
        '민준': ['敏捷英俊'], '서준': ['如晨星般出众'], '도윤': ['有道德且温润'], '예준': ['才艺出众'], '시우': ['开始新的世界'],
        '하준': ['夏日英才'], '지호': ['智慧的虎'], '주원': ['庭院之主'], '준서': ['才俊'], '건우': ['健壮勤恳'],
        '우진': ['宇宙的珍贵'], '현우': ['贤明的雨'], '재윤': ['再次被眷顾'], '민재': ['民众之才'], '정훈': ['正直的功勋'],
        '성민': ['星辰与敏捷'], '우주': ['宇宙'], '연우': ['莲花之雨'], '은우': ['银色的雨'], '태양': ['太阳'],
        '지운': ['智慧之云'], '로운': ['如云般舒展'], '이준': ['连接的才俊'], '승우': ['展翅高升'], '재민': ['勤劳之民'],
        '서윤': ['晨光恩泽'], '하윤': ['夏日恩泽'], '지우': ['智慧与勇敢'], '민서': ['敏捷而祥和'], '수아': ['出众的美丽'],
        '하은': ['夏日恩惠'], '지유': ['智慧如流水'], '채원': ['色彩缤纷的花园'], '다은': ['众多恩泽'], '윤서': ['温润的光'],
        '나윤': ['优雅伸展'], '유나': ['温婉'], '예은': ['艺术的恩惠'], '수빈': ['出类拔萃'], '소율': ['挺拔的松'],
        '가은': ['美好的恩惠'], '하린': ['清澈'], '지아': ['智慧而高雅'], '라온': ['愉快的（纯韩语词）'], '새별': ['新星（纯韩语词）'],
        '나리': ['百合花（纯韩语词）'], '봄': ['春天（纯韩语词）'], '이든': ['自由生长'], '가온': ['中心（纯韩语词）'], '다솜': ['爱（纯韩语词）']
      }
    },
    '英语': {
      icon: '🦁',
      surnames: ['Whitmore','Ashford','Blackwood','Hale','Mercer','Vaughn','Sinclair','Thorne','Ellery','Marlowe',
        'Kessler','Winslow','Harrington','Fairbanks','Ravensworth','Calloway','Pemberton','Lockhart','Draven','Sterling',
        'Ainsley','Barrow','Crestwood','Dunmore','Everly','Foxglove','Grimsby','Hollowell'],
      male: ['James','William','Arthur','Oliver','Ethan','Caleb','Silas','Rowan','Alistair','Edmund','Lucas','Henry',
        'Owen','Felix','Jasper','Theodore','August','Nathaniel','Ronan','Wesley','Gideon','Marcus','Tristan','Colin','Percy'],
      female: ['Elena','Rose','Alice','Clara','Ivy','Freya','Isla','Nora','Serena','Violet','Charlotte','Luna','Aurora',
        'Hazel','Mabel','Genevieve','Cordelia','Marianne','Beatrice','Opal','Sylvie','Wren','Marigold','Cleo','Daphne'],
      neutral: ['Rowan','Wren','Avery','Emery','Quinn','Sage','Ellis','Marlowe'],
      cnSur: ['惠特莫尔','阿什福德','布莱克伍德','黑尔','默瑟','沃恩','辛克莱','索恩','埃勒里','马洛',
        '凯斯勒','温斯洛','哈灵顿','费尔班克斯','雷文斯沃思','卡洛威','彭伯顿','洛克哈特','德雷文','斯特林',
        '安斯利','巴罗','克雷斯特伍德','邓莫尔','埃弗利','福克斯格洛夫','格里姆斯比','霍洛维尔'],
      cn: {
        'James': '詹姆斯', 'William': '威廉', 'Arthur': '亚瑟', 'Oliver': '奥利弗', 'Ethan': '伊桑',
        'Caleb': '凯勒布', 'Silas': '塞拉斯', 'Rowan': '罗文', 'Alistair': '阿利斯泰尔', 'Edmund': '埃德蒙',
        'Lucas': '卢卡斯', 'Henry': '亨利', 'Owen': '欧文', 'Felix': '费利克斯', 'Jasper': '贾斯珀',
        'Theodore': '西奥多', 'August': '奥古斯特', 'Nathaniel': '纳撒尼尔', 'Ronan': '罗南', 'Wesley': '韦斯利',
        'Gideon': '基甸', 'Marcus': '马库斯', 'Tristan': '特里斯坦', 'Colin': '科林', 'Percy': '珀西',
        'Elena': '埃琳娜', 'Rose': '罗丝', 'Alice': '爱丽丝', 'Clara': '克拉拉', 'Ivy': '艾薇',
        'Freya': '弗蕾亚', 'Isla': '艾拉', 'Nora': '诺拉', 'Serena': '塞雷娜', 'Violet': '维奥莱特',
        'Charlotte': '夏洛特', 'Luna': '卢娜', 'Aurora': '奥罗拉', 'Hazel': '黑兹尔', 'Mabel': '玛贝尔',
        'Genevieve': '吉纳维芙', 'Cordelia': '科迪莉亚', 'Marianne': '玛丽安', 'Beatrice': '比阿特丽斯', 'Opal': '奥帕尔',
        'Sylvie': '西尔维', 'Wren': '伦恩', 'Marigold': '玛丽戈尔德', 'Cleo': '克莉奥', 'Daphne': '达芙妮',
        'Avery': '艾弗里', 'Emery': '埃默里', 'Quinn': '奎因', 'Sage': '塞奇', 'Ellis': '埃利斯'
      },
      mean: {
        'James': ['替代者、跟随者'], 'William': ['坚定的守护者'], 'Arthur': ['熊；亦指亚瑟王传说'], 'Oliver': ['橄榄树、和平'],
        'Ethan': ['坚定、持久'], 'Caleb': ['忠心、全心的'], 'Silas': ['森林之子'], 'Alistair': ['人民的守护者'],
        'Edmund': ['幸运的守护者'], 'Lucas': ['光明'], 'Henry': ['家园的统治者'], 'Owen': ['高贵的战士'],
        'Felix': ['幸运；快乐'], 'Jasper': ['珍宝守护者'], 'Theodore': ['上天的赠礼'], 'August': ['威严、受尊崇'],
        'Nathaniel': ['天赐的礼物'], 'Ronan': ['小海豹'], 'Wesley': ['西边的草原'], 'Gideon': ['强大的战士'],
        'Marcus': ['战神玛尔斯的后裔'], 'Tristan': ['喧哗的骑士'], 'Colin': ['年轻的胜利者'], 'Percy': ['刺穿迷雾者'],
        'Elena': ['火炬、明亮的光'], 'Rose': ['玫瑰'], 'Alice': ['高贵、真诚'], 'Clara': ['清澈明亮'],
        'Ivy': ['常春藤、忠贞'], 'Freya': ['北欧爱与美的女神'], 'Isla': ['岛屿'], 'Nora': ['荣耀之光'],
        'Serena': ['宁静安详'], 'Violet': ['紫罗兰'], 'Charlotte': ['自由的人、娇小坚定'], 'Luna': ['月亮'],
        'Aurora': ['极光、黎明女神'], 'Hazel': ['榛树、淡褐色眼眸'], 'Mabel': ['可爱的人'], 'Genevieve': ['白色的浪花'],
        'Cordelia': ['心、海之女'], 'Marianne': ['恩典与海洋'], 'Beatrice': ['带来幸福的人'], 'Opal': ['蛋白石宝石'],
        'Sylvie': ['森林精灵'], 'Wren': ['鹪鹩（小鸟）'], 'Marigold': ['金盏花'], 'Cleo': ['荣耀'], 'Daphne': ['月桂树'],
        'Rowan': ['花楸树；红发者'], 'Avery': ['精灵的统治者'], 'Emery': ['勤奋的领导者'], 'Quinn': ['首领、智慧'],
        'Sage': ['智者；鼠尾草'], 'Ellis': ['仁慈的上主'],
        'Whitmore': ['白色的荒野林'], 'Ashford': ['灰水渡口'], 'Blackwood': ['黑檀木林'], 'Hale': ['英雄的居所'],
        'Mercer': ['商人'], 'Vaughn': ['小的（威尔士语源）'], 'Sinclair': ['圣克莱尔'], 'Thorne': ['荆棘'],
        'Marlowe': ['湖畔余晖'], 'Kessler': ['铁匠（德语源）'], 'Winslow': ['胜利之丘'], 'Harrington': ['鹰的领地'],
        'Fairbanks': ['美丽的河岸'], 'Ravensworth': ['渡鸦林'], 'Calloway': ['卵石河滩'], 'Pemberton': ['帐篷山'],
        'Lockhart': ['锁匠之心'], 'Draven': ['暗影（文学化）'], 'Sterling': ['纯银、卓越'], 'Ainsley': ['独木草地'],
        'Crestwood': ['崖顶之林'], 'Everly': ['永恒的原野'], 'Foxglove': ['毛地黄花'], 'Hollowell': ['空泉']
      }
    },
    '俄罗斯': {
      icon: '🐻',
      surnamesM: ['Волков','Соколов','Морозов','Зимин','Чернов','Орлов','Лебедев','Кузнецов','Снегирёв','Ветров',
        'Журавлёв','Белов','Рыбин','Крылов','Медведев','Бирюков','Соловьёв','Вьюгин','Громов','Стужев'],
      surnamesF: ['Волкова','Соколова','Морозова','Зимина','Чернова','Орлова','Лебедева','Кузнецова','Снегирёва','Ветрова',
        'Журавлёва','Белова','Рыбина','Крылова','Медведева','Бирюкова','Соловьёва','Вьюгина','Громова','Стужева'],
      cnSurM: ['沃尔科夫','索科洛夫','莫罗佐夫','济明','切尔诺夫','奥尔洛夫','列别杰夫','库兹涅佐夫','斯涅吉廖夫','维特罗夫',
        '茹拉夫廖夫','别洛夫','雷宾','克雷洛夫','梅德韦杰夫','比留科夫','索洛维约夫','维尤金','格罗莫夫','斯图热夫'],
      cnSurF: ['沃尔科娃','索科洛娃','莫罗佐娃','济米娜','切尔诺娃','奥尔洛娃','列别杰娃','库兹涅佐娃','斯涅吉廖娃','维特罗娃',
        '茹拉夫廖娃','别洛娃','雷宾娜','克雷洛娃','梅德韦杰娃','比留科娃','索洛维约娃','维尤金娜','格罗莫娃','斯图热娃'],
      male: ['Александр','Дмитрий','Иван','Николай','Артём','Кирилл','Максим','Михаил','Никита','Андрей',
        'Лев','Борис','Юрий','Родион','Тихон','Захар','Прохор','Савелий','Всеволод','Ярослав'],
      female: ['Анна','София','Мария','Дарья','Алина','Ксения','Полина','Вера','Надежда','Ольга',
        'Люба','Зоя','Лада','Милана','Агата','Таисия','Василиса','Яна','Снежана','Весна'],
      neutral: [],
      cn: {
        'Александр': '亚历山大', 'Дмитрий': '德米特里', 'Иван': '伊万', 'Николай': '尼古拉', 'Артём': '阿尔乔姆',
        'Кирилл': '基里尔', 'Максим': '马克西姆', 'Михаил': '米哈伊尔', 'Никита': '尼基塔', 'Андрей': '安德烈',
        'Лев': '列夫', 'Борис': '鲍里斯', 'Юрий': '尤里', 'Родион': '罗季翁', 'Тихон': '季洪',
        'Захар': '扎哈尔', 'Прохор': '普罗霍尔', 'Савелий': '萨韦利', 'Всеволод': '弗谢沃洛德', 'Ярослав': '雅罗斯拉夫',
        'Анна': '安娜', 'София': '索菲娅', 'Мария': '玛丽娅', 'Дарья': '达里娅', 'Алина': '阿林娜',
        'Ксения': '克谢尼娅', 'Полина': '波琳娜', 'Вера': '薇拉', 'Надежда': '娜杰日达', 'Ольга': '奥莉加',
        'Люба': '柳芭', 'Зоя': '卓娅', 'Лада': '拉达', 'Милана': '米拉娜', 'Агата': '阿加塔',
        'Таисия': '塔伊西娅', 'Василиса': '瓦西莉萨', 'Яна': '扬娜', 'Снежана': '斯涅扎娜', 'Весна': '韦斯娜'
      },
      mean: {
        'Александр': ['人类的保护者'], 'Дмитрий': ['大地女神之子'], 'Иван': ['上主的恩赐'], 'Николай': ['人民的胜利'],
        'Артём': ['健康、献祭女神者'], 'Кирилл': ['尊贵的主人'], 'Максим': ['最伟大的'], 'Михаил': ['谁能似神'],
        'Никита': ['胜利者'], 'Андрей': ['勇敢的'], 'Лев': ['狮子'], 'Борис': ['为荣耀而战'], 'Юрий': ['农夫、大地'],
        'Родион': ['英雄的后裔'], 'Тихон': ['安静、祥和'], 'Захар': ['上主记得'], 'Прохор': ['旅途愉快'],
        'Савелий': ['盼望的'], 'Всеволод': ['拥有万物'], 'Ярослав': ['荣耀而热烈'],
        'Анна': ['恩典'], 'София': ['智慧'], 'Мария': ['海之泪；所爱之人'], 'Дарья': ['胜利的馈赠'],
        'Алина': ['高贵优雅'], 'Ксения': ['好客、异乡人'], 'Полина': ['太阳之子'], 'Вера': ['信仰'],
        'Надежда': ['希望'], 'Ольга': ['神圣的'], 'Люба': ['爱'], 'Зоя': ['生命'], 'Лада': ['和谐美丽的女神'],
        'Милана': ['温柔的'], 'Агата': ['美善'], 'Таисия': ['聪慧的'], 'Василиса': ['女王'], 'Яна': ['上主的恩赐'],
        'Снежана': ['雪姑娘'], 'Весна': ['春天'],
        'Волков': ['狼（volk 狼）'], 'Соколов': ['隼（sokol 隼）'], 'Морозов': ['霜冻'], 'Зимин': ['冬天'],
        'Чернов': ['黑色'], 'Орлов': ['鹰（oryol 鹰）'], 'Лебедев': ['天鹅'], 'Кузнецов': ['铁匠'],
        'Снегирёв': ['红腹灰雀'], 'Ветров': ['风'], 'Журавлёв': ['鹤'], 'Белов': ['白色'],
        'Рыбин': ['鱼'], 'Крылов': ['翅膀'], 'Медведев': ['熊（medved 熊）'], 'Бирюков': ['蔚蓝色'],
        'Соловьёв': ['夜莺'], 'Вьюгин': ['暴风雪'], 'Громов': ['雷鸣'], 'Стужев': ['严寒']
      }
    },
    '法国': {
      icon: '🌹',
      surnames: ['Dubois','Moreau','Laurent','Beaumont','Chevalier','Rousseau','Delacroix','Fontaine','Lefèvre','Marchand',
        'Bonheur','Chastain','Duval','Fauvel','Garnier','Lumière','Noirot','Vasseur','Beaulieu','Rocher'],
      cnSur: ['杜波瓦','莫罗','洛朗','博蒙','舍瓦利耶','卢梭','德拉克鲁瓦','丰坦','勒费弗尔','马尔尚',
        '博纳尔','夏斯丹','迪瓦尔','福韦尔','加尼耶','吕米埃','努瓦罗','瓦瑟尔','博略','罗谢'],
      male: ['Louis','Adrien','Julien','Mathis','Théo','Romain','Étienne','Cédric','Antoine','Baptiste',
        'Gaspard','Rémy','Côme','Aurélien','Fabrice','Séverin','Anselme','Corentin','Marius','Océan'],
      female: ['Camille','Élodie','Manon','Chloé','Sylvie','Amélie','Margaux','Anaïs','Delphine','Solène',
        'Vivienne','Océane','Liora','Capucine','Maëlys','Éloise','Rosette','Sandrine','Violette','Zéphyrine'],
      neutral: ['Camille','Ariel','Claude','Dominique','Sacha'],
      cn: {
        'Louis': '路易', 'Adrien': '阿德里安', 'Julien': '朱利安', 'Mathis': '马蒂斯', 'Théo': '泰奥',
        'Romain': '罗曼', 'Étienne': '艾蒂安', 'Cédric': '塞德里克', 'Antoine': '安托万', 'Baptiste': '巴蒂斯特',
        'Gaspard': '加斯帕尔', 'Rémy': '雷米', 'Côme': '科姆', 'Aurélien': '奥雷利安', 'Fabrice': '法布里斯',
        'Séverin': '塞弗兰', 'Anselme': '安塞尔姆', 'Corentin': '科朗坦', 'Marius': '马里乌斯', 'Océan': '奥塞昂',
        'Camille': '卡米耶', 'Élodie': '埃洛迪', 'Manon': '玛侬', 'Chloé': '克洛伊', 'Sylvie': '西尔维',
        'Amélie': '阿梅莉', 'Margaux': '玛戈', 'Anaïs': '阿奈丝', 'Delphine': '德尔菲娜', 'Solène': '索莱娜',
        'Vivienne': '薇薇安', 'Océane': '奥塞娜', 'Liora': '莉奥拉', 'Capucine': '卡普西娜', 'Maëlys': '玛埃莉斯',
        'Éloise': '埃洛伊丝', 'Rosette': '罗塞特', 'Sandrine': '桑德琳', 'Violette': '维奥莱特', 'Zéphyrine': '泽菲琳',
        'Ariel': '阿里埃尔', 'Claude': '克洛德', 'Dominique': '多米尼克', 'Sacha': '萨沙',
        'Dubois': '杜波瓦', 'Moreau': '莫罗', 'Laurent': '洛朗', 'Beaumont': '博蒙', 'Chevalier': '舍瓦利耶',
        'Rousseau': '卢梭', 'Delacroix': '德拉克鲁瓦', 'Fontaine': '丰坦', 'Lefèvre': '勒费弗尔', 'Marchand': '马尔尚',
        'Bonheur': '博纳尔', 'Chastain': '夏斯丹', 'Duval': '迪瓦尔', 'Fauvel': '福韦尔', 'Garnier': '加尼耶',
        'Lumière': '吕米埃', 'Noirot': '努瓦罗', 'Vasseur': '瓦瑟尔', 'Beaulieu': '博略', 'Rocher': '罗谢'
      },
      mean: {
        'Louis': ['著名的战士'], 'Adrien': ['来自亚得里亚海'], 'Julien': ['年轻的'], 'Mathis': ['上主的礼物'],
        'Théo': ['上天的赠礼'], 'Romain': ['罗马人'], 'Étienne': ['花环、王冠'], 'Cédric': ['慷慨的首领'],
        'Antoine': ['无价而珍贵'], 'Baptiste': ['施洗者'], 'Gaspard': ['宝藏守护者'], 'Rémy': ['划桨人'],
        'Côme': ['和谐、宇宙'], 'Aurélien': ['金色的'], 'Fabrice': ['工匠'], 'Séverin': ['严峻、坚毅'],
        'Anselme': ['神的护盾'], 'Corentin': ['乐于助人'], 'Marius': ['战神后裔'], 'Océan': ['海洋'],
        'Camille': ['圣坛侍者；完美品格'], 'Élodie': ['异国的财富'], 'Manon': ['亲爱的（玛利亚昵称）'],
        'Chloé': ['初绽的嫩芽'], 'Sylvie': ['森林女神'], 'Amélie': ['勤劳努力'], 'Margaux': ['珍珠'],
        'Anaïs': ['优雅圣洁'], 'Delphine': ['海豚、德尔斐的'], 'Solène': ['庄严的太阳'], 'Vivienne': ['充满生命力的'],
        'Océane': ['海洋'], 'Liora': ['我的光'], 'Capucine': ['旱金莲花'], 'Maëlys': ['公主、首领'],
        'Éloise': ['健康宽阔'], 'Rosette': ['小玫瑰'], 'Sandrine': ['人类的守护者'], 'Violette': ['紫罗兰'],
        'Zéphyrine': ['西风之神'],
        'Dubois': ['森林（du bois）'], 'Moreau': ['黑皮肤的摩尔人'], 'Laurent': ['戴月桂的'], 'Beaumont': ['美丽的山'],
        'Chevalier': ['骑士'], 'Rousseau': ['红发的'], 'Delacroix': ['十字架'], 'Fontaine': ['泉水'],
        'Lefèvre': ['铁匠'], 'Marchand': ['商人'], 'Bonheur': ['幸福'], 'Chastain': ['栗树'],
        'Duval': ['山谷来的人'], 'Fauvel': ['浅黄褐色'], 'Garnier': ['守卫军'], 'Lumière': ['光明'],
        'Noirot': ['小黑个'], 'Vasseur': ['领主佃农'], 'Beaulieu': ['美丽之地'], 'Rocher': ['岩石']
      }
    }
  };

  /* ---------- 组织/团体词库（势力/小队/地点/物品） ----------
     词条格式 '词|含义|中文'；中日韩词本身即汉字，中文留空 */
  const ORG = {
    '中文': {
      adj: ['赤|如火的赤红|', '苍|苍空与苍翠|', '玄|玄黑深远|', '金|耀目之金|', '霜|凝霜冷冽|', '雷|雷霆之力|', '风|自由之风|', '星|满天星辉|'],
      noun: ['莲|清莲高洁|', '羽|飞翔之翼|', '岚|山间风暴|', '月|明月|', '剑|锋利之剑|', '鸦|夜鸦|', '龙|龙之威严|', '焰|不熄之焰|'],
      suf: {
        '势力': ['盟|众势之盟|', '会|结社之会|', '门|门派宗门|', '阁|楼阁组织|', '殿|殿堂势力|'],
        '小队': ['队|编队|', '卫|护卫小队|', '组|行动组|', '营|营伍|', '班|班组|'],
        '地点': ['城|城塞|', '谷|山谷|', '峰|山巅|', '洲|洲陆|', '关|关隘|'],
        '物品': ['剑|剑|', '镜|镜|', '珠|宝珠|', '卷|卷轴|', '印|印章|']
      },
      pat: { '势力': ['{A}{N}{S}', '{N}{S}', '{A}{S}'], '小队': ['{A}{N}{S}', '{N}{S}'], '地点': ['{A}{N}{S}', '{N}{S}'], '物品': ['{A}{N}{S}', '{N}{S}'] }
    },
    '日本': {
      adj: ['黒|黑|', '白|白|', '赤|赤|', '蒼|苍|', '金|金|', '影|影|', '桜|樱|', '雷|雷|'],
      noun: ['蓮|莲|', '羽|羽|', '嵐|岚|', '月|月|', '剣|剑|', '鴉|鸦|', '竜|龙|', '花|花|'],
      suf: {
        '势力': ['会|会|', '組|组|', '流|流派|', '社|结社|'],
        '小队': ['隊|队|', '衆|众|', '衛|卫|', '組|组|'],
        '地点': ['山|山|', '川|川|', '原|原野|', '島|岛|', '郷|乡|'],
        '物品': ['刀|刀|', '鏡|镜|', '玉|玉|', '巻|卷|']
      },
      pat: { '势力': ['{N}{S}', '{A}{N}{S}'], '小队': ['{N}{S}', '{A}{N}隊'], '地点': ['{N}{S}', '{A}{N}'], '物品': ['{N}の{S}', '{A}{N}{S}'] }
    },
    '韩国': {
      adj: ['흑|黑|', '백|白|', '적|赤|', '창|苍|', '금|金|', '영|影|', '설|雪|', '뇌|雷|'],
      noun: ['련|莲|', '우|羽|', '람|岚|', '월|月|', '검|剑|', '아|鸦|', '룡|龙|', '화|花|'],
      suf: {
        '势力': ['단|团|', '회|会|', '맹|盟|', '교|教|'],
        '小队': ['조|组|', '대|队|', '단|团|'],
        '地点': ['산|山|', '천|川|', '도|岛|', '성|城|'],
        '物品': ['검|剑|', '경|镜|', '주|珠|', '인|印|']
      },
      pat: { '势力': ['{A}{N}{S}', '{N}{S}'], '小队': ['{A}{N}{S}', '{N}{S}'], '地点': ['{N}{S}', '{A}{N}'], '物品': ['{A}{N}{S}', '{N}{S}'] }
    },
    '英语': {
      adj: ['Crimson|深红|绯红', 'Azure|苍穹|苍', 'Golden|黄金|金', 'Shadow|影子|影', 'Storm|风暴|岚', 'Silver|白银|银', 'Iron|铁|铁', 'Star|星辰|星'],
      noun: ['Lotus|莲花|莲', 'Wing|翅膀|翼', 'Blade|刀刃|刃', 'Moon|月亮|月', 'Crow|乌鸦|鸦', 'Dragon|龙|龙', 'Flame|火焰|焰', 'Oath|誓言|誓'],
      suf: {
        '势力': ['Order|骑士团|骑士团', 'Guild|行会|行会', 'Alliance|同盟|同盟', 'Company|会社|商会', 'Pact|盟约|盟约'],
        '小队': ['Squad|小队|小队', 'Crew|班组|队', 'Band|战队|团', 'Guard|卫队|卫队'],
        '地点': ['burg|城堡镇|堡', 'vale|山谷|谷', 'mont|山|山', 'haven|港|港', 'ford|渡口|渡'],
        '物品': ['Blade|刀刃|刃', 'Crown|王冠|冠', 'Amulet|护符|护符', 'Tome|典籍|书', 'Sigil|徽印|印']
      },
      pat: {
        '势力': ['The {A} {N} {S}', 'Order of the {A} {N}', '{A} {N} {S}'],
        '小队': ['{A} {N} {S}', 'Team {N}', 'The {A} {N} Guard'],
        '地点': ['{N}{S}', '{A} {N}{S}'],
        '物品': ['{A} {N} {S}', 'The {N} {S}', '{N} of the {A} Dawn']
      }
    },
    '俄罗斯': {
      adj: ['Красный|红色|赤', 'Чёрный|黑色|黑', 'Золотой|金色|金', 'Серебряный|银色|银', 'Громовой|雷鸣|雷', 'Звёздный|星辰|星', 'Ледяной|冰雪|冰', 'Теневой|暗影|影'],
      noun: ['Лотос|莲花|莲', 'Крыло|翅膀|翼', 'Клинок|刀刃|刃', 'Луна|月亮|月', 'Ворон|乌鸦|鸦', 'Дракон|龙|龙', 'Пламя|火焰|焰', 'Клятва|誓言|誓'],
      suf: {
        '势力': ['Орден|骑士团|骑士团', 'Гильдия|行会|行会', 'Союз|联盟|联盟', 'Братство|兄弟会|兄弟会'],
        '小队': ['Отряд|队伍|队', 'Дозор|哨队|哨队', 'Стража|卫队|卫队'],
        '地点': ['град|城|格勒', 'река|河|河', 'гора|山|山', 'остров|岛|岛'],
        '物品': ['Клинок|刀刃|刃', 'Венец|王冠|冠', 'Оберег|护符|护符', 'Свиток|卷轴|卷']
      },
      pat: {
        '势力': ['{S} «{A} {N}»', '{A} {N}: {S}'],
        '小队': ['Отряд «{A} {N}»', '{S} «{N}»'],
        '地点': ['{N}{S}', '{A} {N}{S}'],
        '物品': ['{S} «{A} {N}»', '{A} {N}: {S}']
      }
    },
    '法国': {
      adj: ['Rouge|红色|赤', 'Noir|黑色|黑', 'Doré|金色|金', 'Argent|银色|银', 'Bleu|苍蓝|苍', 'Étoile|星辰|星', 'Ombre|暗影|影', 'Flamme|火焰|焰'],
      noun: ['Lotus|莲花|莲', 'Aile|翅膀|翼', 'Lame|刀刃|刃', 'Lune|月亮|月', 'Corbeau|乌鸦|鸦', 'Dragon|龙|龙', 'Serment|誓言|誓', 'Fleur|花|花'],
      suf: {
        '势力': ['Ordre|骑士团|骑士团', 'Guilde|行会|行会', 'Alliance|同盟|同盟', 'Pacte|盟约|盟约'],
        '小队': ['Escouade|小队|小队', 'Garde|卫队|卫队', 'Bande|战队|团'],
        '地点': ['mont|山|山', 'ville|城|城', 'val|谷|谷', 'mer|海|海'],
        '物品': ['Lame|刀刃|刃', 'Couronne|王冠|冠', 'Sceau|徽印|印', 'Grimoire|魔典|书']
      },
      pat: {
        '势力': ['{S} {A} {N}', 'Ordre de {N} {A}'],
        '小队': ['{S} {A} {N}', 'Garde du {N}'],
        '地点': ['{N}{S}', '{A}{N}-{S}'],
        '物品': ['{S} {A} {N}', '{A} {N} {S}']
      }
    }
  };
  const ORG_TYPE = { '势力': '阵营', '小队': '阵营', '地点': '地点', '物品': '物品' };
  const ORG_ICON = { '势力': '⚔', '小队': '🛡', '地点': '🏔', '物品': '💎' };
  const CATS = ['人物', '势力', '小队', '地点', '物品'];
  let curCat = '人物';

  function splitTri(s) { const a = s.split('|'); return { w: a[0], m: a[1] || '', c: a[2] || '' }; }

  /* 组织名生成：返回 {name, cn, gender:'', meaning, cat} */
  function genOrg(culture, cat) {
    const d = ORG[culture];
    if (!d) return { name: '', cn: '', gender: '', meaning: '', cat: cat };
    const A = splitTri(pick(d.adj)), N = splitTri(pick(d.noun)), S = splitTri(pick(d.suf[cat]));
    const pat = pick(d.pat[cat]);
    const name = pat.replace('{A}', A.w).replace('{N}', N.w).replace('{S}', S.w);
    const hanzi = culture === '中文' || culture === '日本' || culture === '韩国';
    const cn = hanzi ? '' : (A.c + N.c + S.c);
    const mp = [];
    if (pat.includes('{A}')) mp.push(A.w + '＝' + A.m);
    if (pat.includes('{N}')) mp.push(N.w + '＝' + N.m);
    if (pat.includes('{S}')) mp.push(S.w + '＝' + S.m);
    const meaning = mp.join('　');
    return { name: name, cn: cn, gender: '', meaning: meaning, cat: cat };
  }

  /* ---------- 生成 ---------- */
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function lookupMean(map, token) {
    if (!map || !token) return null;
    return map[token] || null;
  }

  /* 返回 {name, cn, gender, meaning}；cn 为中文译名（与原名相同时为空串） */
  function genOne(culture, gender) {
    if (curCat !== '人物') return genOrg(culture, curCat);
    const d = DATA[culture];
    if (!d) return { name: '', cn: '', gender: '', meaning: '' };
    const realGender = gender || (Math.random() < 0.5 ? '男' : '女');

    /* 俄语：名 + 按性别变格的姓 */
    if (culture === '俄罗斯') {
      const idx = realGender === '男'
        ? Math.floor(Math.random() * d.male.length)
        : Math.floor(Math.random() * d.female.length);
      const given = realGender === '男' ? d.male[idx] : d.female[idx];
      const sur = realGender === '男' ? d.surnamesM[idx % d.surnamesM.length] : d.surnamesF[idx % d.surnamesF.length];
      const cnSur = realGender === '男' ? d.cnSurM[idx % d.cnSurM.length] : d.cnSurF[idx % d.cnSurF.length];
      const cnGiven = lookupMean(d.cn, given) || '';
      const gm = lookupMean(d.mean, given);
      const sm = lookupMean(d.mean, sur);
      const parts = [];
      if (gm) parts.push(given + '＝' + gm.join('；'));
      if (sm) parts.push(sur + '＝' + sm.join('；'));
      return { name: given + ' ' + sur, cn: (cnGiven || '·') !== '·' ? cnGiven + '·' + cnSur : cnGiven + '·' + cnSur, gender: realGender, meaning: parts.join('　') };
    }

    const sIdx = Math.floor(Math.random() * d.surnames.length);
    const surname = d.surnames[sIdx];
    const pool = realGender === '男' ? d.male : d.female;
    const given = pick(pool);

    if (culture === '英语' || culture === '法国') {
      const cnGiven = lookupMean(d.cn, given) || '';
      const cnSur = d.cnSur ? (d.cnSur[sIdx] || '') : (lookupMean(d.cn, surname) || '');
      const gm = lookupMean(d.mean, given);
      const sm = lookupMean(d.mean, surname);
      const parts = [];
      if (gm) parts.push(given + '＝' + gm.join('；'));
      if (sm) parts.push(surname + '＝' + sm.join('；'));
      return {
        name: given + ' ' + surname,
        cn: (cnGiven && cnSur) ? cnGiven + '·' + cnSur : (cnGiven + cnSur),
        gender: realGender, meaning: parts.join('　')
      };
    }

    /* 韩国：汉字姓 + 汉字名 */
    if (culture === '韩国') {
      const cnSur = d.cnSur[sIdx] || '';
      const cnGiven = lookupMean(d.cn, given) || '';
      const gm = lookupMean(d.mean, given);
      return {
        name: surname + given, cn: cnSur + cnGiven, gender: realGender,
        meaning: gm ? given + '＝' + gm.join('；') : ''
      };
    }

    /* 日本：汉字名即为中文写法；假名查 cn 翻译 */
    if (culture === '日本') {
      const cnGiven = lookupMean(d.cn, given) || '';
      const gm = lookupMean(d.mean, given);
      return {
        name: surname + given, cn: '', gender: realGender,
        meaning: gm ? (cnGiven ? given + '（' + cnGiven + '）＝' + gm.join('；') : given + '＝' + gm.join('；')) : ''
      };
    }

    /* 中文 */
    /* 音节组合引擎：55% 概率从字池即兴合成新名字（组合数以千计），其余走经典词库 */
    if (Math.random() < 0.55) {
      const composed = composeCn(realGender);
      if (composed) {
        return { name: surname + composed.name, cn: '', gender: realGender, meaning: composed.name + '＝' + composed.meaning };
      }
    }
    let givenName = given;
    const gm = lookupMean(d.mean, given);
    let meaning = '';
    if (gm) meaning = givenName + '＝' + gm.join('；');
    return { name: surname + givenName, cn: '', gender: realGender, meaning: meaning };
  }

  /* ---------- 中文音节组合引擎 ----------
     字池按语义分组，按性别加权抽取两字组合，释义由单字义自动拼装。
     自然×自然、品格×自然、虚字引导等模式覆盖：组合空间数千，远超固定词库。 ---------- */
  const SYL_NATURE = { 云:'云霞', 川:'江河', 岳:'高山', 霜:'秋霜', 雪:'白雪', 星:'星辰', 辰:'日月星', 岚:'山间雾气', 枫:'枫叶', 桐:'梧桐', 松:'青松', 竹:'修竹', 梅:'寒梅', 兰:'幽兰', 荷:'清荷', 泉:'清泉', 岩:'磐石', 峰:'奇峰', 野:'旷野', 谷:'幽谷', 溪:'清溪', 湖:'平湖', 海:'沧海', 江:'大江', 雨:'细雨', 露:'甘露', 风:'清风', 雷:'惊雷', 虹:'长虹', 霞:'云霞', 曦:'晨光', 晓:'破晓', 暮:'暮色', 晨:'清晨', 春:'春日', 秋:'秋日', 月:'明月', 阳:'朝阳', 昭:'明亮', 洲:'水中小岛', 崖:'山崖', 潭:'深潭', 澜:'波澜', 涛:'波涛', 灼:'明亮炽盛', 燃:'燃烧' };
  const SYL_VIRTUE = { 浩:'浩大', 毅:'坚毅', 坚:'坚定', 诚:'诚实', 谦:'谦逊', 谨:'谨慎', 勇:'勇敢', 正:'正直', 忠:'忠诚', 信:'信义', 仁:'仁爱', 德:'德行', 贤:'贤明', 慧:'聪慧', 敏:'敏思', 雅:'雅致', 静:'宁静', 宁:'安宁', 和:'平和', 悦:'喜悦', 清:'清正', 明:'明澈', 睿:'睿智', 志:'志向', 远:'志存高远', 承:'担当', 铭:'铭记', 端:'端正', 弘:'弘大', 致:'极致', 修:'修身' };
  const SYL_MOTION = { 行:'行走', 歌:'放歌', 吟:'吟咏', 舞:'起舞', 听:'聆听', 望:'眺望', 思:'思索', 念:'思念', 忆:'追忆', 梦:'梦想', 醉:'沉醉', 归:'归来', 飞:'飞翔', 翔:'翱翔', 驰:'驰骋', 渡:'渡越', 航:'远航', 泊:'停泊', 栖:'栖居', 隐:'隐逸', 追:'追寻', 逐:'追逐', 御:'驾驭', 探:'探求', 寻:'寻觅', 观:'观照' };
  const SYL_GRAM = { 之:'（文言助词）', 亦:'也', 若:'如同', 如:'如意', 似:'好似', 兮:'（楚辞语气）', 然:'…的样子', 可:'可以', 自:'自然', 以:'用' };
  const SYL_FEM = { 樱:'樱花', 蔷:'蔷薇', 薇:'蔷薇', 茉:'茉莉', 莉:'茉莉', 璃:'琉璃', 纱:'轻纱', 绫:'绫罗', 黛:'青黛', 琼:'美玉', 瑶:'美玉', 瑾:'美玉', 璇:'美玉', 芸:'芸香', 蕊:'花蕊', 棠:'海棠', 杏:'杏花', 桃:'桃花', 绣:'锦绣', 婉:'婉约', 娴:'娴静', 柔:'温柔', 蝶:'蝴蝶', 莺:'黄莺', 燕:'燕子', 织:'织造', 缨:'红缨' };
  const SYL_MASC = { 剑:'长剑', 锋:'锋芒', 铁:'坚铁', 石:'磐石', 霄:'云霄', 鸿:'鸿鹄', 鹏:'大鹏', 鲲:'鲲鹏', 戟:'长戟', 弓:'弯弓', 骁:'骁勇', 猛:'威猛', 霸:'霸气', 战:'征战', 征:'远征', 破:'破阵', 定:'平定', 安:'安定', 靖:'平靖' };
  function pickChar(pool) {
    const ks = Object.keys(pool);
    const c = ks[Math.floor(Math.random() * ks.length)];
    return { c: c, m: pool[c] };
  }
  function composeCn(gender) {
    const N = SYL_NATURE, V = SYL_VIRTUE, M = SYL_MOTION, G = SYL_GRAM, F = SYL_FEM, MA = SYL_MASC;
    /* 模式表：[首字池, 次字池, 权重] —— 按性别加权 */
    const patterns = gender === '女'
      ? [[F, N, 26], [N, F, 18], [F, F, 14], [G, F, 14], [V, F, 10], [N, N, 10], [F, M, 8]]
      : [[V, N, 22], [N, N, 16], [M, N, 14], [G, N, 10], [N, M, 10], [V, M, 8], [MA, N, 12], [V, MA, 8]];
    let total = 0;
    patterns.forEach(function (p) { total += p[2]; });
    let r = Math.random() * total, pat = patterns[0];
    for (const p of patterns) { r -= p[2]; if (r <= 0) { pat = p; break; } }
    const a = pickChar(pat[0]), b = pickChar(pat[1]);
    if (!a || !b || a.c === b.c) return null;
    const meaning = (a.m === '（文言助词）' || a.m === '（楚辞语气）') ? b.m + '；' + a.m : a.m + '；' + b.m;
    return { name: a.c + b.c, meaning: meaning };
  }

  /* ---------- 视图 ---------- */
  function esc(s) { return WF.esc(s); }

  async function render() {
    const v = document.getElementById('view-namegen');
    if (!v) return;
    /* 中文、日本、韩国名字是汉字写法，英文界面只提供拉丁字母的英语、俄语、法语名字 */
    const CJK_CULTURES = ['中文', '日本', '韩国'];
    const cultures = Object.keys(DATA).filter(function (c) { return WF.lang === 'zh' || CJK_CULTURES.indexOf(c) === -1; });
    v.innerHTML =
      '<div class="collab-wrap">' +
      '<div class="page-head"><h2>🎲 取名器</h2><p>多国名字随机生成，附中文译名、中文释义与性别标注。纯本地词库，离线可用。</p></div>' +
      '<div class="card collab-card">' +
      '<div class="chip-row" id="ng-cultures">' +
      cultures.map(function (c, i) {
        return '<button class="chip' + (i === 0 ? ' on' : '') + '" data-culture="' + esc(c) + '">' + DATA[c].icon + ' ' + esc(c) + '</button>';
      }).join('') +
      '</div>' +
      '<div class="chip-row" id="ng-cats">' +
      CATS.map(function (ct, i) { return '<button class="chip' + (ct === curCat ? ' on' : '') + '" data-cat="' + ct + '">' + (ct === '人物' ? '🧑' : ORG_ICON[ct]) + ' ' + ct + '</button>'; }).join('') +
      '</div>' +
      '<div class="chip-row">' +
      '<button class="chip on" data-gender="男">男名</button>' +
      '<button class="chip" data-gender="女">女名</button>' +
      '<button class="chip" data-gender="">随机性别</button>' +
      '<span class="ng-count">数量 <input type="number" id="ng-count" value="8" min="1" max="48" step="1"></span>' +
      '</div>' +
      '<div class="collab-btnrow"><button class="btn primary" data-action="namegen-roll">🎲 生成一批</button>' +
      '<button class="btn" data-action="namegen-save-all">📚 全部存为角色条目</button>' +
      '<button class="btn" data-action="namegen-copy-all">📋 复制全部名字</button></div>' +
      '<div class="ng-grid" id="ng-results"><div class="collab-muted">选好文化后点「生成一批」</div></div>' +
      '<div class="help-md collab-help"><p>点击 📋 复制名字；「存为条目」会把名字（含中文译名与释义）写入<b>当前世界</b>的角色分类。一个名字有多种含义时会全部列出。</p></div>' +
      '</div></div>';

    v.querySelector('#ng-cultures').addEventListener('click', function (e) {
      const chip = e.target.closest('[data-culture]');
      if (!chip) return;
      v.querySelectorAll('#ng-cultures .chip').forEach(function (c) { c.classList.remove('on'); });
      chip.classList.add('on');
    });
    v.querySelector('#ng-cats').addEventListener('click', function (e) {
      const chip = e.target.closest('[data-cat]');
      if (!chip) return;
      curCat = chip.dataset.cat;
      v.querySelectorAll('#ng-cats .chip').forEach(function (c) { c.classList.remove('on'); });
      chip.classList.add('on');
    });
    const genderRow = v.querySelectorAll('.chip-row')[1];
    genderRow.addEventListener('click', function (e) {
      const chip = e.target.closest('[data-gender]');
      if (!chip) return;
      genderRow.querySelectorAll('.chip').forEach(function (c) { c.classList.remove('on'); });
      chip.classList.add('on');
    });
  }

  function currentCulture() {
    const on = document.querySelector('#ng-cultures .chip.on');
    return on ? on.dataset.culture : '中文';
  }
  function currentGender() {
    const on = document.querySelector('.chip[data-gender].on');
    return on ? on.dataset.gender : '男';
  }
  function currentCount() {
    const el = document.getElementById('ng-count');
    return WF.clamp(Number(el && el.value) || 8, 1, 48);
  }

  function roll() {
    const culture = currentCulture(), gender = currentGender(), n = currentCount();
    const box = document.getElementById('ng-results');
    if (!box) return;
    const seen = {};
    const list = [];
    for (let i = 0; i < n * 4 && list.length < n; i++) {
      const r = genOne(culture, gender);
      /* 英文界面：不附中文译名与中文释义 */
      if (WF.lang !== 'zh') { r.cn = ''; r.meaning = ''; }
      if (!r.name || seen[r.name]) continue;
      seen[r.name] = true;
      list.push(r);
    }
    box.innerHTML = list.map(function (r) {
      return '<div class="ng-item" data-name="' + esc(r.name) + '">' +
        '<div class="ng-body">' +
        '<span class="ng-name" data-wf-skip>' + esc(r.name) + '</span>' +
        ' ' + (r.cat ? '<span class="ng-gender m">' + ORG_ICON[r.cat] + ' ' + esc(WF.t(r.cat)) + '</span>' : '<span class="ng-gender ' + (r.gender === '男' ? 'm' : 'f') + '">' + esc(WF.t(r.gender === '男' ? '♂ 男' : '♀ 女')) + '</span>') +
        (r.cn ? '<div class="ng-cn" data-wf-skip>🀄 ' + esc(r.cn) + '</div>' : '') +
        (r.meaning ? '<div class="ng-mean" data-wf-skip>📖 ' + esc(r.meaning) + '</div>' : '') +
        '</div>' +
        '<span class="ng-ops">' +
        '<button class="btn small" data-action="namegen-copy" data-name="' + esc(r.name) + '">📋</button>' +
        '<button class="btn small" data-action="namegen-fav" data-name="' + esc(r.name) + '" data-cn="' + esc(r.cn) + '" data-meaning="' + esc(r.meaning) + '" data-gender="' + esc(r.gender || '') + '" title="收藏">⭐</button>' +
        '<button class="btn small" data-action="namegen-save" data-name="' + esc(r.name) + '" data-cn="' + esc(r.cn) + '" data-meaning="' + esc(r.meaning) + '" data-cat="' + esc(r.cat || '') + '">存为条目</button>' +
        '</span></div>';
    }).join('');
  }

  function nameToEntry(name, cnName, meaning, cat) {
    return (async function () {
      const wid = WF.app.worldId;
      if (!wid) { WF.toast('请先选择或新建一个世界', 'warn'); return false; }
      const culture = currentCulture();
      const entry = {
        id: WF.uid(), worldId: wid, type: cat ? ORG_TYPE[cat] || '其他' : '角色', name: name,
        body: '随机取名灵感（' + culture + '）。' +
          (cnName ? '\n中文译名：' + cnName : '') +
          (meaning ? '\n释义：' + meaning.replace(/　/g, '\n') : ''),
        tags: ['灵感', culture], fields: {}, cover: WF.makeCover(name, '#7c6cff', '🧑'),
        favorite: false, createdAt: Date.now(), updatedAt: Date.now()
      };
      await WF.db.put('entries', entry);
      WF.wiki.render();
      return true;
    })();
  }

  /* ---------- 动作 ---------- */
  WF.action('namegen-roll', function () { roll(); });
  /* 收藏夹 */
  WF.action('namegen-fav', function (el) {
    const nm = el.dataset.name;
    const idx = favs.findIndex(function (f) { return f.name === nm; });
    if (idx !== -1) { favs.splice(idx, 1); el.textContent = '⭐'; WF.toast('已取消收藏'); }
    else {
      favs.push({ name: nm, cn: el.dataset.cn || '', meaning: el.dataset.meaning || '', gender: el.dataset.gender || '' });
      el.textContent = '🌟';
      WF.toast('已收藏「' + nm + '」', 'ok');
    }
    saveFavs();
  });

  /* 收藏夹面板 */
  WF.action('namegen-fav-panel', function () {
    const existing = document.getElementById('ng-favs');
    if (existing) { existing.remove(); return; }
    const panel = document.createElement('div');
    panel.className = 'collab-card';
    panel.id = 'ng-favs';
    panel.style.marginTop = '10px';
    panel.innerHTML = '<div class="box-label">⭐ 收藏夹（' + favs.length + '）</div>' +
      (favs.length
        ? '<div class="ng-grid">' + favs.map(function (f) {
            return '<div class="ng-item"><div class="ng-body"><span class="ng-name" data-wf-skip>' + esc(f.name) + '</span>' +
              (f.cn ? '<div class="ng-cn" data-wf-skip>🀄 ' + esc(f.cn) + '</div>' : '') +
              (f.meaning ? '<div class="ng-mean" data-wf-skip>📖 ' + esc(f.meaning) + '</div>' : '') + '</div>' +
              '<span class="ng-ops"><button class="btn small" data-action="namegen-copy" data-name="' + esc(f.name) + '">📋</button>' +
              '<button class="btn small danger" data-action="namegen-fav-del" data-name="' + esc(f.name) + '">✕</button></span></div>';
          }).join('') +
          '<div style="margin-top:8px"><button class="btn small danger" data-action="namegen-fav-clear">🗑️ 清空收藏</button></div>'
        : '<div class="collab-muted">还没有收藏的名字。点击 ⭐ 按钮收藏。</div>');
    v.parentNode.insertBefore(panel, v.nextSibling);
  });
  WF.action('namegen-fav-del', function (el) {
    favs = favs.filter(function (f) { return f.name !== el.dataset.name; });
    saveFavs();
    var panel = document.getElementById('ng-favs');
    if (panel) { panel.remove(); WF.actions['namegen-fav-panel'](); }
  });
  WF.action('namegen-fav-clear', function () {
    favs = []; saveFavs();
    var panel = document.getElementById('ng-favs');
    if (panel) panel.remove();
  });
  WF.action('namegen-copy', function (el) {
    const nm = el.dataset.name;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(nm).then(function () { WF.toast('已复制：' + nm, 'ok'); },
        function () { WF.toast('复制失败', 'warn'); });
    } else { WF.toast(nm); }
  });
  WF.action('namegen-save', async function (el) {
    const ok = await nameToEntry(el.dataset.name, el.dataset.cn || '', el.dataset.meaning || '', el.dataset.cat || '');
    if (ok) WF.toast('已存为角色条目：' + el.dataset.name, 'ok');
  });
  WF.action('namegen-save-all', async function () {
    const items = [...document.querySelectorAll('#ng-results .ng-item')];
    if (!items.length) { WF.toast('先生成一批名字', 'warn'); return; }
    for (const it of items) {
      const btn = it.querySelector('[data-meaning]');
      await nameToEntry(it.dataset.name, btn ? (btn.dataset.cn || '') : '', btn ? (btn.dataset.meaning || '') : '', btn ? (btn.dataset.cat || '') : '');
    }
    WF.toast('已存 ' + items.length + ' 个角色条目', 'ok');
  });

  return { render: render };
})();
