// Original packaged tone; no external audio provider is needed before unlock.
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './tools.mjs';

const rate = 22_050;
const duration = 2;
const count = rate * duration;
const wave = Buffer.alloc(44 + count * 2);
wave.write('RIFF', 0);
wave.writeUInt32LE(wave.length - 8, 4);
wave.write('WAVEfmt ', 8);
wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20);
wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(rate, 24);
wave.writeUInt32LE(rate * 2, 28);
wave.writeUInt16LE(2, 32);
wave.writeUInt16LE(16, 34);
wave.write('data', 36);
wave.writeUInt32LE(count * 2, 40);
const notes = [650, 820, 650, 1000];
for (let index = 0; index < count; index++) {
  const time = index / rate;
  const slot = Math.floor(time / 0.32);
  const offset = time - slot * 0.32;
  const envelope = Math.min(offset / 0.025, (0.22 - offset) / 0.025, 1);
  const sample =
    slot < notes.length && offset < 0.22
      ? Math.sin(2 * Math.PI * notes[slot] * offset) * Math.max(envelope, 0) * 0.32
      : 0;
  wave.writeInt16LE(Math.round(sample * 32767), 44 + index * 2);
}
const directory = join(root, 'modules/remilo-alarm/android/src/main/res/raw');
mkdirSync(directory, { recursive: true });
writeFileSync(join(directory, 'remilo_alarm.wav'), wave);

// Each strike fades to silence before the loop restarts. Partial ratios set the timbre.
function render(name, strikes, attack, decay, partials) {
  const samples = new Float64Array(count);
  for (const [start, frequency, length] of strikes) {
    for (let i = 0; i < length * rate; i++) {
      const t = i / rate;
      const fade = Math.min(1, t / attack, (length - t) / 0.035);
      for (const [ratio, gain, damping] of partials) {
        samples[Math.round(start * rate) + i] +=
          fade *
          gain *
          Math.exp(-t * decay * damping) *
          Math.sin(2 * Math.PI * frequency * ratio * t);
      }
    }
  }
  const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / count);
  const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  const gain = Math.min(0.13 / rms, 0.55 / peak);
  for (let i = 0; i < count; i++) {
    wave.writeInt16LE(Math.round(samples[i] * gain * 32767), 44 + i * 2);
  }
  writeFileSync(join(directory, 'remilo_' + name + '.wav'), wave);
}

render(
  'daybreak',
  [
    [0, 440, 1],
    [0.42, 660, 1],
    [0.84, 880, 1.1],
  ],
  0.12,
  2.3,
  [
    [1, 1, 1],
    [2, 0.2, 2],
  ],
);
render(
  'bamboo',
  [
    [0, 760, 0.4],
    [0.2, 570, 0.45],
    [0.68, 760, 0.55],
    [1.1, 570, 0.65],
  ],
  0.006,
  7,
  [
    [1, 1, 1],
    [2.76, 0.45, 4],
    [5.4, 0.18, 7],
  ],
);
render(
  'crystal',
  [
    [0, 988, 1.4],
    [0.52, 1319, 1.42],
  ],
  0.012,
  2,
  [
    [1, 1, 1],
    [1.004, 0.4, 1],
    [2.71, 0.32, 2],
    [4.1, 0.15, 3],
  ],
);
render(
  'beacon',
  [
    [0, 920, 0.18],
    [0.25, 1150, 0.24],
    [0.9, 920, 0.18],
    [1.15, 1150, 0.24],
  ],
  0.015,
  0.65,
  [
    [1, 1, 1],
    [3, 0.24, 1],
  ],
);
