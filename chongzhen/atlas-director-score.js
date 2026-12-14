/* Source-only editorial preview. No other source or imported JSON is trusted
   here. All montage points are place names in the curated source, not paths.
   The first statement in each group intentionally has no future claim IDs. */
import opening, {notes as openingNotes} from './atlas-scenes-opening.js';
import widen, {notes as widenNotes} from './atlas-scenes-widen.js';
import middle, {notes as middleNotes} from './atlas-scenes-middle.js';
import late, {notes as lateNotes} from './atlas-scenes-late.js';

export const editorialNotes=Object.freeze(Object.fromEntries(
  [...openingNotes,...widenNotes,...middleNotes,...lateNotes].map(note=>[note.id,Object.freeze(note)])
));

const claimBeat = (id, claimId, place, excerpt, extraPlaces=[], extraClaims=[]) => ({
  id, durationMs:5200, camera:{mode:'overview',place,zoom:8},
  caption:{source:'claim',claimId,excerpt}, claimIds:[claimId,...extraClaims],
  emphasis:{places:[place,...extraPlaces]}
});
export const beijingLedger=Object.freeze({
  sceneId:'s10',beatId:'beijing-ledger',title:'另看北京：银粮从哪儿来？'
});
const scenes=[
  {id:'s07',beats:[
    claimBeat('dengzhou','dengzhou-departure','登州（今蓬莱）','登州受围后，孔有德、耿仲明部离开登州出海，随后归附后金。'),
    claimBeat('liaoluo','liaoluo-encounter','料罗湾一带','郑芝龙所部与荷兰东印度公司船队在料罗湾交战。',['厦门一带'],['xiamen-dispute']),
    claimBeat('dayuan','dayuan-base','大员（今台南安平一带）','大员（今台南安平一带）是荷兰东印度公司在海峡对岸的据点；它不是这次料罗湾交战的地点。',['料罗湾一带'])
  ]},
  {id:'s10',beats:[
    claimBeat('meeting','hongtaiji-meeting','三田渡一带','1637年农历正月三十，仁祖与世子出南汉山城。皇太极在三田渡会见他们，清与朝鲜的关系随之改写。',['南汉山城'],['injo-siege']),
    claimBeat('hostage','sohyeon-hostage','盛京（沈阳）','昭显世子曾随仁祖出城赴三田渡；农历二月初八有随清军北行的记录，其后在盛京（沈阳）为质。',['三田渡一带']),
    {id:beijingLedger.beatId,durationMs:6200,camera:{mode:'focus',place:'北京',zoom:8},
      caption:{source:'editorial-interlude',text:'另看同年的北京。崇祯十年农历三月，杨嗣昌抵京受召；其后，他提出增饷。'},
      emphasis:{places:['北京']}}
  ]},
  {id:'s14',beats:[
    claimBeat('songshan','hong-songshan','松山一带','洪承畴此前率明军援锦，后被困松山。松山失守后被俘'),
    claimBeat('jinzhou','zu-jinzhou','锦州','祖大寿此前守锦州，松山失守后援绝，随后在锦州率部出降。',['松山一带'])
  ]},
  {id:'s19',beats:[
    {id:'before',durationMs:1600,camera:{mode:'overview',zoom:7},caption:{source:'before'},emphasis:{places:[]}},
    {id:'after',durationMs:3000,camera:{mode:'overview',zoom:7},caption:{source:'after'},emphasis:{places:[]},
      claimIds:['beijing-shun','xian-founded','nanjing-ming'],changes:['beijing-shun']}
  ]}
];
// Separate grants, never inferred automatically from a claimed reference.
const at=(claimId,beat)=>({claimId,first:beat,last:beat});
export const windows={
  s07:[at('dengzhou-departure','dengzhou'),at('liaoluo-encounter','liaoluo'),at('xiamen-dispute','liaoluo'),at('dayuan-base','dayuan')],
  s10:[at('hongtaiji-meeting','meeting'),at('injo-siege','meeting'),at('sohyeon-hostage','hostage')],
  s14:[at('hong-songshan','songshan'),at('zu-jinzhou','jinzhou')],
  s19:[at('beijing-shun','after'),at('xian-founded','after'),at('nanjing-ming','after')]
};
export const score={version:2,scenes:[...scenes,...opening,...widen,...middle,...late]};
