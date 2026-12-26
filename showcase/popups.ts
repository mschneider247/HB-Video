// ----------------------------------------------------------------
// Popups that teach the game to someone who's never seen it: a habit gets
// ticked off, XP flies, the bar fills, LEVEL UP!, something unlocks.
//
// Two looks, on purpose:
//   - app-styled pieces (the habit chip, the XP bar) copy the app's own
//     Home UI (dark chip, category-coloured border, gold LEVEL label), so a
//     viewer who installs sees the same thing;
//   - comic pieces (LEVEL UP burst, paper stickers, XP numbers) share the
//     lab assistant's paper + ink + Bangers look.
// Category colours come from the app's CATEGORY_COLORS at runtime.
// ----------------------------------------------------------------
import { SKRSContext2D, drawPopText, clamp01, easeOutBack, easeOutExpo, easeInCubic, registerFonts, FONT_BANGERS } from "../utils/canvasKit";

export type HabitCat = "exercise" | "generalHealth" | "cleanliness" | "community" | "creativity" | "mentalHealth";

/** Mirrors CATEGORY_COLORS in habitBeast/src/constants/collections.ts (overwritten from the live app by setCategoryColors). */
let CAT_COLOR: Record<HabitCat, string> = {
  exercise: "#E8612C", generalHealth: "#3DAA6B", cleanliness: "#4A9FD4",
  community: "#9B5ED4", creativity: "#E8C84A", mentalHealth: "#4DB6AC",
};
export const CAT_ABBR: Record<HabitCat, string> = {
  exercise: "EX", generalHealth: "GH", cleanliness: "CL", community: "CO", creativity: "CR", mentalHealth: "MH",
};
export function setCategoryColors(colors: Record<string, string> | undefined): void {
  if (colors) CAT_COLOR = { ...CAT_COLOR, ...colors } as Record<HabitCat, string>;
}
export const catColor = (c: HabitCat) => CAT_COLOR[c];

/** Everyday habits for the toasts (names as the app's catalog shortens them). */
export const SAMPLE_HABITS: { name: string; cat: HabitCat }[] = [
  { name: "Walk", cat: "exercise" }, { name: "Stretch", cat: "exercise" }, { name: "Run", cat: "exercise" },
  { name: "Vitamins", cat: "generalHealth" }, { name: "Drink Water", cat: "generalHealth" },
  { name: "Dishes", cat: "cleanliness" }, { name: "Make Bed", cat: "cleanliness" }, { name: "Laundry", cat: "cleanliness" },
  { name: "Call Family", cat: "community" }, { name: "Text Friend", cat: "community" },
  { name: "Journal", cat: "creativity" }, { name: "Art Time", cat: "creativity" },
  { name: "Read", cat: "mentalHealth" }, { name: "Gratitude", cat: "mentalHealth" }, { name: "Meditate", cat: "mentalHealth" },
];

const PAPER = "rgb(232,229,222)";
const INK = "rgb(18,16,14)";
const GOLD = "#E8C84A";

/** Ink-and-paper tag, slapped on at a tilt: "AQUARIUM UNLOCKED", "LV 40". */
export function drawSticker(ctx: SKRSContext2D, o: {
  x: number; y: number; text: string; t: number; life?: number; unit: number; tilt?: number; size?: number; color?: string; paper?: string;
}): void {
  const life = o.life ?? 99;
  if (o.t < 0 || o.t > life) return;
  registerFonts();
  const k = o.unit / 1080;
  const size = (o.size ?? 52) * k;
  const pop = Math.max(0.01, easeOutBack(clamp01(o.t / 0.26)));
  const out = clamp01((life - o.t) / 0.2);
  ctx.save();
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const tw = ctx.measureText(o.text.toUpperCase()).width;
  const w = tw + 54 * k, h = size + 34 * k;
  ctx.translate(o.x, o.y);
  ctx.rotate(((o.tilt ?? -4) * Math.PI) / 180);
  ctx.scale(pop, pop);
  ctx.globalAlpha = out;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath(); ctx.roundRect(-w / 2 + 7 * k, -h / 2 + 9 * k, w, h, 10 * k); ctx.fill();
  ctx.fillStyle = o.paper ?? PAPER;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6 * k;
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 10 * k); ctx.fill(); ctx.stroke();
  ctx.fillStyle = o.color ?? INK;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(o.text.toUpperCase(), 0, 3 * k);
  ctx.restore();
}

