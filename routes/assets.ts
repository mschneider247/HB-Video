// Review flow for finished renders: Generated/ → GoodToGo/ (approve) or deleted (reject).
import { Router } from "express";
import * as path from "path";
import * as fs from "fs";
import { OUTPUT_DIR, GOOD_TO_GO_DIR } from "../config";

const router = Router();

router.get("/api/goodtogo", (_req, res) => {
  const files = fs.existsSync(GOOD_TO_GO_DIR)
    ? fs.readdirSync(GOOD_TO_GO_DIR).filter(f => /\.mp4$/i.test(f)).sort().reverse()
    : [];
  res.json({ files });
});

/** A bare .mp4 file name (no folders), or null. */
function renderName(file: unknown): string | null {
  if (typeof file !== "string") return null;
  const name = path.basename(file);
  return name === file && /\.mp4$/i.test(name) ? name : null;
}

router.post("/api/approve", (req, res) => {
  const file = renderName(req.body?.file);
  if (!file) { res.status(400).json({ error: "No file specified." }); return; }
  const src  = path.join(OUTPUT_DIR, file);
  const dest = path.join(GOOD_TO_GO_DIR, file);
  if (!fs.existsSync(src)) { res.status(404).json({ error: "File not found: " + src }); return; }
  try {
    fs.copyFileSync(src, dest);
    fs.unlinkSync(src);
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
  const filePath = path.join(OUTPUT_DIR, file);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  console.log(`🗑️  Rejected: ${file}`);
  res.json({ success: true });
});

export default router;
