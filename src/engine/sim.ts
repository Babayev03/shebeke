import { archDistance, inside } from './pattern.ts';
import { windowX, WINDOWS, type Piece } from './glass.ts';

export const UNIFORM_FLOATS = 16;
export const PIECE_FLOATS = 16;
export const EYE = 2.5; // from the glass to the viewer
const PHONE = 0.4615; // the screen shape everything was drawn for
const LIGHT_UP = 0.7, GO_OUT = 0.45; // seconds until a piece is full or empty

export type Tap = { on: boolean; size: number; x: number; wave: boolean };

interface State { lit: boolean; on: number; from: [number, number]; lift: number; vLift: number; lean: [number, number]; vLean: [number, number]; wait: number; next: boolean; warm: number }

const ease = (k: number, dt: number) => 1 - Math.exp(-k * dt);

/** Everything that moves: which pieces are lit, how they stand, where the sun is and where we look. */
export class Sim {
  time = 0;
  window = 1;
  uniforms = new Float32Array(UNIFORM_FLOATS);
  data: Float32Array;
  onTap?: (t: Tap) => void;
  private state: State[];
  private cam = windowX(1);
  private pull = 0;
  private view = { w: 1, h: 1, zoom: 1, aspect: PHONE };
  private tilt = [0, 0];
  private tiltTo = [0, 0];
  private finger?: [number, number];

  private pieces: Piece[];

  constructor(pieces: Piece[]) {
    this.pieces = pieces;
    this.data = new Float32Array(pieces.length * PIECE_FLOATS);
    this.state = pieces.map((p) => ({ lit: false, on: 0, from: [...p.at], lift: 0, vLift: 0, lean: [0, 0], vLean: [0, 0], wait: -1, next: false, warm: 0 }));
  }

  get wide() { return this.view.aspect > 0.8; }

  /** Goes to a window. On a wide screen all of them are visible, and the camera stays. */
  show(i: number, now = false) {
    this.window = Math.max(0, Math.min(WINDOWS - 1, i));
    this.pull = 0;
    if (now) this.cam = windowX(this.window);
  }
  /** Moves the wall with the finger, as a part of the screen width. */
  slide(by: number) { this.pull = by; }

