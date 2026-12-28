// ----------------------------------------------------------------
// Shared pieces for the Lab Report's sections: the stage every section
// stands on (the issue's lab, dimmed, plus the season's dressing), the
// crossfade between sections (a newsletter reads calmer than the shorts'
// white flash cuts), headers, paper cards, and photos (a screenshot on a
// drawn phone, or a polaroid for art and wide shots).
// ----------------------------------------------------------------
import { Canvas } from "@napi-rs/canvas";
import { SKRSContext2D, Image, loadImageCached, drawPopText, clamp01, easeOutBack, registerFonts, FONT_BANGERS, wrapForWidth } from "../utils/canvasKit";
import { LabStyle } from "../d20/render";
import { labBackdrop } from "../showcase/rigStage";
import { drawPhone, phoneGeom } from "../showcase/phone";
import type { SegmentEnv } from "../showcase/encode";
import { Season, drawSnow, drawLights } from "./season";
import { Issue, resolveImage } from "./issue";

export const PAPER = "rgb(236,232,222)";
export const INK = "rgb(18,16,14)";
export const GOLD = "#FFE566";

/** Everything a section builder needs to know about the video it's in. */
export interface ReportCtx {
  W: number; H: number; fps: number; seed: number;
  issue: Issue;
  season: Season;
  lab: LabStyle;
  accent: string;
  /** The issue's lab, dimmed for type to read over it (rendered once). */
  stage: Canvas;
  /** Seconds into the whole video this section starts at (for snow and lights that don't jump at cuts). */
  T0: number;
}

export async function reportStage(lab: LabStyle, W: number, H: number): Promise<Canvas> {
  return labBackdrop(lab, W, H, 1.35);
}

/** The stage: the lab, a soft darkening for legibility, the season's lights and back snow. */
export function drawStage(ctx: SKRSContext2D, k: ReportCtx, t: number, opts: { dim?: number; lightsAppear?: number } = {}): void {
  const { W, H } = k;
  ctx.drawImage(k.stage, 0, 0, W, H);
  ctx.fillStyle = `rgba(8,6,12,${opts.dim ?? 0.3})`;
  ctx.fillRect(0, 0, W, H);
  if (k.season.snow) drawSnow(ctx, W, H, k.T0 + t, "back");
  if (k.season.lights) drawLights(ctx, W, H, k.T0 + t, opts.lightsAppear ?? 1);
}

/** The season's front layer (big, soft snow over everything). */
export function drawFront(ctx: SKRSContext2D, k: ReportCtx, t: number, strength = 1): void {
  if (k.season.snow) drawSnow(ctx, k.W, k.H, k.T0 + t, "front", strength);
}

/** Crossfade from the previous section: its last frame fades out over this one. Call last in draw. */
export function crossfade(ctx: SKRSContext2D, env: SegmentEnv, t: number, dur = 0.4): void {
  if (!env.prev || t >= dur) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1 - clamp01(t / dur);
  ctx.drawImage(env.prev, 0, 0);
  ctx.restore();
}

/** A kicker (small, accent) over a title (big, white), popping in from `t` 0. */
export function drawHeader(ctx: SKRSContext2D, o: {
  x: number; y: number; maxW: number; unit: number; t: number; kicker?: string; title?: string; accent: string; size?: number; alpha?: number;
}): void {
  const size = (o.size ?? 0.085) * o.unit;
  if (o.kicker) drawPopText(ctx, o.kicker, { x: o.x, y: o.y - size * 0.78, size: size * 0.48, maxW: o.maxW, appear: o.t / 0.28, color: o.accent, alpha: o.alpha });
  if (o.title) drawPopText(ctx, o.title, { x: o.x, y: o.y, size, maxW: o.maxW, appear: (o.t - 0.1) / 0.3, color: "#FFFFFF", tilt: -2, alpha: o.alpha });
}

/** A paper card with an ink border and a drop shadow, centred on (cx, cy), tilted `tilt` degrees. Draw its contents inside `inner` (card-local coords from its top-left). */
export function drawPaperCard(ctx: SKRSContext2D, o: {
  cx: number; cy: number; w: number; h: number; tilt?: number; unit: number; scale?: number; alpha?: number; paper?: string;
}, inner?: (ctx: SKRSContext2D, w: number, h: number) => void): void {
  const k = o.unit / 1080;
  const s = o.scale ?? 1;
  if (s <= 0.01 || (o.alpha ?? 1) <= 0) return;
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.translate(o.cx, o.cy);
  ctx.rotate(((o.tilt ?? 0) * Math.PI) / 180);
  ctx.scale(s, s);
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath(); ctx.roundRect(-o.w / 2 + 12 * k, -o.h / 2 + 16 * k, o.w, o.h, 18 * k); ctx.fill();
  ctx.fillStyle = o.paper ?? PAPER;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7 * k;
  ctx.beginPath(); ctx.roundRect(-o.w / 2, -o.h / 2, o.w, o.h, 18 * k); ctx.fill(); ctx.stroke();
  if (inner) {
    ctx.save();
    ctx.translate(-o.w / 2, -o.h / 2);
    inner(ctx, o.w, o.h);
    ctx.restore();
  }
  ctx.restore();
}

