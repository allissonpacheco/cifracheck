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
