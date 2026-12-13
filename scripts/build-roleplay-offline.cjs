/* Optional portable demo from the checked-in scenario; it does not change the Site. */
const {readFileSync,writeFileSync}=require('node:fs');
const {join,resolve}=require('node:path');
const base=join(__dirname,'..','chongzhen');
const text=(file)=>readFileSync(join(base,file),'utf8');
const output=process.argv[2];
if(!output)throw new Error('Specify the output HTML path.');
const asset = name => 'data:image/webp;base64,' + readFileSync(join(base,name)).toString('base64');
const styles=[], scripts=[];
let html=text('roleplay.html')
  .replace(/<link\b[^>]*rel=["']prefetch["'][^>]*>/g,'')
  .replace(/<link\b[^>]*href=["'](roleplay(?:-art|-motion|-deluxe|-cinema)?\.css)["'][^>]*>/g,
    (_,file)=>{
      styles.push(file);
      const css=text(file).replace(/assets\/palace-[a-z-]+\.webp/g,asset);
      return '<style>'+css+'</style>';
    })
  .replace(/<script\b[^>]*src=["'](palace-runtime\.js|palace-story\.js|roleplay(?:-profile|-briefing|-cinema)?\.js)["'][^>]*><\/script>/g,
    (_,file)=>{
      scripts.push('<script>'+text(file).replace(/<\/script/gi,'<\\/script')+'</script>');
      return '';
    })
  .replaceAll('href="index.html"','href="https://storytelling-map-chongzhen.teal-cream-4283.chatgpt.site/"');
if(scripts.length!==6||styles.length!==5||!html.includes('</body>'))throw new Error('Unexpected roleplay document structure.');
// Classic inline scripts execute at the point they are read. Run them after the rendered DOM.
html=html.replace('</body>',()=>scripts.join('\n')+'\n</body>');
writeFileSync(resolve(output),html);
