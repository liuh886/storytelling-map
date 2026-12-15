/* Director only. A person may share an event anchor (e.g. three participants
   at the meeting). A unit's presence, a city changing hands or a later card
   does not establish anyone's whereabouts. Never consult legacy cast beats. */
(function(host) {
  'use strict';
  const names={hongtaiji:'皇太极',injo:'仁祖',sohyeon:'昭显世子',hong:'洪承畴',zu:'祖大寿'};
  const bindings=[
    ['s10','meeting','hongtaiji-meeting','samjeondo',['hongtaiji','injo','sohyeon']],
    ['s10','hostage','sohyeon-hostage','shenyang',['sohyeon']],
    ['s14','songshan','hong-songshan','songshan',['hong']],
    ['s14','jinzhou','zu-jinzhou','jinzhou',['zu']]
  ];
  const empty=Object.freeze([]);
  // The policy's visible cards and the immutable renderer publication must
  // agree. A reviewed place is only a cross-check, not a source of hidden dots.
  function project(frame,cards,record) {
    if(!frame||frame.isDraft||frame.compatibilityOnly||frame.isEditorial||frame.captionWithheld||
      record?.sceneId!==frame.sceneId||!Array.isArray(frame.places)||
      !Array.isArray(frame.claimIds)||!Array.isArray(cards))return empty;
    const row=bindings.find(([scene,beat])=>scene===frame.sceneId&&beat===frame.beatId);
    if(!row)return empty;
    const [,,claim,key,ids]=row;
    const anchor=record.places?.[key];
    if(!anchor||!Number.isFinite(anchor.lon)||!Number.isFinite(anchor.lat)||
      !frame.claimIds.includes(claim)||cards.filter(c=>c?.claimId===claim).length!==1)return empty;
    const places=frame.places.filter(p=>p?.name===anchor.name);
    if(places.length!==1||places[0].lon!==anchor.lon||places[0].lat!==anchor.lat)return empty;
    const {name,lon,lat}=places[0];
    const position=Object.freeze({name,lon,lat});
    return Object.freeze(ids.map(id=>Object.freeze({id,name:names[id],position})));
  }

  function mount({pause,refocus}) {
    const style=document.createElement('style');
    style.textContent=`
      #directorPeople{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:6px;font-size:13px}
      #directorPeople[hidden]{display:none}
      #directorPeople button{background:transparent;color:inherit;border:1px solid #987c52;
        min-height:44px;min-width:44px;padding:4px 9px;font:inherit}
      #directorPeople button[aria-pressed=true]{background:var(--lacquer);color:var(--cream)}
      #directorPeople button:focus-visible{outline:2px solid currentColor;outline-offset:-4px}
      .marker.place[data-director-person]{color:var(--lacquer);background:var(--gold);border-color:var(--lacquer)}
      .marker.place[data-director-person]::before{color:inherit}
    `;
    document.head.append(style);
    const rail=document.createElement('div'),hint=document.createElement('span'),status=document.createElement('span');
    rail.id='directorPeople';rail.hidden=true;
    rail.setAttribute('role','group');rail.setAttribute('aria-label','人物跟随');
    hint.textContent='跟随';
    status.setAttribute('role','status');
    document.querySelector('.story-research').before(rail);
    let intent=null,active=empty;
    const current=()=>active.find(p=>p.id===intent);
    function paint() {
      const person=current();
      rail.hidden=!active.length&&!intent;
      for(const b of rail.querySelectorAll('button')) {
        const selected=b.dataset.follow===intent;
        b.setAttribute('aria-pressed',String(selected));
        b.setAttribute('aria-label',(selected?'取消跟随':'跟随')+b.textContent);
      }
      status.textContent=!intent?'':person?
        person.position.name+' · 区域示意，再点取消':
        '本拍无可靠位置，不沿用上拍。再点取消';
    }
    function replace(frame,cards,record) {
      // Only intent survives. No prior location or future cast list is kept.
      active=project(frame,cards,record);
      const ids=active.map(p=>p.id);
      if(intent&&!ids.includes(intent))ids.unshift(intent);
      rail.replaceChildren(hint);
      for(const id of ids) {
        const b=document.createElement('button');
        b.type='button';b.dataset.follow=id;b.textContent=names[id];
        b.addEventListener('click',()=>{
          pause();
          intent=intent===id?null:id;
          for(const other of rail.querySelectorAll('button')){
            if(other.dataset.follow!==intent&&!active.some(p=>p.id===other.dataset.follow))other.remove();
          }
          paint();
          refocus();
        });
        rail.append(b);
      }
      rail.append(status);
      paint();
    }
    return Object.freeze({replace,current});
  }
  const api=Object.freeze({project,mount});
  if(typeof module==='object'&&module.exports)module.exports=api;else host.AtlasDirectorPeople=api;
})(globalThis);
