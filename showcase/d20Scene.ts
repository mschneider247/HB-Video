// ----------------------------------------------------------------
// D20 Roll scene: the monster stands in its lab, the Home D20 (in that lab's
// skin) tumbles and lands, the encounter it rolled pops up, the monster
// reacts, the lab assistant weighs in. "triple" rolls all three lab skins
// side by side over a three-lab backdrop.
//
// The two big rolls get their own show:
//   nat 1  — CRITICAL FUMBLE: ze die sprouts teeth (ze app's mimic: its own
//            geometry + pose via ze rig bundle, d20/mimic.ts paints it) and
//            hops round ze screen faster and faster under ze app's
//            "CATCH ZE DIE!" banner, until a tap catches it (free reroll)
//            or it bolts off screen.
//   nat 20 — CRITICAL SUCCESS: brain slugs (ze lab's currency) rain down,
//            bounce, and drop into ze slug jar, which fills frame by frame;
//            ze phone outro then shows ze bounty posted on a habit.
//
// 6.2: ze monster is ze app's live rig (rig/host.ts), dressed from ze Closet;
// it watches ze die and reacts with a library move.
// ----------------------------------------------------------------
import { SKRSContext2D, Image, loadImageCached, drawLabBackdrop, drawPopText, clamp01, easeInCubic, registerFonts, FONT_BANGERS } from "../utils/canvasKit";
import { loadAssistant, drawAssistantCue, AssistantCue } from "../utils/labAssistant";
import { mulberry32, pick } from "../utils/rng";
import { simulateRoll, D20Sim } from "../d20/motion";
import { loadD20Assets, drawD20, LabStyle, LAB_STYLES, LAB_LABEL, LAB_BACKDROP, skinAccent, D20Assets } from "../d20/render";
import { drawMimic, mimicPose, mimicTimings, MIMIC_LOOSE, MIMIC_CAUGHT, MIMIC_ESCAPING } from "../d20/mimic";
import { D20_REVEALS, rollLabel } from "../d20/encounters";
import { loadAppRig } from "../rig/appRig";
import { RigActor } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { findMonster, rigRoster, randomOutfit } from "../rig/outfits";
import { sfx, diceRattle, cues as sfxCues } from "./sfx";
import type { RigOutfit } from "../rig/host";
import { boxTop, groundY, rigScaleFor, drawFloorLight, drawRevealBanner, drawCtaBeat, labBackdrop } from "./rigStage";
import { Camera } from "./camera";
import { drawTap, drawSticker } from "./popups";
import { loadSlug, loadJar, planSlugRain, drawSlugRain, drawJar, jarCount } from "./slugs";
import type { Segment } from "./encode";

export type { Segment };

export interface D20SceneOpts {
  W: number; H: number; fps: number;
  mode: LabStyle | "triple";
  /** Landing face per die (1 entry for single, 3 for triple — steam, bio, chem). */
  faces: number[];
  /** App id or name; random when omitted. */
  monster?: string;
  /** Dress the monster in this fit (the episode hero) instead of a random one; rides come off. */
  outfit?: RigOutfit;
  seed: number;
  /** Move / tumble / mimic speed (1 = the app's timing). */
  tempo?: number;
  headline?: string;
  subtext?: string;
  /** Lab assistant speech bubbles. */
  assistant: boolean;
  /** CTA end beat; omit or blank for none (the phone outro carries it). */
  cta?: string;
  /** Seconds the reveal holds before the CTA / end (ordinary faces). */
  revealSec?: number;
}

/** What happened, for the outro (a nat 20 shows its bounty on Home). */
export interface D20Outcome { face: number; bounty: boolean; mimic: "caught" | "escaped" | null }

