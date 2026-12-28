// ----------------------------------------------------------------
// 🖼️ The issue's images. Each is a busy poster that tells one beat of the
// story (LabReport/issues/*.json `pages`), so a post carries a few
// pictures worth stopping on instead of one per section:
//
//   cover  the masthead, Swollotto's pixel hero on a taped polaroid, and an
//          ink arrow to the whole roster posing now. The story in one look.
//   then   the old screenshots next to the first hand-drawn monsters, with a
//          strip of tape saying how long it took.
//   road   every release as a stop on a board-game path, START to YOU ARE
//          HERE, with Iggs standing at the end of the road like a game piece.
//   now    the month's star and Iggs mid-move. Iggs is onion-skinned like an
//          animator's frames: the still image shows that the rigs move.
//          Lab-diagram callouts on what's new, a rubber stamp, and the sign-off.
//
// Each page is drawn once at the render's size. post.ts writes the words
// around them from the same page entries.
// ----------------------------------------------------------------
import { createCanvas, Canvas } from "@napi-rs/canvas";
import { SKRSContext2D, Image, drawPopText, registerFonts, FONT_BANGERS, FONT_PLAYFAIR, wrapForWidth } from "../utils/canvasKit";
import { mulberry32, shuffle } from "../utils/rng";
import { drawSticker } from "../showcase/popups";
import { loadAppRig } from "../rig/appRig";
import { RigLayer } from "../rig/layer";
import { rigRoster, RigMonster } from "../rig/outfits";
import { boxTop, rigScaleFor, drawFloorLight } from "../showcase/rigStage";
import { HERO } from "../showcase/hero";
import { DEFAULT_CTA, END_CARD_TAG, END_CARD_STORES } from "../constants";
import { Presenter, presenterLayout, PresenterMode } from "./presenter";
import { ReportCtx, drawStage, drawFront, drawHeader, drawPaperCard, drawSpecimen, drawPhoto, inkText, loadRef, INK, PAPER, GOLD } from "./kit";
import { Page, PageType, Callout, Crop, Milestone, REPORT_NAME, monthLabel, milestonesFor } from "./issue";
import { standee, rosterLineup, Standee, POSES } from "./rigSlides";

type Of<T extends PageType> = Extract<Page, { type: T }>;
type Pt = [number, number];

/** One of the issue's images, ready to draw. */
export interface PageImage { name: string; caption: string; type: PageType; draw(ctx: SKRSContext2D): Promise<void> }

const wideOf = (k: ReportCtx) => k.W / k.H > 1.3;
const unitOf = (k: ReportCtx) => Math.min(k.W, k.H);

export function buildPage(k: ReportCtx, p: Page): Promise<PageImage> {
  switch (p.type) {
    case "cover": return buildCover(k, p);
    case "then": return buildThen(k, p);
    case "road": return buildRoad(k, p);
    case "now": return buildNow(k, p);
  }
}

// ---------------------------------------------------------------- shared

/** Her, standing, with the page's line fully up in its bubble (nothing when the page has no line). */
async function hostFor(k: ReportCtx, say: string | undefined, mode: PresenterMode, salt: number): Promise<{ draw(ctx: SKRSContext2D): void }> {
  if (!say) return { draw: () => {} };
  const pres = await Presenter.create({ W: k.W, H: k.H, lines: [{ text: say, at: 0, end: 99 }], mode, enterAt: -1, hat: k.season.id === "winter", seed: k.seed + salt });
  return { draw: ctx => pres.draw(ctx, 0.6, k.T0 + 0.6) };
}

/** An image ref, cropped to [x, y, w, h] if asked. */
async function cropped(ref: string, crop?: Crop): Promise<Image | Canvas> {
  const img = await loadRef(ref);
  if (!crop) return img;
  const [x, y, w, h] = crop;
  const c = createCanvas(w, h);
  c.getContext("2d").drawImage(img, x, y, w, h, 0, 0, w, h);
  return c;
}

/** The rig monster with this id or name. */
function monsterOf(roster: RigMonster[], key: string): RigMonster {
  const m = roster.find(r => r.id === key || r.name.toLowerCase() === key.toLowerCase());
  if (!m) throw new Error(`No rigged monster "${key}" (try: ${roster.map(r => `${r.id} ${r.name}`).join(", ")}).`);
  return m;
}

