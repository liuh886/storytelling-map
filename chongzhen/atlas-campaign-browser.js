// The game is a subscriber, not a second director. Its only inputs from the
// historical presentation are stable cue IDs, pause state and manual navigation.
import './atlas-campaign.js';
import {campaignPlan} from './atlas-campaign-content.js';

export function mountCampaign(compiled,session,restore) {
  const plan=campaignPlan(compiled);
  const game=window.AtlasCampaign.create(plan);
  const saved=game.view();
  let preview=game.restored, confirming=null, skipped=false, cue;
  const sheet=document.createElement('link');
  sheet.rel='stylesheet';
  sheet.href=new URL('./atlas-campaign.css',import.meta.url).href;
  document.head.append(sheet);

  function node(tag,text,id) {
    const el=document.createElement(tag);
    if(text)el.textContent=text;
    if(id)el.id='campaign'+id;
    return el;
  }
  const panel=node('section',null,'Panel');
  panel.setAttribute('aria-label','御案折页 · 创作推演');
  panel.setAttribute('aria-live','polite');
  panel.tabIndex=-1;
  document.getElementById('sceneSummary').after(panel);
  // Reading a foldout or tabbing into its controls pauses at this exact cue.
  // Ordinary choices never interrupt somebody just presenting the history.
  panel.addEventListener('focusin',()=>session.pause());
  panel.addEventListener('pointerdown',()=>session.pause());

  function go(target) {
    preview=false;
    cue=null;
    restore(target);
  }
  function cancel() {
    confirming=null;
    session.setInterrupted('roleplay',false);
    draw(true);
  }
  window.addEventListener('keydown',event=>{
    if(confirming && event.key==='Escape'){
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    }
  },true);
  function confirmChange(message,accept) {
    confirming={message,accept};
    session.setInterrupted('roleplay',true);
    draw(true);
  }
  function draw(focus=false) {
    const v=game.view();
    const body=document.createDocumentFragment();
    const actions=node('div');
    actions.className='campaign-actions';
    const line=(text,id)=>{const el=node('p',text,id);body.append(el);return el;};
    const note=text=>{line(text).className='campaign-note';};
    // A visual index of the fictional copy kept by the player. Never
    // read future journal entries or infer a sheet from a scene alone.
    function dossier(choiceId,returned=false) {
      const pair=node('div');
      pair.className='campaign-papers';
      pair.dataset.kept=choiceId;
      pair.dataset.returned=String(returned);
      for(const [id,title,detail] of [
        ['liaoxi','辽西册','宁远旧账 · 留有细目'],
        ['shanbei','陕北册','收成一页 · 记有歉收']
      ]){
        const kept=id===choiceId;
        const leaf=node('div');
        leaf.className=kept?'kept':'tab';
        leaf.append(node('b',title),node('span',kept?detail:'仅题签'));
        pair.append(leaf);
      }
      body.append(pair);
    }
    function button(id,text,handler) {
      const b=node('button',text,id);
      b.type='button';
      b.addEventListener('click',()=>{
        if(panel.inert || !panel.contains(b))return;
        session.pause();
        handler();
      });
      actions.append(b);
      return b;
    }
    const restart=()=>button('Restart','另开一局',()=>confirmChange(
      '另开一局将清空这份进度和所有折页，回到第一幕。',()=>go(game.restart())));
    if(confirming){
      line(confirming.message);
      button('Cancel','取消',cancel);
      button('Confirm','确认',()=>{
        const {accept}=confirming;
        confirming=null;
        session.setInterrupted('roleplay',false);
        accept();
      });
    }else if(preview){
      // No campaign.select, choices, journal or callbacks in read-only preview.
      // An unrelated deep link is not permission to replace this checkpoint.
      note('当前仅浏览，不改写进度。上次停在第 '+(saved.sceneIndex+1)+' 幕第 '+(saved.beatIndex+1)+' 拍。');
      button('Resume','继续上次',()=>go(saved));
      restart();
    }else{
      if(v.decision && !skipped){
        const {decision,choice}=v;
        if(choice)line(choice.label+' · '+choice.feedback,'Feedback');
        else line(decision.prompt,'Prompt');
        if(choice&&decision.id==='first-dossier')dossier(choice.id);
        for(const option of decision.options){
          if(option.id===choice?.id)continue;
          button(null,(choice?'改选 · ':'')+option.label,()=>{
            const lost=game.wouldDiscard(option.id);
            const choose=()=>{game.choose(option.id);draw(true);};
            if(lost||choice||v.finished)confirmChange('改为「'+option.label+'」？'+
              (v.finished?'本局将重新打开。':'')+
              (lost?'这会清除后面 '+lost+' 项选择和对应的回响。':choice?'原先的折页将被替换。':''),choose);
            else choose();
          }).dataset.campaignChoice=option.id;
        }
        button('Skip',choice?'收起折页':'只看史实',()=>{skipped=true;draw(true);});
      }else if(skipped){
        button('Reopen','翻开本拍折页',()=>{skipped=false;draw(true);});
      }
      for(const callback of v.callbacks){
        const item=v.journal.find(entry=>entry.decisionId===callback.decisionId);
        if(item?.decisionId==='first-dossier')dossier(item.id,true);
        line('回响 · '+callback.text,'Callback');
        const page=node('details',null,'Review');
        page.append(node('summary','重读旧页 · '+item.label),node('p',item.feedback));
        body.append(page);
      }
      if(v.canFinish)button('Finish','结束本局',()=>{game.finish();draw(true);});
      if(v.finished&&!v.atEnding){
        const last=plan.scenes.at(-1);
        button('Return','返回本局回顾',()=>{
          go({sceneId:last.id,beatIndex:last.beats.length-1});
          panel.focus({preventScroll:false});
        });
      }
      if(v.finished&&v.atEnding){
        line('本局回顾 · 我的折页','Ending');
        // A jumped-to ending is not a claim of completion. Leave unplayed
        // pages blank and never synthesize a choice on the player's behalf.
        for(const decision of plan.decisions){
          const item=v.journal.find(entry=>entry.decisionId===decision.id);
          const i=plan.scenes.findIndex(s=>s.id===decision.sceneId);
          const beatIndex=plan.scenes[i].beats.indexOf(decision.beatId);
          const place='第 '+(i+1)+' 幕';
          line(place+' · '+(item?item.label+'：'+item.feedback:'未留折页'));
          button(null,'回看'+place,()=>go({sceneId:decision.sceneId,beatIndex}));
        }
        restart();
      }
      if(!v.sceneIndex&&!v.beatIndex)note('你是崇祯。讲到河南与北京时，可在御案上留一页，也可只翻幕讲史。');
      if(!v.persistent)note(v.conflict?'另一页已更新存档。本页仅临时保留，请刷新查看新进度。':'本机无法保存，刷新后进度会丢失。');
    }
    if(actions.childElementCount)body.append(actions);
    panel.hidden=!body.childElementCount;
    const seal=node('p','御案折页 · 创作推演 · 非史料原话');
    seal.className='campaign-label';
    panel.replaceChildren(...panel.hidden?[]:[seal,body]);
    if(focus)panel.focus({preventScroll:true});
  }
  return {
    update(frame,interruptedBy) {
      panel.inert=interruptedBy.some(reason=>reason!=='roleplay');
      if(cue?.sceneId===frame.sceneId && cue.beatId===frame.beatId)return;
      cue=frame;
      skipped=false;
      if(!preview)game.select(frame.sceneId,frame.beatId);
      draw();
    }
  };
}
