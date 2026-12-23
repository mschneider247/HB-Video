// ----------------------------------------------------------------
// 🧬 Limb Lab: ze Doctor builds a new beast. One monster stands on the slab;
// each zap swaps in a part from another species of its size group (6.2 Closet
// LIMBS + EYES: main arm, off arm, legs, eyes), it shows the new part off, and
// the finished chimera dances: IT'S ALIVE!
//
// Each zap is a fresh RigActor dressed with one more donor (the app's own
// donor arm/leg skeletons and art), cut in under a lightning flash.
// ----------------------------------------------------------------
import { SKRSContext2D, clamp01, easeOutBack, registerFonts, FONT_BANGERS } from "../utils/canvasKit";
import { mulberry32, pick, shuffle } from "../utils/rng";
import { LAB_STYLES, LabStyle, skinAccent } from "../d20/render";
import { loadAppRig } from "../rig/appRig";
import { RigActor, RigOutfit } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { rigRoster, findMonster, wardrobeFor, RigMonster } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, labBackdrop, drawFloorLight, drawMoveCard, drawHeader, drawFlash, drawCtaBeat } from "./rigStage";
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
const ALIVE_DANCES = ["floss", "disco", "robot", "sprinkler", "chicken", "antiGrav"];

export interface LimbSceneOpts {
  W: number; H: number; fps: number; seed: number; rng: () => number;
  /** App id or name of ze patient; random when omitted. */
  monster?: string;
  lab?: LabStyle;
  /** How many zaps (1–4). */
  swaps?: number;
  headline?: string;
  subtext?: string;
  cta?: string;
}

/** "WRAPPS" → "WRAPPS'", "IGGY" → "IGGY'S". */
const possessive = (name: string) => (/s$/i.test(name) ? `${name.toUpperCase()}'` : `${name.toUpperCase()}'S`);

