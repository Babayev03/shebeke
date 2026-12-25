import { PITCH, THICK } from './glass.ts';
import { ARC, ARCH } from './pattern.ts';

const f = (n: number) => n.toFixed(5);

const common = /* wgsl */ `
struct U {
  size: vec4f,  // width, height, aspect, time
  eye: vec4f,   // x, y, distance from the glass, zoom
  cam: vec4f,   // x of the view, tilt x, tilt y
  sun: vec4f,   // how far the light runs sideways and down for each step into the room
}
@group(0) @binding(0) var<uniform> u: U;

const FLOOR = -0.47;
const DEEP = 1.45; // how far into the room the light is drawn
const HALF = ${f(ARCH.half)}; const SILL = ${f(ARCH.sill)}; const SPRING = ${f(ARCH.spring)}; const ARC = ${f(ARC)}; const PITCH = ${f(PITCH)}; const THICK = ${f(THICK)};
const SUN = vec3f(1.0, 0.86, 0.68);
const DUSK = vec3f(0.42, 0.56, 0.78);

fn hash(p: vec2f) -> f32 { let q = fract(p * vec2f(0.1031, 0.1130)); let r = q + dot(q, q.yx + 33.33); return fract((r.x + r.y) * r.x * 7.31); }
@group(1) @binding(0) var grain: texture_2d<f32>;
@group(1) @binding(1) var again: sampler;
/** Smooth noise, drawn once into a texture that repeats: [noise, its slope x, y, four layers of noise]. */
fn noises(p: vec2f) -> vec4f { return textureSampleLevel(grain, again, p / 64.0, 0.0); }
fn noise(p: vec2f) -> f32 { return noises(p).r; }
/** Slope of a smooth noise: used to make surfaces uneven. */
fn bump(p: vec2f) -> vec2f { return noises(p).gb; }
fn fbm(p: vec2f) -> f32 { return noises(p).a; }
/** Place on the light map, which holds the light that comes out of all windows. */
fn onMap(p: vec2f) -> vec2f { return vec2f(p.x / 2.88 + 0.5, 0.5 - (p.y - 0.28) / 1.26); }
fn seen(p: vec3f) -> vec4f {
  let w = (u.eye.z - p.z) / u.eye.z; let q = u.eye.xy * (w - 1.0) + p.xy;
  return vec4f((q.x - u.cam.x * w) / (u.size.z * u.eye.w), q.y / u.eye.w, clamp(0.5 - p.z * 0.3, 0.0, 1.0) * w, w);
}
fn onWall(at: vec2f) -> vec2f { let q = at / u.size.xy * 2.0 - 1.0; return vec2f(q.x * u.size.z, -q.y) * u.eye.w + vec2f(u.cam.x, 0.0); }
`;

const full = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.9999, 1.0);
}
`;

export const grain = /* wgsl */ `
fn hash(q: vec2f) -> f32 { let p = q - floor(q / 64.0) * 64.0; let a = fract(p * vec2f(0.1031, 0.1130)); let r = a + dot(a, a.yx + 33.33); return fract((r.x + r.y) * r.x * 7.31); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1, 0)), w.x), mix(hash(i + vec2f(0, 1)), hash(i + vec2f(1, 1)), w.x), w.y);
}
` + full + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = at.xy / 16.0; let e = 0.12; let c = noise(p);
  // Whole steps between the layers, or the texture would not repeat without a seam.
  let layers = c * 0.5 + noise(p * 2.0 + 7.0) * 0.28 + noise(p * 4.0 + 3.0) * 0.15 + noise(p * 8.0 + 1.0) * 0.07;
  return vec4f(c, (noise(p + vec2f(e, 0)) - c) / e, (noise(p + vec2f(0, e)) - c) / e, layers);
}
`;

const pieces = /* wgsl */ `
struct Piece { at: vec2f, reach: f32, on: f32, from_: vec2f, lift: f32, seed: f32, lean: vec2f, first: f32, count: f32, color: vec4f }
@group(0) @binding(1) var<storage, read> pieces: array<Piece>;
struct In { @location(0) pos: vec3f, @location(1) nor: vec3f, @location(2) rim: f32, @location(3) id: f32, @location(4) grain: vec2f }

/** The light spreads from the place that was touched, and leaves everywhere at once. */
fn lit(k: Piece, p: vec2f) -> f32 {
  if (k.on <= 0.0) { let o = -k.on; return max(o * o, k.color.w); }
  let far = k.reach * 2.1; let e = 1.0 - (1.0 - k.on) * (1.0 - k.on);
  return max(smoothstep(0.0, 0.45, e * 1.45 - distance(p, k.from_) / far), k.color.w);
}
`;

