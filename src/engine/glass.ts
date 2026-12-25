import { ARCH, archDistance, area, center, cut, eightStars, inset, simplify, sixStars, sun, triangles, type P, type Seg } from './pattern.ts';

export const WINDOWS = 3;
export const PITCH = 0.96; // from the middle of one window to the middle of the next
export const windowX = (i: number) => (i - 1) * PITCH;
export const THICK = 0.05;
export const VERTEX_FLOATS = 10; // place 3, normal 3, rim, piece (-1 for wood), wood grain 2

const LEAD = 0.0076; // half of the gap between two pieces
const BEVEL = 0.021;

type RGB = [number, number, number];
/** What stays of white light after it went straight through the glass. */
const RUBY: RGB = [0.62, 0.006, 0.012], COBALT: RGB = [0.006, 0.036, 0.52], AMBER: RGB = [0.95, 0.3, 0.012], EMERALD: RGB = [0.012, 0.27, 0.055];
const TURQUOISE: RGB = [0.012, 0.3, 0.34], VIOLET: RGB = [0.17, 0.012, 0.34], HONEY: RGB = [1, 0.62, 0.2];

export interface Piece { window: number; shape: P[]; at: P; reach: number; color: RGB; edges: number }

const near = (v: number, step: number) => Math.abs(v - Math.round(v / step) * step);
const odd = (n: number) => Math.abs(Math.round(n)) % 2 === 1;

const PATTERNS: { lines: () => Seg[]; color: (at: P) => RGB }[] = [
  {
    lines: sixStars,
    color: ([x, y]) => {
      const a = (ARCH.half * 2) / 3, high = (a * Math.sqrt(3)) / 2, row = Math.round((y - ARCH.sill) / high);
      const shift = odd(row) ? 0 : a / 2, off = near(x - shift, a), up = y - ARCH.sill - row * high;
      if (Math.hypot(off, up) < 0.085) return row % 3 === 1 ? AMBER : RUBY;
      return Math.floor((y - ARCH.sill) / high) % 2 === (up > 0 ? 0 : 1) ? COBALT : near(x, a) < 0.02 && row < 3 ? VIOLET : TURQUOISE;
    },
  },
  {
    lines: eightStars,
    color: ([x, y]) => {
      const a = ARCH.half / 2, i = Math.round(x / a), j = Math.round((y - 0.1) / a);
      if (Math.hypot(x - i * a, y - 0.1 - j * a) < 0.06) return odd(i + j) ? COBALT : i === 0 ? VIOLET : RUBY;
      return odd(Math.floor(Math.abs(x) / a) + Math.floor((y - 0.1) / a)) ? AMBER : TURQUOISE;
    },
  },
  {
    lines: sun,
    color: ([x, y]) => {
      const r = Math.hypot(x, y - 0.2), k = Math.round((Math.atan2(x, y - 0.2) * 12) / Math.PI);
      if (r < 0.03) return HONEY;
      if (r < 0.16) return RUBY;
      if (r < 0.225) return AMBER;
      if (r < 0.31) return odd((k - 1) / 2) ? COBALT : TURQUOISE;
      if (r < 0.4) return EMERALD;
      return odd((k - 1) / 2) ? VIOLET : COBALT;
    },
  },
];

/** Is there room for the whole slope? */
const slopes = (p: P[], by: number) => [0.07, 0.3, 0.64, 0.8, 1].every((k) => inset(p, by * k));

/** No two pieces come from the same sheet: some are darker, some lean to a neighbouring colour. */
function ownTint(c: RGB, i: number): RGB {
  const r = (k: number) => { const x = Math.sin(i * 12.99 + k * 78.2) * 43758.5; return x - Math.floor(x) - 0.5; };
  const deep = 1 + r(1) * 0.4;
  return c.map((v, k) => Math.min(1, v ** deep * (1 + r(k + 2) * 0.35))) as RGB;
}

export interface Mesh { vertices: Float32Array; indices: Uint32Array; edges: Float32Array; pieces: Piece[] }

