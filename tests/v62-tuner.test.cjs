const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync, execFileSync } = require("node:child_process");
const root = path.join(__dirname, "../public");
const source = fs.readFileSync(path.join(root,"js/tuner.js"),"utf8");
const detector = {};
vm.createContext(detector);
vm.runInContext(source.split("\n(() => {")[0], detector);

test("V6.2 diferencia microfone aberto, amostras vazias, mudo e contexto interrompido", () => {
  const live = { contextState:"running", trackState:"live", muted:false, enabled:true, elapsed:200 };
  assert.equal(detector.tunerCaptureState(live),"waiting");
  assert.equal(detector.tunerCaptureState({...live,elapsed:1700,clockAge:10,frameAge:20,signalAge:1700}),"no-frames");
  assert.equal(detector.tunerCaptureState({...live,elapsed:3000,clockAge:10,frameAge:20,signalAge:2100,healthySignal:true}),"waiting");
  assert.equal(detector.tunerCaptureState({...live,elapsed:3000,clockAge:10,frameAge:750,signalAge:2100,healthySignal:true}),"no-frames");
  assert.equal(detector.tunerCaptureState({...live,contextState:"interrupted"}),"interrupted");
  assert.equal(detector.tunerCaptureState({...live,elapsed:1300,clockAge:1100}),"interrupted");
  assert.equal(detector.tunerCaptureState({...live,muted:true}),"muted");
  assert.equal(detector.tunerCaptureState({...live,trackState:"ended"}),"error");
  assert.equal(detector.tunerCanRetryConstraints({name:"NotAllowedError"}),false);
  assert.equal(detector.tunerCanRetryConstraints({name:"OverconstrainedError"}),true);
  assert.equal(detector.tunerFrameStats(new Float32Array(128)).db,-Infinity);
});

test("V6.2 condiciona áudio fraco sem perder precisão nas seis cordas", () => {
  const rate=44100,n=detector.tunerWindowSize(rate);
  let seed=362;
  const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1};
  for (const target of [82.4069,110,146.832,196,246.942,329.628]) {
    for (const offset of [-23,0,23]) {
      const f=target*2**(offset/1200);
      const frame=Float32Array.from({length:n},(_,i)=>.0018*Math.exp(-4*i/rate) * (Math.sin(2*Math.PI*f*i/rate)+.5*Math.sin(4*Math.PI*f*i/rate))+.00015*noise()+.001);
      const out=new Float32Array(n);
      detector.tunerConditionFrame(frame,rate,out,37,2200);
      const result=detector.mpmFrequency(out,rate,.91,.78);
      assert.ok(result,`Sem leitura ${f} Hz`);
      assert.ok(Math.abs(1200*Math.log2(result.frequency/f))<4,`Nota ${f}, erro ${1200*Math.log2(result.frequency/f)}c`);
    }
  }
});

