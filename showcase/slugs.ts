// ----------------------------------------------------------------
// Brain slugs: the lab's currency (a nat-20 bounty pays one). For the D20
// win they rain down, bounce, wriggle and drop into the slug jar, whose art
// fills frame by frame (habitBeast/public/BrainSlugs: EmptyJar, 1Slug …
// 10Slugs, the same jars Home shows).
//
// There's no lone-slug art in the app, so one is cut out of the jar art
// itself: 1Slug minus EmptyJar is the slug (plus a few glints, dropped by
// keeping only the biggest blob). Cached in .cache/, rebuilt if the art changes.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import sharp from "sharp";
import { Image, loadImage, loadImageCached, SKRSContext2D, clamp01, easeOutBack } from "../utils/canvasKit";
import { MONSTERS_DIR } from "../config";
import { mulberry32 } from "../utils/rng";

const SLUG_DIR = path.join(MONSTERS_DIR, "BrainSlugs");
const CACHE = path.join(__dirname, "..", ".cache", "slug.png");

let slugImg: Promise<Image> | null = null;

/** One brain slug, cut out of the jar art. */
export function loadSlug(): Promise<Image> {
  if (!slugImg) {
    slugImg = (async () => {
      const one = path.join(SLUG_DIR, "1Slug.png"), empty = path.join(SLUG_DIR, "EmptyJar.png");
      const srcStamp = Math.max(fs.statSync(one).mtimeMs, fs.statSync(empty).mtimeMs);
      if (!fs.existsSync(CACHE) || fs.statSync(CACHE).mtimeMs < srcStamp) await cutSlug(one, empty);
      return loadImage(fs.readFileSync(CACHE));
    })();
    slugImg.catch(() => { slugImg = null; });
  }
  return slugImg;
}

async function cutSlug(onePath: string, emptyPath: string): Promise<void> {
  const a = await sharp(onePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(emptyPath).ensureAlpha().raw().toBuffer();
  const { width: w, height: h } = a.info;
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const d = Math.abs(a.data[o] - b[o]) + Math.abs(a.data[o + 1] - b[o + 1]) + Math.abs(a.data[o + 2] - b[o + 2]) + Math.abs(a.data[o + 3] - b[o + 3]);
    const r = a.data[o], g = a.data[o + 1], bl = a.data[o + 2];
    const goo = r > 150 && g > 90 && bl < g * 0.7 && !(r > 200 && bl > 150);
    const k = goo ? 0 : clamp01((d - 40) / 80);
    out[o] = r; out[o + 1] = g; out[o + 2] = bl;
    const alpha = Math.round(a.data[o + 3] * k);
    out[o + 3] = alpha < 110 ? 0 : alpha;
  }
  // Keep only the biggest blob (the slug), dropping glass glints.
  const seen = new Uint8Array(w * h);
  let best: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || out[s * 4 + 3] === 0) continue;
    const stack = [s], set: number[] = [];
    seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      set.push(p);
      const x = p % w, y = (p / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (!seen[q] && out[q * 4 + 3] > 0) { seen[q] = 1; stack.push(q); }
      }
    }
    if (set.length > best.length) best = set;
  }
  const keep = new Uint8Array(w * h);
  for (const p of best) keep[p] = 1;
  for (let i = 0; i < w * h; i++) if (!keep[i]) out[i * 4 + 3] = 0;
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  await sharp(out, { raw: { width: w, height: h, channels: 4 } }).trim().png().toFile(CACHE);
}

/** The jar at `n` slugs (0–10), the app's own fill frames. */
export function loadJar(n: number): Promise<Image> {
  const k = Math.max(0, Math.min(10, Math.round(n)));
  return loadImageCached(path.join(SLUG_DIR, k === 0 ? "EmptyJar.png" : k === 1 ? "1Slug.png" : `${k}Slugs.png`));
}

export interface SlugDrop {
  x: number; at: number; size: number; spin: number; jar: boolean; bounce: number; wobble: number;
}

