/* Generic guitar exercises, not transcriptions or descriptions of any recorded song.
 * One source of truth for the practice tool, stage and printed rhythm diagrams.
 * BPM counts quarter-note pulses in simple meters; dotted-quarter pulses in 6/8. */
(function(root){
  "use strict";
  const symbols=["↓","↑","×","·"];
  const names={"↓":"descida","↑":"subida","×":"abafada","·":"pausa"};
  const presets=Object.freeze({
    B1:Object.freeze({code:"B1",name:"4/4 · levada alternada",meter:4,sub:2,steps:Object.freeze(["↓","·","↓","↑","·","↑","↓","↑"])}),
    B2:Object.freeze({code:"B2",name:"3/4 · pulso ternário",meter:3,sub:2,steps:Object.freeze(["↓","·","↓","↑","↓","↑"])}),
    B3:Object.freeze({code:"B3",name:"4/4 · colcheias contínuas",meter:4,sub:2,steps:Object.freeze(["↓","↑","↓","↑","↓","↑","↓","↑"])}),
    B4:Object.freeze({code:"B4",name:"4/4 · acento abafado",meter:4,sub:2,steps:Object.freeze(["↓","↑","×","↑","↓","↑","×","↑"])})
  });
  function meterSpec(value){
    const meter=[2,3,4,5,6,7].includes(Number(value)) ? Number(value) : 4;
    return meter===6 ? {meter,beats:2,label:"6/8",compound:true,subdivisions:[1,3,6]} :
      {meter,beats:meter,label:meter+"/4",compound:false,subdivisions:[1,2,3,4]};
  }
  function subdivisionLabel(sub,compound=false){
    if(compound)return ({1:"Pulso pontuado",3:"Colcheias (3 por pulso)",6:"Semicolcheias (6 por pulso)"})[sub];
    return ({1:"Pulso",2:"Colcheias",3:"Tercinas",4:"Semicolcheias"})[sub];
  }
  function slotLabel(index,sub){
    const beat=1+Math.floor(index/sub),within=index%sub;
    if(within===0)return String(beat);
    if(sub===2)return "e";
    if(sub===3)return ["","la","li"][within];
    if(sub===4)return ["","i","e","a"][within];
    return ["","i","la","i","li","i"][within]||"·";
  }
  function normalizeGrid(value,fallback=presets.B1.steps){
    if(!Array.isArray(value)||value.length<2||value.length>32)return fallback.slice();
    return value.map(s=>s==="X"?"×":symbols.includes(s)?s:"·");
  }
  function get(code){return presets[code]||presets.B1;}
  function slots(steps,sub,bpm){
    const grid=normalizeGrid(steps),division=Math.max(1,Number(sub)||1),stepSeconds=60/Math.max(30,Math.min(300,Number(bpm)||90))/division;
    return grid.map((symbol,index)=>({symbol,index,label:slotLabel(index,division),beat:Math.floor(index/division),onBeat:index%division===0,accent:index===0,position:index/division,sec:index*stepSeconds,stepSeconds}));
  }
  function metronomePlan(meter,sub,bpm){
    const spec=meterSpec(meter);
    const division=spec.subdivisions.includes(Number(sub))?Number(sub):1;
    const steps=Array(spec.beats*division).fill("·");
    return {...spec,sub:division,stepSeconds:60/Math.max(30,Math.min(300,Number(bpm)||90))/division,slots:slots(steps,division,bpm)};
  }
  const legacy=Object.freeze(Object.fromEntries(Object.values(presets).map(p=>[p.code,Object.freeze({
    code:p.code,name:p.name,short:p.steps.join(" "),count:p.steps.map((_,i)=>slotLabel(i,p.sub)).join(" "),arrows:p.steps.map((sym,i)=>({sym,cls:sym==="↓"?"dn":sym==="↑"?"up":sym==="×"?"mt":"rest",lbl:slotLabel(i,p.sub)})),
    desc:"Exercício genérico, não é a batida da gravação. "+meterSpec(p.meter).label+" em colcheias; ↓ descida, ↑ subida, × abafada, · pausa sem atacar as cordas."
  })])));
  // A real strumming gesture: full downward sweep, upper strings on the return,
  // shorter spacing at faster tempos, no new attack on a rest.
  function strumPlan(notes,direction,stepSeconds=.5,accent=false){
    if(!symbols.includes(direction)||direction==="·"||!Array.isArray(notes))return [];
    const sorted=notes.filter(n=>Number.isFinite(n.midi)&&Number.isInteger(n.stringIndex)).slice().sort((a,b)=>a.stringIndex-b.stringIndex);
    const ordered=direction==="↑"?sorted.slice(-Math.min(sorted.length,Math.max(3,Math.ceil(sorted.length*.7)))).reverse():direction==="×"?sorted.slice(-Math.min(4,sorted.length)):sorted;
    const step=Math.max(.03,Number(stepSeconds)||.5);
    const spacing=Math.min(direction==="↓"?.014:direction==="↑"?.011:.006,step*.36/Math.max(1,ordered.length-1));
    const level=(accent?1.14:1)*(direction==="↑"?.74:direction==="×"?.75:1);
    return ordered.map((note,index)=>({...note,offset:index*spacing,gain:level*(1-index*.045),muted:direction==="×"}));
  }
  // Play isolated, licensed nylon string samples. A new stroke damps any
  // previous vibration of that string; × damps all ringing strings first.
  function scheduleBrush(context,output,bank,ringing,notes,direction,time,stepSeconds,accent,volume,track){
    if(direction==="·"||volume<=0)return [];
    const plan=strumPlan(notes,direction,stepSeconds,accent);
    function damp(key,when){
      const previous=ringing.get(key);
      if(!previous||when>=previous.end)return;
      const at=Math.max(context.currentTime,when,previous.start);
      try{
        const g=previous.envelope.gain;
        g.cancelScheduledValues(at);
        const level=at<=previous.attack?Math.max(.0001,previous.level*(at-previous.start)/Math.max(.001,previous.attack-previous.start)):at<=previous.tail?previous.level:previous.level*Math.pow(.0001/previous.level,(at-previous.tail)/Math.max(.001,previous.end-previous.tail));
        g.setValueAtTime(Math.max(.0001,level),at);
        g.exponentialRampToValueAtTime(.0001,at+.012);
        previous.source.stop(at+.014);
      }catch(_){}
      ringing.delete(key);
    }
    if(direction==="×")for(const key of ringing.keys())damp(key,time);
    const scheduled=[];
    for(const note of plan){
      const start=time+note.offset;
      damp(note.stringIndex,start);
      const source=context.createBufferSource(), envelope=context.createGain();
      const frequency=440*2**((note.midi-69)/12);
      const buffer=bank.render(context,frequency,note.stringIndex);
      const duration=Math.max(.025,Math.min(buffer.duration,note.muted?.075:Math.max(.85,Math.min(2.65,stepSeconds*3))));
      const end=start+duration;
      const level=Math.max(.001,.24*volume*note.gain);
      const attack=Math.min(note.muted?.003:.004,duration*.15);
      const tail=Math.max(start+attack,end-Math.min(.04,duration*.45));
      source.buffer=buffer;
      envelope.gain.setValueAtTime(.0001,start);
      envelope.gain.linearRampToValueAtTime(level,start+attack);
      envelope.gain.setValueAtTime(level,tail);
      envelope.gain.exponentialRampToValueAtTime(.0001,end);
      source.connect(envelope);
      const nodes=[source,envelope];
      if(note.muted){
        const filter=context.createBiquadFilter();filter.type="lowpass";filter.frequency.value=950;filter.Q.value=.7;
        envelope.connect(filter);filter.connect(output);nodes.push(filter);
      }else envelope.connect(output);
      const record={source,envelope,start,end,level,attack:start+attack,tail};
      ringing.set(note.stringIndex,record);
      source.addEventListener("ended",()=>{if(ringing.get(note.stringIndex)===record)ringing.delete(note.stringIndex)},{once:true});
      source.start(start);source.stop(end+.002);track?.(source,nodes);scheduled.push(record);
    }
    return scheduled;
  }
  const api={symbols,names,presets,legacy,get,normalizeGrid,meterSpec,subdivisionLabel,slotLabel,slots,metronomePlan,strumPlan,scheduleBrush};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else root.CifraRhythm=api;
})(typeof window!=="undefined"?window:globalThis);