/** The windows seen straight from the front: the colour of the sunlight that comes through every place. */
export const lightMap = common + pieces + /* wgsl */ `
struct V { @builtin(position) at: vec4f, @location(0) p: vec2f, @location(1) rim: f32, @location(2) @interpolate(flat) id: u32 }
@vertex fn vs(in: In) -> V {
  let m = onMap(in.pos.xy); let gone = in.id < 0.0;
  return V(vec4f(select(vec2f(m.x * 2.0 - 1.0, 1.0 - m.y * 2.0), vec2f(9.0), gone), 0.0, 1.0), in.pos.xy, in.rim, u32(max(in.id, 0.0) + 0.5));
}
@fragment fn fs(in: V) -> @location(0) vec4f {
  let k = pieces[in.id]; let l = lit(k, in.p);
  let lens = 0.45 + 1.1 * noise(in.p * 46.0 + k.seed * 7.0) * noise(in.p * 21.0 + k.seed * 3.0) * 2.0;
  let edge = mix(0.35, 1.0, smoothstep(0.1, 1.0, in.rim)) + 0.9 * smoothstep(0.6, 0.9, in.rim) * smoothstep(1.0, 0.92, in.rim);
  return vec4f(mix(DUSK * 0.035, k.color.rgb * SUN * lens, l) * edge, 1.0);
}
`;

const room = /* wgsl */ `
@group(0) @binding(2) var map: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;
// Past its border the map repeats its last row, so it has to end before that.
fn light(p: vec2f, soft: f32) -> vec3f { return textureSampleLevel(map, smp, onMap(p), soft).rgb * smoothstep(0.93, 0.85, p.y) * smoothstep(-0.4, -0.31, p.y); }
/** A few samples around the place, because one sample of a small level shows squares. */
fn softLight(p: vec2f, soft: f32) -> vec3f {
  let r = exp2(soft) / 533.0 * 0.62;
  return (light(p + vec2f(r, r * 0.4), soft) + light(p + vec2f(-r * 0.4, r), soft) + light(p + vec2f(-r, -r * 0.4), soft) + light(p + vec2f(r * 0.4, -r), soft)) * 0.25;
}
/** The dim room behind the viewer, with two tall soft lamps: this is what shines on glass and polished wood. */
fn behind(d: vec3f, rough: f32) -> vec3f {
  let q = d.xy / max(d.z, 0.15) - vec2f(u.cam.y * -0.9, u.cam.z * 0.7);
  let a = smoothstep(0.3 + rough, 0.16 - rough * 0.3, abs(q.x + 0.62 - q.y * 0.25)) * smoothstep(1.25 + rough, 0.8 - rough, abs(q.y - 0.75));
  let b = smoothstep(0.2 + rough, 0.06 - rough * 0.2, abs(q.x - 0.95 - q.y * 0.25)) * smoothstep(1.0 + rough, 0.6 - rough, abs(q.y - 0.5));
  let k = 1.0 / (1.0 + rough * 2.0);
  return vec3f(0.022, 0.02, 0.02) * (1.0 + 0.8 * d.y) + (vec3f(0.95, 0.93, 0.9) * a * 0.75 + vec3f(1.0, 0.78, 0.55) * b * 0.5) * k;
}
/** Soft light of that room on a surface that looks towards n. */
fn dim(n: vec3f) -> vec3f { return vec3f(0.3, 0.29, 0.3) * (0.62 + 0.38 * n.y) * (0.45 + 0.55 * n.z) + vec3f(0.34, 0.27, 0.2) * max(dot(n, vec3f(0.62, 0.45, 0.64)), 0.0) + vec3f(0.2, 0.22, 0.27) * max(dot(n, vec3f(-0.6, 0.4, 0.69)), 0.0); }
/** Light that the floor and the air give back to things near the window. */
fn bounce(p: vec3f) -> vec3f {
  var c = vec3f(0.0); for (var i = -2; i <= 2; i++) { c += light(vec2f(p.x + f32(i) * 0.13, 0.02), 7.0) + light(vec2f(p.x + f32(i) * 0.13 + 0.06, 0.4), 7.0); }
  return c * 0.1 * (0.35 + 1.5 * exp(-(p.y - FLOOR) * 3.2));
}
`;