/**
 * A downpour of `n` slugs over `dur` seconds starting at `at`: most land on
 * the floor at `floorY` and wriggle; every `jarEvery`-th aims for the jar.
 */
export function planSlugRain(o: { n: number; at: number; dur: number; W: number; unit: number; jarX: number; seed: number; jarEvery?: number }): SlugDrop[] {
  const rnd = mulberry32(o.seed * 131 + 7);
  const drops: SlugDrop[] = [];
  for (let i = 0; i < o.n; i++) {
    const jar = i % (o.jarEvery ?? 3) === 0;
    drops.push({
      x: jar ? o.jarX + (rnd() - 0.5) * o.unit * 0.04 : o.W * (0.06 + rnd() * 0.88),
      at: o.at + (i / o.n) * o.dur + rnd() * 0.08,
      size: o.unit * (0.12 + rnd() * 0.06),
      spin: (rnd() - 0.5) * 9,
      jar,
      bounce: 0.25 + rnd() * 0.2,
      wobble: rnd() * Math.PI * 2,
    });
  }
  return drops.sort((a, b) => a.at - b.at);
}

/** How many slugs have dropped into the jar by `t` (on top of `start`). */
export function jarCount(drops: SlugDrop[], t: number, fall: number, start = 0): number {
  return start + drops.filter(d => d.jar && t >= d.at + fall).length;
}

/**
 * Draws the rain at `t`. Slugs fall in `fall` seconds from above the frame to
 * `floorY` (or the jar's mouth at `jarY`), bounce once, then lie there
 * wriggling until `fadeAt`.
 */
export function drawSlugRain(ctx: SKRSContext2D, slug: Image, drops: SlugDrop[], t: number, o: { floorY: number; jarY: number; fall: number; fadeAt: number }): void {
  const fade = clamp01((o.fadeAt + 0.4 - t) / 0.4);
  if (fade <= 0) return;
  for (const d of drops) {
    const u = (t - d.at) / o.fall;
    if (u < 0) continue;
    const h = d.size * (slug.height / slug.width);
    const land = d.jar ? o.jarY : o.floorY - h * 0.35;
    if (d.jar && u >= 1) continue; // in the jar now: the jar frame shows it
    let y: number, rot: number, sx = 1, sy = 1;
    if (u < 1) {
      y = -h * 2 + (land + h * 2) * u * u; // accelerating fall
      rot = d.spin * u + d.wobble;
    } else {
      const b = t - d.at - o.fall;
      const hop = Math.max(0, Math.sin(Math.min(1, b / d.bounce) * Math.PI)) * d.size * 0.5;
      y = land - hop;
      rot = d.wobble * 0.15 + Math.sin(b * 9 + d.wobble) * 0.08;
      // Squash on the landing, then a slow wriggle.
      const squash = b < 0.12 ? 1 - b / 0.12 : 0;
      sx = 1 + 0.25 * squash + 0.05 * Math.sin(b * 7 + d.wobble);
      sy = 1 - 0.25 * squash - 0.05 * Math.sin(b * 7 + d.wobble);
    }
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(d.x, y);
    ctx.rotate(rot);
    ctx.scale(sx, sy);
    ctx.drawImage(slug, -d.size / 2, -h / 2, d.size, h);
    ctx.restore();
  }
}

/** The jar, bumping a little each time a slug drops in. */
export function drawJar(ctx: SKRSContext2D, jar: Image, x: number, feetY: number, h: number, bump: number, appear: number): void {
  if (appear <= 0) return;
  const s = Math.max(0.01, easeOutBack(clamp01(appear))) * (1 + 0.08 * bump);
  const w = (jar.width / jar.height) * h;
  ctx.save();
  ctx.translate(x, feetY);
  ctx.scale(s, s * (1 - 0.04 * bump));
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath(); ctx.ellipse(0, -h * 0.04, w * 0.34, h * 0.035, 0, 0, Math.PI * 2); ctx.fill();
  ctx.drawImage(jar, -w / 2, -h * 0.98, w, h);
  ctx.restore();
}
