/**
 * Draws the Home D20 onto a canvas, back to front — a port of the app's Skia
 * renderer (habitBeast/src/components/game/d20Render.ts; keep in sync):
 *   1. a halo in the color of the die's inner light,
 *   2. the light inside it, filled through every visible face,
 *   3. the face art, each face a crossfade of the mid / light / shadow tone
 *      textures by how squarely it faces the upper-left key light, plus light
 *      leaking along the seams for the opaque Bio and Chem sets,
 *   4. the numbers, grey that brightens toward the light and darkens away.
 *
 * One deliberate difference: Skia concats a true 3×3 perspective matrix per
 * face; canvas 2D only takes affine transforms. Each face uses the affine
 * map that sends its three texture corners exactly onto its three projected
 * corners — the edges (and so the seams between faces) land exactly where the
 * app draws them; only a face's interior differs, by well under a pixel at
 * this camera distance (6 radii).
 */
import * as path from "path";
import { MONSTERS_DIR } from "../config";
import { createCanvas, Canvas, Image, SKRSContext2D, loadImageCached, registerFonts, FONT_PLAYFAIR } from "../utils/canvasKit";
import {
  D20_FACES, D20_FACE_NUMBERS, D20_NUMBER_GREYS, D20_TEX_CORNERS, D20_TEX_NUMBER_CENTER, D20_TEX_SIZE,
  D20_WIDE_CORNERS, D20Layout, D20TexCorners, d20NumberGrey, d20ToneWeights, makeD20TexToBary, projectD20,
} from "./geometry";
import type { D20Sim } from "./motion";

/** The app's lab styles (CircleStyle) — each has its own die skin and lab backdrop. */
export type LabStyle = "steam" | "bio" | "chem";
export const LAB_STYLES: LabStyle[] = ["steam", "bio", "chem"];
export const LAB_LABEL: Record<LabStyle, string> = { steam: "STEAM LAB", bio: "BIO LAB", chem: "CHEM LAB" };

export interface D20Look {
  corners: D20TexCorners;
  /** Inner light, RGB 0–1: the hot heart, the main color, the rim. */
  hot: number[];
  core: number[];
  rim: number[];
  /** Glow along the seams, 0–1 (opaque Bio/Chem art needs it; Steam's art is see-through). */
  seams: number;
  numberGreys: number[];
  numberScale: number;
  numberOutline: number;
}

/** Mirrors D20_SKINS[*].look in habitBeast/src/constants/diceSkins.ts — keep in sync. */
export const D20_LOOKS: Record<LabStyle, D20Look> = {
  steam: {
    corners: D20_TEX_CORNERS, hot: [1, 0.96, 0.72], core: [1, 0.8, 0.16], rim: [0.78, 0.32, 0.03],
    seams: 0, numberGreys: D20_NUMBER_GREYS, numberScale: 1, numberOutline: 0,
  },
  bio: {
    corners: D20_WIDE_CORNERS, hot: [1, 0.86, 0.6], core: [1, 0.52, 0.06], rim: [0.78, 0.2, 0.02],
    seams: 0.7, numberGreys: [0, 0, 0], numberScale: 1.25, numberOutline: 0,
  },
  chem: {
    corners: D20_WIDE_CORNERS, hot: [0.94, 0.8, 1], core: [0.66, 0.26, 1], rim: [0.36, 0.06, 0.62],
    seams: 0.7, numberGreys: [215, 240, 255], numberScale: 1, numberOutline: 0,
  },
};

/** 600×600 tone masters in habitBeast/public/Dice (the app ships 300px webp copies of these). */
const TONE_FILES: Record<LabStyle, [string, string, string]> = {
  steam: ["MidTone.png", "LightTone.png", "ShadowTone.png"],
  bio: ["MidBioTone.png", "LightBioTone.png", "ShadowBioTone.png"],
  chem: ["MidChemTone.png", "LightChemTone.png", "ShadowChemTone.png"],
};

