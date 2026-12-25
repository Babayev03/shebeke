import { Accelerometer } from 'expo-sensors';
import { useEffect, useRef } from 'react';
import { PixelRatio, Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Canvas, requestAnimationFrame as nextFrame, type CanvasRef } from 'react-native-webgpu';
import type { Mesh } from './engine/glass.ts';
import { createRenderer } from './engine/renderer.ts';
import type { Sim } from './engine/sim.ts';

// Pixels per point. Slower devices slide down the list.
const SHARPNESS = { phone: [2, 1.7, 1.4, 1.1], wide: [2, 1.6, 1.3, 1, 0.8] };
const WEB = Platform.OS === 'web';
const HEAVY = 0.12; // the part of the frames a browser may miss because the graphics chip is still busy
const AHEAD = 2; // frames a browser may have in work
const REST = 60; // frames after a pause that are not judged: the graphics chip has to wake up first
const FLOOR = 0.68; // below this part of the screen a finger moves the hall, above it touches the glass

type Props = {
  sim: Sim; mesh: Mesh; wide: boolean; size: { w: number; h: number };
  onReady: () => void; onError: (message: string) => void; onTouch: () => void; onSlide: (by: -1 | 1) => void; onSpeed?: (text: string) => void;
};

export function Hall({ sim, mesh, wide, size, onReady, onError, onTouch, onSlide, onSpeed }: Props) {
  const canvas = useRef<CanvasRef>(null);
  const now = useRef({ size, onSpeed });
  now.current = { size, onSpeed };

  useEffect(() => {
    const levels = wide ? SHARPNESS.wide : SHARPNESS.phone;
    let alive = true;
    let stop = () => {};
    (async () => {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw new Error(WEB ? 'These windows need WebGPU. Please open them in a newer browser.' : 'This device has no WebGPU support.');
      const device = await adapter.requestDevice();
      device.addEventListener('uncapturederror', (e) => console.error('[gpu]', e.error.message));
      const format = navigator.gpu.getPreferredCanvasFormat();
      const renderer = await createRenderer(device, format, mesh, WEB ? 1 : 4);
      const ctx = canvas.current?.getContext('webgpu');
      if (!alive || !ctx) { renderer.destroy(); return; }
      ctx.configure({ device, format, alphaMode: 'opaque' });
      const el = ctx.canvas as unknown as { width: number; height: number };
      stop = () => renderer.destroy();

      const pixels = (level: number) => {
        const { w, h } = now.current.size, dpr = Math.min(PixelRatio.get(), levels[level]);
        return [Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr))];
      };
      let level = 0, last = 0, spent = 0, count = 0, drawn = 0, slow = 0, rest = WEB ? 5 : REST;
      let open = false, waiting = 0, missed = 0, before = 1, fixed = false;

      const judge = (dt: number) => {
        if (dt > 0.2) { rest = REST; spent = count = slow = missed = 0; return; }
        if (rest > 0) { rest--; missed = 0; return; }
        spent += dt; count++;
        if (count < (open ? 40 : 20)) return;
        const miss = missed / (missed + count);
        const heavy = WEB ? miss > HEAVY : spent / count > 0.0172;
        const lower = heavy && !fixed && level < levels.length - 1;
        // Fewer pixels do not help when something else slows the browser down. Then the sharp picture comes back.
        if (WEB && heavy && level > 0 && miss > before * 0.85 && !fixed) { level--; fixed = true; }
        else if (!open) {
          // A browser finds its sharpness behind the opening screen.
          if (lower) { level++; before = miss; }
        } else {
          // A new sharpness is visible as a small jump, so one hiccup is not enough: it must stay slow.
          // Unless it is really slow: then waiting is worse than the jump.
          slow = heavy ? slow + (spent / count > 0.03 ? 4 : 1) : 0;
          if (slow >= 4 && lower) { level++; slow = 0; before = miss; }
          now.current.onSpeed?.(`${(count / spent).toFixed(1)} fps · ${levels[level]}${WEB ? ` · ${Math.round(miss * 100)}% missed` : ''}`);
        }
        if (!open && !(lower && !fixed)) { open = true; onReady(); }
        spent = count = missed = 0;
      };

      const frame = (time: number) => {
        if (!alive) return;
        // Browsers let unfinished frames pile up, and then everything arrives late and unevenly.
        if (time - last < 12) { nextFrame(frame); return; }
        if (waiting >= AHEAD) { missed++; nextFrame(frame); return; }
        const dt = last ? (time - last) / 1000 : 1 / 60;
        last = time;
        judge(dt);
        const { w, h } = now.current.size, [pw, ph] = pixels(level);
        if (el.width !== pw || el.height !== ph) { el.width = pw; el.height = ph; }
        sim.step(dt, w / h);
        renderer.frame(sim, ctx.getCurrentTexture().createView(), pw, ph);
        if (WEB) {
          waiting++;
          device.queue.onSubmittedWorkDone().then(() => { waiting--; });
        } else ctx.present();
        if (++drawn === 2 && !WEB) { open = true; onReady(); }
        nextFrame(frame);
      };
      nextFrame(frame);
    })().catch((e) => onError(String(e?.message ?? e)));
    return () => { alive = false; stop(); };
  }, [sim, wide]);

  useTilt(sim);

  const t = useRef({ x: 0, y: 0, x0: 0, y0: 0, mode: 'none' as 'none' | 'glass' | 'floor' }).current;
  const start = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent, { w, h } = size;
    Object.assign(t, { x: pageX, y: pageY, x0: pageX, y0: pageY, mode: pageY > h * FLOOR ? 'floor' : 'glass' });
    if (t.mode === 'glass') sim.lean(pageX / w, pageY / h);
    onTouch();
  };
  const move = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent, { w, h } = size;
    t.x = pageX; t.y = pageY;
    if (t.mode === 'glass') sim.lean(pageX / w, pageY / h);
    else if (!wide) sim.slide((pageX - t.x0) / w);
  };
  const end = (cancelled: boolean) => {
    const dx = t.x - t.x0, far = Math.hypot(dx, t.y - t.y0);
    sim.release();
    if (t.mode === 'glass' && !cancelled && far < 10) sim.tap(t.x / size.w, t.y / size.h);
    if (t.mode === 'floor' && !wide) {
      sim.slide(0);
      if (!cancelled && Math.abs(dx) > 40) onSlide(dx < 0 ? 1 : -1);
    }
    t.mode = 'none';
  };

  return (
    <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} onResponderGrant={start} onResponderMove={move}
      onResponderRelease={() => end(false)} onResponderTerminate={() => end(true)}>
      <Canvas ref={canvas} style={StyleSheet.absoluteFill} pointerEvents="none" />
    </View>
  );
}

