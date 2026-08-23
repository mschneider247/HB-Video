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
import { mulberry32, pick } from "../utils/rng";
import { loadAssetPools, pickRandomModel, pickRandomGesture } from "../utils/autoModel";
import { busyGuard } from "../utils/busyGuard";
import { aspectRatioDims } from "../utils/composite";
import {
  FFMPEG_PATH, probeVideoDimensions, probeVideoDuration,
  ZoomStyle, createScreenshotClip,
  ClipFilter, FILTER_VF, applyClipFilter,
  TransitionKind, concatClipsWithTransitions,
} from "../utils/ffmpeg";
import { burnTextOverlay, OverlayTexts } from "../utils/textOverlay";
import { renderGestureClip, renderFartClip, renderBradyBunch, GridCell } from "../blink";

const router = Router();

const ASPECTS = new Set(["9:16", "1:1", "16:9"]);
function dimsFor(aspectRatio: string): [number, number] {
  return aspectRatio === "1:1" ? [1080, 1080] : aspectRatioDims(aspectRatio);
}

// ----------------------------------------------------------------
// Character Spotlight
// ----------------------------------------------------------------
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
  const gesture = pickRandomGesture(rng);
  // Wink is independent of gesture, but only rolled for "none" — layering it
  // onto an already-choreographed wave/scratch/fart risks a timing collision
  // for no real payoff.
  const wantsWink = gesture === "none" && rng() < 0.35;
  const durationSec = gesture === "scratch" ? 9 : 7;

  const ts = Date.now();
  const rawPath = path.join(OUTPUT_DIR, `_raw_spotlight_${ts}.mp4`);
  const outputName = `habitbeast_spotlight_${model.monster}_${gesture}_${ts}.mp4`;
  const outputPath = path.join(OUTPUT_DIR, outputName);

  console.log(`\n✨ Rendering Character Spotlight`);
  console.log(`   monster=${model.monster} mood=${model.mood} gesture=${gesture} seed=${seed}`);

  try {
    if (gesture === "fart") {
      await renderFartClip({
        monster: model.monster, bgColor: model.bgColor, backgroundImage: model.backgroundImage,
        clothing: model.clothing, bottom: model.bottom, cape: model.cape, wig: model.wig, mustache: model.mustache,
        preRollSec: 0.5, postRollSec: 0.5, width: w, height: h, outputPath: rawPath,
      });
    } else {
      await renderGestureClip({
        monster: model.monster, mood: model.mood, bgColor: model.bgColor, backgroundImage: model.backgroundImage,
        clothing: model.clothing, bottom: model.bottom, cape: model.cape, wig: model.wig, mustache: model.mustache,
        durationSec, seed, gesture,
        forceEyeStateAt: wantsWink ? durationSec * (0.3 + rng() * 0.4) : undefined,
        forceEyeState: wantsWink ? "wink" : undefined,
        forceEyeStateDur: wantsWink ? 1.0 : undefined,
        width: w, height: h, outputPath: rawPath,
      });
    }

    await burnTextOverlay(rawPath, outputPath, texts, w, h);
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
// The hand-authored DEFAULT_GRID (blink.ts) staggers behaviors on purpose —
// 5 of 8 cells, at most one fart, spread across the loop — so two loud
// beats never collide. Random per-cell rolls would lose that on their own,
// so this mirrors the same shape: 2-3 cells get a behavior, at most one fart.
function assignGridBehaviors(rng: () => number, loopSec: number): Array<Pick<GridCell, "behavior" | "behaviorAt">> {
  const out: Array<Pick<GridCell, "behavior" | "behaviorAt">> = Array.from({ length: 8 }, () => ({}));
  const indices = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const count = 2 + Math.floor(rng() * 2); // 2 or 3 animated cells
  const spacing = (loopSec - 2.5) / count;
  let usedFart = false;
  for (let i = 0; i < count; i++) {
    let behavior = pick(["eyeRoll", "wave", "scratch", "fart"] as const, rng);
    if (behavior === "fart") {
      if (usedFart) behavior = pick(["eyeRoll", "wave", "scratch"] as const, rng);
      else usedFart = true;
    }
    out[indices[i]] = { behavior, behaviorAt: 1.0 + i * spacing };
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

  const loopSec = 12;
  const behaviors = assignGridBehaviors(rng, loopSec);
  const cells: GridCell[] = Array.from({ length: 8 }, (_, i) => {
    const model = pickRandomModel(pools, rng);
    return {
      monster: model.monster, mood: model.mood, bgColor: model.bgColor,
      clothing: model.clothing, bottom: model.bottom, cape: model.cape, wig: model.wig, mustache: model.mustache,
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
        clothing: model.clothing, bottom: model.bottom, cape: model.cape, wig: model.wig, mustache: model.mustache,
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

      // Most clips stay unfiltered — a color filter on every single clip
      // reads as noisy rather than lively.
      if (rng() < 0.4) {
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
        clothing: model.clothing, bottom: model.bottom, cape: model.cape, wig: model.wig, mustache: model.mustache,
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
    await burnTextOverlay(rawPath, outputPath, texts, vW, vH);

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
