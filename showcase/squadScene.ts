// ----------------------------------------------------------------
// 👯 Squad Dance: the whole rigged roster (6.2: all 10 species move) on one
// stage, each in a random Closet outfit, and nobody dances the same thing:
//
//   roll call (name + level pop under each pair of feet) → DANCE-OFF
//   (everyone a different dance, named under their feet, camera panning
//   across the crowd) → ze wave (a hop rolling left to right) → SWITCH!
//   (everyone a new dance; the camera spotlights two soloists) → big finish
//   (everyone their own pose) → CTA.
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
import { Camera } from "./camera";
import type { Segment } from "./encode";

/** Dances that read in a crowd (all RIG_LIBRARY names). Walking ones are off for skaters. */
const DANCES = ["floss", "disco", "robot", "sprinkler", "chicken", "moonwalk", "zombie", "squats", "antiGrav", "hops", "march", "tPose", "dab", "footTap", "cheer", "flex"];
const WAVE = ["hops", "cheer", "jump"];
const FINALE = ["tada", "dab", "tPose", "cheer", "flex", "jump", "laugh", "wave", "rainbow", "megaBurp"];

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
  /** Move playback speed (1 = the app's timing). */
  tempo?: number;
  headline?: string;
  subtext?: string;
  cta?: string;
}

interface Member { m: RigMonster; actor: RigActor; x: number; feetY: number; width: number; boxX: number; boxY: number; row: number; level: number; skates: boolean }

/** Gives every member a different move from `pool` (skaters can't take walking ones), avoiding `avoid[i]`. */
function dealDifferent(members: Member[], pool: string[], walking: string[], rng: () => number, avoid: (string | null)[] = []): string[] {
  const order = members.map((_, i) => i).sort((a, b) => Number(members[b].skates) - Number(members[a].skates));
  const free = shuffle(pool, rng);
  const out: string[] = new Array(members.length);
  for (const i of order) {
    const ok = (m: string) => (!members[i].skates || !walking.includes(m)) && m !== avoid[i];
    let k = free.findIndex(ok);
    if (k < 0) k = 0; // pool exhausted: repeats allowed
    out[i] = free.length ? free.splice(k, 1)[0] : pick(pool.filter(ok), rng) ?? pool[0];
  }
  return out;
}