/** The sun and the view follow the phone, or the mouse. */
function useTilt(sim: Sim) {
  useEffect(() => {
    let sub: { remove(): void } | undefined, gone = false;
    let rest: { x: number; y: number } | undefined;
    const listen = (x: number, y: number) => {
      // However the phone is held becomes the middle after a while.
      rest ??= { x, y };
      rest.x += (x - rest.x) * 0.004; rest.y += (y - rest.y) * 0.004;
      sim.tip((x - rest.x) * 2.4, (y - rest.y) * 2.4);
    };
    // The plain accelerometer needs no permission on phones. It also feels every shake, so its values are smoothed.
    let x = 0, z = 0, fresh = true;
    const begin = async () => {
      if (WEB && !(await Accelerometer.requestPermissionsAsync()).granted) return;
      if (gone || sub) return;
      Accelerometer.setUpdateInterval(16);
      sub = Accelerometer.addListener((a) => {
        // Android counts gravity the other way round. Browsers send angles here: y says how far the phone leans back.
        const way = Platform.OS === 'android' ? -1 : 1, k = fresh ? 1 : 0.14;
        fresh = false;
        x += (a.x * way - x) * k; z += ((WEB ? a.y : a.z * way) - z) * k;
        listen(x, -z);
      });
    };
    if (!WEB) { begin().catch(() => {}); return () => { gone = true; sub?.remove(); }; }

    // Browsers only ask for motion access after a touch.
    const first = () => { if ('ontouchstart' in window) begin().catch(() => {}); };
    const mouse = (e: PointerEvent) => { if (e.pointerType === 'mouse') sim.tip((e.clientX / window.innerWidth) * 1.6 - 0.8, 0.5 - e.clientY / window.innerHeight); };
    window.addEventListener('click', first, { once: true });
    window.addEventListener('pointermove', mouse);
    return () => { gone = true; sub?.remove(); window.removeEventListener('click', first); window.removeEventListener('pointermove', mouse); };
  }, [sim]);
}
