"use strict";
// Browser-engine test, not a physical iPhone test. No real catalog or microphone.
const {webkit}=require("playwright");
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),http=require("node:http");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"cifra-tuner-webkit-"));
const src=path.resolve(__dirname,"../public");
fs.cpSync(src,root,{recursive:true,filter:p=>p!==path.join(src,"data")&&!p.startsWith(path.join(src,"data")+path.sep)});
fs.mkdirSync(path.join(root,"data"));
const songs=[{id:"tuner-demo",track:1,title:"Exercício de corda solta",artist:"Teste",origKey:"C",rhythm:"B1",bpm:80,rawText:""}];
fs.writeFileSync(path.join(root,"data/songs.json"),JSON.stringify(songs));
fs.writeFileSync(path.join(root,"data/resenha.json"),JSON.stringify({songs}));
const mime={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webmanifest":"application/manifest+json",".webp":"image/webp",".mp3":"audio/mpeg"};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1"),name=decodeURIComponent(url.pathname);
 if(name==="/index.html"){res.writeHead(307,{Location:"/"}).end();return;}
 const file=path.resolve(root,"."+(name.endsWith("/")?name+"index.html":name));
 if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
 fs.readFile(file,(err,data)=>{if(err){res.writeHead(404).end();return;}res.writeHead(200,{"Content-Type":mime[path.extname(file)]||"application/octet-stream"});res.end(data);});
});
let browser,page,context;
async function main(){
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const url="http://127.0.0.1:"+server.address().port+"/";
 browser=await webkit.launch({headless:true});context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,reducedMotion:"reduce"});
 await context.route("**/*",route=>route.request().url().startsWith(url)?route.continue():route.abort());
 await context.addInitScript(()=>{
   // Exercise analyser capture in a WebKit engine as well as the main Chromium worklet test.
   if(window.AudioWorklet?.prototype?.addModule) {
     try {window.AudioWorklet.prototype.addModule=async()=>{throw Error("Fixture: worklet unavailable");};}catch(_){}
   }
   window.__tunerDeny=true;window.__fixtureGeneration=0;
   // Linux headless WebKit may not implement MediaStreamAudioDestinationNode
   // or allow a *second* AudioContext. Supply a simulated track and create the
   // test oscillator in the actual app AudioContext's native analyser graph.
   // Real browser DSP is exercised; no claim is made about physical capture.
   const AC=window.AudioContext||window.webkitAudioContext;
   const fakeStreams=new WeakSet();
   if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,"getUserMedia",{configurable:true,value:async()=>{
     if(window.__tunerDeny)throw new DOMException("Fixture permission denied","NotAllowedError");
     const track=new EventTarget();track.readyState="live";track.enabled=true;track.muted=false;
     track.stop=()=>{track.readyState="ended"};
     const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};fakeStreams.add(stream);return stream;
   }});
   if(AC){
     const original=AC.prototype.createMediaStreamSource;
     Object.defineProperty(AC.prototype,"createMediaStreamSource",{configurable:true,value:function(stream){
       if(!fakeStreams.has(stream))return original.call(this,stream);
       const oscillator=this.createOscillator(),gain=this.createGain();
       oscillator.type="triangle";oscillator.frequency.value=329.628;gain.gain.value=0;
       oscillator.connect(gain);oscillator.start();
       window.__webkitFixture={source:this,oscillator,gain,generation:++window.__fixtureGeneration};return gain;
     }});
   }
 });
 page=await context.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
 page.on("console",msg=>{if(["warning","error"].includes(msg.type())&&/afinador|capture|Worklet|fixture|microfone/i.test(msg.text()))console.log("WebKit console:",msg.text());});
 await page.goto(url);await page.waitForFunction(()=>!!window.GuitarTuner?.mounted&&!document.getElementById("cifra-startup"));
 await page.locator('#global-nav [data-global-route="tools"]').click();await page.locator('[data-v5-open="tuner"]').click();
 await page.locator("#manager-tuner-view").waitFor({state:"visible"});
 const mic=page.locator("#tuner-mic-toggle"),verdict=page.locator("#tuner-verdict-text"),meter=page.locator(".tuner-meter-panel");
 // Permission denial is a visible recoverable state, not fake listening.
 await mic.click();await page.waitForFunction(()=>document.querySelector(".tuner-meter-panel").dataset.captureState==="error",{},{timeout:12000});
 assert.equal(await mic.evaluate(e=>e.classList.contains("is-listening")),false);
 assert.match(await page.locator("#tuner-capture-status").textContent(),/Permissão.*negada/i);
 await page.evaluate(()=>window.__tunerDeny=false);
 await mic.click();await page.waitForFunction(()=>!!window.__webkitFixture,{},{timeout:15000});
 await page.waitForFunction(()=>document.querySelector("#tuner-mic-toggle").classList.contains("is-listening"));
 await page.waitForFunction(()=>document.querySelector(".tuner-meter-panel").dataset.captureState==="no-frames",{},{timeout:12000});
 assert.doesNotMatch(await verdict.textContent(),/Ative o microfone/i,"An open microphone must not say to activate it");
 assert.equal(await page.locator("#tuner-restart-mic").isVisible(),true);
 assert.equal(await meter.getAttribute("data-capture-state"),"no-frames");
 console.log("WebKit: silent track is diagnosed; restart is available.");
 const previous=await page.evaluate(()=>window.__fixtureGeneration);
 await page.locator("#tuner-restart-mic").click();
 await page.waitForFunction(n=>window.__fixtureGeneration>n,previous,{timeout:15000});
 await page.locator('[data-tuner-string="5"]').click();
 await page.evaluate(()=>window.__webkitFixture.gain.gain.value=.12);
 await page.waitForFunction(()=>document.querySelector("#tuner-verdict").dataset.kind==="tuned",{},{timeout:15000});
 assert.match(await verdict.textContent(),/1ª CORDA AFINADA/);
 assert.equal(await meter.getAttribute("data-capture-state"),"signal");
 await page.screenshot({path:path.resolve("test-artifacts/webkit-afinador.png"),animations:"disabled"});
 await mic.click();assert.equal(await mic.evaluate(e=>e.classList.contains("is-listening")),false);
 await page.evaluate(()=>{const ctx=window.__webkitFixture.source;if(ctx.state!=="closed")return ctx.close();});assert.deepEqual(errors,[]);
 console.log("WebKit: permission refusal, silence/listening distinction, analyser capture, high E and pause passed.");
}
main().catch(async error=>{console.error(error);process.exitCode=1;if(page&&!page.isClosed())await page.screenshot({path:path.resolve("test-artifacts/webkit-falha.png"),animations:"disabled",timeout:3000}).catch(()=>{});}).finally(async()=>{if(browser)await browser.close().catch(()=>{});server.close();fs.rmSync(root,{recursive:true,force:true});});
