const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.join(__dirname,"../public");
test("Banco de nylon: seis cordas, sete gravações por corda e afinação calibrada",()=>{
 const m=JSON.parse(fs.readFileSync(path.join(root,"sounds/nylon/manifest.json")));
 assert.equal(m.notes.length,42);
 for(let i=0;i<6;i++){const notes=m.notes.filter(n=>n.i===i);assert.deepEqual(notes.map(n=>n.fret),[0,2,4,6,8,10,12]);assert.ok(fs.statSync(path.join(root,"sounds/nylon/string-"+i+".mp3")).size>10000);for(const n of notes)assert.ok(Math.abs(1200*Math.log2(n.frequency/(440*2**((n.midi-69)/12))))<40)}
});
test("Detector MPM reconhece cordas com harmônicos e rejeita ruído aperiódico",()=>{
 const src=fs.readFileSync(path.join(root,"js/tuner.js"),"utf8").split("\n(() => {")[0];const sandbox={};vm.createContext(sandbox);vm.runInContext(src,sandbox);
 let seed=1234;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1};
 const size=6144,rate=48000;
 for(const f of [82.4069,110,146.832,196,246.942,329.628]){
  const samples=Float32Array.from({length:size},(_,i)=>.1*(Math.sin(2*Math.PI*f*i/rate)+.35*Math.sin(4*Math.PI*f*i/rate)+.14*Math.sin(6*Math.PI*f*i/rate))+.005*rand());
  const reading=sandbox.mpmFrequency(samples,rate,.91,.87,[]);assert.ok(reading,f+" Hz");assert.ok(Math.abs(1200*Math.log2(reading.frequency/f))<4,JSON.stringify(reading));
 }
 const noise=Float32Array.from({length:size},()=>.1*rand());
 assert.equal(sandbox.mpmFrequency(noise,rate,.91,.87,[]),null);
});
test("Mi maior e Mi menor possuem notas de terça diferentes",()=>{
 const {findVoicings}=require("../public/js/v5-tools");
 const tune=[40,45,50,55,59,64],major=findVoicings(4,"",true)[0],minor=findVoicings(4,"m",true)[0];
 const pitch=s=>new Set(s.frets.flatMap((f,i)=>f<0?[]:[(f+tune[i])%12]));
 assert.ok(pitch(major).has(8)&&!pitch(major).has(7));
 assert.ok(pitch(minor).has(7)&&!pitch(minor).has(8));
});
