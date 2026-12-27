// ----------------------------------------------------------------
// 🕺 Move Library: one rigged monster runs through moves from the app's
// 48-move library (6.2: "every rigged monster knows every move"), each
// named on a card as it plays.
//
// It dances in front of the scenes players put behind their own monster
// (the Closet's backgrounds: Padded Room → Laboratory), and the video tells
// the game's loop between moves: a habit chip ticks off, +XP fills Home's
// level bar, LEVEL UP!, and the next background (in unlock order) irises
// in around the monster. The camera drifts in through each move and kicks
// on every new one.
//
// Sets: dances, magic (the battle styles played solo), rides (blades or a
// board: roll-outs and kickflips), a mood's own pool, or the whole library.
// ----------------------------------------------------------------
import { SKRSContext2D, clamp01, easeInOutCubic } from "../utils/canvasKit";
import { pick, shuffle } from "../utils/rng";
import { LAB_STYLES, LabStyle, skinAccent } from "../d20/render";
import { loadAppRig } from "../rig/appRig";
import { RigActor, RigMood } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { randomOutfit, rigRoster, findMonster, rideFor, moveLabel, MOODS } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, drawFloorLight, drawMoveCard, drawHeader, drawCtaBeat } from "./rigStage";
import { Camera } from "./camera";
import { playerBackgrounds, renderBackground, drawBackground, PlayerBackground } from "./backgrounds";
import { drawHabitToast, drawXpBar, drawLevelUp, drawSticker, SAMPLE_HABITS, setCategoryColors } from "./popups";
import type { Segment } from "./encode";

export type MoveSet = "dances" | "magic" | "rides" | "mix" | `mood:${RigMood}`;
export const MOVE_SETS: MoveSet[] = ["dances", "magic", "rides", "mix", ...MOODS.map(m => `mood:${m}` as MoveSet)];

/** Hand-picked pools (all names from the app's RIG_LIBRARY). */
const DANCES = ["floss", "disco", "robot", "sprinkler", "chicken", "moonwalk", "dab", "tPose", "antiGrav", "zombie", "hops", "cheer", "tada", "squats"];
const MAGIC = ["megaBurp", "orb", "paint", "bubbles", "shout", "rainbow", "powerUp", "heal", "shield", "haymaker", "combo", "secret", "strike", "burp", "sneeze"];
const RIDE_EXTRAS = ["cheer", "dab", "tada", "floss", "disco", "antiGrav", "flex", "tPose", "megaBurp", "rainbow"];
const LEVEL_UP_MOVES = ["cheer", "jump", "tada", "hops"];

export interface MovesSceneOpts {
  W: number; H: number; fps: number; seed: number; rng: () => number;
  /** App id or name; random when omitted. */
  monster?: string;
  /** Sets the accent colour (cards, bars). */
  lab?: LabStyle;
  set: MoveSet;
  count: number;
  /** Move playback speed (1 = the app's timing). */
  tempo?: number;
  headline?: string;
  subtext?: string;
  /** CTA end beat; blank when the phone outro carries it. */
  cta?: string;
}

