// ----------------------------------------------------------------
// The video types, all drawn on canvas with the app's own monster rigs
// (rig/appRig.ts runs habitBeast's drawRig in Node):
//   🕺 Move Library — one monster runs through the 48-move library
//   ⚔️ Battle Tape  — a scripted fight in the 6.2 battle replay style
//   👯 Squad Dance  — the whole roster dances as a crew
//   🧬 Limb Lab     — zaps swap in arms, legs and eyes from other species
//   🎲 D20 Roll     — the Home D20 in a lab skin; the monster reacts
// plus GET /api/rig-roster for the wizard's pickers.
// ----------------------------------------------------------------
import { Router, Request, Response } from "express";
import * as path from "path";
import { OUTPUT_DIR } from "../config";
import { DEFAULT_CTA } from "../constants";
import { busyGuard } from "../utils/busyGuard";
import { mulberry32, pick, shuffle } from "../utils/rng";
import { LAB_STYLES, LabStyle } from "../d20/render";
import { pickDramaticFace } from "../d20/encounters";
import { loadAppRig } from "../rig/appRig";
import { rigRoster, MOODS } from "../rig/outfits";
import { buildD20Scene } from "../showcase/d20Scene";
import { buildMovesScene, MOVE_SETS, MoveSet } from "../showcase/movesScene";
import { buildBattleScene } from "../showcase/battleScene";
import { buildSquadScene } from "../showcase/squadScene";
import { buildLimbScene } from "../showcase/limbScene";
import { encodeSegments, Segment } from "../showcase/encode";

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
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "x";

/** Shared request plumbing: dims, seed, texts in; scene built, encoded to Generated/, {file, seed} out. */
async function renderScene(
  req: Request, res: Response, kind: string,
  build: (ctx: { W: number; H: number; seed: number; rng: () => number; texts: { headline: string; subtext: string; cta: string } }) =>
    Promise<{ scene: Segment & { describe: string }; tag: string }>,
): Promise<void> {
  const body = (req.body ?? {}) as { aspectRatio?: string; seed?: number; texts?: Texts };
  const [W, H] = showcaseDims(body.aspectRatio);
  const seed = typeof body.seed === "number" ? body.seed : Date.now() % 2147483647;
  const rng = mulberry32(seed);
  const t = body.texts ?? {};
  const texts = { headline: clean(t.headline), subtext: clean(t.subtext), cta: clean(t.cta) || DEFAULT_CTA };
  try {
    const t0 = Date.now();
    const { scene, tag } = await build({ W, H, seed, rng, texts });
    console.log(`🎬 ${kind}: ${scene.describe} — ${scene.frames} frames`);
    const outputName = `habitbeast_${kind}_${slug(tag)}_${Date.now()}.mp4`;
    await encodeSegments(path.join(OUTPUT_DIR, outputName), W, H, FPS, [scene]);
    console.log(`✅ Saved: ${outputName} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    res.json({ success: true, file: outputName, seed, describe: scene.describe });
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
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/generate/moves", busyGuard, (req, res) =>
  renderScene(req, res, "moves", async ({ W, H, seed, rng, texts }) => {
    const b = req.body ?? {};
    const set: MoveSet = (MOVE_SETS as string[]).includes(b.set) ? b.set : "dances";
    const scene = await buildMovesScene({
      W, H, fps: FPS, seed, rng, monster: monsterKey(b.monster), lab: labOf(b.lab), set,
      count: intIn(b.count, 2, 10, set === "rides" ? 4 : 5), ...texts,
    });
    return { scene, tag: `${scene.describe.split(" ")[0]}-${set.replace(":", "-")}` };
  }));

router.post("/api/generate/battle", busyGuard, (req, res) =>
  renderScene(req, res, "battle", async ({ W, H, seed, rng, texts }) => {
    const b = req.body ?? {};
    const scene = await buildBattleScene({
      W, H, fps: FPS, seed, rng, left: monsterKey(b.left), right: monsterKey(b.right), lab: labOf(b.lab),
      turns: intIn(b.turns, 3, 8, 5), ...texts,
    });
    return { scene, tag: scene.describe.split(" (")[0].replace(" vs ", "-vs-") };
  }));

router.post("/api/generate/squad", busyGuard, (req, res) =>
  renderScene(req, res, "squad", async ({ W, H, seed, rng, texts }) => {
    const b = req.body ?? {};
    const monsters = Array.isArray(b.monsters) ? b.monsters.filter((m: unknown) => typeof m === "string").slice(0, 10) : undefined;
    const scene = await buildSquadScene({
      W, H, fps: FPS, seed, rng, monsters, count: intIn(b.count, 3, 10, 10), lab: labOf(b.lab),
      dance: typeof b.dance === "string" ? b.dance : undefined, ...texts,
    });
    return { scene, tag: `${monsters?.length || intIn(b.count, 3, 10, 10)}` };
  }));

router.post("/api/generate/limbs", busyGuard, (req, res) =>
  renderScene(req, res, "limblab", async ({ W, H, seed, rng, texts }) => {
    const b = req.body ?? {};
    const scene = await buildLimbScene({
      W, H, fps: FPS, seed, rng, monster: monsterKey(b.monster), lab: labOf(b.lab), swaps: intIn(b.swaps, 1, 4, 4), ...texts,
    });
    return { scene, tag: scene.describe.split(" ")[0] };
  }));

router.post("/api/generate/d20", busyGuard, (req, res) =>
  renderScene(req, res, "d20", async ({ W, H, seed, rng, texts }) => {
    const { skin = "random", face = "random", assistant = true, monster } = (req.body ?? {}) as { skin?: string; face?: number | string; assistant?: boolean; monster?: string };
    const mode: LabStyle | "triple" = skin === "triple" ? "triple" : labOf(skin) ?? pick(LAB_STYLES, rng);
    const fixedFace = Number(face);
    const valid = Number.isInteger(fixedFace) && fixedFace >= 1 && fixedFace <= 20;
    const faces = mode === "triple" ? tripleFaces(rng, valid ? fixedFace : 20) : [valid ? fixedFace : pickDramaticFace(rng)];
    const scene = await buildD20Scene({
      W, H, fps: FPS, mode, faces, seed, monster: monsterKey(monster),
      headline: texts.headline || "ROLL ZE D20", subtext: texts.subtext, assistant: assistant !== false, cta: texts.cta,
    });
    return { scene, tag: `${mode}-${faces.join("-")}` };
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