/** A hand-inked arrow from `a` to `b`, bowed sideways by `bend` (a fraction of its length): paper with an ink outline, like the bubbles. */
function inkArrow(ctx: SKRSContext2D, a: Pt, b: Pt, o: { bend?: number; unit: number; color?: string }): void {
  const k = o.unit / 1080;
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
  const bend = o.bend ?? 0.25;
  const c: Pt = [(a[0] + b[0]) / 2 - (dy / len) * len * bend, (a[1] + b[1]) / 2 + (dx / len) * len * bend];
  // Stop the shaft short of the tip so the head sits on it cleanly.
  const ang = Math.atan2(b[1] - c[1], b[0] - c[0]);
  const head = 34 * k;
  const end: Pt = [b[0] - Math.cos(ang) * head * 0.7, b[1] - Math.sin(ang) * head * 0.7];
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [w, col] of [[16 * k, INK], [8 * k, o.color ?? PAPER]] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(...a); ctx.quadraticCurveTo(...c, ...end); ctx.stroke();
  }
  ctx.translate(...b);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(-head, -head * 0.62); ctx.lineTo(-head * 0.78, 0); ctx.lineTo(-head, head * 0.62); ctx.closePath();
  ctx.fillStyle = o.color ?? PAPER; ctx.strokeStyle = INK; ctx.lineWidth = 5 * k;
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** A strip of masking tape, centred on (x, y), `w` long, turned `tilt` degrees, with torn ends; optional lettering. */
function tape(ctx: SKRSContext2D, x: number, y: number, w: number, tilt: number, unit: number, text?: string): void {
  const k = unit / 1080;
  const h = text ? 54 * k : 40 * k;
  let width = w;
  registerFonts();
  if (text) {
    ctx.font = `${h * 0.62}px "${FONT_BANGERS}"`;
    width = Math.max(w, ctx.measureText(text.toUpperCase()).width + h * 1.1);
  }
  const rng = mulberry32(Math.round(x * 7 + y * 13));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((tilt * Math.PI) / 180);
  ctx.beginPath();
  const teeth = 5;
  ctx.moveTo(-width / 2, -h / 2);
  ctx.lineTo(width / 2, -h / 2);
  for (let i = 1; i <= teeth; i++) ctx.lineTo(width / 2 + (i % 2 ? 1 : -1) * (3 + rng() * 5) * k, -h / 2 + (h * i) / teeth);
  ctx.lineTo(-width / 2, h / 2);
  for (let i = teeth - 1; i >= 0; i--) ctx.lineTo(-width / 2 + (i % 2 ? -1 : 1) * (3 + rng() * 5) * k, -h / 2 + (h * i) / teeth);
  ctx.closePath();
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.save(); ctx.translate(4 * k, 6 * k); ctx.fill(); ctx.restore();
  ctx.fillStyle = "rgba(238,224,182,0.93)";
  ctx.fill();
  if (text) {
    ctx.fillStyle = INK; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text.toUpperCase(), 0, 2 * k);
  }
  ctx.restore();
}

/** A rubber stamp: two rings, big lettering, a small line under it, and the gaps a real stamp leaves. */
function stamp(ctx: SKRSContext2D, text: string, sub: string, cx: number, cy: number, r: number, tilt: number, color: string): void {
  registerFonts();
  const size = Math.ceil(r * 2.3);
  const c = createCanvas(size, size);
  const s = c.getContext("2d");
  s.translate(size / 2, size / 2);
  s.strokeStyle = color; s.fillStyle = color;
  s.lineWidth = r * 0.07;
  s.beginPath(); s.arc(0, 0, r, 0, Math.PI * 2); s.stroke();
  s.lineWidth = r * 0.03;
  s.beginPath(); s.arc(0, 0, r * 0.86, 0, Math.PI * 2); s.stroke();
  s.textAlign = "center"; s.textBaseline = "middle";
  const words = text.toUpperCase().split(/\s+/);
  const big = r * (words.length > 1 ? 0.5 : 0.62);
  s.font = `${big}px "${FONT_BANGERS}"`;
  words.forEach((w, i) => s.fillText(w, 0, (i - (words.length - 1) / 2) * big * 0.92 - r * 0.08));
  if (sub) {
    s.font = `${r * 0.16}px "${FONT_BANGERS}"`;
    s.fillText(sub.toUpperCase(), 0, r * 0.62);
  }
  // Where the ink didn't take.
  const rng = mulberry32(Math.round(cx + cy));
  s.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 140; i++) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * r * 1.05;
    s.globalAlpha = 0.35 + rng() * 0.65;
    s.beginPath(); s.arc(Math.cos(a) * d, Math.sin(a) * d, r * (0.008 + rng() * 0.03), 0, Math.PI * 2); s.fill();
  }
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((tilt * Math.PI) / 180);
  ctx.globalAlpha = 0.92;
  ctx.drawImage(c, -size / 2, -size / 2);
  ctx.restore();
}

