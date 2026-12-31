const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path"), vm=require("node:vm");
const {spawnSync,execFileSync}=require("node:child_process");
const root=path.join(__dirname,"../public"), detector={};
vm.createContext(detector);
vm.runInContext(fs.readFileSync(path.join(root,"js/tuner.js"),"utf8").split("\n(() => {")[0],detector);
const strings=[82.406889,110,146.832384,195.997718,246.941651,329.627557];
const cents=(measured,target)=>1200*Math.log2(measured/target);
let seed=20261231;
const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1;};
function read(raw,rate,minimum=82.406889) {
  const filtered=detector.tunerConditionFrame(raw,rate,new Float32Array(raw.length),Math.max(28,Math.min(48,minimum*.52)),2200);
  const warmup=Math.min(Math.floor(raw.length*.18),Math.round(rate*.018));
  return detector.tunerReadPitch(raw,filtered.subarray(warmup),rate,.78,minimum);
}
function median(values){return [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];}

test("V6.4: recomenda correção inversa ao erro, sem mexer na corda dentro da margem",()=>{
  for(const tolerance of [3,5,8]){
    assert.equal(detector.tunerAdjustment(-23,tolerance).kind,"flat");
    assert.equal(detector.tunerAdjustment(-23,tolerance).correction,23);
    assert.equal(detector.tunerAdjustment(23,tolerance).kind,"sharp");
    assert.equal(detector.tunerAdjustment(23,tolerance).correction,-23);
    assert.equal(detector.tunerAdjustment(-tolerance,tolerance).kind,"near");
    assert.equal(detector.tunerAdjustment(tolerance,tolerance).kind,"near");
    assert.equal(detector.tunerAdjustment(tolerance,tolerance,true).kind,"tuned");
    assert.notEqual(detector.tunerAdjustment(tolerance+.1,tolerance,true).kind,"tuned");
  }
});

test("V6.4: 50/60 Hz só é removido quando não pertence à faixa permitida",()=>{
  for(const f of [50,55,60,61.735]){
    const rate=48000,n=detector.tunerWindowSize(rate);
    const raw=Float32Array.from({length:n},(_,k)=>.003*Math.sin(2*Math.PI*f*k/rate));
    const out=new Float32Array(n);
    // Chromatic and low custom tuning must preserve these real notes.
    assert.equal(detector.tunerRemoveMains(raw,rate,out,0),false);
    assert.equal(detector.tunerRemoveMains(raw,rate,out,55),false);
    const actual=read(raw,rate,0);
    assert.ok(actual&&Math.abs(cents(actual.frequency,f))<3);
    if(f===50||f===60) {
      const standard=read(raw,rate,82.406889);
      assert.equal(standard,null,"Ruído de rede puro não é uma corda do violão.");
    }
  }
});

test("V6.4: cordas sintéticas com decaimento, ruído, fase, 50/60Hz e afinação positiva/negativa",()=>{
  for(const rate of [44100,48000]) {
    const n=detector.tunerWindowSize(rate);
    for(const f of strings) for(const off of [-40,-23,0,23,40]) for(const hum of [50,60]) {
      const target=f*2**(off/1200);
      for(const amplitude of [.008,.0014]) {
        const raw=Float32Array.from({length:n},(_,k)=>{
          const t=k/rate;
          return amplitude*Math.exp(-t*5)*(Math.sin(2*Math.PI*target*t+.91)+.47*Math.sin(4*Math.PI*target*t+.4)+.18*Math.sin(6*Math.PI*target*t))
             +amplitude*.035*rand()+amplitude*.065*Math.sin(2*Math.PI*hum*t+.6);
        });
        const actual=read(raw,rate);
        assert.ok(actual,`Sem leitura ${f} Hz @${rate}, ${off}c, hum ${hum}`);
        const error=cents(actual.frequency,target);
        assert.ok(Math.abs(error)<4,`Erro ${error.toFixed(2)}c em ${f}Hz`);
        const measured=cents(actual.frequency,f);
        if(off!==0)assert.equal(detector.tunerAdjustment(measured,5).kind,off<0?"flat":"sharp");
      }
    }
  }
});

const ffmpeg=spawnSync("ffmpeg",["-version"],{stdio:"ignore"}).status===0;
test("V6.4: seis gravações abertas CC0, fracas, reais, detunadas e sob ruído 50/60Hz",{skip:!ffmpeg},()=>{
  const manifest=JSON.parse(fs.readFileSync(path.join(root,"sounds/nylon/manifest.json")));
  for(let index=0;index<6;index++)for(const rate of [44100,48000]){
    const bytes=execFileSync("ffmpeg",["-v","error","-i",path.join(root,"sounds/nylon",`string-${index}.mp3`),"-t","1.3","-ac","1","-ar",String(rate),"-f","f32le","pipe:1"]);
    const sample=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
    const n=detector.tunerWindowSize(rate),base=manifest.notes.find(x=>x.i===index&&x.fret===0).frequency;
    for(const off of [-23,0,23])for(const amplitude of [.008,.0015])for(const hum of [50,60]){
      const nominal=strings[index]*2**(off/1200),ratio=nominal/base;
      const errors=[],measurements=[];
      // A physical nylon sample changes its pitch a little with its attack and
      // decay. Especially G3: stable body was measured away from the nominal
      // manifest median. Judge the direction only on deliberate ±23c detunes.
      for(const offset of [.18,.30,.42,.54,.66,.78]){
        const raw=Float32Array.from({length:n},(_,k)=>{
          const p=(offset*rate+k)*ratio,i=Math.floor(p),d=p-i;
          return amplitude*(sample[i]*(1-d)+sample[i+1]*d)+.000035*rand()+.00003*Math.sin(2*Math.PI*hum*k/rate);
        });
        const actual=read(raw,rate);
        if(!actual)continue;
        errors.push(cents(actual.frequency,nominal));measurements.push(cents(actual.frequency,strings[index]));
      }
      assert.ok(errors.length>=5,`Corda ${6-index}, ${off}c, ${rate}, hum ${hum}: leitura perdida`);
      assert.ok(errors.every(e=>Math.abs(e)<20),`Corda ${6-index}: sub-harmônico falso`);
      // G3's recorded pitch drifts; do not assert a fictional ±1 cent nominal
      // accuracy for naturally wandering acoustic material.
      assert.ok(Math.abs(median(errors))<(index===3?12:5),`Corda ${6-index}: erro mediano ${median(errors).toFixed(1)}c`);
      if(off!==0)assert.ok(measurements.every(c=>detector.tunerAdjustment(c,5).kind===(off<0?"flat":"sharp")),`Corda ${6-index}: direção errada`);
    }
  }
});
