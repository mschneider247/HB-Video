// ----------------------------------------------------------------
// The rig's drawing surface. The app's drawRig draws with RN Skia (here:
// CanvasKit); the rest of a scene (lab backdrop, text, the assistant, battle
// UI) is drawn with @napi-rs/canvas like the other showcase videos. Each
// frame the rigs draw into a transparent CanvasKit surface covering the
// whole frame, and the napi canvas draws it over whatever is below — so a
// scene can put UI both under and over its monsters, and a monster can
// roll off one edge of the frame and back in from the other.
//
// `scale` renders the layer smaller than the frame and lets napi (native
// Skia) upscale it. The monster art is 600×800, so a hero monster 900px wide
// on a 1080p frame loses nothing at scale 2/3 — and CanvasKit's WASM
// rasterizer, the slow part of a render, does under half the work.
// ----------------------------------------------------------------
import { createCanvas, Canvas, SKRSContext2D } from "@napi-rs/canvas";
import type { SkiaRuntime } from "./appRig";
import type { RigActor } from "./host";

export class RigLayer {
  readonly canvas: any;
  readonly w: number;
  readonly h: number;
  private surface: any;
  private ck: any;
  private pixels: any;
  private scratch: Canvas;
  private scratchCtx: SKRSContext2D;
  private imageData: any;

  constructor(rt: SkiaRuntime, readonly frameW: number, readonly frameH: number, readonly scale = 1) {
    this.ck = rt.CanvasKit;
    const ck = this.ck;
    this.w = Math.max(1, Math.round(frameW * scale));
    this.h = Math.max(1, Math.round(frameH * scale));
    // RGBA_8888 on purpose: CanvasKit's default surface (MakeSurface) is BGRA,
    // and in the WASM build every draw onto BGRA takes a swizzling slow path
    // (~30ms to fill a 600×800 rect vs ~1.3ms on RGBA, measured).
    this.pixels = ck.Malloc(Uint8Array, this.w * this.h * 4);
    const raw = ck.MakeRasterDirectSurface(
      { width: this.w, height: this.h, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Premul, colorSpace: ck.ColorSpace.SRGB },
      this.pixels, this.w * 4,
    );
    if (!raw) throw new Error(`Couldn't make a ${this.w}×${this.h} rig surface.`);
    // Wrapped in RN Skia's JsiSkSurface so drawRig gets the API it expects.
    const JsiSkSurface = rt.Skia.Surface.Make(1, 1).constructor;
    this.surface = new JsiSkSurface(ck, raw);
    this.canvas = this.surface.getCanvas();
    this.scratch = createCanvas(this.w, this.h);
    this.scratchCtx = this.scratch.getContext("2d");
    this.imageData = this.scratchCtx.createImageData(this.w, this.h);
  }

  /** Clears to transparent; draw rigs after this. */
  begin(): void {
    this.canvas.clear(Float32Array.of(0, 0, 0, 0));
  }

  /** Draws `actor` at time `t` with its 600×800 art box at frame coords (x, y), `width` px wide. */
  draw(actor: RigActor, t: number, x: number, y: number, width: number): void {
    const s = this.scale;
    actor.draw(this.canvas, t, x * s, y * s, width * s);
  }

  /** Draws everything drawn since begin() over the napi frame. */
  composite(ctx: SKRSContext2D, alpha = 1): void {
    this.surface.flush();
    // Unpremultiply straight from the surface's memory (CanvasKit's own
    // unpremul readback is ~8× slower). A fresh view each frame: WASM memory
    // can grow, which detaches old views.
    const src: Uint8Array = this.pixels.toTypedArray();
    const out: Uint8ClampedArray = this.imageData.data;
    for (let i = 0; i < src.length; i += 4) {
      const a = src[i + 3];
      if (a === 0) { out[i + 3] = 0; continue; }
      if (a === 255) { out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2]; out[i + 3] = 255; continue; }
      const k = 255 / a;
      out[i] = src[i] * k; out[i + 1] = src[i + 1] * k; out[i + 2] = src[i + 2] * k; out[i + 3] = a;
    }
    this.scratchCtx.putImageData(this.imageData, 0, 0);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.scratch, 0, 0, this.frameW, this.frameH);
    ctx.restore();
  }

  dispose(): void {
    try { this.surface.dispose?.(); } catch { /* ignore */ }
    try { this.ck.Free(this.pixels); } catch { /* ignore */ }
  }
}