  /** The way the phone is held, -1..1. */
  tip(x: number, y: number) { this.tiltTo = [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))]; }

  /** From the screen (0..1) to the wall. */
  private place(x: number, y: number): [number, number] {
    const { zoom, aspect } = this.view;
    return [(x * 2 - 1) * aspect * zoom + this.cam, (1 - y * 2) * zoom];
  }

  private at(x: number, y: number) {
    const [px, py] = this.place(x, y);
    for (let i = 0; i < WINDOWS; i++) if (archDistance(px - windowX(i), py) < 0.02) {
      let best = -1, least = Infinity;
      this.pieces.forEach((p, k) => {
        if (p.window !== i) return;
        const d = inside(p.shape, px, py) ? -1 : Math.hypot(p.at[0] - px, p.at[1] - py) - p.reach * 0.7;
        if (d < least) { least = d; best = k; }
      });
      return { piece: best, px, py };
    }
    return undefined;
  }

  tap(x: number, y: number) {
    const hit = this.at(x, y);
    if (!hit) return false;
    this.turn(hit.piece, !this.state[hit.piece].lit, [hit.px, hit.py]);
    return true;
  }

  private turn(k: number, lit: boolean, from: [number, number], wave = false) {
    const s = this.state[k], p = this.pieces[k];
    if (s.lit === lit) return;
    s.lit = lit;
    if (lit) { s.from = from; s.vLift += 2.2; } else s.vLift -= 1.6;
    // The piece gives way where it is touched, and the ones around it feel it.
    s.vLean[0] += ((from[0] - p.at[0]) / p.reach) * 4; s.vLean[1] += ((from[1] - p.at[1]) / p.reach) * 4;
    if (!wave) this.pieces.forEach((q, i) => {
      const dx = q.at[0] - p.at[0], dy = q.at[1] - p.at[1], d = Math.hypot(dx, dy);
      if (i === k || q.window !== p.window || d > 0.24) return;
      const push = (1 - d / 0.24) * (lit ? 1 : -0.6);
      this.state[i].vLean[0] -= (dx / d) * push * 2.4; this.state[i].vLean[1] -= (dy / d) * push * 2.4; this.state[i].vLift -= push * 0.5;
    });
    this.onTap?.({ on: lit, size: p.reach, x: p.at[0] - this.cam, wave });
  }

  /** A finger that rests on the glass or moves over it. */
  lean(x: number, y: number) { this.finger = this.place(x, y); }
  release() { this.finger = undefined; }

  allLit(window = this.window) { return this.pieces.every((p, k) => (!this.wide && p.window !== window) || this.state[k].lit || this.state[k].next); }

  /** Lights the piece in the middle of the window, unless somebody was faster. */
  greet() {
    if (this.state.some((s) => s.lit)) return;
    const x = windowX(this.wide ? 1 : this.window);
    let best = 0;
    this.pieces.forEach((p, k) => { if (Math.hypot(p.at[0] - x, p.at[1] - 0.2) < Math.hypot(this.pieces[best].at[0] - x, this.pieces[best].at[1] - 0.2)) best = k; });
    this.turn(best, true, [...this.pieces[best].at]);
  }

  /** Light runs through the window from its middle, or leaves it. */
  wave(lit: boolean) {
    const cx = this.wide ? 0 : windowX(this.window);
    this.pieces.forEach((p, k) => {
      if (!this.wide && p.window !== this.window) return;
      this.state[k].wait = Math.hypot(p.at[0] - cx, p.at[1] - 0.2) * (this.wide ? 1.4 : 2.6) + 0.02;
      this.state[k].next = lit;
    });
  }

  step(dt: number, aspect: number) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    // A wide screen shows the whole wall; a very wide or narrow one steps back or stays close.
    const zoom = aspect > 0.8 ? Math.max(1, 1.42 / aspect) : Math.max(1, PHONE / aspect);
    this.view = { ...this.view, zoom, aspect };
    const to = this.wide ? 0 : windowX(this.window) - this.pull * aspect * zoom * 2;
    this.cam += (to - this.cam) * ease(this.pull ? 30 : 7, dt);
    for (const i of [0, 1]) this.tilt[i] += (this.tiltTo[i] - this.tilt[i]) * ease(7, dt);

    const steps = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / steps;
    this.pieces.forEach((p, k) => {
      const s = this.state[k];
      if (s.wait >= 0 && (s.wait -= dt) < 0) { this.turn(k, s.next, [p.at[0], p.at[1]], true); s.next = false; }
      s.on = s.lit ? Math.min(1, s.on + dt / LIGHT_UP) : Math.max(0, s.on - dt / GO_OUT);
      let lx = 0, ly = 0, down = 0;
      if (this.finger) {
        const dx = this.finger[0] - p.at[0], dy = this.finger[1] - p.at[1], d = Math.hypot(dx, dy), near = Math.exp(-(d * d) / 0.022);
        const side = d / (d + 0.05);
        lx = (dx / (d + 1e-4)) * side * near; ly = (dy / (d + 1e-4)) * side * near; down = near;
      }
      // A finger that slides over the glass leaves a short trail of light.
      s.warm += (down * down - s.warm) * ease(down * down > s.warm ? 16 : 2.4, dt);
      for (let i = 0; i < steps; i++) {
        s.vLift += ((((s.lit ? 1 : 0) - down * 0.55) - s.lift) * 210 - s.vLift * 15) * h; s.lift += s.vLift * h;
        s.vLean[0] += ((lx - s.lean[0]) * 170 - s.vLean[0] * 13) * h; s.lean[0] += s.vLean[0] * h;
        s.vLean[1] += ((ly - s.lean[1]) * 170 - s.vLean[1] * 13) * h; s.lean[1] += s.vLean[1] * h;
      }
      this.data.set([p.at[0], p.at[1], p.reach, s.lit ? s.on : -s.on, ...s.from, s.lift * 0.034 + 0.012, k * 0.618, s.lean[0] * 0.3 + this.tilt[0] * 0.045 + Math.sin(k * 7.3) * 0.016, s.lean[1] * 0.3 - this.tilt[1] * 0.045 + Math.sin(k * 4.7) * 0.016, p.edges, p.shape.length, ...p.color, s.warm * 0.3], k * PIECE_FLOATS);
    });

    const drift = Math.sin(this.time * 0.11) * 0.16;
    this.uniforms.set([
      0, 0, aspect, this.time,
      this.cam + this.tilt[0] * 0.16, 0.24 - this.tilt[1] * 0.1, EYE, zoom,
      this.cam, this.tilt[0], this.tilt[1], 0,
      drift + this.tilt[0] * 0.55, 1.12 + this.tilt[1] * 0.22, 0, 0,
    ]);
  }
}
