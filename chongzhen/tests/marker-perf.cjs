/* Serve repo root. Counts WebGL marker projections during a route-only replay. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{
  const p=await b.newPage({viewport:{width:800,height:690}});
  await p.addInitScript(()=>{
   let t=0;const q=[];
   window.requestAnimationFrame=fn=>q.push(fn);
   window.advance=n=>{for(let i=0;i<n;i++){t+=64;q.splice(0).forEach(fn=>fn(t));}return q.length;};
  });
  await p.goto((process.env.BASE_URL||'http://127.0.0.1:8000')+'/chongzhen/');
  await p.waitForFunction(()=>document.getElementById('mapViewport').dataset.mapMode==='three',null,{polling:50});
  const metrics=await p.evaluate(()=>{
   let projections=0,routeUpdates=0;
   const proto=THREE.Vector3.prototype,project=proto.project;
   proto.project=function(...args){projections++;return project.apply(this,args);};
   const geom=THREE.BufferGeometry.prototype,draw=geom.setDrawRange;
   geom.setDrawRange=function(...args){if(this.type==='TubeGeometry')routeUpdates++;return draw.apply(this,args);};
   const stage=document.getElementById('mapViewport');
   const goto=()=>document.querySelector('#timeline [data-index="3"]').click();
   window.advance(2);goto();window.advance(62);goto();window.advance(1);
   const mark=document.querySelector('#markers .marker:not([hidden])');
   const point=mark.style.left;
   projections=routeUpdates=0;
   window.advance(20);
   const routeOnly={projections,routeUpdates};
   projections=0;
   document.getElementById('zoomIn').click();
   window.advance(18);
   return {routeOnly,zoom:{projections,moved:point!==mark.style.left,scene:stage.dataset.sceneId}};
  });
  assert.ok(metrics.routeOnly.routeUpdates>0);
  assert.ok(metrics.zoom.projections>0&&metrics.zoom.moved&&metrics.zoom.scene==='s04');
  if(process.env.ENFORCE_MARKER_PERF==='1')assert.equal(metrics.routeOnly.projections,0);
  console.log(JSON.stringify(metrics));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