/** A label on paper, an ink leader line to `anchor`, and a dot where it lands. */
function callout(ctx: SKRSContext2D, text: string, anchor: Pt, label: Pt, o: { unit: number; accent: string; maxW: number; tilt?: number }): void {
  registerFonts();
  const k = o.unit / 1080;
  const size = 34 * k;
  const lines = wrapForWidth(ctx, text.toUpperCase(), size, o.maxW);
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const tw = Math.max(...lines.map(l => ctx.measureText(l).width));
  const pad = 14 * k, lh = size * 1.02;
  const w = tw + pad * 2, h = lines.length * lh + pad * 1.4;
  // The leader leaves from the label's side nearest the anchor, with one elbow.
  const fromRight = anchor[0] > label[0];
  const start: Pt = [label[0] + (fromRight ? w / 2 : -w / 2), label[1]];
  const elbow: Pt = [start[0] + (fromRight ? 1 : -1) * Math.min(40 * k, Math.abs(anchor[0] - start[0]) * 0.4), label[1]];
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const [lw, col] of [[9 * k, INK], [4 * k, PAPER]] as const) {
    ctx.strokeStyle = col; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(...start); ctx.lineTo(...elbow); ctx.lineTo(...anchor); ctx.stroke();
  }
  ctx.fillStyle = o.accent; ctx.strokeStyle = INK; ctx.lineWidth = 4 * k;
  ctx.beginPath(); ctx.arc(anchor[0], anchor[1], 11 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.translate(label[0], label[1]);
  ctx.rotate(((o.tilt ?? 0) * Math.PI) / 180);
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath(); ctx.roundRect(-w / 2 + 6 * k, -h / 2 + 8 * k, w, h, 10 * k); ctx.fill();
  ctx.fillStyle = PAPER; ctx.strokeStyle = INK; ctx.lineWidth = 5 * k;
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, 10 * k); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * lh + 2 * k));
  ctx.restore();
}

/** An image cover-fit into a rect (anchored near the top for tall screenshots: their header is the interesting part). */
function drawCover(c: SKRSContext2D, img: Image, x: number, y: number, w: number, h: number): void {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s, sh = h / s;
  const tall = img.height / img.width > 1.3;
  c.drawImage(img, (img.width - sw) / 2, (img.height - sh) * (tall ? 0.12 : 0.5), sw, sh, x, y, w, h);
}

/** Draws rig actors, each at its own time, in one pass over the frame (`alpha` < 1 for ghosts). */
function drawActors(layer: RigLayer, ctx: SKRSContext2D, list: { st: Standee; t: number }[], alpha = 1): void {
  layer.begin();
  for (const { st, t } of list) layer.draw(st.actor, t, st.x - st.w / 2, boxTop(st.feetY, st.w, st.ground), st.w);
  layer.composite(ctx, alpha);
}

type Box = { x: number; y: number; w: number; h: number };

/** A drawn monster's solid pixels (its soft floor shadow left out), sampled every other pixel. */
interface Ink { box: Box; solid(x: number, y: number): boolean }

function inkOf(c: Canvas): Ink | null {
  const { width: W, height: H } = c;
  const d = c.getContext("2d").getImageData(0, 0, W, H).data;
  const solid = (x: number, y: number) => d[(Math.round(y) * W + Math.round(x)) * 4 + 3] > 220;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      if (!solid(x, y)) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, solid };
}

/**
 * Where a monster's head, arms, legs and feet are, on its left side (callouts come from the
 * left). Arms are found, not guessed: the leftmost solid point in the upper body, nudged onto
 * the limb, so the dot lands on a hand whether it's up, out or down.
 */
function partIn(ink: Ink, at: Callout["at"]): Pt {
  const b = ink.box;
  if (at === "arms") {
    for (let x = b.x; x < b.x + b.w * 0.5; x += 2) {
      for (let y = b.y; y < b.y + b.h * 0.6; y += 2) if (ink.solid(x, y)) return [x + b.w * 0.05, y + b.h * 0.03];
    }
  }
  switch (at) {
    case "head": return [b.x + b.w * 0.42, b.y + b.h * 0.14];
    case "arms": return [b.x + b.w * 0.16, b.y + b.h * 0.42];
    case "legs": return [b.x + b.w * 0.36, b.y + b.h * 0.74];
    case "feet": return [b.x + b.w * 0.28, b.y + b.h * 0.9];
  }
}

// ---------------------------------------------------------------- cover

