// ----------------------------------------------------------------
// 📰 The Lab Report (newsletter/): monthly issues for Discord, LinkedIn
// and Medium, presented by the lab assistant: images + posts, and the
// video if asked for.
//
//   GET  /api/reports                 → { issues: [{ id, number, title, monthLabel, season, range, pages, slots, … }] }
//   POST /api/generate/report/:id     { aspectRatio?: "1:1" | "16:9", seed?, video?: boolean, cast?: { intro, closer } }
//                                     → { folder, images: [{ file, caption, type, page }], pdf, video, posts: { discord, linkedin, medium },
//                                         seed, describe, cast }   (files are relative to the folder)
//
// Every render is one folder in Generated/ (newsletter/output.ts); Approve /
// Discard (routes/assets.ts) move or delete it.
// ----------------------------------------------------------------
import { Router } from "express";
import { busyGuard } from "../utils/busyGuard";
import { CastChoice } from "../showcase/episodes";
import { reloadPeople } from "../showcase/people";
import { loadIssues, loadIssue } from "../newsletter/issue";
import { reportSummary, resolveReportCast } from "../newsletter/build";
import { makeIssue } from "../newsletter/output";

const router = Router();
const FPS = 30;

/** Square suits all three places (and LinkedIn's carousel); landscape reads as a wide header on Medium. */
function reportDims(aspectRatio: unknown): [number, number] {
  return aspectRatio === "16:9" ? [1920, 1080] : [1080, 1080];
}

router.get("/api/reports", (_req, res) => {
  try {
    reloadPeople();
    res.json({ issues: loadIssues().map(reportSummary) });
  } catch (err: any) {
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

router.post("/api/generate/report/:id", busyGuard, async (req, res) => {
  const id = String(req.params.id);
  try {
    loadIssue(id);
  } catch (err: any) {
    res.status(404).json({ error: err?.message ?? String(err) });
    return;
  }
  const body = (req.body ?? {}) as { aspectRatio?: string; seed?: number; video?: boolean; cast?: CastChoice };
  const [W, H] = reportDims(body.aspectRatio);
  const seed = typeof body.seed === "number" ? body.seed : Date.now() % 2147483647;
  const video = body.video === true;
  const choice: CastChoice = {};
  for (const [k, v] of Object.entries(body.cast ?? {})) if (typeof v === "string") choice[k] = v;
  if (video) {
    try {
      resolveReportCast(id, seed, choice);
    } catch (err: any) {
      res.status(400).json({ error: err?.message ?? String(err) });
      return;
    }
  }
  try {
    const t0 = Date.now();
    const out = await makeIssue(id, { W, H, fps: FPS, seed }, choice, { video });
    console.log(`📰 Lab Report ${id} (${W}×${H}, seed ${seed}${video ? ", + video" : ""}): ${out.images.length} images → ${out.folder}/ (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    res.json({
      success: true, folder: out.folder, images: out.images, pdf: out.pdf, video: out.video, posts: out.posts,
      seed, describe: out.describe, cast: video ? out.cast : null,
    });
  } catch (err: any) {
    console.error(`❌ Lab Report ${id} error:`, err?.stack ?? err?.message ?? err);
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

export default router;
