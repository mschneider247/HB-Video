// ----------------------------------------------------------------
// 🧬 Limb Lab: ze Doctor builds a new beast, dresses it and lets it loose.
//
//   ze patient shivers on ze slab → each zap swaps in a part from another
//   species of its size group (6.2 Closet LIMBS + EYES: main arm, off arm,
//   legs, eyes) and it shows the part off → IT'S ALIVE! → ze Closet: Closet
//   items poof on one at a time, each tagged with how a player unlocks it
//   (level, wins …) → it dances in ze full fit → and leaves: rolls off on
//   ze blades / board it just put on, or strolls off stage (ze app's own
//   ride roll and stroll), leaving an empty slab.
//
// Each zap or new item is a fresh RigActor dressed with one more part (ze
// app's own donor skeletons and art), cut in under a flash or a poof.
// ze lab assistant explains ze unlocks.
// ----------------------------------------------------------------
import { SKRSContext2D, clamp01, easeOutBack, easeOutExpo, registerFonts, FONT_BANGERS } from "../utils/canvasKit";
import { mulberry32, pick, shuffle } from "../utils/rng";
import { LAB_STYLES, LabStyle, skinAccent } from "../d20/render";
import { loadAppRig } from "../rig/appRig";
import { RigActor, RigOutfit, RigMove } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { rigRoster, findMonster, wardrobeFor, rideFor, strollFor, itemInfo, moveLabel, RigMonster } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, labBackdrop, drawFloorLight, drawMoveCard, drawHeader, drawFlash, drawCtaBeat } from "./rigStage";
import { Camera } from "./camera";
import { drawSticker } from "./popups";
import { loadAssistant, drawAssistantCue, AssistantCue } from "../utils/labAssistant";
import type { Segment } from "./encode";

type Part = "mainArm" | "offArm" | "legs" | "eyes";
const PART_LABEL: Record<Part, string> = { mainArm: "ARM", offArm: "OTHER ARM", legs: "LEGS", eyes: "EYES" };
/** What a monster does to try out its new part. */
const SHOW_OFF: Record<Part, string[]> = {
  mainArm: ["flex", "wave", "punch"],
  offArm: ["uppercut", "flex", "cheer"],
  legs: ["kick", "hops", "squats", "jump"],
  eyes: ["eyeRoll", "look", "laugh"],
};
const ALIVE_MOVES = ["jump", "laugh", "cheer"];
const DANCES = ["floss", "disco", "robot", "sprinkler", "chicken", "antiGrav"];
/** Where on ze 600×800 art box a new item lands (for ze poof), as a share of ze box height. */
const SLOT_Y: Record<string, number> = { hat: 0.2, wig: 0.22, body: 0.45, cape: 0.42, pants: 0.6, shoes: 0.74, rollerblade: 0.74, bottom: 0.76 };

export interface LimbSceneOpts {
  W: number; H: number; fps: number; seed: number; rng: () => number;
  /** App id or name of ze patient; random when omitted. */
  monster?: string;
  lab?: LabStyle;
  /** How many zaps (1–4). */
  swaps?: number;
  /** Move playback speed (1 = the app's timing). */
  tempo?: number;
  headline?: string;
  subtext?: string;
  cta?: string;
}

/** "WRAPPS" → "WRAPPS'", "IGGY" → "IGGY'S". */
const possessive = (name: string) => (/s$/i.test(name) ? `${name.toUpperCase()}'` : `${name.toUpperCase()}'S`);

/** Runs `fn` with Math.random swapped for a seeded stream (ze app's stroll rolls its stumble on Math.random). */
function seeded<T>(seed: number, fn: () => T): T {
  const save = Math.random;
  Math.random = mulberry32(seed);
  try { return fn(); } finally { Math.random = save; }
}

