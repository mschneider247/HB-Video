// ----------------------------------------------------------------
// 🕺 Move Library: one rigged monster in its lab runs through moves from the
// app's 48-move library (6.2: "every rigged monster knows every move"), each
// named on a card as it plays, then the CTA.
//
// Sets: dances, magic (the battle styles played solo), rides (blades or a
// board: roll-outs and kickflips), a mood's own pool (what Home picks when
// the monster is bored in that mood), or the whole library shuffled.
// ----------------------------------------------------------------
import { SKRSContext2D } from "../utils/canvasKit";
import { pick, shuffle } from "../utils/rng";
import { LAB_STYLES, LabStyle, skinAccent } from "../d20/render";
import { loadAppRig } from "../rig/appRig";
import { RigActor, RigMood } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { randomOutfit, rigRoster, findMonster, rideFor, moveLabel, MOODS } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, labBackdrop, drawFloorLight, drawMoveCard, drawHeader, drawCtaBeat } from "./rigStage";
import type { Segment } from "./encode";

export type MoveSet = "dances" | "magic" | "rides" | "mix" | `mood:${RigMood}`;
export const MOVE_SETS: MoveSet[] = ["dances", "magic", "rides", "mix", ...MOODS.map(m => `mood:${m}` as MoveSet)];

/** Hand-picked pools (all names from the app's RIG_LIBRARY). */
const DANCES = ["floss", "disco", "robot", "sprinkler", "chicken", "moonwalk", "dab", "tPose", "antiGrav", "zombie", "hops", "cheer", "tada", "squats"];
const MAGIC = ["megaBurp", "orb", "paint", "bubbles", "shout", "rainbow", "powerUp", "heal", "shield", "haymaker", "combo", "secret", "strike", "burp", "sneeze"];
const RIDE_EXTRAS = ["cheer", "dab", "tada", "floss", "disco", "antiGrav", "flex", "tPose", "megaBurp", "rainbow"];

export interface MovesSceneOpts {
  W: number; H: number; fps: number; seed: number; rng: () => number;
  /** App id or name; random when omitted. */
  monster?: string;
  lab?: LabStyle;
  set: MoveSet;
  count: number;
  headline?: string;
  subtext?: string;
  cta?: string;
}

export async function buildMovesScene(o: MovesSceneOpts): Promise<Segment & { describe: string }> {
  const { W, H, fps, rng } = o;
  const rt = await loadAppRig();
  const { rig } = rt;
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const lab = o.lab ?? pick(LAB_STYLES, rng);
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
  let names = shuffle(pool.filter(fits), rng).slice(0, count);
  if (rides && ride) {
    // A ride reel always shows the ride: a kickflip early, the roll-out last.
    names = ["rideTrick", ...names.filter(n => !n.startsWith("ride")).slice(0, Math.max(1, count - 2)), "rideRoll"];
  }
  const mood: RigMood = o.set.startsWith("mood:") ? (o.set.slice(5) as RigMood) : "excited";
  const actor = RigActor.create(rt, { monsterId: monster.id, outfit, mood, seed: o.seed, fps });

  // ---- timeline ----
  const INTRO = 0.9, GAP = 0.22;
  const beats: { name: string; at: number; dur: number }[] = [];
  let cursor = INTRO;
  for (const name of names) {
    const move = actor.playNamed(name, cursor, ride, null);
    const dur = move.duration / 1000;
    beats.push({ name, at: cursor, dur });
    cursor += dur + GAP;
  }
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
  const cardY = portrait ? H * 0.36 : H * 0.52;
  const accent = skinAccent(lab);
  const layer = new RigLayer(rt, W, H, rigScaleFor(heroW));
  const backdrop = await labBackdrop(lab, W, H);
  const headline = o.headline?.trim() || (o.set === "rides" ? "ROLL UP, DOCTOR" : `${libSize} MOVES`);
  const subtext = o.subtext?.trim() || (o.set === "rides" ? "Blades and boards ride ze rig" : "Every monster knows every move");

  return {
    frames,
    describe: `${monster.name} (${lab}) · ${names.join(", ")}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      ctx.drawImage(backdrop, 0, 0);
      drawFloorLight(ctx, cx, feetY, heroW, lab);
      layer.begin();
      layer.draw(actor, t, boxX, boxY, heroW);
      layer.composite(ctx);
      if (t < endAt) drawHeader(ctx, W, H, t, headline, subtext, portrait ? W / 2 : W * 0.28);
      beats.forEach((b, i) => {
        drawMoveCard(ctx, {
          x: cardX, y: cardY, maxW: portrait ? W * 0.84 : W * 0.44, unit,
          kicker: `${monster.name.toUpperCase()} · MOVE ${i + 1}`, title: moveLabel(b.name), accent,
          t: t - b.at, life: b.dur + GAP * 0.6, tilt: i % 2 ? 3 : -3,
        });
      });
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - endAt, accent);
    },
  };
}