/** Lab backdrop art matching each skin (habitBeast/public/*Lab.png, 1200×2500). */
export const LAB_BACKDROP: Record<LabStyle, string> = {
  steam: path.join(MONSTERS_DIR, "SteamLab.png"),
  bio: path.join(MONSTERS_DIR, "BioLab.png"),
  chem: path.join(MONSTERS_DIR, "ChemLab.png"),
};

/** CSS color of a skin's inner light, for UI accents (banners, flashes). */
export function skinAccent(skin: LabStyle, alpha = 1): string {
  const c = D20_LOOKS[skin].core;
  return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${alpha})`;
}

interface D20Label { text: string; x: number; y: number; underline: number[] | null }

export interface D20Assets {
  skin: LabStyle;
  tones: [Image, Image, Image];
  labels: D20Label[];
  look: D20Look;
  texToBary: number[];
}

/** Number size in texture space — the disc it sits on is ~270 across. */
const NUMBER_FONT_SIZE = 190;
export const NUMBER_FONT = `${NUMBER_FONT_SIZE}px "${FONT_PLAYFAIR}"`;
const HOP_RISE = 0.55;
const HOP_TOWARD = 0.9;
export const HALO_RADIUS = 1.6;
export const NUMBER_OUTLINE_WIDTH = 22;

function buildLabels(): D20Label[] {
  registerFonts();
  const ctx = createCanvas(8, 8).getContext("2d");
  ctx.font = NUMBER_FONT;
  const [cx, cy] = D20_TEX_NUMBER_CENTER;
  const labels: D20Label[] = [{ text: "", x: 0, y: 0, underline: null }];
  for (let n = 1; n <= 20; n++) {
    const text = String(n);
    const m = ctx.measureText(text);
    // Skia's measureText bounds, rebuilt from the canvas metrics.
    const bx = -m.actualBoundingBoxLeft, bw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const by = -m.actualBoundingBoxAscent, bh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const marked = n === 6 || n === 9;
    const barGap = NUMBER_FONT_SIZE * 0.07, barH = NUMBER_FONT_SIZE * 0.07;
    const lift = marked ? (barGap + barH) / 2 : 0;
    const x = cx - (bx + bw / 2);
    const y = cy - (by + bh / 2) - lift;
    const underline = marked ? [cx - bw * 0.45, y + by + bh + barGap, bw * 0.9, barH] : null;
    labels.push({ text, x, y, underline });
  }
  return labels;
}

let labelsCache: D20Label[] | null = null;
const assetCache = new Map<LabStyle, Promise<D20Assets>>();

export function loadD20Assets(skin: LabStyle): Promise<D20Assets> {
  let p = assetCache.get(skin);
  if (!p) {
    p = (async () => {
      const tones = await Promise.all(TONE_FILES[skin].map(f => loadImageCached(path.join(MONSTERS_DIR, "Dice", f)))) as [Image, Image, Image];
      labelsCache ??= buildLabels();
      const look = D20_LOOKS[skin];
      return { skin, tones, labels: labelsCache, look, texToBary: makeD20TexToBary(look.corners) };
    })();
    assetCache.set(skin, p);
  }
  return p;
}

/** Light level → CSS color: 0 is out (embers), 1 the steady glow, above 1 runs white-hot. */
export function lit(c: number[], level: number, alpha: number, ember: number[]): string {
  let r: number, g: number, b: number;
  if (level <= 1) {
    const t = Math.max(0, level);
    r = ember[0] + (c[0] - ember[0]) * t; g = ember[1] + (c[1] - ember[1]) * t; b = ember[2] + (c[2] - ember[2]) * t;
  } else {
    const t = Math.min(1, (level - 1) * 0.4);
    r = c[0] + (1 - c[0]) * t; g = c[1] + (1 - c[1]) * t; b = c[2] + (1 - c[2]) * t;
  }
  const to255 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgba(${to255(r)},${to255(g)},${to255(b)},${Math.max(0, Math.min(1, alpha))})`;
}

