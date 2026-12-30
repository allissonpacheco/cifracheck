window.CifraAudio = { setSessionType(type) { if (!("audioSession" in navigator)) return false; try { if (type === "playback" && navigator.audioSession.type === "play-and-record") return false; navigator.audioSession.type = type; return true; } catch (error) { console.warn("Falha ajustando audioSession:", error); return false; } } };

(() => {
  const stageRoot = document.getElementById("stage-root");
  const speedLevels = [0.4, 0.6, 0.8, 1.0, 1.25, 1.5, 2.0, 2.5];
  const speedStoragePrefix = "caderno_v4_stage_scroll_speed:";
  const countdownStorageKey = "cifracheck-stage-countdown";
  const beatPositions = {
    B1: { beats: 4, positions: [0, 1, 1.5, 2, 2.5, 3] },
    B2: { beats: 3, positions: [0, 1, 2] },
    B3: { beats: 4, positions: [0, 1, 1.5, 2, 3, 3.5] },
    B4: { beats: 3, positions: [0, 0.5, 1, 1.5, 2, 2.5] }
  };
  const playIcon = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 9 6-9 6z"/></svg>';
  const stopIcon = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1"/></svg>';
  const minusIcon = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>';
  const plusIcon = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14m-7-7h14"/></svg>';

  if (!stageRoot) return;

  let speedIndex = 3;
  let scrollSongId = "";
  let scrollFrame = 0;
  let scrollLastTime = 0;
  let scrollAccumulator = 0;
  let pauseUntil = 0;
  let scrollRunning = false;
  let scrollCountdownEnabled = true;
  let countdownTimer = 0;
  let countdownLayer = null;
  let currentPreview = null;
  let isolatedChordSound = null;
  let isolatedChordGeneration = 0;
  let previewGeneration = 0;
  let scrollSyncFrame = 0;
  const guitarBufferCache = new Map();

  
function guitarDecayForFrequency(frequency) {
    const lowE = 82.4;
    const highE = 329.6;
    const blend = Math.max(0, Math.min(1, (frequency - lowE) / (highE - lowE)));
    return 3.1 - blend * 1.2;
  }

  function renderGuitarStringBuffer(context, frequency, options = {}) {
    const sampleRate = context.sampleRate;
    const roundedFrequency = Math.round(frequency * 10) / 10;
    const decaySeconds = Math.max(1.8, Math.min(3.2, Number(options.decaySeconds) || guitarDecayForFrequency(frequency)));
    const pluckPosition = Math.max(0.08, Math.min(0.32, Number(options.pluckPosition) || 0.2));
    const key = sampleRate + ":" + roundedFrequency.toFixed(1) + ":" + decaySeconds.toFixed(2) + ":" + pluckPosition.toFixed(2);
    const cached = guitarBufferCache.get(key);
    if (cached) return cached;

    const period = sampleRate / frequency;
    const delay = Math.max(2, period - 0.5);
    const integerDelay = Math.floor(delay);
    const fraction = delay - integerDelay;
    const omega = 2 * Math.PI * frequency / sampleRate;
    const denominator = Math.sin((1 + fraction) * omega / 2);
    const allpass = Math.abs(denominator) < 1e-9
      ? 1
      : Math.sin((1 - fraction) * omega / 2) / denominator;
    const durationSamples = Math.ceil(sampleRate * decaySeconds);
    const buffer = context.createBuffer(1, durationSamples, sampleRate);
    const output = buffer.getChannelData(0);
    const filteredNoise = new Float32Array(integerDelay);
    const delayLine = new Float32Array(integerDelay);
    const pickDelay = Math.max(1, Math.round(period * pluckPosition));
    const cutoff = Math.min(sampleRate * 0.42, Math.max(900, frequency * 7));
    const lowpassCoefficient = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate);
    let lowpassState = 0;
    let peak = 0;

    for (let i = 0; i < integerDelay; i++) {
      const noise = Math.random() * 2 - 1;
      lowpassState += lowpassCoefficient * (noise - lowpassState);
      filteredNoise[i] = lowpassState;
    }
    for (let i = 0; i < integerDelay; i++) {
      const delayedNoise = i >= pickDelay ? filteredNoise[i - pickDelay] : 0;
      const click = i < sampleRate * 0.003
        ? Math.sin(2 * Math.PI * 2400 * i / sampleRate) * Math.exp(-i / (sampleRate * 0.0012)) * 0.08
        : 0;
      const taper = Math.exp(-i / (sampleRate * 0.02));
      const excitation = (filteredNoise[i] - delayedNoise + click) * taper;
      delayLine[i] = excitation;
      peak = Math.max(peak, Math.abs(excitation));
    }

    const normalization = peak > 0 ? 0.72 / peak : 1;
    for (let i = 0; i < integerDelay; i++) delayLine[i] *= normalization;
    const feedback = Math.pow(10, -3 / (frequency * decaySeconds));
    let writeIndex = 0;
    let previousInput = 0;
    let previousAllpass = 0;
    let previousFiltered = 0;

    for (let i = 0; i < durationSamples; i++) {
      const input = delayLine[writeIndex];
      const fractional = allpass * input + previousInput - allpass * previousAllpass;
      previousInput = input;
      previousAllpass = fractional;
      const filtered = 0.5 * (fractional + previousFiltered);
      previousFiltered = fractional;
      output[i] = input;
      delayLine[writeIndex] = filtered * feedback;
      writeIndex = (writeIndex + 1) % integerDelay;
    }

    guitarBufferCache.set(key, buffer);
    if (guitarBufferCache.size > 128) guitarBufferCache.delete(guitarBufferCache.keys().next().value);
    return buffer;
  }

  function createGuitarOutput(context, masterGain) {
    const highpass = context.createBiquadFilter();
    const bodyPeak = context.createBiquadFilter();
    const warmthPeak = context.createBiquadFilter();
    const lowpass = context.createBiquadFilter();
    const compressor = context.createDynamicsCompressor();
    highpass.type = "highpass";
    highpass.frequency.value = 70;
    highpass.Q.value = 0.707;
    bodyPeak.type = "peaking";
    bodyPeak.frequency.value = 105;
    bodyPeak.Q.value = 1.8;
    bodyPeak.gain.value = 4;
    warmthPeak.type = "peaking";
    warmthPeak.frequency.value = 220;
    warmthPeak.Q.value = 1;
    warmthPeak.gain.value = 2;
    lowpass.type = "lowpass";
    lowpass.frequency.value = 4800;
    lowpass.Q.value = 0.65;
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.012;
    compressor.release.value = 0.22;
    highpass.connect(bodyPeak);
    bodyPeak.connect(warmthPeak);
    warmthPeak.connect(lowpass);
    lowpass.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(context.destination);
    return { input: highpass, nodes: [highpass, bodyPeak, warmthPeak, lowpass, compressor] };
  }

  window.CifraGuitarSynth = { renderGuitarStringBuffer, createOutput: createGuitarOutput };

  try {
    scrollCountdownEnabled = localStorage.getItem(countdownStorageKey) !== "false";
  } catch (error) {
    console.warn("Falha lendo a preferência de contagem do palco:", error);
  }

  function currentStageCard() {
    const cards = Array.from(stageRoot.querySelectorAll(".stage-card"));
    if (!cards.length) return null;
    if (v3StageMode !== "marathon") return cards[0];
    const anchorY = Math.min(window.innerHeight * 0.36, 260);
    let current = cards[0];
    for (const card of cards) {
      if (card.getBoundingClientRect().top <= anchorY) current = card;
      else break;
    }
    return current;
  }

  function stageSongId(card = currentStageCard()) {
    const label = card && card.querySelector(".tag-id");
    const match = label && label.textContent.match(/\[([^\]]+)\]/);
    return match ? match[1] : state.selectedId;
  }

  function stageSong(card = currentStageCard()) {
    const song = getSong(stageSongId(card));
    return song ? getMasterSong(song) : null;
  }

  function savedSpeedIndex(songId) {
    try {
      const saved = Number(localStorage.getItem(speedStoragePrefix + songId));
      const found = speedLevels.indexOf(saved);
      return found < 0 ? 3 : found;
    } catch (error) {
      console.warn("Falha lendo velocidade do palco:", error);
      return 3;
    }
  }

  function renderScrollControl() {
    const button = document.getElementById("stage-scroll");
    if (!button) return;
    button.classList.toggle("is-running", scrollRunning);
    button.setAttribute("aria-label", scrollRunning ? "Pausar rolagem automática" : "Iniciar rolagem automática");
    button.innerHTML = (scrollRunning
      ? '<svg class="ui-icon stage-control-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6v12m8-12v12"/></svg>'
      : playIcon) + '<span class="scroll-speed-label">' + speedLevels[speedIndex].toFixed(2).replace(/0+$/, "").replace(/\.$/, "") + "×</span>";
  }

  function loadSpeedForCurrentSong() {
    const id = stageSongId();
    if (id === scrollSongId) return;
    scrollSongId = id;
    speedIndex = savedSpeedIndex(id);
    renderScrollControl();
  }

  function saveSpeedForCurrentSong() {
    const id = stageSongId();
    scrollSongId = id;
    try {
      localStorage.setItem(speedStoragePrefix + id, String(speedLevels[speedIndex]));
    } catch (error) {
      console.warn("Falha salvando velocidade do palco:", error);
    }
    renderScrollControl();
  }

  function currentPageBpm() {
    const song = stageSong();
    return Math.max(18, (Number(song && song.bpm) || 76) * 0.34);
  }

  function stopScroll() {
    clearScrollCountdown();
    scrollRunning = false;
    if (scrollFrame) cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    scrollAccumulator = 0;
    renderScrollControl();
  }

  function scrollTick(now) {
    if (!scrollRunning) return;
    loadSpeedForCurrentSong();
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
      stopScroll();
      return;
    }
    if (now < pauseUntil) {
      scrollLastTime = now;
      scrollFrame = requestAnimationFrame(scrollTick);
      return;
    }
    const elapsed = Math.min(100, Math.max(0, now - scrollLastTime));
    scrollLastTime = now;
    scrollAccumulator += currentPageBpm() * speedLevels[speedIndex] * elapsed / 1000;
    if (scrollAccumulator >= 1) {
      const pixels = Math.floor(scrollAccumulator);
      window.scrollBy(0, pixels);
      scrollAccumulator -= pixels;
    }
    scrollFrame = requestAnimationFrame(scrollTick);
  }

  function toggleScroll() {
    if (scrollRunning) {
      stopScroll();
      return;
    }
    if (countdownTimer) {
      clearScrollCountdown();
      return;
    }
    loadSpeedForCurrentSong();
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
      window.scrollTo(0, 0);
    }
    if (scrollCountdownEnabled) {
      startScrollCountdown();
      return;
    }
    startScrollNow();
  }

  function ensureCountdownLayer() {
    if (countdownLayer) return countdownLayer;
    countdownLayer = document.createElement("div");
    countdownLayer.className = "stage-countdown-layer";
    countdownLayer.hidden = true;
    countdownLayer.innerHTML = '<div class="stage-countdown-card" role="dialog" aria-label="Contagem para rolagem automática">' +
      '<button type="button" class="stage-countdown-cancel" data-countdown-cancel aria-label="Cancelar contagem">×</button>' +
      '<button type="button" class="stage-countdown-now" aria-label="Iniciar rolagem agora"><strong>3</strong></button>' +
      '<small>Toque no número para começar agora</small></div>';
    countdownLayer.addEventListener("click", event => {
      if (event.target === countdownLayer || event.target.closest("[data-countdown-cancel]")) {
        clearScrollCountdown();
        return;
      }
      if (event.target.closest(".stage-countdown-now")) startScrollNow();
    });
    document.body.appendChild(countdownLayer);
    return countdownLayer;
  }

  function clearScrollCountdown() {
    if (countdownTimer) window.clearInterval(countdownTimer);
    countdownTimer = 0;
    if (countdownLayer) countdownLayer.hidden = true;
  }

  function startScrollCountdown() {
    clearScrollCountdown();
    const layer = ensureCountdownLayer();
    const number = layer.querySelector(".stage-countdown-now strong");
    let remaining = 3;
    number.textContent = String(remaining);
    layer.hidden = false;
    countdownTimer = window.setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        startScrollNow();
        return;
      }
      number.textContent = String(remaining);
    }, 1000);
  }

  function startScrollNow() {
    clearScrollCountdown();
    loadSpeedForCurrentSong();
    if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) {
      window.scrollTo(0, 0);
    }
    scrollRunning = true;
    scrollLastTime = performance.now();
    pauseUntil = 0;
    scrollFrame = requestAnimationFrame(scrollTick);
    renderScrollControl();
  }

  function setScrollCountdownEnabled(enabled) {
    scrollCountdownEnabled = Boolean(enabled);
    try {
      localStorage.setItem(countdownStorageKey, String(scrollCountdownEnabled));
    } catch (error) {
      console.warn("Falha salvando a preferência de contagem do palco:", error);
    }
    const action = document.querySelector('[data-stage-action="countdown"]');
    if (action) {
      action.setAttribute("aria-pressed", String(scrollCountdownEnabled));
      action.textContent = "Contagem 3 · 2 · 1: " + (scrollCountdownEnabled ? "ligada" : "desligada");
    }
    if (!scrollCountdownEnabled && countdownTimer) startScrollNow();
    return scrollCountdownEnabled;
  }

  function pauseAfterManualScroll() {
    if (scrollRunning) pauseUntil = performance.now() + 2500;
  }

  function replaceScrollControl() {
    const oldButton = document.getElementById("stage-scroll");
    if (!oldButton || oldButton.closest(".scroll-speed-control")) return;
    const control = document.createElement("div");
    control.className = "scroll-speed-control";
    const slower = document.createElement("button");
    slower.type = "button";
    slower.className = "speed-step";
    slower.setAttribute("aria-label", "Diminuir velocidade da rolagem");
    slower.innerHTML = minusIcon;
    const play = oldButton.cloneNode(true);
    play.className = "thumb-scroll-toggle";
    play.id = "stage-scroll";
    const faster = document.createElement("button");
    faster.type = "button";
    faster.className = "speed-step";
    faster.setAttribute("aria-label", "Aumentar velocidade da rolagem");
    faster.innerHTML = plusIcon;
    control.append(slower, play, faster);
    oldButton.replaceWith(control);
    slower.addEventListener("click", () => {
      speedIndex = Math.max(0, speedIndex - 1);
      saveSpeedForCurrentSong();
    });
    faster.addEventListener("click", () => {
      speedIndex = Math.min(speedLevels.length - 1, speedIndex + 1);
      saveSpeedForCurrentSong();
    });
    play.addEventListener("click", toggleScroll);
    renderScrollControl();
  }

  function stripInlineTablature(text) {
    return String(text || "").replace(/(?:^|\s)[EADGB]\|[-0-9hbp~/\\^x()*|]+/gi, " ");
  }

  function extractChordTokens(text) {
    const chords = extractRawChords(stripInlineTablature(text));
    return chords.filter(chord => isValidChordToken(chord)).slice(0, 4);
  }

  function refrainChordsFromRenderedCard(card) {
    const lines = card.querySelectorAll(".sheet-body .cif-line");
    let inRefrain = false;
    const chords = [];
    for (const line of lines) {
      const section = line.querySelector(".cif-sec");
      if (section) {
        inRefrain = /refr[aã]o/i.test(section.textContent);
        continue;
      }
      if (!inRefrain) continue;
      const cleaned = stripInlineTablature(line.textContent);
      if (!line.classList.contains("cif-chord") && !isChordLine(cleaned)) continue;
      chords.push(...extractChordTokens(cleaned));
      if (chords.length >= 4) return chords.slice(0, 4);
    }
    return chords.slice(0, 4);
  }

  function refrainChordsFromRaw(song) {
    const lines = sanitizeV3Text(song.rawText || "").split("\n");
    let inRefrain = false;
    const chords = [];
    for (const line of lines) {
      if (isSectionHeader(line)) {
        inRefrain = /refr[aã]o/i.test(line);
        continue;
      }
      if (!inRefrain) continue;
      const cleaned = stripInlineTablature(line);
      if (!isChordLine(cleaned)) continue;
      chords.push(...extractRawChords(cleaned));
      if (chords.length >= 4) break;
    }
    if (chords.length) return chords.slice(0, 4);
    return lines.flatMap(line => {
      const cleaned = stripInlineTablature(line);
      return isChordLine(cleaned) ? extractRawChords(cleaned) : [];
    }).slice(0, 4);
  }

  function capoFromCard(card, song) {
    const badge = card.querySelector(".sheet-card-badges .s-badge:nth-child(2)");
    const match = badge && badge.textContent.match(/(\d+)/);
    return match ? Number(match[1]) : processSong(song, state.opts).capo;
  }

  function previewChords(card, song, capo) {
    const found = refrainChordsFromRenderedCard(card);
    if (found.length >= 4) return found.map(chord => transposeChordRaw(chord, capo, false)).slice(0, 4);
    const fallback = refrainChordsFromRaw(song);
    if (fallback.length) return fallback.map(chord => transposeChordRaw(chord, capo, false)).slice(0, 4);
    return found.map(chord => transposeChordRaw(chord, capo, false)).slice(0, 4);
  }

  function setPreviewButton(controller, remainingSeconds) {
    if (!controller.button.isConnected) return;
    controller.button.classList.add("is-running");
    const label = controller.metronomeOnly
      ? "Parar · Metro"
      : controller.loop
        ? "Parar · Loop"
        : "Parar (" + Math.max(0, remainingSeconds) + "s)";
    controller.button.innerHTML = stopIcon + label;
    controller.button.setAttribute("aria-label", "Parar prévia");
  }

  function resetPreviewButton(button) {
    if (!button || !button.isConnected) return;
    button.classList.remove("is-running");
    button.innerHTML = playIcon + "Tocar prévia";
    button.setAttribute("aria-label", "Tocar prévia de violão");
  }

  function clearController(controller, fade) {
    controller.timers.forEach(timer => {
      clearTimeout(timer);
      clearInterval(timer);
    });
    controller.timers.clear();
    const now = controller.context.currentTime;
    const shouldFade = fade && controller.masterGain && controller.context.state === "running";
    try {
      if (shouldFade) {
        controller.masterGain.gain.cancelScheduledValues(now);
        controller.masterGain.gain.setValueAtTime(controller.masterGain.gain.value, now);
        controller.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.035);
      }
    } catch (_) {}
    controller.sources.forEach(source => {
      try { source.stop(now + (shouldFade ? 0.04 : 0)); } catch (_) {}
    });
    resetPreviewButton(controller.button);
    const finish = () => {
      controller.nodes.forEach(node => {
        try { node.disconnect(); } catch (_) {}
      });
      if (controller.context.state !== "closed") controller.context.close().catch(() => {});
    };
    if (shouldFade) window.setTimeout(finish, 55);
    else finish();
  }

  function stopPreview(fade = true) {
    previewGeneration++;
    stopIsolatedChord();
    const controller = currentPreview;
    currentPreview = null;
    if (controller) clearController(controller, fade);
  }

  function midiFrequency(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function chordPitchClasses(chord) {
    const parsed = parseChordParts(chord);
    if (!parsed) return [];
    const root = NOTE_TO_SEMI[parsed.root];
    if (root === undefined) return [];
    const quality = parsed.rest || "";
    let intervals = parsed.minor ? [0, 3, 7] : [0, 4, 7];
    if (/[°ºø]|dim/i.test(quality)) intervals = [0, 3, 6];
    else if (/aug|\+/.test(quality)) intervals = [0, 4, 8];
    if (/7M|maj7/i.test(quality)) intervals.push(11);
    else if (/7|9/.test(quality)) intervals.push(10);
    if (/9/.test(quality)) intervals.push(2);
    const bass = parsed.bass ? NOTE_TO_SEMI[parsed.bass] : undefined;
    if (bass !== undefined) intervals[0] = (bass - root + 12) % 12;
    return [...new Set(intervals.map(interval => (root + interval) % 12))];
  }

  function guitarNotesForChord(chord) {
    const pitchClasses = chordPitchClasses(chord);
    if (!pitchClasses.length) return [];
    const tuning = [40, 45, 50, 55, 59, 64];
    return tuning.map(openNote => {
      for (let fret = 0; fret <= 7; fret++) {
        const candidate = openNote + fret;
        if (pitchClasses.includes(candidate % 12)) return candidate;
      }
      return openNote;
    });
  }

  function makeNoiseBuffer(context) {
    const length = Math.ceil(context.sampleRate * 0.08);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) channel[i] = (Math.random() * 2 - 1) * (1 - i / length);
    return buffer;
  }

  function trackAudioGroup(controller, sources, nodes) {
    controller.sources.push(...sources);
    controller.nodes.push(...nodes);
    let remaining = sources.length;
    const cleanup = () => {
      nodes.forEach(node => {
        const index = controller.nodes.indexOf(node);
        if (index >= 0) controller.nodes.splice(index, 1);
        try { node.disconnect(); } catch (_) {}
      });
    };
    sources.forEach(source => {
      source.addEventListener("ended", () => {
        const index = controller.sources.indexOf(source);
        if (index >= 0) controller.sources.splice(index, 1);
        remaining--;
        if (remaining === 0) cleanup();
      }, { once: true });
    });
  }

  function scheduleMutedStrum(controller, atTime) {
    const { context, masterGain } = controller;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = controller.noiseBuffer;
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1450, atTime);
    filter.Q.setValueAtTime(0.9, atTime);
    gain.gain.setValueAtTime(0.0001, atTime);
    gain.gain.linearRampToValueAtTime(0.12, atTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.075);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    source.start(atTime);
    source.stop(atTime + 0.08);
    trackAudioGroup(controller, [source], [filter, gain]);
  }

  function scheduleStrum(controller, chord, direction, atTime) {
    if (direction === "X") {
      scheduleMutedStrum(controller, atTime);
      return;
    }
    const { context, guitarInput } = controller;
    const notes = guitarNotesForChord(chord);
    if (!notes.length) return;
    const orderedNotes = direction === "↑" ? notes.slice(2).reverse() : notes;
    let delay = 0;
    orderedNotes.forEach((midi, index) => {
      if (index) {
        delay += direction === "↑" ? 0.01 + Math.random() * 0.004 : 0.018 + Math.random() * 0.008;
      }
      const start = atTime + delay;
      const source = context.createBufferSource();
      const envelope = context.createGain();
      const frequency = midiFrequency(midi);
      const buffer = renderGuitarStringBuffer(context, frequency);
      const velocity = 0.9 + Math.random() * 0.2;
      const duration = buffer.duration;
      source.buffer = buffer;
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.linearRampToValueAtTime(0.17 * velocity, start + 0.004);
      envelope.gain.setValueAtTime(0.17 * velocity, start + Math.max(0.005, duration - 0.035));
      envelope.gain.linearRampToValueAtTime(0.0001, start + duration);
      source.connect(envelope);
      envelope.connect(guitarInput);
      source.start(start);
      source.stop(start + duration + 0.005);
      trackAudioGroup(controller, [source], [envelope]);
    });
  }

  function scheduleMetroClick(controller, atTime, accent) {
    const { context, masterGain } = controller;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(accent ? 920 : 720, atTime);
    gain.gain.setValueAtTime(0.0001, atTime);
    gain.gain.linearRampToValueAtTime(accent ? 0.075 : 0.045, atTime + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.055);
    oscillator.connect(gain);
    gain.connect(masterGain);
    oscillator.start(atTime);
    oscillator.stop(atTime + 0.06);
    trackAudioGroup(controller, [oscillator], [gain]);
  }

  function stopIsolatedChord() {
    isolatedChordGeneration++;
    const sound = isolatedChordSound;
    isolatedChordSound = null;
    if (!sound) return;
    if (sound.timer) window.clearTimeout(sound.timer);
    if (sound.context.state !== "closed") {
      const now = sound.context.currentTime;
      const shouldFade = sound.context.state === "running";
      try {
        sound.masterGain.gain.cancelScheduledValues(now);
        sound.masterGain.gain.setValueAtTime(sound.masterGain.gain.value, now);
        sound.masterGain.gain.linearRampToValueAtTime(.0001, now + .035);
      } catch (error) {
        console.warn("Falha ao encerrar o acorde isolado:", error);
      }
      sound.sources.forEach(node => {
        try { node.stop(now + (shouldFade ? .04 : 0)); } catch (_) {}
      });
      const finish = () => {
        sound.nodes.forEach(node => {
          try { node.disconnect(); } catch (_) {}
        });
        if (sound.context.state !== "closed") {
          sound.context.close().catch(error => console.warn("Falha encerrando o acorde isolado:", error));
        }
      };
      if (shouldFade) window.setTimeout(finish, 55);
      else finish();
    }
  }

  async function playIsolatedChord(chord, capo) {
    stopPreview(true);
    const token = ++isolatedChordGeneration;
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
      toast("Este navegador não oferece Web Audio API.");
      return;
    }
    let context;
    try {
      window.CifraAudio.setSessionType("playback");
      context = new AudioContextConstructor();
      await context.resume();
      if (token !== isolatedChordGeneration) {
        await context.close();
        return;
      }
      const at = context.currentTime + .025;
      const masterGain = context.createGain();
      masterGain.gain.setValueAtTime(.42, at);
      masterGain.gain.setValueAtTime(.42, at + .45);
      masterGain.gain.exponentialRampToValueAtTime(.0001, at + 1.65);
      const output = createGuitarOutput(context, masterGain);
      const controller = {
        context,
        masterGain,
        guitarInput: output.input,
        sources: [],
        nodes: [masterGain].concat(output.nodes),
        noiseBuffer: makeNoiseBuffer(context)
      };
      isolatedChordSound = { ...controller, timer: 0 };
      const concertChord = transposeChordRaw(chord, Number(capo) || 0, false);
      scheduleStrum(controller, concertChord, "↓", at);
      isolatedChordSound.timer = window.setTimeout(() => {
        if (token === isolatedChordGeneration) stopIsolatedChord();
      }, 1900);
    } catch (error) {
      if (context && context.state !== "closed") context.close().catch(() => {});
      console.warn("Falha ao tocar acorde isolado:", error);
      toast("Não foi possível tocar o acorde.");
    }
  }

  function rhythmForSong(song) {
    return RHYTHMS[song && song.rhythm] || RHYTHMS.B1;
  }

  function previewDuration(rhythm, bpm) {
    const bar = beatPositions[rhythm.code] || beatPositions.B1;
    const secondsPerBar = bar.beats * 60 / bpm;
    const bars = [2, 3, 4].reduce((best, candidate) =>
      Math.abs(candidate * secondsPerBar - 7.25) < Math.abs(best * secondsPerBar - 7.25) ? candidate : best, 2);
    return { bars, secondsPerBar, totalSeconds: bars * secondsPerBar };
  }

  function activateBeat(strip, index, chord) {
    strip.querySelectorAll(".preview-beat").forEach((beat, beatIndex) => {
      beat.classList.toggle("active", beatIndex === index);
    });
    const label = strip.querySelector(".preview-chord");
    if (label && chord) label.textContent = chord;
  }

  function buildPreviewStrip(card, song) {
    const sheet = card.querySelector(".sheet-card");
    const header = sheet && sheet.querySelector(".sheet-card-header");
    if (!sheet || !header || sheet.querySelector(".preview-strip")) return;
    const capo = capoFromCard(sheet, song);
    const chords = previewChords(sheet, song, capo);
    const rhythm = rhythmForSong(song);
    const strip = document.createElement("div");
    strip.className = "preview-strip";
    strip.dataset.songId = song.id;
    strip.dataset.capo = String(capo);
    strip.dataset.loop = "false";
    strip.dataset.metro = "false";
    strip.innerHTML = '<button type="button" class="preview-toggle" aria-label="Tocar prévia de violão">' +
      playIcon + 'Tocar prévia</button>' +
      '<strong class="preview-chord">' + (chords[0] || "—") + '</strong>' +
      '<button type="button" class="preview-option" data-preview-loop aria-pressed="false" title="Repetir a progressão">Loop</button>' +
      '<button type="button" class="preview-option" data-preview-metro aria-pressed="false" title="Metrônomo sincronizado ao BPM">Metro</button>' +
      '<div class="preview-beats" aria-label="' + rhythm.code + '">' +
      rhythm.arrows.map((arrow, index) => '<span class="preview-beat" data-beat="' + index + '">' + arrow.sym + '</span>').join("") +
      '</div>';
    const button = strip.querySelector(".preview-toggle");
    if (!chords.length || !song.rawText || !song.rawText.trim()) {
      button.disabled = true;
      button.title = "Cole uma cifra com refrão para ouvir a prévia";
      strip.querySelector(".preview-chord").textContent = "Sem cifra";
    }
    header.insertAdjacentElement("afterend", strip);
  }

  function injectPreviewStrips() {
    stageRoot.querySelectorAll(".stage-card").forEach(card => {
      const label = card.querySelector(".tag-id");
      const idMatch = label && label.textContent.match(/\[([^\]]+)\]/);
      const displaySong = idMatch ? getSong(idMatch[1]) : stageSong(card);
      const song = displaySong && getMasterSong(displaySong);
      if (song) buildPreviewStrip(card, song);
    });
  }

  function scheduleUiTimer(controller, callback, delay) {
    const timer = setTimeout(() => {
      controller.timers.delete(timer);
      if (currentPreview === controller) callback();
    }, delay);
    controller.timers.add(timer);
    return timer;
  }

  function schedulePreviewMeasure(controller, measure) {
    const measureStart = controller.startAt + measure * controller.duration.secondsPerBar;
    const chord = !controller.metronomeOnly && controller.chords.length
      ? controller.chords[measure % controller.chords.length]
      : "";
    controller.bar.positions.forEach((position, index) => {
      const stroke = controller.rhythm.arrows[index];
      const atTime = measureStart + position * controller.beatSeconds;
      if (chord && stroke) scheduleStrum(controller, chord, stroke.sym, atTime);
      const delay = Math.max(0, (atTime - controller.context.currentTime) * 1000);
      scheduleUiTimer(controller, () => activateBeat(controller.strip, index, chord), delay);
    });
    if (controller.metro) {
      for (let beat = 0; beat < controller.bar.beats; beat++) {
        scheduleMetroClick(controller, measureStart + beat * controller.beatSeconds, beat === 0);
      }
    }
    controller.lastScheduledMeasure = measure;
  }

  function clearFiniteFinish(controller) {
    if (controller.finishTimer) {
      clearTimeout(controller.finishTimer);
      controller.timers.delete(controller.finishTimer);
      controller.finishTimer = 0;
    }
    if (controller.masterGain && controller.context.state === "running") {
      const now = controller.context.currentTime;
      controller.masterGain.gain.cancelScheduledValues(now);
      controller.masterGain.gain.setValueAtTime(0.55, now);
    }
  }

  function armFiniteFinish(controller) {
    if (currentPreview !== controller || controller.loop || controller.metronomeOnly) return;
    clearFiniteFinish(controller);
    const endAt = controller.startAt + (controller.lastScheduledMeasure + 1) * controller.duration.secondsPerBar;
    const now = controller.context.currentTime;
    const fadeAt = Math.max(now, endAt - 0.28);
    if (endAt > now + 0.04) {
      controller.masterGain.gain.setValueAtTime(0.55, fadeAt);
      controller.masterGain.gain.linearRampToValueAtTime(0.0001, endAt);
    }
    const timer = window.setTimeout(() => {
      controller.timers.delete(timer);
      controller.finishTimer = 0;
      if (currentPreview === controller) stopPreview(false);
    }, Math.max(0, (endAt - now) * 1000) + 100);
    controller.finishTimer = timer;
    controller.timers.add(timer);
  }

  function scheduleContinuousMeasure(controller) {
    if (currentPreview !== controller) return;
    if (!controller.loop && !controller.metronomeOnly) {
      armFiniteFinish(controller);
      return;
    }
    if (controller.scheduleTimer) return;
    const nextMeasure = controller.lastScheduledMeasure + 1;
    schedulePreviewMeasure(controller, nextMeasure);
    const scheduleAt = controller.startAt + (nextMeasure + 1) * controller.duration.secondsPerBar - 0.15;
    const delay = Math.max(30, (scheduleAt - controller.context.currentTime) * 1000);
    const timer = window.setTimeout(() => {
      controller.timers.delete(timer);
      if (controller.scheduleTimer === timer) controller.scheduleTimer = 0;
      scheduleContinuousMeasure(controller);
    }, delay);
    controller.scheduleTimer = timer;
    controller.timers.add(timer);
  }

  async function startPreview(card, button, options = {}) {
    if (currentPreview && currentPreview.button === button) {
      if (currentPreview.metronomeOnly && !options.metronomeOnly && currentPreview.chords.length) stopPreview(true);
      else {
        stopPreview(true);
        return;
      }
    }
    else stopPreview(true);
    const generation = previewGeneration;
    const label = card.querySelector(".tag-id");
    const match = label && label.textContent.match(/\[([^\]]+)\]/);
    const displaySong = match && getSong(match[1]);
    const song = displaySong && getMasterSong(displaySong);
    if (!song) return;
    const strip = button.closest(".preview-strip");
    const capo = Number(strip.dataset.capo) || 0;
    const chords = previewChords(card.querySelector(".sheet-card"), song, capo);
    const metronomeOnly = Boolean(options.metronomeOnly);
    if (!chords.length && !metronomeOnly) return;

    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
      toast("Este navegador não oferece Web Audio API.");
      return;
    }

    try {
      window.CifraAudio.setSessionType("playback");
    } catch (error) {
      console.warn("Não foi possível definir o modo de áudio:", error);
    }

    let context;
    try {
      context = new AudioContextConstructor();
    } catch (error) {
      toast("Não foi possível iniciar o áudio neste navegador.");
      console.warn("Web Audio indisponível:", error);
      return;
    }

    const rhythm = rhythmForSong(song);
    const bpm = Math.max(40, Math.min(220, Number(song.bpm) || 76));
    const bar = beatPositions[rhythm.code] || beatPositions.B1;
    const duration = previewDuration(rhythm, bpm);
    const controller = {
      button,
      card,
      strip,
      context,
      masterGain: null,
      guitarInput: null,
      sources: [],
      nodes: [],
      timers: new Set(),
      noiseBuffer: makeNoiseBuffer(context),
      startedAt: 0,
      startAt: 0,
      totalSeconds: duration.totalSeconds,
      duration,
      rhythm,
      bar,
      beatSeconds: 60 / bpm,
      chords,
      metro: strip.dataset.metro === "true",
      loop: strip.dataset.loop === "true",
      metronomeOnly,
      lastScheduledMeasure: -1,
      scheduleTimer: 0,
      finishTimer: 0
    };
    currentPreview = controller;
    button.classList.add("is-running");

    try {
      await context.resume();
      if (currentPreview !== controller || previewGeneration !== generation) {
        if (context.state !== "closed") context.close().catch(() => {});
        return;
      }
      const startAt = context.currentTime + 0.06;
      controller.startedAt = performance.now();
      controller.startAt = startAt;
      controller.masterGain = context.createGain();
      controller.masterGain.gain.setValueAtTime(0.55, startAt);
      const output = createGuitarOutput(context, controller.masterGain);
      controller.guitarInput = output.input;
      controller.nodes.push(controller.masterGain, ...output.nodes);
      for (let measure = 0; measure < duration.bars; measure++) {
        schedulePreviewMeasure(controller, measure);
      }

      const remaining = () => Math.max(0, Math.ceil(duration.totalSeconds - (performance.now() - controller.startedAt) / 1000));
      setPreviewButton(controller, remaining());
      const countdown = setInterval(() => {
        if (currentPreview !== controller) return;
        setPreviewButton(controller, remaining());
      }, 180);
      controller.timers.add(countdown);
      if (controller.loop || controller.metronomeOnly) scheduleContinuousMeasure(controller);
      else armFiniteFinish(controller);
    } catch (error) {
      if (currentPreview !== controller) {
        if (context.state !== "closed") context.close().catch(() => {});
        return;
      }
      stopPreview(true);
      console.warn("Falha ao tocar prévia:", error);
      toast("Não foi possível tocar a prévia.");
    }
  }

  function handlePreviewOption(button) {
    const strip = button.closest(".preview-strip");
    const card = button.closest(".stage-card");
    const previewButton = strip && strip.querySelector(".preview-toggle");
    if (!strip || !card || !previewButton) return;
    const isLoop = button.hasAttribute("data-preview-loop");
    const key = isLoop ? "loop" : "metro";
    const enabled = strip.dataset[key] !== "true";
    strip.dataset[key] = String(enabled);
    button.setAttribute("aria-pressed", String(enabled));
    if (isLoop) {
      if (currentPreview && currentPreview.strip === strip) {
        currentPreview.loop = enabled;
        if (enabled) {
          clearFiniteFinish(currentPreview);
          scheduleContinuousMeasure(currentPreview);
        } else if (!currentPreview.metronomeOnly) {
          if (!currentPreview.scheduleTimer) armFiniteFinish(currentPreview);
        }
        setPreviewButton(currentPreview, 0);
      }
      return;
    }

    if (currentPreview && currentPreview.strip === strip) {
      if (currentPreview.metronomeOnly) {
        currentPreview.metro = enabled;
        if (!enabled) {
          if (currentPreview.loop && currentPreview.chords.length) {
            currentPreview.metronomeOnly = false;
            scheduleContinuousMeasure(currentPreview);
          } else {
            stopPreview(true);
          }
        }
      } else {
        const activeCard = currentPreview.card;
        const activeButton = currentPreview.button;
        stopPreview(true);
        startPreview(activeCard, activeButton);
      }
    } else if (enabled) {
      startPreview(card, previewButton, { metronomeOnly: true });
    }
  }

  function handleStageClick(event) {
    const option = event.target.closest("[data-preview-loop], [data-preview-metro]");
    if (option && stageRoot.contains(option)) {
      handlePreviewOption(option);
      return;
    }
    const button = event.target.closest(".preview-toggle");
    if (!button || !stageRoot.contains(button) || button.disabled) return;
    const card = button.closest(".stage-card");
    if (card) startPreview(card, button);
  }

  function meaningfulStageMutation(records) {
    const managerUi = ".preview-strip, .stage-audio-tools, .stage-chords-details, .manager-stage-actions, .manager-audio-guide";
    return records.some(record => {
      if (record.target.nodeType === Node.ELEMENT_NODE && record.target.closest(managerUi)) return false;
      const changedNodes = [...record.addedNodes, ...record.removedNodes];
      return changedNodes.some(node => node.nodeType !== Node.ELEMENT_NODE || !node.matches(managerUi));
    });
  }

  function handleStageMutation(records) {
    if (!meaningfulStageMutation(records)) return;
    stopPreview(true);
    injectPreviewStrips();
    loadSpeedForCurrentSong();
  }

  const observer = new MutationObserver(handleStageMutation);
  observer.observe(stageRoot, { childList: true, subtree: true });
  stageRoot.addEventListener("click", handleStageClick);
  injectPreviewStrips();
  replaceScrollControl();
  loadSpeedForCurrentSong();

  document.addEventListener("touchmove", pauseAfterManualScroll, { passive: true });
  document.addEventListener("wheel", pauseAfterManualScroll, { passive: true });
  window.addEventListener("scroll", () => {
    if (scrollSyncFrame) return;
    scrollSyncFrame = requestAnimationFrame(() => {
      scrollSyncFrame = 0;
      loadSpeedForCurrentSong();
    });
  }, { passive: true });

  window.addEventListener("pagehide", () => {
    stopScroll();
    stopPreview(false);
  });
  window.CifraStageScroll = {
    setCountdownEnabled: setScrollCountdownEnabled,
    isCountdownEnabled: () => scrollCountdownEnabled
  };
  window.CifraAudioPreview = { playChord: playIsolatedChord, stopChord: stopIsolatedChord, stop: () => { stopPreview(); stopIsolatedChord(); } };
})();