export async function buildLimbScene(o: LimbSceneOpts): Promise<Segment & { describe: string }> {
  const { W, H, fps, rng } = o;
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

  // Dressed light so ze new parts show: no top (sleeves hide arms), no pants, nothing held.
  const ward = wardrobeFor(rt, patient.id);
  const base: RigOutfit = {};
  if (rng() < 0.6 && ward.hat.length) base.hat = pick(ward.hat, rng);
  if (rng() < 0.4 && ward.shoes.length) base.shoes = pick(ward.shoes, rng);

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

  // ---- timeline ----
  const actors: { from: number; actor: RigActor }[] = [];
  const mk = (outfit: RigOutfit, from: number) => {
    const actor = RigActor.create(rt, { monsterId: patient.id, outfit, mood: "excited", seed: o.seed * 7 + actors.length, fps });
    actors.push({ from, actor });
    return actor;
  };
  const INTRO = 1.6;
  const first = mk(base, 0);
  if (known("shiver")) first.playNamed("shiver", 0.25);

  type Beat = { kicker: string; title: string; at: number; dur: number; zap: boolean };
  const beats: Beat[] = [];
  let cursor = INTRO;
  steps.forEach((s, i) => {
    const actor = mk(s.outfit, cursor);
    const move = pick(SHOW_OFF[s.part].filter(known), rng) ?? "flex";
    const mv = actor.playNamed(move, cursor + 0.3);
    const dur = Math.max(2.0, mv.duration / 1000 + 0.55);
    beats.push({ kicker: `ZAP ${i + 1} / ${steps.length}`, title: `${possessive(s.donor.name)} ${PART_LABEL[s.part]}`, at: cursor, dur, zap: true });
    cursor += dur;
  });
  // IT'S ALIVE!
  const last = actors[actors.length - 1].actor;
  const dance = pick(ALIVE_DANCES.filter(known), rng) ?? "floss";
  const dmv = last.playNamed(dance, cursor + 0.35);
  const aliveDur = dmv.duration / 1000 + 0.6;
  beats.push({ kicker: "ZE NEW BEAST", title: "IT'S ALIVE!", at: cursor, dur: aliveDur, zap: true });
  cursor += aliveDur;
  const endAt = cursor;
  const ctaSec = o.cta?.trim() ? 1.9 : 0;
  if (ctaSec > 0) last.playNamed("cheer", endAt + 0.1);
  const frames = Math.round((endAt + ctaSec) * fps);

  // ---- layout ----
  const heroW = portrait ? W * (patient.big ? 0.86 : 1.0) : H * (patient.big ? 0.8 : 0.92);
  const feetY = portrait ? H * 0.79 : H * 0.93;
  const cx = portrait ? W / 2 : W * 0.66;
  const ground = groundY(rt, patient.id);
  const boxX = cx - heroW / 2, boxY = boxTop(feetY, heroW, ground);
  const bodyY = boxY + heroW * (800 / 600) * 0.45; // where ze bolts land (about ze chest)
  const cardX = portrait ? W / 2 : W * 0.28, cardY = portrait ? H * 0.27 : H * 0.5;
  const layer = new RigLayer(rt, W, H, rigScaleFor(heroW));
  const backdrop = await labBackdrop(lab, W, H, 1.7);
  const headline = o.headline?.trim() || "LIMB LAB";
  const subtext = o.subtext?.trim() || "Swap arms, legs & eyes between beasts";
  const zapAt = beats.filter(b => b.zap).map(b => b.at);

  const actorAt = (t: number) => {
    let a = actors[0].actor;
    for (const x of actors) if (t >= x.from) a = x.actor;
    return a;
  };

  return {
    frames,
    describe: `${patient.name} (${lab}) · ${steps.map(s => `${PART_LABEL[s.part].toLowerCase()} ← ${s.donor.name}`).join(", ")} · ${dance}`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      // Ze zap nearest to now: bolts from 0.3s before to 0.12s after, flash on ze cut.
      const near = zapAt.reduce((best, z) => (Math.abs(t - z) < Math.abs(t - best) ? z : best), -99);
      const dz = t - near;
      const bolting = dz > -0.3 && dz < 0.12;
      const shake = bolting ? (1 - Math.abs(dz) / 0.3) * unit * 0.008 : 0;

      ctx.drawImage(backdrop, 0, 0);
      drawFloorLight(ctx, cx, feetY, heroW, lab, 1 + (bolting ? 1.2 : 0));
      // Ze slab under ze patient.
      drawSlab(ctx, cx, feetY, heroW * 0.62, unit, accent);

      ctx.save();
      if (shake) ctx.translate((mulberry32(f * 13 + 1)() - 0.5) * shake * 2, (mulberry32(f * 7 + 3)() - 0.5) * shake * 2);
      layer.begin();
      layer.draw(actorAt(t), t, boxX, boxY, heroW);
      layer.composite(ctx);
      ctx.restore();

      if (bolting) drawBolts(ctx, f, W, cx, bodyY, heroW, unit, accent, clamp01((dz + 0.3) / 0.3));
      drawFlash(ctx, W, H, dz >= 0 ? dz / 0.35 : -1, near === zapAt[zapAt.length - 1] ? 0.8 : 0.6);

      if (t < endAt) drawHeader(ctx, W, H, t, headline, subtext, portrait ? W / 2 : W * 0.28);
      beats.forEach((b, i) => {
        drawMoveCard(ctx, {
          x: cardX, y: cardY, maxW: portrait ? W * 0.86 : W * 0.44, unit,
          kicker: b.kicker, title: b.title, accent: i === beats.length - 1 ? "#39FF14" : accent,
          t: t - b.at - 0.08, life: b.dur - 0.12, tilt: i % 2 ? 3 : -3,
        });
      });
      if (t < endAt) drawRecipe(ctx, W, H, unit, patient, steps, beats, t, accent, portrait);
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - endAt, accent);
    },
  };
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
function drawBolts(ctx: SKRSContext2D, f: number, W: number, cx: number, cy: number, heroW: number, unit: number, accent: string, k: number): void {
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
