import { createCanvas, Canvas, FrameEncoder, SKRSContext2D } from "../utils/canvasKit";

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
  draw(ctx: SKRSContext2D, f: number, env: SegmentEnv): Promise<void>;
}

/** Renders segments back to back into one MP4. Each cut after the first gets a
 *  short white flash (unless the segment opts out), which reads as a punchy
 *  edit rather than a jump. */
export async function encodeSegments(outputPath: string, W: number, H: number, fps: number, segments: Segment[]): Promise<void> {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const enc = new FrameEncoder(outputPath, W, H, fps);
  const FLASH = 5;
  let prev: Canvas | null = null;
  try {
    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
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
}
