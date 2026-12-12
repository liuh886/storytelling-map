/* Declarative StoryMap program v1. No script evaluation, network, or mutable curated data. */
(function(host){
  'use strict';
  const BOUNDS=Object.freeze({west:88,east:143,south:16,north:53});
  const KEY='story-map-program-v1', LIMIT=128*1024;
  const STYLES=new Set(['water','amber','neutral']);
  function requireValue(ok,path,message){if(!ok)throw new Error(path+'：'+message);}
  function fields(v,keys,path){
    requireValue(v&&typeof v==='object'&&!Array.isArray(v),path,'需要对象');
    for(const k of Object.keys(v))requireValue(keys.includes(k),path+'.'+k,'版本 1 不认识此字段');
    return v;
  }
  function list(v,min,max,path){
    requireValue(Array.isArray(v)&&v.length>=min&&v.length<=max,path,'需要 '+min+'–'+max+' 项');return v;
  }
  function string(v,max,path){
    requireValue(typeof v==='string'&&v.trim()&&v.length<=max,path,'需要 1–'+max+' 字符');
    return v.trim();
  }
  function id(v,path){
    requireValue(typeof v==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(v),path,'ID 用小写字母开头，后接小写字母、数字或短横');
    return v;
  }
  function insert(map,key,val,path){
    requireValue(!map.has(key),path,'重复 ID '+key);map.set(key,val);
  }
  function ref(map,key,path){
    requireValue(map.has(id(key,path)),path,'找不到 '+key);return map.get(key);
  }
  function style(key,path){
    if(key===undefined)return 'neutral';
    requireValue(STYLES.has(key),path,'颜色须为 water、amber 或 neutral');return key;
  }
  function ms(v,fallback,min,max,path){
    if(v===undefined)return fallback;
    requireValue(Number.isInteger(v)&&v>=min&&v<=max,path,'须为 '+min+'–'+max+' 毫秒的整数');
    return v;
  }
  function easing(v,fallback,path){
    if(v===undefined)return fallback;
    requireValue(['linear','ease-out','ease-in-out'].includes(v),path,'须为 linear、ease-out 或 ease-in-out');
    return v;
  }
  function cameraMotion(v,path){
    if(v===undefined)return undefined;
    fields(v,['durationMs','easing'],path);
    return {durationMs:ms(v.durationMs,750,0,4000,path+'.durationMs'),
      easing:easing(v.easing,'ease-in-out',path+'.easing')};
  }
  function routeMotion(v,path){
    fields(v,['effect','delayMs','durationMs','easing'],path);
    requireValue(['draw','travel','static'].includes(v.effect),path+'.effect','须为 draw、travel 或 static');
    if(v.effect==='static')requireValue(v.durationMs===undefined&&v.easing===undefined,path,'static 不使用 durationMs 或 easing');
    return {effect:v.effect,delayMs:ms(v.delayMs,0,0,3000,path+'.delayMs'),
      durationMs:v.effect==='static'?0:ms(v.durationMs,1100,100,5000,path+'.durationMs'),
      easing:easing(v.easing,v.effect==='travel'?'linear':'ease-out',path+'.easing')};
  }
  function coordinates(lon,lat,path){
    requireValue(Number.isFinite(lon)&&lon>=BOUNDS.west&&lon<=BOUNDS.east&&
      Number.isFinite(lat)&&lat>=BOUNDS.south&&lat<=BOUNDS.north,path,'坐标须在东亚沙盘范围（88–143°E、16–53°N）');
  }
  function compile(input){
    const root=fields(input,['schemaVersion','title','places','people','scenes','regions'],'脚本');
    requireValue(root.schemaVersion===1,'schemaVersion','仅支持版本 1');
    const title=string(root.title,90,'title');
    // Absent → stock atlas; [] → intentionally unlabelled; no evidence or camera semantics.
    const regions=new Map();
    if(root.regions!==undefined)list(root.regions,0,24,'regions').forEach((row,i)=>{
      const k='regions['+i+']';fields(row,['id','label','ll'],k);
      const key=id(row.id,k+'.id'), label=string(row.label,12,k+'.label');
      const [lon,lat]=list(row.ll,2,2,k+'.ll');
      coordinates(lon,lat,k+'.ll');
      insert(regions,key,[key,label,lon,lat],k);
    });
    const places=new Map(),people=new Map(),sceneIds=new Set();
    list(root.places,1,120,'places').forEach((row,i)=>{
      const k='places['+i+']';fields(row,['id','name','lon','lat'],k);
      const name=string(row.name,32,k+'.name');
      coordinates(row.lon,row.lat,k);
      insert(places,id(row.id,k+'.id'),{name,lon:row.lon,lat:row.lat},k);
    });
    list(root.people??[],0,60,'people').forEach((row,i)=>{
      const k='people['+i+']';fields(row,['id','name','role','style'],k);
      const key=id(row.id,k+'.id');
      insert(people,key,{id:key,name:string(row.name,32,k+'.name'),
        role:string(row.role,65,k+'.role'),side:style(row.style,k+'.style'),beats:[]},k);
    });
    const scenes=list(root.scenes,1,50,'scenes').map((row,i)=>{
      const k='scenes['+i+']';
      fields(row,['id','title','date','summary','narration','camera','places','routes','cast','focusPerson'],k);
      const sceneId=id(row.id,k+'.id');
      requireValue(!sceneIds.has(sceneId),k+'.id','重复 ID '+sceneId);
      sceneIds.add(sceneId);
      const camera=fields(row.camera,['mode','at','zoom','motion'],k+'.camera');
      requireValue(['focus','overview','theater'].includes(camera.mode),k+'.camera.mode','须为 focus、overview 或 theater');
      const center=ref(places,camera.at,k+'.camera.at');
      const zoom=camera.zoom===undefined?5:camera.zoom;
      requireValue(Number.isInteger(zoom)&&zoom>=1&&zoom<=8,k+'.camera.zoom','须为 1–8 的整数');
      const scenePlaces=list(row.places??[],0,40,k+'.places');
      requireValue(new Set(scenePlaces).size===scenePlaces.length,k+'.places','地点重复');
      const visible=new Set(scenePlaces);
      const shown=scenePlaces.map((v,j)=>({...ref(places,v,k+'.places['+j+']')}));
      const routes=list(row.routes??[],0,8,k+'.routes').map((r,j)=>{
        const rkey=k+'.routes['+j+']';fields(r,['label','via','style','motion'],rkey);
        const nodes=list(r.via,2,24,rkey+'.via');
        requireValue(nodes.every(v=>visible.has(v)),rkey+'.via','路线节点须同时列入本幕 places');
        requireValue(new Set(nodes).size>=2&&nodes.every((v,l)=>l===0||v!==nodes[l-1]),rkey+'.via','路线节点不能连续重复');
        return {label:string(r.label,48,rkey+'.label'),side:style(r.style,rkey+'.style'),certainty:'导入脚本的示意连线，非核定历史路线',
          ...(r.motion===undefined?{}:{motion:routeMotion(r.motion,rkey+'.motion')}),
          points:nodes.map(n=>{const p=ref(places,n,rkey+'.via');return [p.lon,p.lat];})};
      });
      const present=new Set();
      list(row.cast??[],0,40,k+'.cast').forEach((r,j)=>{
        const ckey=k+'.cast['+j+']';fields(r,['person','at','text','phase'],ckey);
        const p=ref(people,r.person,ckey+'.person');
        requireValue(!present.has(p.id),ckey+'.person','本幕人物状态重复');
        present.add(p.id);
        requireValue(r.at===null||visible.has(r.at),ckey+'.at','须为本幕地点或 null（不落点）');
        const at=r.at===null?null:ref(places,r.at,ckey+'.at');
        p.beats.push({sceneId,lon:at?.lon??null,lat:at?.lat??null,place:at?.name??'',
          text:string(r.text,500,ckey+'.text'),certainty:at?'导入脚本的地点示意，非核定史实':'未核定位置',
          ...(r.phase!==undefined?{phase:string(r.phase,14,ckey+'.phase')}:{})});
      });
      if(row.focusPerson!==undefined)requireValue(present.has(row.focusPerson),k+'.focusPerson','须为本幕已经定义状态的人物');
      const summary=string(row.summary,350,k+'.summary');
      return {id:sceneId,title:string(row.title,80,k+'.title'),date:string(row.date,48,k+'.date'),
        summary,narration:row.narration===undefined?summary:string(row.narration,4000,k+'.narration'),
        center:[center.lon,center.lat],zoom,cameraMode:camera.mode,cameraMotion:cameraMotion(camera.motion,k+'.camera.motion'),places:shown,routes,sources:[],
        ...(row.focusPerson!==undefined?{focalPerson:row.focusPerson}:{})};
    });
    return {title,scenes,...(root.regions===undefined?{}:{regions:[...regions.values()]}),people:[...people.values()],authoringDraft:true,coverageNote:'本地脚本预演。日期、点位与路线均由脚本提供，未接入历史证据发布。'};
  }
  function parse(text){
    requireValue(typeof text==='string'&&new TextEncoder().encode(text).byteLength<=LIMIT,'文件','JSON 不可超过 128 KiB');
    let raw;try{raw=JSON.parse(text);}catch(_){throw new Error('文件：不是有效的 JSON');}
    return compile(raw);
  }
  const api={BOUNDS,KEY,LIMIT,compile,parse};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else host.StoryMapProgram=api;
})(globalThis);
