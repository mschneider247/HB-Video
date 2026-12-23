// ----------------------------------------------------------------
// Demo Reel: the app's real release footage (utils/demoClips.ts), each clip
// fitted to the frame over a blurred copy of itself, with the lab assistant
// delivering its store-art line. Optionally opens on a D20 roll (a nat 20 in
// a random lab skin) and always closes on the monster + CTA.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { FFMPEG_PATH } from "../utils/ffmpeg";
import type { RandomModel } from "../utils/autoModel";
import type { DemoClip } from "../utils/demoClips";
import { loadImage, loadImageCached, drawLabBackdrop, drawPopText } from "../utils/canvasKit";
import { loadAssistant, drawAssistantCue, AssistantCue } from "../utils/labAssistant";
import { pick } from "../utils/rng";
import { LAB_STYLES, LAB_BACKDROP, LabStyle, skinAccent } from "../d20/render";
import { buildD20Scene, Segment } from "./d20Scene";
import { MonsterSprite, buildMonsterTrack, drawCtaBeat, idleBob } from "./stage";
import { encodeSegments } from "./encode";

export interface DemoReelOpts {
  W: number; H: number; fps: number;
  seed: number;
  rng: () => number;
  clips: Array<{ clip: DemoClip; caption: string }>;
  /** Longest any one clip runs. Longer clips speed up (to 1.75×) first, then trim. */
  maxClipSec: number;
  headline?: string;
  subtext?: string;
  cta: string;
  d20Hook: boolean;
  model: RandomModel;
  outputPath: string;
}

const MAX_SPEEDUP = 1.75;

export async function renderDemoReel(o: DemoReelOpts): Promise<void> {
  if (!FFMPEG_PATH) throw new Error("ffmpeg not found.");
  if (o.clips.length === 0) throw new Error("Pick at least one demo clip.");
  const { W, H, fps } = o;
  const skin: LabStyle = pick(LAB_STYLES, o.rng);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "demoreel-"));
  try {
    const segments: Segment[] = [];
    const assistantArt = await loadAssistant();

    if (o.d20Hook) {
      segments.push(await buildD20Scene({
        W, H, fps, mode: skin, faces: [20], model: o.model, seed: o.seed,
        headline: o.headline, subtext: o.subtext, assistant: false, revealSec: 1.2,
      }));
    }

    for (let i = 0; i < o.clips.length; i++) {
      const { clip, caption } = o.clips[i];
      const speed = Math.min(MAX_SPEEDUP, Math.max(1, clip.duration / o.maxClipSec));
      const outDur = Math.min(o.maxClipSec, clip.duration / speed);
      const dir = path.join(tmpDir, `c${i}`);
      fs.mkdirSync(dir);
      console.log(`🎞️  [${i + 1}/${o.clips.length}] ${clip.file} ${speed > 1 ? `@${speed.toFixed(2)}×` : ""} → ${outDur.toFixed(1)}s`);
      // Fit the clip inside the frame over a blurred, dimmed cover-fill of itself.
      const filter =
        `[0:v]setpts=PTS/${speed.toFixed(4)},fps=${fps},split[a][b];` +
        `[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=28:2,eq=brightness=-0.14:saturation=1.15[bg];` +
        `[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];` +
        `[bg][fg]overlay=(W-w)/2:(H-h)/2`;
      execFileSync(FFMPEG_PATH, ["-v", "error", "-y", "-i", clip.absPath, "-filter_complex", filter, "-t", outDur.toFixed(3), "-q:v", "3", path.join(dir, "%05d.jpg")]);
      const frameFiles = fs.readdirSync(dir).filter(f => f.endsWith(".jpg")).sort();
      const segSec = frameFiles.length / fps;
      const cue: AssistantCue | null = caption.trim() ? {
        text: caption.trim(), side: clip.side, feetY: clip.feetY, figH: W / H < 0.8 ? 0.2 : 0.3,
        start: 0.3, end: Math.min(segSec - 0.12, 3.9), seed: o.seed + i,
      } : null;
      const titleHere = !o.d20Hook && i === 0;
      segments.push({
        frames: frameFiles.length,
        async draw(ctx, f) {
          const t = f / fps;
          ctx.drawImage(await loadImage(fs.readFileSync(path.join(dir, frameFiles[f]))), 0, 0, W, H);
          if (cue) drawAssistantCue(ctx, assistantArt, cue, t, W, H);
          if (titleHere && t < 2.8) {
            const unit = Math.min(W, H);
            const fade = t > 2.5 ? 1 - (t - 2.5) / 0.3 : 1;
            drawPopText(ctx, o.headline ?? "", { x: W / 2, y: H * 0.09, size: unit * 0.1, maxW: W * 0.9, appear: (t - 0.1) / 0.3, tilt: -2, alpha: fade });
            drawPopText(ctx, o.subtext ?? "", { x: W / 2, y: H * 0.09 + unit * 0.1, size: unit * 0.055, maxW: W * 0.85, appear: (t - 0.35) / 0.3, color: "#FFFFFF", alpha: fade });
          }
        },
      });
    }

    segments.push(await buildOutro(o, skin));
    await encodeSegments(o.outputPath, W, H, fps, segments);
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

/** The monster in its lab, waving, as the CTA slams in. */
async function buildOutro(o: DemoReelOpts, skin: LabStyle): Promise<Segment> {
  const { W, H, fps } = o;
  const portrait = W / H < 0.8;
  const totalSec = 2.8;
  const backdrop = await loadImageCached(LAB_BACKDROP[skin]);
  const spriteW = Math.round(portrait ? W * 0.92 : H * 0.735);
  const sprite = new MonsterSprite(o.model, spriteW);
  const spriteX = (W - spriteW) / 2;
  const spriteY = H - sprite.h * (portrait ? 0.9 : 0.97);
  const track = buildMonsterTrack("happy", totalSec, 0.15, "cheer", o.seed + 7);
  const unit = Math.min(W, H);
  return {
    frames: Math.round(totalSec * fps),
    async draw(ctx, f) {
      const t = f / fps;
      drawLabBackdrop(ctx, backdrop, 0, 0, W, H);
      ctx.drawImage(await sprite.get(track(t)), spriteX, spriteY + idleBob(t, unit * 0.004), sprite.w, sprite.h);
      drawCtaBeat(ctx, W, H, o.cta, t - 0.45, skinAccent(skin));
    },
  };
}
