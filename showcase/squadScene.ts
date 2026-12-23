// ----------------------------------------------------------------
// 👯 Squad Dance: the whole rigged roster (6.2: all 10 species move) on one
// stage, each in a random Closet outfit, dancing as a crew:
//
//   intro (names pop under feet) → everybody does one dance in unison →
//   ze wave (a hop rolling left to right) → freestyle (everyone their own
//   move) → big finish in unison → CTA while they cheer.
//
// Bigs stand at the back, Smalls up front, rows staggered like a class photo.
// ----------------------------------------------------------------
import { SKRSContext2D, drawPopText, clamp01 } from "../utils/canvasKit";
import { pick, shuffle } from "../utils/rng";
import { LAB_STYLES, LabStyle, skinAccent } from "../d20/render";
import { loadAppRig } from "../rig/appRig";
import { RigActor } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { randomOutfit, rigRoster, findMonster, moveLabel, RigMonster } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, labBackdrop, drawFloorLight, drawMoveCard, drawHeader, drawCtaBeat } from "./rigStage";
import type { Segment } from "./encode";

/** Crowd dances: big, readable, symmetrical enough to look good in unison. */
const UNISON = ["floss", "disco", "robot", "sprinkler", "chicken", "moonwalk", "zombie", "squats"];
const FREESTYLE = ["floss", "disco", "robot", "sprinkler", "chicken", "moonwalk", "dab", "tPose", "antiGrav", "zombie", "squats", "flex", "megaBurp", "rainbow", "bubbles", "cheer"];
const WAVE = ["hops", "cheer", "jump"];
const FINALE = ["tada", "dab", "tPose", "cheer"];

/** Rows (back → front) for a squad of n. */
const ROWS: Record<number, number[]> = {
  1: [1], 2: [2], 3: [3], 4: [2, 2], 5: [2, 3], 6: [3, 3], 7: [3, 4], 8: [3, 2, 3], 9: [3, 3, 3], 10: [3, 4, 3],
};

export interface SquadSceneOpts {
  W: number; H: number; fps: number; seed: number; rng: () => number;
  /** App ids or names; the whole roster when omitted. */
  monsters?: string[];
  /** How many (3–10) when `monsters` is omitted. */
  count?: number;
  lab?: LabStyle;
  /** The unison dance (a RIG_LIBRARY name); random when omitted. */
  dance?: string;
  headline?: string;
  subtext?: string;
  cta?: string;
}

interface Member { m: RigMonster; actor: RigActor; x: number; feetY: number; width: number; boxX: number; boxY: number; row: number }

