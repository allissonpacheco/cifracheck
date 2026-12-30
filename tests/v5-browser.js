"use strict";
// Executed with Playwright in CI. Never reads or sends the user's chord catalog.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"cifra-check-v5-"));
const src=path.resolve(__dirname,"../public");
fs.cpSync(src,root,{recursive:true,filter:p=>p!==path.join(src,"data")&&!p.startsWith(path.join(src,"data")+path.sep)});
fs.mkdirSync(path.join(root,"data"));
const songs=[
 {id:"1A",track:1,title:"Exercício de acordes",artist:"Teste",refArtist:"Teste",origKey:"G",rhythm:"B1",bpm:80,rawText:"Tom: G\n[Exercício]\nG       C\nTroca de acordes\nD       G\nPrática de ritmo"},
 {id:"demo-2",track:2,title:"Treino de ritmo",artist:"Teste",refArtist:"Teste",origKey:"C",rhythm:"B2",bpm:90,duration:"3:00",rawText:""},
 {id:"demo-3",track:3,title:"Estudo de dedilhado",artist:"Teste",refArtist:"Teste",origKey:"D",rhythm:"B3",bpm:100,rawText:""}
];
fs.writeFileSync(path.join(root,"data/songs.json"),JSON.stringify(songs));
fs.writeFileSync(path.join(root,"data/resenha.json"),JSON.stringify({songs}));
const mime={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webmanifest":"application/manifest+json"};
const server=http.createServer((req,res)=>{
 let url=new URL(req.url,"http://127.0.0.1"),name=decodeURIComponent(url.pathname);
 if(name==="/index.html"){res.writeHead(307,{Location:"/"}).end();return;}
 if(name.endsWith("/"))name+="index.html";
 const file=path.resolve(root,"."+name);
 if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404).end();return}res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream"});res.end(data)});
});
const out=path.resolve(process.env.CIFRA_SCREENSHOTS||"test-artifacts");fs.mkdirSync(out,{recursive:true});
async function main(){
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const url="http://127.0.0.1:"+server.address().port+"/";
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
 const errors=[];
 async function newPage(viewport,offlineTest=false){
   const context=await browser.newContext({viewport,deviceScaleFactor:1,serviceWorkers:offlineTest?"allow":"block",reducedMotion:"reduce"});
   await context.route("**/*",route=>route.request().url().startsWith(url)?route.continue():route.abort());
   await context.addInitScript(()=>{
    window.__cifraAudioMeters=[];
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(to,...args){
      const result=connect.call(this,to,...args);
      if(to===this.context.destination && this.context.state!=="closed"){
        const analyser=this.context.createAnalyser();analyser.fftSize=1024;
        connect.call(this,analyser);window.__cifraAudioMeters.push(analyser);
      }return result;
    };
    // Disposable synthetic microphone: harmonic open-string tone, never user's audio.
    if(navigator.mediaDevices){
      navigator.mediaDevices.getUserMedia=async()=>{
        const context=new AudioContext(),dest=context.createMediaStreamDestination(),osc=context.createOscillator(),gain=context.createGain();
        osc.type="triangle";osc.frequency.value=82.4069;gain.gain.value=0;
        osc.connect(gain).connect(dest);osc.start();await context.resume();
        window.__tunerFixture={context,osc,gain};return dest.stream;
      };
    }
    window.__readAudioPeak=()=>Math.max(0,...window.__cifraAudioMeters.filter(a=>a.context.state==="running").map(a=>{const data=new Float32Array(a.fftSize);a.getFloatTimeDomainData(data);return Math.max(...data.map(Math.abs))}));
   });
   const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
   await page.goto(url);await page.waitForFunction(()=>!!window.CifraV5Tools&&!!window.RepertoireManager);
   await page.locator("#manager-home-view").waitFor({state:"visible"});
   return {page,context};
 }
 const loc=(page,selector)=>page.locator(selector);
 const snap=(page,name)=>page.screenshot({path:path.join(out,name+".png"),animations:"disabled"});
 const mobile=await newPage({width:390,height:844});const p=mobile.page;
 await snap(p,"mobile-inicio");
 await loc(p,'#global-nav [data-global-route="tools"]').click();await loc(p,"#v5-tool-grid").waitFor({state:"visible"});assert.equal(await loc(p,".v5-tool-tile").count(),8);await snap(p,"mobile-ferramentas");
 assert.notEqual(await loc(p,'#global-nav [data-global-route="tools"]').evaluate(e=>getComputedStyle(e).backgroundColor),"rgba(0, 0, 0, 0)");
 const open=async id=>{await loc(p,'#v5-tool-grid [data-v5-open="'+id+'"]').click();await loc(p,"#v5-tool-panel").waitFor({state:"visible"})};
 const close=async()=>{await loc(p,"[data-v5-close]").click();await loc(p,"#v5-tool-grid").waitFor({state:"visible"})};
 await open("metronome");await loc(p,'[data-v5-tempo="1"]').click();assert.equal(await loc(p,"#v5-tempo").textContent(),"91");await loc(p,"#v5-meter").selectOption("3");assert.equal(await loc(p,".v5-beat").count(),3);await snap(p,"mobile-metronomo");await loc(p,'[data-v5-play="metronome"]').click();await loc(p,'[data-v5-play="metronome"][aria-pressed="true"]').waitFor();await p.waitForFunction(()=>window.__readAudioPeak()>.03,{},{timeout:5000});await loc(p,'[data-v5-play="metronome"]').click();await close();
 await open("rhythm");const steps=await loc(p,".v5-step").count();await loc(p,"#v5-add-step").click();assert.equal(await loc(p,".v5-step").count(),steps+1);const before=await loc(p,".v5-step").first().textContent();await loc(p,".v5-step").first().click();assert.notEqual(await loc(p,".v5-step").first().textContent(),before);await close();
 await open("chords");assert.equal(await loc(p,"#v5-diagram svg").count(),1);await loc(p,"#v5-quality").selectOption("m7");assert.equal(await loc(p,"#v5-diagram svg").count(),1);await snap(p,"mobile-acordes");await loc(p,"#v5-root").selectOption("4");await loc(p,"#v5-quality").selectOption("m");
 await loc(p,"#v5-hear").click();await p.waitForFunction(()=>window.__readAudioPeak()>.03,{},{timeout:15000});
 assert.equal(await p.evaluate(async()=>{const ctx=new AudioContext();await window.CifraNylon.prepare(ctx);const s=window.CifraNylon.render(ctx,329.6276,5);const result=s.duration>2&&s.getChannelData(0).some(x=>Math.abs(x)>.05);await ctx.close();return result}),true);await close();
 await open("capo");assert.equal(await loc(p,"#v5-capo-results .v5-minicard").count(),8);await close();
 await open("harmony");assert.equal(await loc(p,"#v5-field .v5-minicard").count(),7);assert.equal(await loc(p,"#v5-fretboard .v5-fret").count(),78);await close();
 await open("practice");await loc(p,"#v5-practice-state").selectOption("learning");await loc(p,"#v5-practice-goal").fill("110");await loc(p,"#v5-save-practice").click();assert.equal(await loc(p,"#v5-practice-goal").inputValue(),"110");await close();
 await loc(p,'#v5-tool-grid [data-v5-open="tuner"]').click();await loc(p,"#manager-tuner-view").waitFor({state:"visible"});await loc(p,"#tuner-tuning-open").click();await loc(p,"#v5-tuning-input").fill("D2 A2 D3 G3 B3 E4");await loc(p,"#v5-tuning-save").click();assert.match(await loc(p,"#v5-tuning-status").textContent(),/salva/);await loc(p,"[data-tuner-sheet-close]").first().click();await snap(p,"mobile-afinador");
 assert.deepEqual(await loc(p,".tuner-string-list-left [data-tuner-string]").evaluateAll(es=>es.map(e=>e.dataset.tunerString)),["0","1","2"]);
 assert.deepEqual(await loc(p,".tuner-string-list-right [data-tuner-string]").evaluateAll(es=>es.map(e=>e.dataset.tunerString)),["3","4","5"]);
 await loc(p,"#tuner-tuning-open").click();await loc(p,'[data-tuner-preset="standard"]').click();await loc(p,"[data-tuner-sheet-close]").first().click();
 await loc(p,"#tuner-mic-toggle").click();await p.waitForFunction(()=>!!window.__tunerFixture);await p.waitForTimeout(750);
 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=82.4069;window.__tunerFixture.gain.gain.value=.16});
 await p.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="tuned",{},{timeout:12000});
 assert.match(await loc(p,"#tuner-verdict-text").textContent(),/6ª CORDA AFINADA/);
 assert.equal(await loc(p,'[data-tuner-string="0"]').evaluate(el=>el.classList.contains("was-tuned")),true);
 await snap(p,"mobile-afinada");await p.evaluate(()=>window.__tunerFixture.gain.gain.value=0);await p.waitForTimeout(2100);
 assert.equal(await loc(p,'[data-tuner-string="0"]').evaluate(el=>el.classList.contains("was-tuned")),true);
 await loc(p,"#tuner-reset-checks").click();assert.match(await loc(p,"#tuner-progress").textContent(),/0 de 6/);
 await loc(p,"#tuner-mic-toggle").click();await p.evaluate(()=>window.__tunerFixture.context.close());
 await loc(p,'#global-nav [data-global-route="library"]').click();await loc(p,"#manager-library-view").waitFor({state:"visible"});await loc(p,"#manager-library-search").fill("exercicio");assert.equal(await loc(p,".manager-song-row").count(),1);await loc(p,'[data-library-preview="1A"]').click();await loc(p,".v51-preview-dialog").waitFor({state:"visible"});
 // Import a generated single-note exercise, not music.
 const wav=Buffer.alloc(44+24000*2);wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(24000,24);wav.writeUInt32LE(48000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(wav.length-44,40);for(let i=0;i<24000;i++)wav.writeInt16LE(Math.round(3000*Math.sin(2*Math.PI*220*i/24000)),44+i*2);
 await loc(p,'.v51-preview-dialog input[type="file"]').setInputFiles({name:"exercicio.wav",mimeType:"audio/wav",buffer:wav});await loc(p,".v51-preview-dialog").waitFor({state:"detached"});assert.equal(await p.evaluate(async()=>!!(await RepertoireManager.getAudio("1A"))),true);
 await loc(p,'[data-library-preview="1A"]').click();await loc(p,'[data-library-preview="1A"][aria-pressed="true"]').waitFor();
 await loc(p,'[data-open-song="1A"]').click();await loc(p,"body.manager-stage-active").waitFor();await snap(p,"mobile-palco");
 const bar=await loc(p,".thumb-bar").boundingBox(),nav=await loc(p,"#global-nav").boundingBox();assert(bar&&nav&&bar.y+bar.height<=nav.y,"Touch controls must not overlap floating navigation");
 await loc(p,".stage-more-menu summary").first().click();await loc(p,'[data-stage-action="v5-tuner"]').click();await loc(p,".v5-stage-return").click();await loc(p,"body.manager-stage-active").waitFor();
 await loc(p,'#global-nav [data-global-route="playlists"]').click();await loc(p,"#manager-playlists-view").waitFor({state:"visible"});const playlist=loc(p,"[data-playlist-play]").first();await playlist.click();await loc(p,"body.manager-stage-active").waitFor();await loc(p,".thumb-bar").waitFor({state:"visible"});
 await mobile.context.close();
 const desktop=await newPage({width:1366,height:900});await snap(desktop.page,"desktop-inicio");await loc(desktop.page,'#global-nav [data-global-route="tools"]').click();await snap(desktop.page,"desktop-ferramentas");await desktop.context.close();
 // Service worker test: use only the disposable local fixture, no external accounts.
 const off=await newPage({width:390,height:844},true);
 await off.page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await off.page.waitForFunction(()=>!document.getElementById("cifra-startup"));
 const cacheState=await off.page.evaluate(async()=>{const names=await caches.keys(),cache=await caches.open("cifracheck-shell-v18"),r=await cache.match("/");return {names,root:r?.redirected??null,index:!!(await cache.match("/index.html"))}});assert.equal(cacheState.root,false);assert.equal(cacheState.index,false);await off.page.reload();await off.page.waitForFunction(()=>!!navigator.serviceWorker.controller&&!!window.CifraV5Tools);
 await off.page.evaluate(()=>localStorage.setItem("v52-test-preserve","intacto"));
 await off.context.setOffline(true);await off.page.reload();await off.page.waitForFunction(()=>!!window.CifraV5Tools);
 await loc(off.page,'#global-nav [data-global-route="tools"]').click();assert.equal(await loc(off.page,".v5-tool-tile").count(),8);assert.equal(await off.page.evaluate(()=>localStorage.getItem("v52-test-preserve")),"intacto");
 await off.context.close();
 await browser.close();assert.deepEqual(errors,[]);
 console.log("V5: navegação, ferramentas, persistência de treino, afinador sem microfone, palco e shell offline verificados em Chromium com dados de teste.");
}
main().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{server.close();fs.rmSync(root,{recursive:true,force:true})});
