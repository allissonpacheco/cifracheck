const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawnSync } = require("node:child_process");
const root = path.join(__dirname, "../public");
const source = fs.readFileSync(path.join(root, "js/tuner.js"), "utf8").split("\n(() => {")[0];
const detector = {};
vm.createContext(detector);
vm.runInContext(source, detector);
const strings = [82.406889, 110, 146.832384, 195.997718, 246.941651, 329.627557];
const cents = (actual, target) => 1200 * Math.log2(actual / target);
let seed = 20261231;
function rand() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; }
function pluck(frequency, rate, amplitudes, gain = .027, noise = .002) {
  return Float32Array.from({ length: detector.tunerWindowSize(rate) }, (_, i) => {
    const t = i / rate;
    return gain * amplitudes.reduce((sum, a, j) => sum + a * Math.exp(-t * (6 + j * 2.5)) *
      Math.sin(2 * Math.PI * frequency * (j + 1) * t + .37 * j), 0) + noise * rand();
  });
}
function estimate(samples, rate, refs = []) { return detector.mpmFrequency(samples, rate, .91, .79, refs); }

test("V6.1: seis cordas, notas graves/agudas customizadas, detunes e quatro taxas", () => {
  for (const rate of [32000, 44100, 48000, 96000]) {
    for (const base of [55, ...strings, 659.255]) {
      for (const partials of [[1,.65,.38,.2], [.12,1,.12,.7], [.1,.2,1,.1]]) {
        for (const offset of [-35, -5, 0, 5, 35]) {
          const target = base * 2 ** (offset / 1200);
          const reading = estimate(pluck(target, rate, partials), rate);
          assert.ok(reading, `Sem sinal de ${target} Hz em ${rate}, harmônicos ${partials}`);
          assert.ok(Math.abs(cents(reading.frequency, target)) < 4,
            `Erro de ${cents(reading.frequency,target).toFixed(2)} cents em ${target} Hz @${rate}`);
        }
      }
    }
  }
});

test("V6.1: harmônico puro não é falsamente rebaixado para a corda selecionada", () => {
  const rate = 48000;
  for (const f of strings) {
    const frame = pluck(f * 2, rate, [1], .1, 0);
    const reading = estimate(frame, rate, [f]);
    assert.ok(reading);
    assert.ok(Math.abs(cents(reading.frequency, f * 2)) < 2, `Oitava inventada em ${f}`);
  }
});

test("V6.1: rejeita ruído e período fantasma de notas simultâneas", () => {
  const rate = 48000, length = detector.tunerWindowSize(rate);
  const random = Float32Array.from({ length }, () => .02 * rand());
  assert.equal(estimate(random, rate), null);
  const pairs = [[82.4,110], [196,246.94], [246.94,329.628], [197,269], [100,172]];
  for (const [a, b] of pairs) {
    const signal = Float32Array.from({ length }, (_, i) => .025 * (Math.sin(2 * Math.PI * a * i / rate) + Math.sin(2 * Math.PI * b * i / rate)));
    assert.equal(estimate(signal, rate), null, `Período fantasma em ${a} + ${b}`);
  }
});

