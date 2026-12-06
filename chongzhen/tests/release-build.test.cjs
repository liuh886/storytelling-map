const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.join(__dirname,'../..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'test-map-release-'));
const build=()=>spawnSync(process.execPath,[path.join(tmp,'scripts/build-release.cjs')],{encoding:'utf8'});
try{
 for(const name of ['index.html','scripts','act-1','chongzhen']) fs.cpSync(path.join(root,name),path.join(tmp,name),{recursive:true});
 assert.equal(build().status,0);
 const m=path.join(tmp,'dist/release.json'), first=fs.readFileSync(m,'utf8'), map=JSON.parse(first);
 assert.equal(map.entry,'chongzhen/');
 assert.equal(map.version,'1.0.1-rc.1');
 assert.ok(map.sha256['chongzhen/assets/elevation.webp']);
 assert.ok(!fs.existsSync(path.join(tmp,'dist/act-1/index.html')));
 assert.ok(!fs.existsSync(path.join(tmp,'dist/chongzhen/tests')));
 assert.equal(build().status,0);
 assert.equal(fs.readFileSync(m,'utf8'),first);
 fs.unlinkSync(path.join(tmp,'chongzhen/assets/elevation.webp'));
 assert.notEqual(build().status,0);
 assert.equal(fs.readFileSync(m,'utf8'),first);
 assert.ok(fs.existsSync(path.join(tmp,'dist/chongzhen/index.html')));
 console.log('PASS release package: stable manifest, allowlist and previous build retention');
}finally{fs.rmSync(tmp,{force:true,recursive:true});}
