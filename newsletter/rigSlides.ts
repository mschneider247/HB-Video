// ----------------------------------------------------------------
// The Lab Report's sections that star the app's own rigged monsters
// (rig/appRig.ts runs habitBeast's drawRig in Node, as in the shorts):
//
//   thenNow    specimen cards of old art (pulled from the app's git history)
//              → a zap → the same monsters, live and dancing; the species
//              that came later drop in beside them. "Six became ten."
//   changelog  the month's patch notes ticking off on a paper card like
//              habits, with Iggs beside it reacting (16:9).
//   spotlight  one monster (a new species, a new look) drops onto the stage
//              and runs a few moves.
//   family     the whole roster posed for a photo (the season names it:
//              home for the holidays in winter); the flash freezes it into
//              a polaroid.
// ----------------------------------------------------------------
import { createCanvas, Canvas } from "@napi-rs/canvas";
import { SKRSContext2D, clamp01, easeOutExpo, easeOutBack, drawPopText } from "../utils/canvasKit";
import { mulberry32, shuffle, pick } from "../utils/rng";
import { loadAppRig, SkiaRuntime } from "../rig/appRig";
import { RigActor, RigOutfit } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { rigRoster, randomOutfit, RigMonster } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, drawFloorLight, drawFlash } from "../showcase/rigStage";
import { drawPoof, drawBolts } from "../showcase/limbScene";
import { drawSticker } from "../showcase/popups";
import { sfx, cues, AudioCue } from "../showcase/sfx";
import { HERO } from "../showcase/hero";
import { Presenter, timeLines, linesAt, linesEnd } from "./presenter";
import { ReportCtx, drawStage, drawFront, crossfade, drawHeader, drawPaperCard, drawSpecimen, inkText, loadRef, popIn, INK, GOLD } from "./kit";
import type { Section } from "./issue";
import type { Slide } from "./slides";
import type { Segment } from "../showcase/encode";

type Of<T extends Section["type"]> = Extract<Section, { type: T }>;

const wideOf = (k: ReportCtx) => k.W / k.H > 1.3;
const unitOf = (k: ReportCtx) => Math.min(k.W, k.H);
const hat = (k: ReportCtx) => k.season.id === "winter";
const TEMPO = 1.15;

/** Dances that read in a crowd (RIG_LIBRARY names); walking ones are fine here, nobody is on blades. */
const DANCES = ["floss", "disco", "robot", "sprinkler", "chicken", "moonwalk", "zombie", "squats", "antiGrav", "hops", "march", "dab", "footTap", "cheer", "flex", "tPose"];
export const POSES = ["tada", "dab", "tPose", "cheer", "flex", "jump", "laugh", "rainbow", "wave", "hops"];

function slide(k: ReportCtx, seconds: number, describe: string, audio: AudioCue[], draw: Segment["draw"]): Slide {
  return { frames: Math.round(seconds * k.fps), seconds, describe, audio, flashIn: false, draw };
}

/** A monster standing on the stage: its actor and where its art box goes. */
export interface Standee { m: RigMonster; actor: RigActor; x: number; feetY: number; w: number; ground: number }

export function standee(rt: SkiaRuntime, m: RigMonster, x: number, feetY: number, w: number, o: { outfit?: RigOutfit; facing?: 1 | -1; mood?: "happy" | "excited" | "okay"; seed: number; fps: number }): Standee {
  const actor = RigActor.create(rt, { monsterId: m.id, outfit: o.outfit ?? {}, facing: o.facing, mood: o.mood ?? "happy", seed: o.seed, fps: o.fps, tempo: TEMPO });
  return { m, actor, x, feetY, w, ground: groundY(rt, m.id) };
}

/** Moves back to back from `from` until `until`, each from `pool` (never the same twice in a row). */
function keepDancing(s: Standee, pool: string[], from: number, until: number, rng: () => number, first?: string): void {
  let at = from, last = "";
  let name = first ?? pick(pool, rng) ?? "floss";
  while (at < until) {
    const mv = s.actor.playNamed(name, at);
    at += s.actor.secs(mv) + 0.08;
    last = name;
    name = pick(pool.filter(p => p !== last), rng) ?? last;
  }
}

