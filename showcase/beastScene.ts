// ----------------------------------------------------------------
// 🐣 The beast's own story, starring the hero (showcase/hero.ts):
//
//   Lineup ("PICK YOURS"): the app's whole roster stands in two rows, a
//     spotlight hops along it and lands on Iggy, who steps up as the others
//     dim. Used by Meet Your Beast.
//   Glow Up: a plain LV 1 Iggy in a starter room. Each beat a real habit
//     ticks, the XP bar fills, the level jumps to the next unlock, and the
//     unlock lands on him: Closet items poof on, a new room irises in, and
//     at LV 11 the Doctor's bolts swap in Wrapps' arms (IT'S ALIVE!), at
//     LV 60 Entsy's legs. He ends as Iggs, LV 62, dancing on his emerald
//     blades. "short" runs four unlocks for the overview episode.
//     Rooms are the Closet's backgrounds, rolled from the seed so videos
//     don't all share one: full starts in a LV 0 room (Padded Room or Urban
//     Scene) and two later rooms land at their own unlock levels; short
//     stays in one room, any of the six.
//     Light on words (Dec 26): the habit chips, the LV bar and his name tag;
//     only the two brain swaps get a card. No item names, no dance name.
//
// Every level and name comes from the app's catalogs (itemInfo), and the
// sounds are the app's own (showcase/sfx.ts).
// ----------------------------------------------------------------
import { SKRSContext2D, clamp01, easeInOutCubic, easeOutBack, drawPopText } from "../utils/canvasKit";
import { mulberry32, pick, shuffle } from "../utils/rng";
import { LabStyle, skinAccent } from "../d20/render";
import { loadAppRig } from "../rig/appRig";
import { RigActor, RigOutfit, RigMove } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { rigRoster, rideFor, itemInfo } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, labBackdrop, drawFloorLight, drawMoveCard, drawFlash } from "./rigStage";
import { playerBackgrounds, renderBackground, drawBackground, PlayerBackground } from "./backgrounds";
import { Camera } from "./camera";
import { drawSticker, drawHabitToast, drawXpBar, setCategoryColors, HabitCat } from "./popups";
import { drawPoof, drawBolts } from "./limbScene";
import { loadAssistant, drawAssistantCue, AssistantCue } from "../utils/labAssistant";
import { sfx, cues, AudioCue } from "./sfx";
import { HERO, HeroUnlock, wearUnlock } from "./hero";
import type { Segment } from "./encode";

/** Iggs' own habits (his Home on the emulator), in the order the beats tick them. */
const IGGS_HABITS: { name: string; cat: HabitCat; xp: number }[] = [
  { name: "Walk", cat: "exercise", xp: 5 }, { name: "Make Bed", cat: "cleanliness", xp: 3 },
  { name: "Planks", cat: "exercise", xp: 4 }, { name: "Vitamins", cat: "generalHealth", xp: 2 },
  { name: "Call Family", cat: "community", xp: 4 }, { name: "Swimming", cat: "exercise", xp: 3 },
  { name: "Journal", cat: "creativity", xp: 3 }, { name: "Cold Shower", cat: "generalHealth", xp: 3 },
  { name: "Dead Hang", cat: "exercise", xp: 4 }, { name: "Clean Space", cat: "cleanliness", xp: 3 },
];
const DANCES = ["floss", "disco", "robot", "sprinkler", "antiGrav"];
/** How he tries on each slot. */
const TRY_ON: Record<string, string> = { hat: "look", body: "flex", pants: "hops", cape: "flex", rollerblade: "cheer", mainHand: "flex", arms: "flex", legs: "kick" };
/** Where on the 600×800 art box a new item lands (for the poof), as a share of the box height. */
const SLOT_Y: Record<string, number> = { hat: 0.2, body: 0.45, cape: 0.42, pants: 0.6, rollerblade: 0.76, mainHand: 0.55, arms: 0.5, legs: 0.68 };

export interface BeastScene extends Segment { describe: string; lab: LabStyle; seconds: number }

// ---------------------------------------------------------------- lineup

