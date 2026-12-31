/* V5 tools: generic practice sounds, independent of the repertoire content. */
(() => {
  "use strict";
  const notes = ["C","C#","D","Eb","E","F","F#","G","Ab","A","Bb","B"];
  const tuning = [40,45,50,55,59,64];
  const rhythmApi=typeof module!=="undefined"&&module.exports?require("./rhythm-patterns.js"):window.CifraRhythm;
  const qualities = {"":[0,4,7],m:[0,3,7],"7":[0,4,7,10],"m7":[0,3,7,10],"7M":[0,4,7,11],sus2:[0,2,7],sus4:[0,5,7],dim:[0,3,6],aug:[0,4,8]};
  const mod = n => ((n%12)+12)%12;
  const clamp = (v, min, max, fallback=min) => Number.isFinite(Number(v)) ? Math.min(max,Math.max(min,Number(v))) : fallback;
  const scale = (root,mode) => (mode==="minor"?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]).map(x=>mod(root+x));
  const field = (root,mode) => scale(root,mode).map((pitch,i)=>notes[pitch]+(mode==="minor"?["m","dim","","m","m","",""]:["","m","m","","","m","dim"])[i]);
  const capos = (root,minor) => Array.from({length:8},(_,fret)=>{
    const shape=mod(root-fret), name=notes[shape]+(minor?"m":"");
    const open=(minor?[4,9,2]:[0,2,4,7,9]).includes(shape);
    return {fret,shape:name,open,score:(open?100:0)-fret*3};
  }).sort((a,b)=>b.score-a.score || a.fret-b.fret);
  // Return fully voiced chords, not approximations. Separate fingers are required in no-barre mode.
  function findVoicings(root,quality,noBarre=false){
    const expected = new Set(qualities[quality].map(i=>mod(root+i)));
    const choices=tuning.map(open=>[-1,...Array.from({length:8},(_,i)=>i)].filter(f=>f<0||expected.has(mod(open+f))));
    const results=[]; const frets=[];
    function visit(i){
      if(i<6){for(const f of choices[i]){frets.push(f);visit(i+1);frets.pop();}return;}
      const offsets=frets.filter(f=>f>0); const played=frets.filter(f=>f>=0);
      if(played.length<expected.size || offsets.length>4 && noBarre)return;
      const pitchSet=new Set(frets.flatMap((f,i)=>f<0?[]:[mod(tuning[i]+f)]));
      if(pitchSet.size!==expected.size||[...expected].some(p=>!pitchSet.has(p)))return;
      const span=offsets.length?Math.max(...offsets)-Math.min(...offsets):0;
      if(span>3)return;
      // Avoid muted strings between sounding notes: practical strumming grip.
      const first=frets.findIndex(f=>f>=0), last=frets.length-1-[...frets].reverse().findIndex(f=>f>=0);
      if(frets.slice(first,last+1).some(f=>f<0))return;
      const rootBass=mod(tuning[first]+frets[first])===root;
      const barreCandidate=offsets.length>4||frets.some((f,i)=>f>0&&frets[i+1]===f&&offsets.length>4);
      if(noBarre&&barreCandidate)return;
      const fingerOrder=offsets.slice().sort((a,b)=>a-b);
      const fingers=frets.map((f,i)=>f<=0?0:Math.min(4,1+fingerOrder.findIndex(x=>x===f)+frets.slice(0,i).filter(x=>x===f).length));
      const score=offsets.reduce((a,b)=>a+b,0)+span*4+(6-played.length)*3+(rootBass?0:12)+(barreCandidate?15:0);
      results.push({frets:[...frets],fingers,score,barreCandidate,rootBass});
    }
    visit(0);return results.sort((a,b)=>a.score-b.score).slice(0,8);
  }
  const tempoFromTaps = taps => {const intervals=taps.slice(1).map((t,i)=>t-taps[i]).filter(t=>t>150&&t<2500);return intervals.length?Math.round(clamp(60000/(intervals.reduce((a,b)=>a+b,0)/intervals.length),30,300)):null;};
  if(typeof module!=="undefined"&&module.exports)module.exports={notes,qualities,scale,field,capos,findVoicings,tempoFromTaps};
  if(typeof document==="undefined")return;
  const grid=document.getElementById("v5-tool-grid"), panel=document.getElementById("v5-tool-panel");
  if(!grid||!panel)return;
  const $=(selector,root=panel)=>root.querySelector(selector);
  const esc = s => String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const storageKey="cifracheck-v5-tools";
  let prefs;try{prefs=JSON.parse(localStorage.getItem(storageKey))||{}}catch{prefs={}}
  function save(){try{localStorage.setItem(storageKey,JSON.stringify(prefs))}catch{}}
  const icons={
    tuner:'<path d="M8 3v4a4 4 0 0 0 8 0V3M12 11v10"/>',
    metronome:'<path d="m8 4-4 16h16L16 4H8Zm4 9 5-9M8 16h8"/>',
    rhythm:'<path d="M4 7h16M4 17h16M7 4v6m0 4v6M12 4v6m0 4v6M17 4v6m0 4v6"/>',
    chords:'<path d="M5 3v18m7-18v18m7-18v18M3 8h18M3 15h18"/><circle cx="12" cy="8" r="2" fill="currentColor"/>',
    capo:'<path d="M5 5h14v4H5zM7 9v10a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9"/>',
    harmony:'<circle cx="12" cy="12" r="3"/><circle cx="12" cy="4" r="2"/><circle cx="19" cy="16" r="2"/><circle cx="5" cy="16" r="2"/><path d="M12 6v3m6 6-3-2m-9 2 3-2"/>',
    practice:'<path d="M5 4h14v16H5zM9 8h6M9 12h6M9 16h3"/>',
    playlists:'<path d="M4 6h16M4 12h12M4 18h8m4-4 4 3-4 3z"/>'
  };
  const tools=[
    ["tuner","Afinador","Precisão em cada corda"],
    ["metronome","Metrônomo","BPM, tempo e compasso"],
    ["rhythm","Batidas","Monte e pratique padrões"],
    ["chords","Acordes","Dicionário e formas fáceis"],
    ["capo","Capotraste","Compare tons e posições"],
    ["harmony","Campo harmônico","Explore escalas e graus"],
    ["practice","Ensaio","Treine e acompanhe evolução"],
    ["playlists","Setlists","Organize a performance"]
  ];
  const toolIcon=id=>'<span class="v5-tool-icon"><svg viewBox="0 0 24 24" aria-hidden="true">'+icons[id]+'</svg></span>';
  const toolArrow='<span class="v6-tool-arrow" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24"><path d="M6 18 18 6M8 6h10v10"/></svg></span>';
  grid.innerHTML=tools.map(([id,name,desc])=>'<button type="button" class="v5-tool-tile" data-v5-open="'+id+'"><span class="v6-tool-topline">'+toolIcon(id)+toolArrow+'</span><strong>'+name+'</strong><small>'+desc+'</small></button>').join("");
  let timer=0, ctx=null, active=false, generation=0, scheduledNodes=new Set(), paintTimers=new Set(), step=0, nextTime=0, tapTimes=[], practiceClock=0, practiceStart=0, selection=null, rhythmOutput=null;
  const ringingStrings=new Map();
  function stop(){
    active=false;generation++;if(timer)clearInterval(timer);timer=0;
    paintTimers.forEach(clearTimeout);paintTimers.clear();
    scheduledNodes.forEach(n=>{try{n.stop()}catch{}});scheduledNodes.clear();ringingStrings.clear();rhythmOutput=null;
    if(ctx){const old=ctx;ctx=null;old.close().catch(()=>{})}
    if(practiceClock)clearInterval(practiceClock);practiceClock=0;practiceStart=0;
    const status=$("#v5-status");if(status)status.textContent="";const hear=$("#v5-hear");if(hear)hear.textContent="Ouvir forma";
    panel.querySelectorAll(".is-playing").forEach(x=>x.classList.remove("is-playing"));
    panel.querySelectorAll("[data-v5-play]").forEach(x=>{x.textContent=x.dataset.v5Play==="practice"?"Iniciar ensaio":"Iniciar";x.setAttribute("aria-pressed","false")});
  }
  // Nylon exercises use the exact same stroke scheduler as Stage.
  function pulse(time,accent=false,kind="click",volume=.5,settings={},duration=.5,onBeat=true){
    if(!ctx||kind==="·"||volume===0)return;
    if(settings.pattern){
      const frets=window.CifraV5Tools?.practiceShape?.(settings.chord||"Em")||[0,2,2,0,0,0];
      const voices=frets.flatMap((f,i)=>f<0?[]:[{midi:tuning[i]+f,stringIndex:i}]);
      rhythmApi.scheduleBrush(ctx,rhythmOutput||ctx.destination,window.CifraNylon,ringingStrings,voices,kind,time,duration,accent,volume,(source,nodes)=>{
        scheduledNodes.add(source);source.addEventListener("ended",()=>{scheduledNodes.delete(source);nodes.forEach(n=>{try{n.disconnect()}catch{}})},{once:true});
      });return;
    }
    const osc=ctx.createOscillator(), env=ctx.createGain();
    const end=time+Math.min(.067,duration*.75),attack=time+.003;
    osc.type="triangle";osc.frequency.setValueAtTime(accent?1250:onBeat?850:640,time);
    osc.frequency.exponentialRampToValueAtTime(accent?920:onBeat?620:480,end);
    env.gain.setValueAtTime(.0001,time);env.gain.exponentialRampToValueAtTime((accent?.75:onBeat?.48:.26)*volume+.0001,attack);env.gain.exponentialRampToValueAtTime(.0001,end);
    osc.connect(env).connect(ctx.destination);scheduledNodes.add(osc);
    osc.onended=()=>{scheduledNodes.delete(osc);osc.disconnect();env.disconnect()};
    osc.start(time);osc.stop(end+.002);
  }
  function mark(index){
    panel.querySelectorAll("[data-v5-step-index]").forEach(n=>n.classList.toggle("is-playing",Number(n.dataset.v5StepIndex)===index));
  }
  async function start(getSettings,button){
    window.RepertoireManager?.stopLocalPreview?.();
    stop();const tag=++generation;
    try{
      const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error("Áudio não disponível neste navegador.");
      window.CifraAudio?.setSessionType("playback");
      ctx=new Audio();const current=ctx;await current.resume();
      if(tag!==generation)return;
      if(current.state!=="running")throw Error("Áudio bloqueado. Toque em Iniciar novamente.");
      if(getSettings().pattern){
        await window.CifraNylon.prepare(current);
        if(tag!==generation)return;
        rhythmOutput=current.createDynamicsCompressor();rhythmOutput.threshold.value=-20;rhythmOutput.knee.value=18;rhythmOutput.ratio.value=3;rhythmOutput.connect(current.destination);
      }
      if(tag!==generation)return;
      active=true;const status=$("#v5-status");if(status)status.textContent="Áudio ativo • ajuste o volume do aparelho";button.textContent="Pausar";button.setAttribute("aria-pressed","true");step=0;nextTime=ctx.currentTime+.06;
      const schedule=()=>{
        if(!active||!ctx||tag!==generation)return;
        if(ctx.state!=="running"){stop();const status=$("#v5-status");if(status)status.textContent="Áudio interrompido. Toque em Iniciar novamente.";return;}
        const settings=getSettings();
        const duration=60/clamp(settings.bpm,30,300,90)/settings.sub;
        // When a browser throttles timers, resume at the current time, never emit a burst.
        if(nextTime<ctx.currentTime-.1){const missed=Math.floor((ctx.currentTime-nextTime)/duration)+1;step+=missed;nextTime+=missed*duration;}
        while(nextTime<ctx.currentTime+.14){
          const index=step%settings.length;const delay=Math.max(0,(nextTime-ctx.currentTime)*1000);
          const kind=settings.pattern?settings.pattern[index]:"click";
          pulse(nextTime,index===0&&settings.accent!==false,kind,settings.volume,settings,duration,index%settings.sub===0);
          const id=setTimeout(()=>{paintTimers.delete(id);if(active&&tag===generation)mark(index);},delay);paintTimers.add(id);
          step++;nextTime+=duration;
        }
      };
      schedule();timer=setInterval(schedule,25);
    }catch(error){stop(); const status=$("#v5-status");if(status)status.textContent=error.message||"Não foi possível iniciar o áudio.";}
  }
  const select=(id,label,options,val)=>'<label>'+label+'<select id="'+id+'">'+options.map(([v,t])=>'<option value="'+esc(v)+'"'+(String(v)===String(val)?" selected":"")+'>'+esc(t)+'</option>').join("")+'</select></label>';
  const number=(id,label,val,min,max)=>'<label>'+label+'<input id="'+id+'" type="number" min="'+min+'" max="'+max+'" value="'+esc(val)+'"></label>';
  const tempoControls=(bpm,extra="")=>'<div class="v5-tempo-display"><strong class="v5-tempo-number" id="v5-tempo">'+bpm+'</strong><small>BPM</small></div><label>Andamento<input id="v5-bpm" type="range" min="30" max="300" value="'+bpm+'"></label><div class="v5-controls"><button class="v5-action" data-v5-tempo="-1">−</button><button class="v5-action" data-v5-tap>Tap tempo</button><button class="v5-action" data-v5-tempo="1">+</button>'+extra+'</div>';
  function bindTempo(value,saveKey){
    const slider=$("#v5-bpm"), readout=$("#v5-tempo");
    const update=n=>{slider.value=String(Math.round(clamp(n,30,300,90)));readout.textContent=slider.value;prefs[saveKey]=Number(slider.value);save();};
    slider.addEventListener("input",()=>update(slider.value));
    panel.querySelectorAll("[data-v5-tempo]").forEach(b=>b.addEventListener("click",()=>update(Number(slider.value)+Number(b.dataset.v5Tempo))));
    tapTimes=[];$("[data-v5-tap]").addEventListener("click",()=>{const t=performance.now();if(t-tapTimes.at(-1)>2500)tapTimes=[];tapTimes.push(t);tapTimes=tapTimes.slice(-6);const n=tempoFromTaps(tapTimes);if(n)update(n)});
    update(value); return ()=>Number(slider.value);
  }
  function metro(){
    panel.innerHTML+=tempoControls(prefs.metroBpm||90)+ '<div class="v5-controls">'+select("v5-meter","Compasso",[[2,"2/4"],[3,"3/4"],[4,"4/4"],[5,"5/4"],[6,"6/8"],[7,"7/4"]],prefs.meter||4)+select("v5-sub","Subdivisão",[[1,"Pulso"]],1)+'</div><p id="v61-meter-summary"></p><label>Volume<input id="v5-volume" type="range" min="0" max="100" value="'+(prefs.volume??70)+'"></label><div class="v5-controls"><label><input type="checkbox" id="v5-accent" '+(prefs.accent!==false?'checked':'')+'> Acentuar o primeiro pulso</label></div><div class="v5-beats" id="v5-beats"></div><button class="v5-action primary" data-v5-play="metronome" aria-pressed="false">Iniciar</button><p id="v5-status" role="status"></p>';
    const bpm=bindTempo(prefs.metroBpm||90,"metroBpm");
    const cfg=()=>{const p=rhythmApi.metronomePlan(Number($("#v5-meter").value),Number($("#v5-sub").value),bpm());return {bpm:bpm(),sub:p.sub,length:p.slots.length,volume:Number($("#v5-volume").value)/100,accent:$("#v5-accent").checked,plan:p}};
    function setSub(value){const m=rhythmApi.meterSpec($("#v5-meter").value);$("#v5-sub").innerHTML=m.subdivisions.map(x=>'<option value="'+x+'">'+rhythmApi.subdivisionLabel(x,m.compound)+'</option>').join("");$("#v5-sub").value=String(m.subdivisions.includes(Number(value))?Number(value):1);}
    function dots(){const c=cfg();$("#v5-beats").innerHTML=c.plan.slots.map((slot)=>'<span class="v5-beat" data-v5-step-index="'+slot.index+'" aria-label="'+(slot.onBeat?"Pulso "+slot.label:"Subdivisão")+'">'+(slot.onBeat?slot.label:"·")+'</span>').join("");
      $("#v61-meter-summary").textContent=c.plan.label+" · "+c.plan.beats+" pulsos por compasso"+(c.plan.compound?" · BPM da semínima pontuada":" · BPM da semínima");
      prefs.meter=Number($("#v5-meter").value);prefs.sub=c.sub;prefs.volume=c.volume*100;prefs.accent=c.accent;save();}
    $("#v5-meter").addEventListener("change",()=>{stop();setSub(prefs.sub);dots()});$("#v5-sub").addEventListener("change",()=>{stop();dots()});
    ["v5-volume","v5-accent"].forEach(id=>$("#"+id).addEventListener("change",()=>{prefs.volume=Number($("#v5-volume").value);prefs.accent=$("#v5-accent").checked;save()}));setSub(prefs.sub||1);dots();
    const b=$("[data-v5-play]");b.addEventListener("click",()=>active?stop():start(cfg,b));
  }
  const patterns=rhythmApi.presets;
  function practiceShape(chord){const known={Em:[0,2,2,0,0,0],G:[3,2,0,0,0,3],C:[-1,3,2,0,1,0],D:[-1,-1,0,2,3,2],Am:[-1,0,2,2,1,0],A:[-1,0,2,2,2,0],E:[0,2,2,1,0,0]};return known[chord]||known.Em;}
  function rhythm(){
    // Preserve any previously customized local exercise, but do not silently
    // declare its old, ambiguous step count an authentic song rhythm.
    const oldSteps=Array.isArray(prefs.pattern)?rhythmApi.normalizeGrid(prefs.pattern):null;
    const saved=prefs.rhythmV61||(oldSteps?{steps:oldSteps,meter:oldSteps.length===6?3:4,sub:2,preset:"custom"}:{});
    let pattern=rhythmApi.normalizeGrid(saved.steps||patterns.B1.steps),meter=rhythmApi.meterSpec(saved.meter||4).meter,sub=Number(saved.sub)||2;
    let preset=patterns[saved.preset]?saved.preset:"custom";if(!saved.steps)preset="B1";
    if(!rhythmApi.meterSpec(meter).subdivisions.includes(sub))sub=1;
    panel.innerHTML+=tempoControls(prefs.rhythmBpm||85)+'<div class="v5-controls">'+select("v5-pattern","Exercício",Object.values(patterns).map(x=>[x.code,x.code+" · "+x.name]).concat([["custom","Personalizado"]]),preset)+'</div><div class="v5-controls">'+select("v61-rhythm-meter","Compasso",[[2,"2/4"],[3,"3/4"],[4,"4/4"],[5,"5/4"],[6,"6/8"],[7,"7/4"]],meter)+select("v61-rhythm-sub","Subdivisão",[[1,"Pulso"]],sub)+select("v61-rhythm-chord","Acorde do treino",["Em","G","C","D","Am","A","E"].map(c=>[c,c]),saved.chord||"Em")+'</div><p>Batidas de treino (não são a gravação original). Toque num passo para alternar ↓ descida, ↑ subida, × abafada e · pausa. A pausa deixa soar; a abafada interrompe as cordas.</p><p id="v61-rhythm-summary"></p><div id="v5-rhythm-steps" class="v5-rhythm-steps"></div><div class="v5-controls"><button class="v5-action" id="v5-add-step">+ passo</button><button class="v5-action" id="v5-remove-step">− passo</button><button class="v5-action" id="v61-rhythm-fit">Ajustar ao compasso</button></div><label>Volume<input id="v61-rhythm-volume" type="range" min="0" max="100" value="'+(saved.volume??70)+'"></label><label><input type="checkbox" id="v61-rhythm-accent" '+(saved.accent!==false?'checked':'')+'> Acentuar o primeiro pulso</label><button class="v5-action primary" data-v5-play="rhythm" aria-pressed="false">Iniciar</button><p id="v5-status" role="status"></p>';
    const bpm=bindTempo(prefs.rhythmBpm||85,"rhythmBpm");
    function setSub(){const spec=rhythmApi.meterSpec(meter);if(!spec.subdivisions.includes(sub))sub=spec.compound?3:2;$("#v61-rhythm-sub").innerHTML=spec.subdivisions.map(x=>'<option value="'+x+'">'+rhythmApi.subdivisionLabel(x,spec.compound)+'</option>').join("");$("#v61-rhythm-sub").value=String(sub);}
    function persist(){prefs.rhythmV61={preset,steps:pattern.slice(),meter,sub,chord:$("#v61-rhythm-chord").value,volume:Number($("#v61-rhythm-volume").value),accent:$("#v61-rhythm-accent").checked};save();}
    function render(){const spec=rhythmApi.meterSpec(meter),count=spec.beats*sub;$("#v61-rhythm-summary").textContent=spec.label+" · "+pattern.length+" passos · "+(pattern.length===count?"um compasso completo":(pattern.length/sub).toLocaleString("pt-BR")+" pulsos (ciclo livre)");
      $("#v5-rhythm-steps").innerHTML=rhythmApi.slots(pattern,sub,bpm()).map(slot=>'<button class="v5-step" data-v5-step-index="'+slot.index+'" aria-label="Passo '+(slot.index+1)+', '+slot.label+': '+rhythmApi.names[slot.symbol]+'" style="display:grid;place-content:center;gap:0;line-height:1.05;min-width:44px"><small style="font-size:10px;font-weight:700;opacity:.8">'+slot.label+'</small>'+slot.symbol+'</button>').join("");$("#v5-add-step").disabled=pattern.length>=32;$("#v5-remove-step").disabled=pattern.length<=2;persist();}
    function custom(){preset="custom";$("#v5-pattern").value=preset;}
    function fit(){const length=rhythmApi.meterSpec(meter).beats*sub;pattern=Array.from({length},(_,i)=>pattern[i]||"·");custom();render();}
    panel.addEventListener("click",onStep);function onStep(e){const b=e.target.closest(".v5-step");if(!b||!panel.querySelector("#v5-rhythm-steps"))return;const i=Number(b.dataset.v5StepIndex);pattern[i]=rhythmApi.symbols[(rhythmApi.symbols.indexOf(pattern[i])+1)%4];custom();render();}
    selection=()=>panel.removeEventListener("click",onStep);
    $("#v5-pattern").addEventListener("change",e=>{stop();preset=e.target.value;if(patterns[preset]){const p=patterns[preset];pattern=p.steps.slice();meter=p.meter;sub=p.sub;$("#v61-rhythm-meter").value=String(meter);setSub();}render()});
    $("#v61-rhythm-meter").onchange=()=>{stop();meter=Number($("#v61-rhythm-meter").value);setSub();fit()};
    $("#v61-rhythm-sub").onchange=()=>{stop();sub=Number($("#v61-rhythm-sub").value);fit()};
    $("#v61-rhythm-fit").onclick=()=>{stop();fit()};
    $("#v5-add-step").onclick=()=>{stop();if(pattern.length<32){pattern.push("·");custom();render()}};
    $("#v5-remove-step").onclick=()=>{stop();if(pattern.length>2){pattern.pop();custom();render()}};
    ["v61-rhythm-volume","v61-rhythm-chord","v61-rhythm-accent"].forEach(id=>$("#"+id).addEventListener("change",persist));
    setSub();render();
    const b=$("[data-v5-play]");b.onclick=()=>active?stop():start(()=>({bpm:bpm(),sub,length:pattern.length,pattern,chord:$("#v61-rhythm-chord").value,volume:Number($("#v61-rhythm-volume").value)/100,accent:$("#v61-rhythm-accent").checked}),b);
  }
  const noteOptions=notes.map((n,i)=>[i,n]);
  function chords(){
    panel.innerHTML+='<div class="v5-controls">'+select("v5-root","Tônica",noteOptions,0)+select("v5-quality","Tipo",Object.keys(qualities).map(x=>[x,x||"Maior"]),"")+'</div><label><input id="v5-nobarre" type="checkbox" checked> Priorizar formas sem pestana</label><div class="v5-result"><div class="v5-chord-diagram" id="v5-diagram"></div><p id="v5-chord-info"></p><div class="v5-controls"><button class="v5-action" id="v5-prev-voicing">‹ Outra forma</button><span id="v5-voicing-counter"></span><button class="v5-action" id="v5-next-voicing">Outra forma ›</button><button class="v5-action primary" id="v5-hear">Ouvir forma</button></div></div>';
    let shapes=[],index=0,name="";
    const show=()=>{const sh=shapes[index];$("#v5-diagram").innerHTML=sh?renderChordSVG(name,"xl",sh):"<p>Não encontrei forma completa neste intervalo.</p>";$("#v5-chord-info").textContent=sh?("Da 6ª à 1ª: "+sh.frets.map(x=>x<0?"×":x).join(" · ")+" — "+(sh.rootBass?"Tônica no baixo":"Inversão")+(sh.barreCandidate?" · pode exigir pestana":" · sem pestana obrigatória")):"Experimente desmarcar o filtro." ;$("#v5-voicing-counter").textContent=sh?index+1+" / "+shapes.length:"0 / 0";$("#v5-hear").disabled=!sh;$("#v5-prev-voicing").disabled=index===0;$("#v5-next-voicing").disabled=index>=shapes.length-1;};
    const refresh=()=>{stop();const root=Number($("#v5-root").value),q=$("#v5-quality").value;name=notes[root]+q;shapes=findVoicings(root,q,$("#v5-nobarre").checked);index=0;show()};
    ["v5-root","v5-quality","v5-nobarre"].forEach(id=>$("#"+id).onchange=refresh);
    $("#v5-prev-voicing").onclick=()=>{stop();index=Math.max(0,index-1);show()};$("#v5-next-voicing").onclick=()=>{stop();index=Math.min(shapes.length-1,index+1);show()};
    $("#v5-hear").onclick=async()=>{stop();const sh=shapes[index];if(!sh)return;const tag=++generation;const button=$("#v5-hear");try{window.CifraAudio?.setSessionType("playback");const Audio=window.AudioContext||window.webkitAudioContext;ctx=new Audio();const current=ctx;await current.resume();button.textContent="Carregando violão…";await window.CifraNylon.prepare(current);if(tag!==generation)return;button.textContent="Ouvir forma";const master=current.createGain();master.gain.value=.5;master.connect(current.destination);sh.frets.forEach((f,i)=>{if(f<0)return;const t=current.currentTime+.035+i*.023,source=current.createBufferSource(),g=current.createGain();source.buffer=window.CifraNylon.render(current,440*2**((tuning[i]+f-69)/12),i);g.gain.value=.70-(i*.035);source.connect(g).connect(master);scheduledNodes.add(source);source.start(t);source.onended=()=>{scheduledNodes.delete(source);source.disconnect();g.disconnect()}});}catch(e){if(tag===generation){stop();button.textContent="Ouvir forma";$("#v5-chord-info").textContent="Não foi possível carregar o áudio do violão. Tente novamente."}}};refresh();
  }
  function capo(){
    const s=typeof state!=="undefined"?state.songs.find(x=>x.id===state.selectedId):null;
    panel.innerHTML+='<div class="v5-controls">'+select("v5-capo-root","Tom real",noteOptions,0)+select("v5-capo-mode","Modo",[[0,"Maior"],[1,"Menor"]],0)+'</div><p>O capotraste muda a forma que você toca, não o tom ouvido. As sugestões abaixo comparam a tônica com famílias de acordes abertas; a cifra inteira pode exigir outras formas.</p>'+(s?'<button class="v5-action" id="v5-capo-song">Usar música selecionada</button>':'')+'<div class="v5-result v5-grid-results" id="v5-capo-results"></div>';
    const render=()=>{const root=Number($("#v5-capo-root").value),minor=$("#v5-capo-mode").value==="1";$("#v5-capo-results").innerHTML=capos(root,minor).map((c,i)=>'<div class="v5-minicard '+(i===0&&c.open?"best":"")+'"><strong>Casa '+c.fret+'</strong><span>'+esc(c.shape)+'</span><small>'+ (c.open?"Família aberta":"Verificar formas")+'</small></div>').join("")};
    $("#v5-capo-root").onchange=render;$("#v5-capo-mode").onchange=render;
    if(s)$("#v5-capo-song").onclick=()=>{const p=parseChordParts(s.keyOverride||s.origKey||"C");if(p){$("#v5-capo-root").value=NOTE_TO_SEMI[p.root];$("#v5-capo-mode").value=p.minor?"1":"0";render()}};
    render();
  }
  function harmony(){
    panel.innerHTML+='<div class="v5-controls">'+select("v5-harmony-root","Tom",noteOptions,0)+select("v5-harmony-mode","Modo",[["major","Maior"],["minor","Menor natural"]],"major")+'</div><div class="v5-grid-results" id="v5-field"></div><h3>Braço do violão · 0–12</h3><div class="v5-result"><div id="v5-fretboard" class="v5-fretboard"></div></div><p>Tônica em destaque. Outras notas pertencem à escala selecionada.</p>';
    const render=()=>{const r=Number($("#v5-harmony-root").value),m=$("#v5-harmony-mode").value;const picks=scale(r,m);$("#v5-field").innerHTML=field(r,m).map((c,i)=>'<div class="v5-minicard"><small>Grau '+["I","II","III","IV","V","VI","VII"][i]+'</small><strong>'+c+'</strong></div>').join("");$("#v5-fretboard").innerHTML=tuning.slice().reverse().map(n=>Array.from({length:13},(_,i)=>{const pitch=mod(n+i);return '<span class="v5-fret '+(pitch===r?"root":picks.includes(pitch)?"in-scale":"")+'" title="Casa '+i+'">'+notes[pitch]+'</span>'}).join("")).join("")};
    $("#v5-harmony-root").onchange=render;$("#v5-harmony-mode").onchange=render;render();
  }
  function practice(){
    const songs=typeof state!=="undefined"?state.songs:[];
    if(!songs.length){panel.innerHTML+="<p>Adicione uma música ao repertório para começar o ensaio.</p>";return}
    panel.innerHTML+=select("v5-practice-song","Música",songs.map(s=>[s.id,s.title]),state.selectedId||songs[0].id)+'<div class="v5-controls">'+select("v5-practice-state","Estado",[["new","Não iniciada"],["learning","Treinando"],["mastered","Dominada"]],"new")+number("v5-practice-bpm","BPM do treino",90,30,300)+number("v5-practice-goal","BPM-alvo",100,30,300)+'</div><label>Trecho do material cadastrado<select id="v5-practice-section"></select></label><div id="v5-practice-text" class="v5-result" style="white-space:pre-wrap;overflow-wrap:anywhere;font-family:var(--mono);font-size:12px"></div><div class="v5-controls"><button class="v5-action primary" data-v5-play="practice" aria-pressed="false">Iniciar ensaio</button><button class="v5-action" id="v5-finish-practice">Concluir sessão</button><button class="v5-action" id="v5-save-practice">Salvar meta</button></div><p id="v5-practice-clock" role="status">00:00</p><p id="v5-practice-stats"></p><p id="v5-status" role="status"></p>';
    let sections=[];let elapsed=0;
    const song=()=>songs.find(s=>s.id===$("#v5-practice-song").value)||songs[0];
    const updateText=()=>{$("#v5-practice-text").textContent=sections[Number($("#v5-practice-section").value)]?.text||"Sem cifra colada."};
    function refresh(){stop();elapsed=0;const s=song(),p=s.practice||{};$("#v5-practice-state").value=p.status||"new";$("#v5-practice-bpm").value=p.bpm||s.bpm||90;$("#v5-practice-goal").value=p.goal||s.bpm||100;const raw=(getMasterSong(s)?.rawText||"");sections=[{title:"Música inteira",text:raw}];let part=null;raw.split("\n").forEach(line=>{if(/^\s*\[[^\]]+\]/.test(line)){part={title:line.slice(0,70),text:line};sections.push(part)}else if(part)part.text+="\n"+line});$("#v5-practice-section").innerHTML=sections.map((x,i)=>'<option value="'+i+'">'+esc(x.title)+'</option>').join("");updateText();$("#v5-practice-clock").textContent="00:00";$("#v5-practice-stats").textContent=(p.sessions||0)+" sessões · "+Math.round((p.seconds||0)/60)+" min registrados";}
    function persist(addSession){const s=song(),previous=s.practice||{};const add=addSession?elapsed:0;s.practice={...previous,status:$("#v5-practice-state").value,bpm:Math.round(clamp($("#v5-practice-bpm").value,30,300,90)),goal:Math.round(clamp($("#v5-practice-goal").value,30,300,100)),seconds:(previous.seconds||0)+add,sessions:(previous.sessions||0)+(add>0?1:0),lastAt:new Date().toISOString()};markSongUpdated(s);saveState();refresh();$("#v5-status").textContent=addSession?"Sessão registrada.":"Meta salva.";}
    $("#v5-practice-song").onchange=refresh;$("#v5-practice-section").onchange=updateText;$("#v5-save-practice").onclick=()=>persist(false);
    const b=$("[data-v5-play]");b.onclick=async()=>{if(active){stop();return}await start(()=>({bpm:clamp($("#v5-practice-bpm").value,30,300,90),sub:1,length:4,volume:.5,accent:true}),b);if(!active)return;practiceStart=Date.now();const previous=elapsed;practiceClock=setInterval(()=>{elapsed=previous+Math.floor((Date.now()-practiceStart)/1000);$("#v5-practice-clock").textContent=String(Math.floor(elapsed/60)).padStart(2,"0")+":"+String(elapsed%60).padStart(2,"0")},250)};
    $("#v5-finish-practice").onclick=()=>{stop();persist(true)};refresh();
  }
  const renderers={metronome:metro,rhythm,chords,capo,harmony,practice};
  function closePanel(){stop();if(selection){selection();selection=null}panel.classList.add("hidden");panel.replaceChildren();grid.classList.remove("hidden");}
  function open(name){closePanel();if(name==="tuner"||name==="playlists"){window.RepertoireManager?.navigate(name);return}
    if(!renderers[name])return;window.RepertoireManager?.navigate("tools");
    const label=tools.find(x=>x[0]===name)[1];
    panel.classList.remove("hidden");grid.classList.add("hidden");panel.dataset.v6Tool=name;
    panel.innerHTML='<div class="v5-panel-header"><div class="v6-panel-name">'+toolIcon(name)+'<h2>'+esc(label)+'</h2></div><button type="button" class="v5-action" data-v5-close aria-label="Fechar ferramenta">‹ Ferramentas</button></div>';
    renderers[name]();panel.querySelector("[data-v5-close]").focus({preventScroll:true});panel.scrollIntoView({block:"start",behavior:"auto"});
  }
  document.addEventListener("click",e=>{if(e.target.closest('[data-global-route="tools"]')){closePanel();return}const item=e.target.closest("[data-v5-open]");if(item){e.preventDefault();open(item.dataset.v5Open);return}if(e.target.closest("[data-v5-close]"))closePanel();});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop()});
  window.addEventListener("pagehide",stop);
  window.CifraV5Tools={open,stop,close:closePanel,practiceShape,findVoicings:(root,q,noBarre)=>qualities[q]?findVoicings(root,q,noBarre):[]};
})();