export async function buildSquadScene(o: SquadSceneOpts): Promise<Segment & { describe: string; lab: LabStyle }> {
  const { W, H, fps, rng } = o;
  const tempo = o.tempo ?? 1;
  const rt = await loadAppRig();
  const { rig } = rt;
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const lab = o.lab ?? pick(LAB_STYLES, rng);
  const accent = skinAccent(lab);
  const library: string[] = rig.idle.RIG_LIBRARY;
  const walking: string[] = rig.idle.RIG_WALKING_MOVES;
  const known = (m: string) => library.includes(m);
  const dances = DANCES.filter(known);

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
      const x = left + slot * (i + 0.5);
      const facing = x < W * 0.42 ? 1 : x > W * 0.58 ? -1 : undefined;
      const actor = RigActor.create(rt, { monsterId: m.id, outfit, mood: "excited", seed: o.seed * 31 + idx, fps, facing, tempo });
      members.push({
        m, actor, x, feetY, width, row: r, boxX: x - width / 2, boxY: boxTop(feetY, width, groundY(rt, m.id)),
        level: 3 + Math.floor(rng() * 55), skates: !!outfit.rollerblade,
      });
    }
  });
  const byX = [...members].sort((a, b) => a.x - b.x);

  // ---- choreography ----
  const INTRO = 1.3, GAP = 0.25 / tempo, ROUND = 3.3;
  type Beat = { title: string; kicker: string; at: number; dur: number };
  const beats: Beat[] = [];
  type Tagged = { at: number; dur: number; names: string[] };
  const rounds: Tagged[] = [];
  let cursor = INTRO;
  // Loops each member's move to fill `dur` (a later move cuts the last loop short).
  const fill = (mem: Member, name: string, at: number, dur: number, offset = 0) => {
    let t = at + offset;
    while (t < at + dur) {
      const mv = mem.actor.playNamed(name, t);
      t += Math.max(0.4, mem.actor.secs(mv)) + 0.05;
    }
  };

  // Roll call: a little wave hello, staggered.
  byX.forEach((mem, i) => { if (known("wave")) mem.actor.playNamed("wave", 0.3 + i * 0.07); });

  // 1. DANCE-OFF: everyone a different dance.
  const r1 = dealDifferent(members, dances, walking, rng);
  members.forEach((mem, i) => fill(mem, r1[i], cursor, ROUND, (i % 3) * 0.05));
  rounds.push({ at: cursor, dur: ROUND, names: r1 });
  beats.push({ title: "DANCE-OFF!", kicker: `${n} BEASTS · ${new Set(r1).size} DANCES`, at: cursor, dur: ROUND });
  const panAt = cursor;
  cursor += ROUND + GAP;

  // 2. Ze wave: one hop rolling left to right (unison on purpose: it's ze wave).
  const wave = pick(WAVE.filter(known), rng) ?? "hops";
  const stagger = Math.min(0.12, 1.0 / Math.max(1, n - 1));
  let end = cursor;
  byX.forEach((mem, i) => {
    const mv = mem.actor.playNamed(wave, cursor + i * stagger);
    end = Math.max(end, cursor + i * stagger + mem.actor.secs(mv));
  });
  beats.push({ title: "THE WAVE", kicker: moveLabel(wave), at: cursor, dur: end - cursor });
  const waveAt = cursor;
  cursor = end + GAP;

  // 3. SWITCH!: everyone a new dance, never their first one; two soloists get the spotlight.
  const r2 = dealDifferent(members, dances, walking, rng, r1);
  members.forEach((mem, i) => fill(mem, r2[i], cursor, ROUND, (i % 3) * 0.05));
  rounds.push({ at: cursor, dur: ROUND, names: r2 });
  const soloists = shuffle(members.map((_, i) => i).filter(i => members[i].row === nRows - 1 || nRows === 1), rng).slice(0, 2);
  if (soloists.length < 2) soloists.push(...shuffle(members.map((_, i) => i).filter(i => !soloists.includes(i)), rng).slice(0, 2 - soloists.length));
  const SOLO_IN = 0.9;
  const solos = soloists.map((mi, k) => ({ mi, at: cursor + SOLO_IN + (k * (ROUND - SOLO_IN)) / 2, dur: (ROUND - SOLO_IN) / 2 }));
  beats.push({ title: "SWITCH!", kicker: "NEW DANCE, EVERYBODY", at: cursor, dur: 1.0 });
  cursor += ROUND + GAP * 0.5;

  // 4. Big finish: everyone their own pose.
  const fin = dealDifferent(members, FINALE.filter(known), walking, rng);
  end = cursor;
  members.forEach((mem, i) => {
    const mv = mem.actor.playNamed(fin[i], cursor + (i % 2) * 0.04);
    end = Math.max(end, cursor + mem.actor.secs(mv));
  });
  end = Math.min(end, cursor + 2.4);
  beats.push({ title: "BIG FINISH", kicker: `${n} POSES`, at: cursor, dur: end - cursor });
  const finAt = cursor;
  cursor = end + 0.15;

  const endAt = cursor;
  const ctaSec = o.cta?.trim() ? 2.0 : 0;
  if (ctaSec > 0) byX.forEach((mem, i) => mem.actor.playNamed("cheer", endAt + 0.1 + i * 0.05));
  const frames = Math.round((endAt + ctaSec) * fps);

  // ---- camera ----
  const crowdY = (Math.min(...members.map(m => m.boxY)) + Math.max(...members.map(m => m.feetY))) / 2;
  const cam = new Camera(W, H, [{ t: 0, zoom: 1.0 }, { t: INTRO, zoom: 1.04 }]);
  cam.key({ t: panAt + 0.6, zoom: 1.32, x: W * 0.3, y: crowdY, ease: "out" });
  cam.key({ t: panAt + ROUND - 0.2, zoom: 1.32, x: W * 0.7, y: crowdY });
  cam.key({ t: waveAt + 0.35, zoom: 1.0 });
  cam.key({ t: solos[0].at, zoom: 1.0 });
  for (const s of solos) {
    const mem = members[s.mi];
    const fy = mem.boxY + mem.width * (800 / 600) * 0.48;
    cam.key({ t: s.at + 0.35, zoom: 1.75, x: mem.x, y: fy, ease: "out" });
    cam.key({ t: s.at + s.dur - 0.05, zoom: 1.85, x: mem.x, y: fy });
  }
  cam.key({ t: finAt + 0.3, zoom: 1.0, ease: "out" });
  cam.punch(finAt + 0.3, 0.08, 0.5);
  cam.punch(panAt, 0.05);

  const layer = new RigLayer(rt, W, H, Math.min(1, rigScaleFor(baseW) * 0.9 * Math.min(1.6, cam.maxZoom)));
  const ss = Math.min(1.8, cam.maxZoom);
  const backdrop = await labBackdrop(lab, W, H, 1.8, ss);
  const headline = o.headline?.trim() || "SQUAD GOALS";
  const subtext = o.subtext?.trim() || (n >= roster.length ? `All ${n} beasts · a different dance each` : `${n} beasts · a different dance each`);
  const cardY = portrait ? H * (nRows === 3 ? 0.235 : 0.3) : H * 0.5;
  const cardX = portrait ? W / 2 : W * 0.18;
  const tagSize = unit * 0.034;

  return {
    frames,
    lab,
    describe: `${ordered.map(m => m.name).join(", ")} (${lab}) · ${r1.join("/")} → ${r2.join("/")}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const s = cam.at(t);
      ctx.save();
      cam.apply(ctx, s);
      ctx.drawImage(backdrop, 0, 0, W, H);
      for (const mem of members) drawFloorLight(ctx, mem.x, mem.feetY, mem.width * 0.8, lab, 0.8);
      ctx.restore();

      layer.begin();
      for (const mem of members) {
        const [x, y] = cam.pt(s, mem.boxX, mem.boxY);
        layer.draw(mem.actor, t, x, y, cam.len(s, mem.width));
      }
      layer.composite(ctx);

      // Spotlight: the stage dims around a soloist.
      const solo = solos.find(so => t >= so.at && t < so.at + so.dur);
      if (solo) {
        const mem = members[solo.mi];
        const k = clamp01((t - solo.at) / 0.3) * clamp01((solo.at + solo.dur - t) / 0.2);
        const [sx, sy] = cam.pt(s, mem.x, mem.boxY + mem.width * (800 / 600) * 0.5);
        const r = cam.len(s, mem.width) * 0.62;
        const g = ctx.createRadialGradient(sx, sy, r * 0.75, sx, sy, r * 1.6);
        g.addColorStop(0, "rgba(6,4,10,0)");
        g.addColorStop(1, `rgba(6,4,10,${0.55 * k})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        drawMoveCard(ctx, {
          x: W / 2, y: portrait ? H * 0.2 : H * 0.18, maxW: W * 0.8, unit, kicker: `SOLO · ${mem.m.name.toUpperCase()}`,
          title: moveLabel(rounds[1].names[solo.mi]), accent, t: t - solo.at, life: solo.dur - 0.05, tilt: solo.mi % 2 ? 3 : -3,
        });
      }

      // Roll call: name + level under each pair of feet.
      if (t < INTRO + 0.15) {
        const fade = clamp01((INTRO + 0.15 - t) / 0.25);
        members.forEach((mem, i) => {
          const [x, y] = cam.pt(s, mem.x, mem.feetY + unit * 0.032);
          drawPopText(ctx, `${mem.m.name} · LV ${mem.level}`, {
            x, y, size: tagSize * s.zoom, maxW: cam.len(s, mem.width) * 1.05,
            appear: ((t - 0.25 - i * 0.07) / 0.25) * fade, color: i % 2 ? "#FFFFFF" : accent,
          });
        });
      }
      // Each dance named under its dancer, so ze variety reads.
      for (const r of rounds) {
        const k = clamp01((t - r.at - 0.3) / 0.25) * clamp01((r.at + r.dur - t) / 0.25);
        if (k <= 0 || solo) continue;
        members.forEach((mem, i) => {
          const [x, y] = cam.pt(s, mem.x, mem.feetY + unit * 0.032);
          drawPopText(ctx, moveLabel(r.names[i]), {
            x, y, size: tagSize * s.zoom, maxW: cam.len(s, mem.width) * 1.05, appear: k * 1.2, color: i % 2 ? "#FFFFFF" : accent, alpha: k,
          });
        });
      }

      if (t < endAt && t < panAt) drawHeader(ctx, W, H, t, headline, subtext, portrait ? W / 2 : W * 0.18);
      beats.forEach((b, i) => {
        drawMoveCard(ctx, {
          x: cardX, y: cardY, maxW: portrait ? W * 0.84 : W * 0.32, unit,
          kicker: b.kicker, title: b.title, accent, t: t - b.at, life: Math.min(b.dur, 1.6) + GAP * 0.5, tilt: i % 2 ? 3 : -3,
        });
      });
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - endAt, accent);
    },
  };
}