/** Evenly along [x0, x1]. */
export const spread = (n: number, x0: number, x1: number) => Array.from({ length: n }, (_, i) => (n === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1)));

export function drawStandees(layer: RigLayer, ctx: SKRSContext2D, list: Standee[], t: number, dy: (s: Standee) => number = () => 0): void {
  layer.begin();
  for (const s of list) layer.draw(s.actor, t, s.x - s.w / 2, boxTop(s.feetY + dy(s), s.w, s.ground), s.w);
  layer.composite(ctx);
}

// ---------------------------------------------------------------- then / now

export async function buildThenNow(k: ReportCtx, s: Of<"thenNow">): Promise<Slide> {
  const { W, H, fps } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const rt = await loadAppRig();
  const roster = rigRoster(rt);
  const olds = (await Promise.all(s.then.map(async x => ({ m: roster.find(r => r.id === x.monster), img: await loadRef(x.art) }))))
    .filter((o): o is { m: RigMonster; img: any } => !!o.m);
  const newcomers = roster.filter(r => !olds.some(o => o.m.id === r.id));
  const rng = mulberry32(k.seed ^ 0x7e11);

  const front = wide ? { x0: W * 0.27, x1: W * 0.93, feet: H * 0.95 } : { x0: W * 0.11, x1: W * 0.89, feet: H * 0.74 };
  const back = wide ? { x0: W * 0.37, x1: W * 0.85, feet: H * 0.74 } : { x0: W * 0.22, x1: W * 0.78, feet: H * 0.56 };
  const fx = spread(olds.length, front.x0, front.x1);
  const bx = spread(newcomers.length, back.x0, back.x1);
  const fGap = olds.length > 1 ? fx[1] - fx[0] : W * 0.2;
  const bGap = newcomers.length > 1 ? bx[1] - bx[0] : W * 0.2;
  const cap = wide ? H * 0.52 : W * 0.34;
  const mid = (front.x0 + front.x1) / 2;
  const fronts = olds.map((o, i) => standee(rt, o.m, fx[i], front.feet, Math.min(cap, fGap * (o.m.big ? 1.95 : 1.75)), { facing: fx[i] < mid ? 1 : -1, seed: k.seed + i * 13, fps }));
  const backs = newcomers.map((m, i) => standee(rt, m, bx[i], back.feet, Math.min(cap * 0.85, bGap * (m.big ? 1.45 : 1.3)), { facing: bx[i] < mid ? 1 : -1, mood: "excited", seed: k.seed + 200 + i * 17, fps }));

  // ---- timeline ----
  const said = s.say ?? [];
  const L1 = 0.5;
  const Z = Math.max(3.0, L1 + (said[0] ? Math.min(2.6, 0.9 + said[0].split(/\s+/).length * 0.3) : 1.5) + 0.15);
  const drops = backs.map((_, i) => Z + 1.5 + i * 0.28);
  const N0 = drops[0] ?? Z + 1.5;
  const END = (drops[drops.length - 1] ?? Z + 1.5) + 2.2;
  const lines = linesAt(said, [L1, Z + 0.35, N0 + 0.5]);
  const pres = await Presenter.create({ W, H, lines, mode: "corner", enterAt: -1, hat: hat(k), seed: k.seed + 3 });
  const dances = shuffle(DANCES, rng);
  fronts.forEach((f, i) => keepDancing(f, DANCES, Z + 0.05 + i * 0.04, END, rng, dances[i % dances.length]));
  backs.forEach((b, i) => keepDancing(b, DANCES, drops[i] + 0.1, END, rng, pick(["wave", "cheer", "hops"], rng)));

  // Specimen cards where each original will stand.
  const cardW = Math.min(fGap * 0.94, wide ? W * 0.14 : W * 0.155), cardH = cardW * 1.38;
  const cardY = wide ? H * 0.56 : H * 0.43;
  const cardAt = olds.map((_, i) => 0.3 + i * 0.12);

  const layer = new RigLayer(rt, W, H, rigScaleFor(Math.max(...fronts.map(f => f.w))));
  const hx = wide ? W * 0.6 : W / 2, hy = wide ? H * 0.14 : H * 0.1;
  const audio = cues(
    ...cardAt.map(a => sfx("tapChip", a, { gain: 0.5 })),
    sfx("brainSwap", Z - 0.3), sfx("steamHiss", Z, { gain: 0.7 }),
    ...drops.flatMap(d => [sfx("sweep", d - 0.35, { gain: 0.35 }), sfx("clothingEquip", d, { gain: 0.45 })]),
    sfx("monsterWelcome", N0 + 0.1, { gain: 0.8 }),
    ...pres.audio(),
  );

  return slide(k, END, `then/now: ${olds.length} → ${olds.length + backs.length}`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t);
    const now = t >= Z;
    // Header: then, swapped for now at the zap.
    if (!now) drawHeader(ctx, { x: hx, y: hy, maxW: wide ? W * 0.7 : W * 0.9, unit, t, kicker: s.kicker, title: s.title, accent: k.accent, size: 0.075 });
    else drawHeader(ctx, { x: hx, y: hy, maxW: wide ? W * 0.7 : W * 0.9, unit, t: t - Z - 0.15, kicker: s.nowKicker, title: s.nowTitle, accent: k.accent, size: 0.075 });

    if (now) {
      for (const st of fronts) drawFloorLight(ctx, st.x, st.feetY, st.w, k.lab, 0.55);
      const fall = (st: Standee) => {
        const i = backs.indexOf(st);
        if (i < 0) return 0;
        const u = clamp01((t - (drops[i] - 0.35)) / 0.35);
        return -(1 - u * u) * H * 0.9;
      };
      const landed = backs.filter((_, i) => t >= drops[i] - 0.35);
      drawStandees(layer, ctx, [...landed, ...fronts], t, fall);
      backs.forEach((b, i) => drawPoof(ctx, b.x, b.feetY - b.w * 0.05, b.w, t - drops[i], drops[i] * 31));
      fronts.forEach((st, i) => drawPoof(ctx, st.x, cardY, st.w * 1.2, t - Z, i * 7 + 1));
    }
    // The old cards: they pop in, jitter as the charge builds, and blow away at the zap.
    if (t < Z + 0.05) {
      const charge = clamp01((t - (Z - 0.45)) / 0.45);
      olds.forEach((o, i) => {
        const dt = t - cardAt[i];
        if (dt < 0) return;
        const jx = charge ? (Math.sin(f * 2.3 + i) * unit * 0.006 * charge) : 0;
        drawSpecimen(ctx, o.img, o.m.name, { cx: fx[i] + jx, cy: cardY, w: cardW, h: cardH, tilt: (i % 2 ? 3 : -3), unit, scale: popIn(dt) });
      });
      if (charge > 0) for (const x of fx) drawBolts(ctx, f, W, x, cardY, cardW * 1.4, unit, k.accent, clamp01(charge * 1.4));
    }
    drawFlash(ctx, W, H, (t - Z) / 0.4, 0.75);
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

// ---------------------------------------------------------------- changelog

export async function buildChangelog(k: ReportCtx, s: Of<"changelog">): Promise<Slide> {
  const { W, H, fps } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const items = s.items.slice(0, 10);
  const FIRST = 0.9, EVERY = 0.5;
  const at = items.map((_, i) => FIRST + i * EVERY);
  const last = at[at.length - 1];
  const said = s.say ?? [];
  const lines = linesAt(said, [0.35, last + 0.15]);
  const END = Math.max(last + 1.7, linesEnd(lines) + 0.4);
  const pres = await Presenter.create({ W, H, lines, enterAt: -1, hat: hat(k), seed: k.seed + 4 });
  const [x0, , cw] = pres.layout.content;

  // Iggs (or another monster) beside the card, reacting, when there's room.
  let side: Standee | null = null;
  let layer: RigLayer | null = null;
  if (wide && s.monster) {
    const rt = await loadAppRig();
    const id = s.monster === "hero" ? HERO.monsterId : s.monster;
    const m = rigRoster(rt).find(r => r.id === id);
    if (m) {
      side = standee(rt, m, x0 + cw * 0.82, H * 0.97, W * 0.28, { outfit: s.monster === "hero" ? HERO.outfit : {}, facing: -1, seed: k.seed + 41, fps });
      side.actor.playNamed("look", 0.3);
      side.actor.playNamed("cheer", at[Math.floor(items.length / 2)] + 0.1);
      side.actor.playNamed("tada", last + 0.35);
      layer = new RigLayer(rt, W, H, rigScaleFor(side.w));
    }
  }
  const card = side
    ? { cx: x0 + cw * 0.37, cy: H * 0.53, w: cw * 0.64, h: H * 0.8 }
    : wide ? { cx: x0 + cw * 0.5, cy: H * 0.53, w: cw * 0.78, h: H * 0.8 } : { cx: W * 0.52, cy: H * 0.325, w: W * 0.88, h: H * 0.58 };
  const audio = cues(sfx("modalOpen", 0.1), ...at.map(a => sfx("habitComplete", a + 0.2, { gain: 0.35 })), side ? sfx("monsterWelcome", last + 0.4, { gain: 0.7 }) : null, ...pres.audio());

  return slide(k, END, `changelog of ${items.length}${side ? " + " + side.m.name : ""}`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t);
    const e = easeOutExpo(clamp01(t / 0.5));
    drawPaperCard(ctx, { cx: card.cx, cy: card.cy + (1 - e) * H * 0.9, w: card.w, h: card.h, tilt: -1.2, unit }, (c, w, h) => {
      if (s.kicker) drawPopText(c, s.kicker, { x: w / 2, y: h * 0.075, size: h * 0.05, maxW: w * 0.9, appear: (t - 0.3) / 0.3, color: k.accent });
      inkText(c, s.title, { x: w / 2, y: h * 0.115, size: h * 0.095, maxW: w * 0.88, align: "center", maxLines: 1 });
      const kk = unit / 1080;
      c.strokeStyle = INK; c.lineWidth = 4 * kk;
      c.beginPath(); c.moveTo(w * 0.06, h * 0.235); c.lineTo(w * 0.94, h * 0.235); c.stroke();
      const top = h * 0.27, rowH = (h * 0.95 - top) / items.length;
      const box = Math.min(rowH * 0.56, h * 0.055), pad = w * 0.07;
      items.forEach((item, i) => {
        const dt = t - at[i];
        if (dt < 0) return;
        const y = top + rowH * i + rowH / 2;
        const slideX = (1 - easeOutExpo(clamp01(dt / 0.3))) * -w * 0.08;
        c.save();
        c.globalAlpha = clamp01(dt / 0.15);
        c.translate(slideX, 0);
        c.lineWidth = 4 * kk; c.strokeStyle = INK; c.fillStyle = "rgba(255,255,255,0.6)";
        c.beginPath(); c.roundRect(pad, y - box / 2, box, box, box * 0.18); c.fill(); c.stroke();
        // The tick draws itself, like a habit chip being logged.
        const tick = clamp01((dt - 0.2) / 0.16);
        if (tick > 0) {
          c.strokeStyle = k.accent; c.lineWidth = box * 0.2; c.lineCap = "round"; c.lineJoin = "round";
          const p1: [number, number] = [pad + box * 0.18, y + box * 0.02], p2: [number, number] = [pad + box * 0.42, y + box * 0.28], p3: [number, number] = [pad + box * 0.92, y - box * 0.42];
          c.beginPath(); c.moveTo(...p1);
          if (tick < 0.4) c.lineTo(p1[0] + (p2[0] - p1[0]) * tick / 0.4, p1[1] + (p2[1] - p1[1]) * tick / 0.4);
          else { c.lineTo(...p2); const u = (tick - 0.4) / 0.6; c.lineTo(p2[0] + (p3[0] - p2[0]) * u, p2[1] + (p3[1] - p2[1]) * u); }
          c.stroke();
        }
        inkText(c, item, { x: pad + box * 1.7, y: y - Math.min(rowH * 0.5, h * 0.058) * 0.55, size: Math.min(rowH * 0.5, h * 0.058), maxW: w - pad * 2 - box * 1.7, maxLines: 1 });
        c.restore();
      });
    });
    if (side && layer) {
      drawFloorLight(ctx, side.x, side.feetY, side.w, k.lab, 0.6);
      drawStandees(layer, ctx, [side], t);
    }
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

// ---------------------------------------------------------------- spotlight

export async function buildSpotlight(k: ReportCtx, s: Of<"spotlight">): Promise<Slide> {
  const { W, H, fps } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const rt = await loadAppRig();
  const m = rigRoster(rt).find(r => r.id === s.monster || r.name.toLowerCase() === s.monster.toLowerCase());
  if (!m) throw new Error(`Spotlight: no rigged monster "${s.monster}".`);
  const rng = mulberry32(k.seed ^ 0x5b07);
  const outfit: RigOutfit = s.outfit === "random" ? randomOutfit(rt, m.id, rng) : s.outfit === "hero" && m.id === HERO.monsterId ? HERO.outfit : {};
  const lines = timeLines(s.say, 1.0);
  const pres = await Presenter.create({ W, H, lines, enterAt: -1, hat: hat(k), seed: k.seed + 5 });
  const [x0, , cw] = pres.layout.content;
  const x = wide ? x0 + cw * 0.55 : W * 0.6;
  const feetY = wide ? H * 0.96 : H * 0.73;
  const w = wide ? H * (m.big ? 0.98 : 0.86) : W * 0.62;
  const st = standee(rt, m, x, feetY, w, { outfit, facing: -1, mood: "excited", seed: k.seed + 51, fps });
  const DROP = 0.3, LAND = DROP + 0.4;
  const library: string[] = rt.rig.idle.RIG_LIBRARY;
  let at = LAND + 0.15;
  for (const name of s.moves.filter(n => library.includes(n))) {
    const mv = st.actor.playNamed(name, at);
    at += st.actor.secs(mv) + 0.12;
  }
  const END = Math.min(9, Math.max(at, linesEnd(lines) + 0.5, 4.5));
  const layer = new RigLayer(rt, W, H, rigScaleFor(w));
  const hx = wide ? x0 + cw * 0.5 : W / 2, hy = wide ? H * 0.13 : H * 0.09;
  const audio = cues(sfx("sweep", DROP), sfx("clothingEquip", LAND, { gain: 0.6 }), sfx("monsterWelcome", LAND + 0.1), s.sticker ? sfx("tapPrimary", LAND + 0.3, { gain: 0.5 }) : null, ...pres.audio());
  return slide(k, END, `spotlight ${m.name}`, audio, async (ctx, f, env) => {
    const t = f / fps;
    drawStage(ctx, k, t);
    drawHeader(ctx, { x: hx, y: hy, maxW: wide ? cw * 0.92 : W * 0.9, unit, t, kicker: s.kicker, title: s.title, accent: k.accent, size: 0.075 });
    const u = clamp01((t - DROP) / 0.4);
    if (t >= DROP) {
      drawFloorLight(ctx, x, feetY, w, k.lab, 0.4 + 0.6 * u);
      drawStandees(layer, ctx, [st], t, () => -(1 - u * u) * H);
    }
    drawPoof(ctx, x, feetY - w * 0.04, w, t - LAND, 11);
    drawFlash(ctx, W, H, (t - LAND) / 0.3, 0.35, "255,240,190");
    const headY = feetY - w * 1.02;
    if (s.sticker) drawSticker(ctx, { x: x - w * 0.28, y: Math.max(H * 0.24, headY), text: s.sticker, t: t - LAND - 0.3, unit, tilt: -6, size: 48, paper: GOLD });
    drawSticker(ctx, { x: x + w * 0.26, y: Math.max(H * 0.3, headY + w * 0.12), text: m.name, t: t - LAND - 0.6, unit, tilt: 5, size: 62 });
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

// ---------------------------------------------------------------- family photo

export interface Row { x0: number; x1: number; feet: number }

/**
 * The whole roster in two rows, dressed from the seed (Iggs in his own Closet,
 * front and centre): the bigs at the back, the smalls in front, everyone
 * facing the middle. No more than `cap` wide each.
 */
export function rosterLineup(k: ReportCtx, rt: SkiaRuntime, backRow: Row, frontRow: Row, cap: number) {
  const { W, fps } = k;
  const roster = rigRoster(rt);
  const bigs = roster.filter(m => m.big);
  const smalls = roster.filter(m => !m.big);
  const hero = smalls.find(m => m.id === HERO.monsterId);
  const rest = smalls.filter(m => m !== hero);
  const frontList = hero ? [...rest.slice(0, Math.floor(rest.length / 2)), hero, ...rest.slice(Math.floor(rest.length / 2))] : smalls;
  const mid = (frontRow.x0 + frontRow.x1) / 2;
  const bx = spread(bigs.length, backRow.x0, backRow.x1), fx = spread(frontList.length, frontRow.x0, frontRow.x1);
  const bGap = bigs.length > 1 ? bx[1] - bx[0] : W * 0.2, fGap = frontList.length > 1 ? fx[1] - fx[0] : W * 0.2;
  const dress = (m: RigMonster) => (m.id === HERO.monsterId ? HERO.outfit : randomOutfit(rt, m.id, mulberry32((k.seed ^ 0x9e37) + Number(m.id) * 101)));
  const backs = bigs.map((m, i) => standee(rt, m, bx[i], backRow.feet, Math.min(cap, bGap * 1.6), { outfit: dress(m), facing: bx[i] < mid ? 1 : -1, seed: k.seed + 300 + i * 7, fps }));
  const fronts = frontList.map((m, i) => standee(rt, m, fx[i], frontRow.feet, Math.min(cap, fGap * 1.6), { outfit: dress(m), facing: fx[i] < mid ? 1 : -1, seed: k.seed + 400 + i * 7, fps }));
  return { backs, fronts, everyone: [...backs, ...fronts], iggs: fronts.find(f => f.m.id === HERO.monsterId) };
}

export async function buildFamily(k: ReportCtx, s: Of<"family">): Promise<Slide> {
  const { W, H, fps, season } = k;
  const unit = unitOf(k), wide = wideOf(k);
  const rt = await loadAppRig();
  const rng = mulberry32(k.seed ^ 0xfa11);
  const { everyone, iggs } = rosterLineup(k, rt,
    wide ? { x0: W * 0.33, x1: W * 0.9, feet: H * 0.73 } : { x0: W * 0.15, x1: W * 0.85, feet: H * 0.5 },
    wide ? { x0: W * 0.3, x1: W * 0.93, feet: H * 0.98 } : { x0: W * 0.12, x1: W * 0.88, feet: H * 0.74 },
    wide ? H * 0.5 : W * 0.32);

  const lines = timeLines(s.say, 0.4);
  const pres = await Presenter.create({ W, H, lines, mode: "corner", enterAt: -1, hat: hat(k), seed: k.seed + 6 });
  const L2 = lines[1]?.at ?? 2.2, L3 = lines[2]?.at ?? L2 + 2;
  for (const st of everyone) if (st !== iggs && rng() < 0.55) st.actor.playNamed(pick(["wave", "look", "hops", "nod"], rng) ?? "wave", 0.2 + rng() * (L2 - 0.6));
  if (iggs && lines[1]) iggs.actor.playNamed("flex", L2 + 0.25);
  const POSE = L3 + 0.55;
  const poses = shuffle(POSES, rng);
  everyone.forEach((st, i) => st.actor.playNamed(poses[i % poses.length], POSE + rng() * 0.12));
  const SNAP = POSE + 0.7;
  const END = SNAP + 2.7;

  const maxW = Math.max(...everyone.map(e => e.w));
  const layer = new RigLayer(rt, W, H, rigScaleFor(maxW));
  const title = s.title ?? season.familyTitle;
  const hx = wide ? W * 0.61 : W / 2, hy = wide ? H * 0.12 : H * 0.09;
  let photo: Canvas | null = null;
  const scene = (c: SKRSContext2D, t: number) => {
    drawStage(c, k, t, { dim: 0.22 });
    for (const st of everyone) drawFloorLight(c, st.x, st.feetY, st.w, k.lab, 0.35);
    drawStandees(layer, c, everyone, t);
  };
  const audio = cues(
    ...pres.audio(),
    sfx("monsterWelcome", POSE + 0.1, { gain: 0.8 }),
    sfx("tapPrimary", SNAP - 0.02), sfx("tapChip", SNAP + 0.05, { gain: 0.8 }),
    sfx("clothingEquip", SNAP + 0.95, { gain: 0.5 }),
  );

  return slide(k, END, `family photo of ${everyone.length}`, audio, async (ctx, f, env) => {
    const t = f / fps;
    if (t < SNAP) {
      scene(ctx, t);
      drawHeader(ctx, { x: hx, y: hy, maxW: wide ? W * 0.66 : W * 0.9, unit, t, title, accent: k.accent, size: 0.08 });
      if (iggs && lines[1]) {
        drawSticker(ctx, { x: iggs.x + iggs.w * 0.3, y: iggs.feetY - iggs.w * 0.72, text: "WRAPPS' ARMS", t: t - L2 - 0.35, life: lines[1].end - L2 + 0.2, unit, tilt: 6, size: 40, paper: GOLD });
      }
    } else {
      if (!photo) {
        photo = createCanvas(W, H);
        scene(photo.getContext("2d"), SNAP);
      }
      drawStage(ctx, k, t, { dim: 0.55 });
      // The frame freezes, then shrinks into a polaroid and lands with a tilt.
      const u = easeOutBack(clamp01((t - SNAP - 0.25) / 0.7));
      const scale = 1 - 0.36 * u;
      const tilt = -4 * u;
      const pw = W * scale, ph = H * scale;
      const border = unit * 0.03 * u, foot = unit * 0.11 * u;
      const cx = wide ? W * 0.6 : W / 2, cy = H * (wide ? 0.47 : 0.4);
      ctx.save();
      ctx.translate(W / 2 + (cx - W / 2) * u, H / 2 + (cy - H / 2) * u);
      ctx.rotate((tilt * Math.PI) / 180);
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(-pw / 2 - border + unit * 0.012, -ph / 2 - border + unit * 0.016, pw + border * 2, ph + border + foot);
      ctx.fillStyle = "#F7F4EC";
      ctx.fillRect(-pw / 2 - border, -ph / 2 - border, pw + border * 2, ph + border + foot);
      ctx.drawImage(photo, -pw / 2, -ph / 2, pw, ph);
      if (s.caption && u > 0.6) {
        ctx.globalAlpha = clamp01((u - 0.6) / 0.3);
        inkText(ctx, s.caption, { x: 0, y: ph / 2 + foot * 0.2, size: foot * 0.55, maxW: pw * 0.9, align: "center", maxLines: 1 });
      }
      ctx.restore();
      drawFlash(ctx, W, H, (t - SNAP) / 0.45, 0.95, "255,255,255");
    }
    pres.draw(ctx, t, k.T0 + t);
    drawFront(ctx, k, t);
    crossfade(ctx, env, t);
  });
}

