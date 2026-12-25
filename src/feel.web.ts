import { Asset } from 'expo-asset';
import type { Tap } from './engine/sim.ts';

const APART = 42; // ms between two sounds while light runs through the window

/** Sound of the glass in a browser. The sounds are unpacked once: starting an audio player for every touch makes Safari drop frames. */
export function createFeel() {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const load = async (source: number) => ctx.decodeAudioData(await (await fetch(Asset.fromModule(source).uri)).arrayBuffer());
  const set = (sources: number[]) => { const all: AudioBuffer[] = []; sources.forEach((s, i) => load(s).then((b) => { all[i] = b; }).catch(() => {})); return all; };
  // From the smallest piece to the largest.
  const on = set([require('../assets/sounds/on1.m4a'), require('../assets/sounds/on2.m4a'), require('../assets/sounds/on3.m4a'), require('../assets/sounds/on4.m4a')]);
  const off = set([require('../assets/sounds/off1.m4a'), require('../assets/sounds/off2.m4a')]);
  // Browsers stay silent until the first touch.
  const wake = () => { ctx.resume().catch(() => {}); };
  window.addEventListener('pointerdown', wake);
  window.addEventListener('pointerup', wake);
  window.addEventListener('keydown', wake);
  let last = 0;

  return (t: Tap) => {
    const now = performance.now();
    if (ctx.state !== 'running' || (t.wave && now - last < APART)) return;
    last = now;
    const all = t.on ? on : off, big = Math.max(0, Math.min(0.999, (t.size - 0.045) / 0.08));
    const buffer = all[Math.floor((t.wave ? Math.random() : big) * all.length)];
    if (!buffer) return;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = (t.wave ? 0.28 : 0.75) * (0.8 + Math.random() * 0.2);
    source.connect(gain).connect(ctx.destination);
    source.start();
  };
}
