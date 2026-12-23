// ----------------------------------------------------------------
// The lab assistant (habitBeast/public/lab-assistant.png) plus a hand-wobbled
// comic speech bubble in Bangers — a TS/canvas port of the 6.0 store art
// compositor (habitBeast/store-assets/6.0.0/tools/compose.py), so videos
// carry the same look as the store screenshots.
//
// Positions are fractions of the frame, so a layout works at any aspect.
// Bubble copy follows the app's voice rules: the assistant speaks as a wise
// old Eastern European woman ("ze", "vat", "dahling"), terse, ~6 words.
// ----------------------------------------------------------------
import * as path from "path";
import { MONSTERS_DIR } from "../config";
import { SKRSContext2D, Image, loadImageCached, registerFonts, FONT_BANGERS, easeOutBack, easeInCubic, clamp01 } from "./canvasKit";
import { mulberry32 } from "./rng";

const ASSISTANT_PNG = path.join(MONSTERS_DIR, "lab-assistant.png");
const PAPER = "rgb(232,229,222)";
const INK = "rgb(18,16,14)";

export function loadAssistant(): Promise<Image> {
  return loadImageCached(ASSISTANT_PNG, { trim: true });
}

export interface AssistantPlacement {
  /** Which bottom corner the assistant stands in; she faces into the frame. */
  side: "left" | "right";
  /** Feet line as a fraction of frame height (0.93 = near the bottom). */
  feetY?: number;
  /** Figure height as a fraction of frame height. */
  figH?: number;
  /** Bubble center height as a fraction of frame height. Default: just above her head. */
  bubbleY?: number;
}

export interface AssistantCue extends AssistantPlacement {
  text: string;
  /** Seconds (in the segment's local time) she appears and leaves. */
  start: number;
  end: number;
  seed?: number;
}

/** Draws one cue at local time `t`: she slides up, the bubble pops, both drop away at the end. */
export function drawAssistantCue(ctx: SKRSContext2D, art: Image, cue: AssistantCue, t: number, W: number, H: number): void {
  if (t < cue.start || t > cue.end) return;
  const inT = t - cue.start, outT = cue.end - t;
  const enter = easeOutBack(inT / 0.32);
  const exit = outT < 0.25 ? easeInCubic(1 - outT / 0.25) : 0;
  const pop = easeOutBack((inT - 0.14) / 0.3);
  if (pop <= 0 && enter <= 0) return;

  const flip = cue.side === "right";
  const figH = H * (cue.figH ?? 0.21);
  const figW = (art.width * figH) / art.height;
  const cx = flip ? W - figW * 0.42 - W * 0.02 : figW * 0.42 + W * 0.02;
  const feet = H * (cue.feetY ?? 0.955);
  const slide = (1 - enter) * figH * 1.1 + exit * figH * 1.2;

  const head = drawAssistant(ctx, art, cx, feet + slide, figH, flip);

  // Bubble sits beside-and-above her head, toward the middle of the frame.
  const bw = W * 0.5, bh = H * 0.105;
  const bx = flip ? cx - figW * 0.2 - bw * 0.52 : cx + figW * 0.2 + bw * 0.52;
  const by = H * (cue.bubbleY ?? ((feet - figH) / H - 0.035));
  const s = Math.max(0, pop) * (1 - exit);
  if (s <= 0.01) return;
  // Tail stops short of her head, pointing at it.
  const dx = head[0] - bx, dy = (head[1]) - by, dist = Math.hypot(dx, dy) || 1;
  const gap = Math.min(dist * 0.35, H * 0.04);
  ctx.save();
  ctx.translate(bx, by);
  ctx.scale(s, s);
  ctx.translate(-bx, -by);
  ctx.globalAlpha = clamp01(s * 2);
  drawBubble(ctx, {
    bx, by, bw, bh,
    tail: [head[0] - (dx / dist) * gap, head[1] - (dy / dist) * gap],
    text: cue.text, seed: cue.seed ?? 3, line: Math.max(3, W * 0.0055), tilt: flip ? -3 : 3,
  });
  ctx.restore();
}

