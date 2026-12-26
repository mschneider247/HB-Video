/**
 * The nat-1 mimic, drawn on canvas: a port of the app's drawMimic
 * (habitBeast/src/components/game/d20MimicRender.ts; keep in sync).
 *
 * The geometry and the pose are NOT copied: projectMimic / mimicPose come
 * from the app's own src/utils/d20Mimic.ts through the rig bundle
 * (rt.rig.mimic), so jaws, teeth, hop turns and blinks match the app. Only
 * the painting is ported, back to front: halo, the outside of each face in
 * the lab's die art (inner light under it, its number or an eye on it), the
 * glowing gullet inside, bone teeth, then the tongue lolling over the lip.
 *
 * As for the die (render.ts), each face uses the affine map that sends its
 * three texture corners onto its three projected corners.
 */
import { SKRSContext2D } from "../utils/canvasKit";
import { D20_FACE_NUMBERS, D20_TEX_NUMBER_CENTER, D20_TEX_SIZE, D20Layout, d20NumberGrey, d20ToneWeights } from "./geometry";
import { D20Assets, lit, NUMBER_FONT, HALO_RADIUS, NUMBER_OUTLINE_WIDTH } from "./render";
import type { SkiaRuntime } from "../rig/appRig";

const FLESH = [0.3, 0.03, 0.07];
const BONE = [0.97, 0.94, 0.86];
const TONGUE = [0.88, 0.27, 0.4];
const DARK = "rgba(15,5,8,1)";

const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Mimic modes (src/utils/d20Mimic.ts MIMIC_*). */
export const MIMIC_LOOSE = 0;
export const MIMIC_CAUGHT = 1;
export const MIMIC_ESCAPING = 2;

export interface MimicPose { jaw: number; yaw: number; grow: number; blink: number; tongue: number; wag: number; glow: number }

/** The app's pose `ms` after sprouting (see mimicPose in d20Mimic.ts). */
export function mimicPose(rt: SkiaRuntime, ms: number, hopMs: number, hopDir: number, mode: number, modeMs: number): MimicPose {
  return rt.rig.mimic.mimicPose(ms, hopMs, hopDir, mode, modeMs);
}

/** The app's timings, for scheduling hops. */
export function mimicTimings(rt: SkiaRuntime): { hopMs: number; sproutMs: number } {
  return { hopMs: rt.rig.mimic.MIMIC_HOP_MS ?? 420, sproutMs: rt.rig.mimic.MIMIC_SPROUT_MS ?? 420 };
}

function tri(ctx: SKRSContext2D, p: number[]): void {
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  ctx.lineTo(p[2], p[3]);
  ctx.lineTo(p[4], p[5]);
  ctx.closePath();
}

/** Texture → screen affine for a face triangle (screen corners in D20_FACES order). */
function affine(p: number[], T: number[]): [number, number, number, number, number, number] {
  const xs = [p[0], p[2], p[4]], ys = [p[1], p[3], p[5]];
  const m = (v: number[], j: number) => v[0] * T[j] + v[1] * T[3 + j] + v[2] * T[6 + j];
  return [m(xs, 0), m(ys, 0), m(xs, 1), m(ys, 1), m(xs, 2), m(ys, 2)];
}