/** Affine texture→screen transform for one face: [a, b, c, d, e, f] for setTransform. */
function faceAffine(pts: number[], face: number, T: number[]): [number, number, number, number, number, number] {
  const [ia, ib, ic] = D20_FACES[face];
  const xs = [pts[ia * 2], pts[ib * 2], pts[ic * 2]];
  const ys = [pts[ia * 2 + 1], pts[ib * 2 + 1], pts[ic * 2 + 1]];
  const m = (v: number[], j: number) => v[0] * T[j] + v[1] * T[3 + j] + v[2] * T[6 + j];
  return [m(xs, 0), m(ys, 0), m(xs, 1), m(ys, 1), m(xs, 2), m(ys, 2)];
}

// Offscreen layer for the tone crossfade, reused across frames per canvas size.
const layerCache = new Map<string, Canvas>();
function layerFor(w: number, h: number): Canvas {
  const key = `${w}x${h}`;
  let c = layerCache.get(key);
  if (!c) { c = createCanvas(w, h); layerCache.set(key, c); }
  return c;
}

/**
 * @param light inner light level: 1 steady, 0 out; the sim's glow rides on top.
 */
export function drawD20(ctx: SKRSContext2D, sim: D20Sim, assets: D20Assets, layout: D20Layout, light = 1): void {
  const { look, texToBary } = assets;
  const level = light * (1 + sim.glow);
  const ember = [look.rim[0] * 0.18, look.rim[1] * 0.18, look.rim[2] * 0.18];
  const p = projectD20(sim.q, sim.h * HOP_RISE, sim.h * HOP_TOWARD, layout);
  const [ccx, ccy] = p.center;
  const r = layout.radius * p.scale;
  const maps = p.visible.map(face => faceAffine(p.pts, face, texToBary));

  ctx.save();

  // 1. Halo.
  if (level > 0.02) {
    const haloR = r * HALO_RADIUS * (1 + 0.2 * Math.max(0, level - 1));
    const a = Math.min(0.85, 0.5 * level);
    const hl = Math.max(1, level);
    const g = ctx.createRadialGradient(ccx, ccy, 0, ccx, ccy, haloR);
    g.addColorStop(0, lit(look.core, hl, a, ember));
    g.addColorStop(0.35, lit(look.core, hl, a, ember));
    g.addColorStop(0.65, lit(look.core, hl, a * 0.35, ember));
    g.addColorStop(1, lit(look.rim, hl, 0, ember));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(ccx, ccy, haloR, 0, Math.PI * 2); ctx.fill();
  }

  // 2. The light inside, seen through every visible face.
  const traceBody = (c: SKRSContext2D) => {
    c.beginPath();
    for (const face of p.visible) {
      const [a, b, cc] = D20_FACES[face];
      c.moveTo(p.pts[a * 2], p.pts[a * 2 + 1]);
      c.lineTo(p.pts[b * 2], p.pts[b * 2 + 1]);
      c.lineTo(p.pts[cc * 2], p.pts[cc * 2 + 1]);
      c.closePath();
    }
  };
  const core = ctx.createRadialGradient(ccx, ccy, 0, ccx, ccy, r * 1.05);
  core.addColorStop(0, lit(look.hot, level, 1, ember));
  core.addColorStop(0.45, lit(look.core, level, 1, ember));
  core.addColorStop(1, lit(look.rim, level, 1, ember));
  ctx.fillStyle = core;
  traceBody(ctx);
  ctx.fill();

  // 3. Face art. Tones add up inside one layer (weights sum to 1), which
  //    crossfades them exactly and closes the anti-aliased seams between faces.
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  const layer = layerFor(cw, ch);
  const lctx = layer.getContext("2d");
  const bx = Math.max(0, Math.floor(ccx - r * 1.4)), by = Math.max(0, Math.floor(ccy - r * 1.4));
  const bw = Math.min(cw - bx, Math.ceil(r * 2.8)), bh = Math.min(ch - by, Math.ceil(r * 2.8));
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  lctx.clearRect(bx, by, bw, bh);
  lctx.globalCompositeOperation = "lighter";
  lctx.imageSmoothingEnabled = true;
  lctx.imageSmoothingQuality = "high";
  for (let k = 0; k < p.visible.length; k++) {
    const w = d20ToneWeights(p.lambert[k]);
    lctx.setTransform(...maps[k]);
    for (let t = 0; t < 3; t++) {
      if (w[t] < 0.004) continue;
      lctx.globalAlpha = w[t];
      lctx.drawImage(assets.tones[t], 0, 0, D20_TEX_SIZE, D20_TEX_SIZE);
    }
  }
  lctx.setTransform(1, 0, 0, 1, 0, 0);
  lctx.globalAlpha = 1;
  lctx.globalCompositeOperation = "source-over";
  if (bw > 0 && bh > 0) ctx.drawImage(layer, bx, by, bw, bh, bx, by, bw, bh);

  // Opaque art: the light leaks out along the seams between faces.
  if (look.seams > 0 && level > 0.02) {
    const drawn = new Set<number>();
    const traceSeams = () => {
      ctx.beginPath();
      for (const face of p.visible) {
        const f = D20_FACES[face];
        for (let e = 0; e < 3; e++) {
          const i = f[e], j = f[(e + 1) % 3];
          const key = Math.min(i, j) * 12 + Math.max(i, j);
          if (drawn.has(key)) continue;
          drawn.add(key);
          ctx.moveTo(p.pts[i * 2], p.pts[i * 2 + 1]);
          ctx.lineTo(p.pts[j * 2], p.pts[j * 2 + 1]);
        }
      }
    };
    const a = look.seams * Math.min(level, 1.3);
    ctx.lineJoin = "round";
    ctx.save();
    ctx.filter = `blur(${Math.max(0.5, r * 0.03).toFixed(2)}px)`;
    ctx.strokeStyle = lit(look.core, level, Math.min(1, a * 0.8), ember);
    ctx.lineWidth = r * 0.06;
    traceSeams();
    ctx.stroke();
    ctx.restore();
    drawn.clear();
    const tint = [0, 1, 2].map(i => look.core[i] + (look.hot[i] - look.core[i]) * 0.15);
    ctx.strokeStyle = lit(tint, level, Math.min(1, a), ember);
    ctx.lineWidth = r * 0.014;
    traceSeams();
    ctx.stroke();
  }

  // A flare washes the whole die in light for a moment.
  if (level > 1.05) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = lit(look.core, 1, Math.min(0.35, (level - 1) * 0.25), ember);
    traceBody(ctx);
    ctx.fill();
    ctx.restore();
  }

  // 4. Numbers.
  ctx.font = NUMBER_FONT;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const [ncx, ncy] = D20_TEX_NUMBER_CENTER;
  for (let k = 0; k < p.visible.length; k++) {
    const label = assets.labels[D20_FACE_NUMBERS[p.visible[k]]];
    const g = Math.round(d20NumberGrey(p.lambert[k], look.numberGreys));
    ctx.save();
    ctx.setTransform(...maps[k]);
    if (look.numberScale !== 1) {
      ctx.translate(ncx, ncy);
      ctx.scale(look.numberScale, look.numberScale);
      ctx.translate(-ncx, -ncy);
    }
    if (look.numberOutline > 0) {
      ctx.lineJoin = "round";
      ctx.lineWidth = NUMBER_OUTLINE_WIDTH;
      ctx.strokeStyle = `rgba(13,8,10,${look.numberOutline})`;
      ctx.strokeText(label.text, label.x, label.y);
      if (label.underline) ctx.strokeRect(label.underline[0], label.underline[1], label.underline[2], label.underline[3]);
    }
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    ctx.fillText(label.text, label.x, label.y);
    if (label.underline) ctx.fillRect(label.underline[0], label.underline[1], label.underline[2], label.underline[3]);
    ctx.restore();
  }

  ctx.restore();
}
