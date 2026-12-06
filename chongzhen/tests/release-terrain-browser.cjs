/* Run against the staged release on localhost. */
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const base=process.env.BASE_URL||'http://127.0.0.1:8000';
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 try{
  for(const [caseName,want] of [['default','three'],['webp-fails','three'],['all-heights-fail','flat'],['no-webgl','flat']]){
   const p=await b.newPage({viewport:{width:760,height:700},reducedMotion:'reduce'});
   const result=[], errors=[];
   p.on('request',r=>{if(/\/assets\/elevation\.(?:png|webp)$/.test(r.url()))result.push(r.url().split('.').at(-1));});
   p.on('pageerror',e=>errors.push(e.message));
   if(caseName==='webp-fails')await p.route('**/assets/elevation.webp',r=>r.abort());
   if(caseName==='all-heights-fail')await p.route(/\/assets\/elevation\.(png|webp)$/,r=>r.abort());
   if(caseName==='no-webgl')await p.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(t,...args){return t.startsWith('webgl')?null:get.call(this,t,...args);};
   });
   await p.goto(base+'/');
   await p.waitForURL('**/chongzhen/');
   await p.locator('[data-map-mode="'+want+'"]').waitFor();
   assert.equal(await p.locator('#sceneTitle').textContent(),'信王入宫');
   assert.ok(await p.locator('#openingTip').isVisible());
   assert.deepEqual(result,caseName==='default'?['webp']:caseName==='no-webgl'?[]:['webp','png']);
   if(caseName==='default'){
    const bytes=await p.evaluate(()=>performance.getEntriesByType('resource').find(r=>r.name.endsWith('/assets/elevation.webp')).encodedBodySize);
    assert.ok(bytes>0&&bytes<1200000);
    const hashes=await p.evaluate(async()=>{
     const hash=async extension=>{
      const bmp=await createImageBitmap(await (await fetch('assets/elevation.'+extension)).blob());
      const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;
      const ctx=c.getContext('2d');ctx.drawImage(bmp,0,0);
      const bytes=ctx.getImageData(0,0,c.width,c.height).data;
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join(',');
     };
     return Promise.all(['webp','png'].map(hash));
    });
    assert.equal(hashes[0],hashes[1],'every decoded canvas pixel must match the PNG baseline');
    console.log('WebP served bytes:',bytes);
   }
   await p.locator('#nextScene').click();
   assert.ok(await p.locator('#openingTip').isHidden());
   assert.deepEqual(errors,[]);
   await p.close();
   console.log('PASS release terrain:',caseName);
  }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
