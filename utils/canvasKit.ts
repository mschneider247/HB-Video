// ----------------------------------------------------------------
// Shared canvas toolkit for the 6.0 showcase renders (D20 Roll, Demo Reel):
// font registration, a streaming ffmpeg encoder, image loading/cover-fit,
// easing, and the game-style pop text.
//
// Why @napi-rs/canvas rather than sharp+SVG like utils/textOverlay.ts: the
// D20 needs per-face affine texture mapping, radial gradients and additive
// blending (a straight port of the app's Skia renderer — @napi-rs/canvas IS
// Skia), and the lab assistant's speech bubbles need the Bangers font, which
// sharp's SVG text can't load from a file. Frames go straight from canvas
// memory into ffmpeg's stdin, so there's no per-frame PNG round-trip either.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { spawn } from "child_process";
import { createCanvas, GlobalFonts, loadImage, Image, Canvas, SKRSContext2D } from "@napi-rs/canvas";
import sharp from "sharp";
import { FFMPEG_PATH } from "./ffmpeg";

export type { Image, Canvas, SKRSContext2D };
export { createCanvas, loadImage };

const FONTS_DIR = path.join(__dirname, "..", "assets", "fonts");
/** Comic lettering — the font the 6.0 store art's speech bubbles use. OFL. */
export const FONT_BANGERS = "HB Bangers";
/** The D20's number font (the app ships the same file). OFL. */
export const FONT_PLAYFAIR = "HB Playfair";

let fontsRegistered = false;
export function registerFonts(): void {
  if (fontsRegistered) return;
  GlobalFonts.registerFromPath(path.join(FONTS_DIR, "Bangers-Regular.ttf"), FONT_BANGERS);
  GlobalFonts.registerFromPath(path.join(FONTS_DIR, "PlayfairDisplay-Bold.ttf"), FONT_PLAYFAIR);
  fontsRegistered = true;
}

