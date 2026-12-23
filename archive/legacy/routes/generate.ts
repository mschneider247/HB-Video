// ----------------------------------------------------------------
// The four "quick start" video-type endpoints the new wizard drives.
// Fast Montage isn't here — routes/tempo.ts's existing /api/tempo-reel is
// already a "few knobs, fully auto-random" endpoint and needed no new route.
// ----------------------------------------------------------------
import { Router } from "express";
import * as path from "path";
import * as fs from "fs";
import { execSync } from "child_process";
import { OUTPUT_DIR, SCREENSHOTS_DIR, CLIPS_DIR } from "../config";
import { DEFAULT_CTA } from "../constants";
import { mulberry32, pick, shuffle } from "../utils/rng";
import { loadAssetPools, pickRandomModel } from "../utils/autoModel";
import { busyGuard } from "../utils/busyGuard";
import { aspectRatioDims } from "../utils/composite";
import {
  FFMPEG_PATH, probeVideoDimensions, probeVideoDuration,
  ZoomStyle, createScreenshotClip,
  ClipFilter, FILTER_VF, applyClipFilter,
  TransitionKind, concatClipsWithTransitions,
} from "../utils/ffmpeg";
import { burnTextOverlay, OverlayTexts } from "../utils/textOverlay";
import { renderGestureClip, renderBradyBunch, GridCell, GestureKind } from "../blink";

const router = Router();

// Every generated video ends on a CTA by default so it's never accidentally
// missing — the wizard's CTA field can still override or blank it.
function withDefaultCta(texts: OverlayTexts): OverlayTexts {
  return { ...texts, cta: texts.cta?.trim() || DEFAULT_CTA };
}

const ASPECTS = new Set(["9:16", "1:1", "16:9"]);
function dimsFor(aspectRatio: string): [number, number] {
  return aspectRatio === "1:1" ? [1080, 1080] : aspectRatioDims(aspectRatio);
}

// ----------------------------------------------------------------
// Character Spotlight
// ----------------------------------------------------------------
// Every spotlight now chains all five animation beats — wave, fart, scratch,
// eye-roll, wink — back to back in a random order, each at half its normal
// length (see GestureKind / gestureChain in blink.ts) so all of them fit
// comfortably in one clip instead of picking just one.
const ALL_GESTURE_KINDS: GestureKind[] = ["wave", "fart", "scratch", "eyeRoll", "wink"];

