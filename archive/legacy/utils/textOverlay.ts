// Animated text overlay — headline pops in and out, then subtext pops in and
// out, then the CTA pops in and stays. Mirrors Fast Montage's own text
// animation (routes/tempo.ts's getTextPos/makeSvgTextBuffer, kept as a
// separate copy rather than a shared import — Montage bakes text directly
// into its per-frame combo-rendering loop while this module works as a
// standalone post-process on an already-rendered video, so the two have
// different callers and this stays deliberately independent to avoid any
// risk of the two behaviors drifting into each other while iterating).
//
// Implementation: extract the input video to a PNG per frame, composite the
// currently-active text (if any) via sharp+SVG using the same position/
// easing math Montage uses, re-encode. Slower than a single ffmpeg overlay
// filter, but keeps the animation math in plain TS instead of fragile ffmpeg
// expression strings, and reuses a pattern already proven out in Montage/
// Squad Grid's own per-frame rendering.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execSync } from "child_process";
import sharp from "sharp";
import { FFMPEG_PATH, probeVideoDuration } from "./ffmpeg";
import { pick } from "./rng";

export interface OverlayTexts {
  headline?: string;
  subtext?: string;
  cta?: string;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

const TEXT_COLORS = ["#FFE566", "#FF6B6B", "#4ADE80", "#38BDF8", "#F472B6", "#FB923C", "#FFFFFF", "#E879F9"];

function easeOutBack(t: number): number {
  const tc = Math.max(0, Math.min(1, t));
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(tc - 1, 3) + c1 * Math.pow(tc - 1, 2);
}
function easeIn(t: number): number {
  return Math.pow(Math.max(0, Math.min(1, t)), 3);
}

// Styles 1/2/4/5 pop in, hold, and exit; style 3 pops in from the bottom-left
// and stays (used for whichever text is last in the sequence).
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
  const inDur = 0.24;
  const outDur = 0.22;
  const holdEnd = totalDur - outDur;
  const clamp = (v: number) => Math.max(0, Math.min(1, v));

