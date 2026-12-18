/* Copy only the public player, local-only authoring tools, and required assets. */
const {mkdirSync,rmSync,readFileSync,writeFileSync,mkdtempSync,existsSync,renameSync}=require('node:fs');
const {dirname,join}=require('node:path');
const {createHash}=require('node:crypto');
const root=join(__dirname,'..'),dist=join(root,'dist');
const args=process.argv.slice(2);
if(args.length>1 || (args.length===1&&args[0]!=='--campaign'))throw new Error('Usage: node scripts/build-release.cjs [--campaign]');
const campaign=args.length===1;
const legacyAssets=[
 'index.html','chongzhen/assets/three.min.js',
 ...['index.html','style.css','stage.js','stage-runtime.js','story-data.js','program-contract.js',
 'program.html','program-editor.js','program-example.json','authoring.html','authoring.css','authoring.js','roleplay.html','roleplay.css','roleplay-art.css','roleplay-motion.css','roleplay-deluxe.css','roleplay-cinema.css','roleplay-profile.js','roleplay-briefing.js','roleplay-cinema.js','roleplay-bridge.js','roleplay.js','palace-runtime.js','palace-story.js','assets/palace-cover.webp','assets/palace-dusk.webp','assets/palace-dawn.webp','assets/palace-after.webp','assets/palace-portraits.webp',
 'assets/elevation.webp','assets/elevation.png','assets/relief.jpg','assets/relief-silk.jpg','evidence/generated-scenes.js'].map(p=>'chongzhen/'+p)
];
const campaignAssets=[
 'atlas-campaign-browser.js','atlas-campaign-content.js','atlas-campaign.css','atlas-campaign.js',
 'atlas-director-browser.js','atlas-director-evidence.js','atlas-director-people.js','atlas-director-score.js',
 'atlas-director-session.js','atlas-director-view.js','atlas-narrative-compiler.js','atlas-narrative-runtime.js',
 'atlas-scenes-opening.js','atlas-scenes-widen.js','atlas-scenes-middle.js','atlas-scenes-late.js'
].map(p=>'chongzhen/'+p);
const assets=campaign
 ? [...legacyAssets.filter(p=>!/^chongzhen\/(?:roleplay|palace|assets\/palace)/.test(p)),...campaignAssets]
 : legacyAssets;
const version=campaign?'2.0.0-beta.1':'1.3.0-rc.1';
function campaignPage(raw){
 let html=raw.toString('utf8');
 const remove=[
  /<script defer src="roleplay-bridge\.js"><\/script>/,
  /<a\b[^>]*id="openRoleplay"[^>]*>[\s\S]*?<\/a>/,
  /<aside\b[^>]*id="roleplayCallout"[^>]*>[\s\S]*?<\/aside>/,
  /<dialog\b[^>]*id="roleplayDialog"[^>]*>[\s\S]*?<\/dialog>/
 ];
 for(const part of remove){
  if(!part.test(html))throw new Error('Expected legacy roleplay element not found');
  html=html.replace(part,'');
 }
 if(!html.includes('<html lang="zh-CN">'))throw new Error('Missing campaign initialization element');
 html=html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-storymap-release="campaign">');
 return Buffer.from(html);
}
const files=assets.map(name=>{
 const raw=readFileSync(join(root,name==='index.html'?'scripts/release-index.html':name));
 return [name,campaign&&name==='chongzhen/index.html'?campaignPage(raw):raw];
});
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