test("V6.1: agudas fracas, gate que não incorpora a nota e troca de cordas", () => {
  const rate = 48000;
  for (const target of [strings[4], strings[5]]) {
    const reading = estimate(pluck(target, rate, [1,.25,.1], .00135, .00035), rate);
    assert.ok(reading && Math.abs(cents(reading.frequency, target)) < 4);
  }
  let floor = .00035;
  for (let i = 0; i < 15; i++) floor = detector.tunerNoiseFloor(floor, .08, true, true);
  assert.equal(floor, .00035, "Uma corda tocada ao ativar mic não vira ruído de calibração.");
  for (let i = 0; i < 15; i++) floor = detector.tunerNoiseFloor(floor, .01, false, true);
  assert.ok(floor > .004);
  for (let i = 0; i < 70; i++) floor = detector.tunerNoiseFloor(floor, .00015, false);
  assert.ok(floor < .0004, "Não ficar preso a um ambiente antes ruidoso.");
  let p = null;
  p = detector.tunerTrackCandidate(p, strings[0], 0, 0, 3, 45);
  assert.equal(p.ready, false);
  p = detector.tunerTrackCandidate(p, strings[0], 0, 24, 3, 45);
  assert.equal(p.ready, false);
  p = detector.tunerTrackCandidate(p, strings[0], 0, 48, 3, 45);
  assert.equal(p.ready, true);
  p = detector.tunerTrackCandidate(p, strings[5], 5, 72, 3, 45);
  assert.equal(p.ready, false);
  assert.equal(p.target, 5);
  p = detector.tunerTrackCandidate(p, strings[5], 5, 96, 3, 45);
  p = detector.tunerTrackCandidate(p, strings[5], 5, 120, 3, 45);
  assert.equal(p.ready, true);
});

const haveFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
test("V6.1: gravações reais CC0 de nylon, seis cordas com referência calibrada", { skip: !haveFfmpeg }, () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "sounds/nylon/manifest.json")));
  for (let index = 0; index < 6; index++) for (const rate of [44100, 48000]) {
    const target = strings[index];
    const note = manifest.notes.find(n => n.i === index && n.fret === 0);
    // Same tuning correction as the instrument library: read the recorded
    // isolated note at target/measured ratio. No protected song material.
    const ratio = target / note.frequency;
    const bytes = execFileSync("ffmpeg", ["-v","error","-i",path.join(root,"sounds/nylon",`string-${index}.mp3`),"-t","1.3",
      "-af","highpass=f=45,lowpass=f=1900","-ac","1","-ar",String(rate),"-f","f32le","pipe:1"]);
    const recorded = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    const length = detector.tunerWindowSize(rate), errors = [];
    let frames = 0;
    // The initial attack and dying tail are deliberately excluded: a real
    // pluck may have a transient pitch excursion and audible noise.
    for (let offset = Math.round(rate * .2); offset + length < Math.round(rate * .9); offset += Math.round(rate * .03)) {
      const samples = Float32Array.from({ length }, (_, j) => {
        const pos = (offset + j) * ratio, i = Math.floor(pos), fraction = pos - i;
        return .018 * (recorded[i] * (1-fraction) + recorded[i+1] * fraction) + .00015 * rand();
      });
      frames++;
      const reading = estimate(samples, rate);
      if (reading) errors.push(cents(reading.frequency, target));
    }
    assert.ok(errors.length >= frames * .9, `Corda ${6-index} sem leitura estável @${rate}`);
    errors.sort((a,b) => a-b);
    const median = errors[Math.floor(errors.length / 2)];
    assert.ok(Math.abs(median) <= (index === 3 ? 8 : 4), `Corda ${6-index}: mediana ${median.toFixed(1)}c`);
    assert.ok(errors.every(e => Math.abs(e) < 20), `Corda ${6-index}: leitura de harmônico/oitava`);
  }
});

test("V6.1: worklet mono entrega blocos completos e nunca toca o microfone", () => {
  const sent = [];
  let Processor;
  class AudioWorkletProcessor { constructor() { this.port = { postMessage: (chunk) => sent.push(Array.from(chunk)) }; } }
  const ctx = { AudioWorkletProcessor, registerProcessor: (name, klass) => { assert.equal(name,"cifracheck-tuner-capture"); Processor = klass; } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, "js/tuner-worklet.js"), "utf8"), ctx);
  const instance = new Processor({ processorOptions: { hopSize: 1024 } });
  for (let i=0;i<8;i++) {
    const input = new Float32Array(128).fill(i + 1), output = new Float32Array(128).fill(1);
    assert.equal(instance.process([[input]], [[output]]), true);
    assert.ok(output.every(x=>x===0));
  }
  assert.equal(sent.length, 1);
  assert.equal(sent[0].length, 1024);
  assert.equal(sent[0][0], 1);
  assert.equal(sent[0][1023], 8);
});
