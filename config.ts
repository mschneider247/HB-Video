import * as path from "path";

export const PORT            = 3000;
/** The HabitBeast app repo (sibling folder). The 6.2 rig videos run its source directly (rig/appRig.ts). */
export const APP_DIR         = path.join(__dirname, "..", "habitBeast");
export const MONSTERS_DIR    = path.join(APP_DIR, "public");
/** Real people talking about / doing habits for HabitBeast (phone footage, kept out of the repo).
 *  People/people.json picks the bites the videos use from it. */
export const PEOPLE_FOOTAGE_DIR = process.env.HB_PEOPLE_DIR || path.join(__dirname, "..", "videoHabitBeast");
// Staging area for freshly rendered, not-yet-approved output. Was __dirname
// (the repo root) — moved to its own subfolder so generated MP4s stop
// landing next to source files as more endpoints write here.
export const OUTPUT_DIR      = path.join(__dirname, "Generated");
export const GOOD_TO_GO_DIR  = path.join(__dirname, "GoodToGo");
export const SCREENSHOTS_DIR = path.join(__dirname, "Screenshots");
export const COMPOSED_DIR    = path.join(__dirname, "Composed");
export const CLIPS_DIR       = path.join(__dirname, "Clips");
// Raw, not-yet-processed emulator captures — scenes land here first; once
// SFX-muxed and (where relevant) speed-adjusted, the finished clip is copied
// into CLIPS_DIR so it's usable by the existing App Walkthrough type as-is.
export const RECORDINGS_DIR  = path.join(__dirname, "Recordings");
