/* Copy only the public player, local-only authoring tools, and required assets. */
const {mkdirSync,cpSync,rmSync,readFileSync,writeFileSync}=require('node:fs');
const {dirname,join}=require('node:path');
const {createHash}=require('node:crypto');
const root=join(__dirname,'..'),dist=join(root,'dist');
const assets=[
 'index.html','act-1/assets/three.min.js',
 ...['index.html','style.css','stage.js','stage-runtime.js','story-data.js','program-contract.js',
 'program.html','program-editor.js','program-example.json','authoring.html','authoring.css','authoring.js',
 'assets/elevation.png','assets/relief.jpg','evidence/generated-scenes.js'].map(p=>'chongzhen/'+p)
];
rmSync(dist,{recursive:true,force:true});
const sha256={};
for(const p of assets){
 const out=join(dist,p);mkdirSync(dirname(out),{recursive:true});cpSync(join(root,p),out);
 sha256[p]=createHash('sha256').update(readFileSync(out)).digest('hex');
}
writeFileSync(join(dist,'release.json'),JSON.stringify({version:'1.0.0',entry:'chongzhen/',sha256},null,2)+'\n');
console.log('Built '+assets.length+' public files and release.json');
