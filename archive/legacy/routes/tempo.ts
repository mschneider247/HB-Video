import { Router } from "express";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import { execSync } from "child_process";
import sharp from "sharp";
import { OUTPUT_DIR } from "../config";
import { composeFrame, EyeState } from "../blink";
import { aspectRatioDims } from "../utils/composite";
import { mulberry32, pick } from "../utils/rng";
import { loadAssetPools, pickRandomModel, RandomModel } from "../utils/autoModel";
import { busyGuard } from "../utils/busyGuard";
import { DEFAULT_CTA } from "../constants";

const router = Router();

// "wink" added alongside the other rare/expressive states — a rapid-cut
// montage is exactly where a one-frame wink reads as a fun beat rather than
// going unnoticed the way it would in a slow idle loop.
const EYE_STATES_VISUAL: EyeState[] = ["open", "openWide", "partial", "partialLeft", "partialRight", "wink"];

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

const TEXT_COLORS = ["#FFE566", "#FF6B6B", "#4ADE80", "#38BDF8", "#F472B6", "#FB923C", "#FFFFFF", "#E879F9"];

// Exponentially accelerating frame schedule — starts slow (~0.55s), ends fast.
// minInterval controls how frantic the end gets (tempoLevel 1-5 maps to 0.25-0.02s).
function generateTempoSchedule(totalSec: number, minInterval = 0.05): number[] {
  const maxInterval = 0.55;
  const durations: number[] = [];
  let t = 0;
  while (t < totalSec - 0.001) {
    const progress = t / totalSec;
    const interval = maxInterval * Math.pow(minInterval / maxInterval, Math.pow(progress, 1.5));
    const dur = Math.min(interval, totalSec - t);
    if (dur < 0.001) break;
    durations.push(dur);
    t += dur;
  }
  return durations;
}

// easeOutBack: overshoots then settles — punchy, energetic entry
function easeOutBack(t: number): number {
  const tc = Math.max(0, Math.min(1, t));
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(tc - 1, 3) + c1 * Math.pow(tc - 1, 2);
}

// easeIn: accelerates into exit — text snaps off screen
function easeIn(t: number): number {
  return Math.pow(Math.max(0, Math.min(1, t)), 3);
}

// 5 animation styles for text entries
// style 1: right → center → exits left (upper third)
// style 2: top → center → exits bottom (mid)
// style 3: bottom-left diagonal → lower third, STAYS (no exit — it's the CTA)
// style 4: left → center → exits right (upper third, mirror of 1)
// style 5: top-right diagonal → center → exits bottom
// Text is wrapped to fit within this fraction of the frame width, so long
// strings break onto new lines instead of running off the left/right edges.
const TEXT_MARGIN_FRAC = 0.86;

function wrapTextLines(text: string, fontSize: number, maxWidth: number): string[] {
  const charW = fontSize * 0.58;
  const maxChars = Math.max(1, Math.floor(maxWidth / charW));
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [text];
}

function getTextPos(
  text: string, style: number, localT: number,
  totalDur: number, W: number, H: number, fontSize: number,
): { x: number; y: number } {
  const estW = Math.min(text.length * fontSize * 0.58, W * TEXT_MARGIN_FRAC);
  const inDur  = 0.24;
  const outDur = 0.22;
  const holdEnd = totalDur - outDur;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));

  if (style === 1) {
    const cy = Math.round(H * 0.32);
    let cx: number;
    if (localT < inDur) {
      cx = W + estW - (W + estW - W / 2) * easeOutBack(clamp(localT / inDur));
    } else if (localT < holdEnd) {
      cx = W / 2;
    } else {
      cx = W / 2 - (W + estW) * easeIn(clamp((localT - holdEnd) / outDur));
    }
    return { x: Math.round(cx), y: cy };

  } else if (style === 2) {
    const cx = Math.round(W / 2);
    let cy: number;
    if (localT < inDur) {
      cy = -(fontSize + 10) + (H * 0.45 + fontSize + 10) * easeOutBack(clamp(localT / inDur));
    } else if (localT < holdEnd) {
      cy = H * 0.45;
    } else {
      cy = H * 0.45 + (H + fontSize + 10) * easeIn(clamp((localT - holdEnd) / outDur));
    }
    return { x: cx, y: Math.round(cy) };

  } else if (style === 3) {
    // Stays on screen — climax CTA
    const targetX = W / 2, targetY = H * 0.70;
    if (localT < inDur) {
      const p = easeOutBack(clamp(localT / inDur));
      return {
        x: Math.round(-estW + (targetX + estW) * p),
        y: Math.round(H + fontSize + 20 - (H + fontSize + 20 - targetY) * p),
      };
    }
    return { x: Math.round(targetX), y: Math.round(targetY) };

  } else if (style === 4) {
    // Mirror of style 1: enters from left, exits right
    const cy = Math.round(H * 0.32);
    let cx: number;
    if (localT < inDur) {
      cx = -(estW) + (W / 2 + estW) * easeOutBack(clamp(localT / inDur));
    } else if (localT < holdEnd) {
      cx = W / 2;
    } else {
      cx = W / 2 + (W + estW) * easeIn(clamp((localT - holdEnd) / outDur));
    }
    return { x: Math.round(cx), y: cy };

  } else {
    // Style 5: diagonal from top-right → center, exits bottom
    const targetX = W / 2, targetY = H * 0.42;
    let cx: number, cy: number;
    if (localT < inDur) {
      const p = easeOutBack(clamp(localT / inDur));
      cx = W + estW - (W + estW - targetX) * p;
      cy = -(fontSize + 10) + (targetY + fontSize + 10) * p;
    } else if (localT < holdEnd) {
      cx = targetX; cy = targetY;
    } else {
      const p = easeIn(clamp((localT - holdEnd) / outDur));
      cx = targetX; cy = targetY + (H + fontSize) * p;
    }
    return { x: Math.round(cx), y: Math.round(cy) };
  }
}

