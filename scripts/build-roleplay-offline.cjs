/* Optional portable demo from the same checked-in scenario; the Site release is unchanged. */
const {readFileSync,writeFileSync}=require('node:fs');
const {join,resolve}=require('node:path');
const base=join(__dirname,'..','chongzhen');
const text=(f)=>readFileSync(join(base,f),'utf8');
const output=process.argv[2];
if(!output)throw new Error('Specify the output HTML path.');
const sceneArt='data:image/webp;base64,'+readFileSync(join(base,'assets/palace-dusk.webp')).toString('base64');
const portraitArt='data:image/webp;base64,'+readFileSync(join(base,'assets/palace-portraits.webp')).toString('base64');
const css=text('roleplay.css').replaceAll('assets/palace-dusk.webp',sceneArt).replaceAll('assets/palace-portraits.webp',portraitArt);
let html=text('roleplay.html').replace(/<link\b[^>]*href=["']roleplay\.css["'][^>]*>/,()=>'<style>'+css+'</style>')
  .replace(/<script\b[^>]*src=["'](palace-runtime\.js|palace-story\.js|roleplay\.js)["'][^>]*><\/script>/g,
  (_,file)=>'<script defer>'+text(file).replace(/<\/script/gi,'<\\/script')+'</script>')
  .replaceAll('href="index.html"','href="https://storytelling-map-chongzhen.teal-cream-4283.chatgpt.site/"');
/* Deferred classic inline scripts are not supported, so execute in author order just before body end. */
const scripts=[];
html=html.replace(/<script defer>[\s\S]*?<\/script>/g,(tag)=>{scripts.push(tag.replace('<script defer>','<script>'));return ''});
if(scripts.length!==3||!html.includes(sceneArt)||!html.includes('</body>'))throw new Error('Unexpected roleplay document structure.');
html=html.replace('</body>',()=>scripts.join('\n')+'\n</body>');
writeFileSync(resolve(output),html);
