"use strict";
// CI browser fixture. Only synthetic music metadata and isolated test tones;
// never accesses the user's repertoire or third-party chart/audio services.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"cifra-catalog-"));
const src=path.resolve(__dirname,"../public");
fs.cpSync(src,root,{recursive:true,filter:p=>p!==path.join(src,"data")&&!p.startsWith(path.join(src,"data")+path.sep)});
fs.mkdirSync(path.join(root,"data"));
const songs=[{id:"1A",track:1,title:"Estudo local",artist:"Teste Local",refArtist:"Teste Local",origKey:"G",rhythm:"B1",bpm:80,rawText:"Tom: G\n[Exercício]\nG    C\nsom de teste"}];
fs.writeFileSync(path.join(root,"data/songs.json"),JSON.stringify(songs));fs.writeFileSync(path.join(root,"data/resenha.json"),JSON.stringify({songs}));
const record={id:"itunes:987654321",provider:"iTunes",metadataUrl:"https://music.apple.com/br/song/987654321",title:"Faixa de teste",artist:"Artista fictício",album:"Álbum de teste",duration:100,date:"2026",releaseId:"22222222-2222-4222-8222-222222222222",releaseGroupId:"33333333-3333-4333-8333-333333333333",score:100};
const queries=[],directQueries=[];
const directFallback=process.env.CATALOG_GATEWAY_ONLY!=="1";
const mime={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webmanifest":"application/manifest+json",".webp":"image/webp",".mp3":"audio/mpeg"};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1");
 if(url.pathname==="/api/catalog/search"){queries.push([...url.searchParams.keys()]);res.writeHead(directFallback?503:200,{"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify(directFallback?{error:"Mock unavailable"}:{source:"iTunes",results:url.searchParams.get("q")?.toLowerCase().includes("faixa")?[record]:[]}));return;}
 if(url.pathname==="/index.html"){res.writeHead(307,{Location:"/"}).end();return;}
 const name=url.pathname.endsWith("/")?url.pathname+"index.html":url.pathname,file=path.resolve(root,"."+name);
 if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404).end();return}res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream"});res.end(data)});
});
let browser,context;
const makeWav=()=>{
 const rate=8000,frames=12*rate,bytes=Buffer.alloc(44+frames*2);
 bytes.write("RIFF",0);bytes.writeUInt32LE(36+frames*2,4);bytes.write("WAVEfmt ",8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
 bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write("data",36);bytes.writeUInt32LE(frames*2,40);
 for(let n=0;n<frames;n++)bytes.writeInt16LE(Math.round(Math.sin(2*Math.PI*(n<6*rate?220:440)*n/rate)*14000),44+n*2);
 return bytes;
};
(async()=>{
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const url="http://127.0.0.1:"+server.address().port+"/";
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
 context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:"allow",reducedMotion:"reduce"});
 await context.route("**/*",route=>{
   const requested=new URL(route.request().url());
   if(requested.href.startsWith(url))return route.continue();
   if(directFallback&&requested.origin==="https://itunes.apple.com"&&requested.pathname==="/search"){
     directQueries.push(Object.fromEntries(requested.searchParams));
     const track={wrapperType:"track",kind:"song",trackId:987654321,trackName:record.title,artistName:record.artist,collectionName:record.album,trackTimeMillis:record.duration*1000,trackViewUrl:record.metadataUrl,previewUrl:"https://invalid.test/audio",artworkUrl100:"https://invalid.test/art"};
     return route.fulfill({status:200,contentType:"application/json",headers:{"Access-Control-Allow-Origin":"*"},body:JSON.stringify({results:requested.searchParams.get("term")?.toLowerCase().includes("faixa")?[track]:[]})});
   }
   return route.abort();
 });
 await context.addInitScript(()=>{
   const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(...args){window.__lastMedia=this;return play.apply(this,args)};
 });
 const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(url);await page.waitForFunction(()=>!!window.CifraCatalog&&!!window.RepertoireManager);
 await page.locator("#manager-home-view").waitFor({state:"visible"});
 const L=s=>page.locator(s);
 const newSong=async()=>{await L(".global-header-new").click();await L("#catalog-search-name").waitFor({state:"visible"});};
 await newSong();
 await L("#catalog-search-name").fill("Estudo local");
 await L('[data-catalog-source="local"][data-catalog-result-id="1A"]').click();
 assert.equal(await L("#manager-editing-id").inputValue(),"1A");
 assert.match(await L("#manager-song-lyrics").inputValue(),/som de teste/);
 await newSong();
 await L("#catalog-search-name").fill("Faixa de teste");
 await L("#catalog-search-submit").click();
 await L('[data-catalog-source="remote"][data-catalog-result-id="'+record.id+'"]').click();
 assert.equal(await L("#manager-song-title").inputValue(),record.title);
 assert.equal(await L("#manager-song-artist").inputValue(),record.artist);
 assert.equal(await L("#manager-song-key").inputValue(),"");
 assert.equal(await L("#manager-song-lyrics").inputValue(),"");
 assert.match(await L("#catalog-selected").innerText(),/iTunes/);
 await L("#catalog-quick-save").click();
 await L("#manager-library-view").waitFor({state:"visible"});
 const row=L(".manager-song-row").filter({hasText:record.title});assert.equal(await row.count(),1);
 assert.match(await row.innerText(),/Sem cifra/);assert.match(await row.innerText(),/Tom não informado/);
 const songId=await row.getAttribute("data-song-row");
 await row.locator("[data-open-song]").click();
 assert.match(await L(".stage-card").innerText(),/Sem cifra/);
 assert.match(await L(".stage-card").innerText(),/Tom não informado/);
 await L('[data-stage-action="edit"]').click();
 await L("#manager-import-toggle").click();
 await L("#catalog-chart-file").setInputFiles({name:"estudo.txt",mimeType:"text/plain",buffer:Buffer.from("Tom: G\n[Exercício]\nG       C\nTexto de teste\nD       G\nOutra frase de teste")});
 await page.waitForFunction(()=>document.querySelector("#manager-song-lyrics").value.includes("Texto de teste"));
 assert.equal(await L("#manager-song-title").inputValue(),record.title);
 await L("#manager-save-song").click();
 await L('#manager-song-list [data-library-preview="'+songId+'"]').click();
 await L("[data-preview-audio-input]").setInputFiles({name:"isolated-tones.wav",mimeType:"audio/wav",buffer:makeWav()});
 await L("[data-preview-start]").waitFor({state:"visible"});
 await L("[data-preview-start]").fill("6");
 await L("[data-preview-save-crop]").click();
 await L(".v51-preview-dialog").waitFor({state:"detached",timeout:20000});
 const stored=await page.evaluate(async(id)=>{const r=await CifraRepertoireMedia.getPreview(id);return {duration:r.duration,type:r.blob.type,size:r.blob.size,legacy:await RepertoireManager.getAudio(id)}},songId);
 assert.equal(stored.duration,5);assert.equal(stored.type,"audio/wav");assert.ok(stored.size>1000);assert.equal(stored.legacy,null);
 await L('#manager-song-list [data-library-preview="'+songId+'"]').click();
 await page.waitForFunction(()=>window.__lastMedia?.currentTime>.15&&window.__lastMedia?.paused===false);
 await page.waitForFunction(id=>document.querySelector('[data-library-preview="'+id+'"]')?.getAttribute("aria-pressed")==="false",songId,{timeout:8000});
 await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
 await context.setOffline(true);await page.reload();
 await page.waitForFunction(()=>!!window.CifraCatalog&&!!window.RepertoireManager);
 await L("#manager-home-view").waitFor({state:"visible"});
 await newSong();
 await L("#catalog-search-name").fill("Faixa de teste");
 await L('[data-catalog-source="local"][data-catalog-result-id="'+songId+'"]').click();
 assert.equal(await L("#manager-editing-id").inputValue(),songId);
 assert.match(await L("#manager-song-lyrics").inputValue(),/Texto de teste/);
 assert.equal(await page.evaluate(async(id)=>(await CifraRepertoireMedia.getPreview(id)).duration,songId),5);
 assert.ok(queries.length>0&&queries.every(keys=>keys.every(k=>["q","artist"].includes(k))));
 if(directFallback){assert.ok(directQueries.some(q=>q.term==="Faixa de teste"));assert.ok(directQueries.every(q=>q.country==="BR"&&q.entity==="song"&&q.media==="music"));}
 else assert.equal(directQueries.length,0);
 assert.deepEqual(errors,[]);
 console.log("V6.4 catalog browser: metadata, dedup, plaintext import, actual five-second local crop and offline reload passed");
})().catch(error=>{console.error(error);process.exitCode=1}).finally(async()=>{if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});server.close();fs.rmSync(root,{recursive:true,force:true});});
