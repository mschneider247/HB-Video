// ----------------------------------------------------------------
// ❄️ The issue's season: picked from its release date, it dresses every
// section and sets the copy that belongs to the time of year.
//
//   winter (Dec 1 – Jan 20): snow, string lights along the top, the
//     monsters home for the holidays, fireworks and HAPPY <new year> to close.
//   plain (the rest of the year): no dressing; the family photo is the
//     whole lab and the outro says see you next month.
//
// To add a season (say, a spooky October), add its id, its window in
// seasonFor, its copy in SEASONS, and any dressing it wants below.
// Snow and lights are drawn from the video's absolute time, so they carry
// on unbroken across cuts.
// ----------------------------------------------------------------
import { SKRSContext2D, clamp01 } from "../utils/canvasKit";
import { mulberry32 } from "../utils/rng";

export type SeasonId = "winter" | "plain";

export interface Season {
  id: SeasonId;
  /** For the wizard: what the dressing is. */
  label: string;
  /** A paper sticker on the masthead ("" for none). */
  greeting: string;
  /** The family photo's headline. */
  familyTitle: string;
  outroKicker: string;
  outroTitle: string;
  snow: boolean;
  lights: boolean;
  fireworks: boolean;
}

/** The season for a release date (YYYY-MM-DD), unless the issue names one. */
export function seasonFor(release: string, override: SeasonId | "auto" = "auto"): Season {
  const [y, m, d] = release.split("-").map(Number);
  const id: SeasonId = override !== "auto" ? override : (m === 12 || (m === 1 && d <= 20)) ? "winter" : "plain";
  // The new year being rung in: next year from December, this year in January.
  const newYear = m === 12 ? y + 1 : y;
  return SEASONS[id](newYear);
}

const SEASONS: Record<SeasonId, (newYear: number) => Season> = {
  winter: (newYear) => ({
    id: "winter",
    label: "Holidays + New Year",
    greeting: "HAPPY HOLIDAYS, DOCTORS",
    familyTitle: "HOME FOR THE HOLIDAYS",
    outroKicker: "FROM ALL OF US IN THE LAB",
    outroTitle: `HAPPY ${newYear}`,
    snow: true, lights: true, fireworks: true,
  }),
  plain: () => ({
    id: "plain",
    label: "No seasonal dressing",
    greeting: "",
    familyTitle: "THE WHOLE LAB",
    outroKicker: "THAT'S THE REPORT",
    outroTitle: "SEE YOU NEXT MONTH",
    snow: false, lights: false, fireworks: false,
  }),
};

// ---------------------------------------------------------------- snow

interface Flake { x: number; y: number; speed: number; size: number; sway: number; phase: number; alpha: number }
const flakeCache = new Map<string, Flake[]>();

function flakes(layer: "back" | "front"): Flake[] {
  let list = flakeCache.get(layer);
  if (list) return list;
  const rng = mulberry32(layer === "back" ? 0x5e0 : 0xf20);
  const n = layer === "back" ? 120 : 46;
  list = Array.from({ length: n }, () => ({
    x: rng(), y: rng(),
    speed: layer === "back" ? 0.05 + rng() * 0.05 : 0.09 + rng() * 0.07,   // frame heights per second
    size: layer === "back" ? 1.6 + rng() * 2.2 : 3.5 + rng() * 4.5,        // px at 1080
    sway: 0.006 + rng() * 0.014,
    phase: rng() * Math.PI * 2,
    alpha: layer === "back" ? 0.35 + rng() * 0.35 : 0.65 + rng() * 0.3,
  }));
  flakeCache.set(layer, list);
  return list;
}

