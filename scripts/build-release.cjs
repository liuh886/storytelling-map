/* Copy only the public player, local-only authoring tools, and required assets. */
const {mkdirSync,rmSync,readFileSync,writeFileSync,mkdtempSync,existsSync,renameSync}=require('node:fs');
const {dirname,join}=require('node:path');
const {createHash}=require('node:crypto');
const root=join(__dirname,'..'),dist=join(root,'dist');
const assets=[
 'index.html','act-1/assets/three.min.js',
 ...['index.html','style.css','stage.js','stage-runtime.js','story-data.js','program-contract.js',
 'program.html','program-editor.js','program-example.json','authoring.html','authoring.css','authoring.js','roleplay.html','roleplay.css','roleplay-art.css','roleplay-motion.css','roleplay-deluxe.css','roleplay-cinema.css','roleplay-profile.js','roleplay-briefing.js','roleplay-cinema.js','roleplay-bridge.js','roleplay.js','palace-runtime.js','palace-story.js','assets/palace-cover.webp','assets/palace-dusk.webp','assets/palace-dawn.webp','assets/palace-after.webp','assets/palace-portraits.webp',
 'assets/elevation.webp','assets/elevation.png','assets/relief.jpg','evidence/generated-scenes.js'].map(p=>'chongzhen/'+p)
];
const version='1.3.0-rc.1';
const files=assets.map(name=>[name,readFileSync(join(root,name==='index.html'?'scripts/release-index.html':name))]);
const scratch=mkdtempSync(join(root,'.release-stage-'));
const next=join(scratch,'next'),previous=join(scratch,'previous');
try{
 const sha256={};
 for(const [name,bytes] of files){
  const out=join(next,name);mkdirSync(dirname(out),{recursive:true});writeFileSync(out,bytes);
  sha256[name]=createHash('sha256').update(bytes).digest('hex');
 }
 writeFileSync(join(next,'release.json'),JSON.stringify({version,entry:'chongzhen/',sha256},null,2)+'\n');
 if(existsSync(dist))renameSync(dist,previous);
 try{renameSync(next,dist);}
 catch(err){if(existsSync(previous))renameSync(previous,dist);throw err;}
}catch(err){
 // If a rare swap + restore both fail, preserve the recovery directory.
 if(existsSync(previous)&&!existsSync(dist)){console.error('Previous release preserved:',previous);throw err;}
 rmSync(scratch,{recursive:true,force:true});throw err;
}
rmSync(scratch,{recursive:true,force:true});
console.log('Built '+assets.length+' public files and release.json');