// ---- easing ----
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
export function easeOutBack(t: number): number {
  const c1 = 1.70158, c3 = c1 + 1, x = clamp01(t);
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeInCubic = (t: number) => Math.pow(clamp01(t), 3);
export const easeOutExpo = (t: number) => { const x = clamp01(t); return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); };
export const easeInOutCubic = (t: number) => { const x = clamp01(t); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const easeInOutQuint = (t: number) => { const x = clamp01(t); return x < 0.5 ? 16 * x ** 5 : 1 - Math.pow(-2 * x + 2, 5) / 2; };

// ---- images ----
const imageCache = new Map<string, Promise<Image>>();
/** Loads (and memoizes) an image file. `trim` crops transparent borders first. */
export function loadImageCached(file: string, opts: { trim?: boolean } = {}): Promise<Image> {
  const key = `${file}|${opts.trim ? "trim" : ""}`;
  let p = imageCache.get(key);
  if (!p) {
    p = opts.trim
      ? sharp(file).trim().png().toBuffer().then(buf => loadImage(buf))
      : loadImage(fs.readFileSync(file));
    imageCache.set(key, p);
  }
  return p;
}

/** Draws `img` to fill the w×h box at (x, y), cropping the overflow (CSS object-fit: cover). */
export function drawCover(ctx: SKRSContext2D, img: Image, x: number, y: number, w: number, h: number, focusY = 0.5): void {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s, sh = h / s;
  const sx = (img.width - sw) / 2;
  const sy = (img.height - sh) * focusY;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/** Lab backdrop (habitBeast/public/*Lab.png): cover-fit with a soft vignette.
 *  The app uses these as dim texture (mean brightness ~25/255), so they're
 *  lifted here to read on video; `brightness` 1 shows the raw art. */
export function drawLabBackdrop(ctx: SKRSContext2D, img: Image, x: number, y: number, w: number, h: number, brightness = 2.1): void {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.filter = `brightness(${brightness}) saturate(1.3)`;
  drawCover(ctx, img, x, y, w, h, 0.35);
  ctx.filter = "none";
  const g = ctx.createRadialGradient(x + w / 2, y + h * 0.45, Math.min(w, h) * 0.3, x + w / 2, y + h * 0.45, Math.max(w, h) * 0.8);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.5)");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

// ---- text ----
/** Game-speak headline: Bangers, ink outline, pops in with an overshoot.
 *  `appear` 0→1 drives the pop; values past 1 hold. Auto-shrinks to fit `maxW`. */
export function drawPopText(ctx: SKRSContext2D, text: string, opts: {
  x: number; y: number; size: number; maxW: number; appear: number;
  color?: string; stroke?: string; tilt?: number; alpha?: number;
}): void {
  if (!text.trim() || opts.appear <= 0) return;
  registerFonts();
  const { x, y, maxW, appear, color = "#FFE566", stroke = "#120f0e", tilt = 0, alpha = 1 } = opts;
  const lines = wrapForWidth(ctx, text.toUpperCase(), opts.size, maxW);
  let size = opts.size;
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const widest = () => Math.max(...lines.map(l => ctx.measureText(l).width));
  while (widest() > maxW && size > 12) { size -= 2; ctx.font = `${size}px "${FONT_BANGERS}"`; }
  const s = Math.max(0.01, easeOutBack(Math.min(appear, 1)));
  ctx.save();
  ctx.globalAlpha = alpha * clamp01(appear * 3);
  ctx.translate(x, y);
  ctx.rotate((tilt * Math.PI) / 180);
  ctx.scale(s, s);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const lh = size * 1.02;
  lines.forEach((line, i) => {
    const ly = (i - (lines.length - 1) / 2) * lh;
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = stroke;
    ctx.strokeText(line, 0, ly);
    ctx.fillStyle = color;
    ctx.fillText(line, 0, ly);
  });
  ctx.restore();
}

/** Greedy word wrap at a given Bangers size. Honors explicit "|" line breaks. */
export function wrapForWidth(ctx: SKRSContext2D, text: string, size: number, maxW: number): string[] {
  registerFonts();
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const out: string[] = [];
  for (const para of text.split("|")) {
    let cur = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const cand = cur ? `${cur} ${word}` : word;
      if (cur && ctx.measureText(cand).width > maxW) { out.push(cur); cur = word; }
      else cur = cand;
    }
    if (cur) out.push(cur);
  }
  return out.length ? out : [text];
}

// ---- encoding ----
/** Streams raw RGBA canvas frames into ffmpeg → H.264 MP4 (silent, like the
 *  rest of HB-Video's output). Await `write` per frame; it respects stdin
 *  backpressure so memory stays flat on long renders. */
export class FrameEncoder {
  private proc;
  private done: Promise<void>;
  private stderr = "";

  constructor(public readonly outputPath: string, public readonly width: number, public readonly height: number, public readonly fps = 30) {
    if (!FFMPEG_PATH) throw new Error("ffmpeg not found — cannot encode video.");
    this.proc = spawn(FFMPEG_PATH, [
      "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${width}x${height}`, "-r", String(fps), "-i", "-",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an",
      outputPath,
    ], { stdio: ["pipe", "ignore", "pipe"] });
    this.proc.stderr!.on("data", d => { this.stderr = (this.stderr + d.toString()).slice(-4000); });
    this.done = new Promise((resolve, reject) => {
      this.proc.on("error", reject);
      this.proc.on("close", code => code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${this.stderr}`)));
    });
    // Surface an early ffmpeg death on the next write instead of an unhandled rejection.
    this.done.catch(() => {});
  }

  async write(canvas: Canvas): Promise<void> {
    const ok = this.proc.stdin!.write(canvas.data());
    if (!ok) await new Promise<void>(r => this.proc.stdin!.once("drain", () => r()));
  }

  async finish(): Promise<void> {
    this.proc.stdin!.end();
    await this.done;
  }

  abort(): void {
    try { this.proc.kill(); } catch { /* ignore */ }
  }
}