function drawEye(ctx: SKRSContext2D, turn: number, left: boolean, blink: number, look: D20Assets["look"], level: number, ember: number[]): void {
  const [cx, cy] = D20_TEX_NUMBER_CENTER;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(turn);
  ctx.translate(-cx, -cy);
  const open = 1 - blink;
  const hl = Math.max(1, level);
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 190);
  glow.addColorStop(0, lit(look.core, hl, 0.9, ember));
  glow.addColorStop(0.55, lit(look.core, hl, 0.9, ember));
  glow.addColorStop(1, lit(look.core, hl, 0, ember));
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.ellipse(cx, cy, 185, 130 * Math.max(open, 0.25), 0, 0, Math.PI * 2); ctx.fill();
  if (open > 0.08) {
    const iris = ctx.createRadialGradient(cx, cy, 0, cx, cy, 150);
    iris.addColorStop(0, lit(look.hot, hl, 1, ember));
    iris.addColorStop(0.2, lit(look.hot, hl, 1, ember));
    iris.addColorStop(1, lit(look.core, hl, 1, ember));
    ctx.fillStyle = iris;
    ctx.beginPath(); ctx.ellipse(cx, cy, 150, 100 * open, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = DARK;
    ctx.beginPath(); ctx.ellipse(cx, cy, 24, 82 * open, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Angry brow, low on the inside.
  const inner = left ? 1 : -1;
  ctx.strokeStyle = DARK;
  ctx.lineWidth = 28;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(cx - 150 * inner, cy - 150); ctx.lineTo(cx + 140 * inner, cy - 100); ctx.stroke();
  ctx.restore();
}

function drawTongue(ctx: SKRSContext2D, root: number[], tip: number[], r: number, level: number, ember: number[]): void {
  const [rx, ry] = root, [tx, ty] = tip;
  const len = Math.hypot(tx - rx, ty - ry);
  if (len < 1) return;
  const w = r * 0.34;
  const hl = Math.max(1, level);
  ctx.save();
  ctx.translate(rx, ry);
  ctx.rotate(Math.atan2(ty - ry, tx - rx) - Math.PI / 2);
  const g = ctx.createLinearGradient(0, 0, 0, len + w / 2);
  g.addColorStop(0, lit(mix(TONGUE, FLESH, 0.5), hl, 1, ember));
  g.addColorStop(1, lit(TONGUE, hl, 1, ember));
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.roundRect(-w / 2, -w / 2, w, len + w, w / 2); ctx.fill();
  ctx.strokeStyle = `rgba(${Math.round(TONGUE[0] * 0.55 * 255)},${Math.round(TONGUE[1] * 0.45 * 255)},${Math.round(TONGUE[2] * 0.5 * 255)},0.8)`;
  ctx.lineWidth = r * 0.025;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(0, w * 0.1); ctx.lineTo(0, len + w * 0.1); ctx.stroke();
  ctx.restore();
}

/** Draws the mimic in `pose` at `layout`. `light` as for drawD20 (1 steady). */
export function drawMimic(ctx: SKRSContext2D, rt: SkiaRuntime, pose: MimicPose, assets: D20Assets, layout: D20Layout, light = 1): void {
  const M = rt.rig.mimic;
  const { look } = assets;
  const level = light * (1 + pose.glow);
  const ember = [look.rim[0] * 0.18, look.rim[1] * 0.18, look.rim[2] * 0.18];
  const pr = M.projectMimic(pose, layout, assets.texToBary);
  const r: number = pr.radius;
  if (r < 1) return;
  const [ccx, ccy] = pr.center as [number, number];
  const hl = Math.max(1, level);

  ctx.save();
  // Halo.
  const haloR = r * HALO_RADIUS * (1 + 0.2 * Math.max(0, level - 1));
  const haloA = Math.min(0.85, 0.5 * level);
  const halo = ctx.createRadialGradient(ccx, ccy, 0, ccx, ccy, haloR);
  halo.addColorStop(0, lit(look.core, hl, haloA, ember));
  halo.addColorStop(0.35, lit(look.core, hl, haloA, ember));
  halo.addColorStop(0.65, lit(look.core, hl, haloA * 0.35, ember));
  halo.addColorStop(1, lit(look.rim, 1, 0, ember));
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(ccx, ccy, haloR, 0, Math.PI * 2); ctx.fill();

  const core = ctx.createRadialGradient(ccx, ccy, 0, ccx, ccy, r * 1.05);
  core.addColorStop(0, lit(look.hot, level, 1, ember));
  core.addColorStop(0.45, lit(look.core, level, 1, ember));
  core.addColorStop(1, lit(look.rim, level, 1, ember));
  const [mx, my] = pr.mouth as [number, number];
  const throat = mix(FLESH, look.core, 0.55);
  const gullet = ctx.createRadialGradient(mx, my, 0, mx, my, r * 1.1);
  gullet.addColorStop(0, lit(look.hot, level, 1, ember));
  gullet.addColorStop(0.3, lit(throat, level, 1, ember));
  gullet.addColorStop(1, `rgb(${Math.round(FLESH[0] * 0.6 * 255)},${Math.round(FLESH[1] * 0.6 * 255)},${Math.round(FLESH[2] * 0.6 * 255)})`);

  const [ncx, ncy] = D20_TEX_NUMBER_CENTER;
  const tones = assets.tones;
  let tongueDone = pose.tongue <= 0.02;
  for (const item of pr.items as { kind: number; layer: number; face: number; pts: number[]; lambert: number; depth: number }[]) {
    if (!tongueDone && item.layer === 2) {
      drawTongue(ctx, pr.tongueRoot, pr.tongueTip, r, level, ember);
      tongueDone = true;
    }
    if (item.kind === 2) {
      // Teeth further back are a shade darker.
      const shade = 0.72 + 0.28 * Math.min(1, Math.max(0, (item.depth + 1) / 2));
      ctx.fillStyle = `rgb(${Math.round(BONE[0] * shade * 255)},${Math.round(BONE[1] * shade * 255)},${Math.round(BONE[2] * shade * 255)})`;
      tri(ctx, item.pts); ctx.fill();
      ctx.strokeStyle = "rgba(89,56,46,0.7)";
      ctx.lineWidth = r * 0.012;
      ctx.lineJoin = "round";
      ctx.stroke();
      continue;
    }
    if (item.kind === 1) {
      ctx.fillStyle = gullet;
      tri(ctx, item.pts); ctx.fill();
      continue;
    }
    ctx.fillStyle = core;
    tri(ctx, item.pts); ctx.fill();
    const w = d20ToneWeights(item.lambert);
    ctx.save();
    ctx.transform(...affine(item.pts, assets.texToBary));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    for (let t = 0; t < 3; t++) {
      if (w[t] < 0.004) continue;
      ctx.globalAlpha = t === 0 ? 1 : w[t];
      ctx.drawImage(tones[t], 0, 0, D20_TEX_SIZE, D20_TEX_SIZE);
    }
    ctx.globalAlpha = 1;
    const eye = (M.MIMIC_EYE_FACES as number[]).indexOf(item.face);
    if (eye >= 0) {
      drawEye(ctx, M.MIMIC_EYE_TURNS[eye], eye === 0, pose.blink, look, level, ember);
    } else {
      const label = assets.labels[D20_FACE_NUMBERS[item.face]];
      const g = Math.round(d20NumberGrey(item.lambert, look.numberGreys));
      if (look.numberScale !== 1) {
        ctx.translate(ncx, ncy);
        ctx.scale(look.numberScale, look.numberScale);
        ctx.translate(-ncx, -ncy);
      }
      ctx.font = NUMBER_FONT;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      if (look.numberOutline > 0) {
        ctx.lineJoin = "round";
        ctx.lineWidth = NUMBER_OUTLINE_WIDTH;
        ctx.strokeStyle = `rgba(13,8,10,${look.numberOutline})`;
        ctx.strokeText(label.text, label.x, label.y);
      }
      ctx.fillStyle = `rgb(${g},${g},${g})`;
      ctx.fillText(label.text, label.x, label.y);
      if (label.underline) ctx.fillRect(label.underline[0], label.underline[1], label.underline[2], label.underline[3]);
    }
    ctx.restore();
    if (look.seams > 0) {
      ctx.lineJoin = "round";
      ctx.strokeStyle = lit(look.core, level, Math.min(1, look.seams * 0.7), ember);
      ctx.lineWidth = r * 0.05;
      tri(ctx, item.pts); ctx.stroke();
      ctx.strokeStyle = lit(mix(look.core, look.hot, 0.15), level, Math.min(1, look.seams), ember);
      ctx.lineWidth = r * 0.015;
      ctx.stroke();
    }
  }
  if (!tongueDone) drawTongue(ctx, pr.tongueRoot, pr.tongueTip, r, level, ember);
  ctx.restore();
}
