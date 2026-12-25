/**
 * Measures how long the graphics chip needs for one frame, with everything lit.
 *   node tools/bench.ts --sizes 786x1704,3840x2160 --passes
 */
import { create, globals } from 'webgpu';
import { buildWindows } from '../src/engine/glass.ts';
import { createRenderer } from '../src/engine/renderer.ts';
import { Sim } from '../src/engine/sim.ts';

Object.assign(globalThis, globals);
const at = process.argv.indexOf('--sizes');
const sizes = (at < 0 ? '786x1704,1440x900,2880x1800,3840x2160' : process.argv[at + 1]).split(',').map((s) => s.split('x').map(Number));
const gpu = create([]);
(globalThis as any).keep = gpu; // without this it is cleaned up in the middle of a long run
const device = await (await gpu.requestAdapter())!.requestDevice({ requiredFeatures: ['timestamp-query'] });
// --passes: every pass of the last frame gets its own clock.
const marks = device.createQuerySet({ type: 'timestamp', count: 128 }), times = device.createBuffer({ size: 1024, usage: 0x200 | 4 }), read = device.createBuffer({ size: 1024, usage: 1 | 8 });
let passes: string[] | undefined;
const encoder = device.createCommandEncoder.bind(device);
device.createCommandEncoder = (d?: GPUCommandEncoderDescriptor) => {
  const enc = encoder(d), begin = enc.beginRenderPass.bind(enc);
  enc.beginRenderPass = (r: GPURenderPassDescriptor) => {
    if (!passes) return begin(r);
    const i = passes.push(r.label ?? '?') - 1;
    return begin({ ...r, timestampWrites: { querySet: marks, beginningOfPassWriteIndex: i * 2, endOfPassWriteIndex: i * 2 + 1 } });
  };
  return enc;
};
device.addEventListener('uncapturederror', (e: any) => { console.error(e.error.message.slice(0, 2000)); process.exit(1); });
const mesh = buildWindows();
const renderer = await createRenderer(device, 'rgba8unorm', mesh, process.argv.includes('--browser') ? 1 : 4);
for (const [w, h] of sizes) {
  const sim = new Sim(mesh.pieces);
  sim.show(1, true); sim.step(1 / 60, w / h); if (!process.argv.includes('--dark')) sim.wave(true);
  while (sim.time < 4) sim.step(1 / 60, w / h);
  const view = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: 16 }).createView();
  const run = async (n: number) => {
    const t = performance.now();
    for (let i = 0; i < n; i++) { sim.step(1 / 60, w / h); renderer.frame(sim, view, w, h); }
    await device.queue.onSubmittedWorkDone();
    return (performance.now() - t) / n;
  };
  await run(10);
  console.log(`${w}x${h}: ${[await run(40), await run(40)].map((t) => t.toFixed(1)).join(' / ')} ms`);
  if (!process.argv.includes('--passes')) continue;
  passes = [];
  renderer.frame(sim, view, w, h);
  const enc = encoder();
  enc.resolveQuerySet(marks, 0, passes.length * 2, times, 0);
  enc.copyBufferToBuffer(times, 0, read, 0, 1024);
  device.queue.submit([enc.finish()]);
  await read.mapAsync(1);
  const t = new BigInt64Array(read.getMappedRange().slice(0)), sum = new Map<string, number>();
  read.unmap();
  // Passes overlap on Apple chips, so each one counts from the end of the one before.
  let before = t[0];
  passes.forEach((name, i) => { const end = t[i * 2 + 1]; sum.set(name, (sum.get(name) ?? 0) + Math.max(0, Number(end - before)) / 1e6); if (end > before) before = end; });
  passes = undefined;
  console.log('   ' + [...sum].map(([n, ms]) => `${n} ${ms.toFixed(2)}`).join('  '));
}
process.exit(0);
