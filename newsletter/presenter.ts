// ----------------------------------------------------------------
// 🥼 The lab assistant as the Lab Report's host. In the shorts she pops in
// for one line; here she presents the whole issue, so she stays on screen:
// slides in once, breathes, bounces a little while she talks, and her
// lines pop up one after another in the comic bubble (utils/labAssistant).
//
// Two placements per aspect:
//   host    big, in the left column (16:9) or the bottom-left corner (1:1),
//           her bubble above her head; the section's content sits right of
//           (or above) her.
//   corner  smaller, for stages that need the width (the rig scenes).
// In winter she wears a Santa hat.
// ----------------------------------------------------------------
import { SKRSContext2D, Image, clamp01, easeOutBack, easeInCubic } from "../utils/canvasKit";
import { loadAssistant, drawAssistant, drawBubble } from "../utils/labAssistant";
import { sfx, cues, AudioCue } from "../showcase/sfx";

export interface Line { text: string; at: number; end: number }

export type PresenterMode = "host" | "corner";

export interface PresenterLayout {
  cx: number; feet: number; figH: number;
  bubble: { x: number; y: number; w: number; h: number };
  /** The frame left free for the section's content (x, y, w, h). */
  content: [number, number, number, number];
}

export function presenterLayout(W: number, H: number, mode: PresenterMode = "host"): PresenterLayout {
  const wide = W / H > 1.3;
  if (wide) {
    if (mode === "corner") {
      return { cx: W * 0.085, feet: H * 0.99, figH: H * 0.42, bubble: { x: W * 0.15, y: H * 0.4, w: W * 0.25, h: H * 0.15 }, content: [W * 0.2, 0, W * 0.8, H] };
    }
    return { cx: W * 0.125, feet: H * 0.985, figH: H * 0.58, bubble: { x: W * 0.16, y: H * 0.25, w: W * 0.27, h: H * 0.18 }, content: [W * 0.31, 0, W * 0.69, H] };
  }
  if (mode === "corner") {
    return { cx: W * 0.1, feet: H * 0.995, figH: H * 0.27, bubble: { x: W * 0.52, y: H * 0.86, w: W * 0.6, h: H * 0.12 }, content: [0, 0, W, H * 0.76] };
  }
  return { cx: W * 0.13, feet: H * 0.99, figH: H * 0.36, bubble: { x: W * 0.6, y: H * 0.84, w: W * 0.62, h: H * 0.14 }, content: [0, 0, W, H * 0.7] };
}

/** How long a line stays up: about three words a second, with a floor and a ceiling. */
export function lineSeconds(text: string): number {
  const words = text.trim().split(/\s+/).length;
  return Math.max(1.5, Math.min(3.0, 0.75 + words * 0.27));
}

/** Lays lines end to end from `start` (with `gap` between them). */
export function timeLines(texts: string[] | undefined, start: number, gap = 0.2): Line[] {
  const out: Line[] = [];
  let t = start;
  for (const text of texts ?? []) {
    const d = lineSeconds(text);
    out.push({ text, at: t, end: t + d });
    t += d + gap;
  }
  return out;
}

/** Lines pinned to given start times (each runs its own length, cut short by the next). */
export function linesAt(texts: string[] | undefined, starts: number[]): Line[] {
  const list = (texts ?? []).slice(0, starts.length);
  return list.map((text, i) => {
    const at = starts[i];
    const next = starts[i + 1] ?? Infinity;
    return { text, at, end: Math.min(at + lineSeconds(text), next - 0.15) };
  });
}

export const linesEnd = (lines: Line[]) => (lines.length ? lines[lines.length - 1].end : 0);

export interface PresenterOpts {
  W: number; H: number;
  mode?: PresenterMode;
  lines: Line[];
  /** Seconds she slides in at (default 0; negative = already standing). */
  enterAt?: number;
  /** Seconds she slides out at (default: never). */
  exitAt?: number;
  hat?: boolean;
  seed?: number;
}

export class Presenter {
  readonly layout: PresenterLayout;
  private constructor(private art: Image, private o: PresenterOpts) {
    this.layout = presenterLayout(o.W, o.H, o.mode);
  }

  static async create(o: PresenterOpts): Promise<Presenter> {
    return new Presenter(await loadAssistant(), o);
  }

  /** Her bubble pops: the app's assistant chirp on the first line, softer after. */
  audio(): AudioCue[] {
    return cues(...this.o.lines.map((l, i) => sfx("labAssistant", l.at, { gain: i === 0 ? 0.8 : 0.45 })));
  }

