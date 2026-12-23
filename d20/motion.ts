import { D20_REST_QUATS, Quat, Vec3, quatError, quatIntegrate } from "./geometry";

/**
 * How the Home D20 moves. A roll is a string of hops: each time the die comes
 * down it bounces back up spinning about a fresh, mostly screen-flat axis, so
 * it tumbles end over end. When the roll ends, a damped spring steers it onto
 * the landing face, it settles with a small rock, then the inner light flares
 * (a nat 20 blazes, a nat 1 gutters).
 *
 * Mirrors habitBeast/src/utils/d20Motion.ts (minus 'worklet'); keep in sync.
 * Pure: the video renderer drives it with a seeded rand and synthetic
 * timestamps, so a roll is reproducible from the generation seed.
 *
 * Distances are in die radii, time in seconds unless named *Ms.
 */

const GRAVITY = 70;
const HOP_KICK = 8.5;
const TUMBLE_SPIN = 15;
const LAND_K = 130;
const LAND_C = 2 * 0.72 * Math.sqrt(LAND_K);
const RESTITUTION = 0.35;
const LANDING_SPIN_KEPT = 0.5;
const FLARE_START_ERR = 0.2;
export const D20_FLARE_MS = 700;
export const D20_LAND_MAX_MS = 1400;

export const D20_MODE_REST = 0;
export const D20_MODE_TUMBLE = 1;
export const D20_MODE_LAND = 2;

export interface D20Sim {
  q: Quat;
  w: Vec3;
  h: number;
  vh: number;
  mode: number;
  /** Number being landed on (or last landed). */
  face: number;
  seq: number;
  t: number;
  landAt: number;
  flareAt: number;
  glow: number;
}

export interface D20Command {
  seq: number;
  kind: number;
  face: number;
}

export function restingD20(face: number): D20Sim {
  return {
    q: D20_REST_QUATS[face], w: [0, 0, 0], h: 0, vh: 0, mode: D20_MODE_REST,
    face, seq: 0, t: -1, landAt: -1, flareAt: -1, glow: 0,
  };
}

function tumbleSpin(rand: () => number): Vec3 {
  const a = rand() * Math.PI * 2;
  const z = (rand() - 0.5) * 0.6;
  const len = Math.hypot(1, z);
  const speed = TUMBLE_SPIN * (0.85 + 0.3 * rand());
  return [(Math.cos(a) / len) * speed, (Math.sin(a) / len) * speed, (z / len) * speed];
}

function flareEnvelope(ms: number): number {
  const t = ms / D20_FLARE_MS;
  if (t <= 0 || t >= 1) return 0;
  return t < 0.12 ? t / 0.12 : Math.exp(-(t - 0.12) * 5.5);
}

function flarePeak(face: number): number {
  if (face === 20) return 1.4;
  if (face === 1) return -0.65;
  return 0.6;
}

