import { VERTEX_FLOATS, type Mesh } from './glass.ts';
import { air, dust, edges as smoothEdges, finish, grain, hall, lightMap, shrink, smooth_, widen, windows } from './shaders.ts';
import { PIECE_FLOATS, UNIFORM_FLOATS, type Sim } from './sim.ts';

const HDR: GPUTextureFormat = 'rgba16float';
const DEPTH: GPUTextureFormat = 'depth32float';
const PLAIN: GPUTextureFormat = 'rgba8unorm';
const MAP = [1536, 672], LEVELS = 8, SOFT = 5, DUST = 260, GRAIN = 1024;

// Spelled out because GPUShaderStage and friends are not global on every platform.
const VERTEX = 1, FRAGMENT = 2;
const SAMPLED = 4, TARGET = 16;
const COPY_DST = 8, INDEX = 16, VERTICES = 32, UNIFORM = 64, STORAGE = 128;

interface Targets {
  size: string; all: GPUTexture[];
  msaa?: GPUTextureView; depth: GPUTextureView; scene: GPUTextureView; rough: GPUTextureView; beams: GPUTextureView; soft: GPUTextureView[];
  smooth: GPUBindGroup; down: GPUBindGroup[]; up: GPUBindGroup[]; finish: GPUBindGroup; plain?: GPUTextureView; edges?: GPUBindGroup;
}

