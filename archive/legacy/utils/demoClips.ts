// ----------------------------------------------------------------
// The app's release demo footage: the gameplay clips cut for each store pass
// (habitBeast/store-assets/<version>/video/web/clip-*.mp4 — the same raw
// recordings behind the website's DigDemo cut and the App Store preview).
//
// Always reads the NEWEST version folder that has clips, so the next release's
// store pass (6.1.0, ...) flows into HB-Video with no changes here. Clips this
// table doesn't know yet still list — just with no default caption.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { probeVideoDuration } from "./ffmpeg";
import type { AssistantPlacement } from "./labAssistant";

export const STORE_ASSETS_DIR = path.join(__dirname, "..", "..", "habitBeast", "store-assets");

export interface DemoClipMeta extends AssistantPlacement {
  title: string;
  /** Lab assistant bubble — the store screenshot line for the same moment. */
  caption: string;
  /** Display order in the picker / default reel order. */
  order: number;
  /** In the default reel selection. */
  featured?: boolean;
}

// Captions and placements follow the approved 6.0.0 store art
// (store-assets/6.0.0/tools/shots.json + store-listing-copy.md): same line,
// same side of the screen, so videos and screenshots read as one set.
export const DEMO_CLIP_META: Record<string, DemoClipMeta> = {
  "clip-habit-combo":     { order: 1, featured: true, title: "Habit combo",       caption: "Habits feed ze beast, dahling.",  side: "left",  feetY: 0.93 },
  "clip-d20":             { order: 2, featured: true, title: "D20 encounter",     caption: "Roll ze D20. Pray, dahling.",     side: "right", feetY: 0.62 },
  "clip-boss-fight":      { order: 3, featured: true, title: "Dig boss fight",    caption: "Ze Buried Six are hungry.",       side: "right", feetY: 0.96 },
  "clip-termite-fight":   { order: 4,                 title: "Storm Shield",      caption: "Save ze habit, win ze shield.",   side: "left",  feetY: 0.96 },
  "clip-escape-levelup":  { order: 5, featured: true, title: "Escape + level up", caption: "Climb out. Keep ze loot.",        side: "right", feetY: 0.92 },
  "clip-closet":          { order: 6,                 title: "Closet",            caption: "Every stitch drawn by hand.",     side: "left",  feetY: 0.985 },
  "clip-voice-timer":     { order: 7,                 title: "Voice timer",       caption: "Just tell ze timer, dahling.",    side: "right", feetY: 0.42 },
};

export interface DemoClip extends DemoClipMeta {
  id: string;
  file: string;
  absPath: string;
  duration: number;
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** Newest store-assets/<x.y.z>/video/web folder holding clip-*.mp4, or null. */
export function findDemoDir(): { version: string; dir: string } | null {
  if (!fs.existsSync(STORE_ASSETS_DIR)) return null;
  const versions = fs.readdirSync(STORE_ASSETS_DIR)
    .filter(v => SEMVER.test(v))
    .sort((a, b) => {
      const pa = a.match(SEMVER)!.slice(1).map(Number), pb = b.match(SEMVER)!.slice(1).map(Number);
      return pb[0] - pa[0] || pb[1] - pa[1] || pb[2] - pa[2];
    });
  for (const version of versions) {
    const dir = path.join(STORE_ASSETS_DIR, version, "video", "web");
    if (fs.existsSync(dir) && fs.readdirSync(dir).some(f => /^clip-.*\.mp4$/i.test(f))) return { version, dir };
  }
  return null;
}

const durationCache = new Map<string, number>();

export function listDemoClips(): { version: string | null; clips: DemoClip[] } {
  const found = findDemoDir();
  if (!found) return { version: null, clips: [] };
  const clips = fs.readdirSync(found.dir)
    .filter(f => /^clip-.*\.mp4$/i.test(f))
    .map((file): DemoClip => {
      const id = file.replace(/\.mp4$/i, "");
      const absPath = path.join(found.dir, file);
      const key = `${absPath}|${fs.statSync(absPath).mtimeMs}`;
      let duration = durationCache.get(key);
      if (duration === undefined) { duration = probeVideoDuration(absPath); durationCache.set(key, duration); }
      const meta = DEMO_CLIP_META[id] ?? {
        order: 99, side: "left" as const, caption: "",
        title: id.replace(/^clip-/, "").replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase()),
      };
      return { ...meta, id, file, absPath, duration };
    })
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return { version: found.version, clips };
}