// Full script simulation with a real sample-filled AnalyserNode API stub.
// API stubs let us deterministically exercise mute, permissions, zero samples,
// context interruption, fresh restart and UI states without hardware.
function mountTuner({permission="allow", manual=true, suspended=false}={}) {
  let now=1000, serial=1, intervalId=0, requested=0, track=null, current=null;
  let tone=null, amplitude=0, frozenClock=false, refAllowed=true;
  const intervals=new Map(), events={};
  class Events {
    constructor(){this.handlers={};}
    addEventListener(name,fn){(this.handlers[name]||=[]).push(fn);}
    emit(name){for(const cb of this.handlers[name]||[])cb({type:name,target:this});}
  }
  class Element extends Events {
    constructor(){super();this.style={setProperty:(k,v)=>{this.style[k]=v;}};this.dataset={};this.attrs={};this.classes=new Set();
      this.classList={add:(...v)=>v.forEach(x=>this.classes.add(x)),remove:(...v)=>v.forEach(x=>this.classes.delete(x)),
        contains:v=>this.classes.has(v),toggle:(v,b)=>{const x=b===undefined?!this.classes.has(v):!!b;if(x)this.classes.add(v);else this.classes.delete(v);return x;}};
      this.textContent="";this.value="";this.hidden=false;this.isConnected=true;this.children={};
    }
    querySelector(sel){ if(sel===".tuner-instrument-area"||sel==="#tuner-headstock")return null;return this.children[sel] ??=new Element();}
    querySelectorAll(){return [];}
    setAttribute(k,v){this.attrs[k]=String(v);}
    getAttribute(k){return this.attrs[k]??"";}
    removeAttribute(k){delete this.attrs[k];}
    getBoundingClientRect(){return {width:0,height:0};}
    closest(){return null;}
    focus(){}
    click(){this.emit("click")}
  }
  const elements=new Map(), get=id=>{if(!elements.has(id))elements.set(id,new Element());return elements.get(id);};
  const rootEl=get("manager-tuner-view"),meter=rootEl.querySelector(".tuner-meter-panel");
  const buttons=Array.from({length:6},(_,i)=>{const el=new Element();el.dataset.tunerString=String(i);return el;});
  rootEl.querySelectorAll=sel=>sel==="[data-tuner-string]"?buttons:[];
  const document={getElementById:get,querySelectorAll:()=>[],hidden:false,addEventListener:(name,fn)=>{events[name]=fn;}};
  function node(){return {connect(){},disconnect(){}}}
  class AudioContext extends Events {
    constructor(){super();this.state=suspended?"suspended":"running";this.sampleRate=48000;this.baseTime=now;this.destination=node();this.id=serial++;current=this;}
    get currentTime(){return frozenClock?0:(now-this.baseTime)/1000;}
    resume(){if(!suspended){this.state="running";}return Promise.resolve();}
    close(){this.state="closed";return Promise.resolve();}
    createMediaStreamSource(){return node();}
    createGain(){return {...node(),gain:{value:1}};}
    createAnalyser(){return {...node(),fftSize:8192,smoothingTimeConstant:0,
      getFloatTimeDomainData(array){ for(let i=0;i<array.length;i++)array[i]=tone && !track?.muted?amplitude*Math.sin(2*Math.PI*tone*(i/48000+now/1000)):0; },
      getByteTimeDomainData(array){array.fill(128);}
    };}
  }
  const navigator={mediaDevices:{getUserMedia:async()=>{requested++;if(permission==="deny"){const e=new Error("Denied");e.name="NotAllowedError";throw e;}
    track=new Events();track.readyState="live";track.enabled=true;track.muted=false;track.stop=()=>{track.readyState="ended";};
    return {getTracks:()=>[track],getAudioTracks:()=>[track]};}}};
  const window={AudioContext,navigator,setTimeout,clearTimeout,addEventListener:(name,fn)=>events[name]=fn,
    setInterval:(fn)=>{const id=++intervalId;intervals.set(id,fn);return id;},clearInterval:id=>intervals.delete(id)};
  const ctx={window,document,navigator,performance:{now:()=>now},location:{href:"http://local.test/",protocol:"http:"},URL,
    console:{warn(){},error(){}},localStorage:{getItem:()=>JSON.stringify({autoEnabled:!manual,selectedString:0}),setItem(){}},
    requestAnimationFrame:()=>1,cancelAnimationFrame(){},MutationObserver:class {observe(){}},setTimeout,clearTimeout};
  vm.createContext(ctx);vm.runInContext(source,ctx);
  const tick=(ms=24)=>{now+=ms;for(const cb of [...intervals.values()])cb();};
  const wait=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  return { get,meter,buttons,async open(){get("tuner-mic-toggle").click();await wait();},
    async restart(){get("tuner-restart-mic").click();await wait();},
    stop(){window.GuitarTuner.stop();},
    setPermission:x=>permission=x,get requests(){return requested;},get context(){return current;},get track(){return track;},
    setTone(f,g){tone=f;amplitude=g;},setFreeze(v){frozenClock=v;},
    setSuspended(v){suspended=v;if(current){current.state=v?"interrupted":"running";current.emit("statechange");}},
    ticks(n,ms=24){for(let i=0;i<n;i++)tick(ms);},
    setMuted(v){track.muted=v;track.emit(v?"mute":"unmute");},
    state:()=>meter.dataset.captureState,verdict:()=>get("tuner-verdict").dataset.kind,
    actual:()=>get("tuner-frequency").textContent};
}