/** With 4 samples the chip smooths the edges while it draws, with 1 an extra step does it afterwards. */
export async function createRenderer(device: GPUDevice, format: GPUTextureFormat, mesh: Mesh, samples: 1 | 4 = 4) {
  const filled = (data: Float32Array | Uint32Array, usage: number) => {
    const b = device.createBuffer({ size: data.byteLength, usage: usage | COPY_DST });
    device.queue.writeBuffer(b, 0, data as Float32Array<ArrayBuffer>);
    return b;
  };
  const vertices = filled(mesh.vertices, VERTICES), indices = filled(mesh.indices, INDEX), edges = filled(mesh.edges, STORAGE);
  const pieces = device.createBuffer({ size: mesh.pieces.length * PIECE_FLOATS * 4, usage: STORAGE | COPY_DST });
  const uniform = device.createBuffer({ size: UNIFORM_FLOATS * 4, usage: UNIFORM | COPY_DST });
  const samp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const map = device.createTexture({ size: MAP, format: HDR, mipLevelCount: LEVELS, usage: TARGET | SAMPLED });
  const level = Array.from({ length: LEVELS }, (_, i) => map.createView({ baseMipLevel: i, mipLevelCount: 1 }));

  const both = VERTEX | FRAGMENT;
  const uni: GPUBindGroupLayoutEntry = { binding: 0, visibility: both, buffer: {} };
  const store = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: both, buffer: { type: 'read-only-storage' } });
  const smp = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: both, sampler: {} });
  const tex = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: both, texture: {} });
  const group = (...entries: GPUBindGroupLayoutEntry[]) => device.createBindGroupLayout({ entries });
  const L = {
    map: group(uni, store(1)),
    windows: group(uni, store(1), tex(2), smp(3), store(4)),
    room: group(uni, tex(2), smp(3)),
    post: group(uni, smp(1), tex(2)),
    finish: group(uni, smp(1), tex(2), tex(3), tex(4)),
  };
  const bind = (layout: GPUBindGroupLayout, r: Record<number, GPUBindingResource>) =>
    device.createBindGroup({ layout, entries: Object.entries(r).map(([binding, resource]) => ({ binding: Number(binding), resource })) });
  const U = { buffer: uniform }, S = { buffer: pieces };

  const noisy = group(tex(0), smp(1));
  const layoutOf = (l: GPUBindGroupLayout) => device.createPipelineLayout({ bindGroupLayouts: [l, noisy] });
  const buffers: GPUVertexBufferLayout[] = [{
    arrayStride: VERTEX_FLOATS * 4,
    attributes: ([[0, 'float32x3'], [3, 'float32x3'], [6, 'float32'], [7, 'float32'], [8, 'float32x2']] as const).map(([at, f], shaderLocation) => ({ offset: at * 4, format: f, shaderLocation })),
  }];
  const pipe = (code: string, layout: GPUBindGroupLayout, target: GPUTextureFormat, more: Partial<GPURenderPipelineDescriptor> = {}, blend?: GPUBlendState, mesh = false) => {
    const module = device.createShaderModule({ code });
    return device.createRenderPipelineAsync({ layout: layoutOf(layout), vertex: { module, entryPoint: 'vs', buffers: mesh ? buffers : [] }, fragment: { module, entryPoint: 'fs', targets: [{ format: target, blend }] }, ...more });
  };
  const mix: GPUBlendState = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  const solid = (depthWriteEnabled: boolean): Partial<GPURenderPipelineDescriptor> => ({ depthStencil: { format: DEPTH, depthWriteEnabled, depthCompare: 'less' }, multisample: { count: samples } });

  const [mapP, windowsP, hallP, dustP, airP, smoothP, shrinkP, widenP, finishP, edgesP] = await Promise.all([
    pipe(lightMap, L.map, HDR, {}, undefined, true),
    pipe(windows, L.windows, HDR, { ...solid(true), primitive: { cullMode: 'back' } }, undefined, true),
    pipe(hall, L.room, HDR, solid(false)),
    pipe(dust, L.room, HDR, { ...solid(false), primitive: { topology: 'triangle-strip' } }, add),
    pipe(air, L.room, HDR), pipe(smooth_, L.post, HDR), pipe(shrink, L.post, HDR), pipe(widen, L.post, HDR, {}, mix), pipe(finish, L.finish, samples > 1 ? format : PLAIN), samples > 1 ? undefined : pipe(smoothEdges, L.post, format),
  ]);

  const noise = device.createTexture({ size: [GRAIN, GRAIN], format: HDR, usage: TARGET | SAMPLED });
  const gNoise = bind(noisy, { 0: noise.createView(), 1: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }) });
  {
    const module = device.createShaderModule({ code: grain }), enc = device.createCommandEncoder();
    const once = await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: HDR }] } });
    const p = enc.beginRenderPass({ colorAttachments: [{ view: noise.createView(), loadOp: 'clear', storeOp: 'store' }] });
    p.setPipeline(once); p.draw(3); p.end();
    device.queue.submit([enc.finish()]);
  }

  const gMap = bind(L.map, { 0: U, 1: S });
  const gRoom = bind(L.room, { 0: U, 2: map.createView(), 3: samp });
  const gWindows = bind(L.windows, { 0: U, 1: S, 2: map.createView(), 3: samp, 4: { buffer: edges } });
  const gLevel = level.map((v) => bind(L.post, { 0: U, 1: samp, 2: v }));

  let t: Targets | undefined;
  const targets = (w: number, h: number): Targets => {
    const size = `${w}x${h}`;
    if (t?.size === size) return t;
    t?.all.forEach((x) => x.destroy());
    const all: GPUTexture[] = [];
    const make = (part: number, fmt = HDR, sampleCount = 1) => {
      const x = device.createTexture({ size: [Math.max(1, Math.ceil(w / part)), Math.max(1, Math.ceil(h / part))], format: fmt, sampleCount, usage: sampleCount > 1 ? TARGET : TARGET | SAMPLED });
      all.push(x);
      return x.createView();
    };
    const post = (src: GPUTextureView) => bind(L.post, { 0: U, 1: samp, 2: src });
    const scene = make(1), rough = make(4), beams = make(4), soft = Array.from({ length: SOFT }, (_, i) => make(2 ** (i + 1))), plain = samples > 1 ? undefined : make(1, PLAIN);
    t = {
      size, all, msaa: samples > 1 ? make(1, HDR, samples) : undefined, depth: make(1, DEPTH, samples), scene, rough, beams, soft,
      smooth: post(rough), down: soft.map((_, i) => post(i ? soft[i - 1] : scene)), up: soft.slice(1).map(post),
      finish: bind(L.finish, { 0: U, 1: samp, 2: scene, 3: beams, 4: soft[0] }), plain, edges: plain && post(plain),
    };
    return t;
  };

  return {
    frame(sim: Sim, target: GPUTextureView, w: number, h: number) {
      const r = targets(w, h);
      sim.uniforms[0] = w; sim.uniforms[1] = h;
      device.queue.writeBuffer(uniform, 0, sim.uniforms as Float32Array<ArrayBuffer>);
      device.queue.writeBuffer(pieces, 0, sim.data as Float32Array<ArrayBuffer>);

      const enc = device.createCommandEncoder();
      const cover = (label: string, view: GPUTextureView, pipeline: GPURenderPipeline, g: GPUBindGroup, loadOp: GPULoadOp = 'clear') => {
        const p = enc.beginRenderPass({ label, colorAttachments: [{ view, loadOp, storeOp: 'store' }] });
        p.setPipeline(pipeline); p.setBindGroup(0, g); p.setBindGroup(1, gNoise); p.draw(3); p.end();
      };
      const glass = (p: GPURenderPassEncoder, pipeline: GPURenderPipeline, g: GPUBindGroup) => {
        p.setPipeline(pipeline); p.setBindGroup(0, g); p.setBindGroup(1, gNoise); p.setVertexBuffer(0, vertices); p.setIndexBuffer(indices, 'uint32'); p.drawIndexed(mesh.indices.length);
      };

      const m = enc.beginRenderPass({ label: 'map', colorAttachments: [{ view: level[0], loadOp: 'clear', storeOp: 'store' }] });
      glass(m, mapP, gMap);
      m.end();
      for (let i = 1; i < LEVELS; i++) cover('levels', level[i], shrinkP, gLevel[i - 1]);

      const p = enc.beginRenderPass({
        label: 'scene',
        colorAttachments: [r.msaa ? { view: r.msaa, resolveTarget: r.scene, loadOp: 'clear', storeOp: 'discard' } : { view: r.scene, loadOp: 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: r.depth, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      });
      glass(p, windowsP, gWindows);
      p.setBindGroup(0, gRoom);
      p.setPipeline(hallP); p.draw(3);
      p.setPipeline(dustP); p.draw(4, DUST);
      p.end();

      cover('air', r.rough, airP, gRoom);
      cover('smooth', r.beams, smoothP, r.smooth);
      r.soft.forEach((v, i) => cover('bloom', v, shrinkP, r.down[i]));
      for (let i = SOFT - 2; i >= 0; i--) cover('bloom', r.soft[i], widenP, r.up[i], 'load');
      cover('finish', r.plain ?? target, finishP, r.finish);
      if (edgesP && r.edges) cover('edges', target, edgesP, r.edges);
      device.queue.submit([enc.finish()]);
    },
    destroy() { t?.all.forEach((x) => x.destroy()); device.destroy(); },
  };
}