async function buildCover(k: ReportCtx, p: Of<"cover">): Promise<PageImage> {
  const { W, H, issue, season } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const rt = await loadAppRig();
  const { everyone } = rosterLineup(k, rt,
    wide ? { x0: W * 0.4, x1: W * 0.9, feet: H * 0.7 } : { x0: W * 0.18, x1: W * 0.82, feet: H * 0.585 },
    wide ? { x0: W * 0.35, x1: W * 0.95, feet: H * 0.98 } : { x0: W * 0.11, x1: W * 0.89, feet: H * 0.79 },
    wide ? H * 0.4 : W * 0.29);
  const rng = mulberry32(k.seed ^ 0xc0e7);
  const poses = shuffle(POSES, rng);
  everyone.forEach((st, i) => st.actor.playNamed(poses[i % poses.length], rng() * 0.12));
  const POSE_AT = 0.66;
  const layer = new RigLayer(rt, W, H, rigScaleFor(Math.max(...everyone.map(e => e.w))));
  const then = p.then ? await cropped(p.then.src, p.then.crop) : null;
  const host = await hostFor(k, p.say, "corner", 11);

  const card = wide ? { cx: W * 0.64, cy: H * 0.19, w: W * 0.56, h: H * 0.3 } : { cx: W * 0.565, cy: H * 0.17, w: W * 0.78, h: H * 0.28 };
  const photo = wide ? { cx: W * 0.17, cy: H * 0.22, h: H * 0.3, tilt: -7 } : { cx: W * 0.115, cy: H * 0.19, h: H * 0.2, tilt: -9 };
  const arrowFrom: Pt = wide ? [W * 0.22, H * 0.39] : [W * 0.15, H * 0.3];
  const arrowTo: Pt = wide ? [W * 0.36, H * 0.52] : [W * 0.27, H * 0.42];
  const nowTag: Pt = wide ? [W * 0.9, H * 0.42] : [W * 0.84, H * 0.38];

  return {
    name: "cover", type: "cover", caption: `${REPORT_NAME} #${issue.number}: ${issue.title}`,
    async draw(ctx) {
      drawStage(ctx, k, 1.5, { dim: 0.2 });
      drawPaperCard(ctx, { cx: card.cx, cy: card.cy, w: card.w, h: card.h, tilt: -1.5, unit }, (c, w, h) => {
        inkText(c, `ISSUE ${issue.number} · ${monthLabel(issue.month)}`, { x: w / 2, y: h * 0.09, size: h * 0.1, maxW: w * 0.86, align: "center", maxLines: 1, color: "rgba(18,16,14,0.65)" });
        rule(c, w, h * 0.25, unit);
        nameplate(c, "The Lab Report", w / 2, h * 0.5, h * 0.3, w * 0.88);
        rule(c, w, h * 0.73, unit);
        inkText(c, "HABITBEAST · NEWS FROM THE LAB", { x: w / 2, y: h * 0.8, size: h * 0.075, maxW: w * 0.86, align: "center", maxLines: 1, color: "rgba(18,16,14,0.55)" });
      });
      for (const st of everyone) drawFloorLight(ctx, st.x, st.feetY, st.w, k.lab, 0.35);
      drawActors(layer, ctx, everyone.map(st => ({ st, t: POSE_AT })));
      // The title slaps on over the crowd's heads, the season's greeting on the card's corner.
      drawPopText(ctx, issue.title, { x: card.cx + card.w * 0.02, y: card.cy + card.h * 0.56, size: unit * 0.1, maxW: card.w * 0.7, appear: 1, color: GOLD, tilt: -4 });
      if (season.greeting) drawSticker(ctx, { x: card.cx + card.w * 0.27, y: card.cy - card.h * 0.5, text: season.greeting, t: 1, unit, tilt: 5, size: wide ? 38 : 34, paper: "#D7262E", color: "#FFFFFF" });
      if (then) {
        drawPhoto(ctx, then as Image, { ...photo, frame: "photo", caption: p.then?.caption, unit });
        tape(ctx, photo.cx + unit * 0.01, photo.cy - photo.h * 0.5, unit * 0.11, photo.tilt + 14, unit);
        inkArrow(ctx, arrowFrom, arrowTo, { bend: -0.3, unit, color: GOLD });
      }
      if (p.nowCaption) drawSticker(ctx, { x: nowTag[0], y: nowTag[1], text: p.nowCaption, t: 1, unit, tilt: 6, size: wide ? 40 : 34, paper: GOLD });
      host.draw(ctx);
      drawFront(ctx, k, 1.5, 0.7);
    },
  };
}

/** A double ink rule across a card. */
function rule(ctx: SKRSContext2D, w: number, y: number, unit: number): void {
  const k = unit / 1080;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4 * k;
  ctx.beginPath(); ctx.moveTo(w * 0.06, y); ctx.lineTo(w * 0.94, y); ctx.stroke();
  ctx.lineWidth = 1.5 * k;
  ctx.beginPath(); ctx.moveTo(w * 0.06, y + 8 * k); ctx.lineTo(w * 0.94, y + 8 * k); ctx.stroke();
  ctx.restore();
}

