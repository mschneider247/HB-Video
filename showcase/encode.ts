import { createCanvas, FrameEncoder, SKRSContext2D } from "../utils/canvasKit";

/** A run of frames that draws itself: every showcase scene is one. */
export interface Segment {
  frames: number;
  draw(ctx: SKRSContext2D, f: number): Promise<void>;
}

/** Renders segments back to back into one MP4. Each cut after the first gets a
 *  short white flash, which reads as a punchy edit rather than a jump. */
export async function encodeSegments(outputPath: string, W: number, H: number, fps: number, segments: Segment[]): Promise<void> {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  const enc = new FrameEncoder(outputPath, W, H, fps);
  const FLASH = 5;
  try {
    for (let si = 0; si < segments.length; si++) {
      const seg = segments[si];
      for (let f = 0; f < seg.frames; f++) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.filter = "none";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, W, H);
        await seg.draw(ctx, f);
        if (si > 0 && f < FLASH) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - f / FLASH)})`;
          ctx.fillRect(0, 0, W, H);
        }
        await enc.write(canvas);
      }
    }
    await enc.finish();
  } catch (err) {
    enc.abort();
    throw err;
  }
}