export async function buildLimbScene(o: LimbSceneOpts): Promise<Segment & { describe: string; lab: LabStyle }> {
  const { W, H, fps, rng } = o;
  const tempo = o.tempo ?? 1;
  const rt = await loadAppRig();
  const { rig } = rt;
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const lab = o.lab ?? pick(LAB_STYLES, rng);
  const accent = skinAccent(lab);
  const library: string[] = rig.idle.RIG_LIBRARY;
  const known = (m: string) => library.includes(m);

  const roster = rigRoster(rt);
  const patient = findMonster(rt, o.monster) ?? pick(roster, rng);
  const group = rig.rigs.rigSizeGroup(patient.id);
  const donors = shuffle(roster.filter(m => m.id !== patient.id && rig.rigs.rigSizeGroup(m.id) === group && rig.rigs.rigLimbDonorReady(m.id)), rng);

  // On ze slab: undressed so ze new parts show (maybe a hat).
  const ward = wardrobeFor(rt, patient.id);
  const base: RigOutfit = {};
  if (rng() < 0.4 && ward.hat.length) base.hat = pick(ward.hat, rng);

  const n = Math.max(1, Math.min(4, Math.round(o.swaps ?? 4)));
  const parts = (["mainArm", "offArm", "legs", "eyes"] as Part[]).slice(0, n);
  const steps: { part: Part; donor: RigMonster; outfit: RigOutfit }[] = [];
  let fit: RigOutfit = { ...base };
  parts.forEach((part, i) => {
    const donor = donors[i % Math.max(1, donors.length)];
    if (!donor) return;
    fit = { ...fit };
    if (part === "legs") { fit.mainLeg = donor.id; fit.offLeg = donor.id; }
    else (fit as any)[part] = donor.id;
    steps.push({ part, donor, outfit: fit });
  });

  // ---- ze Closet: a top, pants, then what it leaves on (blades / board, or shoes to walk) ----
  // Prefer items a player levels up to, so ze tags teach ze unlocks.
  const leveled = (ids: string[]) => {
    const lv = ids.filter(id => (itemInfo(rt, id)?.level ?? 0) > 0);
    return lv.length && rng() < 0.75 ? lv : ids;
  };
  const exitRide = rng() < 0.55 && (ward.rollerblade.length > 0 || ward.bottom.some(id => !!rig.rigs.getRigRide({ bottom: id })));
  const dressSlots: { slot: keyof RigOutfit; id: string }[] = [];
  if (ward.body.length) dressSlots.push({ slot: "body", id: pick(leveled(ward.body), rng) });
  if (ward.pants.length && rng() < 0.8) dressSlots.push({ slot: "pants", id: pick(leveled(ward.pants), rng) });
  if (!base.hat && ward.hat.length && dressSlots.length < 2) dressSlots.unshift({ slot: "hat", id: pick(leveled(ward.hat), rng) });
  if (exitRide) {
    const boards = ward.bottom.filter(id => !!rig.rigs.getRigRide({ bottom: id }));
    if (ward.rollerblade.length && (rng() < 0.6 || !boards.length)) dressSlots.push({ slot: "rollerblade", id: pick(ward.rollerblade, rng) });
    else if (boards.length) dressSlots.push({ slot: "bottom", id: pick(boards, rng) });
  } else if (ward.shoes.length) dressSlots.push({ slot: "shoes", id: pick(leveled(ward.shoes), rng) });

  // ---- timeline ----
  const actors: { from: number; actor: RigActor }[] = [];
  const mk = (outfit: RigOutfit, from: number) => {
    const actor = RigActor.create(rt, { monsterId: patient.id, outfit, mood: "excited", seed: o.seed * 7 + actors.length, fps, tempo });
    actors.push({ from, actor });
    return actor;
  };
  const INTRO = 1.4;
  const first = mk(base, 0);
  if (known("shiver")) first.playNamed("shiver", 0.25);

  type Beat = { kicker: string; title: string; at: number; dur: number; zap: boolean; green?: boolean };
  const beats: Beat[] = [];
  let cursor = INTRO;
  steps.forEach((s, i) => {
    const actor = mk(s.outfit, cursor);
    const move = pick(SHOW_OFF[s.part].filter(known), rng) ?? "flex";
    const mv = actor.playNamed(move, cursor + 0.25);
    const dur = Math.max(1.5, actor.secs(mv) + 0.45);
    beats.push({ kicker: `ZAP ${i + 1} / ${steps.length}`, title: `${possessive(s.donor.name)} ${PART_LABEL[s.part]}`, at: cursor, dur, zap: true });
    cursor += dur;
  });
  // IT'S ALIVE! (a last zap, then it wakes)
  const aliveFit = actors[actors.length - 1].actor.outfit;
  const alive = mk(aliveFit, cursor);
  const amv = alive.playNamed(pick(ALIVE_MOVES.filter(known), rng) ?? "jump", cursor + 0.2);
  const aliveDur = Math.max(1.3, alive.secs(amv) + 0.35);
  beats.push({ kicker: "ZE NEW BEAST", title: "IT'S ALIVE!", at: cursor, dur: aliveDur, zap: true, green: true });
  cursor += aliveDur;
  const zapEnd = cursor;

  // Ze Closet: items poof on.
  const dressAt = cursor;
  const poofs: { at: number; slot: string; id: string; name: string; how: string }[] = [];
  let dressed: RigOutfit = { ...aliveFit };
  const POOF = 0.85;
  for (const d of dressSlots) {
    dressed = { ...dressed, [d.slot]: d.id };
    if (d.slot === "rollerblade" || d.slot === "bottom") delete dressed.shoes;
    const a = mk(dressed, cursor);
    if (known("look") && d.slot !== "hat") a.playNamed(d.slot === "body" ? "flex" : "look", cursor + 0.15);
    const info = itemInfo(rt, d.id);
    poofs.push({ at: cursor, slot: d.slot, id: d.id, name: (info?.name ?? d.id).toUpperCase(), how: info?.how ?? "" });
    cursor += POOF;
  }
  if (poofs.length) beats.push({ kicker: "ZE CLOSET", title: "SUIT UP", at: dressAt, dur: cursor - dressAt, zap: false });

  // Dance in ze full fit.
  const dancer = actors[actors.length - 1].actor;
  const ride = rideFor(rt, patient.id, dancer.outfit);
  const danceName = pick(DANCES.filter(known), rng) ?? "floss";
  const dmv = dancer.playNamed(danceName, cursor + 0.1, ride, null);
  const danceDur = dancer.secs(dmv) + 0.2;
  beats.push({ kicker: "DRESSED TO KILL", title: moveLabel(danceName), at: cursor, dur: danceDur, zap: false });
  cursor += danceDur;

  // Exit: ze app's own ride roll or stroll carries it off stage; ze video cuts on ze empty slab.
  const exitAt = cursor;
  const stroll = ride ? null : strollFor(rt, patient.id, dancer.outfit);
  const exitName = ride && ride.canRoll !== false ? "rideRoll" : stroll ? "stroll" : "march";
  const xmv: RigMove = seeded(o.seed + 99, () => dancer.playNamed(exitName, exitAt, ride, stroll));
  const goneMs = goneAfter(rt, xmv);
  const goneAt = exitAt + goneMs / 1000 / tempo;
  const exitDir = Math.sign(sampleSway(rt, xmv, goneMs * 0.9)) || 1;
  const endAt = goneAt + 0.6;
  const ctaSec = o.cta?.trim() ? 1.9 : 0;
  const frames = Math.round((endAt + ctaSec) * fps);

  // ---- layout ----
  const heroW = portrait ? W * (patient.big ? 0.86 : 1.0) : H * (patient.big ? 0.8 : 0.92);
  const feetY = portrait ? H * 0.79 : H * 0.93;
  const cx = portrait ? W / 2 : W * 0.66;
  const ground = groundY(rt, patient.id);
  const boxX = cx - heroW / 2, boxY = boxTop(feetY, heroW, ground);
  const boxH = heroW * (800 / 600);
  const bodyY = boxY + boxH * 0.45; // where ze bolts land (about ze chest)
  const cardX = portrait ? W / 2 : W * 0.28, cardY = portrait ? H * 0.27 : H * 0.5;
  const zapAt = beats.filter(b => b.zap).map(b => b.at);

  // ---- camera: kicks on each zap, leans in for ze Closet, follows ze exit ----
  const cam = new Camera(W, H, [{ t: 0, zoom: 1.0 }, { t: INTRO, zoom: 1.05 }]);
  for (const z of zapAt) cam.punch(z, 0.06, 0.4);
  cam.key({ t: zapEnd - 0.1, zoom: 1.06 });
  cam.key({ t: dressAt + 0.5, zoom: 1.22, x: cx, y: boxY + boxH * 0.48, ease: "out" });
  cam.key({ t: exitAt, zoom: 1.12, x: cx, y: boxY + boxH * 0.5 });
  cam.key({ t: goneAt, zoom: 1.08, x: cx + exitDir * W * 0.18, y: boxY + boxH * 0.52 });
  for (const p of poofs) cam.punch(p.at, 0.04, 0.3);

  const layer = new RigLayer(rt, W, H, rigScaleFor(heroW * cam.maxZoom));
  const backdrop = await labBackdrop(lab, W, H, 1.7, Math.min(1.5, cam.maxZoom));
  const headline = o.headline?.trim() || "LIMB LAB";
  const subtext = o.subtext?.trim() || "Swap arms, legs & eyes between beasts";
  const assistant = await loadAssistant();
  const cues: AssistantCue[] = [];
  if (poofs.length) cues.push({ text: "Level up. Ze Closet grows, dahling.", side: "left", start: dressAt + 0.2, end: dressAt + Math.max(1.9, poofs.length * POOF), figH: portrait ? 0.18 : 0.3, feetY: 0.99, bubbleY: portrait ? 0.9 : 0.78, seed: o.seed % 89 });
  cues.push({ text: ride ? "Late for ze habits again!" : "Off to do ze habits, dahling.", side: exitDir > 0 ? "left" : "right", start: exitAt + 0.3, end: endAt + 0.4, figH: portrait ? 0.18 : 0.3, feetY: 0.99, bubbleY: portrait ? 0.9 : 0.78, seed: o.seed % 83 });

  const actorAt = (t: number) => {
    let a = actors[0].actor;
    for (const x of actors) if (t >= x.from) a = x.actor;
    return a;
  };

  return {
    frames,
    lab,
    describe: `${patient.name} (${lab}) · ${steps.map(s => `${PART_LABEL[s.part].toLowerCase()} ← ${s.donor.name}`).join(", ")} · ${poofs.map(p => p.id).join("+")} · ${danceName} · ${exitName}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const s = cam.at(t);
      // Ze zap nearest to now: bolts from 0.3s before to 0.12s after, flash on ze cut.
      const near = zapAt.reduce((best, z) => (Math.abs(t - z) < Math.abs(t - best) ? z : best), -99);
      const dz = t - near;
      const bolting = dz > -0.3 && dz < 0.12;
      const shake = bolting ? (1 - Math.abs(dz) / 0.3) * unit * 0.008 : 0;

      ctx.save();
      if (shake) ctx.translate((mulberry32(f * 13 + 1)() - 0.5) * shake * 2, (mulberry32(f * 7 + 3)() - 0.5) * shake * 2);
      ctx.save();
      cam.apply(ctx, s);
      ctx.drawImage(backdrop, 0, 0, W, H);
      drawFloorLight(ctx, cx, feetY, heroW, lab, 1 + (bolting ? 1.2 : 0));
      drawSlab(ctx, cx, feetY, heroW * 0.62, unit, accent);
      ctx.restore();

      // Once it's off stage it stays gone (ze app's roll and stroll wrap back in from ze other side).
      if (t < goneAt + 0.02) {
        layer.begin();
        const [x, y] = cam.pt(s, boxX, boxY);
        layer.draw(actorAt(t), t, x, y, cam.len(s, heroW));
        layer.composite(ctx);
      }

      ctx.save();
      cam.apply(ctx, s);
      if (bolting) drawBolts(ctx, f, W, cx, bodyY, heroW, unit, accent, clamp01((dz + 0.3) / 0.3));
      for (const p of poofs) drawPoof(ctx, cx, boxY + boxH * (SLOT_Y[p.slot] ?? 0.5), heroW, t - p.at, p.at * 97);
      ctx.restore();
      ctx.restore();
      drawFlash(ctx, W, H, dz >= 0 ? dz / 0.35 : -1, near === zapAt[zapAt.length - 1] ? 0.8 : 0.6);

      if (t < zapEnd) drawHeader(ctx, W, H, t, headline, subtext, portrait ? W / 2 : W * 0.28);
      beats.forEach((b, i) => {
        drawMoveCard(ctx, {
          x: cardX, y: b.zap ? cardY : (portrait ? H * 0.12 : H * 0.15), maxW: portrait ? W * 0.86 : W * 0.44, unit,
          kicker: b.kicker, title: b.title, accent: b.green ? "#39FF14" : accent,
          t: t - b.at - 0.08, life: b.dur - 0.12, tilt: i % 2 ? 3 : -3,
        });
      });
      // Each item names itself and how it's earned.
      poofs.forEach((p, i) => {
        const side = i % 2 ? 1 : -1;
        const px = portrait ? W / 2 + side * W * 0.2 : cx + side * heroW * 0.42;
        const py = portrait ? H * (0.25 + i * 0.075) : H * (0.3 + i * 0.12);
        drawSticker(ctx, { x: px, y: py, text: p.name, t: t - p.at - 0.15, life: (poofs.length - i) * POOF + 0.4, unit, tilt: side * 4, size: 44 });
        if (p.how) drawSticker(ctx, { x: px + side * unit * 0.04, y: py + unit * 0.055, text: p.how, t: t - p.at - 0.3, life: (poofs.length - i) * POOF + 0.25, unit, tilt: -side * 3, size: 34, paper: "#FFE566" });
      });
      if (t < zapEnd) drawRecipe(ctx, W, H, unit, patient, steps, beats, t, accent, portrait);
      for (const c of cues) drawAssistantCue(ctx, assistant, c, t, W, H);
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - endAt, accent);
    },
  };
}

/** Ze rig's sway (horizontal slide) `ms` into a move. */
function sampleSway(rt: any, move: RigMove, ms: number): number {
  return rt.rig.moves.sampleMove(move, ms)[rt.rig.rigs.RIG_CH.sway] ?? 0;
}

/** When a leaving move (ride roll, stroll) has carried ze monster wholly off stage, ms. */
function goneAfter(rt: any, move: RigMove): number {
  const off = (rt.rig.ride?.RIDE_OFF ?? 660) * 0.92;
  let prev = 0;
  for (let ms = 0; ms < move.duration; ms += 20) {
    const s = sampleSway(rt, move, ms);
    if (Math.abs(s) >= off || (Math.abs(prev) > 300 && Math.sign(s) !== Math.sign(prev))) return ms;
    prev = s;
  }
  return move.duration;
}

/** A comic smoke puff where a Closet item lands. */
export function drawPoof(ctx: SKRSContext2D, x: number, y: number, heroW: number, t: number, seed: number): void {
  if (t < 0 || t > 0.5) return;
  const rnd = mulberry32(Math.round(seed) + 3);
  const grow = easeOutExpo(t / 0.35);
  const fade = 0.9 * clamp01((0.5 - t) / 0.32);
  const R = heroW * 0.13;
  ctx.save();
  ctx.globalAlpha = fade;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rnd() * 0.5;
    const d = R * (0.35 + 0.65 * grow) * (0.7 + rnd() * 0.5);
    const r = R * (0.32 + rnd() * 0.22) * (0.6 + 0.4 * grow) * (1 - 0.5 * clamp01((t - 0.15) / 0.35));
    const px = x + Math.cos(a) * d * (1 + 0.4 * grow), py = y + Math.sin(a) * d * 0.7 * (1 + 0.4 * grow);
    ctx.fillStyle = "rgba(18,16,14,0.9)";
    ctx.beginPath(); ctx.arc(px, py, r + heroW * 0.005, 0, Math.PI * 2); ctx.fill();
  }
  const rnd2 = mulberry32(Math.round(seed) + 3);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rnd2() * 0.5;
    const d = R * (0.35 + 0.65 * grow) * (0.7 + rnd2() * 0.5);
    const r = R * (0.32 + rnd2() * 0.22) * (0.6 + 0.4 * grow) * (1 - 0.5 * clamp01((t - 0.15) / 0.35));
    const px = x + Math.cos(a) * d * (1 + 0.4 * grow), py = y + Math.sin(a) * d * 0.7 * (1 + 0.4 * grow);
    ctx.fillStyle = "rgb(236,233,226)";
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** A steel slab/plinth under ze patient's feet. */
function drawSlab(ctx: SKRSContext2D, cx: number, y: number, w: number, unit: number, accent: string): void {
  const h = unit * 0.035;
  ctx.save();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#5b6068");
  g.addColorStop(1, "#24272c");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, y - h * 0.15, w, h, h * 0.35);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = unit * 0.003;
  ctx.stroke();
  ctx.restore();
}

/** Two jagged lightning bolts from ze top corners (ze Doctor's coils) to ze patient. */
export function drawBolts(ctx: SKRSContext2D, f: number, W: number, cx: number, cy: number, heroW: number, unit: number, accent: string, k: number): void {
  const rnd = mulberry32(f * 977 + 5);
  const sources = [[W * 0.06, unit * 0.3], [W * 0.94, unit * 0.3]];
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const [sx, sy] of sources) {
    const tx = cx + (sx < cx ? -1 : 1) * heroW * 0.12 + (rnd() - 0.5) * heroW * 0.1;
    const ty = cy + (rnd() - 0.5) * heroW * 0.25;
    const ex = sx + (tx - sx) * k, ey = sy + (ty - sy) * k;
    const pts: [number, number][] = [[sx, sy]];
    const segs = 9;
    for (let i = 1; i < segs; i++) {
      const u = i / segs;
      pts.push([sx + (ex - sx) * u + (rnd() - 0.5) * unit * 0.07, sy + (ey - sy) * u + (rnd() - 0.5) * unit * 0.05]);
    }
    pts.push([ex, ey]);
    for (const [width, color, alpha] of [[unit * 0.03, accent, 0.35], [unit * 0.012, "#BFF6FF", 0.9], [unit * 0.004, "#FFFFFF", 1]] as [number, string, number][]) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    if (k >= 1) {
      const r = unit * 0.07;
      const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, r);
      g.addColorStop(0, "rgba(255,255,255,0.9)");
      g.addColorStop(1, "rgba(160,240,255,0)");
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(ex, ey, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Ze recipe so far, as chips under ze slab: "IGGY + ARM: WRAPPS + …". */
function drawRecipe(
  ctx: SKRSContext2D, W: number, H: number, unit: number, patient: RigMonster,
  steps: { part: Part; donor: RigMonster }[], beats: { at: number }[], t: number, accent: string, portrait: boolean,
): void {
  registerFonts();
  const k = unit / 1080;
  const size = 34 * k;
  const chips = [{ label: patient.name.toUpperCase(), at: 0.5, own: true }, ...steps.map((s, i) => ({ label: `${PART_LABEL[s.part]} · ${s.donor.name.toUpperCase()}`, at: beats[i].at, own: false }))];
  const shown = chips.filter(c => t >= c.at);
  if (!shown.length) return;
  ctx.save();
  ctx.font = `${size}px "${FONT_BANGERS}"`;
  const padX = 22 * k, h = size + 22 * k, gap = 14 * k;
  const widths = shown.map(c => ctx.measureText(c.label).width + padX * 2);
  // Two rows in portrait (patient + 2, then 2), one row otherwise.
  const rows = portrait && shown.length > 3 ? [shown.slice(0, 3), shown.slice(3)] : [shown];
  let wi = 0;
  rows.forEach((row, r) => {
    const ws = row.map(() => widths[wi++]);
    const total = ws.reduce((a, b) => a + b, 0) + gap * (row.length - 1);
    let x = (portrait ? W / 2 : W * 0.66) - total / 2;
    const y = (portrait ? H * 0.845 : H * 0.06) + r * (h + gap);
    row.forEach((c, i) => {
      const pop = Math.max(0.01, easeOutBack(clamp01((t - c.at) / 0.3)));
      ctx.save();
      ctx.translate(x + ws[i] / 2, y + h / 2);
      ctx.scale(pop, pop);
      ctx.fillStyle = c.own ? "rgba(255,255,255,0.12)" : "rgba(10,8,14,0.85)";
      ctx.strokeStyle = c.own ? "#FFFFFF" : accent;
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.roundRect(-ws[i] / 2, -h / 2, ws[i], h, h / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.own ? "#FFFFFF" : accent;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.label, 0, 2 * k);
      ctx.restore();
      x += ws[i] + gap;
    });
  });
  ctx.restore();
}