export async function buildMovesScene(o: MovesSceneOpts): Promise<Segment & { describe: string; lab: LabStyle }> {
  const { W, H, fps, rng } = o;
  const tempo = o.tempo ?? 1;
  const rt = await loadAppRig();
  const { rig } = rt;
  setCategoryColors(rig.collections.CATEGORY_COLORS);
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const lab = o.lab ?? pick(LAB_STYLES, rng);
  const accent = skinAccent(lab);
  const monster = findMonster(rt, o.monster) ?? pick(rigRoster(rt), rng);

  // ---- outfit + the moves it allows ----
  const rides = o.set === "rides";
  const outfit = randomOutfit(rt, monster.id, rng, {
    ride: rides ? (rng() < 0.55 ? "blades" : "board") : (o.set === "mix" ? undefined : "none"),
    holding: o.set === "magic" ? true : undefined,
  });
  const ride = rideFor(rt, monster.id, outfit);
  const holding = !!outfit.mainHand;
  const walking: string[] = rig.idle.RIG_WALKING_MOVES;
  const fits = (m: string) => (m !== "brandish" || holding) && (!ride || !walking.includes(m)) && (!["rideRoll", "rideTrick"].includes(m) || !!ride);
  let pool: string[];
  if (o.set === "dances") pool = DANCES;
  else if (o.set === "magic") pool = MAGIC;
  else if (o.set === "rides") pool = RIDE_EXTRAS;
  else if (o.set.startsWith("mood:")) pool = rig.idle.RIG_IDLE_MOVES[o.set.slice(5)] ?? DANCES;
  else pool = rig.idle.rigDeckMoves(holding, ride, null);
  const count = Math.max(2, Math.min(10, Math.round(o.count)));
  let names = shuffle(pool.filter(fits).filter(m => !LEVEL_UP_MOVES.includes(m) || pool.length < count + 4), rng).slice(0, count);
  if (rides && ride) {
    // A ride reel always shows the ride: a kickflip early, the roll-out last.
    names = ["rideTrick", ...names.filter(n => !n.startsWith("ride")).slice(0, Math.max(1, count - 2)), "rideRoll"];
  }
  const mood: RigMood = o.set.startsWith("mood:") ? (o.set.slice(5) as RigMood) : "excited";
  const actor = RigActor.create(rt, { monsterId: monster.id, outfit, mood, seed: o.seed, fps, tempo });

  // ---- backgrounds: a climb through the unlocks ----
  const allBgs = playerBackgrounds(rt);
  const stages = Math.max(1, Math.min(allBgs.length, names.length >= 5 ? 3 : 2));
  const starters = allBgs.filter(b => b.unlockLevel === allBgs[0].unlockLevel);
  const first = pick(starters, rng);
  const later = shuffle(allBgs.filter(b => b.unlockLevel > first.unlockLevel), rng).slice(0, stages - 1).sort((a, b) => a.unlockLevel - b.unlockLevel);
  const bgSeq: PlayerBackground[] = [first, ...later];
  // Which move each stage starts on (level-ups sit between moves).
  const stageStart = bgSeq.map((_, i) => Math.round((i * names.length) / bgSeq.length));

  // ---- timeline ----
  const INTRO = 0.9, GAP = 0.22 / tempo, LEVEL_BEAT = 1.25;
  const beats: { name: string; at: number; dur: number; idx: number }[] = [];
  const levelUps: { at: number; level: number; bg: PlayerBackground; toastAt: number; habit: typeof SAMPLE_HABITS[number]; xp: number }[] = [];
  let level = first.unlockLevel + 2 + Math.floor(rng() * 4);
  const startLevel = level;
  const habits = shuffle(SAMPLE_HABITS, rng);
  let cursor = INTRO;
  names.forEach((name, i) => {
    const stage = stageStart.indexOf(i);
    if (stage > 0) {
      // LEVEL UP between moves: the monster celebrates, the next scene irises in.
      level = Math.max(level + 1, bgSeq[stage].unlockLevel);
      actor.playNamed(pick(LEVEL_UP_MOVES.filter(fits), rng) ?? "cheer", cursor, ride, null);
      levelUps.push({ at: cursor, level, bg: bgSeq[stage], toastAt: cursor - 1.15, habit: habits[stage % habits.length], xp: 8 + Math.floor(rng() * 8) });
      cursor += LEVEL_BEAT;
    }
    const move = actor.playNamed(name, cursor, ride, null);
    const dur = actor.secs(move);
    beats.push({ name, at: cursor, dur, idx: i });
    cursor += dur + GAP;
  });
  const endAt = cursor + 0.2;
  const ctaSec = o.cta?.trim() ? 1.9 : 0;
  if (ctaSec > 0) actor.playNamed(pick(["cheer", "tada", "dab", "hops"].filter(fits), rng) ?? "cheer", endAt + 0.15, ride, null);
  const totalSec = endAt + ctaSec;
  const frames = Math.round(totalSec * fps);
  const libSize = rig.idle.RIG_LIBRARY.length;

  // ---- layout ----
  // Smalls fill less of ze 600×800 art box than Bigs, so a solo Small is drawn larger.
  const heroW = portrait ? W * (monster.big ? 0.9 : 1.05) : H * (monster.big ? 0.8 : 0.92);
  const feetY = portrait ? H * 0.885 : H * 0.95;
  const cx = portrait ? W / 2 : W * 0.66;
  const ground = groundY(rt, monster.id);
  const boxX = cx - heroW / 2, boxY = boxTop(feetY, heroW, ground);
  const cardX = portrait ? W / 2 : W * 0.28;
  const cardY = portrait ? H * 0.34 : H * 0.52;
  const headline = o.headline?.trim() || (o.set === "rides" ? "ROLL UP, DOCTOR" : `${libSize} MOVES`);
  const subtext = o.subtext?.trim() || (o.set === "rides" ? "Blades and boards ride ze rig" : "Every monster knows every move");
  const HEADER_OUT = 2.8;

  // ---- camera: drift in through each move, kick on the next; hold still for rides (they leave the frame) ----
  const chest: [number, number] = [cx, boxY + heroW * (800 / 600) * 0.42];
  const cam = new Camera(W, H, [{ t: 0, zoom: 1.02 }]);
  for (const b of beats) {
    const rideMove = b.name.startsWith("ride");
    const z0 = rideMove ? 1.0 : 1.03, z1 = rideMove ? 1.0 : 1.1 + (b.idx % 2) * 0.04;
    const side = (b.idx % 2 ? 1 : -1) * W * 0.02;
    cam.key({ t: b.at, zoom: z0, x: W / 2, y: H / 2 });
    cam.key({ t: b.at + b.dur, zoom: z1, x: W / 2 + side, y: H / 2 + (chest[1] - H / 2) * 0.35 });
    if (!rideMove) cam.punch(b.at, 0.05, 0.4);
  }
  for (const lu of levelUps) cam.punch(lu.at + 0.05, 0.09, 0.55);
  const layer = new RigLayer(rt, W, H, rigScaleFor(heroW * cam.maxZoom));
  const supersample = Math.min(1.6, cam.maxZoom * 1.1);
  const bgCanvases = await Promise.all(bgSeq.map(b => renderBackground(b, W, H, feetY, cx, supersample)));
  const bgFor = (t: number) => {
    let i = 0;
    levelUps.forEach((lu, k) => { if (t >= lu.at + 0.18) i = k + 1; });
    return i;
  };
  // XP bar: starts part-full, fills on each habit's tick, rolls over at each level-up.
  const xpFrac = (t: number): { frac: number; level: number; flash: number } => {
    let lvl = startLevel, frac = 0.35, flash = 0;
    for (const lu of levelUps) {
      const tick = lu.toastAt + 0.5;
      if (t < tick) break;
      if (t < lu.at) { frac = 0.35 + 0.65 * easeInOutCubic((t - tick) / Math.max(0.05, lu.at - tick)); break; }
      lvl = lu.level;
      frac = 0.12;
      flash = clamp01(1 - (t - lu.at) / 0.35);
    }
    return { frac, level: lvl, flash };
  };
  const barW = portrait ? W * 0.78 : W * 0.36;
  const barX = portrait ? (W - barW) / 2 : W * 0.28 - barW / 2;
  const barY = portrait ? H * 0.11 : H * 0.12;

  return {
    frames,
    lab,
    describe: `${monster.name} (${bgSeq.map(b => b.id).join(" → ")}) · ${names.join(", ")}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const s = cam.at(t);
      const bi = bgFor(t);
      ctx.save();
      cam.apply(ctx, s);
      drawBackground(ctx, bgCanvases[Math.max(0, bi - 1)], W, H);
      // Iris: the new scene opens out from the monster's chest.
      const lu = bi > 0 ? levelUps[bi - 1] : null;
      if (lu) {
        const u = clamp01((t - lu.at - 0.18) / 0.45);
        if (u < 1) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(chest[0], chest[1], Math.hypot(W, H) * easeInOutCubic(u), 0, Math.PI * 2);
          ctx.clip();
          drawBackground(ctx, bgCanvases[bi], W, H);
          ctx.restore();
          ctx.save();
          ctx.strokeStyle = accent;
          ctx.lineWidth = unit * 0.012 * (1 - u);
          ctx.beginPath(); ctx.arc(chest[0], chest[1], Math.hypot(W, H) * easeInOutCubic(u), 0, Math.PI * 2); ctx.stroke();
          ctx.restore();
        } else drawBackground(ctx, bgCanvases[bi], W, H);
      }
      drawFloorLight(ctx, cx, feetY, heroW, lab, 0.8);
      ctx.restore();

      layer.begin();
      const [x, y] = cam.pt(s, boxX, boxY);
      layer.draw(actor, t, x, y, cam.len(s, heroW));
      layer.composite(ctx);

      // ---- HUD (screen space) ----
      if (t < HEADER_OUT + 0.3) {
        ctx.save();
        ctx.globalAlpha = clamp01((HEADER_OUT + 0.3 - t) / 0.3);
        drawHeader(ctx, W, H, t, headline, subtext, portrait ? W / 2 : W * 0.28);
        ctx.restore();
      }
      if (t < endAt) {
        const xp = xpFrac(t);
        drawXpBar(ctx, { x: barX, y: barY, w: barW, level: xp.level, frac: xp.frac, unit, appear: (t - HEADER_OUT) / 0.35, flash: xp.flash });
      }
      // Which scene this is, and what level unlocks it.
      const bg = bgSeq[bi];
      const tagT = bi === 0 ? t - HEADER_OUT - 0.4 : t - levelUps[bi - 1].at - 0.9;
      drawSticker(ctx, {
        x: portrait ? W * 0.72 : W * 0.86, y: portrait ? H * 0.945 : H * 0.9, text: bg.unlockLevel > 0 ? `${bg.name} · UNLOCKS LV ${bg.unlockLevel}` : bg.name,
        t: tagT, life: 1.8, unit, tilt: -3, size: 38,
      });
      beats.forEach(b => {
        drawMoveCard(ctx, {
          x: cardX, y: cardY, maxW: portrait ? W * 0.84 : W * 0.44, unit,
          kicker: `${monster.name.toUpperCase()} · MOVE ${b.idx + 1}`, title: moveLabel(b.name), accent,
          t: t - b.at, life: b.dur + GAP * 0.6, tilt: b.idx % 2 ? 3 : -3,
        });
      });
      for (const l of levelUps) {
        drawHabitToast(ctx, {
          x: portrait ? W / 2 : W * 0.28, y: portrait ? H * 0.205 : H * 0.3, name: l.habit.name, cat: l.habit.cat, xp: l.xp,
          t: t - l.toastAt, life: 1.1, unit, from: "left",
        });
        drawLevelUp(ctx, {
          x: portrait ? W / 2 : W * 0.28, y: portrait ? H * 0.36 : H * 0.5, level: l.level, t: t - l.at, life: LEVEL_BEAT - 0.05, unit, accent,
          unlock: `${l.bg.name} UNLOCKED`,
        });
      }
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - endAt, accent);
    },
  };
}
