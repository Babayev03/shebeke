import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';
import type { Tap } from './engine/sim.ts';

const { Light, Medium, Soft } = Haptics.ImpactFeedbackStyle;
const VOICES = 3; // how often one sound can overlap itself
const APART = 42; // ms between two sounds while light runs through the window

/** Sound and vibration of the glass. */
export function createFeel() {
  setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
  const voices = (source: number) => ({ next: 0, players: Array.from({ length: VOICES }, () => createAudioPlayer(source)) });
  // From the smallest piece to the largest.
  const on = [require('../assets/sounds/on1.m4a'), require('../assets/sounds/on2.m4a'), require('../assets/sounds/on3.m4a'), require('../assets/sounds/on4.m4a')].map(voices);
  const off = [require('../assets/sounds/off1.m4a'), require('../assets/sounds/off2.m4a')].map(voices);
  let last = 0;

  return (t: Tap) => {
    const now = performance.now();
    if (t.wave && now - last < APART) return;
    last = now;
    const set = t.on ? on : off, big = Math.max(0, Math.min(0.999, (t.size - 0.045) / 0.08));
    const v = set[Math.floor((t.wave ? Math.random() : big) * set.length)];
    const p = v.players[v.next++ % VOICES];
    p.volume = (t.wave ? 0.28 : 0.75) * (0.8 + Math.random() * 0.2);
    p.seekTo(0).catch(() => {});
    p.play();
    if (Platform.OS !== 'web') Haptics.impactAsync(t.wave ? Soft : t.on ? Medium : Light).catch(() => {});
  };
}
