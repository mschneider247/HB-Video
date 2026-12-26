// ----------------------------------------------------------------
// The video types, all drawn on canvas with the app's own monster rigs
// (rig/appRig.ts runs habitBeast's drawRig in Node):
//   🕺 Move Library — one monster runs through the 48-move library
//   ⚔️ Battle Tape  — a scripted fight in the 6.2 battle replay style
//   👯 Squad Dance  — the whole roster dances as a crew
//   🧬 Limb Lab     — zaps swap in arms, legs and eyes from other species
//   🎲 D20 Roll     — the Home D20 in a lab skin; the monster reacts
// plus GET /api/rig-roster for the wizard's pickers.
//
// Every type takes `speed` (1 / 1.25 / 1.5 / 2; monster action only, popups
// keep reading pace) and `appFrame` (default on): when AppShots/ holds real
// app captures, the scene is bookended by a phone opener (habit → XP →
// monster) and a phone outro carrying the CTA (showcase/appFrame.ts).
// ----------------------------------------------------------------
import { Router, Request, Response } from "express";
import * as path from "path";
import { OUTPUT_DIR } from "../config";
import { DEFAULT_CTA } from "../constants";
import { busyGuard } from "../utils/busyGuard";
import { mulberry32, pick, shuffle } from "../utils/rng";
import { LAB_STYLES, LabStyle, skinAccent } from "../d20/render";
import { pickDramaticFace } from "../d20/encounters";
import { loadAppRig } from "../rig/appRig";
import { rigRoster, MOODS } from "../rig/outfits";
import { buildD20Scene } from "../showcase/d20Scene";
import { buildMovesScene, MOVE_SETS, MoveSet } from "../showcase/movesScene";
import { buildBattleScene } from "../showcase/battleScene";
import { buildSquadScene } from "../showcase/squadScene";
import { buildLimbScene } from "../showcase/limbScene";
import { encodeSegments, Segment } from "../showcase/encode";
import { buildOpener, buildOutro, FrameCopy } from "../showcase/appFrame";
import { loadAppShots, AppShot } from "../showcase/appShots";

const router = Router();
const FPS = 30;

/** Full 1080p: these are social posts, and the rig art holds up at size. */
function showcaseDims(aspectRatio: unknown): [number, number] {
  if (aspectRatio === "1:1") return [1080, 1080];
  if (aspectRatio === "16:9") return [1920, 1080];
  return [1080, 1920];
}

interface Texts { headline?: string; subtext?: string; cta?: string }
const clean = (s: unknown) => (typeof s === "string" ? s.trim().slice(0, 80) : "");
const labOf = (v: unknown): LabStyle | undefined => ((LAB_STYLES as string[]).includes(String(v)) ? (v as LabStyle) : undefined);
const monsterKey = (v: unknown): string | undefined => (typeof v === "string" && v && v !== "random" ? v : undefined);
const intIn = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};
const SPEEDS = [1, 1.25, 1.5, 2];
const DEFAULT_SPEED = 1.25;
const speedOf = (v: unknown) => (SPEEDS.includes(Number(v)) ? Number(v) : DEFAULT_SPEED);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x";

/** Phone-bookend copy per type: a hook pair is picked per seed. Every line is true of the app. */
const FRAME_COPY: Record<string, { hooks: [string, string][]; tagline: string }> = {
  moves: { hooks: [["FINISH A HABIT", "YOUR BEAST LEVELS UP"], ["DO YOUR HABITS", "YOUR BEAST GROWS WITH YOU"]], tagline: "YOUR HABITS. YOUR BEAST." },
  battle: { hooks: [["FINISH HABITS", "THEY BECOME BATTLE MOVES"], ["TRAIN WITH HABITS", "BATTLE YOUR FRIENDS"]], tagline: "YOUR HABITS. YOUR MOVES." },
  squad: { hooks: [["FINISH HABITS", "LEVEL UP YOUR BEAST"], ["BUILD HABITS", "RAISE A WHOLE CREW"]], tagline: "YOUR HABITS. YOUR BEAST." },
  limblab: { hooks: [["LEVEL UP WITH HABITS", "UNLOCK NEW GEAR"], ["FINISH HABITS", "DRESS UP YOUR BEAST"]], tagline: "IT'S ALIVE!" },
  d20: { hooks: [["FINISH HABITS", "ROLL ZE DAILY D20"], ["CHECK OFF A HABIT", "THEN ROLL ZE D20"]], tagline: "20 FREE ROLLS A DAY" },
};

