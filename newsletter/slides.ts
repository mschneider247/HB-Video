// ----------------------------------------------------------------
// The Lab Report's paper-and-photo sections:
//
//   masthead  THE LAB REPORT drops in on a paper card: issue number, month,
//             the issue's title, the season's greeting. She walks on.
//   gallery   old screenshots tossed onto the stage one by one (phones for
//             screenshots, polaroids for everything else): where it started.
//   timeline  the milestones (LabReport/timeline.json) on a track the camera
//             rides along: a card per release, its date under the line.
//             Its month's milestones in a monthly issue, all of them in an
//             all-time one. Long gaps are drawn dashed. Its still is a poster
//             with every release on one image.
//   outro     the season's sign-off (fireworks + HAPPY <year> in winter),
//             then habitbeast.com, free to play, no ads.
//   creator   a person bite (Michael saying hi) framed as a card, with
//             captions: the cast slots of an issue.
// The rig sections (then/now, changelog, spotlight, family) are in rigSlides.ts.
//
// These are the video's sections. The issue's images are drawn separately
// (newsletter/pages.ts).
// ----------------------------------------------------------------
import { SKRSContext2D, Image, clamp01, easeInOutCubic, easeOutExpo, drawPopText, registerFonts, FONT_BANGERS } from "../utils/canvasKit";
import { drawSticker } from "../showcase/popups";
import { sfx, cues, AudioCue } from "../showcase/sfx";
import { captionGroups, drawCaptions } from "../showcase/captions";
import type { Bite } from "../showcase/people";
import type { Segment } from "../showcase/encode";
import { DEFAULT_CTA, END_CARD_TAG, END_CARD_STORES } from "../constants";
import { Presenter, timeLines, linesAt, linesEnd, lineSeconds } from "./presenter";
import { ReportCtx, drawStage, drawFront, crossfade, drawHeader, drawPaperCard, inkText, drawPhoto, loadRef, popIn, PhotoFrame, INK, GOLD } from "./kit";
import { Section, REPORT_NAME, monthLabel, milestonesFor } from "./issue";
import { planFireworks, drawFireworks } from "./season";

export interface Slide extends Segment { seconds: number; describe: string }

type Of<T extends Section["type"]> = Extract<Section, { type: T }>;

const wideOf = (k: ReportCtx) => k.W / k.H > 1.3;
const unitOf = (k: ReportCtx) => Math.min(k.W, k.H);
const hat = (k: ReportCtx) => k.season.id === "winter";

function slide(k: ReportCtx, seconds: number, describe: string, audio: AudioCue[], draw: Segment["draw"]): Slide {
  return { frames: Math.round(seconds * k.fps), seconds, describe, audio, flashIn: false, draw };
}

// ---------------------------------------------------------------- masthead

