const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const root=path.join(__dirname,'../..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'test-map-release-'));
const build=(...args)=>spawnSync(process.execPath,[path.join(tmp,'scripts/build-release.cjs'),...args],{encoding:'utf8'});
try{
 for(const name of ['index.html','scripts','act-1','chongzhen']) fs.cpSync(path.join(root,name),path.join(tmp,name),{recursive:true});
 assert.equal(build().status,0);
 const m=path.join(tmp,'dist/release.json'), first=fs.readFileSync(m,'utf8'), map=JSON.parse(first);
 assert.equal(map.entry,'chongzhen/');
 assert.equal(map.version,'1.3.0-rc.1');
 for(const [href,expected] of Object.entries(map.sha256)){
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(tmp,'dist',href))).digest('hex'),expected,href);
 }
 for(const entry of ['chongzhen/index.html','chongzhen/program.html','chongzhen/authoring.html','chongzhen/roleplay.html']){
  const html=fs.readFileSync(path.join(tmp,'dist',entry),'utf8');
  for(const [,url] of html.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)){
   if(/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url))continue;
   const asset=path.posix.normalize(path.posix.join(path.posix.dirname(entry),url.split(/[?#]/)[0]));
   assert.ok(map.sha256[asset],entry+' references unpackaged '+asset);
  }
 }
 const css=['roleplay.css','roleplay-art.css','roleplay-motion.css','roleplay-deluxe.css','roleplay-cinema.css'].map(f=>fs.readFileSync(path.join(tmp,'dist/chongzhen',f),'utf8')).join('\n');
 for(const [,url] of css.matchAll(/url\(["']?(assets\/[^)'"]+)["']?\)/g)){
  assert.ok(map.sha256['chongzhen/'+url], 'roleplay.css references unpackaged '+url);
 }
 assert.ok(map.sha256['chongzhen/assets/elevation.webp']);
 assert.ok(!fs.existsSync(path.join(tmp,'dist/act-1/index.html')));
 assert.ok(!fs.existsSync(path.join(tmp,'dist/coastal-cities')));
 assert.match(fs.readFileSync(path.join(tmp,'dist/index.html'),'utf8'),/url=chongzhen\//);
 assert.doesNotMatch(fs.readFileSync(path.join(tmp,'dist/index.html'),'utf8'),/coastal-cities/);
 assert.ok(!fs.existsSync(path.join(tmp,'dist/chongzhen/tests')));
 // This release is not yet the unified campaign candidate. Explicitly
 // exclude source-preview affordances until that release is authorized.
 assert.ok(!Object.keys(map.sha256).some(name=>/chongzhen\/atlas-(director|campaign|scenes|narrative)/.test(name)));
 assert.equal(build().status,0);
 assert.equal(fs.readFileSync(m,'utf8'),first);
 const alternate=build('--campaign');
 assert.equal(alternate.status,0,alternate.stderr);
 const unifiedBytes=fs.readFileSync(m,'utf8'),unified=JSON.parse(unifiedBytes);
 assert.equal(unified.version,'2.0.0-beta.1');
 assert.equal(unified.entry,'chongzhen/');
 assert.ok(!Object.keys(unified.sha256).some(name=>/chongzhen\/(?:roleplay|palace|assets\/palace)/.test(name)));
 const main=fs.readFileSync(path.join(tmp,'dist/chongzhen/index.html'),'utf8');
 assert.match(main,/data-storymap-release="campaign"/);
 assert.doesNotMatch(main,/roleplay\.html|<iframe|roleplay-bridge|兩京一紙書|两京一纸书/);
 const stage=fs.readFileSync(path.join(tmp,'dist/chongzhen/stage.js'),'utf8');
 assert.match(stage,/campaignRelease\|\|params\.get\('director'\)/);
 for(const [href,expected] of Object.entries(unified.sha256)){
  const content=fs.readFileSync(path.join(tmp,'dist',href));
  assert.equal(createHash('sha256').update(content).digest('hex'),expected,href);
  if(!href.endsWith('.html')&&!href.includes('atlas-')&&href!=='chongzhen/stage.js')continue;
  if(href.endsWith('.css'))continue;
  const links=href.endsWith('.html')?/\b(?:src|href)=["']([^"']+)["']/g:/["'](\.\/atlas-[^"']+|\.\/program-contract\.js)["']/g;
  for(const [,url] of content.toString('utf8').matchAll(links)){
   if(/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url))continue;
   const asset=path.posix.normalize(path.posix.join(path.posix.dirname(href),url.split(/[?#]/)[0]));
   if(href==='chongzhen/stage.js'&&url==='./atlas-guided.js'){
    assert.match(stage,/dataset[.]storymapGuided==='1'/);
    assert.doesNotMatch(main,/data-storymap-guided=/);
    assert.ok(!unified.sha256[asset]);
    continue;
   }
   if(href==='chongzhen/stage.js'&&url==='./atlas-film-browser.js'){
    assert.match(stage,/dataset\.storymapFilm==='preview'/);
    assert.doesNotMatch(main,/data-storymap-film=/);
    assert.ok(!unified.sha256[asset]);
    continue;
   }
   assert.ok(unified.sha256[asset.endsWith('/')?asset+'index.html':asset],href+' references unpackaged '+asset);
  }
 }
 assert.equal(build('--campaign').status,0);
 assert.equal(fs.readFileSync(m,'utf8'),unifiedBytes);
 assert.equal(build('--guided').status,0);
 const guided=JSON.parse(fs.readFileSync(m,'utf8'));
 assert.ok(guided.sha256['chongzhen/atlas-guided.js']);
 assert.ok(guided.sha256['chongzhen/atlas-guided-lesson.js']);
 assert.ok(!unified.sha256['chongzhen/atlas-guided-lesson.js']);
 assert.equal(guided.version,'2.1.0-guided.7');
 const paths=['s01','s02','s03','s04','s05','s06','s08','s09','s11','s07','s10','s14','s18','s19'].flatMap(id=>['json','mp3'].map(ext=>'chongzhen/assets/guided/'+id+'.'+ext));
 for(const a of [...paths,'chongzhen/assets/film/s14-empty-grain.webp','chongzhen/assets/film/s19-gray-eaves.webp']){
   assert.ok(guided.sha256[a],a);
   assert.equal(createHash('sha256').update(fs.readFileSync(path.join(tmp,'dist',a))).digest('hex'),guided.sha256[a]);
   assert.ok(!unified.sha256[a]);
 }
 assert.ok(!Object.keys(guided.sha256).some(p=>/assets[/]film[/].*[.]mp3$/.test(p)));
 assert.ok(!guided.sha256['chongzhen/atlas-film-browser.js']);
 assert.doesNotMatch(fs.readFileSync(path.join(tmp,'dist/index.html'),'utf8'),/film=/);
 assert.equal(build('--film-preview').status,0);
 const cinematic=JSON.parse(fs.readFileSync(m,'utf8'));
 assert.equal(cinematic.version,'2.1.0-film-preview.1');
 assert.match(fs.readFileSync(path.join(tmp,'dist/chongzhen/index.html'),'utf8'),/data-storymap-film="preview"/);
 assert.match(fs.readFileSync(path.join(tmp,'dist/index.html'),'utf8'),/film=s19/);
 assert.doesNotMatch(fs.readFileSync(path.join(tmp,'dist/index.html'),'utf8'),/http-equiv="refresh"/i);
 for(const asset of ['atlas-film-browser.js','atlas-film-score.js','assets/film/s19.mp3','assets/film/s10.mp3']){
   assert.ok(cinematic.sha256['chongzhen/'+asset]);
 }
 assert.equal(build('--campaign').status,0);
 fs.unlinkSync(path.join(tmp,'chongzhen/atlas-director-browser.js'));
 assert.notEqual(build('--campaign').status,0);
 assert.equal(fs.readFileSync(m,'utf8'),unifiedBytes);
 assert.equal(build().status,0);
 assert.equal(fs.readFileSync(m,'utf8'),first);
 fs.unlinkSync(path.join(tmp,'chongzhen/assets/elevation.webp'));
 assert.notEqual(build().status,0);
 assert.equal(fs.readFileSync(m,'utf8'),first);
 assert.ok(fs.existsSync(path.join(tmp,'dist/chongzhen/index.html')));
 console.log('PASS release package: stable manifest, allowlist and previous build retention');
}finally{fs.rmSync(tmp,{force:true,recursive:true});}
