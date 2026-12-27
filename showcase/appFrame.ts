// ----------------------------------------------------------------
// The phone bookends every video wears, so a viewer who's never heard of
// HabitBeast gets it in two seconds: it's an app, you finish habits, your
// monster grows.
//
//   Opener (~2.2s): a phone floats in showing real Home footage (AppShots);
//     a habit gets tapped, +XP flies off it into the monster card, and the
//     camera dives into the card → flash → the scene, as if the monster
//     jumped out of the app. Two lines of copy teach the loop.
//   Outro (~2.5s): the scene's last frame shrinks back into the phone's
//     screen, which melts into live Home footage; the CTA lands beside it.
//     After a nat 20 (bounty: true) it runs ~0.8s longer: Home shows a habit
//     with a D20 bounty on it, the chip gets a spotlight, and the lab
//     assistant explains the deal (finish within an hour, win a brain slug).
//     A real bounty capture (kind "bounty") is used as-is; otherwise a Home
//     shot that marks a `chip` gets the app's ChipBountyBadge drawn on it
//     (gold ring + countdown pill, same sizes and colors).
//
// No captures in AppShots/ → no bookends; scenes keep their own CTA beat.
// ----------------------------------------------------------------
import { Canvas, createCanvas, SKRSContext2D, drawPopText, clamp01, easeOutExpo, easeInOutCubic, easeInOutQuint, Image } from "../utils/canvasKit";
import { Camera } from "./camera";
import { labBackdrop } from "./rigStage";
import { AppShot, pickShot } from "./appShots";
import { drawPhone, phoneGeom, screenToFrame, PhoneGeom } from "./phone";
import { drawTap, drawSticker } from "./popups";
import { loadAssistant, drawAssistantCue, AssistantCue } from "../utils/labAssistant";
import type { LabStyle } from "../d20/render";
import type { Segment } from "./encode";
import { sfx, cues } from "./sfx";
import { END_CARD_HOOK } from "../constants";

export interface FrameCopy {
  /** Opener lines: the habit, then what it does for the beast. */
  hook: [string, string];
  /** Outro tagline sticker. */
  tagline?: string;
}

interface Layout { portrait: boolean; phone: { cx: number; cy: number; screenH: number }; textX: number; textY: [number, number]; textW: number }

export function openerLayout(W: number, H: number): Layout {
  const portrait = W / H < 0.8;
  if (portrait) return { portrait, phone: { cx: W / 2, cy: H * 0.585, screenH: H * 0.7 }, textX: W / 2, textY: [H * 0.075, H * 0.15], textW: W * 0.9 };
  return { portrait, phone: { cx: W * (W / H > 1.2 ? 0.68 : 0.67), cy: H * 0.53, screenH: H * 0.86 }, textX: W * 0.3, textY: [H * 0.4, H * 0.56], textW: W * 0.44 };
}

function outroLayout(W: number, H: number): Layout {
  const portrait = W / H < 0.8;
  if (portrait) return { portrait, phone: { cx: W / 2, cy: H * 0.64, screenH: H * 0.56 }, textX: W / 2, textY: [H * 0.09, H * 0.2], textW: W * 0.9 };
  return { portrait, phone: { cx: W * 0.7, cy: H * 0.53, screenH: H * 0.84 }, textX: W * 0.32, textY: [H * 0.3, H * 0.48], textW: W * 0.5 };
}

/** Draws the capture frame filling the phone screen. */
const fillScreen = (img: Image | null) => (ctx: SKRSContext2D, w: number, h: number) => { if (img) ctx.drawImage(img, 0, 0, w, h); };

/** Blurred, dimmed lab behind the phone. */
export async function phoneBackdrop(lab: LabStyle, W: number, H: number): Promise<Canvas> {
  const lit = await labBackdrop(lab, W, H, 1.5);
  const c = createCanvas(W, H);
  const ctx = c.getContext("2d");
  ctx.filter = `blur(${Math.round(Math.min(W, H) * 0.012)}px)`;
  ctx.drawImage(lit, 0, 0);
  ctx.filter = "none";
  ctx.fillStyle = "rgba(8,6,12,0.35)";
  ctx.fillRect(0, 0, W, H);
  return c;
}

