// ----------------------------------------------------------------
// The scenes players put behind their own monster: the Closet's background
// slot (BACKGROUND_CATALOG: Padded Room, Urban Scene, Play Ground, Aquarium,
// The Pools, Laboratory, each unlocking at a level). Read live from the app.
//
// In the app a background fills the monster's 600×800 art box, so its floor
// meets the monster's feet at the rig's ground line (y 612). Here it's
// scaled up around that same line until it covers the whole frame, so the
// monster still stands on the floor the artist drew. The 600×800 art is
// upscaled once with Lanczos (sharp) at a supersample that covers the
// camera's zoom, then drawn through the camera like any backdrop.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import sharp from "sharp";
import { createCanvas, Canvas, loadImage, SKRSContext2D } from "../utils/canvasKit";
import { APP_DIR } from "../config";
import type { SkiaRuntime } from "../rig/appRig";

export interface PlayerBackground { id: string; name: string; unlockLevel: number; file: string }

/** The art box's ground line as a share of its height (rigGeometry groundY 612 / 800). */
const GROUND_FRAC = 612 / 800;

/** Every background the app has art for, in unlock order. */
export function playerBackgrounds(rt: SkiaRuntime): PlayerBackground[] {
  const catalog: { id: string; name: string; unlockLevel: number }[] = rt.rig.clothing.BACKGROUND_CATALOG ?? [];
  const dir = path.join(APP_DIR, "src", "assets", "clothing", "Background");
  return catalog
    .map(b => {
      // The PNG masters sit next to the webp the app ships.
      const png = path.join(dir, `${b.id}.png`);
      const webp = path.join(dir, `${b.id}.webp`);
      const file = fs.existsSync(png) ? png : fs.existsSync(webp) ? webp : "";
      return { ...b, file };
    })
    .filter(b => !!b.file)
    .sort((a, b) => a.unlockLevel - b.unlockLevel);
}

/** Recent renders (each is tens of MB at supersample; the glow-up rolls rooms per seed, so cap it). */
const cache = new Map<string, Promise<Canvas>>();
const CACHE_MAX = 8;

/**
 * The background pre-rendered for a W×H frame (at `supersample`× resolution),
 * with its floor line at `feetY` and centered on `cx`, cover-fit. Draw it
 * with drawImage(bg, 0, 0, W, H) (under the camera's transform).
 */
export function renderBackground(bg: PlayerBackground, W: number, H: number, feetY: number, cx: number, supersample = 1.4): Promise<Canvas> {
  const key = [bg.file, W, H, Math.round(feetY), Math.round(cx), supersample].join("|");
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const s = supersample;
      // Tall enough that the floor line lands on feetY with the frame covered above and below, and wide enough to cover.
      const hb = Math.max(feetY / GROUND_FRAC, (H - feetY) / (1 - GROUND_FRAC), (W * 4) / 3) * 1.02;
      const wb = (hb * 3) / 4;
      const left = Math.min(0, Math.max(W - wb, cx - wb / 2));
      const top = feetY - hb * GROUND_FRAC;
      const buf = await sharp(bg.file)
        .resize(Math.round(wb * s), Math.round(hb * s), { kernel: "lanczos3", fit: "fill" })
        .modulate({ brightness: 1.14, saturation: 1.1 })
        .sharpen({ sigma: 0.8 })
        .png()
        .toBuffer();
      const img = await loadImage(buf);
      const c = createCanvas(Math.round(W * s), Math.round(H * s));
      const ctx = c.getContext("2d");
      ctx.drawImage(img, left * s, top * s);
      // A touch of grade: a darker crown so the headline reads, a soft vignette.
      const crown = ctx.createLinearGradient(0, 0, 0, c.height * 0.3);
      crown.addColorStop(0, "rgba(8,6,10,0.38)");
      crown.addColorStop(1, "rgba(8,6,10,0)");
      ctx.fillStyle = crown;
      ctx.fillRect(0, 0, c.width, c.height * 0.3);
      const vg = ctx.createRadialGradient(c.width / 2, c.height * 0.55, Math.min(c.width, c.height) * 0.35, c.width / 2, c.height * 0.55, Math.max(c.width, c.height) * 0.75);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.3)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, c.width, c.height);
      return c;
    })();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  }
  return p;
}

/** Draws a pre-rendered background over the frame (call inside the camera's transform). */
export function drawBackground(ctx: SKRSContext2D, c: Canvas, W: number, H: number, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(c, 0, 0, W, H);
  ctx.restore();
}