export async function buildLineupScene(o: { W: number; H: number; fps: number; seed: number; tempo: number; lab?: LabStyle }): Promise<BeastScene> {
  const { W, H, fps } = o;
  const rt = await loadAppRig();
  const lab = o.lab ?? HERO.lab;
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const rng = mulberry32(o.seed ^ 0x11e0);
  const roster = rigRoster(rt);
  const hero = roster.find(m => m.id === HERO.monsterId) ?? roster[0];
  const others = roster.filter(m => m.id !== hero.id);
  // Two rows: the back row smaller and higher, Iggy front and centre.
  const front = [others[0], others[1], hero, others[2]].filter(Boolean);
  const back = others.slice(3);
  const rows = [
    { list: back, feetY: H * (portrait ? 0.6 : 0.66), w: portrait ? W * 0.3 : H * 0.42, span: portrait ? W * 0.9 : W * 0.7, dim: 0.85 },
    { list: front, feetY: H * (portrait ? 0.8 : 0.95), w: portrait ? W * 0.4 : H * 0.55, span: portrait ? W * 0.95 : W * 0.6, dim: 1 },
  ];
  type Slot = { id: string; name: string; actor: RigActor; x: number; feetY: number; w: number; hero: boolean; back: boolean };
  const slots: Slot[] = [];
  rows.forEach((row, ri) => {
    row.list.forEach((m, i) => {
      const n = row.list.length;
      const x = W / 2 + (n === 1 ? 0 : (i / (n - 1) - 0.5) * (row.span - row.w * 0.5));
      const isHero = m.id === hero.id;
      const actor = RigActor.create(rt, { monsterId: m.id, outfit: {}, facing: x < W / 2 ? 1 : -1, mood: "happy", seed: o.seed + slots.length * 31, fps, tempo: o.tempo });
      slots.push({ id: m.id, name: m.name, actor, x, feetY: row.feetY, w: m.big ? row.w * 0.9 : row.w * 1.05, hero: isHero, back: ri === 0 });
    });
  });
  const heroSlot = slots.find(s => s.hero)!;

  // The spotlight hops: three others, then Iggy.
  const HOP = 0.32;
  const hopsAt = [0.55, 0.55 + HOP, 0.55 + HOP * 2, 0.55 + HOP * 3];
  const decoys = [...slots.filter(s => !s.hero)].sort(() => rng() - 0.5).slice(0, 3);
  const path = [...decoys, heroSlot];
  const PICK = hopsAt[3];
  const pickMove = heroSlot.actor.playNamed("cheer", PICK + 0.15);
  for (const s of slots) if (!s.hero && rng() < 0.6) s.actor.playNamed(pick(["wave", "look", "hops"], rng) ?? "wave", 0.1 + rng() * 0.6);
  const END = PICK + Math.max(1.3, heroSlot.actor.secs(pickMove) * 0.7);
  const frames = Math.round(END * fps);

  const maxW = Math.max(...slots.map(s => s.w));
  const cam = new Camera(W, H, [{ t: 0, zoom: 1.0 }, { t: PICK, zoom: 1.03 }, { t: END, zoom: 1.32, x: heroSlot.x, y: heroSlot.feetY - heroSlot.w * 0.55, ease: "inOut" }]);
  cam.punch(PICK, 0.05, 0.4);
  const layer = new RigLayer(rt, W, H, rigScaleFor(maxW * cam.maxZoom));
  const backdrop = await labBackdrop(lab, W, H, 1.6, Math.min(1.5, cam.maxZoom));
  const ground = new Map(slots.map(s => [s.id, groundY(rt, s.id)]));
  const accent = skinAccent(lab);

  const audio: AudioCue[] = cues(
    ...hopsAt.slice(0, 3).map(t => sfx("tapChip", t, { gain: 0.8 })),
    sfx("tapPrimary", PICK),
    sfx("monsterWelcome", PICK + 0.1),
  );

  return {
    frames, lab, seconds: END, audio,
    describe: `lineup of ${slots.length} → ${hero.name}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const cs = cam.at(t);
      ctx.save();
      cam.apply(ctx, cs);
      ctx.drawImage(backdrop, 0, 0, W, H);
      for (const s of slots) drawFloorLight(ctx, s.x, s.feetY, s.w, lab, s.back ? 0.4 : 0.6);
      ctx.restore();

      // Back row first, then the front.
      layer.begin();
      for (const s of slots) {
        const [x, y] = cam.pt(cs, s.x - s.w / 2, boxTop(s.feetY, s.w, ground.get(s.id)));
        layer.draw(s.actor, t, x, y, cam.len(cs, s.w));
      }
      layer.composite(ctx);

      // The spotlight: everything dims but a pool of light over whoever it's on.
      let hi = -1;
      hopsAt.forEach((h, i) => { if (t >= h) hi = i; });
      if (hi >= 0) {
        const target = path[hi];
        const prev = hi > 0 ? path[hi - 1] : target;
        const u = easeInOutCubic(clamp01((t - hopsAt[hi]) / 0.12));
        const sx = prev.x + (target.x - prev.x) * u;
        const sy = (prev.feetY - prev.w * 0.6) + ((target.feetY - target.w * 0.6) - (prev.feetY - prev.w * 0.6)) * u;
        const [px, py] = cam.pt(cs, sx, sy);
        const r = cam.len(cs, target.w * 0.62);
        const dark = hi === 3 ? 0.62 : 0.5;
        ctx.save();
        const g = ctx.createRadialGradient(px, py, r * 0.55, px, py, r * 1.25);
        g.addColorStop(0, "rgba(8,6,12,0)");
        g.addColorStop(1, `rgba(8,6,12,${dark})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
      drawPopText(ctx, "PICK YOUR BEAST", { x: W / 2, y: H * (portrait ? 0.14 : 0.13), size: unit * 0.11, maxW: W * 0.9, appear: (t - 0.05) / 0.3, color: "#FFFFFF", tilt: -2, alpha: clamp01((PICK + 0.4 - t) / 0.25) });
      if (t >= PICK) {
        const [nx, ny] = cam.pt(cs, heroSlot.x, heroSlot.feetY - heroSlot.w * 1.32);
        drawSticker(ctx, { x: nx, y: Math.max(H * 0.1, ny), text: heroSlot.name.toUpperCase(), t: t - PICK - 0.1, unit, tilt: -4, size: 72 });
      }
      drawFlash(ctx, W, H, (t - PICK) / 0.3, 0.35, "255,240,190");
      void accent;
    },
  };
}