function makeSvgTextBuffer(
  text: string, style: number, localT: number, totalDur: number,
  W: number, H: number, fontSize: number, color: string, angle: number,
): Buffer {
  const { x, y } = getTextPos(text, style, localT, totalDur, W, H, fontSize);
  const strokeW = Math.max(3, Math.round(fontSize * 0.08));
  const transform = angle !== 0 ? `transform="rotate(${angle}, ${x}, ${y})"` : "";
  const lines = wrapTextLines(text, fontSize, W * TEXT_MARGIN_FRAC);
  const lineHeight = fontSize * 1.15;
  const tspans = lines
    .map((line, i) => `<tspan x="${x}" dy="${i === 0 ? -((lines.length - 1) / 2) * lineHeight : lineHeight}">${escapeXml(line)}</tspan>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <text x="${x}" y="${y}"
      font-family="Impact, Arial Black, sans-serif"
      font-size="${fontSize}" font-weight="900"
      fill="${color}" stroke="black" stroke-width="${strokeW}"
      paint-order="stroke" text-anchor="middle" dominant-baseline="central"
      ${transform}
    >${tspans}</text>
  </svg>`;
  return Buffer.from(svg);
}

type TempoCombo = RandomModel & { eyeState: EyeState };

router.post("/api/tempo-reel", busyGuard, async (req, res) => {
  const {
    duration: durationIn = 9,
    texts = ["", "", ""],
    aspectRatio = "9:16",
    tempoLevel: tempoLevelIn = 3,
    seed: seedIn,
  } = req.body as {
    duration?: number;
    texts?: string[];
    aspectRatio?: string;
    tempoLevel?: number;
    seed?: number;
  };

  // texts[2] is the CTA slot (stays on screen — see textDefs below); falls
  // back to the site default so every reel ends on a call to action.
  const resolvedTexts = [...texts];
  if (!resolvedTexts[2]?.trim()) resolvedTexts[2] = DEFAULT_CTA;

  // Map tempoLevel 1-5 → how fast the reel gets at the end. Raised across the
  // board — the old floor (down to 0.018s = ~55 cuts/sec at level 5, 0.05s =
  // 20/sec even at the "default" level 3) flashed by too fast to register
  // individual monsters. These still ramp up over the reel, just to a pace
  // that's still watchable at the end instead of a strobe.
  const TEMPO_MIN_INTERVALS: Record<number, number> = { 1: 0.60, 2: 0.40, 3: 0.25, 4: 0.16, 5: 0.10 };
  const tempoLevel = Math.max(1, Math.min(5, Math.round(Number(tempoLevelIn))));
  const minInterval = TEMPO_MIN_INTERVALS[tempoLevel] ?? 0.25;

  const duration = Math.max(7, Math.min(11, Number(durationIn)));
  const fps = 24;

  const [width, height] = aspectRatio === "1:1" ? [1080, 1080] : aspectRatioDims(aspectRatio);

  const seed = typeof seedIn === "number" ? seedIn : Date.now();
  const rng = mulberry32(seed);

  const pools = loadAssetPools();
  if (pools.validMonsters.length === 0) {
    res.status(500).json({ error: "No monsters found." });
    return;
  }

  function makeCombo(): TempoCombo {
    return { ...pickRandomModel(pools, rng), eyeState: pick(EYE_STATES_VISUAL, rng) };
  }

  const frameDurations = generateTempoSchedule(duration, minInterval);
  const combos: TempoCombo[] = frameDurations.map(() => makeCombo());

  // Cache key: everything that affects the rendered pixel output
  const comboKey = (c: TempoCombo) =>
    `${c.monster}|${c.mood}|${c.eyeState}|${c.bgColor}|${c.backgroundImage ?? ""}|${c.clothing.join(",")}|${c.cape ?? ""}|${c.wig ?? ""}|${c.bottom ?? ""}|${c.mustache ?? ""}|${c.base ?? ""}|${c.mainHand ?? ""}|${c.armsFrom ?? ""}|${c.eyesFrom ?? ""}`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tempo-"));

  try {
    // Render unique combos
    const comboCache = new Map<string, Buffer>();
    for (const combo of combos) {
      const k = comboKey(combo);
      if (comboCache.has(k)) continue;
      const buf = await composeFrame({
        monster: combo.monster,
        mood: combo.mood,
        eyeState: combo.eyeState,
        bgColor: combo.bgColor,
        backgroundImage: combo.backgroundImage,
        clothing: combo.clothing,
        cape: combo.cape,
        wig: combo.wig,
        bottom: combo.bottom,
        base: combo.base,
        mainHand: combo.mainHand,
        mustache: combo.mustache,
        armsFrom: combo.armsFrom,
        eyesFrom: combo.eyesFrom,
        width,
        height,
      });
      comboCache.set(k, buf);
    }

    // Random angles: texts 1 & 2 tilt opposite ways, text 3 is the biggest/straightest
    const angles = [
      Math.floor(rng() * 14) - 7,   // -7 to +6 for text 1
      -(Math.floor(rng() * 14) - 7), // mirrored for text 2
      Math.floor(rng() * 8) - 4,    // subtle for text 3
    ];
    // Vibrant colors — pick 3 distinct ones, ensuring no duplicates
    const colorPool = [...TEXT_COLORS];
    const pickedColors = [pick(colorPool, rng)];
    pickedColors.push(pick(colorPool.filter(c => c !== pickedColors[0]), rng));
    pickedColors.push(pick(colorPool.filter(c => !pickedColors.includes(c)), rng));

    // Styles: text 1 and 2 pick from the transient styles (1,2,4,5); text 3 always uses style 3 (stays)
    const transientStyles = [1, 2, 4, 5];
    const style1 = pick(transientStyles, rng);
    const style2 = pick(transientStyles.filter(s => s !== style1), rng);

    // Text animation definitions (filtered to non-empty text)
    const textDefs: Array<{ text: string; style: number; startT: number; dur: number; color: string; angle: number; fontSize: number }> = [
      { text: String(resolvedTexts[0] ?? ""), style: style1,  startT: duration * 0.18, dur: Math.min(2.2, duration * 0.82), color: pickedColors[0], angle: angles[0], fontSize: Math.round(width * 0.105) },
      { text: String(resolvedTexts[1] ?? ""), style: style2,  startT: duration * 0.50, dur: Math.min(2.2, duration * 0.50), color: pickedColors[1], angle: angles[1], fontSize: Math.round(width * 0.105) },
      { text: String(resolvedTexts[2] ?? ""), style: 3,        startT: duration * 0.76, dur: duration * 0.24,               color: pickedColors[2], angle: angles[2], fontSize: Math.round(width * 0.135) },
    ].filter(a => a.text.trim().length > 0);

    // Build frame → combo index map
    const totalFrames = Math.ceil(duration * fps);
    const comboAtFrame: number[] = new Array(totalFrames);
    let t = 0, ci = 0;
    for (let f = 0; f < totalFrames; f++) {
      const ft = f / fps;
      while (ci < combos.length - 1 && ft >= t + frameDurations[ci]) {
        t += frameDurations[ci];
        ci++;
      }
      comboAtFrame[f] = ci;
    }

    // Render each output frame
    const framesDir = path.join(tmpDir, "frames");
    fs.mkdirSync(framesDir, { recursive: true });

    for (let f = 0; f < totalFrames; f++) {
      const ft = f / fps;
      const comboBuf = comboCache.get(comboKey(combos[comboAtFrame[f]]))!;

      const activeTexts = textDefs.filter(a => ft >= a.startT && ft < a.startT + a.dur);
      if (activeTexts.length === 0) {
        fs.writeFileSync(path.join(framesDir, `f${String(f).padStart(5, "0")}.png`), comboBuf);
      } else {
        const overlays: sharp.OverlayOptions[] = [];
        for (const td of activeTexts) {
          const localT = ft - td.startT;
          const svgBuf = makeSvgTextBuffer(td.text, td.style, localT, td.dur, width, height, td.fontSize, td.color, td.angle);
          overlays.push({ input: await sharp(svgBuf).png().toBuffer() });
        }
        const frameBuf = await sharp(comboBuf).composite(overlays).png().toBuffer();
        fs.writeFileSync(path.join(framesDir, `f${String(f).padStart(5, "0")}.png`), frameBuf);
      }
    }

    // Encode
    const outputFilename = `habitbeast_tempo_${Date.now()}.mp4`;
    const outputPath = path.join(OUTPUT_DIR, outputFilename);
    const fwd = (p: string) => p.replace(/\\/g, "/");

    execSync(
      [
        "ffmpeg", "-y",
        "-framerate", String(fps),
        "-i", `"${fwd(path.join(framesDir, "f%05d.png"))}"`,
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-r", String(fps),
        "-t", String(duration),
        `"${fwd(outputPath)}"`,
      ].join(" "),
      { stdio: "pipe" },
    );

    console.log(`⚡ Tempo Reel (${duration}s, ${combos.length} combos) → ${outputPath}`);
    res.json({ success: true, file: outputFilename });
  } catch (err: any) {
    console.error("❌ tempo-reel error:", err.message);
    res.status(500).json({ error: err.message });
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

export default router;