export function buildWindows(): Mesh {
  const v: number[] = [], t: number[] = [], edges: number[] = [], pieces: Piece[] = [];
  const put = (x: number, y: number, z: number, n: [number, number, number], rim: number, id: number, u = 0, w = 0) => v.push(x, y, z, ...n, rim, id, u, w) / VERTEX_FLOATS - 1;

  PATTERNS.forEach(({ lines, color }, window) => {
    const { faces, bars } = cut(lines()), wx = windowX(window);
    for (const face of faces) {
      let shape: P[] | undefined, bevel = 0;
      for (const [slope, long] of [[1], [0.75], [0.5], [0.35], [0.2], [0.5, 0.1], [0.2, 0.1]]) {
        const s = simplify(face, LEAD + BEVEL * slope, long), small = s && inset(s, LEAD);
        if (small && slopes(small, BEVEL * slope)) { shape = small; bevel = BEVEL * slope; break; }
      }
      if (!shape || area(shape) < 1.5e-4) continue;
      const tint = ownTint(color(center(face)), pieces.length);
      shape = shape.map(([x, y]): P => [x + wx, y]);
      const id = pieces.length, at = center(shape);
      pieces.push({ window, shape, at, reach: Math.max(...shape.map(([x, y]) => Math.hypot(x - at[0], y - at[1]))), color: tint, edges: edges.length / 2 });
      edges.push(...shape.flat());
      
      // From the wall of the piece, over the slope, to the flat front. [how far in, how far down, how much the normal points forward]
      const rings = ([[0, THICK, 0], [0, 0.62, 0.1], [0.07, 0.46, 0.45], [0.3, 0.26, 0.72], [0.64, 0.08, 0.92], [1, 0, 1]] as const).map(([into, down, front], i) => ({
        line: into ? inset(shape!, bevel * into)! : shape!, z: i ? -down * bevel : -THICK, front, rim: into,
      }));
      shape.forEach((a, i) => {
        const j = (i + 1) % shape!.length, b = shape![j], len = Math.hypot(b[0] - a[0], b[1] - a[1]), out: P = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
        const pairs = rings.map(({ line, z, front, rim }) => {
          const s = Math.sqrt(1 - front * front), n: [number, number, number] = [out[0] * s, out[1] * s, front];
          return [put(...line[i], z, n, rim, id), put(...line[j], z, n, rim, id)];
        });
        for (let r = 1; r < pairs.length; r++) { const [p, q] = pairs[r - 1], [m, n] = pairs[r]; t.push(p, q, n, p, n, m); }
      });
      const top = rings[rings.length - 1].line, first = v.length / VERTEX_FLOATS;
      top.forEach((p) => put(...p, 0, [0, 0, 1], 1, id));
      triangles(top).forEach((k) => t.push(...k.map((i) => first + i)));
    }

    bars.forEach(([a, b], k) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), d: P = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], w = LEAD * 1.1;
      // Bars overlap a little where they meet, but stop before the frame.
      const past = (p: P) => (archDistance(...p) > -0.002 ? -0.004 : w * 0.5), ea = past(a), eb = past(b);
      const from: P = [a[0] - d[0] * ea + wx, a[1] - d[1] * ea], to: P = [b[0] + d[0] * eb + wx, b[1] + d[1] * eb];
      const profile: [number, number, number][] = [[-1, -0.03, -1], [-1, -0.002, -0.9], [-0.62, 0.006, -0.5], [0, 0.0085, 0], [0.62, 0.006, 0.5], [1, -0.002, 0.9], [1, -0.03, 1]];
      const rows = profile.map(([side, z, lean]) => {
        const n: [number, number, number] = [-d[1] * lean, d[0] * lean, Math.sqrt(1 - lean * lean)];
        return [from, to].map(([x, y], e) => put(x - d[1] * side * w, y + d[0] * side * w, z, n, side, -1, e * len + k * 0.37, side + k * 3.1));
      });
      for (let r = 1; r < rows.length; r++) { const [p, q] = rows[r - 1], [m, n] = rows[r]; t.push(p, q, n, p, n, m); }
    });
  });
  return { vertices: new Float32Array(v), indices: new Uint32Array(t), edges: new Float32Array(edges), pieces };
}
