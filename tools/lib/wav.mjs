// Minimal 16-bit mono PCM WAV encoder plus tiny synthesis helpers.

export const SAMPLE_RATE = 22050;

/**
 * @param {Float32Array} samples mono samples in [-1, 1]
 * @param {number} sampleRate
 * @returns {Buffer} complete RIFF/WAVE file bytes
 */
export function encodeWav(samples, sampleRate = SAMPLE_RATE) {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // fmt chunk size
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

export function createTrack(durationSeconds, sampleRate = SAMPLE_RATE) {
  return new Float32Array(Math.round(durationSeconds * sampleRate));
}

function envelope(position, attack, release) {
  if (position < attack) return position / attack;
  if (position > 1 - release) return (1 - position) / release;
  return 1;
}

const WAVES = {
  sine: (phase) => Math.sin(phase * Math.PI * 2),
  square: (phase) => (phase % 1 < 0.5 ? 1 : -1),
  triangle: (phase) => 4 * Math.abs((phase % 1) - 0.5) - 1,
  saw: (phase) => 2 * (phase % 1) - 1,
};

/**
 * Adds a shaped tone into an existing track (additive mixing).
 */
export function addTone(track, options) {
  const {
    start = 0,
    duration,
    freq,
    endFreq = freq,
    gain = 0.3,
    wave = 'sine',
    attack = 0.05,
    release = 0.4,
    vibrato = 0,
    sampleRate = SAMPLE_RATE,
  } = options;
  const shape = WAVES[wave] ?? WAVES.sine;
  const first = Math.round(start * sampleRate);
  const count = Math.round(duration * sampleRate);
  let phase = 0;
  for (let i = 0; i < count; i += 1) {
    const index = first + i;
    if (index >= track.length) break;
    const position = i / count;
    const frequency =
      freq * (1 - position) +
      endFreq * position +
      (vibrato ? Math.sin(position * Math.PI * 2 * 6) * vibrato : 0);
    phase += frequency / sampleRate;
    track[index] += shape(phase) * gain * envelope(position, attack, release);
  }
  return track;
}

/**
 * Adds filtered noise, useful for impacts and stone-grinding textures.
 */
export function addNoise(track, options) {
  const {
    start = 0,
    duration,
    gain = 0.2,
    smoothing = 0.6,
    attack = 0.02,
    release = 0.7,
    seed = 1,
    sampleRate = SAMPLE_RATE,
  } = options;
  let state = seed >>> 0;
  let previous = 0;
  const first = Math.round(start * sampleRate);
  const count = Math.round(duration * sampleRate);
  for (let i = 0; i < count; i += 1) {
    const index = first + i;
    if (index >= track.length) break;
    state = (state * 1664525 + 1013904223) >>> 0;
    const white = (state / 0xffffffff) * 2 - 1;
    previous = previous * smoothing + white * (1 - smoothing);
    track[index] += previous * gain * envelope(i / count, attack, release);
  }
  return track;
}

/** Normalizes peak amplitude to `peak` to keep every effect at a similar level. */
export function normalize(track, peak = 0.85) {
  let max = 0;
  for (let i = 0; i < track.length; i += 1) max = Math.max(max, Math.abs(track[i]));
  if (max === 0) return track;
  const factor = peak / max;
  for (let i = 0; i < track.length; i += 1) track[i] *= factor;
  return track;
}
