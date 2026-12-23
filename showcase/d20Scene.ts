// ----------------------------------------------------------------
// D20 Roll scene: the monster stands in its lab, the Home D20 (in that lab's
// skin) tumbles and lands, the encounter it rolled pops up, the monster
// reacts, the lab assistant weighs in, then the CTA. "triple" rolls all
// three lab skins side by side over a three-lab backdrop.
//
// 6.2: ze monster is ze app's live rig (rig/host.ts), dressed from ze Closet;
// it watches ze die and reacts with a library move (nat 20: cheer / jump /
// ta-da; nat 1: tantrum / nope; 11+: a nod; else a shrug).
// ----------------------------------------------------------------
import { SKRSContext2D, Image, loadImageCached, drawLabBackdrop, drawPopText, clamp01 } from "../utils/canvasKit";
import { loadAssistant, drawAssistantCue, AssistantCue } from "../utils/labAssistant";
import { mulberry32, pick } from "../utils/rng";
import { simulateRoll, D20Sim } from "../d20/motion";
import { loadD20Assets, drawD20, LabStyle, LAB_STYLES, LAB_LABEL, LAB_BACKDROP, skinAccent, D20Assets } from "../d20/render";
import { D20_REVEALS, rollLabel } from "../d20/encounters";
import { loadAppRig } from "../rig/appRig";
import { RigActor } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { findMonster, rigRoster, randomOutfit } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, drawFloorLight, drawRevealBanner, drawCtaBeat } from "./rigStage";
import type { Segment } from "./encode";

export type { Segment };

export interface D20SceneOpts {
  W: number; H: number; fps: number;
  mode: LabStyle | "triple";
  /** Landing face per die (1 entry for single, 3 for triple — steam, bio, chem). */
  faces: number[];
  /** App id or name; random when omitted. */
  monster?: string;
  seed: number;
  headline?: string;
  subtext?: string;
  /** Lab assistant speech bubble during the reveal. */
  assistant: boolean;
  /** CTA end beat; omit or blank for none (e.g. as a Demo Reel hook). */
  cta?: string;
  /** Seconds the reveal holds before the CTA / end. */
  revealSec?: number;
}