/** The newspaper nameplate: a bold serif, centred on (x, y), shrunk to fit. */
function nameplate(ctx: SKRSContext2D, text: string, x: number, y: number, size: number, maxW: number): void {
  registerFonts();
  let s = size;
  ctx.save();
  ctx.font = `${s}px "${FONT_PLAYFAIR}"`;
  while (ctx.measureText(text).width > maxW && s > 10) { s *= 0.95; ctx.font = `${s}px "${FONT_PLAYFAIR}"`; }
  ctx.fillStyle = INK; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
}

// ---------------------------------------------------------------- then

async function buildThen(k: ReportCtx, p: Of<"then">): Promise<PageImage> {
  const { W, H } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const phones = await Promise.all(p.phones.slice(0, 3).map(src => loadRef(src)));
  const roster = rigRoster(await loadAppRig());
  const art = await Promise.all(p.art.slice(0, 6).map(async a => ({ name: roster.find(r => r.id === a.monster)?.name ?? a.monster, img: await loadRef(a.art) })));
  const host = await hostFor(k, p.say, "corner", 12);

  const ph = wide
    ? { x0: W * 0.36, x1: W * 0.45, cy: H * 0.56, h: H * 0.58 }
    : { x0: W * 0.15, x1: W * 0.33, cy: H * 0.46, h: H * 0.47 };
  const cols = 3, rows = Math.ceil(art.length / cols);
  const grid = wide
    ? { x0: W * 0.63, dx: W * 0.125, y0: H * 0.4, dy: H * 0.33, w: W * 0.1 }
    : { x0: W * 0.6, dx: W * 0.152, y0: H * 0.34, dy: H * 0.26, w: W * 0.138 };
  if (rows === 1) grid.y0 += grid.dy / 2;
  const arrow: [Pt, Pt] = wide ? [[W * 0.5, H * 0.3], [W * 0.578, H * 0.275]] : [[W * 0.4, H * 0.27], [W * 0.52, H * 0.25]];
  const TILTS = [-7, 5, -3];

  return {
    name: "then", type: "then", caption: p.title,
    async draw(ctx) {
      drawStage(ctx, k, 2.4);
      drawHeader(ctx, { x: wide ? W * 0.6 : W / 2, y: wide ? H * 0.11 : H * 0.1, maxW: wide ? W * 0.72 : W * 0.92, unit, t: 1, kicker: p.kicker, title: p.title, accent: k.accent, size: 0.068 });
      phones.forEach((img, i) => {
        const u = phones.length === 1 ? 0.5 : i / (phones.length - 1);
        drawPhoto(ctx, img, { cx: ph.x0 + (ph.x1 - ph.x0) * u, cy: ph.cy + (i % 2 ? unit * 0.02 : 0), h: ph.h, tilt: TILTS[i % TILTS.length], unit });
      });
      art.forEach((a, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        drawSpecimen(ctx, a.img, a.name, { cx: grid.x0 + col * grid.dx, cy: grid.y0 + row * grid.dy, w: grid.w, h: grid.w * 1.38, tilt: (i % 2 ? 3 : -3) + (row ? 1 : 0), unit });
      });
      inkArrow(ctx, arrow[0], arrow[1], { bend: 0.35, unit, color: GOLD });
      if (p.gap) tape(ctx, (arrow[0][0] + arrow[1][0]) / 2, Math.min(arrow[0][1], arrow[1][1]) - unit * 0.06, unit * 0.1, -4, unit, p.gap);
      host.draw(ctx);
      drawFront(ctx, k, 2.4, 0.7);
    },
  };
}

// ---------------------------------------------------------------- road

