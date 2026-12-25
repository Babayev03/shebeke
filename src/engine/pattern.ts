/** Star patterns drawn as lines, cut by a pointed arch and split into pieces of glass. */
export type P = [number, number];
export type Seg = [P, P];

/** One window. The pointed arch is made of two arcs that start at `spring`. */
export const ARCH = { half: 0.4, sill: -0.3, spring: 0.36, rise: 0.48 };
export const ARC = (ARCH.rise ** 2 + ARCH.half ** 2) / (2 * ARCH.half);

const polar = (c: P, r: number, a: number): P => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
const loop = (p: P[]): Seg[] => p.map((a, i) => [a, p[(i + 1) % p.length]]);
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function star(c: P, tips: number, outer: number, inner: number, turn = 0): Seg[] {
  return loop(Array.from({ length: tips * 2 }, (_, i) => polar(c, i % 2 ? inner : outer, turn + (i * Math.PI) / tips)));
}

/** Six-pointed stars that touch at their tips. The gaps between them are regular hexagons. */
export function sixStars(): Seg[] {
  const a = (ARCH.half * 2) / 3, out: Seg[] = [];
  for (let j = -1; j <= 6; j++) for (let i = -3; i <= 3; i++) {
    out.push(...star([(i + ((j + 1) & 1) / 2) * a, ARCH.sill + (j * a * Math.sqrt(3)) / 2], 6, a / 2, a / 2 / Math.sqrt(3)));
  }
  return out;
}

/** Eight-pointed stars. The gaps are crosses with pointed arms. */
export function eightStars(): Seg[] {
  const a = ARCH.half / 2, out: Seg[] = [];
  const inner = ((a / 2) * Math.cos(Math.PI / 4)) / Math.cos(Math.PI / 8);
  for (let j = -4; j <= 8; j++) for (let i = -3; i <= 3; i++) out.push(...star([i * a, 0.1 + j * a], 8, a / 2, inner));
  return out;
}

/** A sun: rings of petals around one star, and rays that run out to the arch. */
export function sun(): Seg[] {
  const c: P = [0, 0.2], n = 12, half = Math.PI / n, out: Seg[] = [];
  const at = (r: number, k: number) => polar(c, r, Math.PI / 2 + k * half);
  const [r0, r1, r2, r3, r4, r5] = [0.118, 0.082, 0.195, 0.275, 0.365, 0.465];
  for (let k = 0; k < n * 2; k += 2) {
    out.push([at(r0, k), at(r1, k + 1)], [at(r1, k + 1), at(r0, k + 2)]);
    out.push([at(r0, k), at(r2, k + 1)], [at(r0, k), at(r2, k - 1)]);
    out.push([at(r2, k + 1), at(r3, k)], [at(r2, k + 1), at(r3, k + 2)]);
    out.push([at(r3, k), at(r4, k + 1)], [at(r3, k), at(r4, k - 1)]);
    out.push([at(r4, k + 1), at(r5, k)], [at(r4, k + 1), at(r5, k + 2)]);
    out.push([at(r5, k), at(1.4, k)]);
  }
  return out;
}

function archLine(): P[] {
  const { half, sill, spring, rise } = ARCH, steps = 14, top = Math.asin(rise / ARC), right: P[] = [];
  for (let i = 0; i <= steps; i++) { const a = (top * i) / steps; right.push([half - ARC + ARC * Math.cos(a), spring + ARC * Math.sin(a)]); }
  right[steps] = [0, spring + rise];
  return [[-half, sill], [half, sill], ...right, ...right.slice(0, -1).reverse().map(([x, y]): P => [-x, y])];
}

/** Less than zero inside the opening. */
export function archDistance(x: number, y: number) {
  const { half, sill, spring } = ARCH, ax = Math.abs(x);
  return y > spring ? Math.hypot(ax - (half - ARC), y - spring) - ARC : Math.max(ax - half, sill - y);
}

export const area = (p: P[]) => p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0) / 2;

export function center(p: P[]): P {
  let x = 0, y = 0, s = 0;
  p.forEach(([a, b], i) => { const [c, d] = p[(i + 1) % p.length], k = a * d - c * b; x += (a + c) * k; y += (b + d) * k; s += k; });
  return [x / (3 * s), y / (3 * s)];
}

export function inside(p: P[], x: number, y: number) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [a, b] = p[i], [c, d] = p[j];
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit;
  }
  return hit;
}