export const windows = common + pieces + room + /* wgsl */ `
@group(0) @binding(4) var<storage, read> edges: array<vec2f>;
struct V { @builtin(position) at: vec4f, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) q: vec3f, @location(3) rim: f32, @location(4) grain: vec2f, @location(5) @interpolate(flat) id: i32 }

fn tilt(v: vec3f, a: vec2f) -> vec3f {
  // Leans towards a: that side goes down into the wall.
  let l = length(a); if (l < 1e-5) { return v; }
  let d = a / l; let s = sin(l); let c = cos(l); let x = dot(v.xy, d);
  return vec3f(v.xy + d * (x * (c - 1.0) + v.z * s), v.z * c - x * s);
}

@vertex fn vs(in: In) -> V {
  if (in.id < 0.0) { return V(seen(in.pos), in.pos, in.nor, in.pos, in.rim, in.grain, -1); }
  let k = pieces[u32(in.id + 0.5)]; let o = vec3f(k.at, 0.0);
  var p = tilt(in.pos - o, k.lean) + o; p.z += k.lift;
  return V(seen(p), p, tilt(in.nor, k.lean), in.pos, in.rim, in.grain, i32(in.id + 0.5));
}

/** The garden outside in the early sun: sky, crowns of trees, branches. The glass bends it out of shape. */
fn outside(d: vec3f, p: vec2f, on: f32) -> vec3f {
  let q = d.xy / max(-d.z, 0.2) * 1.15 + (p - vec2f(u.cam.x, 0.2)) * 0.75;
  let height = q.y + (fbm(vec2f(q.x * 1.6 + p.x * 0.4, 3.0)) - 0.5) * 0.9;
  let leaves = fbm(q * vec2f(5.2, 5.8) + 11.0);
  let crown = smoothstep(0.3, -0.15, height + (leaves - 0.5) * 1.5);
  let branch = smoothstep(0.05, 0.0, abs(q.x + 0.32 * sin(q.y * 2.1) - 0.42)) + smoothstep(0.03, 0.0, abs(q.x * 0.8 - q.y * 0.55 + 0.1 * sin(q.y * 5.0) + 0.42));
  let to = q - vec2f(-u.sun.x * 1.1, 0.5); let r = dot(to, to);
  let sun = 1.5 * exp(-r * 3.2) + 3.4 * exp(-r * 26.0);
  let sky = mix(vec3f(1.0, 0.8, 0.56) * 0.95, vec3f(0.72, 0.82, 1.0) * 0.85, smoothstep(-0.2, 1.0, q.y));
  let tree = mix(vec3f(0.1, 0.11, 0.05), vec3f(0.62, 0.6, 0.3), smoothstep(0.35, 0.75, leaves)) * 0.7;
  let shade = clamp(max(crown, branch * 0.75), 0.0, 1.0);
  let day = mix(sky + SUN * sun, tree + SUN * sun * 0.32, shade);
  return mix(DUSK * dot(day, vec3f(0.3, 0.5, 0.2)) * 0.16 + DUSK * 0.035, day, on);
}

/** Air bubbles that stayed in the glass: slope x, slope y, how much of a bubble. */
fn bubbles(p: vec2f) -> vec3f {
  let g = p * 62.0; let id = floor(g); if (hash(id + 5.0) > 0.08) { return vec3f(0.0); }
  let r = 0.1 + 0.14 * hash(id + 9.0) * hash(id + 2.0); let q = (fract(g) - 0.5 - (vec2f(hash(id), hash(id + 31.0)) - 0.5) * 0.36) * vec2f(1.0, 0.72);
  let l = length(q) / r; return vec3f(q / r * smoothstep(1.0, 0.8, l), smoothstep(1.0, 0.85, l));
}
/** Hand-made glass: long waves from pulling the sheet, small dents from the table it cooled on. */
fn waves(p: vec2f, seed: f32) -> vec2f {
  let a = seed * 9.0; let c = cos(a); let s = sin(a); let q = vec2f(p.x * c + p.y * s, -p.x * s + p.y * c) + seed * 3.0;
  let w = bump(vec2f(q.x * 9.0 + noise(q * 11.0) * 1.4, q.y * 38.0)) * vec2f(0.24, 1.0);
  return vec2f(w.x * c - w.y * s, w.x * s + w.y * c) * 0.11 + bump(p * 74.0 + seed * 17.0) * 0.05 + bump(p * 24.0 + seed * 5.0) * 0.09;
}

fn glass(in: V) -> vec3f {
  let k = pieces[in.id]; let eye = vec3f(u.eye.xy, u.eye.z); let view = normalize(in.p - eye);
  let flat_ = smoothstep(0.3, 1.0, in.rim);
  let dents = waves(in.q.xy + 3.0, k.seed + 1.7);
  let middle = (in.q.xy - k.at) / k.reach;
  let n = normalize(normalize(in.n) + vec3f(dents * 0.42 + middle * 0.07, 0.0) * (0.3 + 0.7 * flat_));

  // Follow the light through the piece: it leaves at the back, or a wall throws it back inside.
  var q = in.q; var d = tilt(refract(view, n, 0.66), -k.lean); var way = 0.0; var walls = 0.0;
  for (var turn = 0; turn < 3; turn++) {
    let back = max((-THICK - q.z) / min(d.z, -1e-3), 0.004); var hit = back; var wall = vec2f(0.0);
    for (var i = 0u; i < u32(k.count); i++) {
      let a = edges[u32(k.first) + i]; let e = edges[u32(k.first) + (i + 1u) % u32(k.count)] - a;
      let out = vec2f(e.y, -e.x); let speed = dot(d.xy, out);
      if (speed <= 1e-6) { continue; }
      let t = dot(a - q.xy, out) / speed; if (t < 1e-4 || t > hit) { continue; }
      let s = dot(q.xy + d.xy * t - a, e) / dot(e, e);
      if (s >= 0.0 && s <= 1.0) { hit = t; wall = normalize(out); }
    }
    q += d * hit; way += hit;
    if (all(wall == vec2f(0.0))) { break; }
    d = vec3f(reflect(d.xy, wall), d.z); walls += 1.0;
  }
  let air = bubbles(q.xy + k.seed);
  let slope = waves(q.xy, k.seed) + air.xy * 0.5;
  var out = refract(d, normalize(vec3f(slope, 1.0)), 1.5); if (dot(out, out) < 0.1) { out = vec3f(d.xy * 1.4, d.z); }

  let on = lit(k, q.xy);
  // The sheet is not equally thick, so its colour is deeper in some places.
  let deep = way / THICK * (0.72 + 0.62 * noise(q.xy * vec2f(9.0, 21.0) + k.seed * 3.0)) ;
  let dye = pow(k.color.rgb + 0.0015, vec3f(deep * 0.92));
  let hue = k.color.rgb / max(k.color.r, max(k.color.g, k.color.b));
  let pale = pow(vec3f(0.72, 0.84, 0.88), vec3f(deep * 0.8)) * mix(vec3f(1.0), hue, 0.2);
  var col = outside(out, q.xy, on) * mix(pale * 1.35, dye * 2.1, on);
  col *= (1.0 - 0.26 * min(walls, 2.0)) * (1.0 - air.z * 0.35 * smoothstep(0.4, 1.0, length(air.xy)));
  col += k.color.rgb * SUN * on * (0.05 + 0.2 * (1.0 - flat_));
  let glow = softLight(in.p.xy, 4.6);
  col += glow * (1.0 - on * 0.85) * (0.12 + 0.55 * (1.0 - flat_)) + DUSK * 0.012 * (1.0 - on);
  // Dirt and shadow where the glass goes into the wood.
  col *= mix(0.42, 1.0, smoothstep(0.0, 0.34, in.rim));

  let face = max(dot(-view, n), 0.0); let mirror = 0.04 + 0.6 * pow(1.0 - face, 5.0);
  let back = reflect(view, n);
  col = col * (1.0 - mirror) + (behind(back, 0.12) * 2.4 + dim(n) * 0.25) * mirror * smoothstep(0.0, 0.25, in.rim);
  return col;
}

fn wood(in: V) -> vec3f {
  let g = noise(vec2f(in.grain.x * 26.0, in.grain.y * 6.0)) * 0.5 + noise(vec2f(in.grain.x * 80.0, in.grain.y * 15.0)) * 0.3 + noise(vec2f(in.grain.x * 210.0, in.grain.y * 24.0)) * 0.2;
  let c = mix(vec3f(0.06, 0.026, 0.011), vec3f(0.34, 0.17, 0.075), smoothstep(0.2, 0.8, g));
  let n = normalize(normalize(in.n) + vec3f(bump(vec2f(in.grain.x * 60.0, in.grain.y * 9.0)) * 0.05, 0.0)); let view = normalize(in.p - vec3f(u.eye.xy, u.eye.z)); let back = reflect(view, n);
  // Light that comes out of the glass on this side of the bar.
  let side = softLight(in.p.xy + n.xy * 0.024, 3.2);
  let sunk = mix(0.16, 1.0, smoothstep(-0.006, 0.006, in.p.z));
  var col = c * (dim(n) + side * (0.25 + 1.5 * length(n.xy)) + bounce(in.p) * 0.6) * sunk;
  col += (behind(back, 0.35) * 0.09 + side * 0.03) * sunk * (0.5 + g);
  return col;
}

@fragment fn fs(in: V) -> @location(0) vec4f {
  if (in.id < 0) { return vec4f(wood(in), 1.0); }
  return vec4f(glass(in), 1.0);
}
`;

