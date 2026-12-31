// Pitch is estimated from the periodic signal, not from the requested string.
// The target never creates an artificial lower octave: it must have acoustic evidence.
function mpmFrequency(data, sampleRate, peakThreshold = .9, minimumClarity = .78, octaveReferences = []) {
  if (!data || data.length < 512 || !(sampleRate > 0)) return null;
  const stride = Math.max(1, Math.round(sampleRate / 24000));
  const rate = sampleRate / stride, size = Math.floor(data.length / stride);
  const minLag = Math.max(2, Math.floor(rate / 1100));
  const maxLag = Math.min(Math.ceil(rate / 43), Math.floor(size / 3));
  if (maxLag <= minLag + 4) return null;

  const centered = new Float64Array(size);
  let mean = 0;
  for (let i = 0; i < size; i++) {
    let sum = 0;
    for (let j = 0; j < stride; j++) sum += data[i * stride + j];
    centered[i] = sum / stride;
    mean += centered[i];
  }
  mean /= size;
  const energies = new Float64Array(size + 1);
  for (let i = 0; i < size; i++) {
    centered[i] -= mean;
    energies[i + 1] = energies[i] + centered[i] * centered[i];
  }
  if (energies[size] < 1e-15) return null;
  const nsdf = new Float64Array(maxLag + 2);
  // Normalized autocorrelation is insensitive to the natural pluck decay. A
  // cumulative energy sum keeps the lag search on the main thread inexpensive.
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    let correlation = 0, limit = size - tau;
    for (let i = 0; i < limit; i++) correlation += centered[i] * centered[i + tau];
    const energy = Math.sqrt(energies[limit] * (energies[size] - energies[tau]));
    nsdf[tau] = energy > 1e-16 ? correlation / energy : 0;
  }
  let cursor = 1;
  while (cursor < maxLag && nsdf[cursor] > 0) cursor++;
  while (cursor < maxLag && nsdf[cursor] <= 0) cursor++;
  const peaks = [];
  function peakAt(tau) {
    const left = nsdf[tau - 1], center = nsdf[tau], right = nsdf[tau + 1];
    const denominator = left - 2 * center + right;
    const delta = Math.abs(denominator) > 1e-12
      ? Math.max(-.5, Math.min(.5, .5 * (left - right) / denominator)) : 0;
    return { tau: tau + delta, frequency: rate / (tau + delta), confidence: Math.min(1, center - .25 * (left - right) * delta) };
  }
  for (let tau = Math.max(cursor + 1, minLag); tau <= maxLag; tau++) {
    if (nsdf[tau] >= nsdf[tau - 1] && nsdf[tau] > nsdf[tau + 1]) peaks.push(peakAt(tau));
  }
  if (!peaks.length) return null;
  const best = Math.max(...peaks.map(peak => peak.confidence));
  let selected = peaks.find(peak => peak.confidence >= Math.max(minimumClarity, peakThreshold * best));
  if (!selected) return null;

  // Hann-tapered partial power; a longer autocorrelation period is accepted
  // only if a partial NOT belonging to the shorter period is present. This
  // resolves strong octave/third harmonics without inventing a fundamental
  // from a pure tone near another guitar string (in Auto or Manual).
  const tapered = new Float64Array(size);
  let taperedEnergy = 0;
  for (let i = 0; i < size; i++) {
    tapered[i] = centered[i] * .5 * (1 - Math.cos(2 * Math.PI * i / (size - 1)));
    taperedEnergy += tapered[i] * tapered[i];
  }
  function powerAt(frequency) {
    const omega = 2 * Math.PI * frequency / rate;
    const cs = Math.cos(omega), sn = Math.sin(omega);
    let r = 1, q = 0, real = 0, imag = 0;
    for (let i = 0; i < size; i++) {
      real += tapered[i] * r; imag += tapered[i] * q;
      const next = r * cs - q * sn; q = q * cs + r * sn; r = next;
    }
    return real * real + imag * imag;
  }
  let decision = selected;
  for (let multiple = 2; multiple <= 3; multiple++) {
    const possible = peaks.find(peak =>
      peak.confidence >= Math.max(minimumClarity, selected.confidence + .008) &&
      Math.abs(peak.tau / selected.tau - multiple) < .035 * multiple);
    if (!possible) continue;
    // Power of harmonics unique to the hypothesized lower fundamental.
    // Tiny leakage at an unrelated frequency must not count as evidence.
    let unique = 0, common = 0, fundamental = 0;
    for (let h = 1; h <= Math.min(8, Math.floor(3000 / possible.frequency)); h++) {
      const power = powerAt(h * possible.frequency);
      if (h % multiple) {
        const bin = rate / size, partial = h * possible.frequency;
        // A broad transient or low-frequency rumble is not a harmonic peak.
        const shoulders = Math.max(powerAt(Math.max(1, partial - bin)), powerAt(partial + bin));
        if (power > shoulders * 2.0) { unique += power; if (h === 1) fundamental = power; }
      } else common += power;
    }
    if (common > 0 && fundamental / common >= .006 && unique / common >= .009 &&
        (decision === selected || possible.confidence > decision.confidence + .012)) decision = possible;
  }
  selected = decision;

  // Partial-local spectral interpolation refines cents without bias from the
  // louder, slightly stretched higher harmonics of a real nylon string.
  // A weak fundamental can still identify the period through its odd partials.
  const base = selected.frequency, powers = [];
  for (let h = 1; h <= Math.min(6, Math.floor(3000 / base)); h++) powers.push(powerAt(base * h));
  const strongest = Math.max(...powers);
  // Two strings ringing together can have a shared mathematical period at
  // a third/fourth subharmonic, even if no such note is being played. Reject
  // it unless there is actual low-partial support. If independent bass and
  // treble really coincide harmonically, a single microphone cannot always
  // disambiguate, so the interface asks the player to mute the others.
  if (!(strongest > 1e-18) || (powers[0] < strongest * .006 &&
      !((powers[1] || 0) >= strongest * .035 && (powers[2] || 0) >= strongest * .025))) return null;
  const concentration = 2 * powers.reduce((a, b) => a + b, 0) / (size * Math.max(1e-18, taperedEnergy));
  if (concentration < .28) return null;
  // If the fundamental is measurable, prefer it; otherwise use the lowest
  // adequately strong partial. The correlation remains the sanity bound.
  const harmonic = powers.findIndex(p => p >= strongest * .014) + 1 || 1;
  const f = base * harmonic, halfBin = rate / size * .45;
  const l = Math.log(Math.max(1e-25, powerAt(f - halfBin)));
  const c = Math.log(Math.max(1e-25, powerAt(f)));
  const r = Math.log(Math.max(1e-25, powerAt(f + halfBin)));
  const curvature = l - 2 * c + r;
  const shift = curvature < -1e-10 ? .5 * (l - r) / curvature * halfBin : 0;
  const refined = (f + shift) / harmonic;
  const correction = Math.abs(1200 * Math.log2(refined / base));
  const spectralWeight = harmonic === 1 && base >= 180 && correction <= 10 ? .55 : 0;
  const frequency = Number.isFinite(refined) ? base * (refined / base) ** spectralWeight : base;
  return { frequency, confidence: selected.confidence, tau: rate / frequency };
}

