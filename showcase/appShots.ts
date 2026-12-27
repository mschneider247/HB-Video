// ----------------------------------------------------------------
// Real app footage for the phone shots: screenshots and screen recordings
// of HabitBeast captured from the emulator (capture/shoot.ts) into
// AppShots/, described by AppShots/shots.json:
//
//   { "screen": [1080, 2424],
//     "shots": [
//       { "id": "habit-tap", "file": "habit-tap.mp4", "kind": "habit", "lab": "chem",
//         "card": [x, y, w, h],          // the monster card, capture px
//         "tap": { "x": 540, "y": 1370, "t": 1.2 } },
//       { "id": "home", "file": "home.png", "kind": "home", "card": [...] },
//       { "id": "bounty", "file": "bounty.png", "kind": "bounty", "card": [...],
//         "chip": [x, y, w, h] } ] }
//
// Kinds: home (Home, idle), habit (a habit gets completed), bounty (Home with
// a D20 bounty on a habit), plus anything else a scene asks for by kind
// (closet, battle, d20, dig, mimic). `lab` is the app's lab style when it was
// shot; pickShot prefers the scene's own lab. A recording is split into JPEG
// frames (.cache/appshots/<id>/, its first MAX_SECONDS after trimStart) the
// first time a video draws it, then read a frame at a time.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { Image, loadImage } from "../utils/canvasKit";
import { FFMPEG_PATH } from "../utils/ffmpeg";
import type { LabStyle } from "../d20/render";

export const APP_SHOTS_DIR = path.join(__dirname, "..", "AppShots");
const CACHE = path.join(__dirname, "..", ".cache", "appshots");
const FPS = 30;

export type Rect = [number, number, number, number];

export interface AppShotSpec {
  id: string;
  file: string;
  kind: string;
  /** The app's lab style (Profile → Steam/Chem/Bio Lab) when this was shot. */
  lab?: LabStyle;
  /** The monster card on Home, in capture pixels. */
  card?: Rect;
  /** A habit chip worth pointing at (the bounty's). */
  chip?: Rect;
  /** Where and when (seconds into the recording) a finger taps. */
  tap?: { x: number; y: number; t: number };
  /** Seconds to skip at the start of a recording. */
  trimStart?: number;
  /** Seconds of the recording to use after trimStart (default MAX_SECONDS). */
  seconds?: number;
  /** Capture-px rects blurred out of every frame (e.g. a leaderboard ticker naming other players). */
  blur?: Rect[];
  /** For people: why a shot is kept apart, what to watch out for. */
  note?: string;
}

export interface AppShot extends AppShotSpec {
  /** Seconds (0 for a still). */
  duration: number;
  /** Capture size. */
  size: [number, number];
  /** The frame at `t` seconds (clamped; loops when `loop`). */
  frameAt(t: number, loop?: boolean): Promise<Image>;
}

interface Manifest { screen?: [number, number]; shots: AppShotSpec[] }

let loaded: Promise<AppShot[]> | null = null;

/** Every shot in AppShots/shots.json that exists on disk (empty if there's no library yet). */
export function loadAppShots(): Promise<AppShot[]> {
  if (!loaded) {
    loaded = (async () => {
      const manifestPath = path.join(APP_SHOTS_DIR, "shots.json");
      if (!fs.existsSync(manifestPath)) return [];
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as Manifest;
      const size: [number, number] = manifest.screen ?? [1080, 2424];
      const out: AppShot[] = [];
      for (const spec of manifest.shots ?? []) {
        const file = path.join(APP_SHOTS_DIR, spec.file);
        if (!fs.existsSync(file)) continue;
        out.push(/\.(mp4|mov|webm)$/i.test(file) ? videoShot(spec, file, size) : stillShot(spec, file, size));
      }
      return out;
    })();
    loaded.catch(() => { loaded = null; });
  }
  return loaded;
}

/** Forget the library (after a new capture). */
export function reloadAppShots(): void {
  loaded = null;
}

/** A shot of `kind` (shot in `lab` if any are), picked with `rng` when there are several. */
export function pickShot(shots: AppShot[], kind: string, rng: () => number, lab?: LabStyle): AppShot | null {
  const of = shots.filter(s => s.kind === kind);
  // Same lab as the scene when there is one, so the phone shows the lab the video is dressed in.
  const same = lab ? of.filter(s => s.lab === lab) : [];
  const pool = same.length ? same : of;
  return pool.length ? pool[Math.floor(rng() * pool.length)] : null;
}

/** One shot by its manifest id (the episodes ask for exact footage). */
export function shotById(shots: AppShot[], id: string): AppShot | null {
  return shots.find(s => s.id === id) ?? null;
}

function stillShot(spec: AppShotSpec, file: string, size: [number, number]): AppShot {
  let img: Promise<Image> | null = null;
  return { ...spec, duration: 0, size, frameAt: () => (img ??= loadImage(fs.readFileSync(file))) };
}

/** Seconds of a recording (after trimStart) split into frames, unless the shot says `seconds`. */
const MAX_SECONDS = 10;

/** fps + scale, then each `blur` rect cut out, heavily blurred and laid back in place. */
function frameFilter(size: [number, number], blur?: Rect[]): string {
  let f = `fps=${FPS},scale=${size[0]}:${size[1]}`;
  (blur ?? []).forEach(([x, y, w, h], i) => {
    f += `,split[m${i}][b${i}];[b${i}]crop=${w}:${h}:${x}:${y},boxblur=18:3[k${i}];[m${i}][k${i}]overlay=${x}:${y}`;
  });
  return f;
}

function videoShot(spec: AppShotSpec, file: string, size: [number, number]): AppShot {
  // Split on first use, not at load: the library holds far more footage than one video draws.
  let frames: string[] | null = null;
  const dir = path.join(CACHE, spec.id);
  const split = (): string[] => {
    if (frames) return frames;
    const stamp = path.join(dir, ".source");
    const secs = spec.seconds ?? MAX_SECONDS;
    const sig = `${fs.statSync(file).mtimeMs}|${spec.trimStart ?? 0}|${secs}|${JSON.stringify(spec.blur ?? [])}`;
    if (!fs.existsSync(stamp) || fs.readFileSync(stamp, "utf-8") !== sig) {
      if (!FFMPEG_PATH) throw new Error("ffmpeg not found: can't read app recordings.");
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      execFileSync(FFMPEG_PATH, [
        "-v", "error", ...(spec.trimStart ? ["-ss", String(spec.trimStart)] : []), "-i", file, "-t", String(secs),
        "-vf", frameFilter(size, spec.blur), "-q:v", "3", path.join(dir, "%04d.jpg"),
      ]);
      fs.writeFileSync(stamp, sig);
    }
    return (frames = fs.readdirSync(dir).filter(f => f.endsWith(".jpg")).sort());
  };
  const lru = new Map<number, Promise<Image>>();
  return {
    ...spec,
    // Tap times in the manifest are in the source's clock; the frames start at trimStart.
    tap: spec.tap ? { ...spec.tap, t: spec.tap.t - (spec.trimStart ?? 0) } : undefined,
    get duration() { return split().length / FPS; },
    size,
    frameAt(t: number, loop = false) {
      const frames = split();
      let i = Math.floor(t * FPS);
      i = loop ? ((i % frames.length) + frames.length) % frames.length : Math.max(0, Math.min(frames.length - 1, i));
      let p = lru.get(i);
      if (!p) {
        p = loadImage(fs.readFileSync(path.join(dir, frames[i])));
        lru.set(i, p);
        if (lru.size > 6) lru.delete(lru.keys().next().value as number);
      }
      return p;
    },
  };
}