/** A habit chip like Home's, sliding in from the side; its box ticks, then +XP pops off it. */
export function drawHabitToast(ctx: SKRSContext2D, o: {
  x: number; y: number; name: string; cat: HabitCat; xp: number; t: number; life: number; unit: number; from?: "left" | "right";
}): void {
  if (o.t < 0 || o.t > o.life) return;
  registerFonts();
  const k = o.unit / 1080;
  const color = CAT_COLOR[o.cat];
  const size = 50 * k;
  ctx.save();
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const nameW = ctx.measureText(o.name.toUpperCase()).width;
  const h = 104 * k, badge = 70 * k, box = 56 * k;
  const w = 36 * k + badge + 22 * k + nameW + 30 * k + box + 30 * k;
  const dir = o.from === "right" ? 1 : -1;
  const slideIn = easeOutExpo(o.t / 0.38);
  const slideOut = easeInCubic(clamp01((o.t - (o.life - 0.28)) / 0.28));
  const dx = dir * (1 - slideIn) * (w + 200 * k) + dir * slideOut * (w + 200 * k);
  const left = o.x - w / 2 + dx, top = o.y - h / 2;
  // Chip.
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath(); ctx.roundRect(left + 6 * k, top + 10 * k, w, h, 18 * k); ctx.fill();
  ctx.fillStyle = "rgba(16,20,17,0.94)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 6 * k;
  ctx.beginPath(); ctx.roundRect(left, top, w, h, 18 * k); ctx.fill(); ctx.stroke();
  // Category badge.
  const bx = left + 36 * k, by = o.y - badge / 2;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.18;
  ctx.beginPath(); ctx.roundRect(bx, by, badge, badge, 14 * k); ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color; ctx.lineWidth = 3.5 * k;
  ctx.beginPath(); ctx.roundRect(bx, by, badge, badge, 14 * k); ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = `${34 * k}px "${FONT_BANGERS}"`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(CAT_ABBR[o.cat], bx + badge / 2, o.y + 2 * k);
  // Name.
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  ctx.textAlign = "left";
  ctx.fillStyle = "#F2EFE6";
  ctx.fillText(o.name.toUpperCase(), bx + badge + 22 * k, o.y + 3 * k);
  // Checkbox: ticks at 0.42s with a drawn check.
  const cx0 = left + w - 30 * k - box, cy0 = o.y - box / 2;
  const tick = clamp01((o.t - 0.42) / 0.18);
  const boxPop = 1 + 0.25 * Math.sin(Math.PI * clamp01((o.t - 0.42) / 0.22));
  ctx.save();
  ctx.translate(cx0 + box / 2, o.y);
  ctx.scale(boxPop, boxPop);
  ctx.translate(-(cx0 + box / 2), -o.y);
  ctx.fillStyle = tick > 0 ? color : "rgba(255,255,255,0.06)";
  ctx.strokeStyle = tick > 0 ? color : "rgba(242,239,230,0.6)";
  ctx.lineWidth = 4 * k;
  ctx.beginPath(); ctx.roundRect(cx0, cy0, box, box, 10 * k); ctx.fill(); ctx.stroke();
  if (tick > 0) {
    const p1 = [cx0 + box * 0.22, o.y + box * 0.02], p2 = [cx0 + box * 0.43, o.y + box * 0.22], p3 = [cx0 + box * 0.8, o.y - box * 0.24];
    ctx.strokeStyle = "#101411"; ctx.lineWidth = 8 * k; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p1[0], p1[1]);
    if (tick < 0.45) ctx.lineTo(p1[0] + (p2[0] - p1[0]) * tick / 0.45, p1[1] + (p2[1] - p1[1]) * tick / 0.45);
    else { ctx.lineTo(p2[0], p2[1]); const u = (tick - 0.45) / 0.55; ctx.lineTo(p2[0] + (p3[0] - p2[0]) * u, p2[1] + (p3[1] - p2[1]) * u); }
    ctx.stroke();
  }
  ctx.restore();
  ctx.restore();
  // +XP rises off the box.
  drawXpPop(ctx, cx0 + box / 2 + dx, top - 10 * k, o.xp, o.t - 0.5, o.unit);
}

/** "+12 XP" rising and fading, with a couple of sparkles. */
export function drawXpPop(ctx: SKRSContext2D, x: number, y: number, xp: number, t: number, unit: number, label = "XP"): void {
  if (t < 0 || t > 1.0) return;
  const k = unit / 1080;
  const rise = easeOutExpo(t / 0.9) * 90 * k;
  const fade = clamp01((1.0 - t) / 0.3);
  drawPopText(ctx, `+${xp} ${label}`, { x, y: y - rise, size: 62 * k, maxW: 500 * k, appear: (t / 0.22) * fade, color: GOLD, tilt: -4 });
  drawSparkles(ctx, x, y - rise, 70 * k, t, fade);
}

function drawSparkles(ctx: SKRSContext2D, x: number, y: number, r: number, t: number, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#FFF4C2";
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7 + 0.4;
    const d = r * (0.9 + 0.5 * easeOutExpo(t / 0.6));
    const s = (8 + 6 * Math.sin(t * 14 + i)) * (r / 70);
    star4(ctx, x + Math.cos(a) * d * 1.4, y + Math.sin(a) * d * 0.7, s);
  }
  ctx.restore();
}

function star4(ctx: SKRSContext2D, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.fill();
}