/** Falling snow: "back" sits behind the content (small, dim), "front" over it (big, soft). */
export function drawSnow(ctx: SKRSContext2D, W: number, H: number, T: number, layer: "back" | "front", strength = 1): void {
  if (strength <= 0) return;
  const k = Math.min(W, H) / 1080;
  ctx.save();
  ctx.fillStyle = "#FFFFFF";
  for (const f of flakes(layer)) {
    const y = (((f.y + T * f.speed) % 1.08) + 1.08) % 1.08 - 0.04;
    const x = f.x + Math.sin(T * 0.9 + f.phase) * f.sway + Math.sin(T * 0.23 + f.phase * 2) * 0.01;
    ctx.globalAlpha = f.alpha * strength;
    ctx.beginPath();
    ctx.arc(((x % 1) + 1) % 1 * W, y * H, f.size * k, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- string lights

const BULB_COLORS = ["#FF4A3D", "#FFD23F", "#3DDC84", "#4AA8FF", "#FF8BD1"];

/** A garland of bulbs swagged across the top of the frame, twinkling. `appear` 0→1 lights it up left to right. */
export function drawLights(ctx: SKRSContext2D, W: number, H: number, T: number, appear = 1): void {
  if (appear <= 0) return;
  const k = Math.min(W, H) / 1080;
  const swags = W > H * 1.3 ? 4 : 3;
  const sag = H * 0.045;
  const top = H * 0.012;
  const spanW = W / swags;
  const wireY = (x: number) => {
    const u = (x % spanW) / spanW;
    return top + sag * 4 * u * (1 - u);
  };
  ctx.save();
  // The wire.
  ctx.strokeStyle = "rgba(20,30,22,0.95)";
  ctx.lineWidth = 3 * k;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 6) (x === 0 ? ctx.moveTo(x, wireY(x)) : ctx.lineTo(x, wireY(x)));
  ctx.stroke();
  // The bulbs.
  const step = 58 * k;
  let i = 0;
  for (let x = step / 2; x < W; x += step, i++) {
    if (x / W > appear * 1.05) break;
    const y = wireY(x) + 6 * k;
    const color = BULB_COLORS[i % BULB_COLORS.length];
    const tw = 0.55 + 0.45 * Math.sin(T * (1.7 + (i % 3) * 0.6) + i * 1.9);
    const r = 9 * k;
    ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(x, y + r * 0.6, 0, x, y + r * 0.6, r * 4.5);
    g.addColorStop(0, hexA(color, 0.5 * tw));
    g.addColorStop(1, hexA(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y + r * 0.6, r * 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#1d2a20";
    ctx.fillRect(x - r * 0.45, y - r * 0.7, r * 0.9, r * 0.8);
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.65 + 0.35 * tw;
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.7, r * 0.72, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.beginPath(); ctx.ellipse(x - r * 0.25, y + r * 0.4, r * 0.18, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp01(a).toFixed(3)})`;
}

// ---------------------------------------------------------------- fireworks

export interface Burst { at: number; x: number; y: number; color: string; n: number; speed: number; seed: number }

const BURST_COLORS = ["#FFE566", "#FF4A3D", "#3DDC84", "#4AA8FF", "#FF8BD1", "#FFFFFF"];

/** Plans `count` bursts from `start` to `end` seconds, across the upper part of the frame. */
export function planFireworks(W: number, H: number, start: number, end: number, count: number, seed: number): Burst[] {
  const rng = mulberry32(seed ^ 0xf1e2);
  const unit = Math.min(W, H);
  return Array.from({ length: count }, (_, i) => ({
    at: start + ((end - start) * (i + rng() * 0.6)) / count,
    x: W * (0.15 + rng() * 0.7),
    y: H * (0.14 + rng() * 0.28),
    color: BURST_COLORS[Math.floor(rng() * BURST_COLORS.length)],
    n: 56 + Math.floor(rng() * 30),
    speed: unit * (0.42 + rng() * 0.22),
    seed: Math.floor(rng() * 1e9),
  }));
}

const RISE = 0.45, LIFE = 1.7;

/** Rockets climb from the bottom, burst, and the sparks fall and fade. */
export function drawFireworks(ctx: SKRSContext2D, W: number, H: number, t: number, bursts: Burst[]): void {
  const k = Math.min(W, H) / 1080;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const b of bursts) {
    const dt = t - b.at;
    if (dt < -RISE || dt > LIFE) continue;
    if (dt < 0) {
      // The rocket: a bright head and a short trail.
      const u = 1 + dt / RISE;
      const y = H + (b.y - H) * (1 - Math.pow(1 - u, 2));
      for (let s = 0; s < 6; s++) {
        ctx.fillStyle = hexA("#FFE9B0", 0.8 - s * 0.13);
        ctx.beginPath(); ctx.arc(b.x, y + s * 14 * k, (4 - s * 0.5) * k, 0, Math.PI * 2); ctx.fill();
      }
      continue;
    }
    const rng = mulberry32(b.seed);
    const fade = 1 - dt / LIFE;
    if (dt < 0.12) {
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.speed * 0.5);
      g.addColorStop(0, hexA("#FFFFFF", 0.5 * (1 - dt / 0.12)));
      g.addColorStop(1, hexA(b.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.speed * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < b.n; i++) {
      const a = (i / b.n) * Math.PI * 2 + rng() * 0.2;
      const v = b.speed * (0.55 + rng() * 0.45);
      // Drag: the sparks slow as they spread, then gravity pulls them down.
      const travel = v * (1 - Math.exp(-2.4 * dt)) / 2.4;
      const x = b.x + Math.cos(a) * travel;
      const y = b.y + Math.sin(a) * travel + 0.18 * Math.min(W, H) * dt * dt;
      const flicker = rng() < 0.3 ? 0.5 + 0.5 * Math.sin(dt * 40 + i) : 1;
      ctx.fillStyle = hexA(rng() < 0.15 ? "#FFFFFF" : b.color, fade * flicker);
      ctx.beginPath(); ctx.arc(x, y, (3.2 + 3.6 * fade) * k, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
