/*
 * Narrative chapters: CHAPTERS (6 chapters) and their non-uniform timeline labels.
 *
 * EXTRACTED VERBATIM from act-1/index.html (the frozen Act 1 reference build).
 * All narrative strings, numbers, coordinates and labels are copied exactly.
 * DO NOT reword, paraphrase, translate or "improve" any Chinese text here.
 * If the source text changes, it must change in act-1 and be re-extracted.
 */

export const CHAPTERS = [
        {
          kicker:"第一场 · 起兵", title:"十三副甲起兵", years:"1583 — 1588 · 建州左卫",
          weight:6, duration:8000, speed:"中速", shot:0, focus:[62,52], terr:0,
          heroRole:"建州女真首领 · 时年二十五岁",
          veil:"祖父、父亲在古勒城之役中被明军误杀。他向明廷讨还遗甲，只得十三副铠甲——他就以这十三副甲起兵，从攻打图伦城开始，一步步走上统一建州之路。",
          narr:[
            "万历十一年（1583），二十五岁的努尔哈赤以<b>十三副遗甲</b>起兵。他的起点小得不能再小：建州女真散为五部，彼此攻杀，明廷则以「分而治之」的羁縻之策居中制衡。",
            "但他打仗极有耐心：先弱后强、招抚与征伐并用，五年之内，建州五部基本归于一统。地图上赫图阿拉周围那一小块金色，就是后来一切故事的种子。"
          ],
          facts:[
            "<b>1583</b> · 以十三副甲起兵，攻图伦城，开启统一建州之战",
            "<b>1588</b> · 建州五部大体统一，筑城于费阿拉山城",
            "此时他的地盘，不过辽东边墙外一隅——明廷眼中，他仍是「恭顺」的建州都指挥使"
          ],
          balance:[88,"明强金弱：后金尚未存在，建州只是女真诸部之一。"],
          alliance:false, attack:false, routes:false, griev:false, chain:false, steps:false
        },
        {
          kicker:"第二场 · 统一女真", title:"古勒山一战定诸部", years:"1593 — 1607 · 女真诸部",
          weight:7, duration:9000, speed:"快进", shot:1, focus:[59,33], terr:1,
          heroRole:"建州之主 · 正在吞并女真诸部的征服者",
          veil:"1593年，海西女真叶赫部纠合九部联军三万来攻。努尔哈赤在古勒山以逸待劳，一战破之——此后诸部闻风而降，统一女真只剩下时间问题。",
          narr:[
            "万历二十一年（1593），叶赫、哈达、乌拉、辉发等<b>九部联军</b>三万人分三路来犯。努尔哈赤登古勒山布阵，先破其先锋，再乘胜追击，九部联军溃散。",
            "古勒山之战是转折点：此后十四年，哈达、辉发、乌拉相继被吞并，海西女真只剩叶赫孤悬。镜头拉远看——金色版图正沿着松花江与辽河上游，一块一块向北漫开。"
          ],
          facts:[
            "<b>1593</b> · 古勒山之战，以少胜多击溃九部联军",
            "<b>1599–1613</b> · 灭哈达、辉发、乌拉，海西四部去其三",
            "<b>1615</b> · 整编八旗：黄、白、红、蓝四旗扩为八旗，军民一体",
            "叶赫因受明廷庇护未下——这笔账，被记进了后来的「七大恨」"
          ],
          balance:[76,"攻守未变，但建州已从一部变为诸部之主，明廷的羁縻开始失效。"],
          alliance:false, attack:false, routes:false, griev:false, chain:false, steps:false
        },
        {
          kicker:"第三场 · 建国结盟", title:"建立后金 · 北联蒙古", years:"1615 — 1616 · 赫图阿拉",
          weight:6, duration:8000, speed:"中速", shot:0, focus:[50,36], terr:2,
          heroRole:"大金国汗 · 五十八岁",
          veil:"1616年正月，努尔哈赤在赫图阿拉称汗，国号大金——史称后金。与此同时，他用联姻与会盟把科尔沁蒙古绑上战车：西边的敌人，先变成盟友。",
          narr:[
            "全景拉开：万历四十四年（1616），努尔哈赤正式建国称汗。八旗制度把女真社会改造成一架战争机器——<b>出则为兵，入则为民</b>，动员效率远非明军卫所可比。",
            "更关键的一步在西北：他与<b>科尔沁蒙古</b>联姻结盟。地图上那条金色虚线，意味着日后清军可以绕过辽东防线、借道蒙古直叩关内——1616年埋下的线，要到十多年后才收紧。"
          ],
          facts:[
            "<b>1616</b> · 赫图阿拉称汗，建元天命，国号大金（后金）",
            "<b>1612 起</b> · 与科尔沁部联姻会盟，蒙古骑兵成为翼侧",
            "建国即是宣战姿态：一个与明廷平行的政权，在边墙外立了起来"
          ],
          balance:[68,"后金已成一国之势：有都城、有汗号、有八旗、有盟友。"],
          alliance:true, attack:false, routes:false, griev:false, chain:false, steps:false
        },
        {
          kicker:"第四场 · 宣战", title:"七大恨 · 兵出抚顺", years:"1618 · 天命三年",
          weight:8, duration:10000, speed:"放慢", shot:2, focus:[55,48], terr:3,
          heroRole:"后金大汗 · 向明朝宣战的人",
          veil:"1618年四月，努尔哈赤以「七大恨」誓师祭天——三十五年的积怨被写成一份战书。誓师当日，他亲率两万八旗，直扑抚顺。",
          narr:[
            "「七大恨」不是一时之怒，而是把三十五年里祖父之死、叶赫悔婚、边境退地一笔笔算清的总账。它既是檄文，也是动员令：<b>从此不再是部落纠纷，而是两国之战</b>。",
            "抚顺守将李永芳出降，清河城副将邹储贤战死。努尔哈赤的打法已成型：诱明军出城野战、围点打援、招降纳叛。镜头推近抚顺——明廷这才意识到，边墙外的那个人，不再是可以招安的对象。"
          ],
          facts:[
            "<b>1618 年四月</b> · 发布「七大恨」，攻克抚顺，李永芳降",
            "<b>1618 年七月</b> · 破清河城，副将邹储贤等战死",
            "明廷震动：调兵遣将，以杨镐为辽东经略，筹划四路进兵「捣其巢穴」",
            "为筹辽东军费，<b>辽饷加派</b>自此年始——尾声里还会再见到它"
          ],
          balance:[60,"后金由守转攻，明廷由羁縻转入征剿——攻守之势，自此开始倒转。"],
          alliance:true, attack:true, routes:false, griev:true, chain:false, steps:false
        },
        {
          kicker:"第五场 · 决战", title:"萨尔浒：五日倾覆四路", years:"1619 · 万历四十七年三月",
          weight:44, duration:32000, speed:"极慢 · 一分钟一场地看", shot:3, focus:[56,49], terr:3,
          heroRole:"后金大汗 · 六十一岁 · 以一敌四的统帅",
          veil:"明军四路十万（含朝鲜军与叶赫助兵，号称四十七万）分进合击，直指赫图阿拉。努尔哈赤的回答只有一句：『凭尔几路来，我只一路去。』",
          narr:[
            "万历四十七年（1619）三月，辽东经略杨镐集四路大军会攻赫图阿拉：西路杜松出抚顺，北路马林出开原，东路刘綎出宽甸，南路李如柏出清河，另有朝鲜军万余随东路助战。",
            "努尔哈赤不分兵堵截，而是集中六万八旗于赫图阿拉与萨尔浒之间，<b>以一路对一路，逐路击破</b>。五天之内，四路明军被一条一条拆开、吃掉——这是决定辽东命运的一战。"
          ],
          facts:[
            "<b>明军</b> · 四路实数约八九万，朝鲜军万余、叶赫兵助战，号称四十七万",
            "<b>后金</b> · 八旗约六万，内线作战，情报与地形尽在其手",
            "<b>结果</b> · 三路主将杜松、马林（遁走后败亡）、刘綎相继战死，明军损失四五万人",
            "杨镐下狱（后处死），熊廷弼临危受命经略辽东——守势自此而始"
          ],
          balance:[45,"一战易势：明朝在辽东的进攻力量被打断，后金由边患变为国敌。"],
          alliance:true, attack:false, routes:true, griev:false, chain:false, steps:true
        },
        {
          kicker:"尾声 · 后续影响", title:"八年的连锁反应", years:"1619 — 1627 · 从辽东到北京",
          weight:7, duration:11000, speed:"重新加速 · 八年掠过", shot:0, focus:[50,45], terr:4,
          heroRole:"努尔哈赤 · 1626 年宁远城下负伤，是年去世——但他点燃的链条还在走",
          veil:"萨尔浒的硝烟散了，账却刚刚开始算：辽东的兵、朝廷的钱、皇帝的人，一个接一个被拖进这场战争。镜头重新拉回全景——接下来八年，时间加速。",
          narr:[
            "萨尔浒没有直接导致任何一位皇帝的上台——它启动的是一条<b>八年的连锁反应</b>。先是军事：辽东精锐尽丧，明朝在东北由战略进攻永久转为战略防御，两年后沈阳、辽阳相继失守，防线一路退向辽西。",
            "接着是财政：为补辽东这个无底洞，<b>辽饷</b>从 1618 年起层层加派，成为压在帝国田赋上的第一块石头。然后是朝局：辽事每坏一分，朝中党争就烈一分，经略、督师走马灯般更换，前线与朝廷彼此消耗。",
            "1620 年万历去世，泰昌一月而崩，天启少年即位；1627 年天启去世，崇祯接过的江山，辽东已空、财政已竭、朝廷已裂。炮声停在萨尔浒，可这个摊子，才刚刚开始。"
          ],
          facts:[
            "<b>1619</b> · 萨尔浒败后，开原、铁岭失守，叶赫被灭，女真全境归一",
            "<b>1621</b> · 沈阳、辽阳陷落，辽河以东尽失，辽西走廊成最后屏障",
            "<b>1618–1627</b> · 辽饷屡次加派，岁增数百万两，财政与民力俱困",
            "<b>1620 / 1627</b> · 万历崩、泰昌一月、天启七年而终——三帝更迭皆在这条链上"
          ],
          balance:[38,"势已成：后金站稳辽东，明朝则要在财政与党争的泥沼里守一条越来越短的防线。"],
          alliance:true, attack:false, routes:false, griev:false, chain:true, steps:false
        }
      ];

/* Timeline segment flex widths are CHAPTERS[i].weight; segment durations are CHAPTERS[i].duration (ms). */

export const TIMELINE_SHORT_NAMES = ["十三副甲","统一女真","建后金","七大恨","萨尔浒","尾声·崇祯即位"];

export const TIMELINE_YEAR_LABELS = ["1583","1593","1616","1618","1619","1619→1627"];

/* The timeline is non-uniform: segment width = weight, playback time = duration. */
export const CHAPTER_TIMELINE = CHAPTERS.map((ch, i) => ({
  index: i,
  shortName: TIMELINE_SHORT_NAMES[i],
  yearLabel: TIMELINE_YEAR_LABELS[i],
  weight: ch.weight,
  duration: ch.duration
}));