/** Places the figure with a soft contact shadow; returns her head point (for a bubble tail). */
export function drawAssistant(ctx: SKRSContext2D, art: Image, cx: number, feet: number, h: number, flip: boolean): [number, number] {
  const w = (art.width * h) / art.height;
  ctx.save();
  ctx.filter = `blur(${Math.max(2, h * 0.02).toFixed(1)}px)`;
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.ellipse(cx, feet - h * 0.01, w * 0.5, h * 0.035, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  if (flip) {
    ctx.translate(cx * 2, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(art, cx - w / 2, feet - h, w, h);
  ctx.restore();
  const hx = flip ? 0.60 : 0.40;
  return [cx - w / 2 + hx * w, feet - h + 0.07 * h];
}

/** Superellipse with a slow hand-drawn wobble (compose.py's bubble_poly). */
function bubblePoints(cx: number, cy: number, w: number, h: number, rng: () => number, steps = 160, exp = 3.2): Array<[number, number]> {
  const ph = Array.from({ length: 4 }, () => rng() * Math.PI * 2);
  const amp = Array.from({ length: 4 }, () => 0.008 + rng() * 0.012);
  const wob = (t: number) => 1 + amp.reduce((s, a, k) => s + a * Math.sin((k + 2) * t + ph[k]), 0);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < steps; i++) {
    const t = (2 * Math.PI * i) / steps;
    const c = Math.cos(t), s = Math.sin(t);
    const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / exp) * (w / 2);
    const y = Math.sign(s) * Math.pow(Math.abs(s), 2 / exp) * (h / 2);
    const r = wob(t);
    pts.push([cx + x * r, cy + y * r]);
  }
  return pts;
}

export interface BubbleOpts {
  bx: number; by: number; bw: number; bh: number;
  tail: [number, number];
  text: string;
  seed?: number;
  line?: number;
  tilt?: number;
  tailBend?: number;
}

/** Paper bubble + curved tail with an ink outline, auto-fit Bangers lettering. */
export function drawBubble(ctx: SKRSContext2D, o: BubbleOpts): void {
  registerFonts();
  const { bx, by, bw, bh } = o;
  const [tx, ty] = o.tail;
  const line = o.line ?? 7;

  // Tail: a curved wedge from inside the bubble to the tip.
  const ang = Math.atan2(ty - by, tx - bx);
  const baseR = Math.min(bw, bh) * 0.28;
  const perp = ang + Math.PI / 2;
  const half = Math.min(bw, bh) * 0.11;
  const bcx = bx + Math.cos(ang) * baseR, bcy = by + Math.sin(ang) * baseR;
  const b1: [number, number] = [bcx + Math.cos(perp) * half, bcy + Math.sin(perp) * half];
  const b2: [number, number] = [bcx - Math.cos(perp) * half, bcy - Math.sin(perp) * half];
  const bend = o.tailBend ?? 0.18;
  const mid: [number, number] = [(bcx + tx) / 2 + Math.cos(perp) * half * bend * 6, (bcy + ty) / 2 + Math.sin(perp) * half * bend * 6];

  const pts = bubblePoints(bx, by, bw, bh, mulberry32(o.seed ?? 3));
  const traceBubble = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
    ctx.closePath();
  };
  const traceTail = () => {
    ctx.beginPath();
    ctx.moveTo(b1[0], b1[1]);
    ctx.quadraticCurveTo(mid[0], mid[1], tx, ty);
    ctx.quadraticCurveTo(mid[0], mid[1], b2[0], b2[1]);
    ctx.closePath();
  };
  ctx.save();
  ctx.lineJoin = "round";
  // Outline = stroke both shapes at twice the line width, then paper over the
  // inner halves — compose.py's dilate-then-fill. Filled one shape at a time:
  // as one path, the bubble and tail wind opposite ways and their overlap
  // would stay unfilled, leaving the tail's edges drawn through the text.
  ctx.lineWidth = line * 2;
  ctx.strokeStyle = INK;
  traceBubble(); ctx.stroke();
  traceTail(); ctx.stroke();
  ctx.fillStyle = PAPER;
  traceBubble(); ctx.fill();
  traceTail(); ctx.fill();

  // Lettering: uppercase Bangers, shrunk until it fits the bubble's middle.
  const words = o.text.toUpperCase();
  let size = bh * 0.42;
  let lines: string[] = [];
  const fits = () => {
    ctx.font = `${size}px "${FONT_BANGERS}"`;
    lines = balancedLines(ctx, words, bw * 0.8);
    const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
    return widest <= bw * 0.8 && size * 1.02 * lines.length <= bh * 0.78;
  };
  while (!fits() && size > 10) size -= 1.5;
  ctx.translate(bx, by);
  ctx.rotate((-(o.tilt ?? 3) * Math.PI) / 180);
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lh = size * 1.02;
  lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh + size * 0.04));
  ctx.restore();
}

/** Splits text into the fewest lines that fit `maxW`, balancing their lengths. "|" forces a break. */
function balancedLines(ctx: SKRSContext2D, text: string, maxW: number): string[] {
  if (text.includes("|")) return text.split("|").map(s => s.trim()).filter(Boolean);
  const words = text.split(/\s+/).filter(Boolean);
  for (let n = 1; n <= Math.min(4, words.length); n++) {
    const target = text.length / n;
    const out: string[] = [];
    let cur = "";
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (cur && cand.length > target * 1.15 && out.length < n - 1) { out.push(cur); cur = w; }
      else cur = cand;
    }
    if (cur) out.push(cur);
    if (out.every(l => ctx.measureText(l).width <= maxW)) return out;
  }
  return words.length > 4 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : words;
}