export async function buildD20Scene(o: D20SceneOpts): Promise<Segment & { describe: string; outcome: D20Outcome; lab: LabStyle }> {
  const { W, H, fps } = o;
  const tempo = o.tempo ?? 1;
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const skins: LabStyle[] = o.mode === "triple" ? LAB_STYLES : [o.mode];
  const triple = skins.length === 3;
  const faces = skins.map((_, i) => o.faces[i] ?? 20);
  const nat1 = !triple && faces[0] === 1;
  const nat20 = !triple && faces[0] === 20;
  const rng = mulberry32(o.seed ^ 0x5eed);
  const rt = await loadAppRig();

  // ---- timing ----
  const ROLL_AT = 0.5, TUMBLE = 1.2 / tempo, STAGGER = 0.14;
  const lastLand = ROLL_AT + TUMBLE + (skins.length - 1) * STAGGER;
  const revealAt = lastLand + 0.55;

  // Nat 1: ze mimic's chase, planned up front (hops speed up like ze app's: each gap 60ms shorter).
  const { hopMs, sproutMs } = mimicTimings(rt);
  const chaseSpeed = tempo * 1.25; // ze video plays ze chase brisker than ze app
  const sproutAt = revealAt + 0.75;
  const caught = nat1 && rng() < 0.6;
  type Hop = { at: number; from: [number, number]; to: [number, number] };
  const hops: Hop[] = [];
  let chaseEnd = sproutAt;
  const dieY = portrait ? H * 0.27 : H * 0.36;
  const dieX0 = portrait ? W / 2 : W * 0.3;
  const mimicR = triple ? 0 : (portrait ? W * 0.13 : unit * 0.12);
  if (nat1) {
    let gap = 1.1, at = sproutAt + sproutMs / 1000 / chaseSpeed + 0.15;
    let from: [number, number] = [dieX0, dieY];
    const spot = (): [number, number] => portrait
      ? [W * (0.18 + rng() * 0.64), H * (0.3 + rng() * 0.32)]
      : [W * (0.1 + rng() * 0.5), H * (0.22 + rng() * 0.45)];
    for (let i = 0; i < 5; i++) {
      let to = spot();
      for (let k = 0; k < 4 && Math.hypot(to[0] - from[0], to[1] - from[1]) < unit * 0.3; k++) to = spot();
      hops.push({ at, from, to });
      from = to;
      at += gap / chaseSpeed;
      gap = Math.max(0.7, gap - 0.06);
    }
    chaseEnd = hops[hops.length - 1].at + hopMs / 1000 / chaseSpeed + (caught ? 0.25 : 0.05);
  }
  const ENDING = caught ? 1.6 : 1.5;
  const RAIN_AT = revealAt + 0.35, RAIN_DUR = 1.7, FALL = 0.55;
  const revealSec = nat1 ? chaseEnd + ENDING - revealAt
    : nat20 ? (RAIN_AT - revealAt) + RAIN_DUR + FALL + 0.7
    : o.revealSec ?? (o.assistant ? 2.5 : 1.4);
  const ctaSec = o.cta?.trim() ? 1.8 : 0;
  const totalSec = revealAt + revealSec + ctaSec;
  const frames = Math.round(totalSec * fps);

  // ---- layout ----
  const dieR = triple ? (portrait ? W * 0.115 : unit * 0.12) : (portrait ? W * 0.2 : unit * 0.17);
  const dieXs = triple
    ? (portrait ? [0.19, 0.5, 0.81] : [0.13, 0.31, 0.49]).map(f => W * f)
    : [dieX0];
  const bannerX = portrait ? W / 2 : (triple ? W * 0.31 : W * 0.3);
  const bannerY = dieY + dieR * (triple ? 2.75 : 1.62);
  const heroW = portrait ? W * 0.8 : H * 0.74;
  const heroX = portrait ? W * 0.6 : W * (triple ? 0.78 : 0.66);
  const feetY = portrait ? H * 0.955 : H * 0.975;
  const jarX = portrait ? W * 0.17 : W * 0.12, jarH = portrait ? H * 0.17 : H * 0.3;

  // ---- assets ----
  const [dice, backdrops, assistantArt, slug] = await Promise.all([
    Promise.all(skins.map(s => loadD20Assets(s))),
    Promise.all(skins.map(s => loadImageCached(LAB_BACKDROP[s]))),
    o.assistant ? loadAssistant() : Promise.resolve(null as Image | null),
    nat20 ? loadSlug() : Promise.resolve(null as Image | null),
  ]);
  const jars = nat20 ? await Promise.all(Array.from({ length: 11 }, (_, i) => loadJar(i))) : [];
  const sims: D20Sim[][] = skins.map((_, i) => simulateRoll({
    totalFrames: frames, fps, rollAtSec: ROLL_AT + i * STAGGER, tumbleSec: TUMBLE,
    startFace: 20, landFace: faces[i], rand: mulberry32(o.seed + 101 * (i + 1)),
  }));

  // ---- monster (ze app's rig) ----
  const monster = findMonster(rt, o.monster) ?? pick(rigRoster(rt), rng);
  const outfit: RigOutfit = o.outfit ? { ...o.outfit } : randomOutfit(rt, monster.id, rng, { ride: "none" });
  delete outfit.rollerblade;
  delete outfit.bottom;
  const actor = RigActor.create(rt, { monsterId: monster.id, outfit, mood: nat1 ? "okay" : "happy", seed: o.seed, fps, tempo });
  actor.playNamed("look", ROLL_AT + 0.15);
  const reaction = nat20 ? pick(["cheer", "jump", "tada"], rng) : nat1 ? pick(["shiver", "nope"], rng) : faces.some(f => f >= 11) ? "nod" : "shrug";
  actor.playNamed(reaction, revealAt - 0.35);
  if (nat1) {
    actor.playNamed(pick(["tantrum", "nope"], rng), sproutAt + 0.2);
    if (hops.length > 2) actor.playNamed("look", hops[2].at);
    actor.playNamed(caught ? pick(["cheer", "laugh", "dab"], rng) : pick(["tantrum", "shrug"], rng), chaseEnd + 0.15);
  }
  if (nat20) actor.playNamed(pick(["hops", "laugh", "dab"], rng), RAIN_AT + RAIN_DUR * 0.6);
  const ground = groundY(rt, monster.id);
  const boxX = heroX - heroW / 2, boxY = boxTop(feetY, heroW, ground);

  // ---- camera ----
  const cam = new Camera(W, H, [{ t: 0, zoom: 1.0 }, { t: lastLand, zoom: 1.08, x: dieXs[0] * 0.4 + W * 0.3, y: H * 0.45 }]);
  cam.punch(lastLand + 0.02, 0.06, 0.4);
  if (nat1) {
    cam.punch(sproutAt, 0.1, 0.5);
    for (const h of hops) cam.key({ t: h.at + 0.3, zoom: 1.1, x: W / 2 + (h.to[0] - W / 2) * 0.35, y: H / 2 + (h.to[1] - H / 2) * 0.3 });
    cam.key({ t: chaseEnd + 0.5, zoom: 1.04 });
  } else if (nat20) {
    cam.key({ t: RAIN_AT, zoom: 1.08, x: W * 0.5, y: H * 0.45 });
    cam.key({ t: RAIN_AT + RAIN_DUR + 0.6, zoom: 1.0, ease: "out" });
    cam.punch(revealAt, 0.08, 0.5);
  } else {
    cam.key({ t: revealAt + revealSec, zoom: 1.14, x: W / 2, y: H * 0.42 });
  }
  const layer = new RigLayer(rt, W, H, rigScaleFor(heroW * cam.maxZoom));
  const backdrop = triple ? null : await labBackdrop(skins[0], W, H, 2.1, Math.min(1.4, cam.maxZoom));

  const accent = skinAccent(skins[triple ? 1 : 0]);
  const reveal = D20_REVEALS[faces[0]] ?? D20_REVEALS[20];
  const cueBase = { side: "left" as const, figH: portrait ? 0.2 : 0.32, feetY: 0.985, bubbleY: portrait ? 0.56 : 0.5, seed: o.seed % 97 };
  const cues: AssistantCue[] = [];
  if (o.assistant) {
    if (nat1) {
      cues.push({ ...cueBase, text: "Ze die has TEETH! Catch it!", start: sproutAt + 0.15, end: sproutAt + 1.5 });
      cues.push({ ...cueBase, text: caught ? "Good hands. Free reroll, dahling." : "Gone. Ze roll is lost, dahling.", start: chaseEnd + 0.35, end: revealAt + revealSec - 0.05 });
    } else if (!nat20) {
      cues.push({ ...cueBase, text: triple ? "Every lab rolls its own die, dahling." : reveal.bubble, start: revealAt + 0.25, end: revealAt + revealSec - 0.05 });
    }
  }
  const drops = nat20 ? planSlugRain({ n: 24, at: RAIN_AT, dur: RAIN_DUR, W, unit, jarX, seed: o.seed, jarEvery: 3 }) : [];
  const jarMouthY = feetY - jarH * 0.7;

  /** Ze mimic's centre, hop phase and mode at `t`. */
  const mimicAt = (t: number) => {
    let x = dieX0, y = dieY, hopT = -1, dir = 1, mode = MIMIC_LOOSE, modeMs = 0, scale = 1;
    for (const h of hops) {
      if (t < h.at) break;
      const s = clamp01((t - h.at) * chaseSpeed * 1000 / hopMs);
      const along = 1 - (1 - s) * (1 - s);
      const arc = s < 0.5 ? s / 0.5 : (1 - s) / 0.5;
      x = h.from[0] + (h.to[0] - h.from[0]) * along;
      y = h.from[1] + (h.to[1] - h.from[1]) * along - mimicR * 1.0 * arc;
      hopT = s < 1 ? (t - h.at) * chaseSpeed * 1000 : -1;
      dir = Math.sign(h.to[0] - h.from[0]) || 1;
    }
    if (t >= chaseEnd) {
      const m = (t - chaseEnd) * 1000;
      if (caught) {
        mode = MIMIC_CAUGHT; modeMs = m;
        // Jaw snaps shut, it shakes, then pops away (DiceMimicOverlay's catch).
        scale = m < 160 ? 1 : m < 280 ? 1 + 0.25 * ((m - 160) / 120) : Math.max(0, 1.25 * (1 - (m - 280) / 220));
      } else {
        mode = MIMIC_ESCAPING; modeMs = m;
        const u = easeInCubic(clamp01(m / 420 * chaseSpeed / 1.25));
        x = x + (W + mimicR * 2 - x) * u;
        y = y + (-mimicR * 2 - y) * u;
      }
    }
    return { x, y, hopT, dir, mode, modeMs, scale };
  };

  const describe = `${monster.name} · ${o.mode} → [${faces.join(", ")}] · ${reaction}${nat1 ? ` · mimic ${caught ? "caught" : "escaped"}` : ""}${nat20 ? " · slug rain + bounty" : ""}`;
  const audio = sfxCues(
    ...skins.map((_, i) => diceRattle(ROLL_AT + i * STAGGER)),
    sfx("tapPrimary", lastLand, { gain: 0.8 }),
    nat20 ? sfx("levelUp", revealAt) : faces.some(f => f >= 11) ? sfx("tierUnlock", revealAt, { gain: 0.7 }) : null,
    nat20 ? sfx("bubbles", RAIN_AT + 0.3, { gain: 0.7 }) : null,
    nat1 ? sfx("monsterGrumble", sproutAt) : null,
    ...cues.map(c => sfx("labAssistant", c.start)),
  );
  return {
    frames,
    audio,
    describe,
    lab: skins[triple ? 1 : 0],
    outcome: { face: faces[0], bounty: nat20, mimic: nat1 ? (caught ? "caught" : "escaped") : null },
    async draw(ctx, f) {
      const t = f / fps;
      const s = cam.at(t);
      ctx.save();
      cam.apply(ctx, s);
      // Backdrop: the die's own lab, or the three labs side by side.
      if (triple) {
        const colW = W / 3;
        backdrops.forEach((img, i) => drawLabBackdrop(ctx, img, Math.round(i * colW), 0, Math.ceil(colW), H));
        ctx.fillStyle = "rgba(0,0,0,0.6)";
        for (let i = 1; i < 3; i++) ctx.fillRect(Math.round(i * colW) - 3, 0, 6, H);
      } else {
        ctx.drawImage(backdrop!, 0, 0, W, H);
      }
      drawFloorLight(ctx, heroX, feetY, heroW, skins[triple ? 1 : 0]);
      // Ze slug jar, filling as they drop in.
      if (nat20) {
        const inJar = Math.min(10, jarCount(drops, t, FALL));
        const lastIn = drops.filter(d => d.jar && t >= d.at + FALL).pop();
        const bump = lastIn ? clamp01(1 - (t - lastIn.at - FALL) / 0.18) : 0;
        drawJar(ctx, jars[inJar], jarX, feetY, jarH, bump, (t - RAIN_AT + 0.25) / 0.3);
      }
      ctx.restore();

      // Monster.
      layer.begin();
      const [mx, my] = cam.pt(s, boxX, boxY);
      layer.draw(actor, t, mx, my, cam.len(s, heroW));
      layer.composite(ctx);

      ctx.save();
      cam.apply(ctx, s);
      // Dice (a nat 1 die turns into ze mimic once it sprouts).
      skins.forEach((skin, i) => {
        if (nat1 && t >= sproutAt) return;
        drawD20(ctx, sims[i][Math.min(f, frames - 1)], dice[i] as D20Assets, { cx: dieXs[i], cy: dieY, radius: dieR });
      });
      if (nat1 && t >= sproutAt) {
        const m = mimicAt(t);
        const pose = mimicPose(rt, (t - sproutAt) * 1000 * chaseSpeed, m.hopT, m.dir, m.mode, m.modeMs);
        if (m.scale > 0.01) drawMimic(ctx, rt, pose, dice[0] as D20Assets, { cx: m.x, cy: m.y, radius: mimicR * m.scale });
      }
      if (nat20) drawSlugRain(ctx, slug!, drops, t, { floorY: feetY, jarY: jarMouthY, fall: FALL, fadeAt: revealAt + revealSec + 2 });
      ctx.restore();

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

      // Headline / subtext up top until the reveal.
      if (t < revealAt + 0.6) {
        const hx = portrait ? W / 2 : bannerX;
        const k = clamp01((revealAt + 0.6 - t) / 0.3);
        drawPopText(ctx, o.headline ?? "", { x: hx, y: portrait ? H * 0.065 : H * 0.1, size: unit * 0.1, maxW: portrait ? W * 0.9 : W * 0.5, appear: (t - 0.1) / 0.3, tilt: -2, alpha: k });
        drawPopText(ctx, o.subtext ?? "", { x: hx, y: portrait ? H * 0.12 : H * 0.18, size: unit * 0.055, maxW: portrait ? W * 0.85 : W * 0.5, appear: (t - 0.35) / 0.3, color: "#FFFFFF", alpha: k });
      }

      // Reveal banner; a nat 1's gives way to ze chase banner once ze die grows teeth.
      const bannerEnd = nat1 ? sproutAt + 0.1 : revealAt + revealSec;
      if (t >= revealAt && t < bannerEnd) {
        const a = (t - revealAt) / 0.3;
        drawRevealBanner(ctx, triple
          ? { x: bannerX, y: bannerY, maxW: portrait ? W * 0.9 : W * 0.55, kicker: "PICK YOUR LAB, DOCTOR", title: "STEAM · BIO · CHEM", accent, appear: a, scale: unit / 1080 }
          : { x: bannerX, y: nat20 ? H * (portrait ? 0.095 : 0.12) : bannerY, maxW: portrait ? W * 0.9 : W * 0.55, kicker: rollLabel(faces[0]), title: reveal.title, accent, appear: a, scale: unit / 1080 });
      }
      if (nat1 && t >= sproutAt && t < chaseEnd + ENDING) {
        // Ze app's chase banner: CATCH ZE DIE! and a countdown.
        const left = Math.max(1, Math.ceil(3 * (1 - (t - sproutAt) / Math.max(0.1, chaseEnd - sproutAt))));
        const label = t < chaseEnd ? `CATCH ZE DIE! ${left}` : caught ? "CAUGHT!" : "IT GOT AVAY!";
        drawChaseBanner(ctx, W / 2, portrait ? H * 0.16 : H * 0.12, label, unit, (t - sproutAt) / 0.25, t >= chaseEnd && caught);
      }
      if (nat1 && caught) {
        const m = mimicAt(chaseEnd);
        const [tx, ty] = cam.pt(s, m.x, m.y);
        drawTap(ctx, tx, ty, t - chaseEnd + 0.06, unit);
        drawSticker(ctx, { x: tx, y: ty + unit * 0.12, text: "FREE REROLL!", t: t - chaseEnd - 0.45, unit, tilt: -5, size: 56, paper: "#FFE566" });
      }

      for (const c of cues) if (assistantArt) drawAssistantCue(ctx, assistantArt, c, t, W, H);
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - (revealAt + revealSec), accent);

      // Brief white kick on a nat 20 landing (single die only).
      if (nat20) {
        const k = t - (lastLand + 0.5);
        if (k > 0 && k < 0.25) {
          ctx.fillStyle = `rgba(255,250,230,${0.28 * (1 - clamp01(k / 0.25))})`;
          ctx.fillRect(0, 0, W, H);
        }
      }
    },
  };
}

/** Ze app's mimic banner: red caps on a dark pill (DiceMimicOverlay), green once it's caught. */
function drawChaseBanner(ctx: SKRSContext2D, x: number, y: number, text: string, unit: number, appear: number, good: boolean): void {
  if (appear <= 0) return;
  registerFonts();
  const k = unit / 1080;
  const size = 64 * k;
  ctx.save();
  ctx.globalAlpha = clamp01(appear);
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const w = ctx.measureText(text).width + 60 * k, h = size + 30 * k;
  ctx.fillStyle = "rgba(10,12,10,0.82)";
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 14 * k); ctx.fill();
  ctx.fillStyle = good ? "#5BD47A" : "#FF5A4E";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 3 * k);
  ctx.restore();
}