/** Home's top bar: gold "LEVEL 9", a thin XP bar, the XP count. `frac` 0–1. */
export function drawXpBar(ctx: SKRSContext2D, o: {
  x: number; y: number; w: number; level: number; frac: number; unit: number; appear: number; flash?: number; xpLabel?: string;
}): void {
  if (o.appear <= 0) return;
  registerFonts();
  const k = o.unit / 1080;
  const a = clamp01(o.appear);
  const h = 16 * k;
  const slide = (1 - easeOutExpo(a)) * -60 * k;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(0, slide);
  ctx.font = `${44 * k}px "${FONT_BANGERS}"`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  ctx.lineWidth = 8 * k; ctx.strokeStyle = INK;
  ctx.strokeText(`LEVEL ${o.level}`, o.x, o.y - 14 * k);
  ctx.fillStyle = GOLD;
  ctx.fillText(`LEVEL ${o.level}`, o.x, o.y - 14 * k);
  if (o.xpLabel) {
    ctx.textAlign = "right";
    ctx.font = `${34 * k}px "${FONT_BANGERS}"`;
    ctx.strokeText(o.xpLabel, o.x + o.w, o.y - 14 * k);
    ctx.fillStyle = "#F2EFE6";
    ctx.fillText(o.xpLabel, o.x + o.w, o.y - 14 * k);
  }
  ctx.fillStyle = "rgba(10,12,10,0.8)";
  ctx.strokeStyle = "rgba(232,200,74,0.55)";
  ctx.lineWidth = 3 * k;
  ctx.beginPath(); ctx.roundRect(o.x, o.y, o.w, h, h / 2); ctx.fill(); ctx.stroke();
  const fw = Math.max(h, o.w * clamp01(o.frac));
  if (o.frac > 0.002) {
    const g = ctx.createLinearGradient(o.x, 0, o.x + fw, 0);
    g.addColorStop(0, "#B8901E"); g.addColorStop(1, "#FFE27A");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(o.x, o.y, fw, h, h / 2); ctx.fill();
  }
  if (o.flash && o.flash > 0) {
    ctx.fillStyle = `rgba(255,248,210,${0.9 * o.flash})`;
    ctx.beginPath(); ctx.roundRect(o.x - 4 * k, o.y - 4 * k, o.w + 8 * k, h + 8 * k, h); ctx.fill();
  }
  ctx.restore();
}

/** LEVEL UP!: a comic starburst slams in behind the words, an unlock tag hangs under it. */
export function drawLevelUp(ctx: SKRSContext2D, o: {
  x: number; y: number; level: number; t: number; life?: number; unit: number; accent: string; unlock?: string;
}): void {
  const life = o.life ?? 1.5;
  if (o.t < 0 || o.t > life) return;
  registerFonts();
  const k = o.unit / 1080;
  const pop = Math.max(0.01, easeOutBack(clamp01(o.t / 0.3)));
  const out = clamp01((life - o.t) / 0.22);
  const r = 300 * k;
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.globalAlpha = out;
  ctx.scale(pop, pop);
  ctx.rotate(o.t * 0.35);
  for (const [rr, col] of [[r * 1.06, INK], [r, GOLD], [r * 0.8, o.accent]] as [number, string][]) {
    ctx.fillStyle = col;
    ctx.beginPath();
    const n = 14;
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2;
      const d = i % 2 ? rr * 0.66 : rr * (i % 4 ? 0.95 : 1.05);
      i ? ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d * 0.72) : ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d * 0.72);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  drawPopText(ctx, "LEVEL UP!", { x: o.x, y: o.y - 30 * k, size: 128 * k, maxW: o.unit * 0.8, appear: (o.t / 0.3) * out, color: "#FFFFFF", tilt: -5 });
  drawPopText(ctx, `LV ${o.level}`, { x: o.x, y: o.y + 80 * k, size: 70 * k, maxW: o.unit * 0.5, appear: ((o.t - 0.12) / 0.3) * out, color: GOLD, tilt: -5 });
  if (o.unlock) drawSticker(ctx, { x: o.x + 20 * k, y: o.y + r * 0.95, text: o.unlock, t: o.t - 0.35, life: life - 0.35, unit: o.unit, tilt: 4, size: 46 });
}

/** A fingertip tap: a soft press dot and a ring rolling out. */
export function drawTap(ctx: SKRSContext2D, x: number, y: number, t: number, unit: number): void {
  if (t < 0 || t > 0.6) return;
  const k = unit / 1080;
  ctx.save();
  const press = t < 0.12 ? t / 0.12 : clamp01(1 - (t - 0.12) / 0.3);
  ctx.fillStyle = `rgba(255,255,255,${0.55 * press})`;
  ctx.beginPath(); ctx.arc(x, y, 44 * k * (0.7 + 0.3 * press), 0, Math.PI * 2); ctx.fill();
  const ring = clamp01(t / 0.55);
  ctx.strokeStyle = `rgba(255,255,255,${0.85 * (1 - ring)})`;
  ctx.lineWidth = 7 * k * (1 - ring) + 1;
  ctx.beginPath(); ctx.arc(x, y, (44 + 90 * easeOutExpo(ring)) * k, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
