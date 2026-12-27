// ----------------------------------------------------------------
// Shared pieces for the 6.2 rig scenes (Move Library, Battle Tape, Squad
// Dance, Limb Lab, D20 Roll): placing a rigged monster on a ground line,
// the pre-rendered lab backdrop, a floor spotlight, the move-name card, the
// reveal banner and the CTA end beat.
// ----------------------------------------------------------------
import { createCanvas, Canvas } from "@napi-rs/canvas";
import { SKRSContext2D, loadImageCached, drawLabBackdrop, drawPopText, clamp01, easeOutBack, registerFonts, FONT_BANGERS } from "../utils/canvasKit";
import { LAB_BACKDROP, LabStyle, skinAccent } from "../d20/render";
import type { SkiaRuntime } from "../rig/appRig";
import { END_CARD_HOOK, END_CARD_TAG } from "../constants";

/** Where every rig's feet meet the ground in its 600×800 art box (rigGeometry groundY). */
export function groundY(rt: SkiaRuntime, monsterId: string): number {
  const { rig } = rt;
  const g = rig.geometry.rigGeometry(rig.rigs.getRigData(monsterId), rig.rigs.getRigSkeleton(monsterId));
  return g?.groundY ?? 612;
}

/** Top of a monster's art box so its feet stand on `feetY` at `width` px wide. */
export function boxTop(feetY: number, width: number, ground = 612): number {
  return feetY - ground * (width / 600);
}

/** Rig layer scale for a scene whose biggest monster is `heroWidth` px wide:
 *  the art is 600px wide, so rendering it larger than that buys nothing. */
export function rigScaleFor(heroWidth: number): number {
  return Math.min(1, 640 / Math.max(1, heroWidth));
}

/** The lab backdrop, rendered once (its brightness filter is too slow to run per frame).
 *  `supersample` > 1 renders it larger so a zooming camera keeps it crisp;
 *  draw it with drawImage(c, 0, 0, W, H). */
export async function labBackdrop(lab: LabStyle, W: number, H: number, brightness = 2.1, supersample = 1): Promise<Canvas> {
  const img = await loadImageCached(LAB_BACKDROP[lab]);
  const c = createCanvas(Math.round(W * supersample), Math.round(H * supersample));
  drawLabBackdrop(c.getContext("2d"), img, 0, 0, c.width, c.height, brightness);
  return c;
}

