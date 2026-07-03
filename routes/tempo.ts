import { Router } from "express";
import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import { execSync } from "child_process";
import sharp from "sharp";
import { MONSTERS_DIR, OUTPUT_DIR } from "../config";
import { BIG_MONSTERS, SMALL_MONSTERS } from "../constants";
import { composeFrame, Monster, Mood, EyeState } from "../blink";
import { aspectRatioDims } from "../utils/composite";

const router = Router();

const ALL_MONSTERS: string[] = [...BIG_MONSTERS, ...SMALL_MONSTERS];
const MOODS: Mood[] = ["happy", "okay", "excited", "sad", "upset"];
const EYE_STATES_VISUAL: EyeState[] = ["open", "openWide", "partial", "partialLeft", "partialRight"];

const FLAT_COLORS = [
  "#FFFFFF", "#FFF8E7", "#D0D0D0", "#87CEEB", "#00CC44",
  "#FFE566", "#FF6B6B", "#3399FF", "#C8A4FF", "#FFB877",
];

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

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
function getTextPos(
  text: string, style: number, localT: number,
  totalDur: number, W: number, H: number, fontSize: number,
): { x: number; y: number } {
  const estW = text.length * fontSize * 0.58;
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
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <text x="${x}" y="${y}"
      font-family="Impact, Arial Black, sans-serif"
      font-size="${fontSize}" font-weight="900"
      fill="${color}" stroke="black" stroke-width="${strokeW}"
      paint-order="stroke" text-anchor="middle" dominant-baseline="central"
      ${transform}
    >${escapeXml(text)}</text>
  </svg>`;
  return Buffer.from(svg);
}

type ClothingBucket = "hat" | "chest" | "pants" | "shoes" | "beard" | "other";
function clothingBucket(filename: string): ClothingBucket {
  const base = filename.replace(/^Class\//i, "").replace(/\.png$/i, "");
  if (/(Beard|Strap)$/i.test(base))                                                       return "beard";
  if (/(CowboyHat|WizardHat|Hat|Cap|Crown)$/i.test(base))                                return "hat";
  if (/(Vest|Sash|Tee|Shirt|Tank|Nail)$/i.test(base) || /^pressed/i.test(base))         return "chest";
  if (/(Pants|Bottoms|Trunks)$/i.test(base))                                             return "pants";
  if (/(Kicks|Shoes|Boots|Slippas|Rollerblades)$/i.test(base))                          return "shoes";
  return "other";
}

interface TempoCombo {
  monster: Monster;
  mood: Mood;
  eyeState: EyeState;
  bgColor: string;
  backgroundImage?: string;
  clothing: string[];
  cape?: string;
  wig?: string;
  bottom?: string;
  mustache?: string;
}

router.post("/api/tempo-reel", async (req, res) => {
  const {
    duration: durationIn = 9,
    texts = ["", "", ""],
    aspectRatio = "9:16",
    tempoLevel: tempoLevelIn = 3,
    seed: seedIn,
    bgMode = "mixed",
  } = req.body as {
    duration?: number;
    texts?: string[];
    aspectRatio?: string;
    tempoLevel?: number;
    seed?: number;
    bgMode?: "mixed" | "illustrations";
  };

  // Map tempoLevel 1-5 → how fast the reel gets at the end
  const TEMPO_MIN_INTERVALS: Record<number, number> = { 1: 0.25, 2: 0.12, 3: 0.05, 4: 0.03, 5: 0.018 };
  const tempoLevel = Math.max(1, Math.min(5, Math.round(Number(tempoLevelIn))));
  const minInterval = TEMPO_MIN_INTERVALS[tempoLevel] ?? 0.05;

  const duration = Math.max(7, Math.min(11, Number(durationIn)));
  const fps = 24;

  const [width, height] = aspectRatio === "1:1" ? [1080, 1080] : aspectRatioDims(aspectRatio);

  const seed = typeof seedIn === "number" ? seedIn : Date.now();
  const rng = mulberry32(seed);

  const validMonsters = ALL_MONSTERS.filter(m =>
    fs.existsSync(path.join(MONSTERS_DIR, `${m}.png`))
  ) as Monster[];

  if (validMonsters.length === 0) {
    res.status(500).json({ error: "No monsters found in " + MONSTERS_DIR });
    return;
  }

  function loadClothing(size: "Big" | "Small"): string[] {
    const dir = path.join(MONSTERS_DIR, size);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f =>
      f.endsWith(".png") && !f.endsWith("Bottom.png") && !f.endsWith("Top.png")
    );
  }
  const bigClothing   = loadClothing("Big");
  const smallClothing = loadClothing("Small");

  // Bucket clothing by slot upfront so makeCombo can fill every slot quickly
  function bucketClothing(items: string[]): Record<ClothingBucket, string[]> {
    const b: Record<ClothingBucket, string[]> = { hat: [], chest: [], pants: [], shoes: [], beard: [], other: [] };
    for (const item of items) b[clothingBucket(item)].push(item);
    return b;
  }
  const bigByBucket   = bucketClothing(bigClothing);
  const smallByBucket = bucketClothing(smallClothing);

  // Load paired items (capes + wigs) for both sizes
  function loadPaired(size: "Big" | "Small"): { capes: string[]; wigs: string[] } {
    const result = { capes: [] as string[], wigs: [] as string[] };
    const dirs: Array<[string, string]> = [
      [path.join(MONSTERS_DIR, size, "Paired"), ""],
      [path.join(MONSTERS_DIR, size, "Class"),  "Class/"],
    ];
    for (const [dir, prefix] of dirs) {
      if (!fs.existsSync(dir)) continue;
      const files = fs.readdirSync(dir);
      const tops = new Set(files.filter(f => /Top\.png$/i.test(f)).map(f => f.replace(/Top\.png$/i, "")));
      const bots = new Set(files.filter(f => /Bottom\.png$/i.test(f)).map(f => f.replace(/Bottom\.png$/i, "")));
      for (const name of [...tops].filter(n => bots.has(n)).sort()) {
        const full = prefix + name;
        if (/Wig$/i.test(name)) result.wigs.push(full);
        else result.capes.push(full);
      }
    }
    return result;
  }
  const { capes: bigCapes, wigs: bigWigs }     = loadPaired("Big");
  const { capes: smallCapes, wigs: smallWigs } = loadPaired("Small");

  // Load mustaches
  const MOOD_CAPS = ["Happy", "Sad", "Okay", "Excited", "Upset"];
  const KNOWN_MUSTACHES = new Set(["founder", "greenStash", "hairy"]);
  function loadMustaches(size: "Big" | "Small"): string[] {
    const dir = path.join(MONSTERS_DIR, size, "Mouths");
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter(f => f.endsWith(".png"));
    const prefixes = new Set<string>();
    for (const f of files) {
      const name = f.replace(/\.png$/i, "");
      for (const cap of MOOD_CAPS) {
        if (name.endsWith(cap) && name.length > cap.length) {
          prefixes.add(name.slice(0, -cap.length));
          break;
        }
      }
    }
    return [...prefixes].filter(p =>
      KNOWN_MUSTACHES.has(p) && MOOD_CAPS.every(c => files.includes(`${p}${c}.png`))
    );
  }
  const bigMustaches   = loadMustaches("Big");
  const smallMustaches = loadMustaches("Small");

  // Bottom items (universal accessories)
  const bottomDir = path.join(MONSTERS_DIR, "Bottom");
  const bottomItems = fs.existsSync(bottomDir)
    ? fs.readdirSync(bottomDir).filter(f => f.endsWith(".png"))
    : [];

  const bgFolder = path.join(MONSTERS_DIR, "Background");
  const bgImages = fs.existsSync(bgFolder)
    ? fs.readdirSync(bgFolder).filter(f => f.endsWith(".png")).map(f => "Background/" + f)
    : [];

  function isBig(m: Monster): boolean {
    return (BIG_MONSTERS as string[]).includes(m);
  }

  function makeCombo(): TempoCombo {
    const monster = pick(validMonsters, rng);
    const mood = pick(MOODS, rng);
    const eyeState = pick(EYE_STATES_VISUAL, rng);
    let bgColor = "#1a1a24";
    let backgroundImage: string | undefined;
    if (bgMode === "illustrations" && bgImages.length > 0) {
      backgroundImage = pick(bgImages, rng);
    } else if (bgMode === "illustrations") {
      bgColor = pick(FLAT_COLORS, rng); // fallback if no images
    } else if (bgImages.length > 0 && rng() < 0.3) {
      backgroundImage = pick(bgImages, rng);
    } else {
      bgColor = pick(FLAT_COLORS, rng);
    }

    const big = isBig(monster);
    const byBucket = big ? bigByBucket : smallByBucket;

    // Fill every clothing slot that has items — one item per slot
    const clothing: string[] = [];
    for (const bucket of ["hat", "chest", "pants", "shoes", "beard", "other"] as ClothingBucket[]) {
      const items = byBucket[bucket];
      if (items.length > 0) clothing.push(pick(items, rng));
    }

    // Cape (70% chance)
    const capes = big ? bigCapes : smallCapes;
    const cape = capes.length > 0 && rng() < 0.70 ? pick(capes, rng) : undefined;

    // Wig (60% chance)
    const wigs = big ? bigWigs : smallWigs;
    const wig = wigs.length > 0 && rng() < 0.60 ? pick(wigs, rng) : undefined;

    // Bottom item (60% chance)
    const bottom = bottomItems.length > 0 && rng() < 0.60 ? pick(bottomItems, rng) : undefined;

    // Mustache (50% chance)
    const mustaches = big ? bigMustaches : smallMustaches;
    const mustache = mustaches.length > 0 && rng() < 0.50 ? pick(mustaches, rng) : undefined;

    return { monster, mood, eyeState, bgColor, backgroundImage, clothing, cape, wig, bottom, mustache };
  }

  const frameDurations = generateTempoSchedule(duration, minInterval);
  const combos: TempoCombo[] = frameDurations.map(() => makeCombo());

  // Cache key: everything that affects the rendered pixel output
  const comboKey = (c: TempoCombo) =>
    `${c.monster}|${c.mood}|${c.eyeState}|${c.bgColor}|${c.backgroundImage ?? ""}|${c.clothing.join(",")}|${c.cape ?? ""}|${c.wig ?? ""}|${c.bottom ?? ""}|${c.mustache ?? ""}`;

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
        mustache: combo.mustache,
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
      { text: String(texts[0] ?? ""), style: style1,  startT: duration * 0.18, dur: Math.min(2.2, duration * 0.82), color: pickedColors[0], angle: angles[0], fontSize: Math.round(width * 0.105) },
      { text: String(texts[1] ?? ""), style: style2,  startT: duration * 0.50, dur: Math.min(2.2, duration * 0.50), color: pickedColors[1], angle: angles[1], fontSize: Math.round(width * 0.105) },
      { text: String(texts[2] ?? ""), style: 3,        startT: duration * 0.76, dur: duration * 0.24,               color: pickedColors[2], angle: angles[2], fontSize: Math.round(width * 0.135) },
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
