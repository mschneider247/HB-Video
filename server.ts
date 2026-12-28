import express from "express";
import * as path from "path";
import * as fs from "fs";
import dotenv from "dotenv";
import { PORT, MONSTERS_DIR, OUTPUT_DIR, GOOD_TO_GO_DIR, SCREENSHOTS_DIR, COMPOSED_DIR, CLIPS_DIR, RECORDINGS_DIR } from "./config";
import "./utils/ffmpeg"; // initialises ffmpeg path on import
import assetsRouter   from "./routes/assets";
import showcaseRouter from "./routes/showcase";
import newsletterRouter from "./routes/newsletter";

dotenv.config();

const app = express();
app.use(express.json({ limit: "50mb" }));

// Ensure output directories exist
for (const dir of [OUTPUT_DIR, GOOD_TO_GO_DIR, SCREENSHOTS_DIR, COMPOSED_DIR, CLIPS_DIR, RECORDINGS_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// Static asset serving
app.use(express.static(path.join(__dirname, "public"))); // index.html, style.css, api.js, app.js
app.use("/assets",      express.static(MONSTERS_DIR));
app.use("/videos",      express.static(OUTPUT_DIR, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith(".mp4")) res.setHeader("Content-Type", "video/mp4");
  },
}));
app.use("/goodtogo",    express.static(GOOD_TO_GO_DIR, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith(".mp4")) res.setHeader("Content-Type", "video/mp4");
  },
}));
app.use("/screenshots", express.static(SCREENSHOTS_DIR));
app.use("/composed",    express.static(COMPOSED_DIR));
app.use("/clips",       express.static(CLIPS_DIR, {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith(".mp4")) res.setHeader("Content-Type", "video/mp4");
  },
}));

// API routes
app.use(assetsRouter);   // GoodToGo listing, approve / reject
app.use(showcaseRouter);   // the shorts: four story episodes (routes/showcase.ts)
app.use(newsletterRouter); // the Lab Report: monthly issues (routes/newsletter.ts)

// Express 5 hands a failed listen to the callback: say so instead of claiming to run (and exiting quietly).
app.listen(PORT, (err?: Error) => {
  if (err) {
    console.error(`❌ Can't start on port ${PORT}: ${err.message}. Is another HB-Video server still running?`);
    process.exit(1);
  }
  console.log(`HB-Video running at http://localhost:${PORT}`);
});