export async function buildSquadScene(o: SquadSceneOpts): Promise<Segment & { describe: string }> {
  const { W, H, fps, rng } = o;
  const rt = await loadAppRig();
  const { rig } = rt;
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const lab = o.lab ?? pick(LAB_STYLES, rng);
  const accent = skinAccent(lab);
  const library: string[] = rig.idle.RIG_LIBRARY;
  const walking: string[] = rig.idle.RIG_WALKING_MOVES;
  const known = (m: string) => library.includes(m);

  // ---- who ----
  const roster = rigRoster(rt);
  let squad: RigMonster[] = (o.monsters ?? []).map(k => findMonster(rt, k)).filter((m): m is RigMonster => !!m);
  squad = [...new Map(squad.map(m => [m.id, m])).values()];
  if (squad.length < 2) squad = shuffle(roster, rng).slice(0, Math.max(3, Math.min(10, Math.round(o.count ?? 10))));
  squad = squad.slice(0, 10);
  const n = squad.length;

  // Bigs to the back, Smalls to the front; shuffled within each so the photo changes.
  const ordered = [...shuffle(squad.filter(m => m.big), rng), ...shuffle(squad.filter(m => !m.big), rng)];
  const rows = ROWS[n];
  const nRows = rows.length;

  // ---- layout ----
  // Row ground lines and monster widths, back → front (front rows bigger: perspective).
  const rowFeet = portrait
    ? (nRows === 1 ? [0.84] : nRows === 2 ? [0.62, 0.86] : [0.50, 0.69, 0.885])
    : (nRows === 1 ? [0.92] : nRows === 2 ? [0.70, 0.95] : [0.60, 0.79, 0.97]);
  const rowScale = nRows === 1 ? [1] : nRows === 2 ? [0.9, 1] : [0.84, 0.92, 1];
  const span = portrait ? W * 0.96 : W * 0.62;
  const left = portrait ? (W - span) / 2 : W * 0.36;
  const maxPerRow = Math.max(...rows);
  const baseW = Math.min(portrait ? W * 0.5 : H * 0.5, (span / maxPerRow) * 1.6);

  const usedItems = new Set<string>();
  const members: Member[] = [];
  let idx = 0;
  rows.forEach((count, r) => {
    const width = baseW * rowScale[r];
    const feetY = H * rowFeet[r];
    const slot = span / count;
    for (let i = 0; i < count; i++) {
      const m = ordered[idx++];
      const outfit = randomOutfit(rt, m.id, rng, { used: usedItems, ride: rng() < 0.18 ? "blades" : "none", swaps: true });
      // Face inwards a touch: left half looks right, right half left; middle as drawn.
      const x = left + slot * (i + 0.5);
      const facing = x < W * 0.42 ? 1 : x > W * 0.58 ? -1 : undefined;
      const actor = RigActor.create(rt, { monsterId: m.id, outfit, mood: "excited", seed: o.seed * 31 + idx, fps, facing });
      members.push({ m, actor, x, feetY, width, row: r, boxX: x - width / 2, boxY: boxTop(feetY, width, groundY(rt, m.id)) });
    }
  });
  const byX = [...members].sort((a, b) => a.x - b.x);
  // Walking moves don't go on wheels (rigIdle moveFits): keep them off the crew's list if anyone skates.
  const anyBlades = members.some(mem => !!mem.actor.outfit.rollerblade);
  const crewMove = (m: string) => known(m) && (!anyBlades || !walking.includes(m));

  // ---- choreography ----
  const INTRO = 1.2, GAP = 0.3;
  type Beat = { title: string; kicker: string; at: number; dur: number };
  const beats: Beat[] = [];
  let cursor = INTRO;
  const playAll = (name: string, at: number, stagger = 0): number => {
    let end = at;
    byX.forEach((mem, i) => {
      const mv = mem.actor.playNamed(name, at + i * stagger);
      end = Math.max(end, at + i * stagger + mv.duration / 1000);
    });
    return end;
  };

  // 1. Unison.
  const dance = o.dance && crewMove(o.dance) ? o.dance : pick(UNISON.filter(crewMove), rng);
  let end = playAll(dance, cursor);
  beats.push({ title: `EVERYBODY ${moveLabel(dance)}`, kicker: "IN UNISON", at: cursor, dur: end - cursor });
  cursor = end + GAP;

  // 2. Ze wave.
  const wave = pick(WAVE.filter(known), rng) ?? "hops";
  const stagger = Math.min(0.14, 1.1 / Math.max(1, n - 1));
  end = playAll(wave, cursor, stagger);
  beats.push({ title: "THE WAVE", kicker: moveLabel(wave), at: cursor, dur: end - cursor });
  cursor = end + GAP;

  // 3. Freestyle: everybody their own move (repeats only past the pool).
  const free = shuffle(FREESTYLE.filter(m => crewMove(m) && m !== dance), rng);
  end = cursor;
  members.forEach((mem, i) => {
    const mv = mem.actor.playNamed(free[i % free.length], cursor + (i % 3) * 0.06);
    end = Math.max(end, cursor + (i % 3) * 0.06 + mv.duration / 1000);
  });
  // Cap the freestyle so a long move doesn't hold the reel: the finale cuts it.
  end = Math.min(end, cursor + 3.6);
  beats.push({ title: "FREESTYLE!", kicker: `${n} BEASTS · ${n} MOVES`, at: cursor, dur: end - cursor });
  cursor = end + GAP * 0.5;

  // 4. Big finish.
  const finale = pick(FINALE.filter(known), rng) ?? "tada";
  end = playAll(finale, cursor);
  beats.push({ title: moveLabel(finale), kicker: "BIG FINISH", at: cursor, dur: end - cursor });
  cursor = end + 0.15;

  const endAt = cursor;
  const ctaSec = o.cta?.trim() ? 2.0 : 0;
  if (ctaSec > 0) playAll("cheer", endAt + 0.1, 0.05);
  const frames = Math.round((endAt + ctaSec) * fps);

  const layer = new RigLayer(rt, W, H, rigScaleFor(baseW) * 0.9);
  const backdrop = await labBackdrop(lab, W, H, 1.8);
  const headline = o.headline?.trim() || "SQUAD GOALS";
  const subtext = o.subtext?.trim() || (n >= roster.length ? `All ${n} beasts · one rig · ${library.length} moves` : `${n} beasts · ${library.length} moves`);
  const cardY = portrait ? H * (nRows === 3 ? 0.225 : 0.3) : H * 0.5;
  const cardX = portrait ? W / 2 : W * 0.18;

  return {
    frames,
    describe: `${ordered.map(m => m.name).join(", ")} (${lab}) · ${beats.map(b => b.title).join(" → ")}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      ctx.drawImage(backdrop, 0, 0);
      for (const mem of members) drawFloorLight(ctx, mem.x, mem.feetY, mem.width * 0.8, lab, 0.8);
      layer.begin();
      for (const mem of members) layer.draw(mem.actor, t, mem.boxX, mem.boxY, mem.width);
      layer.composite(ctx);

      // Name tags pop under each pair of feet during the intro.
      if (t < INTRO + 1.4) {
        const fade = clamp01((INTRO + 1.4 - t) / 0.4);
        members.forEach((mem, i) => {
          drawPopText(ctx, mem.m.name.toUpperCase(), {
            x: mem.x, y: mem.feetY + unit * 0.03, size: unit * 0.038, maxW: mem.width * 0.9,
            appear: ((t - 0.25 - i * 0.07) / 0.25) * fade, color: i % 2 ? "#FFFFFF" : accent,
          });
        });
      }
      if (t < endAt) drawHeader(ctx, W, H, t, headline, subtext, portrait ? W / 2 : W * 0.18);
      beats.forEach((b, i) => {
        drawMoveCard(ctx, {
          x: cardX, y: cardY, maxW: portrait ? W * 0.84 : W * 0.32, unit,
          kicker: b.kicker, title: b.title, accent, t: t - b.at, life: b.dur + GAP * 0.5, tilt: i % 2 ? 3 : -3,
        });
      });
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - endAt, accent);
    },
  };
}
