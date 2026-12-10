/* Serve the repo root; optionally set BASE_URL and CHROMIUM_PATH. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const sample=require('../program-example.json');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 const root=process.env.BASE_URL||'http://127.0.0.1:8000';
 try{
  for(const mode of ['three','flat','reduced']){
   const p=await b.newPage({viewport:{width:1180,height:900},reducedMotion:mode==='reduced'?'reduce':'no-preference'});
   const errors=[];p.on('pageerror',e=>errors.push(e.message));
   {
    const data=structuredClone(sample);
    await p.addInitScript(({data,mode})=>{
     sessionStorage.setItem('story-map-program-v1',JSON.stringify(data));
     const queue=[];let clock=0;
     window.requestAnimationFrame=fn=>queue.push(fn);
     window.stepMotion=(count=1)=>{
      for(let i=0;i<count;i++){clock+=20;queue.splice(0).forEach(fn=>fn(clock));}
      return queue.length;
     };
     if(mode==='flat'){
      const context=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){
       return type.startsWith('webgl')?null:context.call(this,type,...args);
      };
     }
    },{data,mode});
    await p.goto(root+'/chongzhen/index.html?program=1');
    await p.waitForFunction(mode=>document.getElementById('mapViewport').dataset.mapMode===mode,mode==='flat'?'flat':'three',{polling:50});
    await p.evaluate(()=>{
     window.stepMotion(65);
     if(document.getElementById('mapViewport').dataset.mapMode==='three'){
      const ranges=[],camera=[];
      const proto=THREE.BufferGeometry.prototype,range=proto.setDrawRange;
      proto.setDrawRange=function(...args){if(this.type==='TubeGeometry')ranges.push(args[1]);return range.apply(this,args);};
      const lens=THREE.PerspectiveCamera.prototype,look=lens.lookAt;
      lens.lookAt=function(x,y,z){if(typeof x==='number')camera.push([x,z]);return look.apply(this,arguments);};
      window.motionSample=(n)=>{
       ranges.length=camera.length=0;
       const pending=window.stepMotion(n);
       return {ranges:ranges.slice(-4),camera:camera.at(-1),pending};
      };
     }else{
      window.motionSample=(n)=>{
       const pending=window.stepMotion(n);
       const paths=Array.from(document.querySelectorAll('#flatPaths path'));
       const dots=Array.from(document.querySelectorAll('#flatPaths > circle[pointer-events="none"]'));
       return {fractions:paths.map(x=>Math.max(0,1-Number(x.style.strokeDashoffset)/x.getTotalLength())),
        dots:dots.map(x=>x.getAttribute('visibility')==='visible'?+x.getAttribute('cx'):null),pending};
      };
     }
     document.getElementById('nextScene').click();
    });
   };
   const step=n=>p.evaluate(n=>window.motionSample(n),n);
   const start=await step(3);
   if(mode==='reduced'){
    assert.ok(start.ranges.every(x=>x>0));
    assert.equal(start.pending,0);
   }else{
    const first=await step(27),second=await step(68),later=await step(12),end=await step(80);
    if(mode==='flat'){
     assert.ok(start.fractions.every(x=>x<.00001));
     assert.ok(first.fractions[0]>0&&first.fractions[0]<1&&first.fractions[1]<.00001);
     assert.ok(second.dots[1]!==null&&later.dots[1]>second.dots[1],'travel head moves east');
     assert.equal(end.dots[1],null);
     assert.deepEqual(end.fractions,[1,1]);
    }else{
     assert.deepEqual(start.ranges,[0,0,0,0]);
     assert.ok(first.ranges[0]>0&&first.ranges[2]===0);
     assert.ok(second.ranges[2]>0);
     assert.notDeepEqual(start.camera,first.camera);
     assert.notDeepEqual(first.camera,second.camera);
     assert.deepEqual(second.camera,later.camera);
    }
    assert.equal(end.pending,0,'settles without a background frame loop');
   }
   assert.equal(await p.locator('#mapViewport').getAttribute('data-scene-id'),'along-river');
   assert.deepEqual(errors,[]);
   await p.close();
  }
  const flipped=await b.newPage();
  await flipped.addInitScript(data=>{
   data.scenes[1].routes[0].motion.delayMs=2100;
   data.scenes[1].routes[1].motion.delayMs=200;
   sessionStorage.setItem('story-map-program-v1',JSON.stringify(data));
   let now=0;const q=[];
   window.requestAnimationFrame=fn=>q.push(fn);
   window.advance=()=>{for(let i=0;i<27;i++){now+=20;q.splice(0).forEach(fn=>fn(now));}};
   const context=HTMLCanvasElement.prototype.getContext;
   HTMLCanvasElement.prototype.getContext=function(type,...args){return type.startsWith('webgl')?null:context.call(this,type,...args);};
  },sample);
  await flipped.goto(root+'/chongzhen/index.html?program=1');
  await flipped.waitForFunction(()=>document.getElementById('mapViewport').dataset.mapMode==='flat',null,{polling:50});
  assert.deepEqual(await flipped.evaluate(()=>{
   window.advance();document.getElementById('nextScene').click();window.advance();
   return Array.from(document.querySelectorAll('#flatPaths path'),x=>Number(x.style.strokeDashoffset)===0);
  }),[false,true],'changing only the script reverses visual order');
  console.log('PASS: real 3D geometry and camera, 2D moving head, reduced motion, changed script timing, manual advance and idle.');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
