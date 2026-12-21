/* Copy only the public player, local-only authoring tools, and required assets. */
const {mkdirSync,rmSync,readFileSync,writeFileSync,mkdtempSync,existsSync,renameSync}=require('node:fs');
const {dirname,join}=require('node:path');
const {createHash}=require('node:crypto');
const root=join(__dirname,'..'),dist=join(root,'dist');
const args=process.argv.slice(2);
if(args.length>1 || (args.length===1&&!['--campaign','--film-preview','--guided'].includes(args[0])))throw new Error('Usage: node scripts/build-release.cjs [--campaign|--film-preview|--guided]');
const guided=args[0]==='--guided';
const film=args[0]==='--film-preview';
const campaign=args.length===1;
const legacyAssets=[
 'index.html','act-1/assets/three.min.js',
 ...['index.html','style.css','stage.js','stage-runtime.js','story-data.js','program-contract.js',
 'program.html','program-editor.js','program-example.json','authoring.html','authoring.css','authoring.js','roleplay.html','roleplay.css','roleplay-art.css','roleplay-motion.css','roleplay-deluxe.css','roleplay-cinema.css','roleplay-profile.js','roleplay-briefing.js','roleplay-cinema.js','roleplay-bridge.js','roleplay.js','palace-runtime.js','palace-story.js','assets/palace-cover.webp','assets/palace-dusk.webp','assets/palace-dawn.webp','assets/palace-after.webp','assets/palace-portraits.webp',
 'assets/elevation.webp','assets/elevation.png','assets/relief.jpg','evidence/generated-scenes.js'].map(p=>'chongzhen/'+p)
];
const campaignAssets=[
 'atlas-campaign-browser.js','atlas-campaign-content.js','atlas-campaign.css','atlas-campaign.js',
 'atlas-director-browser.js','atlas-director-evidence.js','atlas-director-people.js','atlas-director-score.js',
 'atlas-director-session.js','atlas-director-view.js','atlas-narrative-compiler.js','atlas-narrative-runtime.js',
 'atlas-scenes-opening.js','atlas-scenes-widen.js','atlas-scenes-middle.js','atlas-scenes-late.js'
].map(p=>'chongzhen/'+p);
const filmAssets=[
 'atlas-film-browser.js','atlas-film-clock.js','atlas-film-score.js','atlas-film-timeline.js',
 'atlas-film.css','atlas-march-motion.js','atlas-film-s14.js','atlas-film-s07.js',
 'assets/film/s19.mp3','assets/film/s10.mp3','assets/film/s14.mp3','assets/film/s07.mp3','assets/film/paired-slips.webp','assets/palace-dusk.webp',
 'assets/film/papers-window.webp','assets/film/papers-crease.webp','assets/film/papers-negative.webp','assets/film/warm-quilt.webp'
].map(p=>'chongzhen/'+p);
const assets=campaign
 ? [...legacyAssets.filter(p=>!/^chongzhen\/(?:roleplay|palace|assets\/palace)/.test(p)),...campaignAssets,...(film?filmAssets:guided?['atlas-march-motion.js','atlas-guided.js','atlas-guided-lesson.js','atlas-film-timeline.js','atlas-film-clock.js','assets/guided/s01.json','assets/guided/s01.mp3','assets/guided/s02.json','assets/guided/s02.mp3','assets/guided/s03.json','assets/guided/s03.mp3','assets/guided/s04.json','assets/guided/s04.mp3','assets/guided/s05.json','assets/guided/s05.mp3','assets/guided/s06.json','assets/guided/s06.mp3','assets/guided/s08.json','assets/guided/s08.mp3','assets/guided/s09.json','assets/guided/s09.mp3','assets/guided/s11.json','assets/guided/s11.mp3','assets/guided/s07.json','assets/guided/s07.mp3','assets/guided/s10.json','assets/guided/s10.mp3','assets/guided/s14.json','assets/guided/s14.mp3','assets/guided/s18.json','assets/guided/s18.mp3','assets/guided/s19.json','assets/guided/s19.mp3','assets/film/s14-empty-grain.webp','assets/film/s19-gray-eaves.webp','assets/film/papers-negative.webp','assets/film/warm-quilt.webp','assets/film/papers-window.webp','assets/film/papers-crease.webp'].map(p=>'chongzhen/'+p):[])]
 : legacyAssets;
const version=guided?'2.1.0-guided.7':film?'2.1.0-film-preview.1':campaign?'2.0.0-beta.1':'1.3.0-rc.1';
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
 html=html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-storymap-release="campaign"'+(guided?' data-storymap-guided="1"':film?' data-storymap-film="preview"':'')+'>');
 return Buffer.from(html);
}
const files=assets.map(name=>{
 const raw=readFileSync(join(root,name==='index.html'?'scripts/release-index.html':name));
 return [name,campaign&&name==='chongzhen/index.html'?campaignPage(raw):raw];
});
if(film){
 const home=files.find(entry=>entry[0]==='index.html');
 home[1]=Buffer.from(home[1].toString('utf8').replace(/<meta http-equiv="refresh"[^>]*>/i,'').replace('</body>',
   '<nav aria-label="短片预演" style="text-align:center;padding:0 1rem 1rem"><a href="chongzhen/?film=s19">第十九幕 · 南京还不知道（5:30）</a><br><a href="chongzhen/?film=s10">第十幕 · 父亲回去了（5:32）</a><br><a href="chongzhen/?film=s14">第十四幕 · 两座城的先后（5:32）</a><br><a href="chongzhen/?film=s07">第七幕 · 两片海，三处地名（5:34）</a></nav></body>'));
}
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
