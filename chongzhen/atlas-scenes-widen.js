/* Editorial cuts only. Place names bind to story-data.js, not new coordinates.
   Reading notes do not mint claim IDs, location grants or changes of control. */
const beat=(id,text,places,zoom=8,durationMs=6000)=>({
  id,durationMs,
  camera:{mode:'overview',place:places[0],zoom},
  caption:{source:'editorial',text},
  emphasis:{places}
});
const ningyuan='宁远（今兴城）', jinzhou='锦州', daling='大凌河城一带';
const guihua='归化（今呼和浩特一带）', shengjing='盛京（沈阳）', zhouzhi='盩厔（今周至）';

export default [
  {id:'s05',beats:[
    beat('summons','到了崇祯三年，袁崇焕仍关押在北京。这桩案子还没走到结局。',['北京']),
    beat('sentence','崇祯三年，袁崇焕在北京被处死。案情不能只用一句传言解释。',['北京',ningyuan,jinzhou],7),
    beat('still-here','人已不在，地名还在。向东看，宁远与锦州仍是朝廷要面对的辽西。',[ningyuan,jinzhou])
  ]},
  {id:'s06',beats:[
    beat('supplies','大凌河城被围。祖大寿还在城里，粮食却已见底。',[daling]),
    beat('pledge','祖大寿在这里降了后金。他说，妻儿还在另一座城。',[daling,jinzhou]),
    beat('return','那座城是锦州。祖大寿随后回到这里，又为明朝守城。',[jinzhou])
  ]},
  {id:'s08',beats:[
    beat('steppe','以归化辨认北方草原。林丹汗去世后，察哈尔部分人众归附后金。',[guihua],6),
    beat('mausoleum','再看南边。崇祯八年正月，凤阳失守，明皇陵的楼殿被焚。',['凤阳'],6),
    beat('two-horizons','一北一南，两件事都牵动北京。它们并不是同一队人走过的两站。',['北京',guihua,'凤阳'],7,7200)
  ]},
  {id:'s09',beats:[
    beat('dynasty','在盛京，皇太极称帝。从这一年起，后金有了新国号：大清。',[shengjing],7),
    beat('shaanxi','同年，陕西另有一则消息。孙传庭在盩厔擒获高迎祥。',[zhouzhi],7),
    beat('parallel','一边立了新国号，一边少了一位首领。高迎祥被擒，不等于各地起事就此平息。',[shengjing,zhouzhi],7,7000)
  ]}
];

const ming23={title:'《明史》卷23 · 庄烈帝一',url:'https://zh.wikisource.org/wiki/明史/卷23'};
const qing2={title:'《清史稿》卷2 · 太宗本纪一',url:'https://zh.wikisource.org/wiki/清史稿/卷2'};
export const notes=[
  {id:'s05',question:'督师离场，哪两座城仍在？',
    notInfer:'下狱在崇祯二年冬，处死在三年八月。北京作城级锚点，传言不作单一死因，辽西地名不表示城池易手。',
    sources:[ming23,{title:'《明史》卷259 · 袁崇焕传',url:'https://zh.wikisource.org/wiki/明史/卷259'}]},
  {id:'s06',displayDate:'1631年｜崇祯四年',question:'祖大寿降后金后去了哪座城？',
    notInfer:'大凌河只标区域。投降和重入锦州分属农历十月、十一月，不限于秋季；不画路线，不提前宣判最终归属。',
    sources:[{title:'《清史稿》卷234 · 祖大寿传',url:'https://zh.wikisource.org/wiki/清史稿/卷234'},qing2]},
  {id:'s08',question:'草原和凤阳，哪一处牵动皇陵？',
    notInfer:'归化只作方位参照，不代表林丹汗去世或归附的确切地点。凤阳指明皇陵。南北按空间并列，不按行动顺序或因果排序。',
    sources:[qing2,ming23]},
  {id:'s09',question:'哪里改国号，哪里传来擒获消息？',
    notInfer:'盛京指皇太极改国号，并非此时改城名；盩厔只到县域。两件事同年不同日，不能据此填涂疆界或推定其余人物退场。',
    sources:[{title:'故宫博物院 · 皇太极 · 崇德元年',url:'https://www.dpm.org.cn/court/lineage/226251.html'},ming23]}
];