  /** `t` is the segment's time; `T` the video's (for the idle sway, so it doesn't jump at cuts). */
  draw(ctx: SKRSContext2D, t: number, T: number): void {
    const { W, H } = this.o;
    const L = this.layout;
    const enterAt = this.o.enterAt ?? 0;
    const enter = enterAt < 0 ? 1 : easeOutBack((t - enterAt) / 0.38);
    const exit = this.o.exitAt != null ? easeInCubic((t - this.o.exitAt) / 0.3) : 0;
    if (enter <= 0 || exit >= 1) return;

    const talking = this.o.lines.find(l => t >= l.at && t <= l.end);
    const bob = Math.sin(T * 1.7) * L.figH * 0.006 + (talking ? Math.abs(Math.sin((t - talking.at) * 9)) * L.figH * 0.008 : 0);
    const slide = (1 - enter) * L.figH * 1.1 + exit * L.figH * 1.2;
    const feet = L.feet + slide - bob;
    const lean = Math.sin(T * 0.8) * 0.8 + (talking ? 1.2 : 0);

    ctx.save();
    ctx.translate(L.cx, feet);
    ctx.rotate((lean * Math.PI) / 180);
    ctx.translate(-L.cx, -feet);
    const head = drawAssistant(ctx, this.art, L.cx, feet, L.figH, false);
    if (this.o.hat) drawSantaHat(ctx, this.art, L.cx, feet, L.figH);
    ctx.restore();

    // The bubble for the line she's on.
    for (const [i, l] of this.o.lines.entries()) {
      if (t < l.at || t > l.end + 0.2) continue;
      const pop = easeOutBack((t - l.at) / 0.26);
      const out = clamp01((t - l.end) / 0.18);
      const s = Math.max(0, pop) * (1 - out);
      if (s <= 0.01) continue;
      const b = L.bubble;
      const dx = head[0] - b.x, dy = head[1] - b.y, dist = Math.hypot(dx, dy) || 1;
      const gap = Math.min(dist * 0.3, H * 0.035);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(s, s);
      ctx.translate(-b.x, -b.y);
      ctx.globalAlpha = clamp01(s * 2);
      drawBubble(ctx, {
        bx: b.x, by: b.y, bw: b.w, bh: b.h,
        tail: [head[0] - (dx / dist) * gap, head[1] - (dy / dist) * gap],
        text: l.text, seed: (this.o.seed ?? 5) + i * 7, line: Math.max(3, Math.min(W, H) * 0.006), tilt: i % 2 ? -2 : 2,
      });
      ctx.restore();
    }
  }
}

/** A Santa hat in the bubbles' paper-and-ink style, sat on her hair, its tip flopping back. */
function drawSantaHat(ctx: SKRSContext2D, art: Image, cx: number, feet: number, h: number): void {
  const w = (art.width * h) / art.height;
  const top = feet - h;
  // Her head sits at the top of the art, a little left of centre (drawAssistant's head point: 40% across).
  const hx = cx - w / 2 + 0.43 * w;
  const hy = top + h * 0.03;
  const s = h * 0.085;
  const ink = Math.max(2, h * 0.006);
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate((-12 * Math.PI) / 180);
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgb(18,16,14)";
  ctx.lineWidth = ink;
  // The red cone, its tip bent back and down.
  ctx.fillStyle = "#D7262E";
  ctx.beginPath();
  ctx.moveTo(-s * 0.95, 0);
  ctx.quadraticCurveTo(-s * 0.6, -s * 1.25, s * 0.25, -s * 1.35);
  ctx.quadraticCurveTo(s * 1.05, -s * 1.3, s * 1.35, -s * 0.55);
  ctx.quadraticCurveTo(s * 0.9, -s * 0.7, s * 0.75, -s * 0.35);
  ctx.quadraticCurveTo(s * 0.85, -s * 0.15, s * 0.95, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // A darker fold.
  ctx.fillStyle = "rgba(90,8,14,0.35)";
  ctx.beginPath();
  ctx.moveTo(s * 0.1, -s * 0.1);
  ctx.quadraticCurveTo(s * 0.35, -s * 0.8, s * 0.95, -s * 0.95);
  ctx.quadraticCurveTo(s * 0.55, -s * 0.55, s * 0.55, -s * 0.05);
  ctx.closePath();
  ctx.fill();
  // The fur band.
  ctx.fillStyle = "rgb(240,238,232)";
  ctx.beginPath();
  ctx.roundRect(-s * 1.1, -s * 0.22, s * 2.2, s * 0.46, s * 0.23);
  ctx.fill();
  ctx.stroke();
  // The pompom.
  ctx.beginPath();
  ctx.arc(s * 1.38, -s * 0.5, s * 0.27, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
