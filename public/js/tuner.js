(() => {
  "use strict";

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
    needle: document.getElementById("tuner-needle"),
    cents: document.getElementById("tuner-cents"),
    note: document.getElementById("tuner-note"),
    separator: document.getElementById("tuner-readout-separator"),
    frequency: document.getElementById("tuner-frequency"),
    instruction: document.getElementById("tuner-instruction"),
    direction: document.getElementById("tuner-direction"),
    signalState: document.getElementById("tuner-signal-state"),
    status: document.getElementById("tuner-status"),
    micToggle: document.getElementById("tuner-mic-toggle"),
    autoToggle: document.getElementById("tuner-auto-toggle"),
    referenceToggle: document.getElementById("tuner-reference-toggle"),
    a4Range: document.getElementById("tuner-a4-range"),
    a4Output: document.getElementById("tuner-a4-output"),
    signalToggle: document.getElementById("tuner-signal-toggle")
  };

  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch (error) {
      console.warn("Falha lendo as preferências do afinador:", error);
      return {};
    }
  })();
  const state = {
    preset: Object.prototype.hasOwnProperty.call(PRESETS, saved.preset) ? saved.preset : "standard",
    a4: Number.isFinite(Number(saved.a4)) ? Math.min(450, Math.max(430, Number(saved.a4))) : 440,
    mode: saved.autoEnabled === false ? "manual" : "auto",
    selected: null,
    resumeAutoAfterManual: false,
    signal: saved.signal === true
  };
  let audioContext = null;
  let analyser = null;
  let source = null;
  let stream = null;
  let wakeLock = null;
  let animationFrame = 0;
  let sampleBuffer = null;
  let decimatedBuffer = null;
  let differenceBuffer = null;
  let referenceAnimationFrame = 0;
  let lastAnalysisAt = 0;
  let lastPitchAt = 0;
  let smoothedFrequency = 0;
  let inTuneSince = 0;
  let tunedSignaled = false;
  let pulseTimer = 0;
  let generation = 0;
  let referenceRequest = 0;
  let signalRms = 0;
  const pitchHistory = [];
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
    const areaRect = instrumentArea.getBoundingClientRect();
    const svgRect = headstock.getBoundingClientRect();
    if (!areaRect.width || !areaRect.height || !svgRect.width || !svgRect.height) return;
    const scale = Math.min(svgRect.width / 220, svgRect.height / 410);
    const buttonSize = parseFloat(getComputedStyle(stringButtons[0]).width) || 48;
    const actualSpacing = 46 * scale;
    const rowSpacing = Math.max(actualSpacing, buttonSize + 2);
    const middle = svgRect.top - areaRect.top + 102 * scale;
    const centers = [middle - rowSpacing, middle, middle + rowSpacing];
    stringOptions.forEach((option, index) => {
      option.style.top = (centers[index % 3] - buttonSize / 2) + "px";
    });
  }

  window.addEventListener("resize", () => requestAnimationFrame(layoutTunerStrings));
  if ("ResizeObserver" in window && instrumentArea) {
    new ResizeObserver(() => requestAnimationFrame(layoutTunerStrings)).observe(instrumentArea);
  }
  requestAnimationFrame(layoutTunerStrings);

  function savePreferences() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        preset: state.preset,
        a4: state.a4,
        autoEnabled: state.mode === "auto",
        signal: state.signal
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
    if (ui.referenceToggle) ui.referenceToggle.hidden = !isError;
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
    try {
      window.CifraAudio.setSessionType("playback");
    } catch (error) {
      console.warn("Não foi possível ajustar a sessão de áudio:", error);
    }
    return audioContext;
  }

  async function resumeAudioContext() {
    const context = getAudioContext();
    if (context.state !== "running") await context.resume();
    return context;
  }

  function makeTickScale() {
    const fragment = document.createDocumentFragment();
    for (let cents = -100; cents <= 100; cents += 10) {
      const tick = document.createElement("span");
      tick.className = "tuner-tick" + (cents === 0 ? " center" : cents % 50 === 0 ? " major" : "");
      tick.style.left = ((cents + 100) / 2) + "%";
      fragment.appendChild(tick);
    }
    ui.ticks.replaceChildren(fragment);
  }

  function updatePresetLabel() {
    const name = state.preset === "standard" ? "Padrão" :
      state.preset === "eb" ? "Meio tom abaixo" :
      state.preset === "dropd" ? "Drop D" : "Cromático";
    ui.tuningLabel.textContent = "Violão 6 cordas · " + name;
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

  function resetReading(message) {
    ui.note.textContent = "--";
    ui.separator.hidden = true;
    ui.frequency.textContent = "";
    ui.cents.textContent = "--";
    ui.instruction.textContent = "";
    ui.direction.textContent = message || "Toque uma corda ou ative o microfone";
    ui.signalState.textContent = stream ? "MICROFONE ATIVO" : "PRONTO PARA AFINAR";
    ui.meter.dataset.tunerState = "idle";
    ui.meter.style.setProperty("--needle-offset", "0px");
    ui.meter.classList.toggle("is-listening", Boolean(stream));
    inTuneSince = 0;
    tunedSignaled = false;
    pitchHistory.length = 0;
    smoothedFrequency = 0;
    stringPaths.forEach(path => path.classList.remove("active", "is-in-tune"));
    pegs.forEach(peg => peg.classList.remove("active", "is-in-tune"));
    stringIndicators.forEach(indicator => indicator.classList.remove("active", "is-in-tune"));
    stringButtons.forEach(button => button.classList.remove("active", "is-in-tune"));
    if (state.mode === "manual" && state.selected !== null) markSelectedString();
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
    state.mode = mode === "manual" ? "manual" : "auto";
    state.selected = null;
    state.resumeAutoAfterManual = false;
    ui.autoToggle.classList.toggle("active", state.mode === "auto");
    ui.autoToggle.setAttribute("aria-checked", String(state.mode === "auto"));
    resetReading(state.mode === "manual" ? "Toque uma corda ou ative AUTO" : "Toque uma corda ou ative o microfone");
    savePreferences();
  }

  function updatePreset(presetName) {
    if (!Object.prototype.hasOwnProperty.call(PRESETS, presetName)) return;
    state.preset = presetName;
    state.selected = null;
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
    ui.cents.textContent = "0 c";
    ui.instruction.textContent = "Referência";
    ui.direction.textContent = message || "Tom sintetizado para afinar de ouvido";
    ui.signalState.textContent = "CORDA " + (6 - index) + " · " + Math.round(frequency) + " HZ";
    ui.meter.dataset.tunerState = "reference";
    ui.meter.style.setProperty("--needle-offset", "0px");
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
    if (ui.referenceToggle) {
      ui.referenceToggle.textContent = "♪";
      ui.referenceToggle.setAttribute("aria-label", "Tocar tom de referência");
    }
  }

  async function playReference(index) {
    stopReferenceSounds();
    const frequency = frequencyForMidi(presetMidi(index));
    const requestToken = ++referenceRequest;
    try {
      const context = await resumeAudioContext();
      if (requestToken !== referenceRequest || root.classList.contains("hidden")) return;
      const now = context.currentTime;
      const master = context.createGain();
      master.gain.setValueAtTime(0.8, now);
      const output = window.CifraGuitarSynth.createOutput(context, master);
      const source = context.createBufferSource();
      const voiceGain = context.createGain();
      source.buffer = window.CifraGuitarSynth.renderGuitarStringBuffer(context, frequency);
      voiceGain.gain.setValueAtTime(0.0001, now);
      voiceGain.gain.linearRampToValueAtTime(0.2, now + 0.02);
      voiceGain.gain.setValueAtTime(0.2, now + 1.3);
      voiceGain.gain.linearRampToValueAtTime(0.0001, now + 1.35);
      source.connect(voiceGain);
      voiceGain.connect(output.input);
      source.start(now);
      source.stop(now + 1.4);
      const sound = {
        nodes: [source],
        connections: [voiceGain, master].concat(output.nodes),
        timer: 0,
        ended: 0
      };
      referenceSounds.add(sound);
      if (!stream && !referenceAnimationFrame) referenceAnimationFrame = requestAnimationFrame(animateReferenceVibration);
      if (ui.referenceToggle && !ui.referenceToggle.hidden) {
        ui.referenceToggle.textContent = "■";
        ui.referenceToggle.setAttribute("aria-label", "Silenciar tom de referência");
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
              ui.referenceToggle.textContent = "♪";
              ui.referenceToggle.setAttribute("aria-label", "Tocar tom de referência");
            }
          }
        }, { once: true });
      sound.timer = window.setTimeout(() => {
        referenceSounds.delete(sound);
        sound.connections.forEach(node => {
          try { node.disconnect(); } catch (_) { /* Natural end cleanup. */ }
        });
        if (!referenceSounds.size && ui.referenceToggle) {
          ui.referenceToggle.textContent = "♪";
          ui.referenceToggle.setAttribute("aria-label", "Tocar tom de referência");
        }
      }, 1500);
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

  function selectString(index) {
    if (state.selected === index) {
      state.selected = null;
      const resumeAuto = state.resumeAutoAfterManual;
      state.resumeAutoAfterManual = false;
      state.mode = resumeAuto ? "auto" : "manual";
      ui.autoToggle.classList.toggle("active", state.mode === "auto");
      ui.autoToggle.setAttribute("aria-checked", String(state.mode === "auto"));
      stopReferenceSounds();
      resetReading(state.mode === "auto" ? "Toque uma corda ou ative o microfone" : "Toque uma corda ou ative AUTO");
      savePreferences();
      return;
    }
    if (state.mode === "auto") state.resumeAutoAfterManual = true;
    state.mode = "manual";
    state.selected = index;
    ui.autoToggle.classList.remove("active");
    ui.autoToggle.setAttribute("aria-checked", "false");
    markSelectedString(false);
    showTarget(index, "Tom sintetizado para afinar de ouvido");
    savePreferences();
    playReference(index);
  }

  function setNeedle(cents) {
    const scaleWidth = Math.max(100, ui.scale.clientWidth - 2);
    const offset = Math.max(-scaleWidth * 0.43, Math.min(scaleWidth * 0.43, cents / 100 * scaleWidth * 0.43));
    ui.meter.style.setProperty("--needle-offset", offset.toFixed(1) + "px");
  }

  function tunedPulse() {
    if (!state.signal) return;
    if (pulseTimer) window.clearTimeout(pulseTimer);
    root.classList.add("tuner-tuned-pulse");
    pulseTimer = window.setTimeout(() => {
      pulseTimer = 0;
      root.classList.remove("tuner-tuned-pulse");
    }, 650);
    if (!audioContext || audioContext.state !== "running") return;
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
    if (state.mode === "manual" && state.selected === null) {
      resetReading("Toque uma corda ou ative AUTO");
      return;
    }

    let targetMidi;
    let stringIndex;
    let note;
    let cents;
    if (state.mode === "manual") {
      targetMidi = presetMidi(state.selected);
      stringIndex = state.selected;
      note = { note: noteForMidi(targetMidi) };
      cents = 1200 * Math.log2(frequency / frequencyForMidi(targetMidi));
    } else if (state.preset === "chromatic") {
      note = noteForFrequency(frequency);
      targetMidi = note.midi;
      cents = note.cents;
      stringIndex = nearestStringIndex(frequency);
    } else {
      let closest = null;
      PRESETS[state.preset].midi.forEach((midi, index) => {
        const delta = 1200 * Math.log2(frequency / frequencyForMidi(midi));
        if (!closest || Math.abs(delta) < Math.abs(closest.cents)) {
          closest = { midi, index, cents: delta };
        }
      });
      targetMidi = closest.midi;
      stringIndex = closest.index;
      cents = closest.cents;
      note = { note: noteForMidi(targetMidi) };
    }

    const observed = noteForFrequency(frequency);
    const correctOctave = Math.floor(observed.midi / 12) === Math.floor(targetMidi / 12);
    if (state.preset !== "chromatic" && !correctOctave && Math.abs(cents) > 70) {
      inTuneSince = 0;
      tunedSignaled = false;
      ui.note.textContent = observed.note;
      ui.separator.hidden = false;
      ui.frequency.textContent = frequency.toFixed(1) + " Hz";
      ui.cents.textContent = "--";
      ui.instruction.textContent = "Confira a oitava";
      ui.direction.textContent = "Harmônico detectado; toque a corda solta";
      ui.signalState.textContent = "SINAL DE HARMÔNICO";
      ui.meter.dataset.tunerState = "harmonic";
      ui.meter.classList.toggle("is-listening", Boolean(stream));
      setNeedle(0);
      markDetectedString(null, false);
      ui.note.removeAttribute("aria-label");
      return;
    }

    const roundedCents = Math.round(cents);
    const tunedNow = Math.abs(cents) <= 4;
    if (tunedNow) {
      if (!inTuneSince) inTuneSince = now;
    } else {
      inTuneSince = 0;
      tunedSignaled = false;
    }
    const stable = tunedNow && now - inTuneSince >= 450;
    if (stable && !tunedSignaled) {
      tunedSignaled = true;
      tunedPulse();
    }

    let tunerState;
    let instruction;
    if (cents <= -35) {
      tunerState = "flat-strong";
      instruction = "Aperte bem a corda ↑";
    } else if (cents <= -10) {
      tunerState = "flat";
      instruction = "Aperte um pouco ↑";
    } else if (cents < -4) {
      tunerState = "flat-near";
      instruction = "Quase lá, dê um toque para cima ↑";
    } else if (cents <= 4) {
      tunerState = "in-tune";
      instruction = "Afinada! ✓";
    } else if (cents <= 12) {
      tunerState = "sharp-near";
      instruction = "Quase lá, solte de leve ↓";
    } else if (cents <= 35) {
      tunerState = "sharp";
      instruction = "Solte a corda ↓";
    } else if (cents <= 70) {
      tunerState = "sharp-strong";
      instruction = "Solte bem a corda ↓";
    } else if (correctOctave && confidence >= 0.85) {
      tunerState = "sharp-danger";
      instruction = "Afrouxe a corda agora senão pode quebrar! ⚠";
    } else {
      tunerState = "sharp-strong";
      instruction = "Solte bem a corda ↓";
    }

    ui.note.textContent = note.note;
    ui.separator.hidden = false;
    ui.frequency.textContent = frequency.toFixed(1) + " Hz";
    ui.cents.textContent = (roundedCents > 0 ? "+" : "") + roundedCents;
    ui.instruction.textContent = instruction;
    ui.direction.textContent = state.mode === "manual"
      ? "Corda " + (6 - state.selected) + " · ajuste até o centro"
      : state.preset === "chromatic"
        ? "Cromático · corda mais próxima: " + (6 - stringIndex) + "ª"
        : "Corda " + (6 - stringIndex) + " · " + (cents < 0 ? "grave" : cents > 0 ? "aguda" : "no tom");
    ui.signalState.textContent = stable ? "AFINADA" : "SINAL DETECTADO";
    ui.meter.dataset.tunerState = stable ? "in-tune" : tunerState;
    ui.meter.classList.toggle("is-listening", Boolean(stream));
    setNeedle(stable ? 0 : cents);
    if (state.mode === "manual") markSelectedString(stable);
    else markDetectedString(stringIndex, stable);
    if (stable) ui.note.setAttribute("aria-label", note.note + ", afinada");
    else ui.note.removeAttribute("aria-label");
  }

  function yinFrequency(data, sampleRate) {
    const size = data.length;
    const minTau = Math.max(2, Math.floor(sampleRate / 1000));
    const maxTau = Math.min(Math.floor(sampleRate / 65), Math.floor(size / 2) - 1);
    if (maxTau <= minTau) return null;
    let cumulative = 0;
    for (let tau = minTau; tau <= maxTau; tau++) {
      let difference = 0;
      const limit = size - maxTau;
      for (let i = 0; i < limit; i++) {
        const delta = data[i] - data[i + tau];
        difference += delta * delta;
      }
      cumulative += difference;
      differenceBuffer[tau] = cumulative > 0 ? difference * tau / cumulative : 1;
    }
    let bestTau = -1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (differenceBuffer[tau] < 0.14) {
        while (tau < maxTau && differenceBuffer[tau + 1] < differenceBuffer[tau]) tau++;
        bestTau = tau;
        break;
      }
    }
    if (bestTau < 0) {
      let bestValue = 0.3;
      for (let tau = minTau; tau <= maxTau; tau++) {
        if (differenceBuffer[tau] < bestValue) {
          bestValue = differenceBuffer[tau];
          bestTau = tau;
        }
      }
    }
    if (bestTau < 0) return null;
    const confidence = 1 - differenceBuffer[bestTau];
    if (confidence < 0.62) return null;
    const before = differenceBuffer[Math.max(minTau, bestTau - 1)];
    const center = differenceBuffer[bestTau];
    const after = differenceBuffer[Math.min(maxTau, bestTau + 1)];
    const denominator = 2 * (before - 2 * center + after);
    const adjustment = denominator ? (before - after) / denominator : 0;
    const period = bestTau + Math.max(-0.5, Math.min(0.5, adjustment));
    return period > 0 ? { frequency: sampleRate / period, confidence } : null;
  }

  function median(values) {
    const ordered = values.slice().sort((a, b) => a - b);
    return ordered[Math.floor(ordered.length / 2)];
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

  function processAudioFrame(now) {
    if (!analyser || !stream) {
      animationFrame = 0;
      return;
    }
    animationFrame = requestAnimationFrame(processAudioFrame);
    updateStringVibration(now);
    if (now - lastAnalysisAt < 48) return;
    lastAnalysisAt = now;
    analyser.getFloatTimeDomainData(sampleBuffer);
    let sum = 0;
    let mean = 0;
    for (let i = 0; i < sampleBuffer.length; i++) {
      const value = sampleBuffer[i];
      sum += value * value;
      mean += value;
    }
    signalRms = Math.sqrt(sum / sampleBuffer.length);
    if (signalRms < 0.0045) {
      signalRms = 0;
      if (now - lastPitchAt > 350 && ui.note.textContent !== "—") {
        resetReading("Toque uma corda para continuar");
      }
      return;
    }
    mean /= sampleBuffer.length;
    for (let i = 0; i < decimatedBuffer.length; i++) {
      decimatedBuffer[i] = sampleBuffer[i * 2] - mean;
    }
    const reading = yinFrequency(decimatedBuffer, audioContext.sampleRate / 2);
    if (!reading || reading.frequency < 55 || reading.frequency > 1100) {
      if (now - lastPitchAt > 600 && ui.note.textContent !== "—") resetReading("Sinal fraco. Toque uma corda isolada.");
      return;
    }
    if (smoothedFrequency && Math.abs(reading.frequency / smoothedFrequency - 1) > 0.38) {
      pitchHistory.length = 0;
      smoothedFrequency = 0;
      inTuneSince = 0;
      tunedSignaled = false;
    }
    pitchHistory.push(reading.frequency);
    if (pitchHistory.length > 5) pitchHistory.shift();
    const filtered = median(pitchHistory);
    smoothedFrequency = smoothedFrequency ? smoothedFrequency * 0.68 + filtered * 0.32 : filtered;
    lastPitchAt = now;
    updatePitchDisplay(smoothedFrequency, now, reading.confidence);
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
    ui.micToggle.querySelector("span").textContent = active ? "Ouvindo... (Pausar)" : "Ativar microfone";
    ui.meter.classList.toggle("is-listening", active);
  }

  function stopMicrophone(announce) {
    generation++;
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    const hadStream = Boolean(stream);
    if (stream) stream.getTracks().forEach(track => track.stop());
    stream = null;
    window.CifraAudio.setSessionType("auto");
    if (source) {
      source.disconnect();
      source = null;
    }
    if (analyser) {
      analyser.disconnect();
      analyser = null;
    }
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
      setStatus("[etapa:suporte] Contexto inseguro ou API indispon\u00edvel (" + location.protocol + ")", true);
      return;
    }
    const token = ++generation;
    updateMicButton(true);
    setStatus("Aguardando permiss\u00e3o do microfone...", false);
    const reportError = (stage, error) => {
      if (token !== generation) return;
      if (stream) stream.getTracks().forEach(track => track.stop());
      stream = null;
      if (source) { source.disconnect(); source = null; }
      if (analyser) { analyser.disconnect(); analyser = null; }
      if (audioContext && audioContext.state !== "closed") audioContext.close().catch(() => {});
      audioContext = null;
      window.CifraAudio.setSessionType("auto");
      updateMicButton(false);
      const detail = (error && error.name || "Error") + ": " + (error && error.message || String(error));
      console.warn("[etapa:" + stage + "] " + detail, error);
      resetReading("Use o modo manual ou tente ativar novamente");
      setStatus("[etapa:" + stage + "] " + detail, true);
      ui.signalState.textContent = "MICROFONE INDISPON\u00cdVEL";
    };
    if ("audioSession" in navigator) {
      try {
        const configured = window.CifraAudio.setSessionType("play-and-record");
        if (!configured && navigator.audioSession.type !== "play-and-record") throw new Error("Nao foi possivel configurar play-and-record.");
      } catch (error) { reportError("audioSession", error); return; }
    }
    let requestedStream;
    try {
      requestedStream = await mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (_) {
      try { requestedStream = await mediaDevices.getUserMedia({ audio: true }); }
      catch (error) { reportError("getUserMedia", error); return; }
    }
    if (token !== generation || !root.isConnected || root.classList.contains("hidden")) { requestedStream.getTracks().forEach(track => track.stop()); return; }
    stream = requestedStream;
    try {
      const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio API indispon\u00edvel.");
      const context = getAudioContext();
      if (context.state === "suspended") await context.resume();
      if (token !== generation) return;
      source = context.createMediaStreamSource(stream);
      analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);
      sampleBuffer = new Float32Array(analyser.fftSize);
      decimatedBuffer = new Float32Array(analyser.fftSize / 2);
      differenceBuffer = new Float32Array(Math.floor(context.sampleRate / 2 / 65) + 2);
      lastAnalysisAt = 0;
      lastPitchAt = 0;
      updateMicButton(true);
      setStatus("Microfone ativo. Toque uma corda isolada para melhor precis\u00e3o.", false);
      ui.signalState.textContent = "MICROFONE ATIVO";
      ui.meter.classList.add("is-listening");
      requestWakeLockForTuner(token);
      animationFrame = requestAnimationFrame(processAudioFrame);
    } catch (error) { reportError("audioCtx", error); }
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

  makeTickScale();
  updatePresetLabel();
  ui.a4Range.value = String(state.a4);
  ui.a4Output.value = state.a4.toFixed(1).replace(/\.0$/, "") + " Hz";
  ui.signalToggle.checked = state.signal;
  selectMode(state.mode);
  markSelectedString(false);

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
  ui.a4Range.addEventListener("input", () => {
    state.a4 = Number(ui.a4Range.value);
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
  ui.referenceToggle.addEventListener("click", () => {
    if (referenceSounds.size) stopReferenceSounds();
    else playReference(state.selected === null ? 0 : state.selected);
  });
  ui.micToggle.addEventListener("click", () => {
    if (stream || ui.micToggle.classList.contains("is-listening")) stopMicrophone(true);
    else startMic();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (stream || ui.micToggle.classList.contains("is-listening"))) stopMicrophone(false);
  });
  window.addEventListener("pagehide", stop);
  new MutationObserver(() => {
    if (root.classList.contains("hidden") && (stream || audioContext || wakeLock || referenceSounds.size)) stop();
  }).observe(root, { attributes: true, attributeFilter: ["class"] });

  window.GuitarTuner = { stop };
})();
