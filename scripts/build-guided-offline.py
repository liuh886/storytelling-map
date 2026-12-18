"""Build a personal, self-contained HTML from the validated --guided dist."""
from pathlib import Path
import argparse,base64,json,mimetypes,re
p=argparse.ArgumentParser()
p.add_argument('dist',type=Path)
p.add_argument('output',type=Path)
p.add_argument('--chapters',nargs='+',help='Package only these chapter tracks; the complete campaign remains available.')
a=p.parse_args()
d=a.dist/'chongzhen'
html=(d/'index.html').read_text()
assert 'data-storymap-guided="1"' in html
manifest=json.loads((a.dist/'release.json').read_text())
needed=[name.removeprefix('chongzhen/') for name in manifest['sha256'] if name.startswith('chongzhen/assets/')]
if a.chapters:
    selected=set(a.chapters)
    known={Path(name).stem for name in needed if re.fullmatch(r'assets/guided/s\d+\.json',name)}
    if not selected<=known: p.error('unknown guided chapter: '+', '.join(sorted(selected-known)))
    needed=[name for name in needed if not re.fullmatch(r'assets/guided/s\d+\.(?:json|mp3)',name) or Path(name).stem in selected]
needed.append('atlas-campaign.css')
assets={name:[mimetypes.guess_type(name)[0] or 'application/octet-stream',base64.b64encode((d/name).read_bytes()).decode()] for name in needed}
mods={f.name:f.read_text() for f in d.glob('atlas-*.js')}
styles=(d/'style.css').read_text()
html=html.replace('<link rel="stylesheet" href="style.css">','<style>'+styles+'</style>')
script_tags=re.findall(r'<script defer src="([^"]+)"></script>',html)
assert script_tags[-1]=='stage.js',script_tags
scripts=[(d/src).read_text() for src in script_tags]
html=re.sub(r'<script defer src="[^"]+"></script>','',html)
html=html.replace('src="assets/relief.jpg"','data-offline-image="assets/relief.jpg"')
html=re.sub(r'<a [^>]*href="(?:authoring|program)\.html"[^>]*>.*?</a>','',html)
D=json.dumps([assets,mods,scripts],ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
boot=r"""
const [binary,modules,classic] = DATA;
const urls = Object.create(null), cache = Object.create(null), visiting=new Set();
// Decode an embedded media track when the reader opens its chapter, not at boot.
window.storymapOfflineHas=(name)=>Object.hasOwn(binary,name);
window.storymapOfflineAsset=(name)=>{
 if(urls[name])return urls[name];
 if(!window.storymapOfflineHas(name))return name;
 const [mime,base64]=binary[name], b=atob(base64), a=new Uint8Array(b.length);
 for(let i=0;i<b.length;i++) a[i]=b.charCodeAt(i);
 return urls[name]=URL.createObjectURL(new Blob([a],{type:mime}));
};
function moduleURL(name){
 if(cache[name])return cache[name];
 if(!Object.hasOwn(modules,name))return './'+name;
 if(visiting.has(name))throw Error('Circular offline module '+name);
 visiting.add(name);
 let src=rewrite(modules[name]);
 if(name==='atlas-campaign-browser.js')src=src.replace("new URL('./atlas-campaign.css',import.meta.url).href","window.storymapOfflineAsset('atlas-campaign.css')");
 if(name==='atlas-guided.js'){
   src=src.replace(/new URL\(['"]assets\/guided\/['"]\+id\+ext,import\.meta\.url\)/g, "window.storymapOfflineAsset('assets/guided/'+id+ext)");
   src=src.replace('img.src=src;', 'img.src=window.storymapOfflineAsset(src);');
   src=src.replace('href="assets/relief.jpg"','href="'+window.storymapOfflineAsset('assets/relief.jpg')+'"');
 }
 visiting.delete(name);
 return cache[name]=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
}
function rewrite(src){return src.replace(/(['"])\.\/([\w-]+\.js)\1/g,(_,q,n)=>q+moduleURL(n)+q);}
for(const item of document.querySelectorAll('[data-offline-image]'))item.src=window.storymapOfflineAsset(item.dataset.offlineImage);
for(let i=0;i<classic.length;i++){
 let code=classic[i];
 if(i===classic.length-1)code=rewrite(code).replace('img.src=src;', 'img.src=window.storymapOfflineAsset(src);');
 const tag=document.createElement('script');
 tag.textContent=code;document.body.append(tag);
}
"""
a.output.parent.mkdir(parents=True,exist_ok=True)
a.output.write_text(html.replace('</body>','<script>'+boot.replace('DATA',D,1)+'</script></body>'))
