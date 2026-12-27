// ----------------------------------------------------------------
// The episodes (showcase/episodes.ts): four short stories, each built from
// real people (People/), Iggs' real phone (AppShots/) and his rig on stage
// (rig/appRig.ts runs habitBeast's drawRig in Node), with voices and the
// app's own sounds mixed under them.
//
//   GET  /api/episodes              → [{ id, title, story, slots: [{ key, label, hint,
//                                       optional, initial, options: [bite…] }] }]
//   GET  /api/people/:id/thumb      → a 9:16 JPEG of the bite (for the cast picker)
//   POST /api/generate/episode/:id  { aspectRatio?, seed?, cast?: { slot: biteId | "auto" | "none" } }
//                                   → { file, seed, describe, cast: { slot: biteId | null } }
//
// The cast is the one choice: which real people play each slot. Speed,
// hero and phone footage are fixed per episode; the seed varies the small
// things and fills slots left on Auto.
// ----------------------------------------------------------------
import { Router } from "express";
import * as path from "path";
import { OUTPUT_DIR } from "../config";
import { busyGuard } from "../utils/busyGuard";
import { buildEpisode, castOptions, resolveCast, EPISODES, EpisodeId, CastChoice } from "../showcase/episodes";
import { encodeSegments } from "../showcase/encode";
import { loadPeople, reloadPeople } from "../showcase/people";

const router = Router();
const FPS = 30;

/** Full 1080p: these are social posts, and the rig art holds up at size. */
function showcaseDims(aspectRatio: unknown): [number, number] {
  if (aspectRatio === "1:1") return [1080, 1080];
  if (aspectRatio === "16:9") return [1920, 1080];
  return [1080, 1920];
}

router.get("/api/episodes", (_req, res) => {
  try {
    reloadPeople();                       // pick up edits to People/people.json without a restart
    res.json({ episodes: EPISODES.map(e => ({ ...e, slots: castOptions(e.id) })) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

router.get("/api/people/:id/thumb", async (req, res) => {
  const bite = loadPeople().find(b => b.id === req.params.id);
  if (!bite) { res.status(404).json({ error: `No bite "${req.params.id}".` }); return; }
  try {
    res.sendFile(await bite.thumbFile(), { dotfiles: "allow" });   // it lives under .cache/
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

router.post("/api/generate/episode/:id", busyGuard, async (req, res) => {
  const id = String(req.params.id) as EpisodeId;
  if (!EPISODES.some(e => e.id === id)) {
    res.status(404).json({ error: `No episode "${id}". Try: ${EPISODES.map(e => e.id).join(", ")}.` });
    return;
  }
  const body = (req.body ?? {}) as { aspectRatio?: string; seed?: number; cast?: CastChoice };
  const [W, H] = showcaseDims(body.aspectRatio);
  const seed = typeof body.seed === "number" ? body.seed : Date.now() % 2147483647;
  const choice: CastChoice = {};
  for (const [k, v] of Object.entries(body.cast ?? {})) if (typeof v === "string") choice[k] = v;
  try {
    resolveCast(id, seed, choice);        // a bad pick is the caller's mistake: say so before rendering
  } catch (err: any) {
    res.status(400).json({ error: err?.message ?? String(err) });
    return;
  }
  try {
    const t0 = Date.now();
    const ep = await buildEpisode(id, { W, H, fps: FPS, seed }, choice);
    const frames = ep.segments.reduce((n, s) => n + s.frames, 0);
    console.log(`🎬 ${id} (${W}×${H}, seed ${seed}): ${ep.describe} — ${frames} frames`);
    const outputName = `habitbeast_${id}_${Date.now()}.mp4`;
    await encodeSegments(path.join(OUTPUT_DIR, outputName), W, H, FPS, ep.segments);
    console.log(`✅ Saved: ${outputName} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    res.json({ success: true, file: outputName, seed, describe: ep.describe, cast: ep.cast });
  } catch (err: any) {
    console.error(`❌ ${id} error:`, err?.stack ?? err?.message ?? err);
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

export default router;
