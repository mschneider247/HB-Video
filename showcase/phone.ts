// ----------------------------------------------------------------
// A phone, drawn: the frame that tells a viewer "this is an app". Graphite
// body, thin rim light, side buttons, a punch-hole camera over the screen
// and a faint sheen on the glass. The screen shows a real capture (or any
// drawing) through `content`, clipped to the rounded screen.
//
// Placement is by center + screen height + tilt; `screenToFrame` maps a
// point on the capture (in capture pixels) to the frame, so overlays (a tap,
// a flying +XP) can sit exactly on a habit chip in the footage.
// ----------------------------------------------------------------
import { SKRSContext2D } from "../utils/canvasKit";

export interface PhonePlacement {
  cx: number;
  cy: number;
  /** Screen height in frame px. */
  screenH: number;
  /** Degrees, clockwise. */
  tilt?: number;
  /** Capture size (sets the screen's aspect). */
  capture?: [number, number];
}

export interface PhoneGeom {
  screenW: number; screenH: number; bezel: number; bodyW: number; bodyH: number; tilt: number;
  cx: number; cy: number; capture: [number, number];
}

export function phoneGeom(p: PhonePlacement): PhoneGeom {
  const capture = p.capture ?? [1080, 2424];
  const screenH = p.screenH;
  const screenW = (screenH * capture[0]) / capture[1];
  const bezel = screenW * 0.035;
  return { screenW, screenH, bezel, bodyW: screenW + bezel * 2, bodyH: screenH + bezel * 2, tilt: p.tilt ?? 0, cx: p.cx, cy: p.cy, capture };
}

/** A capture-pixel point → frame point for a phone placed at `g`. */
export function screenToFrame(g: PhoneGeom, x: number, y: number): [number, number] {
  const sx = (x / g.capture[0] - 0.5) * g.screenW;
  const sy = (y / g.capture[1] - 0.5) * g.screenH;
  const a = (g.tilt * Math.PI) / 180;
  return [g.cx + sx * Math.cos(a) - sy * Math.sin(a), g.cy + sx * Math.sin(a) + sy * Math.cos(a)];
}

/**
 * Draws the phone. `content` draws the screen in screen-local coords
 * (0,0 → screenW×screenH), already clipped.
 */
export function drawPhone(ctx: SKRSContext2D, g: PhoneGeom, content: (ctx: SKRSContext2D, w: number, h: number) => void, opts: { alpha?: number; shadow?: boolean } = {}): void {
  const { screenW: sw, screenH: sh, bezel, bodyW: bw, bodyH: bh } = g;
  const bodyR = bw * 0.13, screenR = sw * 0.1;
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.translate(g.cx, g.cy);
  ctx.rotate((g.tilt * Math.PI) / 180);

  // Contact shadow, offset down-right as if lit from the upper left.
  if (opts.shadow !== false) {
    ctx.save();
    ctx.filter = `blur(${Math.max(4, bw * 0.05).toFixed(1)}px)`;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath(); ctx.roundRect(-bw / 2 + bw * 0.04, -bh / 2 + bw * 0.07, bw, bh, bodyR); ctx.fill();
    ctx.restore();
  }

  // Side buttons (right edge: volume rocker, power).
  ctx.fillStyle = "#2a2e33";
  ctx.beginPath(); ctx.roundRect(bw / 2 - bezel * 0.2, -bh * 0.2, bezel * 0.55, bh * 0.12, bezel * 0.2); ctx.fill();
  ctx.beginPath(); ctx.roundRect(bw / 2 - bezel * 0.2, -bh * 0.04, bezel * 0.55, bh * 0.06, bezel * 0.2); ctx.fill();

  // Body.
  const body = ctx.createLinearGradient(-bw / 2, -bh / 2, bw / 2, bh / 2);
  body.addColorStop(0, "#3a3f45");
  body.addColorStop(0.45, "#1b1e22");
  body.addColorStop(1, "#0d0f11");
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bodyR); ctx.fill();
  ctx.strokeStyle = "rgba(220,226,232,0.22)";
  ctx.lineWidth = Math.max(1.5, bezel * 0.14);
  ctx.beginPath(); ctx.roundRect(-bw / 2 + ctx.lineWidth / 2, -bh / 2 + ctx.lineWidth / 2, bw - ctx.lineWidth, bh - ctx.lineWidth, bodyR); ctx.stroke();

  // Screen.
  ctx.save();
  ctx.beginPath(); ctx.roundRect(-sw / 2, -sh / 2, sw, sh, screenR); ctx.clip();
  ctx.fillStyle = "#0b0d0c";
  ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
  ctx.translate(-sw / 2, -sh / 2);
  content(ctx, sw, sh);
  ctx.restore();

  // Punch-hole camera.
  ctx.fillStyle = "#050606";
  ctx.beginPath(); ctx.arc(0, -sh / 2 + sw * 0.045, sw * 0.022, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(90,110,130,0.35)";
  ctx.lineWidth = Math.max(1, sw * 0.004);
  ctx.beginPath(); ctx.arc(0, -sh / 2 + sw * 0.045, sw * 0.014, 0, Math.PI * 2); ctx.stroke();

  // Glass sheen: one soft diagonal band.
  ctx.save();
  ctx.beginPath(); ctx.roundRect(-sw / 2, -sh / 2, sw, sh, screenR); ctx.clip();
  const sheen = ctx.createLinearGradient(-sw / 2, -sh / 2, sw / 2, sh * 0.1);
  sheen.addColorStop(0, "rgba(255,255,255,0)");
  sheen.addColorStop(0.42, "rgba(255,255,255,0)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0.07)");
  sheen.addColorStop(0.62, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
  ctx.restore();

  ctx.restore();
}