export async function buildD20Scene(o: D20SceneOpts): Promise<Segment & { describe: string }> {
  const { W, H, fps } = o;
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const skins: LabStyle[] = o.mode === "triple" ? LAB_STYLES : [o.mode];
  const triple = skins.length === 3;

  // ---- timing ----
  const ROLL_AT = 0.5, TUMBLE = 1.2, STAGGER = 0.14;
  const lastLand = ROLL_AT + TUMBLE + (skins.length - 1) * STAGGER;
  const revealAt = lastLand + 0.6;
  const revealSec = o.revealSec ?? (o.assistant ? 2.7 : 1.4);
  const ctaSec = o.cta?.trim() ? 1.8 : 0;
  const totalSec = revealAt + revealSec + ctaSec;
  const frames = Math.round(totalSec * fps);

  // ---- layout ----
  const dieR = triple ? (portrait ? W * 0.115 : unit * 0.12) : (portrait ? W * 0.2 : unit * 0.17);
  const dieY = portrait ? H * 0.27 : H * 0.36;
  const dieXs = triple
    ? (portrait ? [0.19, 0.5, 0.81] : [0.13, 0.31, 0.49]).map(f => W * f)
    : [portrait ? W / 2 : W * 0.3];
  const bannerX = portrait ? W / 2 : (triple ? W * 0.31 : W * 0.3);
  const bannerY = dieY + dieR * (triple ? 2.75 : 1.62);
  const heroW = portrait ? W * 0.8 : H * 0.74;
  const heroX = portrait ? W * 0.58 : W * (triple ? 0.78 : 0.66);
  const feetY = portrait ? H * 0.955 : H * 0.975;

  // ---- assets ----
  const [dice, backdrops, assistantArt] = await Promise.all([
    Promise.all(skins.map(s => loadD20Assets(s))),
    Promise.all(skins.map(s => loadImageCached(LAB_BACKDROP[s]))),
    o.assistant ? loadAssistant() : Promise.resolve(null as Image | null),
  ]);
  const sims: D20Sim[][] = skins.map((_, i) => simulateRoll({
    totalFrames: frames, fps, rollAtSec: ROLL_AT + i * STAGGER, tumbleSec: TUMBLE,
    startFace: 20, landFace: o.faces[i] ?? 20, rand: mulberry32(o.seed + 101 * (i + 1)),
  }));

  // ---- monster (ze app's rig) ----
  const rt = await loadAppRig();
  const rng = mulberry32(o.seed ^ 0x5eed);
  const monster = findMonster(rt, o.monster) ?? pick(rigRoster(rt), rng);
  const outfit = randomOutfit(rt, monster.id, rng, { ride: "none" });
  const faces = skins.map((_, i) => o.faces[i] ?? 20);
  const nat20 = faces.includes(20), nat1 = !triple && faces[0] === 1;
  const actor = RigActor.create(rt, { monsterId: monster.id, outfit, mood: nat1 ? "okay" : "happy", seed: o.seed, fps });
  actor.playNamed("look", ROLL_AT + 0.15);
  const reaction = nat20 ? pick(["cheer", "jump", "tada"], rng) : nat1 ? pick(["tantrum", "nope"], rng) : faces.some(f => f >= 11) ? "nod" : "shrug";
  actor.playNamed(reaction, revealAt - 0.35);
  const ground = groundY(rt, monster.id);
  const boxX = heroX - heroW / 2, boxY = boxTop(feetY, heroW, ground);
  const layer = new RigLayer(rt, W, H, rigScaleFor(heroW));

  const accent = skinAccent(skins[triple ? 1 : 0]);
  const reveal = D20_REVEALS[faces[0]] ?? D20_REVEALS[20];
  const cue: AssistantCue | null = o.assistant ? {
    text: triple ? "Every lab rolls its own die, dahling." : reveal.bubble,
    side: "left", start: revealAt + 0.25, end: revealAt + revealSec - 0.05,
    figH: portrait ? 0.2 : 0.32, feetY: 0.985, bubbleY: portrait ? 0.72 : 0.5, seed: o.seed % 97,
  } : null;

  return {
    frames,
    describe: `${monster.name} · ${o.mode} → [${faces.join(", ")}] · ${reaction}`,
    async draw(ctx, f) {
      const t = f / fps;
      // Backdrop: the die's own lab, or the three labs side by side.
      if (triple) {
        const colW = W / 3;
        backdrops.forEach((img, i) => drawLabBackdrop(ctx, img, Math.round(i * colW), 0, Math.ceil(colW), H));
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        for (let i = 1; i < 3; i++) ctx.fillRect(Math.round(i * colW) - 3, 0, 6, H);
      } else {
        drawLabBackdrop(ctx, backdrops[0], 0, 0, W, H);
      }

      // Monster.
      drawFloorLight(ctx, heroX, feetY, heroW, skins[triple ? 1 : 0]);
      layer.begin();
      layer.draw(actor, t, boxX, boxY, heroW);
      layer.composite(ctx);

      // Dice.
      skins.forEach((skin, i) => drawD20(ctx, sims[i][Math.min(f, frames - 1)], dice[i] as D20Assets, { cx: dieXs[i], cy: dieY, radius: dieR }));

      // Lab labels under the triple dice until the results replace them.
      if (triple) {
        skins.forEach((skin, i) => {
          const landed = t >= ROLL_AT + TUMBLE + i * STAGGER + 0.45;
          drawPopText(ctx, landed ? String(faces[i]) : LAB_LABEL[skin], {
            x: dieXs[i], y: dieY + dieR * 1.55, size: landed ? unit * 0.075 : unit * 0.042, maxW: W / 3.3,
            appear: landed ? (t - (ROLL_AT + TUMBLE + i * STAGGER + 0.45)) / 0.3 : (t - 0.15) / 0.3,
            color: skinAccent(skin),
          });
        });
      }

      // Headline / subtext up top, gone once the CTA takes over.
      if (t < revealAt + revealSec) {
        const hx = portrait ? W / 2 : bannerX;
        drawPopText(ctx, o.headline ?? "", { x: hx, y: portrait ? H * 0.065 : H * 0.1, size: unit * 0.1, maxW: portrait ? W * 0.9 : W * 0.5, appear: (t - 0.1) / 0.3, tilt: -2 });
        drawPopText(ctx, o.subtext ?? "", { x: hx, y: portrait ? H * 0.12 : H * 0.18, size: unit * 0.055, maxW: portrait ? W * 0.85 : W * 0.5, appear: (t - 0.35) / 0.3, color: "#FFFFFF" });
      }

      // Reveal banner (cleared once the CTA takes the screen).
      if (t >= revealAt && t < revealAt + revealSec) {
        const a = (t - revealAt) / 0.3;
        drawRevealBanner(ctx, triple
          ? { x: bannerX, y: bannerY, maxW: portrait ? W * 0.9 : W * 0.55, kicker: "PICK YOUR LAB, DOCTOR", title: "STEAM · BIO · CHEM", accent, appear: a, scale: unit / 1080 }
          : { x: bannerX, y: bannerY, maxW: portrait ? W * 0.9 : W * 0.55, kicker: rollLabel(faces[0]), title: reveal.title, accent, appear: a, scale: unit / 1080 });
      }

      if (cue && assistantArt) drawAssistantCue(ctx, assistantArt, cue, t, W, H);

      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - (revealAt + revealSec), accent);

      // Brief white kick on a nat 20 landing (single die only).
      if (!triple && faces[0] === 20) {
        const k = t - (lastLand + 0.5);
        if (k > 0 && k < 0.25) {
          ctx.fillStyle = `rgba(255,250,230,${0.28 * (1 - clamp01(k / 0.25))})`;
          ctx.fillRect(0, 0, W, H);
        }
      }
    },
  };
}