// A very quiet nylon note can coexist with 50/60 Hz electrical or room hum.
// Their shared mathematical period can look like a much lower "note" (for
// example G3 plus 60 Hz around 65 Hz). Estimate only coherent mains components
// by weighted least squares. Never use this in chromatic mode, or remove a
// frequency within the supported detuning range of any string.
function tunerRemoveMains(frame, rate, out, minimumTargetHz) {
  if (!(minimumTargetHz > 0) || out.length !== frame.length) return false;
  const lowerLimit = minimumTargetHz * 2 ** (-280 / 1200);
  const humFrequencies = [50,60].filter(hz=>lowerLimit > hz + 7);
  if (!humFrequencies.length) return false;
  const n = frame.length;
  const basis = humFrequencies.flatMap(()=>[new Float64Array(n),new Float64Array(n)]);
  for(let j=0;j<humFrequencies.length;j++) {
    const omega=2*Math.PI*humFrequencies[j]/rate, sn=Math.sin(omega), cs=Math.cos(omega);
    let sin=0, cos=1;
    for(let i=0;i<n;i++) {
      basis[j*2][i]=sin; basis[j*2+1][i]=cos;
      const nextCos=cos*cs-sin*sn; sin=sin*cs+cos*sn; cos=nextCos;
    }
  }
  const d=basis.length, matrix=Array.from({length:d},()=>new Float64Array(d+1));
  let energy=0;
  for(let i=0;i<n;i++) {
    const w=.5*(1-Math.cos(2*Math.PI*i/(n-1))), x=Number.isFinite(frame[i])?frame[i]:0;
    energy+=w*x*x;
    for(let j=0;j<d;j++) {
      const z=basis[j][i]*w; matrix[j][d]+=z*x;
      for(let k=j;k<d;k++)matrix[j][k]+=z*basis[k][i];
    }
  }
  for(let j=0;j<d;j++)for(let k=j+1;k<d;k++)matrix[k][j]=matrix[j][k];
  // Solve the small symmetric normal equations jointly because 50 and 60 Hz
  // are close at the window length used by the detector.
  for(let j=0;j<d;j++) {
    const row=matrix[j], diag=row[j];
    if(Math.abs(diag)<1e-8)return false;
    for(let k=j;k<=d;k++)row[k]/=diag;
    for(let k=0;k<d;k++)if(k!==j) {
      const q=matrix[k][j];
      for(let h=j;h<=d;h++)matrix[k][h]-=q*row[h];
    }
  }
  const humPower=matrix.reduce((sum,row)=>sum+row[d]*row[d],0);
  if(humPower < energy/n*.012)return false;
  for(let i=0;i<n;i++) {
    let y=Number.isFinite(frame[i])?frame[i]:0;
    for(let j=0;j<d;j++)y-=basis[j][i]*matrix[j][d];
    out[i]=y;
  }
  return true;
}

function tunerReadPitch(raw, conditioned, rate, clarity, minimumTargetHz = 0) {
  const rawReading=mpmFrequency(raw,rate,.91,clarity);
  let reading=rawReading?.confidence>=.90?rawReading:mpmFrequency(conditioned,rate,.91,clarity)||rawReading;
  const lowerLimit=minimumTargetHz*2**(-280/1200);
  // Recovery is only attempted for noisy/implausibly low frames; ordinary
  // clear pitches keep the already tested fast path.
  if(minimumTargetHz>0 && (!reading || reading.frequency<lowerLimit || reading.confidence<.84)) {
    const cleaned=new Float32Array(raw.length);
    if(tunerRemoveMains(raw,rate,cleaned,minimumTargetHz)) {
      const restored=mpmFrequency(cleaned,rate,.91,clarity);
      if(restored && restored.frequency>=lowerLimit &&
         (!reading || reading.frequency<lowerLimit || restored.confidence>reading.confidence+.015)) reading=restored;
      else if((!restored || restored.frequency<lowerLimit) && reading?.frequency<lowerLimit) reading=null;
    }
  }
  return reading;
}

// Signed target error and the correction are inverse values. Do not advise
// turning the peg once the current measured frequency is inside the selected
// tolerance, even if the animation is still settling.
function tunerAdjustment(rawCents, tolerance, stable = false) {
  if (!Number.isFinite(rawCents)) return {kind:"idle", correction:null, label:"Toque uma corda"};
  if (stable && Math.abs(rawCents)<=tolerance) return {kind:"tuned", correction:0, label:"No tom · pare de ajustar"};
  if (Math.abs(rawCents)<=tolerance) return {kind:"near", correction:0, label:"No centro · mantenha a nota"};
  const magnitude=Math.abs(rawCents).toFixed(1).replace(".",",");
  return rawCents<0
    ? {kind:"flat",correction:-rawCents,label:"Suba "+magnitude+" c (+)"}
    : {kind:"sharp",correction:-rawCents,label:"Baixe "+magnitude+" c (−)"};
}


// Local signal policy: only rejected, non-periodic frames may raise the noise
// estimate. A note played immediately after enabling the mic is not calibration noise.
function tunerNoiseFloor(floor, rms, periodic = false, calibrating = false) {
  if (!Number.isFinite(rms) || periodic) return floor;
  const alpha = rms < floor ? .10 : calibrating ? .22 : .025;
  return Math.max(.00012, Math.min(.018, floor + Math.max(-.004, Math.min(.006, rms - floor)) * alpha));
}

function tunerWindowSize(sampleRate) {
  return Math.max(2048, Math.min(16384, Math.round(sampleRate * .105)));
}

