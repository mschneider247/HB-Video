// ----------------------------------------------------------------
// A phone clip: real app footage (AppShots/) playing on a drawn phone, for
// the "it's a real app" beats of an episode. More general than the old
// opener (appFrame.ts):
//
//   - plays any window of a recording (`from`, `dur`), or several windows
//     back to back (`cuts`: the swim log, then the HABIT COMBO it earned);
//   - taps land where the finger did, with the app's tap sound;
//   - `xp`: the habit's +XP arcs off the tap into the monster card;
//   - `dive`: the camera ends inside the monster card, so the next scene
//     reads as the monster jumping out of the app;
//   - one or two lines of copy over the top, and paper stickers;
//   - `enter: false` keeps the phone still (quick montage cuts).
// ----------------------------------------------------------------
import { SKRSContext2D, Image, clamp01, easeOutExpo, easeInOutCubic, drawPopText } from "../utils/canvasKit";
import { Camera } from "./camera";
import { AppShot } from "./appShots";
import { drawPhone, phoneGeom, screenToFrame, PhoneGeom } from "./phone";
import { openerLayout, phoneBackdrop, drawXpFlight } from "./appFrame";
import { drawTap, drawSticker } from "./popups";
import { sfx, cues, AudioCue, SfxKey } from "./sfx";
import type { LabStyle } from "../d20/render";
import type { Segment } from "./encode";

export interface PhoneCut {
  shot: AppShot;
  /** Seconds into the shot (after its trimStart). */
  from: number;
  dur: number;
}

export interface PhoneClipOpts {
  W: number; H: number; fps: number; lab: LabStyle;
  cuts: PhoneCut[];
  /** Copy over the top: line 1 white from the start, line 2 gold at `lineAt`. */
  hook?: [string, string?];
  lineAt?: number;
  /** Taps, in clip seconds and capture px (on whichever cut is playing then). */
  taps?: { x: number; y: number; at: number; sound?: SfxKey | null }[];
  /** +XP arcs from a capture point into the card (of the cut playing at `at`). */
  xp?: { at: number; x: number; y: number; label?: string; log?: boolean };
  /** End inside the last cut's monster card. */
  dive?: boolean;
  stickers?: { text: string; at: number; life?: number; x?: number; y?: number; tilt?: number; size?: number; paper?: string }[];
  /** Phone floats in (default true). */
  enter?: boolean;
  flashIn?: boolean;
}

