// Static (non-animated) text overlay — the "add some copy" step shared by
// Character Spotlight, Squad Grid, and App Walkthrough. Deliberately simpler
// than Fast Montage's animated multi-style text system (utils/tempo.ts's
// getTextPos/makeSvgTextBuffer): those punchy entrances/exits earn their
// complexity in a rapid-cut montage, but a persistent lower-third-style
// caption reads better — and is far simpler to build — for the calmer,
// longer-held formats here. Shares the stroked Impact-font look for visual
// consistency across all four video types.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execSync } from "child_process";
import sharp from "sharp";
import { FFMPEG_PATH } from "./ffmpeg";

export interface OverlayTexts {
  headline?: string;
  subtext?: string;
  cta?: string;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function textLine(text: string, y: number, fontSize: number, width: number, color = "#FFFFFF"): string {
  const strokeW = Math.max(3, Math.round(fontSize * 0.09));
  return `<text x="${width / 2}" y="${y}" font-family="Impact, Arial Black, sans-serif"
    font-size="${fontSize}" font-weight="900" fill="${color}" stroke="black"
    stroke-width="${strokeW}" paint-order="stroke" text-anchor="middle" dominant-baseline="central"
  >${escapeXml(text)}</text>`;
}

function buildOverlaySvg(texts: OverlayTexts, width: number, height: number): Buffer {
  const lines: string[] = [];
  if (texts.headline) lines.push(textLine(texts.headline, height * 0.14, Math.round(width * 0.11), width, "#FFE566"));
  if (texts.subtext)  lines.push(textLine(texts.subtext,  height * 0.14 + width * 0.075, Math.round(width * 0.05), width, "#FFFFFF"));
  if (texts.cta)      lines.push(textLine(texts.cta,      height * 0.88, Math.round(width * 0.095), width, "#4ADE80"));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${lines.join("")}</svg>`;
  return Buffer.from(svg);
}

/** Burns headline/subtext/cta onto the whole clip as a static overlay (present
 *  for the full duration, no animation). No-ops (copies through) if all three
 *  are empty. `width`/`height` must match the input video's actual dimensions. */
export async function burnTextOverlay(
  inputPath: string, outputPath: string, texts: OverlayTexts, width: number, height: number,
): Promise<void> {
  const hasText = !!(texts.headline?.trim() || texts.subtext?.trim() || texts.cta?.trim());
  if (!hasText) {
    if (inputPath !== outputPath) fs.copyFileSync(inputPath, outputPath);
    return;
  }
  if (!FFMPEG_PATH) throw new Error("ffmpeg not found — cannot burn text overlay.");

  const svgBuf = buildOverlaySvg(texts, width, height);
  const pngBuf = await sharp(svgBuf).png().toBuffer();
  const tmpPng = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "textoverlay-")), "overlay.png");
  fs.writeFileSync(tmpPng, pngBuf);

  try {
    const cmd = `"${FFMPEG_PATH}" -i "${inputPath}" -i "${tmpPng}" -filter_complex "overlay=0:0" -c:v libx264 -crf 18 -pix_fmt yuv420p -r 30 -an "${outputPath}" -y`;
    execSync(cmd, { stdio: ["ignore", "pipe", "pipe"] });
  } catch (err: any) {
    throw new Error(err.stderr?.toString("utf8") || err.message);
  } finally {
    try { fs.rmSync(path.dirname(tmpPng), { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
