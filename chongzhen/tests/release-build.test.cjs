const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const root=path.join(__dirname,'../..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'test-map-release-'));
const build=()=>spawnSync(process.execPath,[path.join(tmp,'scripts/build-release.cjs')],{encoding:'utf8'});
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
 fs.unlinkSync(path.join(tmp,'chongzhen/assets/elevation.webp'));
 assert.notEqual(build().status,0);
 assert.equal(fs.readFileSync(m,'utf8'),first);
 assert.ok(fs.existsSync(path.join(tmp,'dist/chongzhen/index.html')));
 console.log('PASS release package: stable manifest, allowlist and previous build retention');
}finally{fs.rmSync(tmp,{force:true,recursive:true});}
