// ----------------------------------------------------------------
// Burned-in captions for the people bites: most feeds autoplay muted, so
// every spoken word is on screen. Short groups (a few words), the word being
// said lit gold, each group popping in as it starts: Bangers + ink stroke to
// match the rest of the video's comic type.
// ----------------------------------------------------------------
import { SKRSContext2D, clamp01, easeOutBack, registerFonts, FONT_BANGERS } from "../utils/canvasKit";
import type { Word } from "./people";

interface Group { words: Word[]; start: number; end: number }

/** Splits words into caption groups: at sentence breaks, or ~3 words / 16 letters. */
export function captionGroups(words: Word[]): Group[] {
  const groups: Group[] = [];
  let cur: Word[] = [];
  const flush = () => { if (cur.length) groups.push({ words: cur, start: cur[0].s, end: cur[cur.length - 1].e }); cur = []; };
  for (const w of words) {
    cur.push(w);
    const letters = cur.reduce((n, x) => n + x.w.length, 0);
    if (/[.!?,]$/.test(w.w) || cur.length >= 3 || letters >= 16) flush();
  }
  flush();
  // Each group holds until the next starts (or a beat past its last word).
  groups.forEach((g, i) => { g.end = groups[i + 1] ? groups[i + 1].start : g.end + 0.4; });
  return groups;
}

/** Draws the caption group live at `t` (seconds into the bite's words). */
export function drawCaptions(ctx: SKRSContext2D, groups: Group[], t: number, W: number, H: number, opts: { y?: number; alpha?: number } = {}): void {
  const g = groups.find(x => t >= x.start - 0.06 && t < x.end);
  if (!g) return;
  registerFonts();
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const y = opts.y ?? H * (portrait ? 0.7 : W / H < 1.2 ? 0.8 : 0.84);
  let size = unit * (portrait ? 0.095 : 0.08);
  const text = g.words.map(w => clean(w.w));
  ctx.save();
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const space = size * 0.28;
  const maxW = W * 0.9;
  let widths = text.map(s => ctx.measureText(s).width);
  let total = widths.reduce((a, b) => a + b, 0) + space * (text.length - 1);
  if (total > maxW) {
    size *= maxW / total;
    ctx.font = `${size}px "${FONT_BANGERS}"`;
    widths = text.map(s => ctx.measureText(s).width);
    total = widths.reduce((a, b) => a + b, 0) + space * (text.length - 1);
  }
  const pop = Math.max(0.01, easeOutBack(clamp01((t - g.start + 0.06) / 0.18)));
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.translate(W / 2, y);
  ctx.scale(pop, pop);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  let x = -total / 2;
  g.words.forEach((w, i) => {
    const on = t >= w.s - 0.03 && t < (g.words[i + 1]?.s ?? g.end);
    const k = on ? 1.08 : 1;
    ctx.save();
    ctx.translate(x + widths[i] / 2, 0);
    ctx.scale(k, k);
    ctx.lineWidth = size * 0.2;
    ctx.strokeStyle = "#120f0e";
    ctx.strokeText(text[i], -widths[i] / 2, 0);
    ctx.fillStyle = on ? "#FFE566" : "#FFFFFF";
    ctx.fillText(text[i], -widths[i] / 2, 0);
    ctx.restore();
    x += widths[i] + space;
  });
  ctx.restore();
}

/** Caption words in caps, trailing commas dropped (the group break already reads as the pause). */
const clean = (w: string) => w.replace(/,$/, "").toUpperCase();
