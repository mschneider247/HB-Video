// ----------------------------------------------------------------
// A 2D camera for the rig scenes: slow push-ins, pans across a crowd and
// punch zooms on a beat, so a shot never sits dead still.
//
// The camera looks at a focus point in "world" (unzoomed frame) coords at
// a zoom; it never shows past the world's edges, so a zoomed shot near the
// frame edge slides instead of revealing black. Napi drawing (backdrops,
// slabs, world-anchored labels) goes through `apply`; the rig layer takes
// `pt` / `len` instead, so CanvasKit draws the monsters at full sharpness
// rather than scaling an already-rasterized layer.
// ----------------------------------------------------------------
import { SKRSContext2D, easeInOutCubic, easeOutExpo, easeInCubic, clamp01 } from "../utils/canvasKit";

export interface CamKey {
  /** Seconds. */
  t: number;
  /** World point at frame center (defaults to the frame's middle). */
  x?: number;
  y?: number;
  zoom: number;
  /** How the move INTO this key eases: "inOut" (default) for drifts and pans, "out" for snappy
   *  push-ins, "in" for a dive that speeds up into a cut. */
  ease?: "inOut" | "out" | "in";
}

export interface CamPunch {
  t: number;
  /** Extra zoom at the peak (0.08 = 8%). */
  amount: number;
  /** Seconds from peak back to rest. */
  dur?: number;
}

export interface CamState { x: number; y: number; zoom: number }

export class Camera {
  private keys: Required<Omit<CamKey, "ease">>[] & { ease?: string }[];
  private punches: CamPunch[] = [];

  constructor(readonly W: number, readonly H: number, keys: CamKey[] = [{ t: 0, zoom: 1 }]) {
    this.keys = [...keys].sort((a, b) => a.t - b.t).map(k => ({ t: k.t, x: k.x ?? W / 2, y: k.y ?? H / 2, zoom: k.zoom, ease: k.ease })) as any;
  }

  /** Adds a key (kept sorted). */
  key(k: CamKey): this {
    this.keys.push({ t: k.t, x: k.x ?? this.W / 2, y: k.y ?? this.H / 2, zoom: k.zoom, ease: k.ease } as any);
    this.keys.sort((a, b) => a.t - b.t);
    return this;
  }

  /** A quick zoom kick on a beat (a landing, a crit, a level-up). */
  punch(t: number, amount = 0.07, dur = 0.45): this {
    this.punches.push({ t, amount, dur });
    return this;
  }

  /** The biggest zoom this camera reaches (for sizing the rig layer). */
  get maxZoom(): number {
    return Math.max(...this.keys.map(k => k.zoom)) * (1 + Math.max(0, ...this.punches.map(p => p.amount)));
  }

  at(t: number): CamState {
    const ks = this.keys;
    let x: number, y: number, zoom: number;
    if (t <= ks[0].t) ({ x, y, zoom } = ks[0]);
    else if (t >= ks[ks.length - 1].t) ({ x, y, zoom } = ks[ks.length - 1]);
    else {
      let i = 0;
      while (ks[i + 1].t < t) i++;
      const a = ks[i], b = ks[i + 1];
      const u = (t - a.t) / Math.max(1e-6, b.t - a.t);
      const ease = (b as any).ease;
      const e = ease === "out" ? easeOutExpo(u) : ease === "in" ? easeInCubic(u) : easeInOutCubic(u);
      x = a.x + (b.x - a.x) * e;
      y = a.y + (b.y - a.y) * e;
      // Zoom eases in log space so a 1→2 push feels even all the way.
      zoom = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * e);
    }
    for (const p of this.punches) {
      const d = t - p.t;
      if (d < -0.06 || d > (p.dur ?? 0.45)) continue;
      const k = d < 0 ? 1 - Math.abs(d) / 0.06 : 1 - easeOutExpo(d / (p.dur ?? 0.45));
      zoom *= 1 + p.amount * clamp01(k);
    }
    // Never show past the world's edges.
    const hw = this.W / (2 * zoom), hh = this.H / (2 * zoom);
    if (zoom >= 1) {
      x = Math.max(hw, Math.min(this.W - hw, x));
      y = Math.max(hh, Math.min(this.H - hh, y));
    }
    return { x, y, zoom };
  }

  /** Applies the camera to napi drawing (pair with save/restore). */
  apply(ctx: SKRSContext2D, s: CamState): void {
    ctx.translate(this.W / 2, this.H / 2);
    ctx.scale(s.zoom, s.zoom);
    ctx.translate(-s.x, -s.y);
  }

  /** World point → frame point. */
  pt(s: CamState, x: number, y: number): [number, number] {
    return [(x - s.x) * s.zoom + this.W / 2, (y - s.y) * s.zoom + this.H / 2];
  }

  len(s: CamState, w: number): number {
    return w * s.zoom;
  }
}

/** A still camera (zoom 1, no moves): what a scene uses when it has no shots planned. */
export const stillCamera = (W: number, H: number) => new Camera(W, H, [{ t: 0, zoom: 1 }]);
