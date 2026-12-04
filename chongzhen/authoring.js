(function (root) {
  "use strict";
  const PREVIEW_KEY = "chongzhen-authoring-preview-v1";
  const cnCollator = new Intl.Collator("zh-CN");
  const validCoordinate = (lon, lat) => Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  const isYear = (year) => Number.isInteger(year) && year >= 1627 && year <= 1644;
  const yearIn = (text) => {
    const years = [...new Set((String(text).match(/(?<!\d)(?:162[7-9]|163\d|164[0-4])(?=年|\b)/g) || []).map(Number))];
    return years.length === 1 ? years[0] : null;
  };
  function parseScript(input) {
    const source = String(input || "").replace(/\r\n?/g, "\n").trim();
    if (!source) return [];
    const lines = source.split("\n");
    const heading = /^\s*#{1,3}\s+(.+?)\s*$/;
    const hasHeaders = lines.some((line) => heading.test(line));
    let rows;
    if (hasHeaders) {
      rows = [];
      let item = {title: "", text: []};
      for (const line of lines) {
        const m = line.match(heading);
        if (m) {
          if (item.title || item.text.join("").trim()) rows.push(item);
          item = {title: m[1], text: []};
        } else item.text.push(line);
      }
      if (item.title || item.text.join("").trim()) rows.push(item);
    } else rows = source.split(/\n\s*\n/).map((text) => ({title: "", text: [text]}));
    if (rows.length > 36) throw new Error("一次最多核对 36 幕。请保留你的分幕方式，分两次试讲。");
    return rows.map((item, i) => {
      const narration = item.text.join("\n").trim();
      return {id:"draft-" + (i + 1), title: item.title || "第 " + (i + 1) + " 幕", narration,
        year: yearIn(item.title + "\n" + narration), placeId: "", referenceId: ""};
    });
  }
  function buildCatalog(story) {
    const records = new Map();
    const add = (p) => {
      if (!p || typeof p.name !== "string" || !p.name.trim() || !validCoordinate(p.lon, p.lat)) return;
      const name = p.name.trim();
      const current = records.get(name);
      if (!current) records.set(name, {name, lon:p.lon, lat:p.lat, ambiguous:false});
      else if (Math.abs(p.lon-current.lon) > .07 || Math.abs(p.lat-current.lat) > .07) current.ambiguous = true;
    };
    for (const s of story.scenes || []) for (const p of s.places || []) add(p);
    // Character positions may not be geographic catalog entries (e.g. estimated whereabouts).
    const places = [...records.values()].filter((p) => !p.ambiguous).sort((a,b) => cnCollator.compare(a.name,b.name));
    return {places, ambiguous:[...records.values()].filter((x)=>x.ambiguous).map((x)=>x.name),
      people:(story.people || []).filter((p) => p.name && p.id), scenes: story.scenes || []};
  }
  function identify(text, catalog) {
    // Match longer names first; don't independently match a shorter name inside one match.
    const items = [...catalog.places.map((p)=>({kind:"place",value:p})), ...catalog.people.filter((p)=>p.name.length>1).map((p)=>({kind:"person",value:p}))]
      .sort((a,b)=>b.value.name.length-a.value.name.length);
    const matches = [];
    const covered = new Set();
    for (const item of items) {
      let offset = text.indexOf(item.value.name);
      while (offset !== -1) {
        const span = Array.from({length:item.value.name.length},(_,i)=>offset+i);
        if (span.every((i)=>!covered.has(i))) { span.forEach((i)=>covered.add(i)); matches.push({...item,offset}); }
        offset = text.indexOf(item.value.name,offset+item.value.name.length);
      }
    }
    const found = {places:[], people:[], ambiguous:catalog.ambiguous.filter((name)=>text.includes(name))};
    for (const {kind,value} of matches.sort((a,b)=>a.offset-b.offset)) {
      const set = kind === "place" ? found.places : found.people;
      if (!set.some((existing) => existing.name === value.name)) set.push(value);
    }
    return found;
  }
  function createPreview(title, drafts, story) {
    const catalog = buildCatalog(story);
    const groups = new Map();
    for (const person of catalog.people) groups.set(person.id, {});
    const warnings = [];
    const defaultCenter = [116.4,39.9];
    const scenes = drafts.map((draft, i) => {
      const match = identify(draft.title + "\n" + draft.narration, catalog);
      const source = catalog.scenes.find((s)=>s.id === draft.referenceId);
      if (source && (!isYear(draft.year) || Number(source.year) !== draft.year)) {
        throw new Error("第 " + (i + 1) + " 幕的年份与参考场景不一致。请改年份或取消参考场景。");
      }
      const focus = catalog.places.find((p)=>p.name===draft.placeId) || (!draft.placeId ? match.places[0] : null);
      const center = focus ? [focus.lon,focus.lat] : source && Array.isArray(source.center) && validCoordinate(...source.center) ? source.center : defaultCenter;
      const id = draft.id;
      const places = new Map(match.places.map((p)=>[p.name,{name:p.name,lon:p.lon,lat:p.lat}]));
      if (source) for (const p of source.places || []) if (validCoordinate(p.lon,p.lat)) places.set(p.name,p);
      if (focus && !places.has(focus.name)) places.set(focus.name,{name:focus.name,lon:focus.lon,lat:focus.lat});
      // In draft mode carry positions only from the exact reference event. All other
      // rows are explicit nonpositions so earlier beats cannot become current assertions.
      for (const person of catalog.people) {
        const beats = (person.beats || []).filter((b)=>source && b.sceneId === source.id);
        groups.get(person.id)[id] = beats.length ? beats.map((b)=>({...b,sceneId:id})) : [];
      }
      if (!focus && !source) warnings.push("第 " + (i + 1) + " 幕未锚定历史地点，将显示区域底图及已识别的地名。");
      const summary = (!focus && !source ? "未定位：没有选定镜头地点，显示区域底图及已识别的地名。" : "") +
        (source ? "参考场景：" + source.title + "。 " : "") + (draft.narration.replace(/\s+/g," ").slice(0,140) || "无讲稿正文");
      return {id,title:draft.title.trim() || "第 " + (i + 1) + " 幕",year:draft.year,
        date:source ? (source.date || source.year + "年") : (isYear(draft.year) ? draft.year + "年（未指定月日）" : "日期待核对"),
        summary,narration:draft.narration,center, ...(source && source.zoom ? {zoom:source.zoom} : {}),
        ...(source && source.focalPerson ? {focalPerson:source.focalPerson} : {}),
        places:[...places.values()],routes:source ? source.routes || [] : [],realms:source ? source.realms || [] : [],
        sources:source ? source.sources || [] : [], approximate:!source, authoringReference:source?.id || null};
    });
    const people = catalog.people.map((p)=>{
      const beatGroups = groups.get(p.id);
      const beats = scenes.flatMap((s)=>beatGroups[s.id] || []);
      // A verified row for each known location is complicated across custom reorderings.
      // Explicit absent rows prevent a stage implementation from reusing stale estimates.
      return beats.length ? {...p, beats:scenes.flatMap((s)=>(beatGroups[s.id] || []).length ? beatGroups[s.id] :
        [{sceneId:s.id,lon:null,lat:null,place:"未核定位置",text:"这一幕未绑定此人物的史料位置。",certainty:"未定位"}])} : null;
    }).filter(Boolean);
    return {story:{title: title.trim() || "我的叙事地图",scenes,people,authoringDraft:true},warnings};
  }

  root.CHONGZHEN_AUTHORING = {parseScript,buildCatalog,identify,createPreview,PREVIEW_KEY};
  if (typeof document === "undefined") return;
  const byId = (id) => document.getElementById(id);
  const sourceStory = root.CHONGZHEN_STORY || {scenes:[], people:[]};
  const catalog = buildCatalog(sourceStory);
  const script = byId("script"), storyTitle=byId("story-title"), review=byId("review"), cards=byId("cards"),
    feedback=byId("feedback"), recording=byId("recording"), audio=byId("audio");
  let drafts = [], audioUrl = "", stale = false;
  const el = (tag, attrs = {}, txt) => {
    const out = document.createElement(tag);
    for (const [k,v] of Object.entries(attrs)) out.setAttribute(k,v);
    if (txt !== undefined) out.textContent = txt;
    return out;
  };
  function note(text) { feedback.textContent=text; }
  function setAudio(file) {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = file ? URL.createObjectURL(file) : "";
    if (audioUrl) audio.src=audioUrl; else audio.removeAttribute("src");
    audio.hidden=!audioUrl;
  }
  byId("source-status").textContent = catalog.scenes.length ? "内置明清资料已就绪" : "未能加载内置史料；只能生成无历史图层的分幕";
  recording.addEventListener("change",()=>setAudio(recording.files[0]));
  root.addEventListener("pagehide",()=>{if (audioUrl) URL.revokeObjectURL(audioUrl);});
  script.addEventListener("input",()=>{if(drafts.length){stale=true; note("讲稿已修改。试讲前请重新生成分幕。");}});
  byId("insert-example").addEventListener("click",()=>{
    if (script.value.trim() && !root.confirm("用示例替换当前讲稿？已核对的草稿不会自动更新。")) return;
    storyTitle.value="崇祯初年 · 两幕试讲";
    script.value="## 1627年｜新帝登基\n故事从北京开始。崇祯登基，朝廷开始重新分配权力。\n\n## 1629年｜京畿告急\n镜头回到北京。台词提到袁崇焕与皇太极；他们的位置和路线，需要在核对时绑定同一历史时刻。";
    stale=true; note("示例已填入。点击「生成分幕草稿」继续。"); script.focus();
  });
  byId("reset").addEventListener("click",()=>{
    if ((script.value.trim() || drafts.length) && !root.confirm("清空讲稿和未保存的分幕草稿？")) return;
    storyTitle.value="";script.value="";recording.value="";setAudio(null);drafts=[];stale=false;cards.replaceChildren();
    review.hidden=true;note("工作台已清空。");script.focus();
  });
  function inputField(parent,label,value,attrs,changed) {
    const elem=el(attrs.tag || "input",Object.fromEntries(Object.entries(attrs).filter(([k])=>k!=="tag")));
    elem.value=value??"";
    parent.append(el("label",{for:attrs.id},label),elem);
    elem.addEventListener("input",()=>changed(elem.value));
    return elem;
  }
  function selector(parent, caption,id, options, selected,changed) {
    const control=el("select",{id});for (const [value,label] of options) control.append(el("option",{value},label));
    control.value=selected;control.addEventListener("change",()=>changed(control.value));
    parent.append(el("label",{for:id},caption),control);
  }
  function showCards() {
    cards.replaceChildren();
    for (const [i,draft] of drafts.entries()) {
      const prefix=draft.id;
      const card=el("article",{class:"card","aria-labelledby":prefix+"-heading"});
      const heading=el("h3",{id:prefix+"-heading"},"第 " + (i+1) + " 幕");
      const detect=el("p",{class:"result"});
      const found=()=>identify(draft.title+"\n"+draft.narration,catalog);
      const refresh=()=>{
        const {places,people,ambiguous}=found();
        detect.textContent=["识别地名："+(places.map((p)=>p.name).join("、")||"无匹配，请选地点"),
          "提到人物："+(people.map((p)=>p.name).join("、")||"无匹配"),
          ...(ambiguous.length ? ["同名歧义："+ambiguous.join("、")] : [])].join("　·　");
      };
      const pair=el("div",{class:"grid"}), left=el("div"),right=el("div");
      pair.append(left,right);card.append(heading,pair);
      inputField(left,"幕名",draft.title,{id:prefix+"-title",type:"text",maxlength:"100"},(s)=>{draft.title=s;refresh();});
      inputField(right,"年份（1627–1644，留空表示未知）",draft.year,{id:prefix+"-year",type:"number",min:"1627",max:"1644",step:"1"},
        (s)=>{draft.year=s ? Number(s) : null;});
      inputField(card,"本幕讲述",draft.narration,{id:prefix+"-narration",tag:"textarea",rows:"3",maxlength:"5000"},(s)=>{draft.narration=s;refresh();});
      const selects=el("div",{class:"grid"}), loc=el("div"),ref=el("div");
      selects.append(loc,ref);card.append(selects,detect);
      selector(loc,"地图镜头中心",prefix+"-place",[["","自动：使用识别的第一个地名"],["__none__","不自动选地点"], ...catalog.places.map((p)=>[p.name,p.name])],draft.placeId,(s)=>{draft.placeId=s;});
      selector(ref,"参考场景（只选同一历史时刻）",prefix+"-ref",[["","无：只放讲稿识别的地理标记"], ...catalog.scenes.map((s)=>[s.id,(s.date||s.year)+" · "+s.title])],draft.referenceId,
        (s)=>{draft.referenceId=s;const refScene=catalog.scenes.find((x)=>x.id===s);
          if(refScene && !isYear(draft.year) && isYear(Number(refScene.year))){
            draft.year=Number(refScene.year);byId(prefix+"-year").value=draft.year;
          }});
      refresh();cards.append(card);
    }
    byId("scene-count").textContent=drafts.length+" 幕";review.hidden=false;byId("review-title").focus();
  }
  byId("generate").addEventListener("click",()=>{
    try {
      if (drafts.length && !root.confirm("重新生成会替换当前分幕修改。继续？")) return;
      const incoming=parseScript(script.value);
      if (!incoming.length){ note("请先填写讲稿。");script.focus();return; }
      drafts=incoming;stale=false;showCards();note("已生成 "+drafts.length+" 幕。请核对地点和参考场景。");
    } catch(e) {note(e.message);}
  });
  byId("preview").addEventListener("click",()=>{
    if(stale){note("讲稿已修改。请先重新生成分幕。");script.focus();return;}
    if(!drafts.length) return;
    const invalid=drafts.findIndex((d)=>d.year!==null && !isYear(d.year));
    if (invalid!==-1){note("第 "+(invalid+1)+" 幕的年份须在 1627–1644 年之间，也可以留空。");byId(drafts[invalid].id+"-year").focus();return;}
    try {
      const {story,warnings}=createPreview(storyTitle.value,drafts,sourceStory);
      if (warnings.length && !root.confirm(warnings.join("\n")+"\n仍要打开试讲？")) return;
      root.sessionStorage.setItem(PREVIEW_KEY,JSON.stringify(story));
      root.location.assign("index.html?preview=1");
    } catch(e){note(e.name==="SecurityError" ? "当前打开方式无法保存预览。请通过网站页面打开工作台后再试。" : e.message);}
  });
})(globalThis);
