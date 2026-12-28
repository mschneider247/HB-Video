// Review flow for finished renders: Generated/ → GoodToGo/ (approve) or deleted (reject).
// A render is an episode's .mp4, or a Lab Report's folder (images, carousel.pdf, posts.md, maybe video.mp4).
import { Router } from "express";
import * as path from "path";
import * as fs from "fs";
import { OUTPUT_DIR, GOOD_TO_GO_DIR } from "../config";

const router = Router();

/** A Lab Report render's folder name (newsletter/output.ts). */
const isReportFolder = (name: string) => /^labreport_[\w-]+$/.test(name);

router.get("/api/goodtogo", (_req, res) => {
  const files = fs.existsSync(GOOD_TO_GO_DIR)
    ? fs.readdirSync(GOOD_TO_GO_DIR).filter(f => /\.mp4$/i.test(f) || isReportFolder(f)).sort().reverse()
    : [];
  res.json({ files });
});

/** A bare .mp4 or Lab Report folder name in Generated/ (no paths), or null. */
function renderName(file: unknown): string | null {
  if (typeof file !== "string") return null;
  const name = path.basename(file);
  return name === file && (/\.mp4$/i.test(name) || isReportFolder(name)) ? name : null;
}

router.post("/api/approve", (req, res) => {
  const file = renderName(req.body?.file);
  if (!file) { res.status(400).json({ error: "No file specified." }); return; }
  const src = path.join(OUTPUT_DIR, file);
  if (!fs.existsSync(src)) { res.status(404).json({ error: "File not found: " + src }); return; }
  try {
    const dest = path.join(GOOD_TO_GO_DIR, file);
    fs.mkdirSync(GOOD_TO_GO_DIR, { recursive: true });
    fs.rmSync(dest, { recursive: true, force: true });
    fs.cpSync(src, dest, { recursive: true });
    fs.rmSync(src, { recursive: true, force: true });
    console.log(`✅ Approved: ${file} → GoodToGo/`);
    res.json({ success: true, file });
  } catch (err: any) {
    console.error("❌ Approve failed:", err.message);
    res.status(500).json({ error: "Failed to move file: " + err.message });
  }
});

router.post("/api/reject", (req, res) => {
  const file = renderName(req.body?.file);
  if (!file) { res.status(400).json({ error: "No file specified." }); return; }
  try {
    fs.rmSync(path.join(OUTPUT_DIR, file), { recursive: true, force: true });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to delete: " + err.message });
    return;
  }
  console.log(`🗑️  Rejected: ${file}`);
  res.json({ success: true });
});

export default router;