export function stepD20(prev: D20Sim, cmd: D20Command, now: number, rand: () => number): D20Sim {
  const s: D20Sim = { ...prev };
  const dt = prev.t < 0 ? 1 / 60 : Math.min(Math.max((now - prev.t) / 1000, 0), 1 / 30);
  s.t = now;

  if (cmd.seq !== prev.seq) {
    s.seq = cmd.seq;
    if (cmd.kind === D20_MODE_TUMBLE) {
      if (s.mode !== D20_MODE_TUMBLE || s.h <= 0) {
        s.vh = HOP_KICK;
        s.w = tumbleSpin(rand);
      }
      s.mode = D20_MODE_TUMBLE;
      s.flareAt = -1;
    } else if (cmd.kind === D20_MODE_LAND) {
      s.mode = D20_MODE_LAND;
      s.face = cmd.face;
      s.landAt = now;
      s.flareAt = -1;
    }
  }

  if (s.mode === D20_MODE_REST) {
    s.glow = 0;
    return s;
  }

  if (s.h > 0 || s.vh > 0) {
    s.vh -= GRAVITY * dt;
    s.h += s.vh * dt;
    if (s.h <= 0) {
      s.h = 0;
      if (s.mode === D20_MODE_TUMBLE) {
        s.vh = HOP_KICK * (0.85 + 0.3 * rand());
        s.w = tumbleSpin(rand);
      } else if (-s.vh > 1.5) {
        s.vh = -s.vh * RESTITUTION;
        s.w = [s.w[0] * LANDING_SPIN_KEPT, s.w[1] * LANDING_SPIN_KEPT, s.w[2] * LANDING_SPIN_KEPT];
      } else {
        s.vh = 0;
      }
    }
  }

  const target = D20_REST_QUATS[s.face];
  let errLen = 0;
  if (s.mode === D20_MODE_LAND) {
    const err = quatError(s.q, target);
    errLen = Math.hypot(err[0], err[1], err[2]);
    s.w = [
      s.w[0] + (LAND_K * err[0] - LAND_C * s.w[0]) * dt,
      s.w[1] + (LAND_K * err[1] - LAND_C * s.w[1]) * dt,
      s.w[2] + (LAND_K * err[2] - LAND_C * s.w[2]) * dt,
    ];
  }
  s.q = quatIntegrate(s.q, s.w, dt);

  let glow = 0;
  if (s.mode === D20_MODE_TUMBLE) {
    glow = 0.3 + 0.12 * Math.sin(now / 37) * Math.sin(now / 59);
  } else {
    if (s.flareAt < 0 && errLen < FLARE_START_ERR && s.h < 0.05) s.flareAt = now;
    if (s.flareAt >= 0) glow = flarePeak(s.face) * flareEnvelope(now - s.flareAt);
    const settled = errLen < 0.004 && Math.hypot(s.w[0], s.w[1], s.w[2]) < 0.05 && s.h === 0 && s.vh === 0;
    const flareDone = s.flareAt >= 0 && now - s.flareAt >= D20_FLARE_MS;
    if ((settled && flareDone) || now - s.landAt >= D20_LAND_MAX_MS) {
      return { ...s, q: target, w: [0, 0, 0], h: 0, vh: 0, mode: D20_MODE_REST, glow: 0 };
    }
  }
  s.glow = prev.glow + (glow - prev.glow) * Math.min(1, dt * 14);
  return s;
}

/**
 * Precomputes a whole roll as one sim state per output frame: rests on
 * `startFace`, tumbles at `rollAtSec` for `tumbleSec`, then lands on
 * `landFace`. Steps at 60Hz internally (the app's UI-thread rate) and samples
 * at `fps`, so the physics matches the app regardless of the video frame rate.
 */
export function simulateRoll(opts: {
  totalFrames: number; fps: number; rollAtSec: number; tumbleSec: number;
  startFace: number; landFace: number; rand: () => number;
}): D20Sim[] {
  const { totalFrames, fps, rollAtSec, tumbleSec, startFace, landFace, rand } = opts;
  const STEP_MS = 1000 / 60;
  const rollMs = rollAtSec * 1000;
  const landMs = (rollAtSec + tumbleSec) * 1000;
  let sim = restingD20(startFace);
  let cmd: D20Command = { seq: 0, kind: D20_MODE_REST, face: startFace };
  let now = 0;
  const out: D20Sim[] = [];
  for (let f = 0; f < totalFrames; f++) {
    const frameMs = (f * 1000) / fps;
    while (now <= frameMs) {
      if (cmd.seq === 0 && now >= rollMs) cmd = { seq: 1, kind: D20_MODE_TUMBLE, face: 0 };
      else if (cmd.seq === 1 && now >= landMs) cmd = { seq: 2, kind: D20_MODE_LAND, face: landFace };
      sim = stepD20(sim, cmd, now, rand);
      now += STEP_MS;
    }
    out.push(sim);
  }
  return out;
}