router.post("/api/generate/spotlight", busyGuard, async (req, res) => {
  const {
    texts = {},
    aspectRatio = "9:16",
    seed: seedIn,
  } = req.body as { texts?: OverlayTexts; aspectRatio?: string; seed?: number };

  const safeAspect = ASPECTS.has(aspectRatio) ? aspectRatio : "9:16";
  const [w, h] = dimsFor(safeAspect);
  const seed = typeof seedIn === "number" ? seedIn : Date.now();
  const rng = mulberry32(seed);

  const pools = loadAssetPools();
  if (pools.validMonsters.length === 0) {
    res.status(500).json({ error: "No monsters found." });
    return;
  }
  const model = pickRandomModel(pools, rng);
  const gestureChain = shuffle(ALL_GESTURE_KINDS, rng);

  const ts = Date.now();
  const rawPath = path.join(OUTPUT_DIR, `_raw_spotlight_${ts}.mp4`);
  const outputName = `habitbeast_spotlight_${model.monster}_${ts}.mp4`;
  const outputPath = path.join(OUTPUT_DIR, outputName);

  console.log(`\n✨ Rendering Character Spotlight`);
  console.log(`   monster=${model.monster} mood=${model.mood} chain=[${gestureChain.join(",")}] seed=${seed}`);

  try {
    await renderGestureClip({
      monster: model.monster, mood: model.mood, bgColor: model.bgColor, backgroundImage: model.backgroundImage,
      clothing: model.clothing, bottom: model.bottom, base: model.base, mainHand: model.mainHand, cape: model.cape, wig: model.wig, mustache: model.mustache, armsFrom: model.armsFrom, eyesFrom: model.eyesFrom,
      seed, gestureChain,
      width: w, height: h, outputPath: rawPath,
    });

    await burnTextOverlay(rawPath, outputPath, withDefaultCta(texts), w, h, rng);
    if (rawPath !== outputPath) { try { fs.unlinkSync(rawPath); } catch { /* ignore */ } }

    console.log(`✅ Saved: ${outputPath}`);
    res.json({ success: true, file: outputName, seed });
  } catch (err: any) {
    console.error("❌ spotlight error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------
// Squad Grid
// ----------------------------------------------------------------
// Each cell renders its behavior beat independently (its own pre-rendered
// frame cache), so there's no technical reason two cells can't fire the same
// gesture at once. We lean into that: wave/scratch/fart each get their own
// "burst" — 2-3 cells assigned the same behavior at the same behaviorAt — so
// every gesture reads as a little group moment instead of one lonely monster.
// Bursts are staggered like the hand-authored DEFAULT_GRID (blink.ts), and
// any leftover cells occasionally get a solo eyeRoll.
//
// behaviorAt is seconds relative to the main loop's start — negative values
// reach back into the intro wait (blink.ts's center-slide sequence, ~7s with
// its default timing) so the first burst or two can already be playing while
// the grid is still filling in, instead of everything staying blink-only
// until the loop begins. blink.ts clamps each cell's fire time to no earlier
// than when it personally settles into the grid, so nothing is wasted if a
// burst lands on a cell that hasn't been seated yet.
function assignGridBehaviors(rng: () => number, loopSec: number): Array<Pick<GridCell, "behavior" | "behaviorAt">> {
  const out: Array<Pick<GridCell, "behavior" | "behaviorAt">> = Array.from({ length: 8 }, () => ({}));
  const indices = shuffle([0, 1, 2, 3, 4, 5, 6, 7], rng);
  const burstTypes = shuffle(["wave", "scratch", "fart"] as const, rng);
  const introLeadSec = 5.0;
  const windowStart = -introLeadSec;
  const windowEnd = loopSec - 1.5;
  const spacing = (windowEnd - windowStart) / burstTypes.length;

  let cursor = 0;
  for (let i = 0; i < burstTypes.length; i++) {
    const behavior = burstTypes[i];
    const groupSize = Math.min(2 + Math.floor(rng() * 2), indices.length - cursor); // 2-3 cells fire together
    const at = windowStart + i * spacing;
    for (let g = 0; g < groupSize; g++) {
      out[indices[cursor]] = { behavior, behaviorAt: at };
      cursor++;
    }
  }
  // Leftover cells occasionally get a solo eyeRoll, spread across the loop.
  while (cursor < indices.length && rng() < 0.5) {
    out[indices[cursor]] = { behavior: "eyeRoll", behaviorAt: 1.0 + rng() * (loopSec - 2.5) };
    cursor++;
  }
  return out;
}

router.post("/api/generate/grid", busyGuard, async (req, res) => {
  const {
    titleText = "HabitBeast",
    titleSubtext = "every habit makes a monster",
    seed: seedIn,
  } = req.body as { titleText?: string; titleSubtext?: string; seed?: number };

  const seed = typeof seedIn === "number" ? seedIn : Date.now();
  const rng = mulberry32(seed);
  const pools = loadAssetPools();
  if (pools.validMonsters.length === 0) {
    res.status(500).json({ error: "No monsters found." });
    return;
  }

  const loopSec = 10;
  const behaviors = assignGridBehaviors(rng, loopSec);

  // Squad Grid is meant to show off the roster, so each of the 8 cells gets
  // a distinct monster and — as much as the catalogue allows — distinct
  // clothing/accessories rather than the same hat or shoes reappearing.
  // remainingMonsters shrinks as cells are filled; usedItems is shared
  // across all 8 pickRandomModel calls so an item picked for cell 0 won't
  // be picked again for cell 5. Both fall back to reuse only once the pool
  // actually runs out (more monsters/cells than distinct art assets), so a
  // slot is never left empty just to avoid a repeat.
  let remainingMonsters = pools.validMonsters.slice();
  const usedItems = new Set<string>();
  const cells: GridCell[] = Array.from({ length: 8 }, (_, i) => {
    const monsterPool = remainingMonsters.length > 0 ? remainingMonsters : pools.validMonsters;
    const model = pickRandomModel(pools, rng, { monsterPool, usedItems });
    remainingMonsters = remainingMonsters.filter(m => m !== model.monster);
    return {
      monster: model.monster, mood: model.mood, bgColor: model.bgColor, backgroundImage: model.backgroundImage,
      clothing: model.clothing, bottom: model.bottom, base: model.base, mainHand: model.mainHand, cape: model.cape, wig: model.wig, mustache: model.mustache, armsFrom: model.armsFrom, eyesFrom: model.eyesFrom,
      ...behaviors[i],
    };
  });

  const ts = Date.now();
  const outputName = `habitbeast_grid_${ts}.mp4`;
  const outputPath = path.join(OUTPUT_DIR, outputName);

  console.log(`\n🎬 Rendering Squad Grid`);
  console.log(`   8 random monsters, seed=${seed}`);

  try {
    await renderBradyBunch({ cells, titleText, titleSubtext, loopSec, outputPath });
    console.log(`✅ Saved: ${outputPath}`);
    res.json({ success: true, file: outputName, seed });
  } catch (err: any) {
    console.error("❌ grid error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------------------------------------------
// App Walkthrough
// ----------------------------------------------------------------
interface WalkthroughMedia { type: "screenshot" | "clip"; file: string; }

const ZOOM_STYLES: ZoomStyle[] = ["punch", "pull-back", "burst", "drift", "ken-burns"];
const REAL_FILTERS = (Object.keys(FILTER_VF) as ClipFilter[]).filter(f => f !== "none");
const TRANSITIONS: TransitionKind[] = [
  "fade", "fadeblack", "wipeleft", "wiperight", "wipeup", "wipedown",
  "slideleft", "slideright", "slideup", "slidedown", "circleopen", "circleclose", "pixelize", "radial", "smoothleft",
];

router.post("/api/generate/walkthrough", busyGuard, async (req, res) => {
  const {
    media,
    texts = {},
    aspectRatio = "9:16",
    includeIntroBumper = true,
    includeOutroBumper = false,
    seed: seedIn,
  } = req.body as {
    media?: WalkthroughMedia[];
    texts?: OverlayTexts;
    aspectRatio?: string;
    includeIntroBumper?: boolean;
    includeOutroBumper?: boolean;
    seed?: number;
  };

  if (!Array.isArray(media) || media.length === 0) {
    res.status(400).json({ error: "App Walkthrough needs at least one screenshot or clip." });
    return;
  }
  if (!FFMPEG_PATH) {
    res.status(500).json({ error: "ffmpeg not found — cannot build a walkthrough." });
    return;
  }

  const safeAspect = ASPECTS.has(aspectRatio) ? aspectRatio : "9:16";
  const [vW, vH] = dimsFor(safeAspect);
  const seed = typeof seedIn === "number" ? seedIn : Date.now();
  const rng = mulberry32(seed);
  const pools = loadAssetPools();

  const ts = Date.now();
  const tempClips: string[] = [];
  const clipPaths: string[] = [];
  const clipDurations: number[] = [];

  try {
    if (includeIntroBumper && pools.validMonsters.length > 0) {
      const model = pickRandomModel(pools, rng);
      const introPath = path.join(OUTPUT_DIR, `_wt_intro_${ts}.mp4`);
      const introDur = 3;
      console.log(`👋 Walkthrough intro bumper: ${model.monster}`);
      await renderGestureClip({
        monster: model.monster, mood: model.mood, bgColor: model.bgColor, backgroundImage: model.backgroundImage,
        clothing: model.clothing, bottom: model.bottom, base: model.base, mainHand: model.mainHand, cape: model.cape, wig: model.wig, mustache: model.mustache, armsFrom: model.armsFrom, eyesFrom: model.eyesFrom,
        durationSec: introDur, gesture: "wave", width: vW, height: vH, outputPath: introPath,
      });
      tempClips.push(introPath);
      clipPaths.push(introPath);
      clipDurations.push(introDur);
    }

    // Media order is exactly what the caller sent — never randomized. A
    // walkthrough showing step 5 before step 1 reads as broken, not
    // fun-random. Only the per-clip zoom style / filter / transition do.
    for (let i = 0; i < media.length; i++) {
      const item = media[i];
      let producedPath: string;
      let producedDuration: number;

      if (item.type === "screenshot") {
        const src = path.join(SCREENSHOTS_DIR, item.file);
        if (!fs.existsSync(src)) throw new Error(`Screenshot not found: ${item.file}`);
        const clipPath = path.join(OUTPUT_DIR, `_wt_${ts}_${i}.mp4`);
        const style = pick(ZOOM_STYLES, rng);
        console.log(`🖼️  [${i + 1}/${media.length}] ${item.file} [${style}]`);
        producedDuration = 4;
        await createScreenshotClip(src, clipPath, vW, vH, producedDuration, style);
        tempClips.push(clipPath);
        producedPath = clipPath;
      } else if (item.type === "clip") {
        const src = path.join(CLIPS_DIR, item.file);
        if (!fs.existsSync(src)) throw new Error(`Clip not found: ${item.file}`);
        const dims = probeVideoDimensions(src);
        producedDuration = probeVideoDuration(src);
        if (dims.w !== vW || dims.h !== vH) {
          const normPath = path.join(OUTPUT_DIR, `_wt_${ts}_${i}_norm.mp4`);
          console.log(`🎞️  [${i + 1}/${media.length}] ${item.file} (resizing ${dims.w}×${dims.h} → ${vW}×${vH})`);
          const cmd = `"${FFMPEG_PATH}" -i "${src}" -vf "scale=${vW}:${vH}:force_original_aspect_ratio=decrease,pad=${vW}:${vH}:(ow-iw)/2:(oh-ih)/2:black,setsar=1" -c:v libx264 -crf 18 -pix_fmt yuv420p -r 30 -an "${normPath}" -y`;
          execSync(cmd, { stdio: ["ignore", "pipe", "pipe"] });
          tempClips.push(normPath);
          producedPath = normPath;
        } else {
          console.log(`🎞️  [${i + 1}/${media.length}] ${item.file}`);
          producedPath = src;
        }
      } else {
        throw new Error(`Unknown media type at index ${i}: ${(item as any).type}`);
      }

      // Screenshots are real game footage and must render exactly as
      // captured — no color filters. Only non-screenshot clips get the
      // occasional random filter, and even those stay unfiltered most of
      // the time (a filter on every single clip reads as noisy, not lively).
      if (item.type !== "screenshot" && rng() < 0.4) {
        const filter = pick(REAL_FILTERS, rng);
        const filteredPath = path.join(OUTPUT_DIR, `_wt_${ts}_${i}_fx.mp4`);
        await applyClipFilter(producedPath, filteredPath, filter);
        tempClips.push(filteredPath);
        producedPath = filteredPath;
      }

      clipPaths.push(producedPath);
      clipDurations.push(producedDuration);
    }

    if (includeOutroBumper && pools.validMonsters.length > 0) {
      const model = pickRandomModel(pools, rng);
      const outroPath = path.join(OUTPUT_DIR, `_wt_outro_${ts}.mp4`);
      const outroDur = 2.5;
      console.log(`👋 Walkthrough outro bumper: ${model.monster}`);
      await renderGestureClip({
        monster: model.monster, mood: model.mood, bgColor: model.bgColor, backgroundImage: model.backgroundImage,
        clothing: model.clothing, bottom: model.bottom, base: model.base, mainHand: model.mainHand, cape: model.cape, wig: model.wig, mustache: model.mustache, armsFrom: model.armsFrom, eyesFrom: model.eyesFrom,
        durationSec: outroDur, gesture: "none",
        forceEyeStateAt: 1.0, forceEyeState: "wink", forceEyeStateDur: 1.0,
        width: vW, height: vH, outputPath: outroPath,
      });
      tempClips.push(outroPath);
      clipPaths.push(outroPath);
      clipDurations.push(outroDur);
    }

    const rawPath = path.join(OUTPUT_DIR, `_wt_raw_${ts}.mp4`);
    if (clipPaths.length === 1) {
      fs.copyFileSync(clipPaths[0], rawPath);
    } else {
      // Mostly hard cuts with occasional transitions — crossfading every
      // single cut reads as amateurish rather than polished.
      const transitions: TransitionKind[] = clipPaths.slice(0, -1).map(() => rng() < 0.4 ? "cut" : pick(TRANSITIONS, rng));
      console.log(`✂️  Concatenating ${clipPaths.length} clips [${transitions.join(", ")}]`);
      await concatClipsWithTransitions(clipPaths, transitions, clipDurations, rawPath, 0.5);
    }
    tempClips.push(rawPath);

    const outputName = `habitbeast_walkthrough_${ts}.mp4`;
    const outputPath = path.join(OUTPUT_DIR, outputName);
    await burnTextOverlay(rawPath, outputPath, withDefaultCta(texts), vW, vH, rng);

    console.log(`✅ Saved: ${outputPath}`);
    res.json({ success: true, file: outputName, seed });
  } catch (err: any) {
    console.error("❌ walkthrough error:", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    for (const p of tempClips) { try { fs.unlinkSync(p); } catch { /* ignore */ } }
  }
});

export default router;