export const hall = common + full + room + /* wgsl */ `
struct Arch { d: f32, out: vec2f, along: f32 }
fn arch(p: vec2f) -> Arch {
  let x = abs(p.x); let s = select(-1.0, 1.0, p.x >= 0.0);
  if (p.y > SPRING) { let q = vec2f(x - (HALF - ARC), p.y - SPRING); let l = length(q); return Arch(l - ARC, vec2f(q.x * s, q.y) / l, SPRING + atan2(q.y, q.x) * ARC); }
  let side = x - HALF; let low = SILL - p.y;
  if (low > side) { return Arch(low, vec2f(0.0, -1.0), p.x); }
  return Arch(side, vec2f(s, 0.0), p.y);
}
fn round_(x: f32, mid: f32, half_: f32) -> vec2f { let t = (x - mid) / half_; if (abs(t) >= 1.0) { return vec2f(0.0); } let h = sqrt(1.0 - t * t); return vec2f(h, -t); }

/** Lines of a small star pattern carved into the wall: [depth, slope x, slope y]. */
fn carved(p: vec2f) -> vec3f {
  let a = 0.105; var q = p / a; let cell = vec2f(1.0, 1.7320508);
  let r1 = fract(q / cell + 0.5) * cell - 0.5 * cell; let r2 = fract(q / cell) * cell - 0.5 * cell;
  q = select(r2, r1, dot(r1, r1) < dot(r2, r2));
  var d = -9.0; var g = vec2f(0.0); var e = -9.0; var h = vec2f(0.0);
  for (var i = 0; i < 6; i++) {
    let t = f32(i) * 1.0471976 + 0.5235988; let n = vec2f(cos(t), sin(t)); let v = dot(q, n) - 0.25;
    if ((i & 1) == 0) { if (v > d) { d = v; g = n; } } else { if (v > e) { e = v; h = n; } }
  }
  if (e < d) { d = e; g = h; }
  let w = 0.035; let k = clamp(1.0 - abs(d) / w, 0.0, 1.0);
  return vec3f(k, g * sign(d) * step(abs(d), w));
}

fn wall(p: vec2f) -> vec3f {
  let i = clamp(round(p.x / PITCH), -1.0, 1.0); let q = vec2f(p.x - i * PITCH, p.y); let a = arch(q);
  if (a.d < 0.0) { return vec3f(0.03, 0.013, 0.006) * (0.5 + noise(vec2f(p.x * 90.0, p.y * 8.0))) * 0.45 + softLight(p, 3.0) * 0.03; }
  var n = vec3f(0.0, 0.0, 1.0); var shade = 1.0; var gloss = 0.05; var gold = 0.0;
  let grain = noise(vec2f(p.x * 90.0, p.y * 6.0)) * 0.55 + noise(vec2f(p.x * 210.0, p.y * 14.0)) * 0.45;
  var c = mix(vec3f(0.07, 0.03, 0.014), vec3f(0.27, 0.13, 0.058), grain);
  let frame = 0.056;
  if (a.d < frame) {
    let one = round_(a.d, 0.009, 0.009); let two = round_(a.d, 0.047, 0.009);
    n = normalize(vec3f(a.out * (one.y + two.y) * 1.3, 1.0));
    shade = 0.5 + 0.5 * max(one.x, two.x);
    if (a.d > 0.018 && a.d < 0.038) {
      let b = vec2f(fract(a.along / 0.0205) - 0.5, (a.d - 0.028) / 0.0205); let l = length(b) / 0.46;
      let turn = vec2f(-a.out.y, a.out.x);
      gold = smoothstep(1.03, 0.9, l);
      n = normalize(mix(vec3f(0.0, 0.0, 1.0), vec3f((turn * b.x + a.out * b.y) / 0.46, sqrt(max(1.0 - l * l, 0.0)) + 0.15), gold)); shade = mix(0.3, 1.0, gold);
    }
    gloss = 0.1;
  } else if (p.y > SILL - frame) {
    let k = carved(vec2f(p.x, p.y - 0.02)); n = normalize(vec3f(k.yz * 0.6, 1.0)); shade = (1.0 - 0.25 * k.x) * smoothstep(0.0, 0.03, a.d - frame + 0.006);
    c *= 0.62;
  } else {
    let t = (SILL - frame - p.y) / (SILL - frame - FLOOR); let s = abs(q.x);
    let shelf = round_(t, 0.1, 0.12); let foot = round_(t, 0.93, 0.09);
    n = normalize(vec3f(0.0, -(shelf.y + foot.y) * 1.2, 1.0)); shade = 0.55 + 0.45 * max(shelf.x, foot.x); gloss = 0.08;
    let box = max(abs(fract(p.x / 0.16) - 0.5) * 0.16 - 0.066, abs(t - 0.53) * 0.114 - 0.026);
    if (shelf.x + foot.x == 0.0) { let edge = smoothstep(0.006, 0.0, abs(box)); shade = mix(select(0.75, 1.0, box < 0.0), 0.25, edge); }
    shade *= step(0.0, s + 1.0);
  }
  c = mix(c, vec3f(0.24, 0.12, 0.045), gold * 0.6); gloss = mix(gloss, 0.22, gold);
  let view = normalize(vec3f(p, 0.0) - vec3f(u.eye.xy, u.eye.z)); let back = reflect(view, n);
  let inward = q - a.out * (a.d + 0.035);
  let near = softLight(vec2f(inward.x + i * PITCH, inward.y), 4.4) * exp(-a.d * 17.0) * max(0.32 - dot(n.xy, a.out), 0.0);
  let b = bounce(vec3f(p, 0.0)) * max(0.45 - n.y * 0.8, 0.0);
  var col = c * (dim(n) * 0.72 + near * 1.7 + b * 1.6) * shade;
  col += (behind(back, 0.5) * 0.6 + b * 0.35 + near * 0.6) * gloss * shade * mix(vec3f(1.0), vec3f(1.0, 0.7, 0.34), gold);
  return col;
}

fn ground(p: vec3f, d: vec3f) -> vec3f {
  let plank = floor(p.x / 0.13 + 40.0); let along = p.z + hash(vec2f(plank, 3.0)) * 3.0;
  let fx = fract(p.x / 0.13 + 40.0); let gap = smoothstep(0.0, 0.012, min(fx, 1.0 - fx)) * smoothstep(0.0, 0.006, abs(fract(along / 0.8) - 0.5) * 0.8);
  let g = noise(vec2f(p.x * 70.0 + plank * 9.0, along * 4.0)) * 0.6 + noise(vec2f(p.x * 190.0, along * 9.0)) * 0.4;
  let knots = noise(vec2f(p.x * 16.0 + plank * 5.0, along * 2.2)); let year = 0.5 + 0.5 * sin((knots * 9.0 + p.x * 60.0) * 3.0);
  let c = mix(vec3f(0.06, 0.026, 0.012), vec3f(0.33, 0.17, 0.08), clamp(g * 0.5 + year * 0.22 + 0.3 * hash(vec2f(plank, floor(along / 0.8 + 0.5))), 0.0, 1.0));

  // Straight sunlight: go back along the ray to the window. Far from the window the picture gets soft.
  let from_ = vec2f(p.x - p.z * u.sun.x, FLOOR + p.z * u.sun.y);
  let pool = mix(light(from_, 0.5 + p.z * 2.1), softLight(from_, 1.8 + p.z * 2.1), 0.45);
  let around = softLight(from_, 5.0);
  // The window itself, mirrored in the polish.
  let e = bump(vec2f(p.x * 60.0, along * 5.0)) * vec2f(0.012, 0.03) + (hash(vec2f(plank, 8.0)) - 0.5) * vec2f(0.012, 0.0);
  let up = vec3f(d.x + e.x, -d.y, d.z); let t = p.z / -up.z;
  let there = vec2f(p.x + up.x * t, FLOOR + up.y * t * (1.0 + e.y));
  let mirror = 0.05 + 0.75 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 4.0);
  var col = c * (vec3f(0.17, 0.16, 0.16) * smoothstep(-0.35, 0.4, p.z) + pool * 4.6 + around * 0.7) * gap;
  col += softLight(there, 2.4 + p.z * 2.4) * mirror * 2.4 * (0.6 + 0.4 * gap) * (0.75 + 0.5 * g);
  return col * mix(0.6, 1.0, smoothstep(0.0, 0.08, p.z));
}

@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = onWall(at.xy);
  if (p.y > FLOOR) { return vec4f(wall(p), 1.0); }
  let eye = vec3f(u.eye.xy, u.eye.z); let d = normalize(vec3f(p, 0.0) - eye);
  return vec4f(ground(eye + d * ((FLOOR - eye.y) / d.y), d), 1.0);
}
`;

