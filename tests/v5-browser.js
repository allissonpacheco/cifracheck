"use strict";
// Executed with Playwright in CI. Never reads or sends the user's chord catalog.
const {chromium}=require("playwright");
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http"),{execFileSync}=require("node:child_process");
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
const mime={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webmanifest":"application/manifest+json",".webp":"image/webp"};
let servedRoot=root, denyHero=false, legacyRoot=null;
const server=http.createServer((req,res)=>{
 let url=new URL(req.url,"http://127.0.0.1"),name=decodeURIComponent(url.pathname);
 if(name==="/index.html"){res.writeHead(307,{Location:"/"}).end();return;}
 if(denyHero&&["/studio-hero.webp","/tuner-kirei.webp"].includes(name)){res.writeHead(503).end();return;}
 if(name.endsWith("/"))name+="index.html";
 const file=path.resolve(servedRoot,"."+name);
 if(!file.startsWith(servedRoot+path.sep)){res.writeHead(403).end();return}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404).end();return}res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream"});res.end(data)});
});
const out=path.resolve(process.env.CIFRA_SCREENSHOTS||"test-artifacts");fs.mkdirSync(out,{recursive:true});
let browser, lastPage;
async function main(){
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const url="http://127.0.0.1:"+server.address().port+"/";
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]}:{})});
 const errors=[];
 async function newPage(viewport,offlineTest=false,reducedMotion="reduce"){
   const context=await browser.newContext({viewport,deviceScaleFactor:1,serviceWorkers:offlineTest?"allow":"block",reducedMotion});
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
        window.__micGeneration=(window.__micGeneration||0)+1;
        window.__tunerFixture={context,osc,gain,track:dest.stream.getAudioTracks()[0],generation:window.__micGeneration};return dest.stream;
      };
    }
    window.__readAudioPeak=()=>Math.max(0,...window.__cifraAudioMeters.filter(a=>a.context.state==="running").map(a=>{const data=new Float32Array(a.fftSize);a.getFloatTimeDomainData(data);return Math.max(...data.map(Math.abs))}));
   });
   const page=await context.newPage();lastPage=page;page.on("pageerror",e=>errors.push(e.message));
   await page.goto(url);await page.waitForFunction(()=>!!window.CifraV5Tools&&!!window.RepertoireManager);
   await page.locator("#manager-home-view").waitFor({state:"visible"});
   return {page,context};
 }
 const loc=(page,selector)=>page.locator(selector);
 const snap=(page,name)=>page.screenshot({path:path.join(out,name+".png"),animations:"disabled"});
 async function assertTunerLayout(page,strictFit=false){
   await page.waitForFunction(()=>document.querySelector(".tuner-string-option")?.style.top!=="");
   const result=await page.evaluate(()=>{
     const box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
     const qs=s=>document.querySelector(s),b=s=>box(qs(s));
     const buttons=[...document.querySelectorAll(".tuner-string-button")].map(e=>({button:box(e),label:box(e.querySelector("small"))}));
     const note=b(".tuner-note-line"),detail=b(".tuner-readout-detail"),meter=b(".tuner-meter-panel"),progress=b(".tuner-session"),instrument=b(".tuner-instrument-area"),controls=b(".tuner-controls"),nav=b("#global-nav");
     const pegs=[...document.querySelectorAll(".tuner-tuner")].map(box);
     const wood=box(qs("#tuner-headstock>path"));
     return {buttons,note,detail,meter,progress,instrument,controls,nav,pegs,wood,width:innerWidth,scroll:document.documentElement.scrollWidth};
   });
   assert(result.buttons.every(({button:b,label:l})=>b.width>=44&&b.height>=44&&l.top>=b.top&&l.bottom<=b.bottom&&l.left>=b.left&&l.right<=b.right),"String number must be inside its touch button");
   for(let i of [0,1,3,4])assert(result.buttons[i].button.bottom+2<=result.buttons[i+1].button.top,"String buttons must not overlap");
   assert(result.note.right<=result.detail.left+1,"Note and verdict must not overlap");
   assert(result.meter.bottom<=result.controls.top+2&&result.controls.bottom<=result.progress.top+1&&result.progress.bottom<=result.instrument.top+1,"Tuner layout: meter, primary controls, progress and instrument must not overlap");
   assert(result.scroll<=result.width+1,"No horizontal mobile overflow");
   assert(result.controls.bottom<=result.nav.top+2,"Microphone and reference must fit above mobile navigation even on a short phone");
   if(strictFit)assert(result.buttons.every(({button})=>button.bottom<=result.nav.top+2),"All six string buttons must fit above mobile nav on typical iPhones");
   assert(result.wood.width>=(result.width<=360?110:120),"Headstock must fill its available space at mobile sizes");
 }
 const mobile=await newPage({width:390,height:844});const p=mobile.page;
 console.log("QA: Home");
 await snap(p,"mobile-inicio");
 const noHorizontalOverflow=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"No horizontal overflow");
 await noHorizontalOverflow(p);
 assert.equal(await loc(p,"#home-stat-songs").textContent(),"3");
 assert.equal(await loc(p,"#home-stat-favorites").textContent(),"0");
 assert.equal(await loc(p,"#global-nav [data-global-route=home]").getAttribute("aria-current"),"page");
 await loc(p,"#global-nav [data-global-route=settings]").click();
 await loc(p,"#settings-sheet").waitFor({state:"visible"});
 assert.equal(await loc(p,"#global-nav [data-global-route=settings]").getAttribute("aria-expanded"),"true");
 await snap(p,"mobile-ajustes");
 await p.keyboard.press("Escape");
 await loc(p,"#settings-sheet").waitFor({state:"hidden"});
 assert.equal(await loc(p,"#global-nav [data-global-route=home]").getAttribute("aria-current"),"page");
 await loc(p,".global-header-theme").click();assert(await loc(p,"body").evaluate(e=>e.classList.contains("theme-paper")));await snap(p,"mobile-papel");await loc(p,".global-header-theme").click();

 await loc(p,'#global-nav [data-global-route="tools"]').click();await loc(p,"#v5-tool-grid").waitFor({state:"visible"});assert.equal(await loc(p,".v5-tool-tile").count(),8);await snap(p,"mobile-ferramentas");
 assert.notEqual(await loc(p,'#global-nav [data-global-route="tools"]').evaluate(e=>getComputedStyle(e).backgroundColor),"rgba(0, 0, 0, 0)");
 const open=async id=>{await loc(p,'#v5-tool-grid [data-v5-open="'+id+'"]').click();await loc(p,"#v5-tool-panel").waitFor({state:"visible"})};
 const close=async()=>{await loc(p,"[data-v5-close]").click();await loc(p,"#v5-tool-grid").waitFor({state:"visible"})};
 console.log("QA: Ferramentas");
 await open("metronome");await loc(p,'[data-v5-tempo="1"]').click();assert.equal(await loc(p,"#v5-tempo").textContent(),"91");await loc(p,"#v5-meter").selectOption("3");assert.equal(await loc(p,".v5-beat").count(),3);await snap(p,"mobile-metronomo");await loc(p,'[data-v5-play="metronome"]').click();await loc(p,'[data-v5-play="metronome"][aria-pressed="true"]').waitFor();await p.waitForFunction(()=>window.__readAudioPeak()>.03,{},{timeout:5000});await loc(p,'[data-v5-play="metronome"]').click();
 await loc(p,"#v5-meter").selectOption("6");await loc(p,"#v5-sub").selectOption("3");assert.equal(await loc(p,".v5-beat").count(),6);await close();
 await open("rhythm");await loc(p,"#v5-pattern").selectOption("B2");assert.equal(await loc(p,".v5-step").count(),6);await loc(p,"#v5-pattern").selectOption("B4");assert.equal(await loc(p,".v5-step").count(),8);assert.match(await loc(p,".v5-step").allTextContents().then(x=>x.join(" ")),/×/);const steps=await loc(p,".v5-step").count();await loc(p,"#v5-add-step").click();assert.equal(await loc(p,".v5-step").count(),steps+1);const before=await loc(p,".v5-step").first().textContent();await loc(p,".v5-step").first().click();assert.notEqual(await loc(p,".v5-step").first().textContent(),before);await close();
 await open("chords");assert.equal(await loc(p,"#v5-diagram svg").count(),1);await loc(p,"#v5-quality").selectOption("m7");assert.equal(await loc(p,"#v5-diagram svg").count(),1);await snap(p,"mobile-acordes");await loc(p,"#v5-root").selectOption("4");await loc(p,"#v5-quality").selectOption("m");
 await loc(p,"#v5-hear").click();await p.waitForFunction(()=>window.__readAudioPeak()>.03,{},{timeout:15000});
 assert.equal(await p.evaluate(async()=>{const ctx=new AudioContext();await window.CifraNylon.prepare(ctx);const s=window.CifraNylon.render(ctx,329.6276,5);const result=s.duration>2&&s.getChannelData(0).some(x=>Math.abs(x)>.05);await ctx.close();return result}),true);await close();
 await open("capo");assert.equal(await loc(p,"#v5-capo-results .v5-minicard").count(),8);await close();
 await open("harmony");assert.equal(await loc(p,"#v5-field .v5-minicard").count(),7);assert.equal(await loc(p,"#v5-fretboard .v5-fret").count(),78);await close();
 await open("practice");await loc(p,"#v5-practice-state").selectOption("learning");await loc(p,"#v5-practice-goal").fill("110");await loc(p,"#v5-save-practice").click();assert.equal(await loc(p,"#v5-practice-goal").inputValue(),"110");await close();
 console.log("QA: Afinador");
 await loc(p,'#v5-tool-grid [data-v5-open="tuner"]').click();await loc(p,"#manager-tuner-view").waitFor({state:"visible"});await loc(p,"#tuner-tuning-open").click();await loc(p,"#v5-tuning-input").fill("D2 A2 D3 G3 B3 E4");await loc(p,"#v5-tuning-save").click();assert.match(await loc(p,"#v5-tuning-status").textContent(),/salva/);await loc(p,"[data-tuner-sheet-close]").first().click();await assertTunerLayout(p,true);await snap(p,"mobile-afinador");
 assert.deepEqual(await loc(p,".tuner-string-list-left [data-tuner-string]").evaluateAll(es=>es.map(e=>e.dataset.tunerString)),["0","1","2"]);
 assert.deepEqual(await loc(p,".tuner-string-list-right [data-tuner-string]").evaluateAll(es=>es.map(e=>e.dataset.tunerString)),["3","4","5"]);
 await loc(p,"#tuner-tuning-open").click();await loc(p,'[data-tuner-preset="standard"]').click();await loc(p,"[data-tuner-sheet-close]").first().click();
 await loc(p,"#tuner-mic-toggle").click();await p.waitForFunction(()=>!!window.__tunerFixture);await p.waitForTimeout(750);
 assert.doesNotMatch(await loc(p,"#tuner-verdict-text").textContent(),/Ative o microfone/i);
 assert(["waiting","weak","no-frames"].includes(await loc(p,".tuner-meter-panel").getAttribute("data-capture-state")));

 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=82.4069;window.__tunerFixture.gain.gain.value=.16});
 await p.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="tuned",{},{timeout:12000});
 assert.match(await loc(p,"#tuner-verdict-text").textContent(),/6ª CORDA AFINADA/);
 assert.equal(await loc(p,'[data-tuner-string="0"]').evaluate(el=>el.classList.contains("was-tuned")),true);
 await snap(p,"mobile-afinada");
 for(const [i,f] of [[1,110],[2,146.832],[3,196],[4,246.942],[5,329.628]]){
   await p.evaluate(()=>window.__tunerFixture.gain.gain.value=0);await p.waitForTimeout(180);
   await p.evaluate(f=>{window.__tunerFixture.osc.frequency.value=f;window.__tunerFixture.gain.gain.value=.16},f);
   await p.waitForFunction(i=>document.querySelector('[data-tuner-string="'+i+'"]').classList.contains("was-tuned"),i,{timeout:12000});
 }
 assert.match(await loc(p,"#tuner-progress").textContent(),/Todas as 6/);
 await snap(p,"mobile-seis-cordas");await p.evaluate(()=>window.__tunerFixture.gain.gain.value=0);await p.waitForTimeout(2100);
 assert.equal(await loc(p,'[data-tuner-string="0"]').evaluate(el=>el.classList.contains("was-tuned")),true);
 assert.equal(await loc(p,".tuner-meter-panel").getAttribute("data-capture-state"),"waiting");
 assert.equal(await loc(p,"#tuner-restart-mic").isVisible(),false);
 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=329.628;window.__tunerFixture.gain.gain.value=.08});
 await p.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="tuned",{},{timeout:12000});
 await p.evaluate(()=>window.__tunerFixture.gain.gain.value=0);await p.waitForTimeout(300);
 await loc(p,"#tuner-reset-checks").click();assert.match(await loc(p,"#tuner-progress").textContent(),/0 de 6/);
 await loc(p,'[data-tuner-string="5"]').click();
 // A wrong octave must not be mistaken for the selected high E.
 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=164.814;window.__tunerFixture.gain.gain.value=.12;});
 await p.waitForFunction(()=>document.querySelector(".tuner-meter-panel").dataset.captureState==="wrong-note",{},{timeout:12000});
 assert.equal(await loc(p,"#tuner-target-note").textContent(),"E4");
 assert.match(await loc(p,"#tuner-note").textContent(),/E3/);
 assert.equal(await loc(p,'[data-tuner-string="5"]').evaluate(el=>el.classList.contains("was-tuned")),false);
 await p.evaluate(()=>{window.__tunerFixture.gain.gain.value=0;});await p.waitForTimeout(300);
 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=329.628*2**(-23/1200);window.__tunerFixture.gain.gain.value=.07;});
 await p.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="flat",{}, {timeout:12000});
 await p.waitForFunction(()=>parseFloat(document.querySelector(".tuner-meter-panel").style.getPropertyValue("--tuner-angle"))<0,{},{timeout:1600});
 assert.equal(await loc(p,'[data-tuner-string="5"]').evaluate(el=>el.classList.contains("was-tuned")),false);
 await p.evaluate(()=>{window.__tunerFixture.gain.gain.value=0});await p.waitForTimeout(300);
 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=329.628*2**(23/1200);window.__tunerFixture.gain.gain.value=.07;});
 await p.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="sharp",{}, {timeout:12000});
 await p.waitForFunction(()=>parseFloat(document.querySelector(".tuner-meter-panel").style.getPropertyValue("--tuner-angle"))>0,{},{timeout:1600});
 assert.equal(await loc(p,'[data-tuner-string="5"]').evaluate(el=>el.classList.contains("was-tuned")),false);
 await p.evaluate(()=>{window.__tunerFixture.gain.gain.value=0});await p.waitForTimeout(300);
 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=329.628;window.__tunerFixture.gain.gain.value=.07;});
 await p.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="tuned",{}, {timeout:12000});
 assert.match(await loc(p,"#tuner-verdict-text").textContent(),/1ª CORDA AFINADA/);
 // End-to-end manual: every physical peg's target, measured frequency,
 // signed error, correction and confirmation. Use a quiet isolated fixture.
 await loc(p,"#tuner-reset-checks").click();
 for(const [i,note,f] of [[0,"E2",82.4069],[1,"A2",110],[2,"D3",146.832],[3,"G3",195.9977],[4,"B3",246.9417],[5,"E4",329.6276]]) {
   await p.evaluate(()=>{window.__tunerFixture.gain.gain.value=0});
   await loc(p,'[data-tuner-string="'+i+'"]').click();
   assert.equal(await loc(p,"#tuner-target-note").textContent(),note);
   assert.ok(Math.abs(parseFloat(await loc(p,"#tuner-target-frequency").textContent())-f)<.1);
   assert.notEqual(await loc(p,"#tuner-verdict").getAttribute("data-kind"),"tuned");
   for(const [offset,kind] of [[-23,"flat"],[23,"sharp"],[0,"tuned"]]) {
     const wanted=f*2**(offset/1200);
     await p.evaluate(()=>{window.__tunerFixture.gain.gain.value=0});
     await p.waitForTimeout(160);
     await p.evaluate(w=>{window.__tunerFixture.osc.frequency.value=w;window.__tunerFixture.gain.gain.value=.004},wanted);
     await p.waitForFunction(({kind,wanted,offset})=>{
       const actual=parseFloat(document.querySelector("#tuner-frequency").textContent);
       const displayed=parseFloat(document.querySelector("#tuner-cents").textContent);
       return document.querySelector("#tuner-verdict").dataset.kind===kind &&
         Math.abs(1200*Math.log2(actual/wanted))<3 && Math.abs(displayed-offset)<3;
     },{kind,wanted,offset},{timeout:12000});
     assert.equal(await loc(p,"#tuner-target-note").textContent(),note);
     if(offset===0)assert.equal(await loc(p,'[data-tuner-string="'+i+'"]').evaluate(e=>e.classList.contains("was-tuned")),true);
     else {
       assert.equal(await loc(p,'[data-tuner-string="'+i+'"]').evaluate(e=>e.classList.contains("was-tuned")),false);
       assert.match(await loc(p,"#tuner-direction").textContent(),offset<0?/Suba.*c/:/Baixe.*c/);
     }
   }
 }
 assert.match(await loc(p,"#tuner-progress").textContent(),/Todas as 6/);
 await p.evaluate(()=>{window.__tunerFixture.gain.gain.value=0});
 await p.waitForTimeout(900);
 assert.notEqual(await loc(p,"#tuner-verdict").getAttribute("data-kind"),"tuned");
 assert.match(await loc(p,"#tuner-progress").textContent(),/Todas as 6/);
 await loc(p,"#tuner-reset-checks").click();
 await loc(p,"#tuner-next-string").click();assert.equal(await loc(p,"#tuner-auto-toggle").getAttribute("aria-checked"),"false");await loc(p,"#tuner-auto-toggle").click();
 // An ended media track has an explicit recovery state; don't silently keep "Ouvindo".
 await p.evaluate(()=>{const track=window.__tunerFixture.track;track.stop();track.dispatchEvent(new Event("ended"));});
 await p.waitForFunction(()=>["interrupted","error","no-frames"].includes(document.querySelector(".tuner-meter-panel").dataset.captureState),{},{timeout:12000});
 assert(await loc(p,"#tuner-restart-mic").isVisible());
 const oldMic=await p.evaluate(async()=>{const n=window.__tunerFixture.generation;await window.__tunerFixture.context.close();return n;});
 await loc(p,"#tuner-restart-mic").click();
 await p.waitForFunction(n=>window.__tunerFixture.generation>n,oldMic,{timeout:12000});
 await p.evaluate(()=>{window.__tunerFixture.osc.frequency.value=329.628;window.__tunerFixture.gain.gain.value=.10;});
 await p.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="tuned",{},{timeout:12000});
 await loc(p,"#tuner-mic-toggle").click();await p.evaluate(()=>window.__tunerFixture.context.close());

 console.log("QA: Biblioteca");
 await loc(p,'#global-nav [data-global-route="library"]').click();await loc(p,"#manager-library-view").waitFor({state:"visible"});await noHorizontalOverflow(p);await snap(p,"mobile-repertorio");await loc(p,"#manager-library-search").fill("exercicio");assert.equal(await loc(p,".manager-song-row").count(),1);assert.equal(await loc(p,"#library-result-count").textContent(),"1 música");await loc(p,'[data-library-preview="1A"]').click();await loc(p,".v51-preview-dialog").waitFor({state:"visible"});
 // Import a generated single-note exercise, not music.
 const wav=Buffer.alloc(44+24000*2);wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(24000,24);wav.writeUInt32LE(48000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(wav.length-44,40);for(let i=0;i<24000;i++)wav.writeInt16LE(Math.round(3000*Math.sin(2*Math.PI*220*i/24000)),44+i*2);
 // Existing guide must remain separate when importing a song clip.
 await p.evaluate(bytes=>RepertoireManager.putAudio("1A",new Blob([Uint8Array.from(bytes)],{type:"audio/wav"}),"2026-01-01T00:00:00.000Z"),Array.from(wav));
 await loc(p,'[data-preview-audio-input]').setInputFiles({name:"exercicio.wav",mimeType:"audio/wav",buffer:wav});await loc(p,".v51-preview-dialog").waitFor({state:"detached"});
 assert.equal(await p.evaluate(async()=>!!(await CifraRepertoireMedia.getPreview("1A"))),true);
 assert.equal(await p.evaluate(async()=>(await RepertoireManager.getAudio("1A")).updatedAt),"2026-01-01T00:00:00.000Z");
 await loc(p,'[data-library-preview="1A"]').click();await loc(p,'[data-library-preview="1A"][aria-pressed="true"]').waitFor();
 await loc(p,'.manager-song-menu summary').first().click();await loc(p,'[data-preview-manage="1A"]').click();await loc(p,".v51-preview-dialog").waitFor({state:"visible"});
 await loc(p,'[data-preview-cover-input]').setInputFiles({name:"capa-teste.png",mimeType:"image/png",buffer:fs.readFileSync(path.join(root,"icon-192.png"))});await loc(p,".v51-preview-dialog").waitFor({state:"detached"});
 await loc(p,'[data-song-row="1A"] .v6-song-cover.has-cover').waitFor({state:"visible"});
 // Backup preserves clips, covers and the old recording without conflating them.
 const downloadWait=p.waitForEvent("download");await p.evaluate(()=>exportBackup());const backupDownload=await downloadWait;const backupBytes=fs.readFileSync(await backupDownload.path());const backup=JSON.parse(backupBytes.toString());
 assert.equal(backup.audioGuides.filter(x=>x.songId==="1A").length,1);
 assert.deepEqual(backup.localMedia.filter(x=>x.songId==="1A").map(x=>x.kind).sort(),["cover","preview"]);
 await p.evaluate(async()=>{await CifraRepertoireMedia.deletePreview("1A");await CifraRepertoireMedia.deleteCover("1A");});
 await loc(p,"#file-import").setInputFiles({name:"backup-teste.json",mimeType:"application/json",buffer:backupBytes});
 await p.waitForFunction(async()=>!!(await CifraRepertoireMedia.getPreview("1A"))&&!!(await CifraRepertoireMedia.getCover("1A")),{}, {timeout:15000});
 await loc(p,'[data-song-row="1A"] .v6-song-cover.has-cover').waitFor({state:"visible"});
 // Adjust the song's study rhythm and tempo using its normal form.
 await loc(p,'.manager-song-menu summary').first().click();await loc(p,'.manager-song-menu [data-edit-song="1A"]').click();
 await loc(p,"#manager-song-rhythm").selectOption("B2");await loc(p,"#manager-song-bpm").fill("87");
 await loc(p,"#manager-save-song").click();await loc(p,"#manager-library-view").waitFor({state:"visible"});
 assert.equal(await p.evaluate(()=>state.songs.find(s=>s.id==="1A").rhythm),"B2");assert.equal(await p.evaluate(()=>state.songs.find(s=>s.id==="1A").bpm),87);
 assert.deepEqual(await p.evaluate(()=>RepertoireManager.getPlaylists().find(p=>p.id==="sertanejo").songIds),["1A","demo-2","demo-3"]);
 await loc(p,'[data-open-song="1A"]').click();await loc(p,"body.manager-stage-active").waitFor();await snap(p,"mobile-palco");
 await loc(p,'[data-stage-preview="1A"]').click();await loc(p,'[data-stage-preview="1A"][aria-pressed="true"]').waitFor();
 await loc(p,".stage-card .preview-toggle").click();await loc(p,'[data-stage-preview="1A"][aria-pressed="false"]').waitFor();
 await loc(p,".stage-card .preview-toggle.is-running").waitFor();await loc(p,".stage-card .preview-toggle").click();
 const bar=await loc(p,".thumb-bar").boundingBox(),nav=await loc(p,"#global-nav").boundingBox();assert(bar&&nav&&bar.y+bar.height<=nav.y,"Touch controls must not overlap floating navigation");
 await loc(p,".stage-more-menu summary").first().click();await loc(p,'[data-stage-action="v5-tuner"]').click();await loc(p,".v5-stage-return").click();await loc(p,"body.manager-stage-active").waitFor();
 await loc(p,'#global-nav [data-global-route="playlists"]').click();await loc(p,"#manager-playlists-view").waitFor({state:"visible"});await noHorizontalOverflow(p);await snap(p,"mobile-playlists");
 console.log("QA: Palco");
 // Actual stage navigation must update the Home resume card and describe the capo target.
 await p.evaluate(()=>{const first=state.songs.find(s=>s.id==="1A"),second=state.songs.find(s=>s.id==="demo-2");first.capoMode="manual";first.manualCapo=2;second.capoMode="manual";second.manualCapo=5;});
 const playlist=loc(p,"[data-playlist-play]").first();await playlist.click();await loc(p,"body.manager-stage-active").waitFor();await loc(p,".thumb-bar").waitFor({state:"visible"});
 await loc(p,".stage-radar").first().waitFor({state:"visible"});assert.match(await loc(p,".stage-radar").first().textContent(),/Capo na 2ª casa/i);
 await loc(p,"#stage-next").click();assert.match(await loc(p,".stage-radar").first().textContent(),/Mova o capo para a 5ª casa/i);
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem("cifracheck-last-played")).songId),"demo-2");
 await loc(p,"#stage-prev").click();assert.match(await loc(p,".stage-radar").first().textContent(),/Mova o capo para a 2ª casa/i);
 await loc(p,"#stage-next").click();
 await loc(p,'#global-nav [data-global-route="home"]').click();assert.match(await loc(p,"#home-last-title").textContent(),/Treino de ritmo/);
 await loc(p,'[data-home-action="continue"]').first().click();await loc(p,"body.manager-stage-active").waitFor();assert.match(await loc(p,".stage-radar").first().textContent(),/Capo na 5ª casa/i);

 await mobile.context.close();
 for(const [w,h] of [[320,667],[375,812],[430,932]]){
  const small=await newPage({width:w,height:h});await noHorizontalOverflow(small.page);await snap(small.page,"inicio-"+w);
  await loc(small.page,'#global-nav [data-global-route="library"]').click();await noHorizontalOverflow(small.page);await snap(small.page,"repertorio-"+w);
  await loc(small.page,'#global-nav [data-global-route="playlists"]').click();await noHorizontalOverflow(small.page);
  await loc(small.page,'#global-nav [data-global-route="tools"]').click();await noHorizontalOverflow(small.page);await snap(small.page,"ferramentas-"+w);await loc(small.page,'#v5-tool-grid [data-v5-open="tuner"]').click();await loc(small.page,"#manager-tuner-view").waitFor({state:"visible"});await assertTunerLayout(small.page,w>320);await snap(small.page,"afinador-"+w);
  if(w===320){
   await small.page.locator("#app-home-screen").evaluate(el=>{el.scrollTop=el.scrollHeight;});
   const reachable=await small.page.evaluate(()=>[...document.querySelectorAll(".tuner-string-button")].every(el=>{const r=el.getBoundingClientRect(),n=document.querySelector("#global-nav").getBoundingClientRect();return r.top>=0&&r.bottom<=n.top+2;}));
   assert(reachable,"On a short phone all six peg controls remain reachable by scrolling");
  }
  await small.context.close();
 }
 const desktop=await newPage({width:1366,height:900},false,"no-preference");await snap(desktop.page,"desktop-inicio");await loc(desktop.page,'#global-nav [data-global-route="tools"]').click();await snap(desktop.page,"desktop-ferramentas");await desktop.context.close();
 // Service worker test: use only the disposable local fixture, no external accounts.
 const off=await newPage({width:390,height:844},true);
 await off.page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await off.page.waitForFunction(()=>!document.getElementById("cifra-startup"));
 const cacheState=await off.page.evaluate(async()=>{const names=await caches.keys(),cache=await caches.open("cifracheck-shell-v26"),r=await cache.match("/");return {names,root:r?.redirected??null,index:!!(await cache.match("/index.html"))}});assert.equal(cacheState.root,false);assert.equal(cacheState.index,false);assert(await off.page.evaluate(async()=>{const cache=await caches.open("cifracheck-shell-v26");return Boolean(await cache.match("/studio-hero.webp"))&&Boolean(await cache.match("/tuner-kirei.webp"))&&Boolean(await cache.match("/styles/v63-tuner.css"))}));await off.page.reload();await off.page.waitForFunction(()=>!!navigator.serviceWorker.controller&&!!window.CifraV5Tools);
 await off.page.evaluate(()=>localStorage.setItem("v52-test-preserve","intacto"));
 await off.context.setOffline(true);await off.page.reload();await off.page.waitForFunction(()=>!!window.CifraV5Tools);
 await loc(off.page,'#global-nav [data-global-route="tools"]').click();assert.equal(await loc(off.page,".v5-tool-tile").count(),8);assert.equal(await off.page.evaluate(()=>localStorage.getItem("v52-test-preserve")),"intacto");
 await off.context.close();
 console.log("QA: Atualização V6.4.1");
 // Actual previous release upgrade under one disposable browser profile.
 // Git fetch-depth retains V6.4.1. Copy only software assets, NOT its music catalog.
 const baseline="e7915ddcff95cbb09c86a4301b38eba91c04b698";
 let baselineAssets;
 try{
   baselineAssets=execFileSync("git",["ls-tree","-r","--name-only",baseline,"public"],{encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim().split("\n").filter(f=>f&&!f.startsWith("public/data/"));
 }catch(e){if(process.env.CI)throw Error("V6.4.1 baseline unavailable: upgrade regression cannot run");}
 if(baselineAssets?.length){
   legacyRoot=fs.mkdtempSync(path.join(os.tmpdir(),"cifra-check-v641-"));
   fs.cpSync(root,legacyRoot,{recursive:true});
   for(const file of baselineAssets){
     const target=path.join(legacyRoot,file.slice("public/".length));fs.mkdirSync(path.dirname(target),{recursive:true});
     fs.writeFileSync(target,execFileSync("git",["show",baseline+":"+file],{maxBuffer:32*1024*1024}));
   }
   servedRoot=legacyRoot;
   const upgrade=await newPage({width:390,height:844},true);const up=upgrade.page;
   await up.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));await up.reload();
   await up.waitForFunction(()=>!!navigator.serviceWorker.controller&&!document.getElementById("cifra-startup"));
   await snap(up,"mobile-inicio-v641");
   await up.evaluate(async()=>{state.songs[0].favorite=true;saveState();await RepertoireManager.putAudio("1A",new Blob([new Uint8Array([1,2,3,4])],{type:"audio/wav"}),"2026-01-01T00:00:00.000Z");await CifraRepertoireMedia.putPreview("1A",new Blob([new Uint8Array([1,2,3,4,5])],{type:"audio/wav"}),{duration:1,name:"trecho-teste.wav"});});
   await up.waitForTimeout(1100);
   assert.equal(await up.evaluate(()=>state.songs[0].favorite),true);
   await up.evaluate(async()=>{const old=await caches.open("cifracheck-shell-v25");await old.delete("/studio-hero.webp");await old.delete("/tuner-kirei.webp");});
   servedRoot=root;denyHero=true;
   await up.evaluate(async()=>{const registration=await navigator.serviceWorker.ready;await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error("V6.4.2 service worker did not take control")),20000);
      navigator.serviceWorker.addEventListener("controllerchange",()=>{clearTimeout(timeout);resolve()},{once:true});
      registration.update().catch(reject);
   });});
   await up.reload();await loc(up,"#home-stat-favorites").waitFor({state:"visible"});
   await up.waitForFunction(()=>!document.getElementById("cifra-startup"));
   assert.equal(await loc(up,"#home-stat-favorites").textContent(),"1");
   assert.equal(await up.evaluate(async()=>(await RepertoireManager.getAudio("1A")).updatedAt),"2026-01-01T00:00:00.000Z");
   assert.equal(await up.evaluate(async()=>(await CifraRepertoireMedia.getPreview("1A"))?.blob.size),5);
   assert.equal(await up.evaluate(async()=>{const names=await caches.keys();const c=await caches.open("cifracheck-shell-v26");return names.includes("cifracheck-shell-v25")&&!(await c.match("/studio-hero.webp"))&&!(await c.match("/tuner-kirei.webp"))&&!!(await c.match("/styles/v63-tuner.css"))&&!!(await c.match("/js/catalog.js"))&&!!(await c.match("/styles/v64-catalog.css"));}),true);
   await upgrade.context.setOffline(true);await up.reload();
   await up.waitForFunction(()=>!document.getElementById("cifra-startup"));
   assert.equal(await loc(up,"#home-stat-favorites").textContent(),"1");
   await snap(up,"mobile-upgrade-sem-arte");
   await loc(up,'#global-nav [data-global-route="tools"]').click();await loc(up,'[data-v5-open="tuner"]').click();
   await loc(up,"#manager-tuner-view").waitFor({state:"visible"});
   assert(await loc(up,"#tuner-mic-toggle").isVisible(),"Tuner must still render without decorative art, offline");
   await snap(up,"mobile-afinador-offline-sem-arte");await upgrade.context.close();denyHero=false;
 }
 await browser.close();assert.deepEqual(errors,[]);
 console.log("V5: navegação, ferramentas, persistência de treino, afinador sem microfone, palco e shell offline verificados em Chromium com dados de teste.");
}
main().catch(async error=>{
 console.error(error);process.exitCode=1;
 if(lastPage&&!lastPage.isClosed())await lastPage.screenshot({path:path.join(out,"falha.png"),animations:"disabled",timeout:3000}).catch(()=>{});
}).finally(async()=>{
 if(browser)await browser.close().catch(()=>{});
 server.close();fs.rmSync(root,{recursive:true,force:true});if(legacyRoot)fs.rmSync(legacyRoot,{recursive:true,force:true});
});
