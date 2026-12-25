/**
 * Draws the hall without a phone and saves pictures.
 *   node tools/shoot.ts shots --windows 0,1,2 --lit none,some,all --size 737x1598 --tilt 0,0 [--press 0.5,0.4]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { create, globals } from 'webgpu';
import { buildWindows } from '../src/engine/glass.ts';
import { createRenderer } from '../src/engine/renderer.ts';
import { Sim } from '../src/engine/sim.ts';

Object.assign(globalThis, globals);
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const [w, h] = opt('size', '737x1598').split('x').map(Number);
const dir = argv[0], [tx, ty] = opt('tilt', '0,0').split(',').map(Number);
mkdirSync(dir, { recursive: true });

const gpu = create([]);
const device = await (await gpu.requestAdapter())!.requestDevice();
let failed = false;
device.addEventListener('uncapturederror', (e: any) => { failed = true; console.error(e.error.message.slice(0, 2500)); });
const mesh = buildWindows();
const renderer = await createRenderer(device, 'rgba8unorm', mesh, process.argv.includes('--browser') ? 1 : 4);
console.log('pieces', mesh.pieces.length, 'triangles', mesh.indices.length / 3);

const target = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 16 | 1 });
const row = Math.ceil((w * 4) / 256) * 256;
const buf = device.createBuffer({ size: row * h, usage: 1 | 8 });

for (const window of opt('windows', '0,1,2').split(',').map(Number)) for (const lit of opt('lit', 'some').split(',')) {
  const sim = new Sim(mesh.pieces);
  sim.show(window, true);
  sim.tip(tx, ty);
  sim.step(1 / 60, w / h);
  if (lit === 'all') sim.wave(true);
  if (lit === 'some') for (const [x, y] of [[0.5, 0.4], [0.3, 0.3], [0.62, 0.3], [0.5, 0.52], [0.72, 0.45], [0.28, 0.5], [0.42, 0.22], [0.78, 0.58]]) sim.tap(x, y);
  while (sim.time < Number(opt('t', '4'))) sim.step(1 / 60, w / h);
  const press = opt('press', '');
  if (press) { sim.lean(...(press.split(',').map(Number) as [number, number])); for (let i = 0; i < 40; i++) sim.step(1 / 60, w / h); }
  const t0 = performance.now();
  renderer.frame(sim, target.createView(), w, h);
  await device.queue.onSubmittedWorkDone();
  const ms = performance.now() - t0;
  const enc = device.createCommandEncoder();
  enc.copyTextureToBuffer({ texture: target }, { buffer: buf, bytesPerRow: row }, [w, h]);
  device.queue.submit([enc.finish()]);
  await buf.mapAsync(1);
  const src = new Uint8Array(buf.getMappedRange()), png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) png.data.set(src.subarray(y * row, y * row + w * 4), y * w * 4);
  buf.unmap();
  writeFileSync(`${dir}/w${window}-${lit}.png`, PNG.sync.write(png, { deflateLevel: 3 }));
  console.log(`window ${window} ${lit}: ${ms.toFixed(1)} ms`);
}
console.log(failed ? 'FAILED' : 'ok');
process.exit(failed ? 1 : 0);