/** Coloured sunlight in the air of the room, drawn small and smoothed afterwards. */
export const air = common + full + room + /* wgsl */ `
const N = 16;
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = onWall(at.xy * 4.0);
  let eye = vec3f(u.eye.xy, u.eye.z); let d = vec3f(p, 0.0) - eye;
  let end = select(1.0, (FLOOR - eye.y) / d.y, p.y < FLOOR); let start = 1.0 - DEEP / eye.z;
  if (end <= start) { return vec4f(0.0); }
  let jitter = fract(52.9829 * fract(dot(floor(at.xy), vec2f(0.06711, 0.00584))));
  var c = vec3f(0.0);
  for (var i = 0; i < N; i++) {
    let q = eye + d * mix(start, end, (f32(i) + jitter) / f32(N));
    let w = vec2f(q.x - q.z * u.sun.x, q.y + q.z * u.sun.y);
    let smoke = 0.55 + 0.9 * noise(q.xy * 5.0 + vec2f(q.z * 4.0 + u.size.w * 0.05, -u.size.w * 0.03));
    c += light(w, 2.6 + q.z * 1.2) * smoke * exp(-q.z * 1.1);
  }
  return vec4f(c * (end - start) * eye.z / f32(N), 1.0);
}
`;

/** Dust that is only visible where the light crosses it. */
export const dust = common + room + /* wgsl */ `
struct V { @builtin(position) at: vec4f, @location(0) uv: vec2f, @location(1) c: vec3f }
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) k: u32) -> V {
  let s = f32(k); let r = vec4f(hash(vec2f(s, 1.0)), hash(vec2f(s, 2.0)), hash(vec2f(s, 3.0)), hash(vec2f(s, 4.0))); let t = u.size.w;
  let wide = u.size.z * u.eye.w * 1.1; let z = 0.08 + r.z * 1.15;
  let x = fract(r.x + t * 0.004 * (r.w - 0.5)) * 2.0 - 1.0;
  let p = vec3f(u.cam.x + x * wide + 0.03 * sin(t * 0.3 + s), mix(FLOOR, 0.75, fract(r.y - t * (0.004 + 0.006 * r.w))) + 0.02 * sin(t * 0.41 + s * 2.0), z);
  let q = vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0; var at = seen(p); let size = (0.0011 + 0.0016 * r.w * r.w) * (1.0 + z);
  at += vec4f(q.x * size / (u.size.z * u.eye.w), q.y * size / u.eye.w, 0.0, 0.0) * at.w;
  let c = textureSampleLevel(map, smp, onMap(vec2f(p.x - p.z * u.sun.x, p.y + p.z * u.sun.y)), 2.0).rgb;
  return V(at, q, c * (0.5 + 0.5 * sin(t * (0.5 + r.w) + s * 5.0)));
}
@fragment fn fs(in: V) -> @location(0) vec4f { return vec4f((in.c + dot(in.c, vec3f(0.3))) * smoothstep(1.0, 0.0, length(in.uv)) * 1.5, 0.0); }
`;

