// File upload — genuinely new capability, not a port of anything. The old
// frontend had no upload mechanism at all; screenshots were placed in
// Screenshots/ by hand via Explorer. Two dedicated endpoints (rather than one
// endpoint keyed by a "kind" field) sidestep a real multer gotcha: fileFilter/
// destination callbacks fire as soon as the file field streams in, before any
// form field sent AFTER it in the multipart body has been parsed — so a
// shared endpoint's routing would silently depend on field order.
import { Router } from "express";
import multer from "multer";
import * as path from "path";
import { SCREENSHOTS_DIR, CLIPS_DIR } from "../config";

const router = Router();

function makeUploader(dir: string, allowedMimes: Set<string>, defaultExt: string) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, dir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || defaultExt;
      const base = path.basename(file.originalname, path.extname(file.originalname))
        .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40) || "upload";
      cb(null, `${Date.now()}_${base}${ext}`);
    },
  });
  return multer({
    storage,
    limits: { fileSize: 200 * 1024 * 1024 }, // 200MB — generous for a "short clip"
    fileFilter: (_req, file, cb) => {
      if (allowedMimes.has(file.mimetype)) { cb(null, true); return; }
      cb(new Error(`Unexpected file type "${file.mimetype}".`));
    },
  });
}

const screenshotUpload = makeUploader(SCREENSHOTS_DIR, new Set(["image/png", "image/jpeg", "image/webp"]), ".png");
const clipUpload = makeUploader(CLIPS_DIR, new Set(["video/mp4", "video/quicktime", "video/webm"]), ".mp4");

router.post("/api/upload/screenshot", (req, res) => {
  screenshotUpload.single("file")(req, res, (err: any) => {
    if (err) { res.status(400).json({ error: err.message }); return; }
    if (!req.file) { res.status(400).json({ error: 'No file uploaded (expected multipart field "file").' }); return; }
    res.json({ success: true, file: req.file.filename });
  });
});

router.post("/api/upload/clip", (req, res) => {
  clipUpload.single("file")(req, res, (err: any) => {
    if (err) { res.status(400).json({ error: err.message }); return; }
    if (!req.file) { res.status(400).json({ error: 'No file uploaded (expected multipart field "file").' }); return; }
    res.json({ success: true, file: req.file.filename });
  });
});

export default router;