export async function buildMasthead(k: ReportCtx, s: Of<"masthead">): Promise<Slide> {
  const { W, H, fps, issue, season } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const lines = timeLines(s.say, 1.0);
  const pres = await Presenter.create({ W, H, lines, enterAt: 0.45, hat: hat(k), seed: k.seed });
  const [x0, , cw] = pres.layout.content;
  const card = wide
    ? { cx: x0 + cw * 0.5, cy: H * 0.53, w: cw * 0.84, h: H * 0.64 }
    : { cx: W / 2, cy: H * 0.36, w: W * 0.86, h: H * 0.54 };
  const DROP = 0.1, LAND = DROP + 0.55;
  const END = Math.max(4.4, linesEnd(lines) + 0.7);
  const audio = cues(sfx("sweep", DROP, { gain: 0.7 }), sfx("modalOpen", LAND - 0.1), season.greeting ? sfx("tapPrimary", 1.4, { gain: 0.5 }) : null, ...pres.audio());
  return slide(k, END, `masthead #${issue.number}`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t, { lightsAppear: t / 0.9 });
    const e = easeOutExpo(clamp01((t - DROP) / 0.55));
    const bounce = t > LAND ? Math.sin(clamp01((t - LAND) / 0.35) * Math.PI) * unit * 0.012 : 0;
    drawPaperCard(ctx, { cx: card.cx, cy: card.cy - (1 - e) * H * 1.1 + bounce, w: card.w, h: card.h, tilt: -2 - (1 - e) * 9, unit }, (c, w, h) => {
      inkText(c, `ISSUE ${issue.number} · ${monthLabel(issue.month)}`, { x: w / 2, y: h * 0.07, size: h * 0.075, maxW: w * 0.86, align: "center", maxLines: 1 });
      rule(c, w, h * 0.2, unit);
      inkText(c, REPORT_NAME, { x: w / 2, y: h * 0.25, size: h * 0.21, maxW: w * 0.9, align: "center", maxLines: 1 });
      rule(c, w, h * 0.5, unit);
      drawPopText(c, issue.title, { x: w / 2, y: h * 0.67, size: h * 0.19, maxW: w * 0.86, appear: (t - LAND) / 0.3, color: GOLD, tilt: -3 });
      inkText(c, "HABITBEAST · NEWS FROM THE LAB", { x: w / 2, y: h * 0.85, size: h * 0.055, maxW: w * 0.86, align: "center", maxLines: 1, color: "rgba(18,16,14,0.62)" });
    });
    if (season.greeting) {
      drawSticker(ctx, { x: card.cx + card.w * 0.3, y: card.cy - card.h * 0.52, text: season.greeting, t: t - 1.4, unit, tilt: 6, size: wide ? 46 : 42, paper: "#D7262E", color: "#FFFFFF" });
    }
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

/** A double ink rule across a card. */
function rule(ctx: SKRSContext2D, w: number, y: number, unit: number): void {
  const k = unit / 1080;
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4 * k;
  ctx.beginPath(); ctx.moveTo(w * 0.07, y); ctx.lineTo(w * 0.93, y); ctx.stroke();
  ctx.lineWidth = 1.5 * k;
  ctx.beginPath(); ctx.moveTo(w * 0.07, y + 9 * k); ctx.lineTo(w * 0.93, y + 9 * k); ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------- gallery

export async function buildGallery(k: ReportCtx, s: Of<"gallery">): Promise<Slide> {
  const { W, H, fps } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const items = await Promise.all(s.images.slice(0, 6).map(async im => ({ ...im, img: await loadRef(im.src) })));
  const lines = timeLines(s.say, 0.5);
  const pres = await Presenter.create({ W, H, lines, enterAt: -1, hat: hat(k), seed: k.seed + 1 });
  const [x0, , cw] = pres.layout.content;
  const n = items.length;
  const TILTS = [-7, 4, -3, 6, -5, 3];
  const ARRIVE = 0.35, EVERY = 0.42;
  const placed = items.map((it, i) => {
    const u = n === 1 ? 0.5 : i / (n - 1);
    const tall = it.img.height / it.img.width > 1.75;
    return {
      ...it,
      x: wide ? x0 + cw * (0.1 + 0.8 * u) : W * (0.17 + 0.68 * u),
      y: (wide ? H * 0.58 : H * 0.385) + (i % 2 ? 1 : -1) * unit * 0.018,
      h: tall ? (wide ? H * 0.6 : H * 0.4) : (wide ? H * 0.48 : H * 0.34),
      tilt: TILTS[i % TILTS.length],
      at: ARRIVE + i * EVERY,
    };
  });
  const END = Math.max(ARRIVE + n * EVERY + 1.4, linesEnd(lines) + 0.5);
  const audio = cues(...placed.map(p => sfx("tapChip", p.at + 0.1, { gain: 0.6 })), ...pres.audio());
  const hx = wide ? x0 + cw / 2 : W / 2, hy = wide ? H * 0.15 : H * 0.1;
  return slide(k, END, `gallery of ${n}`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t);
    drawHeader(ctx, { x: hx, y: hy, maxW: wide ? cw * 0.9 : W * 0.9, unit, t, kicker: s.kicker, title: s.title, accent: k.accent, size: 0.075 });
    // A slow push keeps the table alive.
    const z = 1 + 0.04 * (t / END);
    ctx.save();
    ctx.translate(hx, H * 0.58);
    ctx.scale(z, z);
    ctx.translate(-hx, -H * 0.58);
    for (const p of placed) {
      const dt = t - p.at;
      if (dt < 0) continue;
      const e = easeOutExpo(clamp01(dt / 0.45));
      drawPhoto(ctx, p.img, { cx: p.x, cy: p.y + (1 - e) * H * 0.7, h: p.h, tilt: p.tilt * (0.6 + 0.4 * e), caption: p.caption, unit, scale: 0.85 + 0.15 * popIn(dt, 0.4) });
    }
    ctx.restore();
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

// ---------------------------------------------------------------- timeline

export async function buildTimeline(k: ReportCtx, s: Of<"timeline">): Promise<Slide | null> {
  const { W, H, fps } = k;
  const ms = milestonesFor(k.issue);
  if (!ms.length) return null;
  const unit = unitOf(k), wide = wideOf(k);
  const imgs: (Image | null)[] = await Promise.all(ms.map(m => (m.image ? loadRef(m.image).catch(() => null) : Promise.resolve(null))));
  const A0 = 0.7, DWELL = 1.05, MOVE = 0.36;
  const arrive = ms.map((_, i) => A0 + i * (DWELL + MOVE));
  const said = s.say ?? [];
  // Her second line lands mid-pan; a short timeline (a month with one release) has no room, so the lines run end to end.
  const first = 0.45, second = arrive[Math.min(ms.length - 1, Math.max(1, Math.floor(ms.length * 0.55)))] + 0.2;
  const lines = said.length > 1 && second < first + lineSeconds(said[0]) + 0.2
    ? timeLines(said, first)
    : linesAt(said, [first, second].slice(0, said.length));
  const END = Math.max(arrive[arrive.length - 1] + DWELL + 0.6, linesEnd(lines) + 0.5);
  const pres = await Presenter.create({ W, H, lines, enterAt: -1, hat: hat(k), seed: k.seed + 2 });
  const [x0, , cw] = pres.layout.content;
  const L = wide
    ? { gap: W * 0.42, focusX: x0 + cw * 0.5, lineY: H * 0.84, cardCY: H * 0.49, cardW: W * 0.37, cardH: H * 0.56, dateY: H * 0.91, titleY: H * 0.11 }
    : { gap: W * 0.84, focusX: W * 0.5, lineY: H * 0.67, cardCY: H * 0.355, cardW: W * 0.8, cardH: H * 0.5, dateY: H * 0.72, titleY: H * 0.065 };
  // Where the camera is along the track (in node units).
  const focusAt = (t: number) => {
    let x = 0;
    for (let i = 1; i < ms.length; i++) {
      const u = clamp01((t - (arrive[i] - MOVE)) / MOVE);
      if (u <= 0) break;
      x = i - 1 + easeInOutCubic(u);
    }
    return x;
  };
  const months = (a: string, b: string) => {
    const [ya, ma] = a.split("-").map(Number), [yb, mb] = b.split("-").map(Number);
    return (yb - ya) * 12 + (mb - ma);
  };
  const audio = cues(...arrive.flatMap(a => [sfx("tapChip", a, { gain: 0.7 }), sfx("habitComplete", a + 0.05, { gain: 0.3 })]), ...pres.audio());

  const title = s.title ?? (k.issue.range === "all" ? "THE STORY SO FAR" : `RELEASED IN ${monthLabel(k.issue.month)}`);
  return slide(k, END, `timeline of ${ms.length} (${k.issue.range})`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t);
    const off = L.focusX - focusAt(t) * L.gap;
    const sx = (i: number) => off + i * L.gap;
    const kk = unit / 1080;

    // The track: solid between close releases, dashed over long gaps; it draws in from the left.
    const drawn = clamp01(t / A0);
    ctx.save();
    ctx.lineCap = "round";
    for (let i = -1; i < ms.length; i++) {
      const a = i < 0 ? sx(0) - L.gap * 0.7 : sx(i), b = i + 1 < ms.length ? sx(i + 1) : sx(i) + L.gap * 0.7;
      if (b < -10 || a > W + 10) continue;
      const long = i >= 0 && i + 1 < ms.length && months(ms[i].date, ms[i + 1].date) > 3;
      ctx.strokeStyle = i < 0 || i + 1 >= ms.length ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.85)";
      ctx.lineWidth = 6 * kk;
      ctx.setLineDash(long ? [18 * kk, 16 * kk] : []);
      const end = Math.min(b, W * drawn * 1.6);
      if (end <= a) continue;
      ctx.beginPath(); ctx.moveTo(a, L.lineY); ctx.lineTo(end, L.lineY); ctx.stroke();
    }
    ctx.restore();

    ms.forEach((m, i) => {
      const x = sx(i);
      if (x < -L.cardW || x > W + L.cardW) return;
      const dt = t - arrive[i];
      // A long gap since the last release says so, over its dashes.
      if (i > 0 && months(ms[i - 1].date, m.date) > 3 && dt > -MOVE) {
        drawPopText(ctx, `${months(ms[i - 1].date, m.date)} MONTHS LATER`, { x: x - L.gap / 2, y: L.lineY - unit * 0.045, size: unit * 0.04, maxW: L.gap * 0.7, appear: (dt + MOVE) / 0.3, color: k.accent, tilt: -2 });
      }
      if (dt < 0) {
        // Not reached yet: a faint dot on the track.
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath(); ctx.arc(x, L.lineY, 9 * kk, 0, Math.PI * 2); ctx.fill();
        return;
      }
      const pop = popIn(dt, 0.4);
      // Stem + dot.
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.6)";
      ctx.lineWidth = 3 * kk;
      ctx.beginPath(); ctx.moveTo(x, L.lineY); ctx.lineTo(x, L.cardCY + L.cardH * 0.5); ctx.stroke();
      ctx.fillStyle = k.accent; ctx.strokeStyle = INK; ctx.lineWidth = 5 * kk;
      ctx.beginPath(); ctx.arc(x, L.lineY, 20 * kk * pop, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
      drawPopText(ctx, monthLabel(m.date.slice(0, 7), true), { x, y: L.dateY, size: unit * 0.048, maxW: L.gap * 0.8, appear: dt / 0.25, color: "#FFFFFF" });
      // Cards the camera has moved past fade back, so they don't fight the host's bubble.
      const past = clamp01((L.focusX - x - L.gap * 0.35) / (L.gap * 0.5));
      drawMilestoneCard(ctx, { x, y: L.cardCY, w: L.cardW, h: L.cardH, tilt: i % 2 ? 1.4 : -1.4, scale: pop, unit, accent: k.accent, alpha: 1 - 0.7 * past }, m, imgs[i]);
    });

    drawPopText(ctx, title, { x: L.focusX, y: L.titleY, size: unit * 0.062, maxW: wide ? cw * 0.9 : W * 0.9, appear: t / 0.3, color: "#FFFFFF", tilt: -2 });
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

function drawMilestoneCard(ctx: SKRSContext2D, o: { x: number; y: number; w: number; h: number; tilt: number; scale: number; unit: number; accent: string; alpha?: number },
  m: { title: string; line: string; version: string | null; app: string }, img: Image | null): void {
  drawPaperCard(ctx, { cx: o.x, cy: o.y, w: o.w, h: o.h, tilt: o.tilt, unit: o.unit, scale: o.scale, alpha: o.alpha }, (c, w, h) => {
    const pad = h * 0.07;
    let tx = pad;
    if (img) {
      const tall = img.height / img.width > 1.3;
      const ih = tall ? h * 0.86 : h * 0.62;
      const iw = tall ? ih * (img.width / img.height) * 1.08 : Math.min(w * 0.44, ih * (img.width / img.height));
      const frame: PhotoFrame = tall ? "phone" : "photo";
      drawPhoto(c, img, { cx: pad + iw / 2, cy: h / 2, h: tall ? ih : iw * (img.height / img.width) + h * 0.1, tilt: -3, frame, unit: o.unit });
      tx = pad * 1.8 + iw;
    }
    const tw = w - tx - pad;
    const cs = h * 0.065;
    drawChip(c, chipText(m), tx, pad, cs, o.accent, o.unit);
    const th = inkText(c, m.title, { x: tx, y: pad + cs * 2.1, size: h * 0.105, maxW: tw, maxLines: 2 });
    inkText(c, m.line, { x: tx, y: pad + cs * 2.1 + th + h * 0.035, size: h * 0.068, maxW: tw, maxLines: 4, color: "rgba(18,16,14,0.72)", lineH: 1.1 });
  });
}

/** Version chip text: the version, or the app's name for anything before HabitBeast ("THE START" when the title already says it). */
const chipText = (m: { version: string | null; app: string; title: string }) =>
  (m.version ? `v${m.version}` : m.app.toUpperCase() === m.title.toUpperCase() ? "THE START" : m.app.toUpperCase());

/** A rounded accent chip with ink text, top-left at (x, y); `cs` is the font size. */
function drawChip(c: SKRSContext2D, text: string, x: number, y: number, cs: number, accent: string, unit: number): number {
  registerFonts();
  c.save();
  c.font = `${cs}px "${FONT_BANGERS}"`;
  const w = c.measureText(text).width + cs * 0.9;
  c.fillStyle = accent; c.strokeStyle = INK; c.lineWidth = Math.max(2, unit * 0.004);
  c.beginPath(); c.roundRect(x, y, w, cs * 1.5, cs * 0.75); c.fill(); c.stroke();
  c.fillStyle = INK; c.textBaseline = "middle"; c.textAlign = "center";
  c.fillText(text, x + w / 2, y + cs * 0.78);
  c.restore();
  return w;
}

// ---------------------------------------------------------------- outro

export async function buildOutro(k: ReportCtx, s: Of<"outro">): Promise<Slide> {
  const { W, H, fps, season } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const lines = timeLines(s.say, 0.9);
  const pres = await Presenter.create({ W, H, lines, enterAt: -1, hat: hat(k), seed: k.seed + 9 });
  const [x0, , cw] = pres.layout.content;
  const END = Math.max(6.2, linesEnd(lines) + 1.2);
  const bursts = season.fireworks ? planFireworks(W, H, 0.2, END - 0.6, wide ? 10 : 8, k.seed) : [];
  const cx = wide ? x0 + cw / 2 : W / 2;
  const SLAM = 0.5, CTA = 1.9;
  const audio = cues(
    sfx("levelUp", SLAM),
    ...bursts.map(b => sfx("tapChip", b.at, { gain: 0.45, rate: 0.55 })),
    sfx("tierUnlock", CTA, { gain: 0.6 }),
    ...pres.audio(),
  );
  return slide(k, END, `outro (${season.id})`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t, { dim: 0.45 });
    drawFireworks(ctx, W, H, t, bursts);
    const ty = wide ? H * 0.36 : H * 0.25;
    drawPopText(ctx, s.title ?? season.outroKicker, { x: cx, y: ty - unit * 0.12, size: unit * 0.05, maxW: wide ? cw * 0.9 : W * 0.9, appear: (t - SLAM + 0.15) / 0.3, color: k.accent });
    drawPopText(ctx, season.outroTitle, { x: cx, y: ty, size: unit * 0.15, maxW: wide ? cw * 0.92 : W * 0.92, appear: (t - SLAM) / 0.32, color: GOLD, tilt: -3 });
    const cy = wide ? H * 0.6 : H * 0.45;
    drawPopText(ctx, DEFAULT_CTA, { x: cx, y: cy, size: unit * 0.1, maxW: wide ? cw * 0.9 : W * 0.9, appear: (t - CTA) / 0.32, color: "#FFFFFF", tilt: -2 });
    drawPopText(ctx, `${END_CARD_TAG} · ${END_CARD_STORES}`, { x: cx, y: cy + unit * 0.1, size: unit * 0.045, maxW: wide ? cw * 0.9 : W * 0.92, appear: (t - CTA - 0.2) / 0.3, color: k.accent });
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

// ---------------------------------------------------------------- creator (a person slot)

const MICHAEL = { name: "MICHAEL", role: "MADE HABITBEAST" };

/** A real person's bite framed as a card on the stage, captioned. Michael gets a name tag (minus what he says). */
export async function buildCreatorCard(k: ReportCtx, bite: Bite, role: "intro" | "closer"): Promise<Slide> {
  const { W, H, fps } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const ch = Math.round((wide ? H * 0.84 : H * 0.8) / 2) * 2;
  const cwid = Math.round((ch * 9) / 16 / 2) * 2;
  const cut = bite.frames(cwid, ch);
  const card = { cx: wide ? W * 0.63 : W * 0.64, cy: H * 0.5 };
  const groups = captionGroups(bite.words);
  const said = (bite.line ?? bite.words.map(w => w.w).join(" ")).toLowerCase();
  const tag = bite.person === "michael"
    ? { name: said.includes("michael") ? "" : MICHAEL.name, role: said.includes("creator") ? "" : MICHAEL.role }
    : null;
  const END = bite.duration;
  const audio: AudioCue[] = [];
  const voice = bite.audioFile();
  if (voice) audio.push({ file: voice, at: 0, dur: END, gain: bite.gain ?? 1, fadeIn: 0.03, fadeOut: 0.06 });
  const lx = wide ? W * 0.27 : W * 0.2;
  return slide(k, END, `${role} ${bite.id}`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t, { dim: 0.42 });
    const img = await cut.at(t);
    const z = 1 + 0.05 * (t / Math.max(1, END));
    const e = easeOutExpo(clamp01(t / 0.45));
    ctx.save();
    ctx.translate(card.cx, card.cy + (1 - e) * H * 0.4);
    ctx.rotate((2 * Math.PI) / 180);
    const kk = unit / 1080;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.beginPath(); ctx.roundRect(-cwid / 2 + 14 * kk, -ch / 2 + 18 * kk, cwid, ch, 26 * kk); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(-cwid / 2, -ch / 2, cwid, ch, 26 * kk); ctx.clip();
    ctx.scale(z, z);
    ctx.drawImage(img, -cwid / 2, -ch / 2, cwid, ch);
    ctx.restore();
    ctx.strokeStyle = INK; ctx.lineWidth = 8 * kk;
    ctx.beginPath(); ctx.roundRect(-cwid / 2, -ch / 2, cwid, ch, 26 * kk); ctx.stroke();
    ctx.restore();
    // Captions under the card's middle.
    ctx.save();
    ctx.translate(card.cx - W / 2, 0);
    drawCaptions(ctx, groups, t, W, H, { y: card.cy + ch * 0.36 });
    ctx.restore();
    if (role === "intro") drawHeader(ctx, { x: lx, y: H * 0.36, maxW: wide ? W * 0.36 : W * 0.34, unit, t: t - 0.2, kicker: REPORT_NAME, title: `ISSUE ${k.issue.number}`, accent: k.accent, size: 0.1 });
    if (tag?.name) drawSticker(ctx, { x: lx, y: H * 0.56, text: tag.name, t: t - 0.35, life: END - 0.2, unit, tilt: -4, size: 66 });
    if (tag?.role) drawSticker(ctx, { x: lx + unit * 0.03, y: H * (tag.name ? 0.66 : 0.56), text: tag.role, t: t - 0.55, life: END - 0.3, unit, tilt: 3, size: 42, paper: GOLD });
    drawFront(ctx, k, t, 0.7);
    crossfade(ctx, env, t);
  });
}
