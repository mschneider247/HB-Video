// ----------------------------------------------------------------
// 📰 The Lab Report (newsletter/): monthly issues for Discord, LinkedIn
// and Medium, presented by the lab assistant.
//
//   GET  /api/reports                 → { issues: [{ id, number, title, monthLabel, season, range, slots, … }] }
//   POST /api/generate/report/:id     { aspectRatio?: "16:9" | "1:1", seed?, cast?: { intro, closer } }
//                                     → { file, post, cover, posts: { discord, linkedin, medium }, seed, describe, cast }
//
// Every render writes three files to Generated/ with one stem: the video,
// its companion posts (.md) and a cover still (.jpg). Approve / Discard
// (routes/assets.ts) move or delete all three together.
// ----------------------------------------------------------------
import { Router } from "express";
import * as fs from "fs";
import * as path from "path";
import { OUTPUT_DIR } from "../config";
import { busyGuard } from "../utils/busyGuard";
import { CastChoice } from "../showcase/episodes";
import { encodeSegments } from "../showcase/encode";
import { reloadPeople } from "../showcase/people";
import { loadIssues, loadIssue } from "../newsletter/issue";
import { buildReport, reportSummary, resolveReportCast } from "../newsletter/build";
import { issuePost, issuePosts } from "../newsletter/post";

const router = Router();
const FPS = 30;

/** Landscape for LinkedIn / Medium / Discord embeds; square for the LinkedIn feed. */
function reportDims(aspectRatio: unknown): [number, number] {
  return aspectRatio === "1:1" ? [1080, 1080] : [1920, 1080];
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
  const body = (req.body ?? {}) as { aspectRatio?: string; seed?: number; cast?: CastChoice };
  const [W, H] = reportDims(body.aspectRatio);
  const seed = typeof body.seed === "number" ? body.seed : Date.now() % 2147483647;
  const choice: CastChoice = {};
  for (const [k, v] of Object.entries(body.cast ?? {})) if (typeof v === "string") choice[k] = v;
  try {
    resolveReportCast(id, seed, choice);
  } catch (err: any) {
    res.status(400).json({ error: err?.message ?? String(err) });
    return;
  }
  try {
    const t0 = Date.now();
    const rep = await buildReport(id, { W, H, fps: FPS, seed }, choice);
    const frames = rep.segments.reduce((n, s) => n + s.frames, 0);
    console.log(`📰 Lab Report ${id} (${W}×${H}, seed ${seed}): ${rep.describe} — ${frames} frames`);
    const stem = `habitbeast_labreport_${id}_${W === H ? "1x1" : "16x9"}_${Date.now()}`;
    await encodeSegments(path.join(OUTPUT_DIR, `${stem}.mp4`), W, H, FPS, rep.segments);
    fs.writeFileSync(path.join(OUTPUT_DIR, `${stem}.md`), issuePost(rep.issue, rep.season));
    const posts = issuePosts(rep.issue, rep.season);
    await rep.writeCover(path.join(OUTPUT_DIR, `${stem}.jpg`));
    console.log(`✅ Saved: ${stem}.mp4 (+ .md, .jpg) (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    res.json({ success: true, file: `${stem}.mp4`, post: `${stem}.md`, cover: `${stem}.jpg`, posts, seed, describe: rep.describe, cast: rep.cast });
  } catch (err: any) {
    console.error(`❌ Lab Report ${id} error:`, err?.stack ?? err?.message ?? err);
    res.status(500).json({ error: err?.message ?? String(err) });
  }
});

export default router;
