// Source preview only: historical narration, not claim entitlements. Dates in
// captions follow the named dynasty's calendar, not a Gregorian conversion.
const beat=(id,durationMs,places,text)=>({
  id,durationMs,
  camera:{mode:places.length===1?'focus':'overview',place:places[0],zoom:8},
  caption:{source:'editorial',text},
  emphasis:{places}
});

export default [
  {id:'s15',beats:[
    // Use consecutive close-ups rather than collide the present river label
    // with the city, or draw an unevidenced seventeenth-century inundation.
    beat('huanghe',5200,['黄河（今河道示意）'],'先看开封北面的黄河。这是今天的河道，不能拿它划出当年的水线。'),
    beat('kaifeng',6200,['开封'],'崇祯十五年九月，河水涌入开封。水患留下了痕迹，决河的责任却有不同记载。'),
    beat('earlier-memo',5900,['北京'],'把日历往前翻。开封水患之前，陈新甲与清议和的密事已在北京传开。和议未成，他也丢了性命。')
  ]},
  {id:'s16',beats:[
    beat('xiangyang',5100,['襄阳'],'汉水边的襄阳，李自成给它改了名字，叫“襄京”。'),
    beat('wuchang',5100,['武昌'],'崇祯十六年五月，长江边的武昌易手。进城的是张献忠。'),
    beat('two-cities',5500,['襄阳','武昌'],'把两城放回一张图：西北的襄阳是李自成，东南的武昌是张献忠。')
  ]},
  {id:'s17',beats:[
    beat('shengjing',6100,['盛京（沈阳）'],'崇德八年八月，皇太极在盛京去世。年幼的福临继位，多尔衮与济尔哈朗辅政。'),
    beat('tongguan',5100,['潼关'],'同年，崇祯十六年十月，潼关失守，明朝督师孙传庭战死。'),
    beat('two-records',5400,['潼关','盛京（沈阳）'],'一处是明廷失去督师，一处是清廷换了皇帝。翻在同一页，事情却各有来由。')
  ]},
  {id:'s18',beats:[
    beat('xian',4700,['西安'],'崇祯十七年正月，李自成在西安建号大顺。'),
    beat('taiyuan',4800,['太原','西安'],'二月，太原易手。把西安留在图上，就能看出两件事相隔多远。'),
    beat('beijing',6300,['北京','西安'],'北京仍是明朝京师。是南迁，还是先让太子去南京？朝臣提出了两种主张，崇祯都没有准。')
  ]}
];

// Sources are reading notes for editors only. No map feature receives a
// reviewed badge, political geometry, or licence to invent a route from them.
const ming=volume=>({title:'《明史》卷'+volume,url:'https://zh.wikisource.org/wiki/明史/卷'+volume});
export const notes=[
  {id:'s15',question:'水进了哪座城？',notInfer:'今河道不能还原历史河道、决口位置或淹没范围。北京一拍是倒叙，议和失败不是水患的后果。',
    sources:[ming(24),ming(309),ming(257),{title:'开封 1642 年洪水考古研究（Scientific Reports）',url:'https://pubmed.ncbi.nlm.nih.gov/32111852/'}]},
  {id:'s16',question:'两座江城，各是谁的故事？',notInfer:'两处人事不能拼成单一辖区；不提前加后来国号。',
    sources:[ming(309),ming(24)]},
  {id:'s17',question:'盛京和潼关，各发生了什么？',notInfer:'八月与十月先后，不是同日，也不证明两地事件有因果关系。',
    sources:[{title:'《清史稿》卷4',url:'https://zh.wikisource.org/wiki/清史稿/卷4'},
      {title:'故宫博物院·顺治皇帝',url:'https://www.dpm.org.cn/court/lineage/226262.html'},ming(24)]},
  {id:'s18',question:'西安已建号，北京在争论什么？',notInfer:'京师未变；南迁只是提议，不从下一幕借南京坐标，也不绘制行进路线。',
    sources:[ming(309),ming(24),ming(265)]}
];
