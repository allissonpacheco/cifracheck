const test=require('node:test');
const assert=require('node:assert/strict');
const r=require('../public/js/rhythm-patterns.js');
test('all four generic exercises are single complete measures and share the exact printed grid',()=>{
  for(const p of Object.values(r.presets)){
    const meter=r.meterSpec(p.meter);
    assert.equal(p.steps.length,meter.beats*p.sub);
    assert.deepEqual(r.legacy[p.code].arrows.map(a=>a.sym),p.steps);
    assert.deepEqual(r.legacy[p.code].count.split(" "),p.steps.map((_,i)=>r.slotLabel(i,p.sub)));
    const slots=r.slots(p.steps,p.sub,120);
    assert.equal(slots.filter(s=>s.accent).length,1);
    assert.equal(slots.filter(s=>s.onBeat).length,meter.beats);
    assert.equal(slots.at(-1).sec+slots.at(-1).stepSeconds,meter.beats*.5);
    assert.match(r.legacy[p.code].desc,/não é a batida da gravação/i);
  }
  assert(r.presets.B4.steps.includes("×"));
  assert.equal(r.presets.B2.meter,3);
  assert.notDeepEqual(r.presets.B1.steps,r.presets.B3.steps);
});
test('6/8 has two dotted quarter pulses, six eighths and twelve sixteenths; 7/4 stays complete',()=>{
  for(const meter of [2,3,4,5,6,7]){
    const spec=r.meterSpec(meter);
    for(const sub of spec.subdivisions){
      const plan=r.metronomePlan(meter,sub,60);
      assert.equal(plan.slots.length,spec.beats*sub);
      assert.equal(plan.slots.filter(x=>x.onBeat).length,spec.beats);
      assert(Math.abs(plan.slots.at(-1).sec+plan.stepSeconds-spec.beats)<1e-7);
      assert.equal(plan.slots.filter(x=>x.accent).length,1);
    }
  }
  assert.equal(r.metronomePlan(6,1,60).slots.length,2);
  assert.equal(r.metronomePlan(6,3,60).slots.length,6);
  assert.equal(r.metronomePlan(6,6,60).slots.length,12);
  assert.equal(r.metronomePlan(7,4,60).slots.length,28);
});
test('nylon gesture order, hand direction, timing and accents',()=>{
  const notes=[40,47,52,55,59,64].map((midi,stringIndex)=>({midi,stringIndex}));
  const down=r.strumPlan(notes,"↓",.08,false),up=r.strumPlan(notes,"↑",.08,false),muted=r.strumPlan(notes,"×",.08,false);
  assert.deepEqual(down.map(x=>x.stringIndex),[0,1,2,3,4,5]);
  assert.deepEqual(up.map(x=>x.stringIndex),[5,4,3,2,1]);
  assert(up[0].gain<down[0].gain);
  assert(r.strumPlan(notes,"↓",.08,true)[0].gain>down[0].gain);
  assert(muted.every(n=>n.muted));
  assert.equal(r.strumPlan(notes,"·").length,0);
  assert(down.at(-1).offset<=.08*.36+1e-8);
  assert.deepEqual(r.normalizeGrid(["↓","X","weird","·"]),["↓","×","·","·"]);
});
test('a muted stroke uses real string samples and damps previous ringing; pause does not reattack',()=>{
  const calls=[];
  function param(){return {value:0,setValueAtTime:(...a)=>calls.push(["set",...a]),linearRampToValueAtTime:(...a)=>calls.push(["linear",...a]),exponentialRampToValueAtTime:(...a)=>calls.push(["exp",...a]),cancelScheduledValues:(...a)=>calls.push(["cancel",...a])}}
  function node(){return {connect(){},disconnect(){},addEventListener(){}}}
  const ctx={currentTime:0,createBufferSource(){return {...node(),start:t=>calls.push(["start",t]),stop:t=>calls.push(["stop",t])}},createGain(){return {...node(),gain:param()}},createBiquadFilter(){return {...node(),frequency:{value:0},Q:{value:0}}}};
  const bank={render(ctx,f,index){calls.push(["sample",f,index]);return {duration:3}}};
  const ringing=new Map(),voices=[40,47,52,55,59,64].map((midi,stringIndex)=>({midi,stringIndex}));
  const down=r.scheduleBrush(ctx,node(),bank,ringing,voices,"↓",.1,.5,true,.7);
  assert.equal(down.length,6);assert.equal(ringing.size,6);
  assert.equal(calls.filter(c=>c[0]==="sample").length,6);
  assert.equal(r.scheduleBrush(ctx,node(),bank,ringing,voices,"·",.35,.5,false,.7).length,0);
  const next=r.scheduleBrush(ctx,node(),bank,ringing,voices,"×",.6,.5,false,.7);
  assert.equal(next.length,4);
  assert.equal(calls.filter(c=>c[0]==="sample").length,10);
  assert(calls.filter(c=>c[0]==="cancel").length>=6);
  assert(next.every(n=>n.end-n.start<=.0750001));
});
