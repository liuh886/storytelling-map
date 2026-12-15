// Scene-level editorial preview. These references are not claim grants.
// Repeat the Gucheng framing deliberately: the time changes, not the place.
const cue=(id,places,text,durationMs=6000)=>({
  id,durationMs,
  camera:{mode:places.length>1?'overview':'focus',place:places[0],zoom:8},
  caption:{source:'editorial',text},
  emphasis:{places}
});

export default [
  {id:'s11',beats:[
    cue('summons',['北京'],'北京。崇祯召见卢象升。名义上援兵都归他督领，实际却有一部分听命于高起潜。',6900),
    cue('julu',['巨鹿一带'],'巨鹿一带。卢象升向高起潜求援，没有等到援兵。这个冬天，他战死在这里。',6500)
  ]},
  {id:'s12',beats:[
    cue('submission',['谷城'],'把日历翻回崇祯十一年。熊文灿接受张献忠归降，张献忠和部众留在谷城。'),
    cue('return',['谷城'],'崇祯十二年夏。还是谷城，还是张献忠。这一次，他又举起了反旗。')
  ]},
  {id:'s12b',beats:[
    cue('drought',['北京'],'崇祯十三年，朝廷赈济京师饥民。翻过这一页，旱蝗的记载还远不止京畿。'),
    cue('henan',['开封','洛阳'],'以开封、洛阳辨认河南。河南大旱，崇祯十三年农历十二月，李自成由湖广入河南，有饥民投奔。',7200)
  ]},
  {id:'s13',beats:[
    cue('luoyang',['洛阳'],'崇祯十四年正月。河南府城洛阳失守，进城的是李自成。'),
    cue('xiangyang',['襄阳','洛阳'],'二月，汉水边的襄阳也失守了。洛阳是李自成，襄阳却是张献忠。')
  ]}
];

const volume=n=>({title:'《明史》卷'+n,url:'https://zh.wikisource.org/wiki/明史/卷'+n});
export const notes=[
  {id:'s11',question:'卢象升的最后一程，落在哪一带？',
    notInfer:'巨鹿一带只指事件区域；不能把高起潜标在同一点，也不能把失援归结为性格。',
    sources:[volume(261),volume(24)]},
  {id:'s12',question:'谷城没动，变的是什么？',
    notInfer:'两拍分属崇祯十一年与十二年。列传行文与本纪月次有别，不锁定受降季节；归降不等于城池改属。',
    sources:[volume(309),volume(24)]},
  {id:'s12b',displayDate:'崇祯十三年',question:'京畿之外，哪里也在闹饥荒？',
    notInfer:'开封与洛阳只供辨认河南方位，不标灾区边界、灾情强度或饥民加入的具体地点。',
    sources:[volume(24),volume(309)]},
  {id:'s13',question:'两座城，来的是同一个人吗？',
    notInfer:'正月和二月是农历。两地相继失守，不是一支人马的连续行程。',
    sources:[volume(24),volume(309)]}
];
