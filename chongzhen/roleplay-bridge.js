/* Trusted map-to-game bridge. The game does not receive or modify historical state. */
(function(host){
  'use strict';
  const directory={twoCapitals:'s18'};
  function mount(onResume){
    const doc=host.document, $=id=>doc.getElementById(id);
    const dialog=$('roleplayDialog'), frame=$('roleplayFrame'), callout=$('roleplayCallout');
    const top=$('openRoleplay'), local=$('openSceneRoleplay'), close=$('closeRoleplay');
    if(!dialog||!frame||!callout||!top||!local||!close)return null;
    let opener=null;
    const frameEnabled=typeof dialog.showModal==='function' && /^https?:$/.test(host.location.protocol);
    function open(event){
      if(!frameEnabled||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      if(dialog.open)return;
      opener=event.currentTarget;
      const src=new URL(opener.href,host.location.href);
      src.searchParams.set('embedded','1');
      dialog.showModal();
      frame.src=src.href;
      doc.body.classList.add('roleplay-open');
    }
    for(const link of [top,local])link.addEventListener('click',open);
    close.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{
      frame.removeAttribute('src');
      doc.body.classList.remove('roleplay-open');
      if(opener&&!opener.hidden)opener.focus({preventScroll:true});
      opener=null;
      onResume();
    });
    host.addEventListener('message',event=>{
      if(dialog.open&&event.source===frame.contentWindow&&event.origin===host.location.origin&&
        event.data==='storymap-roleplay-close')dialog.close();
    });
    return {
      sync(enabled,scene,episode){
        top.hidden=!enabled;
        callout.hidden=!enabled||!Object.hasOwn(directory,episode)||directory[episode]!==scene;
        if(enabled){
          const params=new URLSearchParams({return:scene});
          top.href='roleplay.html?'+params;
          local.href=top.href;
        }
      },
      isOpen:()=>dialog.open
    };
  }
  host.StoryMapRoleplay={mount};
})(window);