async function buildRoad(k: ReportCtx, p: Of<"road">): Promise<PageImage> {
  const { W, H } = k;
  const unit = unitOf(k), wide = wideOf(k), kk = unit / 1080;
  const ms = milestonesFor(k.issue);
  if (!ms.length) throw new Error(`The road page needs milestones: LabReport/timeline.json has none for ${k.issue.month}.`);
  const imgs = await Promise.all(ms.map(m => (m.image ? loadRef(m.image).catch(() => null) : Promise.resolve(null))));
  const host = await hostFor(k, p.say, "corner", 13);
  const L = presenterLayout(W, H, "corner");

  // The board snakes so its last row runs left to right: it ends bottom right, away from her
  // corner. The last row keeps its final column free; there the road drops off the board to
  // where Iggs stands.
  const n = ms.length;
  const rows = n <= 4 ? 1 : n <= 8 ? 2 : 3;
  const perRow = Math.ceil((n + 1) / rows);
  const R = wide ? { x: W * 0.3, y: H * 0.3, w: W * 0.62, h: H * 0.42 } : { x: W * 0.07, y: H * 0.225, w: W * 0.86, h: H * 0.405 };
  const rowY = (r: number) => (rows === 1 ? R.y + R.h / 2 : R.y + (R.h * r) / (rows - 1));
  const rtl = (r: number) => (rows - 1 - r) % 2 === 1;
  const colX = (r: number, c: number) => {
    const u = perRow === 1 ? 0.5 : 0.1 + (0.8 * c) / (perRow - 1);
    return R.x + R.w * (rtl(r) ? 1 - u : u);
  };
  const lastCount = n - perRow * (rows - 1);
  const stops = ms.map((m, i) => {
    const r = Math.min(rows - 1, Math.floor(i / perRow));
    const j = i - r * perRow;
    // The last row's stops sit right-aligned, one column short of the end.
    const c = r === rows - 1 ? perRow - 1 - lastCount + j : j;
    return { m, img: imgs[i], x: colX(r, c), y: rowY(r), row: r, big: i === 0 || i === n - 1 };
  });
  const spacing = perRow > 1 ? (R.w * 0.8) / (perRow - 1) : R.w * 0.5;
  const nodeR = unit * (wide ? 0.048 : 0.044);
  const edgeX = R.x + R.w + spacing * 0.15;
  const goal: Pt = [edgeX, wide ? H * 0.9 : H * 0.875];

  const rt = await loadAppRig();
  const iggs = standee(rt, monsterOf(rigRoster(rt), HERO.monsterId), goal[0], goal[1], unit * (wide ? 0.19 : 0.16), { outfit: HERO.outfit, facing: -1, mood: "excited", seed: k.seed + 61, fps: k.fps });
  iggs.actor.playNamed("wave", 0);
  const layer = new RigLayer(rt, W, H, rigScaleFor(iggs.w));
  const title = p.title ?? (k.issue.range === "all" ? "THE ROAD SO FAR" : `${monthLabel(k.issue.month)} ON THE ROAD`);
  const months = (a: string, b: string) => {
    const [ya, ma] = a.split("-").map(Number), [yb, mb] = b.split("-").map(Number);
    return (yb - ya) * 12 + (mb - ma);
  };

  // The road: in from beside the first stop, along each row, turning at the board's edges, then down to Iggs.
  const dir0 = rtl(0) ? -1 : 1;
  const path: Pt[] = [[stops[0].x - dir0 * spacing * 0.35, stops[0].y]];
  for (let r = 0; r < rows; r++) {
    const y = rowY(r);
    const left = R.x - spacing * 0.15;
    const [fromX, toX] = rtl(r) ? [edgeX, left] : [left, edgeX];
    if (r > 0) path.push([fromX, y]);
    path.push([toX, y]);
  }
  path.push(goal);

  return {
    name: "road", type: "road", caption: title,
    async draw(ctx) {
      drawStage(ctx, k, 3.3);
      drawPopText(ctx, title, { x: wide ? L.content[0] + L.content[2] / 2 : W / 2, y: wide ? H * 0.11 : H * 0.085, size: unit * 0.068, maxW: wide ? L.content[2] * 0.9 : W * 0.9, appear: 1, color: "#FFFFFF", tilt: -2 });

      // An ink band, a paper top, a dashed centre line; rounded where it turns.
      const corner = unit * 0.06;
      const trace = () => {
        ctx.beginPath();
        ctx.moveTo(...path[0]);
        for (let i = 1; i < path.length - 1; i++) ctx.arcTo(...path[i], ...path[i + 1], corner);
        ctx.lineTo(...path[path.length - 1]);
      };
      ctx.save();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = 46 * kk;
      ctx.save(); ctx.translate(6 * kk, 9 * kk); trace(); ctx.stroke(); ctx.restore();
      ctx.strokeStyle = INK; ctx.lineWidth = 46 * kk; trace(); ctx.stroke();
      ctx.strokeStyle = PAPER; ctx.lineWidth = 34 * kk; trace(); ctx.stroke();
      ctx.strokeStyle = k.accent; ctx.lineWidth = 5 * kk; ctx.setLineDash([16 * kk, 14 * kk]); trace(); ctx.stroke();
      ctx.restore();
      drawSticker(ctx, { x: path[0][0], y: path[0][1] - nodeR * 1.55, text: "START", t: 1, unit, tilt: -6, size: 32, paper: GOLD });

      stops.forEach((s, i) => {
        const r = nodeR * (s.big ? 1.18 : 1);
        // A long wait between two releases says so, over the road.
        const prev = stops[i - 1];
        if (prev && prev.row === s.row && months(prev.m.date, s.m.date) > 3) {
          drawPopText(ctx, `${months(prev.m.date, s.m.date)} MONTHS LATER`, { x: (prev.x + s.x) / 2, y: s.y - nodeR * 1.3, size: unit * 0.026, maxW: spacing * 0.9, appear: 1, color: k.accent, tilt: -3 });
        }
        drawStop(ctx, s.x, s.y, r, s.img, k.accent, unit, i % 2 ? 4 : -4);
        drawStopLabel(ctx, s.m, s.x, s.y + r + 12 * kk, spacing * 0.88, unit, k.accent);
      });

      drawFloorLight(ctx, iggs.x, iggs.feetY, iggs.w * 1.3, k.lab, 0.7);
      drawActors(layer, ctx, [{ st: iggs, t: 0.55 }]);
      drawSticker(ctx, { x: goal[0] - unit * 0.05, y: goal[1] - iggs.w * 1.12, text: "YOU ARE HERE", t: 1, unit, tilt: -5, size: 30, paper: "#D7262E", color: "#FFFFFF" });
      host.draw(ctx);
      drawFront(ctx, k, 3.3, 0.6);
    },
  };
}

