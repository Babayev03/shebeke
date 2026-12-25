/** Line icons made of the same parts, so any icon can turn into any other: one closed body and eight strokes. */

type P = [number, number];
export interface Icon { body: P[]; strokes: [P, P, number][] } // from, to, visibility

const N = 64;
const C = 29; // centre of the 58 x 58 button
const polar = (a: number, r: number, cx = 0, cy = 0): P => [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
const arc = (from: number, to: number, r: number, cx = 0, cy = 0, n = 40): P[] => Array.from({ length: n + 1 }, (_, i) => polar(from + ((to - from) * i) / n, r, cx, cy));

/** N points at equal distances along a closed line, clockwise from its first point. */
function even(line: P[]): P[] {
  const pts = [...line, line[0]], at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  let k = 1;
  return Array.from({ length: N }, (_, i) => {
    const d = (at[at.length - 1] * i) / N;
    while (at[k] < d) k++;
    const f = (d - at[k - 1]) / (at[k] - at[k - 1] || 1), a = pts[k - 1], b = pts[k];
    return [C + a[0] + (b[0] - a[0]) * f, C + a[1] + (b[1] - a[1]) * f];
  });
}

const T = Math.PI * 2;
const strokes = (make: (i: number) => [P, P, number]): Icon['strokes'] => Array.from({ length: 8 }, (_, i) => {
  const [a, b, v] = make(i);
  return [[C + a[0], C + a[1]], [C + b[0], C + b[1]], v];
});
const hidden = (r: number) => strokes((i) => [polar((i / 8) * T, r), polar((i / 8) * T, r), 0]);

const sun: Icon = { body: even(arc(0, T, 5)), strokes: strokes((i) => [polar((i / 8) * T, 8.6), polar((i / 8) * T, 11.4), 1]) };

const drop: Icon = {
  body: even([
    ...Array.from({ length: 24 }, (_, i): P => { const t = i / 24; return [6.4 * Math.sin((t * Math.PI) / 2) ** 1.25, -10 + 13 * t]; }),
    ...arc(T / 4, (T * 3) / 4, 6.4, 0, 3),
    ...Array.from({ length: 24 }, (_, i): P => { const t = 1 - (i + 1) / 24; return [-6.4 * Math.sin((t * Math.PI) / 2) ** 1.25, -10 + 13 * t]; }).slice(0, -1),
  ]),
  strokes: hidden(4),
};

// Two circles through the same two points: the outer edge clockwise, then the inner edge back.
const moon: Icon = (() => {
  const R = 9, r = 7.4, half = 7, out = Math.sqrt(R * R - half * half), inn = Math.sqrt(r * r - half * half), a = Math.asin(half / R), b = Math.asin(half / r);
  const outer = arc(T / 4 - (Math.PI - a), T / 4 + (Math.PI - a), R, out, 0), inner = arc(T / 4 + b, T / 4 - b, r, -inn, 0);
  const tilt = -0.5, x0 = -4.6;
  return { body: even([...outer, ...inner.slice(1, -1)].map(([x, y]): P => [(x + x0) * Math.cos(tilt) - y * Math.sin(tilt), (x + x0) * Math.sin(tilt) + y * Math.cos(tilt)])), strokes: hidden(3) };
})();

const dawn: Icon = {
  body: even([...arc(0, T / 4, 5.4, 0, 4), ...arc((T * 3) / 4, T, 5.4, 0, 4).slice(0, -1)]),
  strokes: strokes((i) => {
    if (i === 4) return [[-11, 8], [11, 8], 1];
    if (i === 3 || i === 5) return [[i === 3 ? 8 : -8, 8], [i === 3 ? 8 : -8, 8], 0];
    const a = (i > 4 ? i - 8 : i) * (T / 8) * 0.93;
    return [polar(a, 8.8, 0, 4), polar(a, 11.6, 0, 4), 1];
  }),
};

/** In the order of the pages: each button shows the light that comes next. */
export const NEXT_ICONS: Icon[] = [sun, drop, moon, dawn];

function mix(a: P, b: P, k: number): P {
  'worklet';
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

export function between(a: Icon, b: Icon, k: number): Icon {
  'worklet';
  return {
    body: a.body.map((p, i) => mix(p, b.body[i], k)),
    strokes: a.strokes.map(([p, q, v], i) => [mix(p, b.strokes[i][0], k), mix(q, b.strokes[i][1], k), v + (b.strokes[i][2] - v) * k]),
  };
}

export function outline(i: Icon) {
  'worklet';
  return `M${i.body.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
}