function tunerTrackCandidate(previous, frequency, target, now, minFrames, dwell) {
  const drift = previous ? Math.abs(1200 * Math.log2(frequency / previous.frequency)) : Infinity;
  if (!previous || previous.target !== target || drift > 45) {
    return { frequency, target, since: now, frames: 1, ready: false };
  }
  const frames = previous.frames + 1;
  return { frequency: previous.frequency * .35 + frequency * .65, target, since: previous.since, frames,
    ready: frames >= minFrames && now - previous.since >= dwell };
}

// Keep the hardware diagnosis independent of pitch acceptance. In WebKit a
// valid MediaStream, orange mic indicator and running AudioContext may still
// deliver a completely silent stream.
function tunerFrameStats(frame) {
  let sum = 0, peak = 0, valid = 0;
  for (let i = 0; i < frame.length; i++) {
    const x = frame[i];
    if (!Number.isFinite(x)) continue;
    sum += x * x;
    peak = Math.max(peak, Math.abs(x));
    valid++;
  }
  const rms = valid ? Math.sqrt(sum / valid) : 0;
  return { rms, peak, valid, db: rms > 0 ? 20 * Math.log10(rms) : -Infinity };
}

function tunerCaptureState({ contextState, trackState, muted, enabled = true, elapsed = 0, clockAge = 0, frameAge = 0, signalAge = 0, healthySignal = false }) {
  if (trackState === "ended" || !enabled || contextState === "closed") return "error";
  if (muted) return "muted";
  if (contextState !== "running" || (elapsed > 850 && clockAge > 700)) return "interrupted";
  if (elapsed > 1400 && (frameAge > 700 || (!healthySignal && signalAge > 1400))) return "no-frames";
  return "waiting";
}

// A direct AnalyserNode is our primary capture route, including on Safari.
// Apply a lightweight frame-local filter in software; avoid a chain of
// WebAudio nodes between the microphone and the raw diagnostic meter.
function tunerConditionFrame(frame, rate, out, low = 37, high = 2200) {
  function biquad(input, output, hz, hp) {
    const w = 2 * Math.PI * Math.min(rate * .42, hz) / rate;
    const c = Math.cos(w), alpha = Math.sin(w) / Math.SQRT2, a0 = 1 + alpha;
    const b0 = (hp ? (1 + c) / 2 : (1 - c) / 2) / a0;
    const b1 = (hp ? -(1 + c) : 1 - c) / a0;
    const b2 = b0, a1 = -2 * c / a0, a2 = (1 - alpha) / a0;
    let x1 = input[0] || 0, x2 = x1, y1 = hp ? 0 : x1, y2 = y1;
    for (let i = 0; i < input.length; i++) {
      const x = Number.isFinite(input[i]) ? input[i] : 0;
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      output[i] = y;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
    }
  }
  biquad(frame, out, low, true);
  biquad(out, out, high, false);
  return out;
}