/** Ink lettering (Bangers) on paper: left/centre aligned, wrapped to `maxW`, at most `maxLines`. Returns the height used. */
export function inkText(ctx: SKRSContext2D, text: string, o: {
  x: number; y: number; size: number; maxW: number; color?: string; align?: "left" | "center"; maxLines?: number; lineH?: number;
}): number {
  registerFonts();
  let size = o.size;
  let lines = wrapForWidth(ctx, text.toUpperCase(), size, o.maxW);
  const max = o.maxLines ?? 3;
  while (lines.length > max && size > 10) { size *= 0.92; lines = wrapForWidth(ctx, text.toUpperCase(), size, o.maxW); }
  ctx.save();
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  ctx.fillStyle = o.color ?? INK;
  ctx.textAlign = o.align ?? "left";
  ctx.textBaseline = "top";
  const lh = size * (o.lineH ?? 1.04);
  lines.forEach((l, i) => ctx.fillText(l, o.x, o.y + i * lh));
  ctx.restore();
  return lines.length * lh;
}

export type PhotoFrame = "phone" | "photo";

/** Tall screenshots go on a phone; everything else is a polaroid. */
export function frameFor(img: Image, prefer?: PhotoFrame): PhotoFrame {
  return prefer ?? (img.height / img.width > 1.75 ? "phone" : "photo");
}

export async function loadRef(ref: string): Promise<Image> {
  return loadImageCached(resolveImage(ref));
}

/** A photo centred on (cx, cy), `h` tall: a screenshot on a phone, or a polaroid with an optional caption. */
export function drawPhoto(ctx: SKRSContext2D, img: Image, o: {
  cx: number; cy: number; h: number; tilt?: number; frame?: PhotoFrame; caption?: string; unit: number; alpha?: number; scale?: number;
}): void {
  const s = o.scale ?? 1;
  if (s <= 0.01) return;
  const frame = frameFor(img, o.frame);
  ctx.save();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.translate(o.cx, o.cy);
  ctx.scale(s, s);
  if (frame === "phone") {
    const g = phoneGeom({ cx: 0, cy: 0, screenH: o.h * 0.94, tilt: o.tilt ?? 0, capture: [img.width, img.height] });
    drawPhone(ctx, g, (c, w, h) => c.drawImage(img, 0, 0, w, h));
    ctx.restore();
    if (o.caption) drawCaptionTag(ctx, o.caption, o.cx, o.cy + o.h * 0.5 * s + o.unit * 0.02, o.unit, o.tilt ?? 0);
    return;
  }
  const k = o.unit / 1080;
  const pad = o.h * 0.05;
  const foot = o.caption ? o.h * 0.16 : pad;
  const ih = o.h - pad - foot;
  const iw = (ih * img.width) / img.height;
  const fw = iw + pad * 2, fh = o.h;
  ctx.rotate(((o.tilt ?? 0) * Math.PI) / 180);
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(-fw / 2 + 10 * k, -fh / 2 + 14 * k, fw, fh);
  ctx.fillStyle = "#F7F4EC";
  ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
  ctx.drawImage(img, -iw / 2, -fh / 2 + pad, iw, ih);
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.lineWidth = 2 * k;
  ctx.strokeRect(-iw / 2, -fh / 2 + pad, iw, ih);
  if (o.caption) inkText(ctx, o.caption, { x: 0, y: fh / 2 - foot + foot * 0.18, size: foot * 0.55, maxW: fw * 0.9, align: "center", maxLines: 1 });
  ctx.restore();
}

/** A small paper tag under a phone. */
function drawCaptionTag(ctx: SKRSContext2D, text: string, x: number, y: number, unit: number, tilt: number): void {
  registerFonts();
  const k = unit / 1080;
  const size = 34 * k;
  ctx.save();
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const w = ctx.measureText(text.toUpperCase()).width + 30 * k, h = size + 18 * k;
  ctx.translate(x, y);
  ctx.rotate(((tilt + 3) * Math.PI) / 180);
  ctx.fillStyle = PAPER; ctx.strokeStyle = INK; ctx.lineWidth = 4 * k;
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 8 * k); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text.toUpperCase(), 0, 2 * k);
  ctx.restore();
}

/** A specimen card: a monster's art on paper with its name lettered underneath. */
export function drawSpecimen(ctx: SKRSContext2D, img: Image, name: string, o: { cx: number; cy: number; w: number; h: number; tilt?: number; unit: number; scale?: number }): void {
  drawPaperCard(ctx, { cx: o.cx, cy: o.cy, w: o.w, h: o.h, tilt: o.tilt, unit: o.unit, scale: o.scale }, (c, w, h) => {
    const pad = w * 0.08;
    const side = w - pad * 2;
    c.drawImage(img, pad, pad, side, side * (img.height / img.width));
    inkText(c, name, { x: w / 2, y: h - pad - h * 0.13, size: h * 0.1, maxW: w * 0.9, align: "center", maxLines: 1 });
  });
}

/** Pop-in scale for something arriving at `t` 0 (overshoots, settles by ~0.35 s). */
export const popIn = (t: number, dur = 0.35) => Math.max(0, easeOutBack(clamp01(t / dur)));