test("V6.2 UI: captura ligada sem sinal, frequência alvo, outra corda, aguda fraca e restart", async()=>{
  const app=mountTuner();
  await app.open();
  assert.equal(app.state(),"waiting");
  assert.equal(app.get("tuner-mic-toggle").querySelector("span").textContent,"Ouvindo · Pausar");
  assert.equal(app.get("tuner-target-note").textContent,"E2");
  assert.equal(app.get("tuner-target-frequency").textContent,"82.4 Hz");
  assert.notEqual(app.get("tuner-verdict-text").textContent,"Ative o microfone");
  app.ticks(80);
  assert.equal(app.state(),"no-frames");
  assert.equal(app.get("tuner-restart-mic").hidden,false);
  assert.notEqual(app.verdict(),"tuned");
  app.setTone(110,.005);app.ticks(16);
  assert.equal(app.state(),"wrong-note");
  assert.equal(app.verdict(),"wrong-note");
  assert.equal(app.get("tuner-target-note").textContent,"E2");
  assert.match(app.actual(),/^110\.0 Hz$/);
  assert.equal(app.get("tuner-cents").textContent,"--");
  assert.equal(app.buttons[0].classList.contains("was-tuned"),false);
  app.buttons[5].click();
  app.setTone(329.6276*2**(-23/1200),.0012);app.ticks(16);
  assert.equal(app.verdict(),"flat");
  app.setTone(329.6276,.0012);app.ticks(25);
  assert.equal(app.verdict(),"tuned");
  assert.equal(app.buttons[5].classList.contains("was-tuned"),true);
  app.setTone(null,0);app.ticks(100);
  assert.equal(app.state(),"waiting");
  assert.equal(app.get("tuner-restart-mic").hidden,true);
  app.setTone(329.6276,.0012);app.ticks(25);
  assert.equal(app.verdict(),"tuned");
  const firstContext=app.context.id,firstTrack=app.track;
  app.setTone(null,0);
  await app.restart();
  assert.notEqual(app.context.id,firstContext);
  assert.equal(firstTrack.readyState,"ended");
  assert.equal(app.state(),"waiting");
  app.stop();
  assert.equal(app.state(),"idle");
});

test("V6.2 UI: permissão negada não dispara novo prompt; reinício, mute e interrupção",async()=>{
  const app=mountTuner({permission:"deny"});
  await app.open();
  assert.equal(app.state(),"error");
  assert.equal(app.requests,1);
  assert.match(app.get("tuner-capture-status").textContent,/Permissão.*negada/);
  assert.equal(app.get("tuner-restart-mic").hidden,false);
  app.setPermission("allow");
  await app.restart();
  assert.equal(app.requests,2);
  assert.equal(app.state(),"waiting");
  app.setMuted(true);assert.equal(app.state(),"muted");
  assert.equal(app.get("tuner-restart-mic").hidden,false);
  app.setMuted(false);app.setTone(82.4069,.005);app.ticks(25);
  assert.equal(app.verdict(),"tuned");assert.equal(app.state(),"signal");
  app.setSuspended(true);assert.equal(app.state(),"interrupted");
  assert.notEqual(app.verdict(),"tuned");
  app.setSuspended(false);app.ticks(25);
  assert.equal(app.state(),"signal");
  app.stop();
});