  if (style === 1) {
    const cy = Math.round(H * 0.32);
    let cx: number;
    if (localT < inDur) cx = W + estW - (W + estW - W / 2) * easeOutBack(clamp(localT / inDur));
    else if (localT < holdEnd) cx = W / 2;
    else cx = W / 2 - (W + estW) * easeIn(clamp((localT - holdEnd) / outDur));
    return { x: Math.round(cx), y: cy };
  } else if (style === 2) {
    const cx = Math.round(W / 2);
    let cy: number;
    if (localT < inDur) cy = -(fontSize + 10) + (H * 0.45 + fontSize + 10) * easeOutBack(clamp(localT / inDur));
    else if (localT < holdEnd) cy = H * 0.45;
    else cy = H * 0.45 + (H + fontSize + 10) * easeIn(clamp((localT - holdEnd) / outDur));
    return { x: cx, y: Math.round(cy) };
  } else if (style === 3) {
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
    const cy = Math.round(H * 0.32);
    let cx: number;
    if (localT < inDur) cx = -(estW) + (W / 2 + estW) * easeOutBack(clamp(localT / inDur));
    else if (localT < holdEnd) cx = W / 2;
    else cx = W / 2 + (W + estW) * easeIn(clamp((localT - holdEnd) / outDur));
    return { x: Math.round(cx), y: cy };
  } else {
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

interface TextBeat { text: string; style: number; startT: number; dur: number; color: string; angle: number; fontSize: number; }

// Lays out whichever of headline/subtext/cta are non-empty back to back:
// each earlier one pops in, holds, and exits; the LAST one present pops in
// and stays for the remainder of the clip (matches Fast Montage's own
// 3rd-slot convention, applied to however many texts actually exist here —
// e.g. headline+cta with no subtext just runs those two in sequence, with no
// dead gap where the missing subtext would have been).
function buildSequentialBeats(texts: OverlayTexts, totalDur: number, width: number, rng: () => number): TextBeat[] {
  const entries = [texts.headline, texts.subtext, texts.cta]
    .map(t => (t ?? "").trim())
    .filter(t => t.length > 0);
  if (entries.length === 0) return [];

  const colorPool = [...TEXT_COLORS];
  const colors: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const remaining = colorPool.filter(c => !colors.includes(c));
    colors.push(pick(remaining.length > 0 ? remaining : colorPool, rng));
  }
  const transientStyles = [1, 2, 4, 5];
  const usedStyles: number[] = [];

  const startPad = Math.min(1.0, totalDur * 0.08);
  const gap = 0.15;
  const nonFinalDur = Math.min(2.2, Math.max(1.2, totalDur * 0.22));

  const beats: TextBeat[] = [];
  let t = startPad;
  entries.forEach((text, i) => {
    const isLast = i === entries.length - 1;
    const styleChoices = transientStyles.filter(s => !usedStyles.includes(s));
    const style = isLast ? 3 : pick(styleChoices.length > 0 ? styleChoices : transientStyles, rng);
    usedStyles.push(style);
    const angle = isLast ? Math.floor(rng() * 8) - 4 : (i % 2 === 0 ? Math.floor(rng() * 14) - 7 : -(Math.floor(rng() * 14) - 7));
    const fontSize = Math.round(width * (isLast ? 0.135 : 0.105));
    const dur = isLast ? Math.max(0.6, totalDur - t) : Math.min(nonFinalDur, totalDur - t - gap);
    beats.push({ text, style, startT: t, dur: Math.max(0.6, dur), color: colors[i], angle, fontSize });
    t += dur + (isLast ? 0 : gap);
  });
  return beats;
}

/** Burns headline/subtext/cta onto the clip as a sequential animated overlay
 *  — headline pops in/out, then subtext pops in/out, then the CTA pops in
 *  and stays. No-ops (copies through) if all three are empty. `width`/
 *  `height` must match the input video's actual dimensions; `rng` drives the
 *  color/angle/style variation the same way the rest of a generation does. */
export async function burnTextOverlay(
  inputPath: string, outputPath: string, texts: OverlayTexts, width: number, height: number,
  rng: () => number,
): Promise<void> {
  const hasText = !!(texts.headline?.trim() || texts.subtext?.trim() || texts.cta?.trim());
  if (!hasText) {
    if (inputPath !== outputPath) fs.copyFileSync(inputPath, outputPath);
    return;
  }
  if (!FFMPEG_PATH) throw new Error("ffmpeg not found — cannot burn text overlay.");

  const totalDur = probeVideoDuration(inputPath);
  const fps = 24;
  const beats = buildSequentialBeats(texts, totalDur, width, rng);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "textoverlay-"));
  const framesDir = path.join(tmpDir, "frames");
  fs.mkdirSync(framesDir, { recursive: true });

  try {
    execSync(
      `"${FFMPEG_PATH}" -i "${inputPath}" -vf "fps=${fps}" "${path.join(framesDir, "in_%05d.png")}"`,
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const inputFrames = fs.readdirSync(framesDir).filter(f => f.startsWith("in_")).sort();

    for (let i = 0; i < inputFrames.length; i++) {
      const ft = i / fps;
      const active = beats.filter(b => ft >= b.startT && ft < b.startT + b.dur);
      const srcPath = path.join(framesDir, inputFrames[i]);
      const outPath = path.join(framesDir, `out_${String(i).padStart(5, "0")}.png`);
      if (active.length === 0) {
        fs.renameSync(srcPath, outPath);
      } else {
        const overlays = await Promise.all(active.map(async b => ({
          input: await sharp(makeSvgTextBuffer(b.text, b.style, ft - b.startT, b.dur, width, height, b.fontSize, b.color, b.angle)).png().toBuffer(),
        })));
        const buf = await sharp(srcPath).composite(overlays).png().toBuffer();
        fs.writeFileSync(outPath, buf);
      }
    }

    const cmd = `"${FFMPEG_PATH}" -y -framerate ${fps} -i "${path.join(framesDir, "out_%05d.png")}" -c:v libx264 -crf 18 -pix_fmt yuv420p -r ${fps} -an "${outputPath}"`;
    execSync(cmd, { stdio: ["ignore", "pipe", "pipe"] });
  } catch (err: any) {
    throw new Error(err.stderr?.toString("utf8") || err.message);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
