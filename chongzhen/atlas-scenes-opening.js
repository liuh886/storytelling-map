// Opening chapter. Editorial captions, not claim cards; geography is always
// resolved against the current scene. Juxtaposition never implies a journey.
const capital='北京', pass='山海关', ningyuan='宁远（今兴城）';
const beat=(id,places,text,durationMs=5400)=>({
  id,durationMs,
  camera:{mode:places.length===1?'focus':'overview',place:places[0],zoom:8},
  caption:{source:'editorial',text},
  emphasis:{places}
});

export default [
  {id:'s01',beats:[
    beat('accession',[capital],'天启帝去世。信王朱由检在北京即位，明年才是崇祯元年。'),
    beat('beyond-pass',[capital,pass,ningyuan],'从京城向东看。越过山海关，还有明朝的宁远。'),
    beat('two-centres',[capital,ningyuan,'沈阳'],'北京换了皇帝。再往东北看，沈阳仍是后金的都城。')
  ]},
  {id:'s02',beats:[
    beat('liaoxi',[capital,ningyuan],'崇祯在北京召见袁崇焕。向东看，宁远是他经管的辽西重镇。'),
    beat('hunger',[capital,'延安'],'同一年，陕北也在告急。延安饥荒，饥民起事。'),
    beat('two-dossiers',[capital,ningyuan,'米脂'],'以米脂认陕北，以宁远认辽西。一头是荒年，一头是边事，北京面对的不只是一处危局。',6000)
  ]},
  {id:'s03',beats:[
    beat('mainland',[ningyuan,'锦州'],'先记住宁远、锦州。这两座城都在辽西的陆地上。'),
    beat('island',['皮岛（椵岛一带）',ningyuan],'毛文龙经营的东江镇，依托的是海另一边的皮岛一带。'),
    beat('two-islands',['双岛一带','皮岛（椵岛一带）'],'这年夏天，袁崇焕处死毛文龙。事在双岛，不在皮岛。')
  ]},
  {id:'s04',beats:[
    beat('alarm',[capital,'遵化'],'京师戒严，遵化失守。如今告急的，是北京。'),
    beat('summoned',[capital,ningyuan],'奉命经管辽西的袁崇焕赶来赴援，崇祯召见了他。'),
    beat('custody',[capital],'还是北京。崇祯再次召见袁崇焕，这一次，他被下了狱。')
  ]}
];

const annals={title:'《明史》卷23',url:'https://zh.wikisource.org/wiki/明史/卷23'};
const biography={title:'《明史》卷259',url:'https://zh.wikisource.org/wiki/明史/卷259'};
export const notes=[
  {id:'s01',question:'换了皇帝，关外也换了吗？',
    notInfer:'即位与改元分年；不据两座都城推画疆界，不提前使用大清国号。',
    sources:[annals,{title:'故宫博物院·努尔哈赤（天命十年迁都）',url:'https://www.dpm.org.cn/court/lineage/226250.html'}]},
  {id:'s02',question:'北京向东、向西，各有什么急事？',
    notInfer:'两地同年并置，不主张同日来报；米脂只作陕北方位参照，不指认起事点。',
    sources:[annals,{title:'《明史纪事本末》卷78',url:'https://zh.wikisource.org/wiki/明史紀事本末/卷78'}]},
  {id:'s03',question:'毛文龙驻在哪里，事又发在哪里？',
    notInfer:'两岛仅为区域示意，不复原航程。传文记月前后不一，叙事止于夏季。',
    sources:[annals,biography]},
  {id:'s04',question:'同在北京，两次召见有何不同？',
    notInfer:'不把地点对照当作精确路线，或由位置推定袁崇焕的动机、罪责。',
    sources:[annals,biography]}
];
