function mpmFrequency(data, sampleRate, peakThreshold, minimumClarity, octaveReferences = []) {
  sampleRate *= 0.5;
  const size = Math.floor(data.length / 2);
  const minLag = Math.max(2, Math.floor(sampleRate / 1100));
  const maxLag = Math.min(Math.floor(sampleRate / 55), size - 3);
  if (maxLag <= minLag + 4) return null;
  let mean = 0; for (let i = 0; i < size; i++) mean += data[i * 2]; mean /= size;
  const centered = new Float32Array(size); for (let i = 0; i < size; i++) centered[i] = data[i * 2] - mean;
  const nsdf = new Float32Array(maxLag + 2);
  for (let tau = minLag; tau <= maxLag; tau++) { let correlation = 0, energy = 0; const limit = size - tau; for (let i = 0; i < limit; i++) { const a = centered[i], b = centered[i + tau]; correlation += a * b; energy += a * a + b * b; } nsdf[tau] = energy > 1e-18 ? 2 * correlation / energy : 0; }
  let cursor = minLag; while (cursor <= maxLag && nsdf[cursor] > 0) cursor++; while (cursor <= maxLag && nsdf[cursor] <= 0) cursor++;
  const peaks = []; for (let tau = cursor + 1; tau < maxLag; tau++) if (nsdf[tau] >= nsdf[tau - 1] && nsdf[tau] > nsdf[tau + 1]) peaks.push(tau);
  if (!peaks.length) return null;
  let globalPeak = 0; for (const tau of peaks) if (nsdf[tau] > globalPeak) globalPeak = nsdf[tau];
  const threshold = (peakThreshold || .88) * globalPeak; let selected = peaks.find(tau => nsdf[tau] >= threshold);
  if (!selected || nsdf[selected] < (minimumClarity || .76)) return null;
  const selectedValue = nsdf[selected], doubled = selected * 2, selectedFrequency = sampleRate / selected;
  const octaveMatch = octaveReferences.some(target => Math.abs(1200 * Math.log2(selectedFrequency / (2 * target))) <= 55);
  if (octaveMatch && doubled <= maxLag) { let doublePeak = doubled; for (let offset = -2; offset <= 2; offset++) if (doubled + offset > selected && nsdf[doubled + offset] > nsdf[doublePeak]) doublePeak = doubled + offset; if (nsdf[doublePeak] >= selectedValue * .80) selected = doublePeak; }
  const before = nsdf[selected - 1], center = nsdf[selected], after = nsdf[selected + 1], denominator = before - 2 * center + after;
  const delta = Math.abs(denominator) > 1e-12 ? Math.max(-.5, Math.min(.5, .5 * (before - after) / denominator)) : 0;
  const period = selected + delta, confidence = center;
  return period > 0 && confidence >= (minimumClarity || .76) ? { frequency: sampleRate / period, confidence, tau: period } : null;
}

