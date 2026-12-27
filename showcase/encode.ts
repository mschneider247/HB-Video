import * as fs from "fs";
import { spawn } from "child_process";
import { createCanvas, Canvas, FrameEncoder, SKRSContext2D } from "../utils/canvasKit";
import { FFMPEG_PATH } from "../utils/ffmpeg";
import type { AudioCue } from "./sfx";

/** What a segment can see of the one before it. */
export interface SegmentEnv {
  /** The previous segment's last frame (null for the first). */
  prev: Canvas | null;
}

/** A run of frames that draws itself: every showcase scene is one. */
export interface Segment {
  frames: number;
  /** White flash on the cut into this segment (default: on for every cut after the first). */
  flashIn?: boolean;
  /** Sounds and voices, timed from the segment's first frame (showcase/sfx.ts). */
  audio?: AudioCue[];
  draw(ctx: SKRSContext2D, f: number, env: SegmentEnv): Promise<void>;
}

/** Renders segments back to back into one MP4. Each cut after the first gets a
 *  short white flash (unless the segment opts out), which reads as a punchy
 *  edit rather than a jump. Every segment's audio cues are mixed into one
 *  track (voices + the app's sounds), loudness-normalized for social. */
export async function encodeSegments(outputPath: string, W: number, H: number, fps: number, segments: Segment[]): Promise<void> {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const silentPath = outputPath.replace(/\.mp4$/i, ".video.mp4");
  const enc = new FrameEncoder(silentPath, W, H, fps);
  const FLASH = 5;
  let prev: Canvas | null = null;
  const timeline: AudioCue[] = [];
  let start = 0;
  try {
    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      for (const c of seg.audio ?? []) timeline.push({ ...c, at: start + c.at });
      const env: SegmentEnv = { prev };
      const flash = si > 0 && seg.flashIn !== false;
      for (let f = 0; f < seg.frames; f++) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.filter = "none";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, W, H);
        await seg.draw(ctx, f, env);
        if (flash && f < FLASH) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = 1;
          ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - f / FLASH)})`;
          ctx.fillRect(0, 0, W, H);
        }
        await enc.write(canvas);
      }
      start += seg.frames / fps;
      // Keep the last frame for the next segment (the outro shrinks it into the phone).
      if (seg.frames > 0) {
        prev ??= createCanvas(W, H);
        const pctx = prev.getContext("2d");
        pctx.setTransform(1, 0, 0, 1, 0, 0);
        pctx.drawImage(canvas, 0, 0);
      }
    }
    await enc.finish();
  } catch (err) {
    enc.abort();
    throw err;
  }
  try {
    await muxAudio(silentPath, outputPath, start, timeline);
  } finally {
    fs.rmSync(silentPath, { force: true });
  }
}

/** Mixes the cues under the video (copied, not re-encoded). No cues: a silent track, so every post has audio. */
function muxAudio(videoPath: string, outputPath: string, duration: number, cues: AudioCue[]): Promise<void> {
  if (!FFMPEG_PATH) throw new Error("ffmpeg not found — cannot mux audio.");
  const live = cues.filter(c => c.at < duration && fs.existsSync(c.file));
  const args = ["-y", "-v", "error", "-i", videoPath];
  const chains: string[] = [];
  live.forEach((c, i) => {
    args.push("-i", c.file);
    const f: string[] = ["aformat=sample_fmts=fltp:channel_layouts=stereo", "aresample=48000"];
    if (c.from || c.dur) f.push(`atrim=start=${(c.from ?? 0).toFixed(3)}${c.dur ? `:duration=${c.dur.toFixed(3)}` : ""}`, "asetpts=PTS-STARTPTS");
    if (c.rate && Math.abs(c.rate - 1) > 0.001) f.push(`asetrate=${Math.round(48000 * c.rate)}`, "aresample=48000");
    if (c.fadeIn) f.push(`afade=t=in:d=${c.fadeIn.toFixed(3)}`);
    if (c.fadeOut && c.dur) f.push(`afade=t=out:st=${Math.max(0, c.dur / (c.rate ?? 1) - c.fadeOut).toFixed(3)}:d=${c.fadeOut.toFixed(3)}`);
    f.push(`volume=${(c.gain ?? 1).toFixed(3)}`);
    const ms = Math.max(0, Math.round(c.at * 1000));
    if (ms > 0) f.push(`adelay=${ms}:all=1`);
    chains.push(`[${i + 1}:a]${f.join(",")}[c${i}]`);
  });
  const D = duration.toFixed(3);
  let graph: string;
  if (live.length) {
    // Sum (no auto-normalize, so a lone voice isn't boosted against a busy scene), then even the loudness out for the feed.
    graph = `${chains.join(";")};${live.map((_, i) => `[c${i}]`).join("")}amix=inputs=${live.length}:normalize=0:dropout_transition=0,`
      + `apad,atrim=duration=${D},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]`;
  } else {
    args.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
    graph = `[1:a]atrim=duration=${D}[a]`;
  }
  args.push("-filter_complex", graph, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-shortest", outputPath);
  return new Promise((resolve, reject) => {
    const p = spawn(FFMPEG_PATH!, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr!.on("data", d => { err = (err + d.toString()).slice(-4000); });
    p.on("error", reject);
    p.on("close", code => (code === 0 ? resolve() : reject(new Error(`audio mux failed (${code}): ${err}`))));
  });
}