export async function buildPhoneClip(o: PhoneClipOpts): Promise<Segment & { seconds: number }> {
  const { W, H, fps } = o;
  const L = openerLayout(W, H);
  const unit = Math.min(W, H);
  const backdrop = await phoneBackdrop(o.lab, W, H);
  const starts: number[] = [];
  let total = 0;
  for (const c of o.cuts) { starts.push(total); total += c.dur; }
  const DIVE = o.dive ? 0.7 : 0;
  const END = total + DIVE;
  const frames = Math.round(END * fps);
  const enter = o.enter !== false;
  const cutAt = (t: number) => {
    let i = 0;
    starts.forEach((s, k) => { if (t >= s) i = k; });
    return i;
  };
  const capture = o.cuts[0].shot.size;

  const geomAt = (t: number): PhoneGeom => {
    const e = enter ? easeOutExpo(t / 0.45) : 1;
    const tilt = enter ? -8 + 5 * e + 3 * easeInOutCubic((t - total + 0.6) / 0.9) : -2 + 2 * easeInOutCubic((t - total + 0.4) / 0.5);
    return phoneGeom({ ...L.phone, cy: L.phone.cy + (1 - e) * H * 0.3, tilt, capture });
  };

  // Dive: into the last cut's card with the phone level.
  const last = o.cuts[o.cuts.length - 1].shot;
  const cam = new Camera(W, H, [{ t: 0, zoom: 1.0 }]);
  if (o.dive && last.card) {
    const card = last.card;
    const restG = phoneGeom({ ...L.phone, tilt: 0, capture });
    const [tx, ty] = screenToFrame(restG, card[0] + card[2] / 2, card[1] + card[3] / 2);
    const cardW = (card[2] / capture[0]) * restG.screenW, cardH = (card[3] / capture[1]) * restG.screenH;
    cam.key({ t: total - 0.05, zoom: 1.05 });
    cam.key({ t: END, zoom: Math.max(W / cardW, H / cardH) * 0.98, x: tx, y: ty, ease: "in" });
  }

  const FLY = 0.47;
  const audio: AudioCue[] = cues(
    ...(o.taps ?? []).map(tp => (tp.sound === null ? null : sfx(tp.sound ?? "tapChip", tp.at))),
    o.xp && o.xp.log !== false ? sfx("habitComplete", o.xp.at) : null,
    o.xp ? sfx("sweep", o.xp.at + 0.05, { gain: 0.55 }) : null,
    ...(o.stickers ?? []).map(s => sfx("tapPrimary", s.at, { gain: 0.35 })),
  );

  return {
    frames, seconds: END, audio, flashIn: o.flashIn,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const ci = cutAt(Math.min(t, total - 1e-3));
      const cut = o.cuts[ci];
      const local = Math.min(cut.dur, t - starts[ci]);
      const img: Image = await cut.shot.frameAt(cut.from + local);
      const g = geomAt(t);
      const s = cam.at(t);
      ctx.save();
      cam.apply(ctx, s);
      ctx.drawImage(backdrop, 0, 0);
      drawPhone(ctx, g, (c, w, h) => c.drawImage(img, 0, 0, w, h));
      for (const tp of o.taps ?? []) {
        const [px, py] = screenToFrame(g, tp.x, tp.y);
        drawTap(ctx, px, py, t - tp.at, unit);
      }
      const card = cut.shot.card;
      if (o.xp && card) {
        const [x0, y0] = screenToFrame(g, o.xp.x, o.xp.y);
        const [x1, y1] = screenToFrame(g, card[0] + card[2] / 2, card[1] + card[3] / 2);
        drawXpFlight(ctx, x0, y0, x1, y1, (t - o.xp.at) / FLY, unit, o.xp.label ?? "+XP");
        const glow = clamp01(1 - Math.abs(t - o.xp.at - FLY) / 0.25);
        if (glow > 0) {
          const gr = (card[2] / capture[0]) * g.screenW * 0.75;
          const grad = ctx.createRadialGradient(x1, y1, 0, x1, y1, gr);
          grad.addColorStop(0, `rgba(255,236,150,${0.55 * glow})`);
          grad.addColorStop(1, "rgba(255,236,150,0)");
          ctx.fillStyle = grad;
          ctx.beginPath(); ctx.arc(x1, y1, gr, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.restore();

      if (o.hook) {
        const fade = o.dive ? clamp01((total + 0.15 - t) / 0.25) : 1;
        drawPopText(ctx, o.hook[0], { x: L.textX, y: L.textY[0], size: unit * (L.portrait ? 0.1 : 0.09), maxW: L.textW, appear: ((t - 0.1) / 0.3) * fade, tilt: -2, color: "#FFFFFF" });
        if (o.hook[1]) drawPopText(ctx, o.hook[1], { x: L.textX, y: L.textY[1], size: unit * (L.portrait ? 0.088 : 0.08), maxW: L.textW, appear: ((t - (o.lineAt ?? 0.6)) / 0.3) * fade, tilt: -2, color: "#FFE566" });
      }
      for (const st of o.stickers ?? []) {
        const [sx, sy] = st.x != null && st.y != null ? screenToFrame(g, st.x, st.y) : [W / 2, H * 0.86];
        drawSticker(ctx, { x: sx, y: sy, text: st.text, t: t - st.at, life: st.life ?? END - st.at, unit, tilt: st.tilt ?? -4, size: st.size ?? 48, paper: st.paper });
      }
    },
  };
}
