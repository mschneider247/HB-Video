// ----------------------------------------------------------------
// A people shot: a bite of real footage (People/people.json) with what it
// needs to tell its beat of the story:
//   - captions of what's said (showcase/captions.ts),
//   - a name tag ("MICHAEL · MADE HABIT BEAST", minus what the caption says),
//   - for habit B-roll, the app's habit chip ticking over the real thing
//     (SWIM ✓ +XP: the moment a real habit becomes the game),
//   - paper stickers, and
//   - the end card (TRAIN YOUR BEAST / habitbeast.com / FREE TO PLAY · NO ADS) landing over the
//     last line, so the closing person *is* the call to action.
// The voice rides along as the segment's audio, with the app's tick sounds.
// ----------------------------------------------------------------
import { SKRSContext2D, clamp01, drawPopText } from "../utils/canvasKit";
import { Bite } from "./people";
import { captionGroups, drawCaptions } from "./captions";
import { drawHabitToast, drawSticker, HabitCat } from "./popups";
import { sfx, cues, AudioCue } from "./sfx";
import type { Segment } from "./encode";
import { END_CARD_HOOK, END_CARD_TAG, END_CARD_STORES } from "../constants";

export interface PersonShotOpts {
  W: number; H: number; fps: number;
  bite: Bite;
  /** Seconds into the bite to start, and how long to run (default: the rest). */
  from?: number;
  dur?: number;
  /** Captions for the spoken words (default on when there are words). */
  captions?: boolean;
  /** Either part may be empty (left out when the caption already says it). */
  nameTag?: { name: string; role: string };
  /** The app's habit chip ticks over the footage at `at`. */
  chip?: { name: string; cat: HabitCat; at: number; xp?: number };
  stickers?: { text: string; at: number; life?: number; x?: number; y?: number; tilt?: number; size?: number; paper?: string }[];
  /** End card lands at `at` (seconds into the shot); `stores` adds iOS + Android when the line doesn't say it. */
  cta?: { text: string; at: number; accent: string; stores?: boolean };
  /** Background sound under a silent bite (the sea under swim B-roll). */
  ambient?: AudioCue | null;
  flashIn?: boolean;
}

export function buildPersonShot(o: PersonShotOpts): Segment & { seconds: number } {
  const { W, H, fps, bite } = o;
  const from = Math.max(0, o.from ?? 0);
  const dur = Math.max(0.3, Math.min(bite.duration - from, o.dur ?? bite.duration - from));
  const frames = Math.round(dur * fps);
  const unit = Math.min(W, H);
  const portrait = W / H < 0.8;
  const cut = bite.frames(W, H);
  const words = bite.words.filter(w => w.e > from && w.s < from + dur);
  const groups = o.captions === false ? [] : captionGroups(words);

  const audio: AudioCue[] = [];
  const voice = bite.audioFile();
  if (voice) audio.push({ file: voice, at: 0, from, dur, gain: bite.gain ?? 1, fadeIn: 0.03, fadeOut: 0.06 });
  if (o.ambient) audio.push({ ...o.ambient, at: 0, dur: Math.min(dur, o.ambient.dur ?? dur), fadeIn: 0.05, fadeOut: 0.15 });
  if (o.chip) audio.push(...cues(sfx("tapChip", o.chip.at + 0.36), sfx("habitComplete", o.chip.at + 0.42)));
  for (const s of o.stickers ?? []) audio.push(...cues(sfx("tapPrimary", s.at, { gain: 0.35 })));

  return {
    frames,
    seconds: dur,
    flashIn: o.flashIn,
    audio,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const bt = from + t;
      // A slow push-in keeps a static phone shot alive.
      const z = 1 + 0.06 * (t / Math.max(1, dur));
      const img = await cut.at(bt);
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(z, z);
      ctx.drawImage(img, -W / 2, -H / 2, W, H);
      ctx.restore();
      // A soft vignette so white captions read on bright sky and sand.
      const g = ctx.createLinearGradient(0, H * 0.5, 0, H);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0.38)");
      ctx.fillStyle = g;
      ctx.fillRect(0, H * 0.5, W, H * 0.5);

      if (o.nameTag) {
        const x = portrait ? W * 0.3 : W * 0.2, y = portrait ? H * 0.16 : H * 0.18;
        const { name, role } = o.nameTag;
        if (name) drawSticker(ctx, { x, y, text: name, t: t - 0.25, life: Math.min(dur - 0.2, 3), unit, tilt: -4, size: 58 });
        if (role) drawSticker(ctx, { x: name ? x + unit * 0.06 : x, y: name ? y + unit * 0.085 : y, text: role, t: t - (name ? 0.45 : 0.25), life: Math.min(dur - 0.4, 2.8), unit, tilt: 3, size: name ? 38 : 46, paper: "#FFE566" });
      }
      if (o.chip) {
        drawHabitToast(ctx, {
          x: W / 2, y: portrait ? H * 0.2 : H * 0.22, name: o.chip.name, cat: o.chip.cat, xp: o.chip.xp ?? 12,
          t: t - o.chip.at, life: Math.max(1.4, dur - o.chip.at - 0.05), unit, from: "left",
        });
      }
      for (const s of o.stickers ?? []) {
        drawSticker(ctx, { x: s.x ?? W / 2, y: s.y ?? H * (portrait ? 0.32 : 0.36), text: s.text, t: t - s.at, life: s.life ?? dur - s.at, unit, tilt: s.tilt ?? -4, size: s.size ?? 54, paper: s.paper });
      }
      if (groups.length) drawCaptions(ctx, groups, bt, W, H, { y: o.cta ? H * (portrait ? 0.58 : 0.62) : undefined });
      if (o.cta) drawEndCard(ctx, W, H, t - o.cta.at, o.cta.text, o.cta.accent, o.cta.stores);
    },
  };
}

/** The end card over the closing person: the bottom darkens, TRAIN YOUR BEAST / the URL / FREE TO PLAY · NO ADS slam in. */
export function drawEndCard(ctx: SKRSContext2D, W: number, H: number, t: number, cta: string, accent: string, stores = false): void {
  if (t <= 0) return;
  const unit = Math.min(W, H);
  const portrait = W / H < 0.8;
  const top = H * (portrait ? 0.66 : 0.6);
  ctx.save();
  const g = ctx.createLinearGradient(0, top - H * 0.08, 0, H);
  g.addColorStop(0, "rgba(6,4,10,0)");
  g.addColorStop(0.25, `rgba(6,4,10,${0.78 * clamp01(t / 0.3)})`);
  g.addColorStop(1, `rgba(6,4,10,${0.9 * clamp01(t / 0.3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, top - H * 0.08, W, H - top + H * 0.08);
  ctx.restore();
  const y0 = top + (H - top) * 0.22;
  drawPopText(ctx, END_CARD_HOOK, { x: W / 2, y: y0, size: unit * 0.1, maxW: W * 0.85, appear: t / 0.28, color: "#FFFFFF", tilt: -2 });
  drawPopText(ctx, cta, { x: W / 2, y: y0 + unit * 0.13, size: unit * 0.12, maxW: W * 0.9, appear: (t - 0.12) / 0.3, color: "#FFE566", tilt: -2 });
  const tag = stores ? `${END_CARD_TAG} · ${END_CARD_STORES}` : END_CARD_TAG;
  drawPopText(ctx, tag, { x: W / 2, y: y0 + unit * 0.25, size: unit * (stores ? 0.05 : 0.062), maxW: W * 0.88, appear: (t - 0.3) / 0.3, color: accent });
}