(() => {
  "use strict";

  if (window.GuitarTuner && window.GuitarTuner.mounted) return;

  const root = document.getElementById("manager-tuner-view");
  if (!root) return;

  const STORAGE_KEY = "caderno-v4-tuner";
  const NOTE_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const PRESETS = {
    standard: { label: "Padrão", midi: [40, 45, 50, 55, 59, 64] },
    eb: { label: "Meio tom abaixo", midi: [39, 44, 49, 54, 58, 63] },
    dropd: { label: "Drop D", midi: [38, 45, 50, 55, 59, 64] },
    chromatic: { label: "Cromático", midi: null }
  };
  const ui = {
    tuningOpen: document.getElementById("tuner-tuning-open"),
    tuningLabel: document.getElementById("tuner-tuning-label"),
    sheet: document.getElementById("tuner-tuning-sheet"),
    meter: root.querySelector(".tuner-meter-panel"),
    scale: document.getElementById("tuner-track-core"),
    ticks: document.getElementById("tuner-ticks"),
    canvas: document.getElementById("tuner-canvas"),
    quality: document.getElementById("tuner-quality-label"),
    qualityBar: document.getElementById("tuner-quality-bar"),
    sensitivity: document.getElementById("tuner-sensitivity"),
    cents: document.getElementById("tuner-cents"),
    note: document.getElementById("tuner-note"),
    separator: document.getElementById("tuner-readout-separator"),
    frequency: document.getElementById("tuner-frequency"),
    instruction: document.getElementById("tuner-instruction"),
    direction: document.getElementById("tuner-direction"),
    signalState: document.getElementById("tuner-signal-state"),
    status: document.getElementById("tuner-status"),
    diagnostic: document.getElementById("tuner-diagnostic-label"),
    diagnosticLevel: document.getElementById("tuner-diagnostic-level"),
    modeCaption: document.getElementById("tuner-mode-caption"),
    micToggle: document.getElementById("tuner-mic-toggle"),
    autoToggle: document.getElementById("tuner-auto-toggle"),
    referenceToggle: document.getElementById("tuner-reference-toggle"),
    a4Range: document.getElementById("tuner-a4-range"),
    a4Output: document.getElementById("tuner-a4-output"),
    signalToggle: document.getElementById("tuner-signal-toggle"),
    verdict: document.getElementById("tuner-verdict"), verdictText: document.getElementById("tuner-verdict-text"), verdictSymbol: document.getElementById("tuner-verdict-symbol"), progress: document.getElementById("tuner-progress")
  };

  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch (error) {
      console.warn("Falha lendo as preferências do afinador:", error);
      return {};
    }
  })();
  function setAudioSessionType(type) {
    if (type === "playback" && "audioSession" in navigator && navigator.audioSession && navigator.audioSession.type === "play-and-record") return false;
    const helper = window.CifraAudio && window.CifraAudio.setSessionType;
    if (typeof helper === "function") return helper(type);
    if (!("audioSession" in navigator) || !navigator.audioSession) return false;
    try {
      if (type === "playback" && navigator.audioSession.type === "play-and-record") return false;
      navigator.audioSession.type = type;
      return true;
    } catch (error) {
      console.warn("Falha ajustando audioSession:", error);
      return false;
    }
  }
  const customMidi=Array.isArray(saved.customMidi) && saved.customMidi.length===6 && saved.customMidi.every(x=>Number.isInteger(x)&&x>=33&&x<=76) ? saved.customMidi : [40,45,50,55,59,64];
  PRESETS.custom={label:"Personalizada",midi:customMidi};
  const state = {
    preset: Object.prototype.hasOwnProperty.call(PRESETS, saved.preset) ? saved.preset : "standard",
    a4: Number.isFinite(Number(saved.a4)) ? Math.min(446, Math.max(432, Number(saved.a4))) : 440,
    sensitivity: ["studio", "high", "stage"].includes(saved.sensitivity) ? saved.sensitivity : "high",
    mode: saved.autoEnabled === false ? "manual" : "auto",
    selected: null,
    resumeAutoAfterManual: false,
    signal: saved.signal === true,
    tolerance: [3,5,8].includes(Number(saved.tolerance)) ? Number(saved.tolerance) : 5
  };
  let audioContext = null;
  let analyser = null;
  let workletNode = null;
  let silentGain = null;
  let filters = [];
  let source = null;
  let stream = null;
  let wakeLock = null;
  let animationFrame = 0;
  let sampleBuffer = null;
  let fallbackBuffer = null;
  let workletRing = null;
  let workletWriteIndex = 0;
  let workletSamplesSeen = 0;
  let analysisWindowSize = 4096;
  let lastCaptureAt = 0;
  let noiseFloor = 0.001;
  let noiseCalibrationStarted = 0;
  let noiseSamples = [];
  let previousRms = 0;
  let candidatePitch = 0, candidateFrames = 0, candidateSince = 0;
  let referenceMuteUntil = 0;
  let attackIgnoreUntil = 0;
  let oneEuro = { value: 0, derivative: 0, time: 0 };
  let detectedStringIndex = null;
  let pendingStringIndex = null;
  let pendingStringFrames = 0;
  let latestCents = 0;
  let lastCanvasTime = 0, lastDiagnosticAt = 0;
  let strobePhase = 0;
  let canvasContext = null;
  let referenceAnimationFrame = 0;
  let lastPitchAt = 0;
  let smoothedFrequency = 0;
  let inTuneSince = 0;
  let tunedSignaled = false;
  let pulseTimer = 0;
  let generation = 0;
  let referenceRequest = 0;
  let signalRms = 0;
  let captureEngine = "Analyser";
  let watchdogTimer = 0;
  let lastWorkletFrameAt = 0;
  const confirmedStrings = new Set();
  let lastConfirmedIndex = null, lastConfirmedAt = 0, displayTargetMidi = null, lastOutOfTuneIndex = null, outOfTuneFrames = 0;
  const pitchHistory = [];
  const centsHistory = [];
  const referenceSounds = new Set();
  const stringButtons = Array.from(root.querySelectorAll("[data-tuner-string]"));
  const stringOptions = Array.from(root.querySelectorAll(".tuner-string-option"));
  const stringPaths = Array.from(root.querySelectorAll("[data-string-path]"));
  const pegs = Array.from(root.querySelectorAll("[data-peg]"));
  const stringIndicators = Array.from(root.querySelectorAll("[data-string-indicator]"));
  const instrumentArea = root.querySelector(".tuner-instrument-area");
  const headstock = root.querySelector("#tuner-headstock");

  function layoutTunerStrings() {
    if (!instrumentArea || !headstock || !stringOptions.length) return;
    const svgRect=headstock.getBoundingClientRect();
    const vb=headstock.viewBox.baseVal;
    if(!svgRect.width||!svgRect.height||!vb.width||!vb.height)return;
    const scale=Math.min(svgRect.width/vb.width,svgRect.height/vb.height);
    const buttonHeight=stringButtons[0].getBoundingClientRect().height||49;
    const rowSpacing=Math.max(55*scale,buttonHeight+5);
    stringOptions.forEach((option,index)=>{
      const listRect=option.parentElement.getBoundingClientRect();
      const center=svgRect.top-listRect.top+151*scale;
      const y=center+(index%3-1)*rowSpacing-buttonHeight/2;
      option.style.top=Math.max(0,y)+"px";
    });
  }

  window.addEventListener("resize", () => { requestAnimationFrame(layoutTunerStrings); requestAnimationFrame(resizeTunerCanvas); });
  if ("ResizeObserver" in window && instrumentArea) new ResizeObserver(() => { requestAnimationFrame(layoutTunerStrings); requestAnimationFrame(resizeTunerCanvas); }).observe(instrumentArea);
  requestAnimationFrame(layoutTunerStrings);

  function savePreferences() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        preset: state.preset,
        customMidi: PRESETS.custom.midi,
        a4: state.a4,
        sensitivity: state.sensitivity,
        autoEnabled: state.mode === "auto",
        signal: state.signal,
        tolerance: state.tolerance
      }));
    } catch (error) {
      console.warn("Falha salvando as preferências do afinador:", error);
    }
  }

  function setStatus(message, isError) {
    ui.status.textContent = message;
    ui.status.classList.toggle("is-error", Boolean(isError));
    ui.status.classList.toggle("is-visible", Boolean(isError));
    root.classList.toggle("is-mic-error", Boolean(isError));
    if (ui.referenceToggle) ui.referenceToggle.hidden = false;
    if (isError) ui.direction.textContent = message;
  }

  function presetMidi(index) {
    const preset = PRESETS[state.preset];
    return preset && preset.midi ? preset.midi[index] : PRESETS.standard.midi[index];
  }

  function frequencyForMidi(midi) {
    return state.a4 * Math.pow(2, (midi - 69) / 12);
  }

  function noteForMidi(midi) {
    const rounded = Math.round(midi);
    const pitch = ((rounded % 12) + 12) % 12;
    return NOTE_NAMES[pitch] + (Math.floor(rounded / 12) - 1);
  }

  function noteForFrequency(frequency) {
    const midiFloat = 69 + 12 * Math.log2(frequency / state.a4);
    const midi = Math.round(midiFloat);
    return {
      midi,
      note: noteForMidi(midi),
      cents: (midiFloat - midi) * 100,
      frequency: frequencyForMidi(midi)
    };
  }

  function nearestStringIndex(frequency) {
    const midiNotes = state.preset === "chromatic" ? PRESETS.standard.midi : PRESETS[state.preset].midi;
    let nearestIndex = 0;
    let nearestDelta = Infinity;
    midiNotes.forEach((midi, index) => {
      const delta = Math.abs(1200 * Math.log2(frequency / frequencyForMidi(midi)));
      if (delta < nearestDelta) {
        nearestDelta = delta;
        nearestIndex = index;
      }
    });
    return nearestIndex;
  }

  function getAudioContext() {
    if (audioContext && audioContext.state !== "closed") return audioContext;
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) throw new Error("Este navegador não oferece áudio local.");
    audioContext = new AudioContextConstructor();
    return audioContext;
  }

  async function resumeAudioContext() {
    const context = getAudioContext();
    if (context.state !== "running") await context.resume();
    return context;
  }

  function resizeTunerCanvas() {
    if (!ui.canvas) return; const rect = ui.canvas.getBoundingClientRect(); const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1)); if (!rect.width || !rect.height) return;
    lastCanvasTime=0;
    const width = Math.round(rect.width * dpr), height = Math.round(rect.height * dpr); if (ui.canvas.width !== width || ui.canvas.height !== height) { ui.canvas.width = width; ui.canvas.height = height; } canvasContext = ui.canvas.getContext("2d", { alpha: true }); canvasContext.setTransform(dpr, 0, 0, dpr, 0, 0); drawTunerCanvas(performance.now());
  }
  function drawTunerCanvas(now) {
    if (!canvasContext || !ui.canvas) return;
    if(now-lastCanvasTime<26)return;lastCanvasTime=now;
    const rect=ui.canvas.getBoundingClientRect(), w=rect.width,h=rect.height;
    if(!w||!h)return;
    const c=canvasContext,paper=document.body.classList.contains("theme-paper"),plotH=h-17;
    c.clearRect(0,0,w,h);c.lineWidth=1;
    const haveReading=centsHistory.some(point=>now-point.time<700);
    const inTune=ui.verdict?.dataset.kind==="tuned";
    const kind=ui.verdict?.dataset.kind;
    const color=inTune?"#34d399":kind==="flat"||kind==="sharp"?"#f9bc65":paper?"#7552bc":"#bd9bfa";
    c.strokeStyle=paper?"rgba(45,42,55,.12)":"rgba(222,205,253,.09)";
    for(let i=0;i<=10;i++){let x=w*i/10;c.beginPath();c.moveTo(x,0);c.lineTo(x,plotH);c.stroke()}
    for(let i=0;i<=5;i++){let y=plotH*i/5;c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke()}
    c.fillStyle=inTune?"rgba(52,211,153,.09)":"rgba(189,155,250,.08)";c.fillRect(w*(.5-state.tolerance/100),0,w*state.tolerance/50,plotH);
    c.strokeStyle=color;c.lineWidth=1.6;c.beginPath();c.moveTo(w/2,0);c.lineTo(w/2,plotH);c.stroke();
    const visible=centsHistory.filter(point=>now-point.time<=2300);
    const xFor=value=>w*(Math.max(-50,Math.min(50,value))+50)/100;
    c.lineCap="round";c.lineJoin="round";c.strokeStyle=color;c.lineWidth=1.7;
    if(visible.length>1){c.beginPath();visible.forEach((point,i)=>{let x=xFor(point.cents),y=4+(1-(now-point.time)/2300)*(plotH-8);if(i)c.lineTo(x,y);else c.moveTo(x,y)});c.stroke()}
    if(haveReading){const x=xFor(latestCents);c.save();c.globalAlpha=.78;c.strokeStyle=color;c.lineWidth=2.2;c.beginPath();c.moveTo(x,2);c.lineTo(x,plotH-3);c.stroke();c.restore();c.beginPath();c.arc(x,plotH-6,5,0,Math.PI*2);c.fillStyle=color;c.fill();c.strokeStyle=paper?"#fff":"#17171f";c.stroke();}
    c.font="10px system-ui,sans-serif";c.textBaseline="top";c.fillStyle=paper?"#555065":"#aaa4b6";
    for(const cent of [-50,-25,0,25,50]){c.textAlign=cent===-50?"left":cent===50?"right":"center";c.fillText(cent>0?"+"+cent:String(cent),w*(cent+50)/100,plotH+4)}
  }
  function updateOneEuro(value, now) {
    if (!oneEuro.time) { oneEuro = { value, derivative: 0, time: now }; return value; } const dt = Math.max(.001, Math.min(.1, (now - oneEuro.time) / 1000)); const alpha = cutoff => 1 / (1 + (1 / (2 * Math.PI * cutoff)) / dt); const derivative = (value - oneEuro.value) / dt; oneEuro.derivative += alpha(1) * (derivative - oneEuro.derivative); const cutoff = 1.1 + .09 * Math.abs(oneEuro.derivative); oneEuro.value += alpha(cutoff) * (value - oneEuro.value); oneEuro.time = now; return oneEuro.value;
  }
  function sensitivitySettings() { return state.sensitivity === "studio" ? { minRms: .0012, clarity: .82, gate: 2.6, frames: 3 } : state.sensitivity === "stage" ? { minRms: .006, clarity: .91, gate: 4.0, frames: 5 } : { minRms: .0028, clarity: .87, gate: 3.2, frames: 4 }; }
  function updateFilterTargets() { if (filters.length < 2) return; filters[0].frequency.value = 55; filters[1].frequency.value = 1400; }
  function updateModeCaption() {
    const toggleLabel=ui.autoToggle.querySelector("span");if(toggleLabel)toggleLabel.textContent=state.mode==="manual"?"Manual":"Auto";
    if (!ui.modeCaption) return;
    if (state.mode !== "manual") { ui.modeCaption.textContent = "Auto"; return; }
    if (state.selected === null) { ui.modeCaption.textContent = "Manual \u00b7 selecione a corda"; return; }
    ui.modeCaption.textContent = "Manual \u00b7 " + noteForMidi(presetMidi(state.selected)) + " (" + (6 - state.selected) + "ª)";
  }
  function updateDiagnostic(force=false) {
    const now=performance.now();if(!force&&now-lastDiagnosticAt<100)return;lastDiagnosticAt=now;
    const value=Math.round(Math.min(100,Math.max(0,signalRms*2300)));
    if(ui.diagnostic){const label=!stream?"Filtro":signalRms>0?"Sinal "+value+"%":"Ruído filtrado";if(ui.diagnostic.textContent!==label)ui.diagnostic.textContent=label;}
    if(ui.diagnosticLevel)ui.diagnosticLevel.style.width=value+"%";
  }
  function updateReferenceLabel(active=false,index=state.selected??detectedStringIndex??[0,1,2,3,4,5].find(i=>!confirmedStrings.has(i))??0){
    if(!ui.referenceToggle)return;
    const label=document.getElementById("tuner-reference-label");
    const text=active?"Parar":"Ouvir "+noteForMidi(presetMidi(index));if(label&&label.textContent!==text)label.textContent=text;
    ui.referenceToggle.classList.toggle("is-playing",active);
    const aria=active?"Parar referência":"Ouvir referência "+noteForMidi(presetMidi(index));if(ui.referenceToggle.getAttribute("aria-label")!==aria)ui.referenceToggle.setAttribute("aria-label",aria);
    if(ui.referenceToggle.getAttribute("aria-pressed")!==String(active))ui.referenceToggle.setAttribute("aria-pressed",String(active));
  }

  function updatePresetLabel() {
    const name = PRESETS[state.preset].label;
    ui.tuningLabel.textContent = name + " · " + state.a4.toFixed(0) + " Hz";
    const customLabel=document.getElementById("v5-custom-tuning");
    if(customLabel)customLabel.textContent=PRESETS.custom.midi.map(noteForMidi).join(" · ");
    document.querySelectorAll("[data-tuner-preset]").forEach(button => {
      const active = button.dataset.tunerPreset === state.preset;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    stringButtons.forEach(button => {
      const index = Number(button.dataset.tunerString);
      const midi = presetMidi(index);
      const nameNode = button.querySelector("span");
      const smallNode = button.querySelector("small");
      if (nameNode) nameNode.textContent = noteForMidi(midi).replace(/\d+$/, "");
      if (smallNode) smallNode.textContent = (6 - index) + "ª";
      button.setAttribute("aria-label", "Selecionar corda " + noteForMidi(midi) + ", " + (6 - index) + "ª corda, " + frequencyForMidi(midi).toFixed(1) + " hertz");
    });
  }

  function verdict(kind,text,symbol){
    if(!ui.verdict)return;
    ui.verdict.dataset.kind=kind;
    if(ui.verdictText.textContent!==text)ui.verdictText.textContent=text;
    if(ui.verdictSymbol.textContent!==symbol)ui.verdictSymbol.textContent=symbol;
  }
  function refreshChecks(){
    stringButtons.forEach(b=>{const checked=confirmedStrings.has(Number(b.dataset.tunerString));b.classList.toggle("was-tuned",checked);b.setAttribute("aria-label",b.getAttribute("aria-label").replace(/, conferida$/,"")+(checked?", conferida":""));});
    if(ui.progress)ui.progress.textContent=confirmedStrings.size===6?"✓ Todas as 6 cordas conferidas":confirmedStrings.size+" de 6 cordas conferidas";
    ui.progress?.classList.toggle("all-tuned",confirmedStrings.size===6);
    root.querySelectorAll("[data-tuner-progress]").forEach(dot=>dot.classList.toggle("checked",confirmedStrings.has(Number(dot.dataset.tunerProgress))));
    const next=document.getElementById("tuner-next-string");if(next)next.disabled=state.preset==="chromatic"||confirmedStrings.size===6;
    if(!referenceSounds.size)updateReferenceLabel();

  }
  function clearChecks(){
    confirmedStrings.clear();lastConfirmedIndex=null;lastConfirmedAt=0;refreshChecks();
  }
  function resetReading(message) {
    displayTargetMidi=null;inTuneSince=0;candidatePitch=0;candidateFrames=0;candidateSince=0;lastOutOfTuneIndex=null;outOfTuneFrames=0;
    verdict("idle",stream?"Toque uma corda":"Ative o microfone","◎");

    ui.note.textContent = "--";
    ui.separator.hidden = true;
    ui.frequency.textContent = state.mode==="manual"&&state.selected!==null?"Alvo "+noteForMidi(presetMidi(state.selected)):"";
    ui.cents.textContent = "--";
    ui.instruction.textContent = "";
    ui.direction.textContent = message || (state.mode==="manual" && state.selected!==null ? "Toque a "+(6-state.selected)+"ª corda" : "Toque uma corda isolada");
    ui.signalState.textContent = stream ? "Microfone ativo" : "Aguardando corda";
    ui.meter.dataset.tunerState = "idle";
    latestCents = 0;
    if (ui.quality) ui.quality.textContent = "Clareza --%"; if (ui.qualityBar) ui.qualityBar.style.width = "0%";
    if (canvasContext) drawTunerCanvas(performance.now());
    ui.meter.classList.toggle("is-listening", Boolean(stream));
    inTuneSince = 0;
    tunedSignaled = false;
    pitchHistory.length = 0;
    smoothedFrequency = 0;
    oneEuro = { value: 0, derivative: 0, time: 0 };
    detectedStringIndex = pendingStringIndex = null; pendingStringFrames = 0; centsHistory.length = 0;
    stringPaths.forEach(path => path.classList.remove("active", "is-in-tune"));
    pegs.forEach(peg => peg.classList.remove("active", "is-in-tune"));
    stringIndicators.forEach(indicator => indicator.classList.remove("active", "is-in-tune"));
    stringButtons.forEach(button => button.classList.remove("active", "is-in-tune"));
    if (state.mode === "manual" && state.selected !== null) markSelectedString();
    refreshChecks();
  }

  function markSelectedString(tuned) {
    stringButtons.forEach(button => {
      const active = state.selected !== null && Number(button.dataset.tunerString) === state.selected;
      button.classList.toggle("active", active);
      if (!active || !tuned) button.classList.remove("is-in-tune");
      if (active && tuned) button.classList.add("is-in-tune");
    });
    stringPaths.forEach(path => {
      const active = Number(path.dataset.stringPath) === state.selected;
      path.classList.toggle("active", active);
      path.classList.toggle("is-in-tune", active && Boolean(tuned));
    });
    pegs.forEach(peg => {
      const active = state.selected !== null && Number(peg.dataset.peg) === state.selected;
      peg.classList.toggle("active", active);
      peg.classList.toggle("is-in-tune", active && Boolean(tuned));
    });
    stringIndicators.forEach(indicator => {
      const active = state.selected !== null && Number(indicator.dataset.stringIndicator) === state.selected;
      indicator.classList.toggle("active", active);
      indicator.classList.toggle("is-in-tune", active && Boolean(tuned));
    });
  }

  function markDetectedString(index, tuned) {
    stringButtons.forEach(button => {
      const active = index !== null && Number(button.dataset.tunerString) === index;
      button.classList.toggle("active", active);
      button.classList.toggle("is-in-tune", active && Boolean(tuned));
    });
    stringPaths.forEach(path => {
      const active = index !== null && Number(path.dataset.stringPath) === index;
      path.classList.toggle("active", active);
      path.classList.toggle("is-in-tune", active && Boolean(tuned));
    });
    pegs.forEach(peg => {
      const active = index !== null && Number(peg.dataset.peg) === index;
      peg.classList.toggle("active", active);
      peg.classList.toggle("is-in-tune", active && Boolean(tuned));
    });
    stringIndicators.forEach(indicator => {
      const active = index !== null && Number(indicator.dataset.stringIndicator) === index;
      indicator.classList.toggle("active", active);
      indicator.classList.toggle("is-in-tune", active && Boolean(tuned));
    });
  }

  function selectMode(mode) {
    const previous=state.selected??detectedStringIndex;
    state.mode = mode === "manual" ? "manual" : "auto";
    state.selected = state.mode==="manual" ? (previous??[0,1,2,3,4,5].find(i=>!confirmedStrings.has(i))??0) : null;
    updateModeCaption();
    updateFilterTargets();
    state.resumeAutoAfterManual = false;
    ui.autoToggle.classList.toggle("active", state.mode === "auto");
    ui.autoToggle.setAttribute("aria-checked", String(state.mode === "auto"));
    resetReading(state.mode === "manual" ? "Toque uma corda ou ative Auto" : "Toque uma corda ou ative o microfone");
    savePreferences();
  }

  function updatePreset(presetName) {
    if (!Object.prototype.hasOwnProperty.call(PRESETS, presetName)) return;
    clearChecks();
    state.preset = presetName;
    if(presetName==="chromatic"){state.mode="auto";ui.autoToggle.classList.add("active");ui.autoToggle.setAttribute("aria-checked","true");state.selected=null;}
    else state.selected=state.mode==="manual"?state.selected??0:null;
    updateModeCaption();
    updateFilterTargets();
    state.resumeAutoAfterManual = false;
    updatePresetLabel();
    resetReading("Toque uma corda ou ative o microfone");
    savePreferences();
  }

  function showTarget(index, message) {
    const midi = presetMidi(index);
    const frequency = frequencyForMidi(midi);
    ui.note.textContent = noteForMidi(midi);
    ui.separator.hidden = false;
    ui.frequency.textContent = frequency.toFixed(1) + " Hz";
    ui.cents.textContent = "REF";
    verdict("reference","Som de referência","♪");
    ui.instruction.textContent = "Referência";
    ui.direction.textContent = message || "Som do violão de nylon";
    ui.signalState.textContent = "Corda " + (6 - index) + " \u00b7 " + Math.round(frequency) + " Hz";
    ui.meter.dataset.tunerState = "reference";
    latestCents = 0;
    if (ui.quality) ui.quality.textContent = "Clareza --%";
    if (canvasContext) drawTunerCanvas(performance.now());
  }

  function stopReferenceSounds() {
    referenceRequest++;
    if (referenceAnimationFrame) cancelAnimationFrame(referenceAnimationFrame);
    referenceAnimationFrame = 0;
    referenceSounds.forEach(sound => {
      if (sound.timer) window.clearTimeout(sound.timer);
      sound.nodes.forEach(node => {
        try { node.stop(); } catch (_) { /* Oscillator may already have ended. */ }
        try { node.disconnect(); } catch (_) { /* Disconnected during cleanup. */ }
      });
      sound.connections.forEach(node => {
        try { node.disconnect(); } catch (_) { /* Disconnected during cleanup. */ }
      });
    });
    referenceSounds.clear();
    referenceMuteUntil=performance.now()+150;
    if (ui.referenceToggle) {
      updateReferenceLabel(false);
    }
  }

  async function playReference(index) {
    stopReferenceSounds();
    const frequency = frequencyForMidi(presetMidi(index));
    const requestToken = ++referenceRequest;
    try {
      if(!stream)setAudioSessionType("playback");
      const context = await resumeAudioContext();
      await window.CifraNylon.prepare(context);
      if (requestToken !== referenceRequest || root.classList.contains("hidden")) return;
      const now = context.currentTime;
      referenceMuteUntil = performance.now()+3100;
      const master = context.createGain();
      master.gain.setValueAtTime(0.8, now);
      const output = window.CifraGuitarSynth.createOutput(context, master);
      const source = context.createBufferSource();
      const voiceGain = context.createGain();
      source.buffer = window.CifraGuitarSynth.renderGuitarStringBuffer(context, frequency, {stringIndex:index});
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(0.8, now + 0.009);
      voiceGain.gain.setValueAtTime(0.8, now + 2.5);
      voiceGain.gain.linearRampToValueAtTime(0.0001, now + 2.8);
      source.connect(voiceGain);
      voiceGain.connect(output.input);
      source.start(now);
      source.stop(now + Math.min(2.85,source.buffer.duration));
      const sound = {
        nodes: [source],
        connections: [voiceGain, master].concat(output.nodes),
        timer: 0,
        ended: 0
      };
      referenceSounds.add(sound);
      if (!stream && !referenceAnimationFrame) referenceAnimationFrame = requestAnimationFrame(animateReferenceVibration);
      if (ui.referenceToggle && !ui.referenceToggle.hidden) {
        updateReferenceLabel(true,index);
      }
      source.addEventListener("ended", () => {
          sound.ended++;
          try { source.disconnect(); } catch (_) { /* Already disconnected. */ }
          if (sound.ended === 1) {
            if (sound.timer) window.clearTimeout(sound.timer);
            sound.connections.forEach(node => {
              try { node.disconnect(); } catch (_) { /* Natural end cleanup. */ }
            });
            referenceSounds.delete(sound);
            if (!referenceSounds.size && ui.referenceToggle) {
              updateReferenceLabel(false);
            }
          }
        }, { once: true });
      sound.timer = window.setTimeout(() => {
        referenceSounds.delete(sound);
        sound.connections.forEach(node => {
          try { node.disconnect(); } catch (_) { /* Natural end cleanup. */ }
        });
        if (!referenceSounds.size && ui.referenceToggle) {
          updateReferenceLabel(false);
        }
      }, 3100);
      showTarget(index);
    } catch (error) {
      console.error("Falha ao reproduzir o tom de referência:", error);
      setStatus("Não foi possível iniciar o áudio de referência neste navegador.", true);
    }
  }

  function animateReferenceVibration(now) {
    if (!referenceSounds.size || stream) {
      referenceAnimationFrame = 0;
      return;
    }
    updateStringVibration(now);
    referenceAnimationFrame = requestAnimationFrame(animateReferenceVibration);
  }

  function selectString(index,playIfMuted=true) {
    if(!Number.isInteger(index)||index<0||index>5)return;
    state.mode="manual";state.selected=index;
    stopReferenceSounds();resetReading("Toque a "+(6-index)+"ª corda");
    updateModeCaption();updateFilterTargets();
    ui.autoToggle.classList.remove("active");ui.autoToggle.setAttribute("aria-checked","false");
    markSelectedString(false);updateReferenceLabel(false,index);
    savePreferences();
    if(stream||!playIfMuted){verdict("idle","Toque a "+(6-index)+"ª corda","◎");ui.direction.textContent="Alvo: "+noteForMidi(presetMidi(index));}
    else{showTarget(index,"Som do violão de nylon");playReference(index);}
  }

  function setNeedle(cents) { latestCents = Math.abs(cents) < .03 ? 0 : cents; drawTunerCanvas(performance.now()); }

  function tunedPulse() {
    if (pulseTimer) window.clearTimeout(pulseTimer);
    root.classList.add("tuner-tuned-pulse");
    if(state.signal&&navigator.vibrate)try{navigator.vibrate(35)}catch(_){}
    pulseTimer = window.setTimeout(() => {
      pulseTimer = 0;
      root.classList.remove("tuner-tuned-pulse");
    }, 650);
    if (!state.signal || !audioContext || audioContext.state !== "running") return;
    try {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const now = audioContext.currentTime;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.035, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.13);
      oscillator.addEventListener("ended", () => {
        try { oscillator.disconnect(); gain.disconnect(); } catch (_) { /* Short confirmation tone ended. */ }
      }, { once: true });
    } catch (error) {
      console.warn("Não foi possível reproduzir o sinal de afinação:", error);
    }
  }

  function updatePitchDisplay(frequency, now, confidence) {
    let targetMidi, stringIndex, note, rawCents;
    if(state.mode==="manual"&&state.selected===null)return;
    if(state.mode==="manual"){
      stringIndex=state.selected;targetMidi=presetMidi(stringIndex);note={note:noteForMidi(targetMidi)};
      rawCents=1200*Math.log2(frequency/frequencyForMidi(targetMidi));
    }else if(state.preset==="chromatic"){
      note=noteForFrequency(frequency);targetMidi=note.midi;rawCents=note.cents;stringIndex=nearestStringIndex(frequency);
      detectedStringIndex=stringIndex;
    }else{
      // A stable candidate has already passed the pitch gate: never give advice using the previous string.
      stringIndex=nearestStringIndex(frequency);detectedStringIndex=stringIndex;targetMidi=presetMidi(stringIndex);
      note={note:noteForMidi(targetMidi)};rawCents=1200*Math.log2(frequency/frequencyForMidi(targetMidi));
    }
    if(!referenceSounds.size)updateReferenceLabel(false,stringIndex);
    if(displayTargetMidi!==targetMidi){displayTargetMidi=targetMidi;oneEuro={value:rawCents,derivative:0,time:0};inTuneSince=0;tunedSignaled=false;centsHistory.length=0;}
    const cents = updateOneEuro(rawCents, now); latestCents = Math.abs(cents) < .03 ? 0 : cents; frequency = frequencyForMidi(targetMidi) * Math.pow(2, cents / 1200);
    const observed = noteForFrequency(frequency), correctOctave = Math.floor(observed.midi / 12) === Math.floor(targetMidi / 12);
    if (state.preset !== "chromatic" && !correctOctave && Math.abs(cents) > 70) { inTuneSince = 0; tunedSignaled = false; ui.note.textContent = observed.note; ui.separator.hidden = false; ui.frequency.textContent = frequency.toFixed(1) + " Hz"; ui.cents.textContent = "--"; verdict("near","Confira a oitava","!");ui.instruction.textContent = "Confira a oitava"; ui.direction.textContent = "Harm\u00f4nico detectado; toque a corda solta"; ui.signalState.textContent = "SINAL DE HARM\u00d4NICO"; ui.meter.dataset.tunerState = "harmonic"; markDetectedString(null,false); drawTunerCanvas(now); return; }
    const tunedNow = Math.abs(cents) <= state.tolerance && Math.abs(rawCents)<=state.tolerance;
    if (tunedNow) { if (!inTuneSince) inTuneSince = now; } else { inTuneSince = 0; tunedSignaled = false; }
    const stable = tunedNow && now - inTuneSince >= 220;
    const newlyConfirmed=stable&&!confirmedStrings.has(stringIndex);
    if((state.preset!=="chromatic"||state.mode==="manual")&&stable) {const added=!confirmedStrings.has(stringIndex);confirmedStrings.add(stringIndex);lastConfirmedIndex=stringIndex;lastConfirmedAt=now;if(added)refreshChecks();}
    if(confirmedStrings.has(stringIndex)&&Math.abs(rawCents)>state.tolerance+4&&Math.abs(cents)>state.tolerance+4){
      if(lastOutOfTuneIndex!==stringIndex){lastOutOfTuneIndex=stringIndex;outOfTuneFrames=0;}
      if(++outOfTuneFrames>=3){confirmedStrings.delete(stringIndex);refreshChecks();}
    }else{lastOutOfTuneIndex=null;outOfTuneFrames=0;}
    if (stable && !tunedSignaled) { tunedSignaled = true; if(newlyConfirmed||state.preset==="chromatic")tunedPulse(); }
    let tunerState, instruction; if (cents <= -35) { tunerState = "flat-strong"; instruction = "Aperte bem a corda \u2191"; } else if (cents <= -10) { tunerState = "flat"; instruction = "Aperte um pouco \u2191"; } else if (cents < -3.5) { tunerState = "flat-near"; instruction = "Quase l\u00e1, suba de leve \u2191"; } else if (cents <= 3.5) { tunerState = "in-tune"; instruction = "Afinada! \u2713"; } else if (cents <= 12) { tunerState = "sharp-near"; instruction = "Quase l\u00e1, solte de leve \u2193"; } else if (cents <= 35) { tunerState = "sharp"; instruction = "Solte a corda \u2193"; } else if (cents <= 70) { tunerState = "sharp-strong"; instruction = "Solte bem a corda \u2193"; } else if (correctOctave && confidence >= .86) { tunerState = "sharp-danger"; instruction = "Afrouxe a corda agora sen\u00e3o pode quebrar! \u26a0"; } else { tunerState = "sharp-strong"; instruction = "Solte bem a corda \u2193"; }
    ui.note.textContent = note.note; ui.separator.hidden = false; ui.frequency.textContent = frequency.toFixed(1) + " Hz"; ui.cents.textContent = (cents > 0 ? "+" : "") + cents.toFixed(1) + " c"; ui.instruction.textContent = stable?"Afinação confirmada (±"+state.tolerance+" cents)":tunedNow?"Segure a nota por um instante":instruction;
    ui.direction.textContent=stable?"No tom · margem ±"+state.tolerance+" cents":tunedNow?"Mantenha a nota estável":(state.mode==="auto"&&state.preset==="chromatic"?"Cromático":"Corda "+(6-stringIndex)+"ª")+" · "+(rawCents<0?"grave demais":"aguda demais");
    if(stable)verdict("tuned",state.preset==="chromatic"&&state.mode==="auto"?"AFINADA!":(6-stringIndex)+"ª CORDA AFINADA!","✓");
    else if(tunedNow)verdict("near","No centro · mantenha a nota","◎");
    else if(rawCents<0)verdict("flat","APERTE a corda","↑");
    else verdict("sharp","AFROUXE a corda","↓");
    ui.signalState.textContent = stable ? "Afinada" : "Sinal detectado"; ui.meter.dataset.tunerState = stable ? "in-tune" : tunerState==="in-tune"?"checking":tunerState; if (state.mode === "manual") markSelectedString(stable); else markDetectedString(stringIndex,stable); if (stable) ui.note.setAttribute("aria-label",note.note+", afinada"); else ui.note.removeAttribute("aria-label");
    centsHistory.push({ time: now, cents }); while (centsHistory.length && now - centsHistory[0].time > 2200) centsHistory.shift();
  }
  function processPitchFrame(frame, now) {
    if (!stream || !frame || frame.length < analysisWindowSize) return;
    let sum=0;for(const x of frame)sum+=x*x;
    const rms=Math.sqrt(sum/frame.length), settings=sensitivitySettings();
    const reject=(message)=>{
      candidatePitch=0;candidateFrames=0;candidateSince=0;inTuneSince=0;tunedSignaled=false;lastOutOfTuneIndex=null;outOfTuneFrames=0;signalRms=0;updateDiagnostic();
      if(lastConfirmedIndex!==null && now-lastConfirmedAt<1800 && ui.verdict?.dataset.kind==="tuned")return;
      if(now-lastPitchAt>450 && ui.note.textContent!=="--")resetReading(message||"Toque uma corda isolada");
    };
    if(referenceSounds.size||now<referenceMuteUntil){signalRms=0;updateDiagnostic();return;}
    if(!noiseCalibrationStarted)noiseCalibrationStarted=now;
    if(now-noiseCalibrationStarted<450){ui.signalState.textContent="Calibrando filtro";noiseSamples.push(rms);const sorted=noiseSamples.slice().sort((a,b)=>a-b);noiseFloor=Math.max(.00015,Math.min(.035,sorted[Math.floor((sorted.length-1)*.22)]));reject("Calibrando o ruído do ambiente");return;}
    if(ui.signalState.textContent==="Calibrando filtro")ui.signalState.textContent="Aguardando corda";
    const gate=Math.max(settings.minRms,noiseFloor*settings.gate);
    if(rms<gate){
      noiseFloor=Math.max(.00015,Math.min(.035,noiseFloor*.99+rms*.01));
      reject();previousRms=rms;return;
    }
    if(previousRms>settings.minRms && rms>previousRms*2.7)attackIgnoreUntil=now+30;
    previousRms=rms;
    if(now<attackIgnoreUntil){reject();return;}
    const refs=(state.mode==="manual"&&state.selected!==null?[presetMidi(state.selected)]:[]).map(frequencyForMidi);
    const reading=mpmFrequency(frame,audioContext.sampleRate,.91,settings.clarity,refs);
    if(!reading||reading.frequency<55||reading.frequency>1100){
      noiseFloor=Math.max(.00015,Math.min(.035,noiseFloor*.997+Math.min(rms,.035)*.003));
      reject("Ruído ignorado · toque uma corda");return;
    }
    if(state.preset!=="chromatic"){
      const index=state.mode==="manual"?state.selected:nearestStringIndex(reading.frequency);
      if(index===null||Math.abs(1200*Math.log2(reading.frequency/frequencyForMidi(presetMidi(index))))>280){reject("Toque a corda solta");return;}
    }
    const drift=candidatePitch?Math.abs(1200*Math.log2(reading.frequency/candidatePitch)):Infinity;
    if(drift>16){inTuneSince=0;tunedSignaled=false;lastOutOfTuneIndex=null;outOfTuneFrames=0;if(now-lastPitchAt>450&&ui.note.textContent!=="--"&&!(ui.verdict?.dataset.kind==="tuned"&&now-lastConfirmedAt<1800))resetReading("Sinal instável · toque uma corda isolada");candidatePitch=reading.frequency;candidateFrames=1;candidateSince=now;signalRms=0;updateDiagnostic();return;}
    candidatePitch=(candidatePitch+reading.frequency)/2;candidateFrames++;
    if(candidateFrames<settings.frames||now-candidateSince<75){signalRms=0;updateDiagnostic();return;}
    lastPitchAt=now;signalRms=rms;smoothedFrequency=reading.frequency;updateDiagnostic();
    ui.quality.textContent="Clareza "+Math.round(reading.confidence*100)+"%";
    ui.quality.style.setProperty("--quality",Math.round(reading.confidence*100)+"%");
    if(ui.qualityBar)ui.qualityBar.style.width=Math.round(reading.confidence*100)+"%";
    updatePitchDisplay(reading.frequency,now,reading.confidence);
  }

  function processAudioFrame(now) {
    if (!stream) { animationFrame = 0; return; }
    animationFrame = requestAnimationFrame(processAudioFrame);
    updateStringVibration(now);
    drawTunerCanvas(now);
    if (!analyser || now - lastCaptureAt < 20) { updateDiagnostic(); return; }
    lastCaptureAt = now;
    analyser.getFloatTimeDomainData(fallbackBuffer);
    const start = Math.max(0, fallbackBuffer.length - analysisWindowSize);
    sampleBuffer.set(fallbackBuffer.subarray(start, start + analysisWindowSize));
    processPitchFrame(sampleBuffer, now);
  }

  function updateStringVibration(now) {
    const referenceActive = referenceSounds.size > 0;
    const amplitude = Math.min(1.6, signalRms * 85 || (referenceActive ? 0.55 : 0));
    const phase = now * 0.045;
    stringPaths.forEach(path => {
      const active = path.classList.contains("active");
      const offset = active && (stream && signalRms > 0 || referenceActive) ? Math.sin(phase) * amplitude : 0;
      path.setAttribute("transform", "translate(" + offset.toFixed(2) + " 0)");
    });
  }

  async function requestWakeLockForTuner(token) {
    if (!navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (token !== generation || !stream) {
        await lock.release();
        return;
      }
      wakeLock = lock;
      lock.addEventListener("release", () => {
        if (wakeLock === lock) wakeLock = null;
      }, { once: true });
    } catch (error) {
      console.warn("Wake Lock do afinador indisponível:", error);
    }
  }

  function releaseWakeLock() {
    const lock = wakeLock;
    wakeLock = null;
    if (!lock) return;
    try {
      Promise.resolve(lock.release()).catch(error => console.warn("Falha liberando Wake Lock:", error));
    } catch (error) {
      console.warn("Falha liberando Wake Lock:", error);
    }
  }

  function updateMicButton(active) {
    ui.micToggle.classList.toggle("is-listening", active);
    root.classList.toggle("is-listening", active);
    ui.micToggle.querySelector("span").textContent = active ? "Ouvindo · Pausar" : "Ativar microfone";
    ui.meter.classList.toggle("is-listening", active);
  }

  function stopMicrophone(announce) {
    generation++;
    if (watchdogTimer) window.clearTimeout(watchdogTimer);
    watchdogTimer = 0;
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    const hadStream = Boolean(stream);
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    setAudioSessionType("auto");
    if (workletNode) { workletNode.port.onmessage = null; workletNode.disconnect(); workletNode = null; }
    if (silentGain) { silentGain.disconnect(); silentGain = null; }
    if (source) { source.disconnect(); source = null; }
    if (analyser) { try { analyser.disconnect(); } catch (_) {} analyser = null; } filters.forEach(filter => { try { filter.disconnect(); } catch (_) {} }); filters = []; fallbackBuffer = null; workletRing = null;
    releaseWakeLock();
    signalRms = 0;
    stringPaths.forEach(path => path.removeAttribute("transform"));
    updateMicButton(false);
    stopReferenceSounds();
    if (audioContext && audioContext.state !== "closed") {
      const context = audioContext;
      audioContext = null;
      context.close().catch(error => console.warn("Falha encerrando o áudio do afinador:", error));
    } else {
      audioContext = null;
    }
    resetReading(announce === false ? "Afinador pausado" : "Microfone desligado");
    if (announce !== false) setStatus("Microfone pausado. Os tons de referência continuam disponíveis.", false);
    else if (hadStream) setStatus("Microfone pausado. Toque em Ativar microfone para continuar.", false);
  }

  async function startMic() {
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
      setStatus("[etapa:suporte] Contexto inseguro ou API indisponível (" + location.protocol + ")", true);
      return;
    }
    const token = ++generation;
    updateMicButton(true);
    ui.micToggle.querySelector("span").textContent = "Solicitando permissão...";
    setStatus("Solicitando permissão do microfone...", false);
    const reportError = (stage, error) => {
      if (token !== generation) return;
      if (watchdogTimer) window.clearTimeout(watchdogTimer);
      watchdogTimer = 0;
      if (stream) stream.getTracks().forEach(track => track.stop());
      stream = null;
      if (workletNode) { workletNode.port.onmessage = null; workletNode.disconnect(); workletNode = null; }
      if (silentGain) { silentGain.disconnect(); silentGain = null; }
      if (source) { source.disconnect(); source = null; }
      if (analyser) { try { analyser.disconnect(); } catch (_) {} analyser = null; }
      filters.forEach(filter => { try { filter.disconnect(); } catch (_) {} });
      filters = [];
      fallbackBuffer = null;
      workletRing = null;
      captureEngine = "Analyser";
      if (audioContext && audioContext.state !== "closed") audioContext.close().catch(() => {});
      audioContext = null;
      setAudioSessionType("auto");
      updateMicButton(false);
      const detail = (error && error.name || "Error") + ": " + (error && error.message || String(error));
      console.warn("[etapa:" + stage + "] " + detail, error);
      resetReading("Use o modo manual ou tente ativar novamente");
      setStatus("[etapa:" + stage + "] " + detail, true);
      ui.signalState.textContent = "Microfone indispon\u00edvel";
      updateDiagnostic();
    };

    try {
      if ("audioSession" in navigator) {
        const configured = setAudioSessionType("play-and-record");
        if (!configured && navigator.audioSession.type !== "play-and-record") throw new Error("Não foi possível configurar play-and-record.");
      }
    } catch (error) {
      reportError("audioSession", error);
      return;
    }

    let context = null;
    let resumePromise = null;
    let contextStartError = null;
    try {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio API indisponível.");
      context = getAudioContext();
      if (context.state === "suspended" || context.state === "interrupted") {
        resumePromise = context.resume();
        Promise.resolve(resumePromise).catch(() => {});
      }
    } catch (error) {
      contextStartError = error;
    }

    let requestedStream;
    try {
      requestedStream = await mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (_) {
      if (token !== generation) return;
      try { requestedStream = await mediaDevices.getUserMedia({ audio: true }); }
      catch (error) { reportError("getUserMedia", error); return; }
    }
    if (token !== generation || !root.isConnected || root.classList.contains("hidden")) {
      requestedStream.getTracks().forEach(track => track.stop());
      return;
    }
    stream = requestedStream;
    const audioTracks = typeof requestedStream.getAudioTracks === "function" ? requestedStream.getAudioTracks() : requestedStream.getTracks();
    if (!audioTracks.some(track => track.readyState === "live" && track.enabled && !track.muted)) {
      reportError("mediaStream", new Error("Nenhuma faixa de microfone está ativa (readyState/enabled/muted)."));
      return;
    }

    try {
      if (contextStartError) throw contextStartError;
      if (resumePromise) await resumePromise;
      if (context.state === "suspended" || context.state === "interrupted") await context.resume();
      if (context.state !== "running") throw new Error("AudioContext permaneceu em estado " + context.state + ".");
      audioContext = context;
      const sampleRate = context.sampleRate;
      analysisWindowSize = sampleRate >= 48000 ? 6144 : 4096;
      sampleBuffer = new Float32Array(analysisWindowSize);
      source = context.createMediaStreamSource(stream);
      const highPass = context.createBiquadFilter();
      highPass.type = "highpass";
      highPass.frequency.value = 55;
      highPass.Q.value = .707;
      const lowPass = context.createBiquadFilter();
      lowPass.type = "lowpass";
      lowPass.frequency.value = 1400;
      lowPass.Q.value = .707;
      filters = [highPass, lowPass];
      updateFilterTargets();
      source.connect(highPass);
      highPass.connect(lowPass);
      silentGain = context.createGain();
      silentGain.gain.value = 0;
      silentGain.connect(context.destination);
      let useWorklet = false;
      lastWorkletFrameAt = 0;
      captureEngine = "Worklet";

      const activateAnalyser = () => {
        if (workletNode) { workletNode.port.onmessage = null; workletNode.disconnect(); workletNode = null; }
        if (analyser) { try { analyser.disconnect(); } catch (_) {} }
        analyser = context.createAnalyser();
        analyser.fftSize = 8192;
        analyser.smoothingTimeConstant = 0;
        fallbackBuffer = new Float32Array(analyser.fftSize);
        lowPass.connect(analyser);
        analyser.connect(silentGain);
        captureEngine = "Analyser";
        updateDiagnostic();
      };

      if (context.audioWorklet && typeof window.AudioWorkletNode === "function") {
        try {
          await context.audioWorklet.addModule(new URL("./js/tuner-worklet.js", location.href));
          workletNode = new AudioWorkletNode(context, "cifracheck-tuner-capture", {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [1],
            processorOptions: { frameSize: analysisWindowSize, hopSize: 1024 }
          });
          workletRing = new Float32Array(analysisWindowSize);
          workletWriteIndex = 0;
          workletSamplesSeen = 0;
          workletNode.port.onmessage = event => {
            if (token !== generation || !stream) return;
            const chunk = event.data;
            if (!chunk || !chunk.length) return;
            lastWorkletFrameAt = performance.now();
            if (watchdogTimer) window.clearTimeout(watchdogTimer);
            watchdogTimer = 0;
            let chunkEnergy = 0;
            for (let i = 0; i < chunk.length; i++) {
              const sample = Number.isFinite(chunk[i]) ? chunk[i] : 0;
              chunkEnergy += sample * sample;
              workletRing[workletWriteIndex] = sample;
              workletWriteIndex = (workletWriteIndex + 1) % analysisWindowSize;
              workletSamplesSeen++;
            }
            // Raw microphone energy is not a recognized instrument signal.
            if (workletSamplesSeen >= analysisWindowSize) {
              const frame = new Float32Array(analysisWindowSize);
              const tail = analysisWindowSize - workletWriteIndex;
              frame.set(workletRing.subarray(workletWriteIndex), 0);
              if (workletWriteIndex) frame.set(workletRing.subarray(0, workletWriteIndex), tail);
              processPitchFrame(frame, performance.now());
            }
          };
          lowPass.connect(workletNode);
          workletNode.connect(silentGain);
          useWorklet = true;
        } catch (workletError) {
          console.warn("AudioWorklet falhou; usando AnalyserNode:", workletError);
          activateAnalyser();
        }
      } else {
        activateAnalyser();
      }

      noiseCalibrationStarted = performance.now();
      noiseSamples = [];
      noiseFloor = .001;
      candidatePitch=0;candidateFrames=0;candidateSince=0;referenceMuteUntil=0;
      previousRms = 0;
      attackIgnoreUntil = 0;
      oneEuro = { value: 0, derivative: 0, time: 0 };
      lastCaptureAt = 0;
      lastPitchAt = 0;
      updateMicButton(true);
      setStatus("Microfone ativo. Toque uma corda isolada para melhor precisão.", false);
      ui.signalState.textContent = useWorklet ? "Worklet · aguardando sinal" : "Analyser · 8192 amostras";
      ui.meter.classList.add("is-listening");
      requestWakeLockForTuner(token);
      animationFrame = requestAnimationFrame(processAudioFrame);
      updateDiagnostic();
      if (useWorklet) {
        watchdogTimer = window.setTimeout(() => {
          if (token !== generation || !stream || captureEngine !== "Worklet" || lastWorkletFrameAt) return;
          console.warn("AudioWorklet sem frames em 600 ms; ativando AnalyserNode.");
          try { activateAnalyser(); setStatus("Worklet sem frames; captura AnalyserNode ativa.", false); }
          catch (error) { reportError("audioCtx", error); }
        }, 600);
      }
    } catch (error) {
      reportError("audioCtx", error);
    }
  }

  function closeTuningSheet() {
    ui.sheet.classList.add("hidden");
    ui.tuningOpen.focus({ preventScroll: true });
  }

  function stop() {
    if (ui.sheet && !ui.sheet.classList.contains("hidden")) ui.sheet.classList.add("hidden");
    if (!stream && !audioContext && !wakeLock && !referenceSounds.size && !animationFrame && !ui.micToggle.classList.contains("is-listening")) return;
    stopMicrophone(false);
    if (pulseTimer) window.clearTimeout(pulseTimer);
    pulseTimer = 0;
    root.classList.remove("tuner-tuned-pulse");
  }

  resizeTunerCanvas();
  updatePresetLabel();
  ui.sensitivity.value = state.sensitivity;
  ui.a4Range.value = String(state.a4);
  ui.a4Output.value = state.a4.toFixed(1).replace(/\.0$/, "") + " Hz";
  ui.signalToggle.checked = state.signal;
  selectMode(state.mode);
  markSelectedString(false);

  const customInput=document.getElementById("v5-tuning-input"),customSave=document.getElementById("v5-tuning-save");
  if(customInput&&customSave){
    customInput.value=PRESETS.custom.midi.map(noteForMidi).join(" ");
    customSave.addEventListener("click",()=>{
      const tokens=customInput.value.trim().split(/[\s,;]+/);const pitches={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
      const midi=tokens.map(n=>{const m=n.match(/^([A-Ga-g])([#b]?)([1-5])$/);return m?12*(Number(m[3])+1)+pitches[m[1].toUpperCase()]+(m[2]==="#"?1:m[2]==="b"?-1:0):NaN});
      const status=document.getElementById("v5-tuning-status");
      if(midi.length!==6||midi.some(x=>!Number.isInteger(x)||x<33||x>76)){status.textContent="Informe seis notas entre A1 e E5, com oitava (ex.: D2 A2 D3 G3 B3 E4).";return}
      PRESETS.custom.midi=midi;updatePreset("custom");status.textContent="Afinação personalizada salva.";
    });
  }
  ui.tuningOpen.addEventListener("click", () => {
    ui.sheet.classList.remove("hidden");
    const selectedPreset = ui.sheet.querySelector('[data-tuner-preset="' + state.preset + '"]');
    if (selectedPreset) selectedPreset.focus({ preventScroll: true });
  });
  ui.sheet.addEventListener("click", event => {
    if (event.target === ui.sheet || event.target.closest("[data-tuner-sheet-close]")) {
      closeTuningSheet();
      return;
    }
    const presetButton = event.target.closest("[data-tuner-preset]");
    if (presetButton) {
      updatePreset(presetButton.dataset.tunerPreset);
      return;
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !ui.sheet.classList.contains("hidden")) closeTuningSheet();
  });
  const toleranceSelect=document.getElementById("tuner-tolerance");toleranceSelect.value=String(state.tolerance);
  toleranceSelect.addEventListener("change",()=>{state.tolerance=Number(toleranceSelect.value);clearChecks();resetReading("Precisão atualizada");savePreferences();});
  document.getElementById("tuner-recalibrate")?.addEventListener("click",()=>{noiseCalibrationStarted=0;noiseFloor=.001;noiseSamples=[];previousRms=0;resetReading("Filtro recalibrado. Aguarde um instante sem tocar.");closeTuningSheet();if(stream)ui.signalState.textContent="Calibrando filtro";});
  document.getElementById("tuner-next-string")?.addEventListener("click",()=>{const start=(state.selected??detectedStringIndex??-1)+1;const next=Array.from({length:6},(_,i)=>(start+i)%6).find(i=>!confirmedStrings.has(i));if(next!==undefined)selectString(next,false);});
  pegs.forEach(peg=>peg.addEventListener("click",()=>selectString(Number(peg.dataset.peg))));
  ui.sensitivity.addEventListener("change", () => { state.sensitivity = ui.sensitivity.value; savePreferences(); resetReading("Sensibilidade atualizada"); });
  ui.a4Range.addEventListener("input", () => {
    clearChecks();
    state.a4 = Number(ui.a4Range.value);
    updateFilterTargets();
    ui.a4Output.value = state.a4.toFixed(1).replace(/\.0$/, "") + " Hz";
    updatePresetLabel();
    resetReading("Toque uma corda para continuar");
    savePreferences();
  });
  ui.signalToggle.addEventListener("change", () => {
    state.signal = ui.signalToggle.checked;
    savePreferences();
  });
  ui.autoToggle.addEventListener("click", () => selectMode(state.mode === "auto" ? "manual" : "auto"));
  stringButtons.forEach(button => button.addEventListener("click", () => selectString(Number(button.dataset.tunerString))));
  document.getElementById("tuner-reset-checks")?.addEventListener("click",()=>{clearChecks();resetReading("Conferência reiniciada");});
  ui.referenceToggle.addEventListener("click", () => {
    if (referenceSounds.size) stopReferenceSounds();
    else playReference(state.selected??detectedStringIndex??[0,1,2,3,4,5].find(i=>!confirmedStrings.has(i))??0);
  });
  if (ui.micToggle.dataset.listenerBound !== "true") {
    ui.micToggle.addEventListener("click", () => {
      if (stream || ui.micToggle.classList.contains("is-listening")) stopMicrophone(true);
      else startMic().catch(error => {
        updateMicButton(false);
        setStatus("[etapa:audioCtx] " + (error && error.name || "Error") + ": " + (error && error.message || String(error)), true);
      });
    });
    ui.micToggle.dataset.listenerBound = "true";
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (stream || ui.micToggle.classList.contains("is-listening"))) stopMicrophone(false);
  });
  window.addEventListener("pagehide", stop);
  new MutationObserver(() => {
    if (root.classList.contains("hidden") && (stream || audioContext || wakeLock || referenceSounds.size || ui.micToggle.classList.contains("is-listening"))) stop();
  }).observe(root, { attributes: true, attributeFilter: ["class"] });

  window.GuitarTuner = { stop, mounted: true };
})();