export async function buildOpener(o: {
  W: number; H: number; fps: number; lab: LabStyle; accent: string; shots: AppShot[]; rng: () => number; copy: FrameCopy;
}): Promise<Segment | null> {
  const { W, H, fps } = o;
  const shot = pickShot(o.shots, "habit", o.rng, o.lab) ?? pickShot(o.shots, "home", o.rng, o.lab);
  if (!shot?.card) return null;
  const L = openerLayout(W, H);
  const unit = Math.min(W, H);
  const backdrop = await phoneBackdrop(o.lab, W, H);

  const TAP = 0.8, FLY = 0.95, FLY_END = 1.42, DIVE = 1.45, END = 2.2;
  const frames = Math.round(END * fps);
  // The recording plays so its tap lands at TAP; a still just holds.
  const tapAt = shot.tap?.t ?? 0;
  const shotTime = (t: number) => Math.max(0, t - TAP + tapAt);
  const tapPt = shot.tap ?? { x: shot.card[0] + shot.card[2] / 2, y: shot.card[1] + shot.card[3] * 1.25 };
  const card = shot.card;
  const cardC: [number, number] = [card[0] + card[2] / 2, card[1] + card[3] / 2];

  const geomAt = (t: number): PhoneGeom => {
    const enter = easeOutExpo(t / 0.45);
    const tilt = -8 + 5 * enter + 3 * easeInOutCubic((t - 1.1) / 0.9);
    return phoneGeom({ ...L.phone, cy: L.phone.cy + (1 - enter) * H * 0.3, tilt, capture: shot.size });
  };
  // Dive target: the card with the phone at rest and level.
  const restG = phoneGeom({ ...L.phone, tilt: 0, capture: shot.size });
  const [tx, ty] = screenToFrame(restG, cardC[0], cardC[1]);
  const cardW = (card[2] / shot.size[0]) * restG.screenW, cardH = (card[3] / shot.size[1]) * restG.screenH;
  const diveZoom = Math.max(W / cardW, H / cardH) * 0.98;
  const cam = new Camera(W, H, [
    { t: 0, zoom: 1.0 },
    { t: DIVE, zoom: 1.06 },
    { t: END, zoom: diveZoom, x: tx, y: ty, ease: "in" },
  ]);

  return {
    frames,
    audio: cues(sfx("tapChip", TAP), sfx("habitComplete", TAP + 0.15), sfx("sweep", FLY, { gain: 0.6 })),
    async draw(ctx, f) {
      const t = f / fps;
      const g = geomAt(t);
      const img = await shot.frameAt(shotTime(t));
      const s = cam.at(t);
      ctx.save();
      cam.apply(ctx, s);
      ctx.drawImage(backdrop, 0, 0);
      drawPhone(ctx, g, fillScreen(img));
      // The tap and the XP it earns, on the footage.
      const [px, py] = screenToFrame(g, tapPt.x, tapPt.y);
      drawTap(ctx, px, py, t - TAP, unit);
      const [cx, cy] = screenToFrame(g, cardC[0], cardC[1]);
      drawXpFlight(ctx, px, py, cx, cy, (t - FLY) / (FLY_END - FLY), unit);
      // The card answers with a glow as the XP lands.
      const glow = clamp01(1 - Math.abs(t - FLY_END) / 0.25);
      if (glow > 0) {
        const gr = (card[2] / shot.size[0]) * g.screenW * 0.75;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, gr);
        grad.addColorStop(0, `rgba(255,236,150,${0.55 * glow})`);
        grad.addColorStop(1, "rgba(255,236,150,0)");
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(cx, cy, gr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();

      // The two-line lesson, gone before the dive.
      const fade = clamp01((DIVE + 0.2 - t) / 0.25);
      drawPopText(ctx, o.copy.hook[0], { x: L.textX, y: L.textY[0], size: unit * (L.portrait ? 0.1 : 0.09), maxW: L.textW, appear: ((t - 0.1) / 0.3) * fade, tilt: -2, color: "#FFFFFF" });
      drawPopText(ctx, o.copy.hook[1], { x: L.textX, y: L.textY[1], size: unit * (L.portrait ? 0.088 : 0.08), maxW: L.textW, appear: ((t - FLY) / 0.3) * fade, tilt: -2, color: "#FFE566" });
    },
  };
}

/** A gold spark arcing from the tapped habit into the monster card, with a +XP tag riding it. */
export function drawXpFlight(ctx: SKRSContext2D, x0: number, y0: number, x1: number, y1: number, u: number, unit: number, label = "+XP"): void {
  if (u <= 0 || u >= 1.15) return;
  const k = unit / 1080;
  const e = easeInOutQuint(clamp01(u));
  const lift = Math.sin(Math.PI * clamp01(u)) * unit * 0.12;
  const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e - lift;
  ctx.save();
  for (let i = 5; i >= 0; i--) {
    const ue = easeInOutQuint(clamp01(u - i * 0.035));
    const tx = x0 + (x1 - x0) * ue, ty = y0 + (y1 - y0) * ue - Math.sin(Math.PI * clamp01(u - i * 0.035)) * unit * 0.12;
    ctx.fillStyle = `rgba(255,${210 + i * 6},${90 + i * 20},${0.75 - i * 0.11})`;
    ctx.beginPath(); ctx.arc(tx, ty, (22 - i * 2.6) * k, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  if (u < 1) drawPopText(ctx, label, { x: x + 70 * k, y: y - 46 * k, size: 64 * k, maxW: 300 * k, appear: u / 0.2, color: "#FFE566", tilt: -6 });
}

export async function buildOutro(o: {
  W: number; H: number; fps: number; lab: LabStyle; accent: string; shots: AppShot[]; rng: () => number; cta: string; copy: FrameCopy;
  /** The scene ended on a nat 20: show the bounty it posted on Home. */
  bounty?: boolean;
  /** Footage kind to land on instead of Home when the library has it (battle tape, closet, mimic). */
  prefer?: string;
}): Promise<Segment | null> {
  const { W, H, fps } = o;
  // A bounty wants a real bounty capture; failing that, a Home still that marks a chip (we badge it ourselves).
  const bountyShot = o.bounty ? (pickShot(o.shots, "bounty", o.rng, o.lab) ?? pickShot(o.shots.filter(s => s.chip), "home", o.rng, o.lab)) : null;
  const preferShot = !bountyShot && o.prefer ? pickShot(o.shots, o.prefer, o.rng, o.lab) : null;
  const shot = bountyShot ?? preferShot ?? pickShot(o.shots, "home", o.rng, o.lab) ?? pickShot(o.shots, "habit", o.rng, o.lab);
  if (!shot) return null;
  const bounty = !!o.bounty;
  const L = outroLayout(W, H);
  const unit = Math.min(W, H);
  const backdrop = await phoneBackdrop(o.lab, W, H);
  const SHRINK = 0.6, SWAP = 0.45;
  // Bounty beat: once Home is in, the camera pushes in on the bounty chip, the
  // stickers and the assistant explain, then it pulls back and the CTA lands.
  const HL = 0.8, PULL = HL + 1.6;
  // With no CTA to land (a person closes the video), the bounty beat ends as the camera pulls back.
  const END = bounty ? PULL + (o.cta ? 1.3 : 0.5) : 2.6;
  const textAt = bounty ? PULL + 0.2 : SHRINK - 0.1;
  const chip = bounty ? shot.chip ?? null : null;
  const drawBadge = !!chip && shot.kind !== "bounty";
  const assistant = bounty ? await loadAssistant() : null;
  const cue: AssistantCue = {
    text: "Finish it vithin ze hour, dahling.", side: "left", start: HL + 0.45, end: PULL + 0.35,
    figH: L.portrait ? 0.17 : 0.3, feetY: 0.99, bubbleY: L.portrait ? 0.87 : 0.8, seed: 7,
  };
  const frames = Math.round(END * fps);
  const aspect = shot.size[0] / shot.size[1];
  // Start: a screen big enough to cover the whole frame, level; end: the resting phone.
  const startH = Math.max(H, W / aspect) * 1.02;
  const geomAt = (t: number): PhoneGeom => {
    const e = easeInOutQuint(t / SHRINK);
    return phoneGeom({
      cx: W / 2 + (L.phone.cx - W / 2) * e, cy: H / 2 + (L.phone.cy - H / 2) * e,
      screenH: startH + (L.phone.screenH - startH) * e, tilt: -3 * e, capture: shot.size,
    });
  };

  // The push-in target: the chip on the resting phone.
  let cam: Camera | null = null;
  if (bounty && chip) {
    const restG = geomAt(SHRINK);
    const [cx, cy] = screenToFrame(restG, chip[0] + chip[2] / 2, chip[1] + chip[3] / 2);
    const chipW = (chip[2] / shot.size[0]) * restG.screenW;
    const zoom = Math.min(2.2, (W * 0.34) / chipW);
    cam = new Camera(W, H, [
      { t: 0, zoom: 1 }, { t: HL - 0.1, zoom: 1 },
      { t: HL + 0.3, zoom, x: cx, y: cy, ease: "out" },
      { t: PULL, zoom: zoom * 0.97, x: cx, y: cy },
      { t: PULL + 0.45, zoom: 1, ease: "inOut" },
    ]);
  }

  return {
    frames,
    flashIn: false,
    audio: cues(
      sfx("sweep", 0.05, { gain: 0.45 }),
      bounty ? sfx("tapPrimary", HL + 0.2) : null,
      bounty ? sfx("tapPrimary", HL + 0.45, { gain: 0.7 }) : null,
      bounty && assistant ? sfx("labAssistant", cue.start) : null,
    ),
    async draw(ctx, f, env) {
      const t = f / fps;
      const cs = cam?.at(t);
      ctx.save();
      if (cam && cs) cam.apply(ctx, cs);
      ctx.drawImage(backdrop, 0, 0);
      const g = geomAt(t);
      const home = t > SWAP - 0.05 ? await shot.frameAt(t - SWAP, true) : null;
      const mix = clamp01((t - SWAP) / 0.35);
      drawPhone(ctx, g, (c, w, h) => {
        // The scene's last frame rides the screen down: first matching the frame exactly, then covering the screen.
        if (env.prev && mix < 1) {
          const e = easeInOutQuint(t / SHRINK);
          const match = g.screenH / startH;          // frame px → screen px at the start
          const cover = Math.max(w / W, h / H);       // cover-fit at the end
          const s = match + (cover - match) * e;
          const dw = W * s, dh = H * s;
          c.drawImage(env.prev, (w - dw) / 2, (h - dh) / 2, dw, dh);
        }
        if (home && mix > 0) {
          c.save();
          c.globalAlpha = mix;
          c.drawImage(home, 0, 0, w, h);
          c.restore();
        }
        if (chip && drawBadge && t > SWAP) drawBountyBadge(c, chip, w / shot.size[0], t - SWAP);
        if (chip && t > HL && t < PULL + 0.5) drawChipSpotlight(c, chip, w / shot.size[0], t - HL, clamp01((PULL + 0.5 - t) / 0.3));
      }, { shadow: t > SHRINK * 0.5 });
      ctx.restore();

      // No CTA (a person closes the video and carries it): the phone speaks for itself.
      const appear = (t - textAt) / 0.3;
      if (o.cta) {
        drawPopText(ctx, END_CARD_HOOK, { x: L.textX, y: L.textY[0], size: unit * 0.085, maxW: L.textW, appear, color: "#FFFFFF", tilt: -2 });
        drawPopText(ctx, o.cta, { x: L.textX, y: L.textY[1], size: unit * 0.12, maxW: L.textW, appear: appear - 0.4, color: "#FFE566", tilt: -2 });
        drawPopText(ctx, "GOOGLE PLAY + APP STORE", {
          x: L.textX, y: L.textY[1] + unit * (L.portrait ? 0.1 : 0.12), size: unit * 0.045, maxW: L.textW, appear: appear - 0.8, color: o.accent,
        });
      } else if (o.copy.hook[0]) {
        drawPopText(ctx, o.copy.hook[0], { x: L.textX, y: L.textY[0], size: unit * 0.09, maxW: L.textW, appear, color: "#FFFFFF", tilt: -2 });
        if (o.copy.hook[1]) drawPopText(ctx, o.copy.hook[1], { x: L.textX, y: L.textY[1], size: unit * 0.08, maxW: L.textW, appear: appear - 0.4, color: "#FFE566", tilt: -2 });
      }
      if (bounty) {
        // Above and below the chip (as the camera sees it), clear of the chip itself; else high on the screen.
        const at = (x: number, y: number): [number, number] => {
          const [fx, fy] = screenToFrame(g, x, y);
          return cam && cs ? cam.pt(cs, fx, fy) : [fx, fy];
        };
        const top = chip ? at(chip[0] + chip[2] * 0.45, chip[1] - chip[3] * 1.05) : at(shot.size[0] * 0.5, shot.size[1] * 0.3);
        const bot = chip ? at(chip[0] + chip[2] * 0.55, chip[1] + chip[3] * 2.0) : at(shot.size[0] * 0.5, shot.size[1] * 0.38);
        drawSticker(ctx, { x: top[0], y: top[1], text: "BOUNTY POSTED!", t: t - HL - 0.2, life: PULL - HL - 0.2, unit, tilt: -5, size: 60 });
        drawSticker(ctx, { x: bot[0], y: bot[1], text: "FINISH IN 1 HOUR · +1 BRAIN SLUG", t: t - HL - 0.45, life: PULL - HL - 0.45, unit, tilt: 3, size: 40, paper: "#FFE566" });
        if (assistant) drawAssistantCue(ctx, assistant, cue, t, W, H);
      } else if (o.copy.tagline) {
        const [sx, sy] = screenToFrame(g, shot.size[0] * 0.78, shot.size[1] * 0.9);
        drawSticker(ctx, { x: sx, y: sy, text: o.copy.tagline, t: t - SHRINK - 0.35, unit, tilt: -6, size: 50 });
      }
    },
  };
}

/** Screen-local: dims Home around the bounty chip and rings it in pulsing gold. */
function drawChipSpotlight(c: SKRSContext2D, chip: [number, number, number, number], k: number, u: number, fade = 1): void {
  const [x, y, w, h] = chip.map(v => v * k);
  const inE = easeOutExpo(clamp01(u / 0.4)) * fade;
  const pad = h * 0.22, r = h * 0.3;
  c.save();
  c.fillStyle = `rgba(10,6,16,${0.42 * inE})`;
  c.beginPath();
  c.rect(-1e4, -1e4, 2e4, 2e4);
  c.roundRect(x - pad, y - pad * 1.6, w + pad * 2, h + pad * 2.6, r);
  c.fill("evenodd");
  const pulse = 0.5 + 0.5 * Math.sin(u * 7.5);
  c.strokeStyle = `rgba(255,214,90,${(0.55 + 0.35 * pulse) * inE})`;
  c.lineWidth = h * (0.035 + 0.02 * pulse);
  c.shadowColor = "rgba(255,200,60,0.8)";
  c.shadowBlur = h * 0.35 * inE;
  const grow = (1 - inE) * h * 0.4;
  c.beginPath();
  c.roundRect(x - pad - grow, y - pad * 1.6 - grow, w + (pad + grow) * 2, h + pad * 2.6 + grow * 2, r);
  c.stroke();
  c.restore();
}

/**
 * The app's ChipBountyBadge, for a Home capture without a real bounty: a 2dp
 * BOUNTY_GOLD ring breathing 0.35→1 every 700ms, and a gold "🎯 59m" pill on the
 * chip's top edge (the target drawn, not an emoji glyph). Sizes are the app's dp
 * at the capture's density.
 */
function drawBountyBadge(c: SKRSContext2D, chip: [number, number, number, number], k: number, u: number): void {
  const GOLD = "#F2B233";
  const dp = (2424 / 923) * k;                       // Pixel 10: 1080×2424 px ≈ 411×923 dp
  const [x, y, w, h] = chip.map(v => v * k);
  const appear = clamp01(u / 0.25);
  const breathe = 0.35 + 0.65 * (0.5 - 0.5 * Math.cos((u * 1000 / 700) * Math.PI));
  c.save();
  c.globalAlpha = appear * breathe;
  c.strokeStyle = GOLD;
  c.lineWidth = 2 * dp;
  c.beginPath();
  c.roundRect(x - 3 * dp + dp, y - dp + dp, w + 4 * dp - 2 * dp, h + 2 * dp - 2 * dp, 8 * dp);
  c.stroke();
  c.restore();
  // Pill: 13dp tall, 5dp side padding, centered on the chip's top edge (top: -8dp).
  const ph = 13 * dp, fs = 9 * dp, padX = 5 * dp;
  c.save();
  c.globalAlpha = appear;
  c.font = `800 ${fs}px sans-serif`;
  const label = "59m";
  const tw = c.measureText(label).width, icon = fs * 1.05, gap = fs * 0.3;
  const pw = padX * 2 + icon + gap + tw;
  const px = x + w / 2 - pw / 2, py = y - 8 * dp;
  c.fillStyle = GOLD;
  c.beginPath(); c.roundRect(px, py, pw, ph, ph / 2); c.fill();
  // 🎯: red/white rings with a dark dart dot.
  const cx = px + padX + icon / 2, cy = py + ph / 2, R = icon * 0.46;
  for (const [rr, col] of [[1, "#D9312B"], [0.68, "#FFFFFF"], [0.38, "#D9312B"]] as [number, string][]) {
    c.fillStyle = col; c.beginPath(); c.arc(cx, cy, R * rr, 0, Math.PI * 2); c.fill();
  }
  c.fillStyle = "#1A1205"; c.beginPath(); c.arc(cx + R * 0.1, cy - R * 0.1, R * 0.14, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#1A1205";
  c.textBaseline = "middle";
  c.fillText(label, px + padX + icon + gap, cy + dp * 0.3);
  c.restore();
}