interface BuildCtx { W: number; H: number; seed: number; rng: () => number; tempo: number; texts: { headline: string; subtext: string; cta: string } }
interface Built { scene: Segment & { describe: string; lab: LabStyle }; tag: string; bounty?: boolean; outroKind?: string }

/** App footage the outro lands on per video type (AppShots kinds), when the library has it; Home otherwise. */
const OUTRO_KIND: Record<string, string> = { battle: "battle", limblab: "closet" };

/** Real captures for the phone bookends, or none (bookends off) if the library is missing or unreadable. */
async function frameShots(on: boolean): Promise<AppShot[]> {
  if (!on) return [];
  try {
    const shots = await loadAppShots();
    // The outro needs Home (or habit) footage to carry the CTA; without it, frame nothing.
    return shots.some(s => s.kind === "home" || s.kind === "habit") ? shots : [];
  } catch (err: any) {
    console.warn(`⚠️ AppShots unreadable, rendering without the phone: ${err?.message ?? err}`);
    return [];
  }
}

/** Shared request plumbing: dims, seed, speed, texts in; scene (+ phone bookends) built, encoded to Generated/, {file, seed} out. */
async function renderScene(req: Request, res: Response, kind: string, build: (ctx: BuildCtx) => Promise<Built>): Promise<void> {
  const body = (req.body ?? {}) as { aspectRatio?: string; seed?: number; texts?: Texts; speed?: number; appFrame?: boolean };
  const [W, H] = showcaseDims(body.aspectRatio);
  const seed = typeof body.seed === "number" ? body.seed : Date.now() % 2147483647;
  const rng = mulberry32(seed);
  const tempo = speedOf(body.speed);
  const t = body.texts ?? {};
  const texts = { headline: clean(t.headline), subtext: clean(t.subtext), cta: clean(t.cta) || DEFAULT_CTA };
  try {
    const t0 = Date.now();
    const shots = await frameShots(body.appFrame !== false);
    const framed = shots.length > 0;
    // Framed: the outro carries the CTA, so the scene skips its own end card.
    const { scene, tag, bounty, outroKind } = await build({ W, H, seed, rng, tempo, texts: { ...texts, cta: framed ? "" : texts.cta } });
    const segments: Segment[] = [scene];
    if (framed) {
      const frameRng = mulberry32(seed ^ 0x0f4a3e);
      const fc = FRAME_COPY[kind] ?? FRAME_COPY.moves;
      const copy: FrameCopy = { hook: fc.hooks[Math.floor(frameRng() * fc.hooks.length)], tagline: fc.tagline };
      const common = { W, H, fps: FPS, lab: scene.lab, accent: skinAccent(scene.lab), shots, rng: frameRng, copy };
      const opener = await buildOpener(common);
      const outro = await buildOutro({ ...common, cta: texts.cta, bounty, prefer: outroKind ?? OUTRO_KIND[kind] });
      if (opener) segments.unshift(opener);
      if (outro) segments.push(outro);
    }
    const frames = segments.reduce((n, s) => n + s.frames, 0);
    console.log(`🎬 ${kind} @${tempo}×${framed ? " +phone" : ""}: ${scene.describe} — ${frames} frames`);
    const outputName = `habitbeast_${kind}_${slug(tag)}_${Date.now()}.mp4`;
    await encodeSegments(path.join(OUTPUT_DIR, outputName), W, H, FPS, segments);
    console.log(`✅ Saved: ${outputName} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    res.json({ success: true, file: outputName, seed, describe: scene.describe, speed: tempo, framed });
  } catch (err: any) {
    console.error(`❌ ${kind} error:`, err?.stack ?? err?.message ?? err);
    res.status(500).json({ error: err?.message ?? String(err) });
  }
}

/** What the wizard's pickers offer: the app's live rigs, labs, move sets. */
router.get("/api/rig-roster", async (_req, res) => {
  try {
    const rt = await loadAppRig();
    res.json({
      monsters: rigRoster(rt),
      labs: LAB_STYLES,
      moveSets: MOVE_SETS,
      moods: MOODS,
      libraryCount: rt.rig.idle.RIG_LIBRARY.length,
      appShots: (await loadAppShots().catch(() => [])).length,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/generate/moves", busyGuard, (req, res) =>
  renderScene(req, res, "moves", async ({ W, H, seed, rng, tempo, texts }) => {
    const b = req.body ?? {};
    const set: MoveSet = (MOVE_SETS as string[]).includes(b.set) ? b.set : "dances";
    const scene = await buildMovesScene({
      W, H, fps: FPS, seed, rng, tempo, monster: monsterKey(b.monster), lab: labOf(b.lab), set,
      count: intIn(b.count, 2, 10, set === "rides" ? 4 : 5), ...texts,
    });
    return { scene, tag: `${scene.describe.split(" ")[0]}-${set.replace(":", "-")}` };
  }));

router.post("/api/generate/battle", busyGuard, (req, res) =>
  renderScene(req, res, "battle", async ({ W, H, seed, rng, tempo, texts }) => {
    const b = req.body ?? {};
    const scene = await buildBattleScene({
      W, H, fps: FPS, seed, rng, tempo, left: monsterKey(b.left), right: monsterKey(b.right), lab: labOf(b.lab),
      turns: intIn(b.turns, 3, 8, 5), ...texts,
    });
    return { scene, tag: scene.describe.split(" (")[0].replace(" vs ", "-vs-") };
  }));

router.post("/api/generate/squad", busyGuard, (req, res) =>
  renderScene(req, res, "squad", async ({ W, H, seed, rng, tempo, texts }) => {
    const b = req.body ?? {};
    const monsters = Array.isArray(b.monsters) ? b.monsters.filter((m: unknown) => typeof m === "string").slice(0, 10) : undefined;
    const scene = await buildSquadScene({
      W, H, fps: FPS, seed, rng, tempo, monsters, count: intIn(b.count, 3, 10, 10), lab: labOf(b.lab), ...texts,
    });
    return { scene, tag: `${monsters?.length || intIn(b.count, 3, 10, 10)}` };
  }));

router.post("/api/generate/limbs", busyGuard, (req, res) =>
  renderScene(req, res, "limblab", async ({ W, H, seed, rng, tempo, texts }) => {
    const b = req.body ?? {};
    const scene = await buildLimbScene({
      W, H, fps: FPS, seed, rng, tempo, monster: monsterKey(b.monster), lab: labOf(b.lab), swaps: intIn(b.swaps, 1, 4, 4), ...texts,
    });
    return { scene, tag: scene.describe.split(" ")[0] };
  }));

router.post("/api/generate/d20", busyGuard, (req, res) =>
  renderScene(req, res, "d20", async ({ W, H, seed, rng, tempo, texts }) => {
    const { skin = "random", face = "random", assistant = true, monster } = (req.body ?? {}) as { skin?: string; face?: number | string; assistant?: boolean; monster?: string };
    const mode: LabStyle | "triple" = skin === "triple" ? "triple" : labOf(skin) ?? pick(LAB_STYLES, rng);
    const fixedFace = Number(face);
    const valid = Number.isInteger(fixedFace) && fixedFace >= 1 && fixedFace <= 20;
    const faces = mode === "triple" ? tripleFaces(rng, valid ? fixedFace : 20) : [valid ? fixedFace : pickDramaticFace(rng)];
    const scene = await buildD20Scene({
      W, H, fps: FPS, mode, faces, seed, tempo, monster: monsterKey(monster),
      headline: texts.headline || "ROLL ZE D20", subtext: texts.subtext, assistant: assistant !== false, cta: texts.cta,
    });
    // A nat 20 posts a bounty on a habit: the outro shows it on Home. A nat 1's mimic gets loose in the real app too.
    return { scene, tag: `${mode}-${faces.join("-")}`, bounty: scene.outcome.bounty, outroKind: scene.outcome.mimic ? "mimic" : undefined };
  }));

/** One die lands on `hero` (a nat 20 by default); the other two get distinct random faces. */
function tripleFaces(rng: () => number, hero: number): number[] {
  const others = shuffle(Array.from({ length: 20 }, (_, i) => i + 1).filter(n => n !== hero), rng).slice(0, 2);
  const slot = Math.floor(rng() * 3);
  const out = [...others];
  out.splice(slot, 0, hero);
  return out;
}

export default router;
