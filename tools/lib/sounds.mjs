// Synthesized sound effects: mono, 16-bit PCM, 22050 Hz.
import { createTrack, addTone, addNoise, normalize, SAMPLE_RATE } from './wav.mjs';

const NOTE = { c5: 523.25, e5: 659.25, g5: 783.99, b5: 987.77, c6: 1046.5, e6: 1318.5 };

function trustUp() {
  const track = createTrack(0.55);
  [NOTE.e5, NOTE.g5, NOTE.c6].forEach((freq, i) => {
    addTone(track, { start: i * 0.07, duration: 0.34, freq, gain: 0.3, wave: 'sine' });
    addTone(track, { start: i * 0.07, duration: 0.34, freq: freq * 2, gain: 0.08, wave: 'sine' });
  });
  return track;
}

function trustDown() {
  const track = createTrack(0.5);
  addTone(track, {
    duration: 0.42,
    freq: 340,
    endFreq: 150,
    gain: 0.34,
    wave: 'square',
    attack: 0.01,
    release: 0.5,
  });
  addTone(track, { start: 0.12, duration: 0.3, freq: 172, endFreq: 96, gain: 0.18, wave: 'triangle' });
  return track;
}

function itemPickup() {
  const track = createTrack(0.32);
  addTone(track, { duration: 0.1, freq: NOTE.c5, gain: 0.3, wave: 'square', attack: 0.02, release: 0.3 });
  addTone(track, { start: 0.09, duration: 0.2, freq: NOTE.g5, endFreq: NOTE.e6, gain: 0.26, wave: 'square' });
  return track;
}

function coinSpend() {
  const track = createTrack(0.4);
  [0, 0.06, 0.13].forEach((start, i) => {
    addTone(track, {
      start,
      duration: 0.16,
      freq: 1500 - i * 180,
      gain: 0.22,
      wave: 'triangle',
      attack: 0.01,
      release: 0.6,
    });
  });
  addNoise(track, { start: 0, duration: 0.12, gain: 0.08, smoothing: 0.2, seed: 7 });
  return track;
}

function gateOpen() {
  const track = createTrack(1.2);
  addNoise(track, { duration: 0.95, gain: 0.3, smoothing: 0.86, attack: 0.15, release: 0.5, seed: 21 });
  addTone(track, { duration: 0.9, freq: 96, endFreq: 62, gain: 0.22, wave: 'saw', attack: 0.1, release: 0.45 });
  addTone(track, { start: 0.85, duration: 0.3, freq: 220, gain: 0.16, wave: 'sine', attack: 0.01 });
  return track;
}

function victory() {
  const track = createTrack(1.5);
  const melody = [NOTE.c5, NOTE.e5, NOTE.g5, NOTE.c6];
  melody.forEach((freq, i) => {
    addTone(track, { start: i * 0.14, duration: 0.4, freq, gain: 0.22, wave: 'square', release: 0.5 });
  });
  addTone(track, { start: 0.56, duration: 0.85, freq: NOTE.e6, gain: 0.2, wave: 'sine', vibrato: 6 });
  addTone(track, { start: 0.56, duration: 0.85, freq: NOTE.b5, gain: 0.14, wave: 'triangle' });
  return track;
}

function defeat() {
  const track = createTrack(1.4);
  const melody = [392, 330, 262, 196];
  melody.forEach((freq, i) => {
    addTone(track, {
      start: i * 0.18,
      duration: 0.5,
      freq,
      gain: 0.24,
      wave: 'triangle',
      release: 0.5,
    });
  });
  addTone(track, { start: 0.7, duration: 0.65, freq: 98, endFreq: 74, gain: 0.22, wave: 'saw' });
  addNoise(track, { start: 0.7, duration: 0.6, gain: 0.07, smoothing: 0.8, seed: 33 });
  return track;
}

const BUILDERS = {
  'trust-up': trustUp,
  'trust-down': trustDown,
  'item-pickup': itemPickup,
  'coin-spend': coinSpend,
  'gate-open': gateOpen,
  'victory-sting': victory,
  'defeat-sting': defeat,
};

export const SOUND_NAMES = Object.keys(BUILDERS);
export { SAMPLE_RATE };

/** Renders one effect and returns normalized mono samples. */
export function buildSound(name) {
  const build = BUILDERS[name];
  if (!build) throw new Error(`Unknown sound: ${name}`);
  return normalize(build());
}