// ---------------------------------------------------------------- glow up

export async function buildGlowScene(o: {
  W: number; H: number; fps: number; seed: number; tempo: number; lab?: LabStyle;
  /** "full": every unlock (Glow Up); "short": four of them (Meet Your Beast). */
  length: "full" | "short";
}): Promise<BeastScene> {
  const { W, H, fps, tempo } = o;
  const rt = await loadAppRig();
  const { rig } = rt;
  setCategoryColors(rig.collections.CATEGORY_COLORS);
  const lab = o.lab ?? HERO.lab;
  const accent = skinAccent(lab);
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const rng = mulberry32(o.seed ^ 0x6100);
  const library: string[] = rig.idle.RIG_LIBRARY;
  const known = (m: string) => library.includes(m);
  const short = o.length === "short";
  const unlocks: HeroUnlock[] = short
    ? HERO.unlocks.filter(u => ["hat", "body", "arms", "rollerblade"].includes(String(u.slot)))
    : HERO.unlocks;

  // ---- rooms (the Closet's background slot), rolled from the seed ----
  //   full: a LV 0 starter, then two later rooms, each landing at its own unlock level.
  //   short: one room for the whole scene, any of the six.
  const bgs = playerBackgrounds(rt);
  const roomRng = mulberry32(o.seed ^ 0xb6a0);
  const starters = bgs.filter(b => b.unlockLevel <= 0);
  const starter = pick(short || !starters.length ? bgs : starters, roomRng);
  const roomUnlocks = short ? [] : shuffle(bgs.filter(b => b.unlockLevel > 0), roomRng).slice(0, 2).sort((a, b) => a.unlockLevel - b.unlockLevel);
  // Fold the rooms into the unlocks by level: on an item's beat when they share a level
  // (LV 10: the Lime Suit and the Aquarium), else a beat of their own before the first item above.
  const itemLevel = (u: HeroUnlock) => itemInfo(rt, u.catalogId)?.level ?? Infinity; // rare finds last
  const steps: { u: HeroUnlock | null; room: PlayerBackground | null }[] = unlocks.map(u => ({ u, room: null }));
  for (const room of roomUnlocks) {
    const same = steps.find(s => s.u && !s.room && itemLevel(s.u) === room.unlockLevel);
    if (same) { same.room = room; continue; }
    const i = steps.findIndex(s => (s.u ? itemLevel(s.u) : s.room!.unlockLevel) > room.unlockLevel);
    steps.splice(i < 0 ? steps.length : i, 0, { u: null, room });
  }

  // ---- timeline ----
  const actors: { from: number; actor: RigActor }[] = [];
  const mk = (outfit: RigOutfit, from: number, mood: "okay" | "happy" | "excited" = "happy") => {
    const actor = RigActor.create(rt, { monsterId: HERO.monsterId, outfit, mood, seed: o.seed * 7 + actors.length, fps, tempo });
    actors.push({ from, actor });
    return actor;
  };
  const INTRO = short ? 0.5 : 1.0;
  let outfit: RigOutfit = {};
  const first = mk(outfit, 0, "okay");
  if (!short && known("shrug")) first.playNamed("shrug", 0.2);

  type Beat = {
    /** The Closet item that lands (null: a room-only beat). */
    u: HeroUnlock | null;
    /** The room that irises in on this beat, if any. */
    room: PlayerBackground | null;
    at: number; dur: number; levelAt: number; level: number; name: string;
    habit: typeof IGGS_HABITS[number]; zap: boolean;
  };
  const beats: Beat[] = [];
  let cursor = INTRO;
  let lastLevel = 1;
  steps.forEach(({ u, room }, i) => {
    const info = u ? itemInfo(rt, u.catalogId) : null;
    const zap = !!u && (u.slot === "arms" || u.slot === "legs");
    const level = (u ? info?.level : room?.unlockLevel) ?? lastLevel;
    lastLevel = Math.max(lastLevel, level);
    const dur = (zap ? 1.45 : room ? 1.1 : 0.95) * (short ? 0.95 : 1);
    const levelAt = cursor + 0.38;
    if (u) {
      outfit = wearUnlock(outfit, u);
      const a = mk(outfit, levelAt, zap ? "excited" : "happy");
      const move = TRY_ON[String(u.slot)];
      if (move && known(move)) a.playNamed(move, levelAt + 0.08);
    }
    const name = zap && u!.slot === "arms" ? "IT'S ALIVE!" : (info?.name ?? room?.name ?? "").toUpperCase();
    beats.push({ u, room, at: cursor, dur, levelAt, level, name, habit: IGGS_HABITS[i % IGGS_HABITS.length], zap });
    cursor += dur;
  });
  // The finale: LV 62, the full fit, a dance on the blades.
  const finaleAt = cursor;
  const dancer = mk(HERO.outfit, finaleAt, "excited");
  const ride = rideFor(rt, HERO.monsterId, dancer.outfit);
  const danceName = pick(DANCES.filter(known), rng) ?? "floss";
  const dmv: RigMove = dancer.playNamed(danceName, finaleAt + 0.25, ride, null);
  const finaleDur = Math.min(short ? 2.4 : 3.2, dancer.secs(dmv) + 0.35);
  const END = finaleAt + finaleDur;
  const frames = Math.round(END * fps);

  // ---- layout ----
  const heroW = portrait ? W * 1.0 : H * 0.9;
  const feetY = portrait ? H * 0.86 : H * 0.95;
  const cx = portrait ? W / 2 : W * 0.62;
  const ground = groundY(rt, HERO.monsterId);
  const boxX = cx - heroW / 2, boxY = boxTop(feetY, heroW, ground);
  const boxH = heroW * (800 / 600);
  const chest: [number, number] = [cx, boxY + boxH * 0.45];
  const barW = portrait ? W * 0.78 : W * 0.36;
  const barX = portrait ? (W - barW) / 2 : W * 0.25 - barW / 2;
  const barY = portrait ? H * 0.1 : H * 0.12;

  const cam = new Camera(W, H, [{ t: 0, zoom: 1.04 }, { t: finaleAt - 0.2, zoom: 1.12, x: cx, y: H / 2 + (chest[1] - H / 2) * 0.3 }, { t: END, zoom: 1.02, ease: "inOut" }]);
  for (const b of beats) cam.punch(b.levelAt, b.zap ? 0.08 : 0.04, b.zap ? 0.45 : 0.3);
  cam.punch(finaleAt + 0.05, 0.08, 0.5);
  const layer = new RigLayer(rt, W, H, rigScaleFor(heroW * cam.maxZoom));
  const supersample = Math.min(1.6, cam.maxZoom * 1.1);
  // Each room from the moment it starts to iris in (the starter from the top).
  const roomBeats = beats.filter(b => b.room);
  const IRIS = 0.45;
  const rooms = await Promise.all([starter, ...roomBeats.map(b => b.room!)].map(async (r, i) => ({
    c: await renderBackground(r, W, H, feetY, cx, supersample),
    at: i === 0 ? -Infinity : roomBeats[i - 1].levelAt,
  })));
  const assistant = await loadAssistant();
  const cue: AssistantCue = {
    text: short ? "Every habit feeds ze beast, dahling." : "Level up. Ze Closet grows, dahling.",
    side: "left", start: INTRO + 0.6, end: INTRO + (short ? 2.6 : 3.2),
    figH: portrait ? 0.16 : 0.28, feetY: 0.99, bubbleY: portrait ? 0.93 : 0.8, seed: o.seed % 97,
  };

  const levelAt = (t: number): { level: number; frac: number; flash: number } => {
    let level = 1, frac = 0.2, flash = 0;
    for (const b of beats) {
      if (t < b.at + 0.12) break;
      if (t < b.levelAt) { frac = 0.2 + 0.8 * easeInOutCubic((t - b.at - 0.12) / (b.levelAt - b.at - 0.12)); break; }
      level = b.level;
      frac = 0.15;
      flash = clamp01(1 - (t - b.levelAt) / 0.3);
    }
    if (t >= finaleAt + 0.1) {
      level = HERO.level;
      frac = 0.07; // 77 / 1130 XP on his Home
      flash = clamp01(1 - (t - finaleAt - 0.1) / 0.35);
    }
    return { level, frac, flash };
  };
  const actorAt = (t: number) => {
    let a = actors[0].actor;
    for (const x of actors) if (t >= x.from) a = x.actor;
    return a;
  };
  const zaps = beats.filter(b => b.zap).map(b => b.levelAt);

  const audio: AudioCue[] = cues(
    sfx("labAssistant", cue.start),
    ...beats.flatMap(b => [
      sfx("tapChip", b.at + 0.05, { gain: 0.6 }),
      sfx("habitComplete", b.at + 0.12, { gain: 0.8 }),
      b.zap ? sfx("brainSwap", b.levelAt - 0.25) : b.u ? sfx("clothingEquip", b.levelAt) : null,
      b.room ? sfx("tierUnlock", b.levelAt, { gain: b.u ? 0.6 : 0.8 }) : null,
      b.zap ? sfx("steamHiss", b.levelAt, { gain: 0.6 }) : null,
    ]),
    sfx("levelUp", finaleAt + 0.05),
    sfx("monsterWelcome", finaleAt + 0.6, { gain: 0.8 }),
  );

  return {
    frames, lab, seconds: END, audio,
    describe: `${HERO.name} glow-up (${o.length}) in ${starter.id}: ${beats.map(b => `${[b.u?.catalogId, b.room?.id].filter(Boolean).join("+")}@${b.level}`).join(" → ")} · ${danceName}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const cs = cam.at(t);
      const near = zaps.reduce((best, z) => (Math.abs(t - z) < Math.abs(t - best) ? z : best), -99);
      const dz = t - near;
      const bolting = dz > -0.3 && dz < 0.12;

      ctx.save();
      cam.apply(ctx, cs);
      // The room: each new one irises in from his chest as it unlocks.
      let ri = 0;
      for (let i = 1; i < rooms.length; i++) if (t >= rooms[i].at) ri = i;
      const iris = ri > 0 ? clamp01((t - rooms[ri].at) / IRIS) : 1;
      if (iris >= 1) drawBackground(ctx, rooms[ri].c, W, H);
      else {
        drawBackground(ctx, rooms[ri - 1].c, W, H);
        const r = Math.hypot(W, H) * easeInOutCubic(iris);
        ctx.save();
        ctx.beginPath();
        ctx.arc(chest[0], chest[1], r, 0, Math.PI * 2);
        ctx.clip();
        drawBackground(ctx, rooms[ri].c, W, H);
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = accent;
        ctx.lineWidth = unit * 0.012 * (1 - iris);
        ctx.beginPath(); ctx.arc(chest[0], chest[1], r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      drawFloorLight(ctx, cx, feetY, heroW, lab, 0.8 + (bolting ? 1.2 : 0));
      ctx.restore();

      layer.begin();
      const [x, y] = cam.pt(cs, boxX, boxY);
      layer.draw(actorAt(t), t, x, y, cam.len(cs, heroW));
      layer.composite(ctx);

      ctx.save();
      cam.apply(ctx, cs);
      if (bolting) drawBolts(ctx, f, W, cx, chest[1], heroW, unit, accent, clamp01((dz + 0.3) / 0.3));
      for (const b of beats) if (b.u && !b.zap) drawPoof(ctx, cx, boxY + boxH * (SLOT_Y[String(b.u.slot)] ?? 0.5), heroW, t - b.levelAt, b.at * 97);
      ctx.restore();
      if (bolting || (dz >= 0 && dz < 0.35)) drawFlash(ctx, W, H, dz >= 0 ? dz / 0.35 : -1, 0.6);

      // ---- HUD ----
      const xp = levelAt(t);
      drawXpBar(ctx, { x: barX, y: barY, w: barW, level: xp.level, frac: xp.frac, unit, appear: (t - 0.15) / 0.3, flash: xp.flash });
      // Name tag on the bar's row: who this is.
      drawSticker(ctx, { x: portrait ? W * 0.8 : barX + barW * 0.85, y: barY - unit * 0.075, text: t >= finaleAt ? HERO.name : "IGGY", t: t - 0.3, unit, tilt: 4, size: 40, paper: t >= finaleAt ? "#FFE566" : undefined });
      beats.forEach((b, i) => {
        // The habit that paid for it.
        drawHabitToast(ctx, {
          x: portrait ? W / 2 : W * 0.25, y: portrait ? H * 0.19 : H * 0.28, name: b.habit.name, cat: b.habit.cat, xp: b.habit.xp,
          t: t - b.at, life: Math.min(0.9, b.dur), unit, from: i % 2 ? "right" : "left",
        });
        // Words only for the lightning: the brain swaps (IT'S ALIVE!, the new legs). The
        // clothes and the rooms speak for themselves (poof, iris), with the bar's LV ticking.
        if (!b.zap) return;
        if (b.u?.slot === "arms") {
          drawMoveCard(ctx, {
            x: portrait ? W / 2 : W * 0.25, y: portrait ? H * 0.3 : H * 0.45, maxW: portrait ? W * 0.84 : W * 0.42, unit,
            kicker: "", title: b.name, accent: "#39FF14", t: t - b.levelAt + 0.05, life: b.dur - 0.25, tilt: -3,
          });
        } else {
          const side = i % 2 ? 1 : -1;
          drawSticker(ctx, { x: portrait ? W / 2 + side * W * 0.2 : W * 0.25, y: portrait ? H * 0.31 : H * 0.45, text: b.name, t: t - b.levelAt - 0.05, life: b.dur - 0.25, unit, tilt: side * 4, size: 50 });
        }
      });
      drawAssistantCue(ctx, assistant, cue, t, W, H);
      void easeOutBack;
    },
  };
}