function tunerCanRetryConstraints(error) {
  return ["OverconstrainedError", "ConstraintNotSatisfiedError", "NotSupportedError", "TypeError", "NotReadableError"].includes(error?.name);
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
    targetNote: document.getElementById("tuner-target-note"),
    targetFrequency: document.getElementById("tuner-target-frequency"),
    captureStatus: document.getElementById("tuner-capture-status"),
    inputLevel: document.getElementById("tuner-input-level"),
    restartMic: document.getElementById("tuner-restart-mic"),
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
    selected: Number.isInteger(saved.selectedString) && saved.selectedString >= 0 && saved.selectedString < 6 ? saved.selectedString : null,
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
  let byteBuffer = null, filteredBuffer = null, workletFrame = null;
  let captureTimer = 0, captureStartedAt = 0, lastFrameAt = 0, lastSignalAt = 0, lastClockAt = 0, lastContextTime = 0;
  let captureHadHealthySignal = false;
  let inputRms = 0, captureState = "idle", retryAudio = false, resumeAttempted = false, resumeInFlight = false;
  let alternateTried = false, activateAlternate = null, inputTrack = null;
  let workletRing = null;
  let workletWriteIndex = 0;
  let workletSamplesSeen = 0;
  let analysisWindowSize = 4096;
  let lastCaptureAt = 0;
  let noiseFloor = .00035;
  let noiseCalibrationStarted = 0;
  let candidate = null;
  let referenceMuteUntil = 0;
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
        selectedString: state.mode === "manual" ? state.selected : null,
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
    if (!oneEuro.time || (Math.sign(value) !== Math.sign(oneEuro.value) && Math.abs(value) > 2)) {
      oneEuro = { value, derivative: 0, time: now }; return value;
    }
    const dt = Math.max(.001, Math.min(.1, (now - oneEuro.time) / 1000));
    const alpha = cutoff => 1 / (1 + (1 / (2 * Math.PI * cutoff)) / dt);
    const derivative = (value - oneEuro.value) / dt;
    oneEuro.derivative += alpha(2) * (derivative - oneEuro.derivative);
    const cutoff = 3.5 + .12 * Math.abs(oneEuro.derivative);
    oneEuro.value += alpha(cutoff) * (value - oneEuro.value);
    oneEuro.time = now;
    return oneEuro.value;
  }
  function sensitivitySettings() {
    // A narrow default gate used to discard soft, fast-decaying nylon trebles.
    return state.sensitivity === "studio" ? { minRms: .00012, clarity: .72, gate: 1.55, frames: 3, dwell: 40 }
      : state.sensitivity === "stage" ? { minRms: .0015, clarity: .88, gate: 2.7, frames: 4, dwell: 65 }
      : { minRms: .00020, clarity: .78, gate: 1.8, frames: 3, dwell: 45 };
  }
  function updateFilterTargets() {
    if (filters.length < 2) return;
    // Preserve the actual fundamental and enough partials to discriminate
    // octaves. A1 in the custom tuning must not be attenuated at its target.
    const low = state.preset === "chromatic" ? 43 : Math.min(...PRESETS[state.preset].midi.map(frequencyForMidi));
    filters[0].frequency.value = Math.max(29, Math.min(55, low * .62));
    filters[1].frequency.value = 1900;
  }
  function updateSensitivityHint() {
    const hint = ui.sensitivity.closest("label")?.querySelector("small");
    if (hint) hint.textContent = state.sensitivity === "studio" ? "Ambiente silencioso · cordas muito suaves"
      : state.sensitivity === "stage" ? "Ambiente ruidoso · notas fortes"
      : "Violão em casa · recomendado";
  }
  function updateModeCaption() {
    const toggleLabel=ui.autoToggle.querySelector("span");if(toggleLabel)toggleLabel.textContent=state.mode==="manual"?"Manual":"Auto";
    if (!ui.modeCaption) return;
    if (state.mode !== "manual") { ui.modeCaption.textContent = "Auto"; return; }
    if (state.selected === null) { ui.modeCaption.textContent = "Manual \u00b7 selecione a corda"; return; }
    ui.modeCaption.textContent = "Manual \u00b7 " + noteForMidi(presetMidi(state.selected)) + " (" + (6 - state.selected) + "ª)";
  }
  function updateTargetReadout(midi = null) {
    if (midi === null && state.mode === "manual" && state.selected !== null) midi = presetMidi(state.selected);
    if (ui.targetNote) ui.targetNote.textContent = midi === null ? "Auto" : noteForMidi(midi);
    if (ui.targetFrequency) ui.targetFrequency.textContent = midi === null ? "— Hz" : frequencyForMidi(midi).toFixed(1) + " Hz";
  }

  function setCaptureState(kind, message) {
    captureState = kind;
    ui.meter.dataset.captureState = kind;
    const copy = {
      idle: "Microfone desligado", requesting: "Solicitando microfone", waiting: "Microfone ligado · toque uma corda",
      signal: "Sinal recebido · nota reconhecida", weak: "Entrada ativa · nota ainda instável",
      "no-frames": "Microfone autorizado · ainda sem sinal",
      interrupted: "Captura interrompida", muted: "Microfone silenciado pelo sistema",
      error: "Microfone indisponível", "wrong-note": "Entrada ativa · outra nota"
    };
    const label = message || copy[kind] || copy.waiting;
    if (ui.captureStatus && ui.captureStatus.textContent !== label) ui.captureStatus.textContent = label;
    if (ui.signalState && ui.signalState.textContent !== label) ui.signalState.textContent = label;
    if (ui.restartMic) ui.restartMic.hidden = !["no-frames","interrupted","muted","error"].includes(kind);
  }

  function updateDiagnostic(force = false) {
    const now = performance.now();
    if (!force && now-lastDiagnosticAt < 100) return;
    lastDiagnosticAt = now;
    const db = inputRms > 1e-8 ? 20 * Math.log10(inputRms) : -Infinity;
    const value = Number.isFinite(db) ? Math.max(0, Math.min(100, Math.round((db + 82) / 82 * 100))) : 0;
    if (ui.inputLevel) ui.inputLevel.textContent = !stream ? "— dB" : Number.isFinite(db) ? Math.max(-99,Math.round(db)) + " dBFS" : "— dBFS";
    if (ui.diagnostic) {
      const label = !stream ? "Entrada off" : inputRms > 1e-8 ? "Entrada " + value + "%" : "Sem áudio";
      if (ui.diagnostic.textContent !== label) ui.diagnostic.textContent = label;
    }
    if (ui.diagnosticLevel) ui.diagnosticLevel.style.width = value + "%";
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
    displayTargetMidi=null;inTuneSince=0;candidate=null;lastOutOfTuneIndex=null;outOfTuneFrames=0;
    verdict("idle",stream?"Toque uma corda":captureState==="requesting"?"Abrindo microfone":"Ative o microfone","◎");

    ui.note.textContent = "--";
    ui.separator.hidden = true;
    ui.frequency.textContent = "— Hz";
    updateTargetReadout();
    ui.cents.textContent = "--";
    ui.instruction.textContent = "";
    ui.direction.textContent = message || (state.mode==="manual" && state.selected!==null ? manualTargetHint() : "Toque uma corda solta; abafe as outras");
    ui.meter.dataset.tunerState = "idle";
    setNeedle(0);
    if (stream && !["no-frames","interrupted","muted","error"].includes(captureState)) setCaptureState("waiting");
    else if (!stream && captureState !== "requesting" && captureState !== "error") setCaptureState("idle");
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
    resetReading(state.mode === "manual" ? manualTargetHint() : "Toque uma corda solta; abafe as outras");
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
    updateTargetReadout(midi);
    ui.note.textContent = "--";
    ui.separator.hidden = true;
    ui.frequency.textContent = "— Hz";
    ui.cents.textContent = "--";
    verdict("reference", "Som de referência", "♪");
    ui.instruction.textContent = "Referência";
    ui.direction.textContent = message || "Ouça e compare com a corda solta";
    if (stream) setCaptureState("waiting", "Referência tocando · medição pausada");
    ui.meter.dataset.tunerState = "reference";
    setNeedle(0);
    if (ui.quality) ui.quality.textContent = "Clareza --%";
  }

  function stopReferenceSounds() {
    const wasPlaying = referenceSounds.size > 0;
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
    if (wasPlaying) referenceMuteUntil=performance.now()+150;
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
              resetReading();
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
          resetReading();
        }
      }, 3100);
      showTarget(index);
    } catch (error) {
      // A newly opened microphone cancels the old reference session.
      if (requestToken !== referenceRequest) return;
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

  function manualTargetHint() {
    const midi = presetMidi(state.selected);
    return "Toque a " + (6 - state.selected) + "ª (" + noteForMidi(midi) + ") solta";
  }
  function selectString(index,playIfMuted=true) {
    if(!Number.isInteger(index)||index<0||index>5)return;
    state.mode="manual";state.selected=index;
    stopReferenceSounds();resetReading("Toque a "+(6-index)+"ª corda");
    updateModeCaption();updateFilterTargets();
    ui.autoToggle.classList.remove("active");ui.autoToggle.setAttribute("aria-checked","false");
    markSelectedString(false);updateReferenceLabel(false,index);
    savePreferences();
    if(stream||!playIfMuted){verdict("idle","Toque a "+(6-index)+"ª corda","◎");ui.direction.textContent=manualTargetHint();}
    else{showTarget(index,"Som do violão de nylon");playReference(index);}
  }

  function setNeedle(cents) {
    latestCents = Math.abs(cents) < .03 ? 0 : cents;
    const clipped = Math.min(50, Math.max(-50, latestCents));
    ui.meter.style.setProperty("--tuner-angle", (clipped * 68 / 50).toFixed(1) + "deg");
    ui.meter.style.setProperty("--tuner-offset", (clipped + 50).toFixed(1) + "%");
    ui.meter.style.setProperty("--tuner-position", (clipped + 50).toFixed(1) + "%");
    if (canvasContext) drawTunerCanvas(performance.now());
  }

  function tunedPulse() {
    if (pulseTimer) window.clearTimeout(pulseTimer);
    root.classList.add("tuner-tuned-pulse");
    if(state.signal&&navigator.vibrate)try{navigator.vibrate(35)}catch(_){}
    pulseTimer = window.setTimeout(() => {
      pulseTimer = 0;
      root.classList.remove("tuner-tuned-pulse");
    }, 650);
    if (!state.signal || !audioContext || audioContext.state !== "running") return;
    // Do not let the optional confirmation beep be measured as another note.
    referenceMuteUntil = Math.max(referenceMuteUntil, performance.now() + 240);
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
    const cents = updateOneEuro(rawCents, now);
    setNeedle(cents);
    updateTargetReadout(targetMidi);
    const tunedNow = Math.abs(cents) <= state.tolerance && Math.abs(rawCents)<=state.tolerance;
    if (tunedNow) { if (!inTuneSince) inTuneSince = now; } else { inTuneSince = 0; tunedSignaled = false; }
    const stable = tunedNow && now - inTuneSince >= 145;
    const newlyConfirmed=stable&&!confirmedStrings.has(stringIndex);
    if((state.preset!=="chromatic"||state.mode==="manual")&&stable) {const added=!confirmedStrings.has(stringIndex);confirmedStrings.add(stringIndex);lastConfirmedIndex=stringIndex;lastConfirmedAt=now;if(added)refreshChecks();}
    if(confirmedStrings.has(stringIndex)&&Math.abs(rawCents)>state.tolerance+4&&Math.abs(cents)>state.tolerance+4){
      if(lastOutOfTuneIndex!==stringIndex){lastOutOfTuneIndex=stringIndex;outOfTuneFrames=0;}
      if(++outOfTuneFrames>=3){confirmedStrings.delete(stringIndex);refreshChecks();}
    }else{lastOutOfTuneIndex=null;outOfTuneFrames=0;}
    if (stable && !tunedSignaled) { tunedSignaled = true; if(newlyConfirmed||state.preset==="chromatic")tunedPulse(); }
    let tunerState, instruction;
    const adjustment=tunerAdjustment(rawCents,state.tolerance,stable);
    if (adjustment.kind==="near"||adjustment.kind==="tuned") {
      tunerState="checking"; instruction="Mantenha a nota";
    } else if (adjustment.kind==="flat") {
      tunerState=Math.abs(rawCents)>35?"flat-strong":"flat"; instruction="Aperte a corda de leve";
    } else {
      tunerState=rawCents>35?"sharp-strong":"sharp"; instruction="Afrouxe a corda de leve";
    }
    const actual = noteForFrequency(frequency).note;
    ui.note.textContent=actual; ui.separator.hidden=false; ui.frequency.textContent=frequency.toFixed(1)+" Hz";
    ui.cents.textContent=(rawCents>0?"+":"")+rawCents.toFixed(1)+" c";
    ui.instruction.textContent=stable?"Afinação confirmada (±"+state.tolerance+" cents)":adjustment.kind==="near"?"Segure a nota por um instante":instruction;
    const label=state.mode==="auto"&&state.preset==="chromatic"?"Cromático":"Corda "+(6-stringIndex)+"ª";
    ui.direction.textContent=stable?"No tom · margem ±"+state.tolerance+" cents":adjustment.kind==="near"?"Mantenha a nota estável":label+" · "+adjustment.label;
    if(stable)verdict("tuned",state.preset==="chromatic"&&state.mode==="auto"?"AFINADA!":(6-stringIndex)+"ª CORDA AFINADA!","✓");
    else if(adjustment.kind==="near")verdict("near","No centro · mantenha a nota","◎");
    else if(adjustment.kind==="flat")verdict("flat","APERTE a corda","↑");
    else verdict("sharp","AFROUXE a corda","↓");
    setCaptureState("signal", stable ? "Sinal recebido · corda afinada" : "Sinal recebido · nota reconhecida"); ui.meter.dataset.tunerState = stable ? "in-tune" : tunerState==="in-tune"?"checking":tunerState; if (state.mode === "manual") markSelectedString(stable); else markDetectedString(stringIndex,stable); if (stable) ui.note.setAttribute("aria-label",note.note+", afinada"); else ui.note.removeAttribute("aria-label");
    centsHistory.push({ time: now, cents }); while (centsHistory.length && now - centsHistory[0].time > 2200) centsHistory.shift();
  }
  function processPitchFrame(frame, now, rawFrame = frame) {
    if (!stream || !frame || frame.length < 2048) return;
    if (referenceSounds.size || now < referenceMuteUntil) return;
    const { rms } = tunerFrameStats(frame), settings = sensitivitySettings();
    const reject = message => {
      candidate = null; inTuneSince = 0; tunedSignaled = false; signalRms = 0;
      lastOutOfTuneIndex=null; outOfTuneFrames=0;
      if (lastConfirmedIndex !== null && now - lastConfirmedAt < 320 && ui.verdict?.dataset.kind === "tuned") return;
      if (now - lastPitchAt > 200 && ui.note.textContent !== "--") resetReading(message);
      if (ui.note.textContent === "--") {
        ui.direction.textContent = message || (state.mode === "manual" && state.selected !== null ? manualTargetHint() : "Toque uma corda solta; abafe as outras");
        verdict("idle", state.mode === "manual" && state.selected !== null ? "Toque a " + (6 - state.selected) + "ª corda" : "Toque uma corda", "◎");
      }
    };
    if (!noiseCalibrationStarted) noiseCalibrationStarted = now;
    const calibrating = now - noiseCalibrationStarted < 300;
    const gate = Math.max(settings.minRms, noiseFloor * settings.gate);
    if (rms < settings.minRms) {
      if (rms <= noiseFloor) noiseFloor = tunerNoiseFloor(noiseFloor, rms, false, calibrating);
      setCaptureState("waiting");
      reject(inputRms > .00004 ? "Sinal muito baixo · aproxime o violão do microfone" : null);
      return;
    }
    // Clean unfiltered signals avoid the startup transient of a frame-local
    // filter. Recover a contaminated weak note without inventing an octave.
    const minimumTargetHz=state.preset==="chromatic"?0:Math.min(...PRESETS[state.preset].midi.map(frequencyForMidi));
    const reading=tunerReadPitch(rawFrame,frame,audioContext.sampleRate,settings.clarity,minimumTargetHz);
    if (!reading || reading.frequency < 43 || reading.frequency > 1100) {
      noiseFloor = tunerNoiseFloor(noiseFloor, rms, false, calibrating);
      setCaptureState("weak");
      reject("O microfone recebe som · toque uma corda e abafe as outras");
      return;
    }
    // Soft but clean notes remain valid even below the ambient gate.
    if (rms < gate && reading.confidence < Math.min(.95, settings.clarity + .10)) {
      setCaptureState("weak", "Entrada ativa · sinal fraco");
      reject("Aproxime o violão ou escolha Estúdio");
      return;
    }
    let target, distance = 0, targetIndex = null;
    if (state.preset !== "chromatic" || state.mode === "manual") {
      targetIndex = state.mode === "manual" ? state.selected : nearestStringIndex(reading.frequency);
      if (targetIndex === null) { reject("Selecione a corda"); return; }
      distance = Math.abs(1200 * Math.log2(reading.frequency / frequencyForMidi(presetMidi(targetIndex))));
      target = distance > 280 ? "outside:" + noteForFrequency(reading.frequency).midi : targetIndex;
    } else target = noteForFrequency(reading.frequency).midi;

    const next = tunerTrackCandidate(candidate, reading.frequency, target, now, settings.frames, settings.dwell);
    if (!next.ready) {
      if (next.frames === 1) {
        inTuneSince=0; tunedSignaled=false; lastOutOfTuneIndex=null; outOfTuneFrames=0;
        // Do not keep a green verdict for the previous string while a new
        // credible pitch is being identified. Historical checks stay marked.
        if (ui.note.textContent!=="--" && reading.confidence>=.90)
          resetReading("Identificando a nova nota");
      }
      candidate=next;
      if(ui.note.textContent==="--")setCaptureState("weak","Entrada ativa · identificando nota");
      return;
    }
    candidate = next; lastPitchAt = now; signalRms = rms; smoothedFrequency = reading.frequency; captureHadHealthySignal = true;
    const clarity = Math.round(reading.confidence * 100);
    ui.quality.textContent = "Clareza " + clarity + "%";
    ui.quality.style.setProperty("--quality", clarity + "%");
    if (ui.qualityBar) ui.qualityBar.style.width = clarity + "%";
    if (distance > 280) {
      // Actual frequency is useful for diagnosis, but not reliable guidance for
      // the chosen string. Never suggest drastic tightening of a wrong octave.
      inTuneSince = 0; tunedSignaled = false; setNeedle(0);
      ui.note.textContent = noteForFrequency(reading.frequency).note;
      ui.separator.hidden = false; ui.frequency.textContent = reading.frequency.toFixed(1) + " Hz";
      ui.cents.textContent = "--"; ui.meter.dataset.tunerState = "idle";
      if (state.mode === "manual") {
        updateTargetReadout(presetMidi(targetIndex));
        markSelectedString(false);
        ui.direction.textContent = manualTargetHint() + " · confira a corda/oitava";
      } else {
        updateTargetReadout();
        markDetectedString(null, false);
        ui.direction.textContent = "Nota fora das seis cordas · escolha Manual";
      }
      verdict("wrong-note","Outra nota detectada","!");
      setCaptureState("wrong-note");
      return;
    }
    updatePitchDisplay(reading.frequency, now, reading.confidence);
  }

  function consumeCapture(frame, now) {
    const stats = tunerFrameStats(frame);
    if (!stats.valid) return;
    lastFrameAt = now;
    inputRms = stats.rms;
    if (stats.peak > 1e-7) lastSignalAt = now;
    updateDiagnostic();
    if (audioContext.state !== "running" || inputTrack?.muted || inputTrack?.readyState === "ended") return;
    if (stats.peak <= 1e-7 && captureState === "no-frames" && !captureHadHealthySignal) return;
    const minFreq = state.preset === "chromatic" ? 43 : Math.min(...PRESETS[state.preset].midi.map(frequencyForMidi));
    tunerConditionFrame(frame, audioContext.sampleRate, filteredBuffer, Math.max(28,Math.min(48,minFreq*.52)), 2200);
    const warmup = Math.min(Math.floor(filteredBuffer.length*.18), Math.round(audioContext.sampleRate*.018));
    processPitchFrame(filteredBuffer.subarray(warmup), now, frame);
  }

  function captureTick() {
    if (!stream || !audioContext || !inputTrack) return;
    const now = performance.now(), context = audioContext;
    if (context.currentTime > lastContextTime + .0001) { lastContextTime = context.currentTime; lastClockAt = now; }
    const diagnosis = tunerCaptureState({
      contextState: context.state, trackState: inputTrack.readyState, muted: inputTrack.muted, enabled: inputTrack.enabled,
      elapsed: now - captureStartedAt, clockAge: now - lastClockAt,
      frameAge: now - lastFrameAt, signalAge: now - lastSignalAt, healthySignal: captureHadHealthySignal
    });
    if (["error","muted","interrupted"].includes(diagnosis)) {
      if (captureState !== diagnosis) {
        captureHadHealthySignal=false;
        inputRms=0; signalRms=0; updateDiagnostic(true);
        resetReading();
        setCaptureState(diagnosis);
        verdict("idle",diagnosis==="muted"?"Microfone silenciado":diagnosis==="error"?"Microfone desligado":"Áudio interrompido","!");
        ui.direction.textContent = "Toque em Reiniciar captura. Confira a permissão do microfone.";
      }
      if (diagnosis === "interrupted" && !resumeAttempted && !resumeInFlight && context.state !== "closed") {
        resumeAttempted = true; resumeInFlight = true;
        Promise.resolve().then(()=>context.resume()).catch(()=>{}).finally(()=>{if(audioContext===context)resumeInFlight=false;});
      }
      return;
    }
    if (captureEngine === "Worklet" && now - lastWorkletFrameAt > 500) captureEngine = "Analyser";
    if (captureEngine === "Analyser" && analyser) {
      try {
        fallbackBuffer.fill(NaN);
        analyser.getFloatTimeDomainData(fallbackBuffer);
        const start = fallbackBuffer.length - analysisWindowSize;
        sampleBuffer.set(fallbackBuffer.subarray(start));
        let stats = tunerFrameStats(sampleBuffer);
        // Some WebKit versions delivered an empty float array while the byte
        // analyser still had a signal. Only use that lower precision route
        // when the byte data really contains a measurable signal.
        if ((!stats.valid || stats.peak < 1e-7) && byteBuffer) {
          analyser.getByteTimeDomainData(byteBuffer);
          let range = 0;
          for (let i = start; i < byteBuffer.length; i++) range = Math.max(range,Math.abs(byteBuffer[i]-128));
          if (range >= 2) for (let i=0;i<sampleBuffer.length;i++) sampleBuffer[i]=(byteBuffer[start+i]-128)/128;
        }
        consumeCapture(sampleBuffer, now);
      } catch (error) {
        console.warn("Leitura do microfone indisponível:", error);
      }
    }
    // Recalculate after this tick so genuine silence is not hidden by a
    // previously active UI. Try one alternate capture graph only; never loop
    // requesting hardware permission.
    if (now-captureStartedAt > 950 && (now-lastFrameAt>700 || (!captureHadHealthySignal && now-lastSignalAt>950)) && !alternateTried && activateAlternate) {
      alternateTried = true;
      activateAlternate();
    }
    // A valid note followed by ordinary silence is a normal tuning pause.
    // Only stale frames or a session that has never received a clean note need
    // recovery guidance; a pause between strings must not suggest a fault.
    const staleFrames = now-lastFrameAt > 700;
    const neverReceivedNote = !captureHadHealthySignal && now-lastSignalAt > 1600;
    if (now-captureStartedAt > 1600 && (staleFrames || neverReceivedNote)) {
      if (captureState !== "no-frames") resetReading();
      setCaptureState("no-frames", staleFrames ? "Captura sem amostras · confira o microfone" : "Microfone autorizado · ainda sem sinal");
      verdict("idle",staleFrames?"Sem áudio do microfone":"Aguardando sinal","!");
      ui.direction.textContent = "Toque perto do microfone. Se continuar, reinicie a captura.";
    }

  }

  function processAudioFrame(now) {
    if (!stream) { animationFrame = 0; return; }
    animationFrame = requestAnimationFrame(processAudioFrame);
    updateStringVibration(now);
    drawTunerCanvas(now);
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
    if (captureTimer) window.clearInterval(captureTimer);
    captureTimer = 0; activateAlternate = null; inputTrack = null;
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    const hadStream = Boolean(stream);
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    setAudioSessionType("auto");
    if (workletNode) { workletNode.port.onmessage = null; workletNode.disconnect(); workletNode = null; }
    if (silentGain) { silentGain.disconnect(); silentGain = null; }
    if (source) { source.disconnect(); source = null; }
    if (analyser) { try { analyser.disconnect(); } catch (_) {} analyser = null; } filters.forEach(filter => { try { filter.disconnect(); } catch (_) {} }); filters = []; fallbackBuffer = null; workletRing = null; captureEngine = "Analyser";
    releaseWakeLock();
    signalRms = 0; inputRms = 0; byteBuffer = null; filteredBuffer = null; workletFrame = null;
    lastFrameAt = lastSignalAt = lastClockAt = 0; captureHadHealthySignal=false;
    setCaptureState("idle"); updateDiagnostic(true);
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

  async function startMic(compatibility = false) {
    const mediaDevices = navigator.mediaDevices;
    if (stream || ui.micToggle.classList.contains("is-listening") || audioContext) stopMicrophone(false);
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
      setCaptureState("error","Navegador sem acesso ao microfone");
      verdict("idle","Microfone indisponível","!");
      setStatus("Abra em HTTPS e permita o microfone.",true); return;
    }
    const token = ++generation;
    setCaptureState("requesting"); updateMicButton(true);
    ui.micToggle.querySelector("span").textContent = "Cancelar abertura";
    resetReading("Permita o acesso ao microfone para afinar");
    setStatus("Solicitando permissão do microfone...", false);
    const fail = (stage, error) => {
      if (token !== generation) return;
      console.warn("[afinador:" + stage + "]", error);
      const denied = ["NotAllowedError","PermissionDeniedError","SecurityError"].includes(error?.name);
      retryAudio = !denied;
      stopMicrophone(false);
      setCaptureState("error", denied ? "Permissão do microfone negada" : "Não foi possível iniciar a captura");
      verdict("idle", denied ? "Permissão necessária" : "Captura indisponível", "!");
      const hint = denied
        ? "Permita o microfone nas configurações deste site/app e toque em Ativar."
        : "Reinicie a captura. Se persistir, tente abrir pelo Safari.";
      ui.direction.textContent = hint;
      setStatus(hint, true);
    };

    try { setAudioSessionType("play-and-record"); } catch (_) {}
    let context, firstResume;
    try {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio API indisponível.");
      // A fresh context, created on the user gesture, avoids old interrupted
      // contexts from reference audio or the standalone app background state.
      context = audioContext = new AudioContextConstructor();
      firstResume = Promise.resolve(context.resume()).catch(()=>{});
    } catch (error) { fail("audioCtx",error); return; }

    let requestedStream;
    try {
      requestedStream = await mediaDevices.getUserMedia(compatibility
        ? { audio: true }
        : { audio: { channelCount: { ideal: 1 }, echoCancellation: { ideal: false }, noiseSuppression: { ideal: false }, autoGainControl: { ideal: false } } });
    } catch (error) {
      if (token !== generation) return;
      // Never show a second prompt after a user explicitly denied permission.
      if (compatibility || !tunerCanRetryConstraints(error)) { fail("getUserMedia",error); return; }
      try { requestedStream = await mediaDevices.getUserMedia({ audio: true }); }
      catch (alternateError) { fail("getUserMedia",alternateError); return; }
    }
    if (token !== generation || !root.isConnected || root.classList.contains("hidden")) {
      requestedStream.getTracks().forEach(track => track.stop()); return;
    }
    stream = requestedStream;
    const audioTracks = requestedStream.getAudioTracks ? requestedStream.getAudioTracks() : requestedStream.getTracks();
    inputTrack = audioTracks.find(track=>track.readyState==="live" && track.enabled);
    if (!inputTrack) { fail("mediaStream", new Error("Nenhuma entrada de áudio ativa.")); return; }

    const withDeadline = (promise, ms) => new Promise((resolve,reject)=>{
      const timer = window.setTimeout(()=>resolve(false),ms);
      Promise.resolve(promise).then(()=>{window.clearTimeout(timer);resolve(true);},error=>{window.clearTimeout(timer);reject(error);});
    });
    try {
      // Permission dialogs and a session change can interrupt the first resume.
      if (context.state !== "running") await withDeadline(firstResume,1000);
      if (context.state !== "running") await withDeadline(context.resume(),1200);
      if (token !== generation || !stream) return;
      if (context.state !== "running") throw new Error("Contexto " + context.state);

      const rate = context.sampleRate;
      analysisWindowSize = tunerWindowSize(rate);
      sampleBuffer = new Float32Array(analysisWindowSize);
      filteredBuffer = new Float32Array(analysisWindowSize);
      workletFrame = new Float32Array(analysisWindowSize);
      source = context.createMediaStreamSource(stream);
      silentGain = context.createGain();
      silentGain.gain.value = 0;
      silentGain.connect(context.destination);

      // Prefer the simple, pull-based analyser on all browsers, particularly
      // iPhone standalone. The input is connected directly and never audible.
      analyser = context.createAnalyser();
      analyser.fftSize = 2 ** Math.ceil(Math.log2(analysisWindowSize));
      analyser.smoothingTimeConstant = 0;
      fallbackBuffer = new Float32Array(analyser.fftSize);
      byteBuffer = new Uint8Array(analyser.fftSize);
      source.connect(analyser); analyser.connect(silentGain);
      captureEngine = "Analyser"; alternateTried = false; lastWorkletFrameAt = 0;

      // If an analyser produces only empty/zero samples, try AudioWorklet as
      // a secondary route using the same authorized stream. It is not a boot
      // dependency and cannot hold up capture if module loading stalls.
      activateAlternate = async () => {
        if (!context.audioWorklet || typeof window.AudioWorkletNode !== "function") return;
        try {
          const ok = await withDeadline(context.audioWorklet.addModule(new URL("./js/tuner-worklet.js",location.href)),1100);
          if (!ok || token !== generation || !stream) return;
          const node = new AudioWorkletNode(context,"cifracheck-tuner-capture",{
            numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:"explicit",outputChannelCount:[1],
            processorOptions:{hopSize:Math.round(rate*.024)}
          });
          workletNode = node;
          workletRing = new Float32Array(analysisWindowSize); workletWriteIndex = 0; workletSamplesSeen = 0;
          node.port.onmessage = event => {
            if (token !== generation || !stream || !event.data?.length) return;
            const chunk = event.data, now=performance.now(); lastWorkletFrameAt=now;
            for (let i=0;i<chunk.length;i++) {
              workletRing[workletWriteIndex]=Number.isFinite(chunk[i])?chunk[i]:0;
              workletWriteIndex=(workletWriteIndex+1)%analysisWindowSize;
            }
            workletSamplesSeen=Math.min(analysisWindowSize,workletSamplesSeen+chunk.length);
            if (workletSamplesSeen < analysisWindowSize) return;
            const tail=analysisWindowSize-workletWriteIndex;
            workletFrame.set(workletRing.subarray(workletWriteIndex),0);
            if(workletWriteIndex)workletFrame.set(workletRing.subarray(0,workletWriteIndex),tail);
            const stats=tunerFrameStats(workletFrame);
            if(captureEngine==="Analyser" && now-lastSignalAt>200 && stats.peak>1e-7) {
              captureEngine="Worklet"; candidate=null; inTuneSince=0;
            }
            if(captureEngine==="Worklet")consumeCapture(workletFrame,now);
          };
          source.connect(node);node.connect(silentGain);
        } catch (error) { console.warn("Rota alternativa indisponível:",error); }
      };

      captureStartedAt=performance.now(); lastFrameAt=lastSignalAt=lastClockAt=captureStartedAt; captureHadHealthySignal=false;
      lastContextTime=context.currentTime;
      noiseCalibrationStarted=captureStartedAt; noiseFloor=.00035; candidate=null; referenceMuteUntil=0;
      oneEuro={value:0,derivative:0,time:0}; lastPitchAt=0; inputRms=0;
      resumeAttempted=false;resumeInFlight=false;retryAudio=false;
      setCaptureState("waiting"); updateMicButton(true);
      resetReading(state.mode==="manual"?manualTargetHint():"Toque uma corda solta; abafe as outras");
      setStatus("Microfone aberto. Aguarde a leitura de entrada.",false);
      updateDiagnostic(true);
      inputTrack.addEventListener?.("mute",()=>{if(token===generation)captureTick();});
      inputTrack.addEventListener?.("unmute",()=>{if(token===generation){resumeAttempted=false;captureTick();}});
      inputTrack.addEventListener?.("ended",()=>{if(token===generation)fail("mediaStream",new Error("Entrada finalizada."));});
      context.addEventListener?.("statechange",()=>{if(token===generation)captureTick();});
      // Independent timer: capture must not silently stop if iOS throttles
      // the visual requestAnimationFrame callbacks.
      captureTimer = window.setInterval(captureTick,24);
      captureTick();
      requestWakeLockForTuner(token);
      animationFrame=requestAnimationFrame(processAudioFrame);
    } catch (error) { fail("audioCtx",error); }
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
  updateSensitivityHint();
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
  document.getElementById("tuner-recalibrate")?.addEventListener("click",()=>{noiseCalibrationStarted=0;noiseFloor=.00035;candidate=null;resetReading("Filtro reiniciado · toque uma corda por vez");closeTuningSheet();if(stream)ui.signalState.textContent="Calibrando filtro";});
  document.getElementById("tuner-next-string")?.addEventListener("click",()=>{const start=(state.selected??detectedStringIndex??-1)+1;const next=Array.from({length:6},(_,i)=>(start+i)%6).find(i=>!confirmedStrings.has(i));if(next!==undefined)selectString(next,false);});
  pegs.forEach(peg=>peg.addEventListener("click",()=>selectString(Number(peg.dataset.peg))));
  ui.sensitivity.addEventListener("change", () => { state.sensitivity = ui.sensitivity.value; updateSensitivityHint(); savePreferences(); resetReading("Sensibilidade atualizada · toque uma nota"); });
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
    if (referenceSounds.size) { stopReferenceSounds(); resetReading(); }
    else playReference(state.selected??detectedStringIndex??[0,1,2,3,4,5].find(i=>!confirmedStrings.has(i))??0);
  });
  ui.restartMic?.addEventListener("click",()=>startMic(true));
  if (ui.micToggle.dataset.listenerBound !== "true") {
    ui.micToggle.addEventListener("click", () => {
      if (stream || ui.micToggle.classList.contains("is-listening")) stopMicrophone(true);
      else startMic(retryAudio).catch(error => {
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
