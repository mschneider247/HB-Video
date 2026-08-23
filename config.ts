import * as path from "path";

export const PORT            = 3000;
export const MONSTERS_DIR    = path.join(__dirname, "..", "habitBeast", "public");
// Staging area for freshly rendered, not-yet-approved output. Was __dirname
// (the repo root) — moved to its own subfolder so generated MP4s stop
// landing next to source files as more endpoints write here.
export const OUTPUT_DIR      = path.join(__dirname, "Generated");
export const GOOD_TO_GO_DIR  = path.join(__dirname, "GoodToGo");
export const SCREENSHOTS_DIR = path.join(__dirname, "Screenshots");
export const COMPOSED_DIR    = path.join(__dirname, "Composed");
export const CLIPS_DIR       = path.join(__dirname, "Clips");