/** A stop on the road: the release's picture in a round frame. */
function drawStop(ctx: SKRSContext2D, x: number, y: number, r: number, img: Image | null, accent: string, unit: number, tilt: number): void {
  const k = unit / 1080;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((tilt * Math.PI) / 180);
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath(); ctx.arc(6 * k, 9 * k, r + 8 * k, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = accent; ctx.strokeStyle = INK; ctx.lineWidth = 5 * k;
  ctx.beginPath(); ctx.arc(0, 0, r + 8 * k, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();
  if (img) drawCover(ctx, img, -r, -r, r * 2, r * 2);
  else { ctx.fillStyle = PAPER; ctx.fillRect(-r, -r, r * 2, r * 2); }
  ctx.restore();
  ctx.lineWidth = 4 * k;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

/** Under a stop: its month on an accent chip, its title in white. */
function drawStopLabel(ctx: SKRSContext2D, m: Milestone, x: number, top: number, maxW: number, unit: number, accent: string): void {
  registerFonts();
  const k = unit / 1080;
  const cs = 24 * k;
  const date = monthLabel(m.date.slice(0, 7), true);
  ctx.save();
  ctx.font = `${cs}px "${FONT_BANGERS}"`;
  const cw = ctx.measureText(date).width + cs * 0.9;
  ctx.fillStyle = accent; ctx.strokeStyle = INK; ctx.lineWidth = 3.5 * k;
  ctx.beginPath(); ctx.roundRect(x - cw / 2, top, cw, cs * 1.45, cs * 0.72); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(date, x, top + cs * 0.78);
  ctx.restore();
  const size = 28 * k;
  const lines = wrapForWidth(ctx, m.title.toUpperCase(), size, maxW).length;
  drawPopText(ctx, m.title, { x, y: top + cs * 1.45 + 8 * k + (Math.min(2, lines) * size * 1.02) / 2, size, maxW, appear: 1, color: "#FFFFFF" });
}

// ---------------------------------------------------------------- now

async function buildNow(k: ReportCtx, p: Of<"now">): Promise<PageImage> {
  const { W, H, fps, season } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const rt = await loadAppRig();
  const roster = rigRoster(rt);
  const starM = monsterOf(roster, p.star);
  const host = await hostFor(k, p.say, "corner", 14);

  const P = wide
    ? { hx: W * 0.5, hFeet: H * 0.86, hw: H * 0.58, sx: W * 0.78, sFeet: H * 0.9, sw: H * (starM.big ? 0.82 : 0.7), labelX: W * 0.335, labelW: W * 0.15, ceiling: H * 0.84, stamp: [W * 0.915, H * 0.22] as Pt, stampR: unit * 0.1 }
    : { hx: W * 0.43, hFeet: H * 0.725, hw: W * 0.42, sx: W * 0.765, sFeet: H * 0.745, sw: W * (starM.big ? 0.52 : 0.44), labelX: W * 0.16, labelW: W * 0.28, ceiling: H * 0.665, stamp: [W * 0.87, H * 0.215] as Pt, stampR: unit * 0.085 };
  const iggs = standee(rt, monsterOf(roster, HERO.monsterId), P.hx, P.hFeet, P.hw, { outfit: HERO.outfit, facing: 1, mood: "excited", seed: k.seed + 71, fps });
  const star = standee(rt, starM, P.sx, P.sFeet, P.sw, { outfit: {}, facing: -1, mood: "excited", seed: k.seed + 73, fps });
  // Iggs runs his moves back to back; the still catches the last one at its height, with two earlier frames as ghosts.
  let at = 0, lastAt = 0, lastLen = 1;
  for (const name of p.heroMoves?.length ? p.heroMoves : ["jump"]) {
    const mv = iggs.actor.playNamed(name, at);
    lastAt = at; lastLen = iggs.actor.secs(mv);
    at += lastLen + 0.05;
  }
  const T = lastAt + lastLen * 0.42;
  const ghosts = [lastAt + lastLen * 0.08, lastAt + lastLen * 0.25];
  star.actor.playNamed(p.starMove ?? "flex", 0);
  const starT = 0.7;
  const layer = new RigLayer(rt, W, H, rigScaleFor(Math.max(iggs.w, star.w)));
  const solo = createCanvas(W, H);
  const soloCtx = solo.getContext("2d");
  /** One actor alone on `solo`, and where it landed. */
  const alone = (st: Standee, t: number) => {
    soloCtx.clearRect(0, 0, W, H);
    drawActors(layer, soloCtx, [{ st, t }]);
    return inkOf(solo) ?? { box: { x: st.x - st.w / 2, y: st.feetY - st.w, w: st.w, h: st.w }, solid: () => false };
  };
  const ORDER: Callout["at"][] = ["head", "arms", "legs", "feet"];
  const calls = [...(p.callouts ?? [])].sort((a, b) => ORDER.indexOf(a.at) - ORDER.indexOf(b.at));

  return {
    name: "now", type: "now", caption: p.title,
    async draw(ctx) {
      drawStage(ctx, k, 4.1, { dim: 0.26 });
      drawHeader(ctx, { x: wide ? W * 0.6 : W / 2, y: wide ? H * 0.11 : H * 0.1, maxW: wide ? W * 0.7 : W * 0.92, unit, t: 1, kicker: p.kicker, title: p.title, accent: k.accent, size: 0.075 });
      if (p.stamp) stamp(ctx, p.stamp, "FULL-BODY RIGS", P.stamp[0], P.stamp[1], P.stampR, -12, k.accent);
      drawFloorLight(ctx, star.x, star.feetY, star.w, k.lab, 0.7);
      drawFloorLight(ctx, iggs.x, iggs.feetY, iggs.w, k.lab, 0.55);
      const starBox = alone(star, starT).box;
      ctx.drawImage(solo, 0, 0);
      // Onion skin: Iggs a beat ago and half a beat ago, tinted the lab's colour, under the real him.
      for (const [i, g] of ghosts.entries()) {
        alone(iggs, g);
        soloCtx.globalCompositeOperation = "source-atop";
        soloCtx.fillStyle = k.accent; soloCtx.globalAlpha = 0.6; soloCtx.fillRect(0, 0, W, H);
        soloCtx.globalCompositeOperation = "source-over"; soloCtx.globalAlpha = 1;
        ctx.save(); ctx.globalAlpha = 0.24 + i * 0.16; ctx.drawImage(solo, 0, 0); ctx.restore();
      }
      const iggsInk = alone(iggs, T);
      ctx.drawImage(solo, 0, 0);
      if (p.starTag) drawSticker(ctx, { x: starBox.x + starBox.w * 0.45, y: starBox.y - unit * 0.035, text: p.starTag, t: 1, unit, tilt: 6, size: wide ? 44 : 38, paper: GOLD });
      // Callouts stack down the left in body order, never closer than a label's height, none below the ceiling.
      const anchors = calls.map(c => partIn(iggsInk, c.at));
      const ys: number[] = [];
      for (const a of anchors) ys.push(Math.max(a[1], (ys[ys.length - 1] ?? -Infinity) + unit * 0.085));
      const over = Math.max(0, (ys[ys.length - 1] ?? 0) - P.ceiling);
      calls.forEach((c, i) => callout(ctx, c.text, anchors[i], [P.labelX, ys[i] - over], { unit, accent: k.accent, maxW: P.labelW, tilt: i % 2 ? 2 : -2 }));
      host.draw(ctx);
      // The sign-off: where to get it, small and last.
      const cx = wide ? W * 0.62 : W * 0.6, cy = wide ? H * 0.955 : H * 0.962;
      drawPopText(ctx, `${DEFAULT_CTA} · ${END_CARD_TAG} · ${END_CARD_STORES}`, { x: cx, y: cy, size: unit * (wide ? 0.036 : 0.032), maxW: wide ? W * 0.66 : W * 0.76, appear: 1, color: season.id === "winter" ? GOLD : k.accent });
      drawFront(ctx, k, 4.1, 0.6);
    },
  };
}
