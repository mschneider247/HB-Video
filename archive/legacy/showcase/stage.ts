// ----------------------------------------------------------------
// Shared "stage" pieces for the canvas-rendered showcase videos: the monster
// as a sprite (rendered by blink.ts's composeFrame onto a clear canvas, so it
// can stand on any backdrop), its idle-blink + reaction track, the reveal
// banner, and the CTA end beat.
// ----------------------------------------------------------------
import { composeFrame, generateTimeline, type Mood, type EyeState, type Block, type FrameOpts } from "../blink";
import type { RandomModel } from "../utils/autoModel";
import { Image, SKRSContext2D, loadImage, drawPopText, easeOutBack, clamp01, registerFonts, FONT_BANGERS } from "../utils/canvasKit";

export interface MonsterPose {
  mood: Mood;
  eye: EyeState;
  mainArm?: FrameOpts["mainArm"];
  offArm?: FrameOpts["offArm"];
}

/** Lazily renders + memoizes each distinct pose of one monster at one size. */
export class MonsterSprite {
  private cache = new Map<string, Promise<Image>>();
  /** Monster art is 600×800, so sprites keep that 3:4 box. */
  constructor(private model: RandomModel, public readonly w: number, public readonly h = Math.round(w * 4 / 3)) {}

  get(p: MonsterPose): Promise<Image> {
    const key = `${p.mood}|${p.eye}|${p.mainArm ?? ""}|${p.offArm ?? ""}`;
    let img = this.cache.get(key);
    if (!img) {
      const m = this.model;
      img = composeFrame({
        monster: m.monster, mood: p.mood, eyeState: p.eye, bgColor: "transparent",
        clothing: m.clothing, bottom: m.bottom, base: m.base, mainHand: m.mainHand,
        cape: m.cape, wig: m.wig, mustache: m.mustache, armsFrom: m.armsFrom, eyesFrom: m.eyesFrom,
        mainArm: p.mainArm, offArm: p.offArm, width: this.w, height: this.h,
      }).then(buf => loadImage(buf));
      this.cache.set(key, img);
    }
    return img;
  }
}

export type Reaction = "cheer" | "slump" | "nod" | "none";

/** Idle blinking before `reactAt`; then a reaction — cheer (wide eyes + wave),
 *  slump (upset, head scratch), nod (happy) — and idle blinking in the new mood. */
export function buildMonsterTrack(
  baseMood: Mood, totalSec: number, reactAt: number, reaction: Reaction, seed: number,
): (t: number) => MonsterPose {
  const before = generateTimeline(baseMood, Math.max(0.2, reactAt), seed, { moodDriftChance: 0 });
  const afterMood: Mood = reaction === "cheer" ? "excited" : reaction === "slump" ? "upset" : reaction === "nod" ? "happy" : baseMood;
  const forced: EyeState = reaction === "cheer" ? "openWide" : reaction === "slump" ? "closed" : "wink";
  const after = generateTimeline(afterMood, Math.max(0.2, totalSec - reactAt), seed + 1, {
    moodDriftChance: 0,
    ...(reaction !== "none" ? { forceEyeStateAt: 0.05, forceEyeState: forced, forceEyeStateDur: reaction === "slump" ? 0.5 : 0.9 } : {}),
  });
  const sample = (blocks: Block[], t: number): Block => {
    let acc = 0;
    for (const b of blocks) { acc += b.duration; if (t < acc) return b; }
    return blocks[blocks.length - 1];
  };
  return (t: number) => {
    if (t < reactAt || reaction === "none") {
      const b = t < reactAt ? sample(before, t) : sample(after, t - reactAt);
      return { mood: b.mood, eye: b.state };
    }
    const lt = t - reactAt;
    const b = sample(after, lt);
    const beat = Math.floor(lt / 0.26) % 2; // MonsterAvatar's 260ms gesture frames
    if (reaction === "cheer" && lt < 1.6) return { mood: b.mood, eye: b.state, mainArm: "fist", offArm: beat ? "wave2" : "wave1" };
    if (reaction === "slump" && lt < 1.3) return { mood: b.mood, eye: b.state, offArm: beat ? "scratch2" : "scratch1" };
    return { mood: b.mood, eye: b.state };
  };
}

/** A small bob so a held pose still breathes. */
export function idleBob(t: number, amp: number): number {
  return Math.sin(t * Math.PI * 1.1) * amp;
}

/** Dark rounded banner with an accent border: small kicker line + big title. Pops in. */
export function drawRevealBanner(ctx: SKRSContext2D, opts: {
  x: number; y: number; maxW: number; kicker: string; title: string; accent: string; appear: number; scale?: number;
}): void {
  if (opts.appear <= 0) return;
  registerFonts();
  const k = opts.scale ?? 1;
  const kickSize = 46 * k, titleSize = 74 * k;
  const s = Math.max(0.01, easeOutBack(Math.min(1, opts.appear)));
  ctx.save();
  ctx.font = `${titleSize}px "${FONT_BANGERS}"`;
  const titleW = Math.min(opts.maxW * 0.92, ctx.measureText(opts.title).width);
  const w = Math.max(titleW, 260 * k) + 70 * k;
  const titleLines = ctx.measureText(opts.title).width > opts.maxW * 0.92 ? 2 : 1;
  const h = kickSize + titleSize * 1.05 * titleLines + 58 * k;
  ctx.translate(opts.x, opts.y);
  ctx.scale(s, s);
  ctx.globalAlpha = clamp01(opts.appear * 3);
  ctx.fillStyle = "rgba(12,9,16,0.86)";
  ctx.strokeStyle = opts.accent;
  ctx.lineWidth = 6 * k;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 26 * k);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  drawPopText(ctx, opts.kicker, { x: opts.x, y: opts.y - h * s / 2 + (24 * k + kickSize / 2) * s, size: kickSize * s, maxW: opts.maxW * s, appear: 1, color: opts.accent });
  drawPopText(ctx, opts.title, { x: opts.x, y: opts.y + (kickSize / 2 + 6 * k) * s, size: titleSize * s, maxW: opts.maxW * 0.92 * s, appear: 1, color: "#FFFFFF" });
}

/** CTA end beat: the frame dims and the call to action slams in, center screen. */
export function drawCtaBeat(ctx: SKRSContext2D, W: number, H: number, cta: string, t: number, accent: string): void {
  if (t <= 0) return;
  ctx.save();
  ctx.fillStyle = `rgba(6,4,10,${0.62 * clamp01(t / 0.3)})`;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  const unit = Math.min(W, H);
  drawPopText(ctx, "HABIT BEAST", { x: W / 2, y: H * 0.5 - unit * 0.13, size: unit * 0.075, maxW: W * 0.8, appear: t / 0.3, color: "#FFFFFF" });
  drawPopText(ctx, cta, { x: W / 2, y: H * 0.5, size: unit * 0.13, maxW: W * 0.9, appear: (t - 0.12) / 0.32, color: "#FFE566", tilt: -2 });
  drawPopText(ctx, "GOOGLE PLAY + APP STORE", { x: W / 2, y: H * 0.5 + unit * 0.12, size: unit * 0.05, maxW: W * 0.85, appear: (t - 0.3) / 0.3, color: accent });
}
