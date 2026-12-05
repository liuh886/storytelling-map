(() => {
  'use strict';
  const api=window.StoryMapProgram, $=id=>document.getElementById(id);
  const editor=$('program-text'), info=$('program-status');
  function tell(text){info.textContent=text;}
  try{editor.value=sessionStorage.getItem(api.KEY)||'';}catch(_){/* storage unavailable */ }
  $('sample').addEventListener('click',async()=>{
    try{
      if(editor.value.trim()&&!confirm('用示例替换编辑区现有脚本？'))return;
      const response=await fetch('program-example.json');
      if(!response.ok)throw new Error('示例未加载。');
      editor.value=await response.text();tell('已载入三幕示例。你也可以直接改脚本。');
    }catch(e){tell(e.message);}
  });
  $('program-file').addEventListener('change',async e=>{
    try{
      const file=e.target.files[0];if(!file)return;
      if(file.size>api.LIMIT)throw new Error('JSON 不可超过 128 KiB。');
      editor.value=await file.text();tell('已导入，点击「校验并播放」。');
    }catch(e){tell(e.message);}
    finally{e.target.value='';}
  });
  $('play-program').addEventListener('click',()=>{
    try{api.parse(editor.value);sessionStorage.setItem(api.KEY,editor.value);location.assign('index.html?program=1');}
    catch(e){tell(e.message);editor.focus();}
  });
  $('save-program').addEventListener('click',()=>{
    try{
      const text=editor.value;api.parse(text);
      const url=URL.createObjectURL(new Blob([text],{type:'application/json'})), a=document.createElement('a');
      a.href=url;a.download='story-map-program.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      tell('已生成下载。');
    }catch(e){tell(e.message);editor.focus();}
  });
})();