/** Cuts the lines where they cross, drops what is outside the arch, and walks around every closed face. */
export function cut(lines: Seg[]): { faces: P[][]; bars: Seg[] } {
  const arch = archLine(), all = [...lines.filter(([a, b]) => Math.min(archDistance(...a), archDistance(...b), archDistance((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) < 0.02 || dist(a, b) > 0.4), ...loop(arch)];
  const nodes: P[] = [], places = new Map<string, number>();
  const node = (p: P) => {
    const gx = Math.round(p[0] * 2000), gy = Math.round(p[1] * 2000);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const n = places.get(`${gx + i},${gy + j}`);
      if (n !== undefined && dist(nodes[n], p) < 6e-4) return n;
    }
    places.set(`${gx},${gy}`, nodes.push(p) - 1);
    return nodes.length - 1;
  };
  const links = new Map<number, Set<number>>();
  const link = (a: number, b: number) => { if (a !== b) { links.set(a, (links.get(a) ?? new Set()).add(b)); links.set(b, (links.get(b) ?? new Set()).add(a)); } };
  const bars: Seg[] = [];
  all.forEach(([a, b], i) => {
    const d: P = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(...d), cuts = [0, 1];
    all.forEach(([p, q], j) => {
      if (i === j) return;
      const e: P = [q[0] - p[0], q[1] - p[1]], k = d[0] * e[1] - d[1] * e[0], el = Math.hypot(...e);
      if (Math.abs(k) < 1e-9) return;
      const t = ((p[0] - a[0]) * e[1] - (p[1] - a[1]) * e[0]) / k, s = ((p[0] - a[0]) * d[1] - (p[1] - a[1]) * d[0]) / k;
      if (t > 0 && t < 1 && s > -4e-4 / el && s < 1 + 4e-4 / el) cuts.push(t);
    });
    cuts.sort((x, y) => x - y);
    for (let c = 1; c < cuts.length; c++) {
      const p: P = [a[0] + d[0] * cuts[c - 1], a[1] + d[1] * cuts[c - 1]], q: P = [a[0] + d[0] * cuts[c], a[1] + d[1] * cuts[c]];
      if ((cuts[c] - cuts[c - 1]) * len < 6e-4) continue;
      const rim = i >= all.length - arch.length;
      if (!rim && archDistance((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) > -1e-3) continue;
      const m = node(p), n = node(q);
      if (m !== n && !links.get(m)?.has(n) && !rim) bars.push([nodes[m], nodes[n]]);
      link(m, n);
    }
  });
  const around = new Map([...links].map(([n, to]) => [n, [...to].sort((a, b) => Math.atan2(nodes[a][1] - nodes[n][1], nodes[a][0] - nodes[n][0]) - Math.atan2(nodes[b][1] - nodes[n][1], nodes[b][0] - nodes[n][0]))]));
  const seen = new Set<string>(), faces: P[][] = [];
  for (const [from, to] of around) for (const first of to) {
    let a = from, b = first; const ring: number[] = [];
    while (!seen.has(`${a},${b}`)) {
      seen.add(`${a},${b}`); ring.push(a);
      const turns = around.get(b)!, next = turns[(turns.indexOf(a) - 1 + turns.length) % turns.length];
      a = b; b = next;
    }
    const face = ring.map((n) => nodes[n]);
    if (face.length > 2 && area(face) > 1e-5) faces.push(face);
  }
  return { faces, bars };
}

function corners(p: P[], by: number): P[] {
  return p.map((b, i) => {
    const a = p[(i + p.length - 1) % p.length], c = p[(i + 1) % p.length], l1 = dist(a, b), l2 = dist(b, c);
    const n1: P = [-(b[1] - a[1]) / l1, (b[0] - a[0]) / l1], n2: P = [-(c[1] - b[1]) / l2, (c[0] - b[0]) / l2];
    const k = by / Math.max(1 + n1[0] * n2[0] + n1[1] * n2[1], 0.12);
    return [b[0] + (n1[0] + n2[0]) * k, b[1] + (n1[1] + n2[1]) * k];
  });
}

/** Moves every side inwards. Returns nothing when the shape is too small for that. */
export function inset(p: P[], by: number): P[] | undefined {
  const n = p.length, out = corners(p, by);
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], c = out[i], d = out[(i + 1) % n];
    if ((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1]) <= 0) return undefined;
  }
  return area(out) > 0 ? out : undefined;
}

/** Drops points on a straight line, and closes short sides that would vanish when the shape shrinks by `by`. Gives up when a long side would vanish. */
export function simplify(face: P[], by: number, long = 0.036): P[] | undefined {
  let p = face;
  for (;;) {
    const n = p.length, at = (i: number) => p[(i + n) % n];
    if (n < 3) return undefined;
    const flat = p.findIndex((b, i) => { const a = at(i - 1), c = at(i + 1); return Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) < 1e-3 * dist(a, b) * dist(b, c); });
    if (flat >= 0) { p = p.filter((_, i) => i !== flat); continue; }
    const small = corners(p, by);
    let worst = -1, least = 0.0015;
    for (let i = 0; i < n; i++) {
      const a = at(i), b = at(i + 1), c = small[i], d = small[(i + 1) % n], left = ((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1])) / dist(a, b);
      if (left < least) { least = left; worst = i; }
    }
    if (worst < 0) return p;
    const a = at(worst - 1), b = at(worst), c = at(worst + 1), e = at(worst + 2);
    if (dist(b, c) > long) return undefined;
    const k = (b[0] - a[0]) * (e[1] - c[1]) - (b[1] - a[1]) * (e[0] - c[0]);
    const t = ((c[0] - a[0]) * (e[1] - c[1]) - (c[1] - a[1]) * (e[0] - c[0])) / k;
    const meet: P = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], mid: P = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
    const joined = Number.isFinite(t) && dist(meet, mid) < dist(b, c) * 1.5 ? meet : mid, skip = (worst + 1) % n;
    p = p.map((q, i) => (i === worst ? joined : q)).filter((_, i) => i !== skip);
  }
}

/** Cuts a polygon into triangles, ear by ear. */
export function triangles(p: P[]): [number, number, number][] {
  const left = p.map((_, i) => i), out: [number, number, number][] = [];
  const side = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (left.length > 3) {
    const n = left.length;
    let best = -1, most = -Infinity;
    for (let i = 0; i < n; i++) {
      const [ia, ib, ic] = [left[(i + n - 1) % n], left[i], left[(i + 1) % n]], [a, b, c] = [p[ia], p[ib], p[ic]];
      if (side(a, b, c) <= 1e-10) continue;
      if (left.some((k) => k !== ia && k !== ib && k !== ic && side(a, b, p[k]) >= 0 && side(b, c, p[k]) >= 0 && side(c, a, p[k]) >= 0)) continue;
      const short = -dist(a, c);
      if (short > most) { most = short; best = i; }
    }
    if (best < 0) break;
    out.push([left[(best + n - 1) % n], left[best], left[(best + 1) % n]]);
    left.splice(best, 1);
  }
  out.push([left[0], left[1], left[2]]);
  return out;
}

