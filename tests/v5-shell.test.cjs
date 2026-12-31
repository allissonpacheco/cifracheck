const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../public');
test('o manifest e todos os assets do shell existem',()=>{
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));
 assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');assert.equal(manifest.id,'/');
 for(const icon of manifest.icons)assert(fs.existsSync(path.join(root,icon.src)),icon.src);
 const sw=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
 const source=sw.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1];
 for(const entry of source.matchAll(/"\.\/(.*?)"/g)){assert(fs.existsSync(path.join(root,entry[1])),entry[1])}
});
test('rotas e novos assets são carregados pelo HTML e app',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const app=fs.readFileSync(path.join(root,'js/app.js'),'utf8');
 assert(html.includes('styles/v5.css'));assert(html.includes('id="v5-tool-grid"'));assert(html.includes('id="v5-tool-panel"'));
 assert(app.includes('./js/v5-tools.js'));
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 assert.deepEqual(ids.filter((id,i)=>ids.indexOf(id)!==i),[]);
});

test('V6: design modular e arte local carregados no shell',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sw=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
 const files=['styles/v6-tokens.css','styles/v6-shell.css','styles/v6-studio.css','studio-hero.webp'];
 for(const file of files){assert(html.includes(file),file);assert(sw.includes(file),file);}
 const order=files.slice(0,3).map(file=>html.indexOf(file));
 assert(order[0]<order[1]&&order[1]<order[2]);
 assert(sw.includes('cifracheck-shell-v25'));assert(sw.includes('cifracheck-shell-v24')); 
});

test('V6.1: shared rhythm and local media modules load before dependent UI',()=>{
 const app=fs.readFileSync(path.join(root,'js/app.js'),'utf8');
 const sw=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
 assert(app.indexOf('rhythm-patterns.js')<app.indexOf('chords.js'));
 assert(app.indexOf('repertoire-media.js')<app.indexOf('legacy-manager.js'));
 for(const asset of ['js/rhythm-patterns.js','js/repertoire-media.js','styles/v61-media.css']){assert(sw.includes(asset));assert(fs.existsSync(path.join(root,asset)));}
});

test('V6.2: dedicated tuner stylesheet and diagnostics are present offline',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sw=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
 assert(html.includes('styles/v62-tuner.css'));assert(sw.includes('styles/v62-tuner.css'));
 assert(fs.existsSync(path.join(root,'styles/v62-tuner.css')));
 for(const id of ['tuner-capture-status','tuner-input-level','tuner-target-note','tuner-target-frequency','tuner-restart-mic','tuner-v62-pointer'])assert(html.includes('id="'+id+'"'),id);
});

test('V6.3: anime artwork and glass styles belong to offline shell',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sw=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
 for(const style of ['styles/v63-glass.css','styles/v63-tuner.css']){assert(html.includes(style));assert(sw.includes(style));assert(fs.existsSync(path.join(root,style)));}
 assert(fs.statSync(path.join(root,'tuner-kirei.webp')).size<160*1024);
 assert(sw.includes('"./tuner-kirei.webp"'));
});


test("V6.4: catálogo e interface disponíveis offline, API fora do cache de shell",()=>{
 const html=fs.readFileSync(path.join(root,"index.html"),"utf8"),app=fs.readFileSync(path.join(root,"js/app.js"),"utf8"),sw=fs.readFileSync(path.join(root,"service-worker.js"),"utf8");
 assert(html.includes("styles/v64-catalog.css"));assert(app.indexOf("js/catalog.js")>=0&&app.indexOf("js/catalog.js")<app.indexOf("js/legacy-manager.js"));
 for(const file of ["js/catalog.js","styles/v64-catalog.css"]){assert(sw.includes(file));assert(fs.existsSync(path.join(root,file)));}
});