/** A soft pool of light on the floor under a monster. */
export function drawFloorLight(ctx: SKRSContext2D, cx: number, feetY: number, width: number, lab: LabStyle, strength = 1): void {
  ctx.save();
  ctx.translate(cx, feetY);
  ctx.scale(1, 0.22);
  const r = width * 0.62;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, skinAccent(lab, 0.28 * strength));
  g.addColorStop(0.6, skinAccent(lab, 0.1 * strength));
  g.addColorStop(1, skinAccent(lab, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Move-name card: a small kicker ("MOVE 3 / 48") over a big title, slapped on
 *  at a slight tilt. `t` is seconds since it appeared; `life` how long it stays. */
export function drawMoveCard(ctx: SKRSContext2D, o: {
  x: number; y: number; maxW: number; kicker: string; title: string; accent: string; t: number; life: number; unit: number; tilt?: number;
}): void {
  if (o.t < 0 || o.t > o.life) return;
  registerFonts();
  const out = clamp01((o.life - o.t) / 0.18);
  const pop = Math.max(0.01, easeOutBack(clamp01(o.t / 0.28)));
  const k = o.unit / 1080;
  const titleSize = 118 * k, kickSize = o.kicker.trim() ? 40 * k : 0;
  ctx.save();
  ctx.globalAlpha = out;
  ctx.translate(o.x, o.y);
  ctx.rotate(((o.tilt ?? -3) * Math.PI) / 180);
  ctx.scale(pop, pop);
  ctx.font = `${titleSize}px "${FONT_BANGERS}"`;
  const tw = Math.min(o.maxW, ctx.measureText(o.title).width);
  const w = tw + 90 * k, h = titleSize * 1.05 + kickSize + (kickSize ? 54 : 34) * k;
  ctx.fillStyle = "rgba(10,8,14,0.82)";
  ctx.strokeStyle = o.accent;
  ctx.lineWidth = 7 * k;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 28 * k);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = out;
  ctx.translate(o.x, o.y);
  ctx.rotate(((o.tilt ?? -3) * Math.PI) / 180);
  ctx.scale(pop, pop);
  drawPopText(ctx, o.kicker, { x: 0, y: -h / 2 + 22 * k + kickSize / 2, size: kickSize, maxW: o.maxW, appear: 1, color: o.accent });
  drawPopText(ctx, o.title, { x: 0, y: kickSize ? kickSize / 2 + 8 * k : 4 * k, size: titleSize, maxW: o.maxW, appear: 1, color: "#FFFFFF" });
  ctx.restore();
}

/** Headline + subtext block at the top of the frame. */
export function drawHeader(ctx: SKRSContext2D, W: number, H: number, t: number, headline?: string, subtext?: string, x = W / 2): void {
  const unit = Math.min(W, H);
  const portrait = W / H < 0.8;
  drawPopText(ctx, headline ?? "", { x, y: portrait ? H * 0.068 : H * 0.1, size: unit * 0.105, maxW: portrait ? W * 0.9 : W * 0.48, appear: (t - 0.1) / 0.3, tilt: -2 });
  drawPopText(ctx, subtext ?? "", { x, y: portrait ? H * 0.125 : H * 0.19, size: unit * 0.052, maxW: portrait ? W * 0.86 : W * 0.46, appear: (t - 0.35) / 0.3, color: "#FFFFFF" });
}

/** A quick white flash (a lab zap, a landing): `k` 0→1 over its life. */
export function drawFlash(ctx: SKRSContext2D, W: number, H: number, k: number, strength = 0.5, color = "255,250,230"): void {
  if (k <= 0 || k >= 1) return;
  ctx.save();
  ctx.fillStyle = `rgba(${color},${strength * (1 - k)})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** Dark rounded banner with an accent border: small kicker line + big title. Pops in. */
export function drawRevealBanner(ctx: SKRSContext2D, opts: {
  x: number; y: number; maxW: number; kicker: string; title: string; accent: string; appear: number; scale?: number;
}): void {
  if (opts.appear <= 0) return;
  registerFonts();
  const k = opts.scale ?? 1;
  const kickSize = 46 * k, titleSize = 74 * k;
  const s = Math.max(0.01, easeOutBack(Math.min(1, opts.appear)));
  ctx.save();
  ctx.font = `${titleSize}px "${FONT_BANGERS}"`;
  const titleW = Math.min(opts.maxW * 0.92, ctx.measureText(opts.title).width);
  const w = Math.max(titleW, 260 * k) + 70 * k;
  const titleLines = ctx.measureText(opts.title).width > opts.maxW * 0.92 ? 2 : 1;
  const h = kickSize + titleSize * 1.05 * titleLines + 58 * k;
  ctx.translate(opts.x, opts.y);
  ctx.scale(s, s);
  ctx.globalAlpha = clamp01(opts.appear * 3);
  ctx.fillStyle = "rgba(12,9,16,0.86)";
  ctx.strokeStyle = opts.accent;
  ctx.lineWidth = 6 * k;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 26 * k);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  drawPopText(ctx, opts.kicker, { x: opts.x, y: opts.y - h * s / 2 + (24 * k + kickSize / 2) * s, size: kickSize * s, maxW: opts.maxW * s, appear: 1, color: opts.accent });
  drawPopText(ctx, opts.title, { x: opts.x, y: opts.y + (kickSize / 2 + 6 * k) * s, size: titleSize * s, maxW: opts.maxW * 0.92 * s, appear: 1, color: "#FFFFFF" });
}

/** CTA end beat: the frame dims and the call to action slams in, center screen. */
export function drawCtaBeat(ctx: SKRSContext2D, W: number, H: number, cta: string, t: number, accent: string): void {
  if (t <= 0) return;
  ctx.save();
  ctx.fillStyle = `rgba(6,4,10,${0.62 * clamp01(t / 0.3)})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  const unit = Math.min(W, H);
  drawPopText(ctx, END_CARD_HOOK, { x: W / 2, y: H * 0.5 - unit * 0.13, size: unit * 0.075, maxW: W * 0.8, appear: t / 0.3, color: "#FFFFFF" });
  drawPopText(ctx, cta, { x: W / 2, y: H * 0.5, size: unit * 0.13, maxW: W * 0.9, appear: (t - 0.12) / 0.32, color: "#FFE566", tilt: -2 });
  drawPopText(ctx, END_CARD_TAG, { x: W / 2, y: H * 0.5 + unit * 0.12, size: unit * 0.055, maxW: W * 0.85, appear: (t - 0.3) / 0.3, color: accent });
}

export type { LabStyle };