const post = /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var src: texture_2d<f32>;
`;

export const smooth_ = common + full + post + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * px; var c = vec4f(0.0);
  for (var i = 0; i < 16; i++) { c += textureSampleLevel(src, smp, uv + (vec2f(f32(i & 3), f32(i >> 2)) - 1.5) * px * 1.5, 0.0); }
  return c / 16.0;
}
`;

export const shrink = common + full + post + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * 2.0 * px; var c = min(textureSampleLevel(src, smp, uv, 0.0), vec4f(12.0)) * 0.5;
  for (var i = 0; i < 4; i++) { c += min(textureSampleLevel(src, smp, uv + (vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0) * px, 0.0), vec4f(12.0)) * 0.125; }
  return c;
}
`;

export const widen = common + full + post + /* wgsl */ `
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * 0.5 * px; var c = textureSampleLevel(src, smp, uv, 0.0) * 0.2;
  for (var i = 0; i < 8; i++) { let a = f32(i) * 0.7854; c += textureSampleLevel(src, smp, uv + vec2f(cos(a), sin(a)) * px * 1.1, 0.0) * 0.1; }
  return vec4f(c.rgb, 0.6);
}
`;

export const finish = common + full + post + /* wgsl */ `
@group(0) @binding(3) var beams: texture_2d<f32>;
@group(0) @binding(4) var bloom: texture_2d<f32>;
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let uv = at.xy / u.size.xy;
  var col = textureSampleLevel(src, smp, uv, 0.0).rgb;
  col += textureSampleLevel(beams, smp, uv, 0.0).rgb * 0.34;
  col = mix(col, textureSampleLevel(bloom, smp, uv, 0.0).rgb, 0.13);
  let q = uv * 2.0 - 1.0; col *= 1.0 - 0.32 * smoothstep(0.55, 1.5, length(q * vec2f(0.8, 0.95)));
  // Very bright colour turns towards white, like on film, and not into a flat neon patch.
  let peak = max(col.r, max(col.g, col.b)); col = mix(col, vec3f(peak), 0.22 * smoothstep(1.5, 8.0, peak)) * 0.92;
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0), vec3f(1));
  return vec4f(pow(col, vec3f(1.0 / 2.2)) + (hash(at.xy + fract(u.size.w) * 60.0) - 0.5) / 150.0, 1.0);
}
`;

/** Smooths the steps along edges in the finished picture (after FXAA by Timothy Lottes). For browsers: there, four samples for every pixel cost three times more. */
export const edges = common + full + post + /* wgsl */ `
fn bright(uv: vec2f) -> f32 { return dot(textureSampleLevel(src, smp, uv, 0.0).rgb, vec3f(0.299, 0.587, 0.114)); }
@fragment fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src)); let uv = at.xy * px; let mid = textureSampleLevel(src, smp, uv, 0.0); let m = dot(mid.rgb, vec3f(0.299, 0.587, 0.114));
  let n = bright(uv - vec2f(0.0, px.y)); let s = bright(uv + vec2f(0.0, px.y)); let w = bright(uv - vec2f(px.x, 0.0)); let e = bright(uv + vec2f(px.x, 0.0));
  let most = max(m, max(max(n, s), max(w, e))); let range = most - min(m, min(min(n, s), min(w, e)));
  if (range < max(0.028, most * 0.1)) { return mid; }
  let nw = bright(uv - px); let se = bright(uv + px); let ne = bright(uv + vec2f(px.x, -px.y)); let sw = bright(uv + vec2f(-px.x, px.y));
  let flat_ = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e) >= abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s);
  let a = select(w, n, flat_); let b = select(e, s, flat_); let first = abs(a - m) >= abs(b - m);
  let over = select(vec2f(px.x, 0.0), vec2f(0.0, px.y), flat_) * select(1.0, -1.0, first); let along = select(vec2f(0.0, px.y), vec2f(px.x, 0.0), flat_);
  let border = (select(b, a, first) + m) * 0.5; let steep = max(abs(a - m), abs(b - m)) * 0.25;

  // Walk along the edge in both directions until it ends.
  let from_ = uv + over * 0.5; var back = 0.0; var ahead = 0.0; var db = 0.0; var da = 0.0; var stopB = false; var stopA = false; var step_ = 1.0;
  for (var i = 0; i < 9; i++) {
    if (!stopB) { back += step_; db = bright(from_ - along * back) - border; stopB = abs(db) >= steep; }
    if (!stopA) { ahead += step_; da = bright(from_ + along * ahead) - border; stopA = abs(da) >= steep; }
    if (stopA && stopB) { break; }
    if (i > 3) { step_ = f32(i - 2); }
  }
  let near = select(da, db, back < ahead); var shift = 0.0;
  if ((near < 0.0) != (m < border)) { shift = 0.5 - min(back, ahead) / (back + ahead); }
  let blur = clamp(abs((2.0 * (n + s + w + e) + nw + ne + sw + se) / 12.0 - m) / range, 0.0, 1.0); let soft = blur * blur * (3.0 - 2.0 * blur);
  return textureSampleLevel(src, smp, uv + over * max(shift, soft * soft * 0.6), 0.0);
}
`;
