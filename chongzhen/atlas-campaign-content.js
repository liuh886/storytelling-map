// Creative rehearsal only. Deliberately no locations, evidence IDs or city
// permissions. Beijing is a separate cue, never a callback on Korea.
import {beijingLedger} from './atlas-director-score.js';
export function campaignPlan(compiled) {
  return {
    version:1,id:'chongzhen-letters',
    scenes:compiled.scenes.map(scene=>({id:scene.id,beats:scene.beats.map(beat=>beat.id)})),
    decisions:[
      {
        id:'first-dossier',sceneId:'s02',beatId:'two-dossiers',
        prompt:'两份急报到了北京。今夜只来得及细问一处，你先翻哪一册？',
        options:[
          {id:'liaoxi',label:'细看辽西册',
            feedback:'你把宁远那页折起。陕北的来报只留了题签，没有抄下细目。',
            callback:{sceneId:beijingLedger.sceneId,beatId:beijingLedger.beatId,
              text:'书吏翻出辽西册。宁远的旧账还有细目，等他问起陕北哪一处已经交不出，你手边却只有题签。'}},
          {id:'shanbei',label:'细看陕北册',
            feedback:'你把陕北收成那页折起。辽西的来报只留了题签，没有抄下细目。',
            callback:{sceneId:beijingLedger.sceneId,beatId:beijingLedger.beatId,
              text:'书吏翻出陕北册。你找得到哪一页记着歉收，可辽西还有多少缺项？当年那页没抄下来。'}}
        ]
      },
      {
        id:'relief-ledger',sceneId:'s12b',beatId:'henan',
        prompt:'赈务书吏问：“陛下，河南来文只来得及抄一页。留哪一页？”',
        options:[
          {id:'register',label:'留各地总册',
            feedback:'“把各地报过、没报过的，分列两栏。”书吏把写着姓名的那页抽了出去。',
            callback:{sceneId:'s15',beatId:'kaifeng',
              text:'书吏翻出河南总册。你能查到哪些地方没报，却答不出他这一问：“开封那一家，后来去了哪里？”册中没有姓名。'}},
          {id:'household',label:'留一户口述',
            feedback:'“娘说，走到哪儿也得把家门的钥匙带着。”你让书吏把这句话原样抄下。',
            callback:{sceneId:'s15',beatId:'kaifeng',
              text:'“走到哪儿也得把家门的钥匙带着。”书吏读完旧页，抬头问：“一城之内，有多少这样的人家？”一户人的话，推不到全城。'}}
        ]
      },
      {
        id:'unposted-letter',sceneId:'s18',beatId:'beijing',
        prompt:'两京之议散了，北京的灯还亮着。若只留一行字，这封不寄出的信，你写给谁？',
        options:[
          {id:'heir',label:'写给儿子',
            feedback:'家书只写了一行：“今夜若不论国事，我想听你说一声，爹。”',
            callback:{sceneId:'s19',beatId:'after',
              text:'摊开那封家书，落款处还空着。若儿子只能记住父亲的一句话，你愿意留下刚才那句吗？'}},
          {id:'court',label:'写给朝臣',
            feedback:'你写下一行批语：“凡未核明的，留白。不要拿一个‘无’字来填。”',
            callback:{sceneId:'s19',beatId:'after',
              text:'批语下方仍有一片空白。若朝臣再来复命，你最想追问：案头哪一份来报，至今还没有核完？'}}
        ]
      }
    ]
  };
}