const ffmpeg = spawnSync("ffmpeg",["-version"],{stdio:"ignore"}).status === 0;
test("V6.2 filtragem da rota direta em amostras reais de nylon CC0", {skip:!ffmpeg},()=>{
  const manifest=JSON.parse(fs.readFileSync(path.join(root,"sounds/nylon/manifest.json")));
  const rate=48000, n=detector.tunerWindowSize(rate), targets=[82.4069,110,146.832,196,246.942,329.628];
  for(let index=0;index<6;index++){
    const bytes=execFileSync("ffmpeg",["-v","error","-i",path.join(root,"sounds/nylon",`string-${index}.mp3`),"-t","0.95","-ac","1","-ar",String(rate),"-f","f32le","pipe:1"]);
    const sample=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    const ratio=targets[index]/manifest.notes.find(x=>x.i===index&&x.fret===0).frequency;
    const offsets=[.25,.35,.45,.55,.65,.75], errors=[];
    for(const t of offsets){
      const frame=Float32Array.from({length:n},(_,k)=>{const pos=(t*rate+k)*ratio,i=Math.floor(pos),d=pos-i;return .009*(sample[i]*(1-d)+sample[i+1]*d);});
      const conditioned=detector.tunerConditionFrame(frame,rate,new Float32Array(n),37,2200);
      const read=detector.mpmFrequency(conditioned,rate,.91,.78);
      assert.ok(read,`Corda ${6-index} a ${t}s sem leitura`);
      errors.push(1200*Math.log2(read.frequency/targets[index]));
    }
    errors.sort((a,b)=>a-b);
    assert.ok(Math.abs(errors[3])<(index===3?9:5),`Corda ${6-index}, erro mediano ${errors[3]}c`);
  }
});

test("V6.4 UI: seis alvos em Manual, correções e confirmação separada da leitura atual",async()=>{
  const app=mountTuner();
  await app.open();
  const strings=[["E2",82.4069],["A2",110],["D3",146.8324],["G3",195.9977],["B3",246.9417],["E4",329.6276]];
  for(let i=0;i<strings.length;i++){
    const [note,target]=strings[i];
    app.setTone(null,0); app.ticks(5);
    app.buttons[i].click();
    assert.equal(app.get("tuner-target-note").textContent,note);
    assert.equal(app.get("tuner-target-frequency").textContent,target.toFixed(1)+" Hz");
    assert.notEqual(app.verdict(),"tuned");
    for(const [offset,kind] of [[-23,"flat"],[23,"sharp"],[0,"tuned"]]){
      const measured=target*2**(offset/1200);
      app.setTone(measured,.0011);app.ticks(20);
      assert.equal(app.verdict(),kind,`Corda ${6-i}, ${offset}c`);
      const actualHz=parseFloat(app.actual());
      assert.ok(Math.abs(1200*Math.log2(actualHz/measured))<3);
      assert.ok(Math.abs(parseFloat(app.get("tuner-cents").textContent)-offset)<3);
      if(offset!==0){
        assert.match(app.get("tuner-direction").textContent,offset<0?/Suba.*c/:/Baixe.*c/);
        assert.equal(app.buttons[i].classList.contains("was-tuned"),false);
      }else assert.equal(app.buttons[i].classList.contains("was-tuned"),true);
    }
  }
  assert.match(app.get("tuner-progress").textContent,/Todas as 6/);
  app.setTone(null,0);app.ticks(40);
  assert.equal(app.state(),"waiting");
  assert.notEqual(app.verdict(),"tuned");
  assert.match(app.get("tuner-progress").textContent,/Todas as 6/);
  app.stop();
});

test("V6.4 UI: modo Auto identifica as seis cordas, não mantém verde na troca e revisa desafinação",async()=>{
  const app=mountTuner({manual:false});
  await app.open();
  const strings=[["E2",82.4069],["A2",110],["D3",146.8324],["G3",195.9977],["B3",246.9417],["E4",329.6276]];
  for(let i=0;i<strings.length;i++){
    const [note,target]=strings[i];
    app.setTone(target,.0021); app.ticks(1);
    assert.notEqual(app.verdict(),"tuned","A leitura velha não pode confirmar uma nova corda.");
    app.ticks(20);
    assert.equal(app.get("tuner-target-note").textContent,note);
    assert.equal(app.verdict(),"tuned");
    assert.equal(app.buttons[i].classList.contains("was-tuned"),true);
  }
  app.setTone(329.6276*2**(27/1200),.0021);app.ticks(20);
  assert.equal(app.verdict(),"sharp");assert.equal(app.buttons[5].classList.contains("was-tuned"),false);
  // Mute clears current indication without deleting previous confirmed strings.
  app.setMuted(true);assert.equal(app.state(),"muted");assert.notEqual(app.verdict(),"tuned");
  assert.equal(app.buttons[0].classList.contains("was-tuned"),true);
  app.stop();
});
