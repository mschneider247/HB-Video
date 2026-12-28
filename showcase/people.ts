// ----------------------------------------------------------------
// Real people in the videos: short bites of phone footage (Michael and
// friends saying a line, or doing a real habit) from PEOPLE_FOOTAGE_DIR,
// described by People/people.json:
//
//   { "bites": [
//     { "id": "michael-intro-lavatube", "file": "20260917_122534.mp4",
//       "person": "michael", "kind": "intro", "in": 5.5, "out": 9.4,
//       "line": "Hello, my name is Michael. I'm the creator of Habit Beast.",
//       "focus": [0.5, 0.35] } ] }
//
// kind: intro (who made it), testimonial (uses it), cta (go get it),
// habit (doing a real habit: `habit` names it, `beat` says when it lands),
// reaction, cameo. Which bites an episode may use is its slots' business
// (showcase/episodes.ts); the wizard shows each bite as a thumbnail.
// Captions come from People/transcripts/<clip>.json (tools/transcribe.py):
// Whisper's word timings, with the words swapped for `line` (the checked
// text) when given. Frames are cut to the video's size around `focus` (or
// shown as a card over a blurred fill, `fit: "card"`), and the voice is
// loudness-matched, on first use, into .cache/people/.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { execFile, execFileSync } from "child_process";
import { promisify } from "util";
import { Image, loadImage } from "../utils/canvasKit";
import { FFMPEG_PATH } from "../utils/ffmpeg";
import { PEOPLE_FOOTAGE_DIR } from "../config";

const PEOPLE_DIR = path.join(__dirname, "..", "People");
const TRANSCRIPTS = path.join(PEOPLE_DIR, "transcripts");
const CACHE = path.join(__dirname, "..", ".cache", "people");
const FPS = 30;

/**
 * ffmpeg, synchronously, once more if the first try fails (a one-off failure has cost a
 * whole render before). ffmpeg's own error text goes into the thrown message: by default
 * Node sends it to the server console and the wizard showed only the command line.
 */
function ffmpegSync(args: string[], what: string) {
  if (!FFMPEG_PATH) throw new Error("ffmpeg not found: can't read people footage.");
  let last = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      execFileSync(FFMPEG_PATH, args, { stdio: ["ignore", "ignore", "pipe"] });
      return;
    } catch (err: any) {
      last = String(err?.stderr ?? "").trim().split(/\r?\n/).slice(-3).join(" / ") || err?.message || String(err);
    }
  }
  throw new Error(`ffmpeg couldn't ${what}: ${last}`);
}

export type BiteKind = "intro" | "testimonial" | "cta" | "habit" | "reaction" | "cameo";

export interface BiteSpec {
  id: string;
  file: string;
  person: string;
  kind: BiteKind;
  /** Seconds into the source. */
  in: number;
  out: number;
  /** The words as spoken, checked by a person (Whisper's text otherwise). */
  line?: string;
  /** The habit on screen (habit bites): matches an app habit name. */
  habit?: string;
  /** Where to keep in frame when cropping, 0â€“1 of the source (default centre). */
  focus?: [number, number];
  /** Extra crop past cover-fit (1 = none). */
  zoom?: number;
  /** "cover" fills the frame (default); "card" fits the shot over a blurred copy of itself. */
  fit?: "cover" | "card";
  /** Voice gain after loudness matching (default 1; 0 mutes chatter under B-roll). */
  gain?: number;
  /** Habit B-roll: seconds into the bite where the habit "lands" (the app's chip ticks then). Default 0.3. */
  beat?: number;
  /** For people: why a bite is kept, what to watch for. */
  note?: string;
}

export interface Word { w: string; s: number; e: number }

export interface Bite extends BiteSpec {
  duration: number;
  /** Words relative to `in`. */
  words: Word[];
  /** Frame at `t` seconds into the bite, cut for WÃ—H. */
  frames(W: number, H: number): { at(t: number): Promise<Image> };
  /** The bite's audio, loudness-matched (WAV), or null if it's silent. */
  audioFile(): string | null;
  /** A 9:16 still for the wizard's chooser: the JPEG's path (cut once, cached). */
  thumbFile(): Promise<string>;
}

interface Manifest { bites: BiteSpec[] }

let loaded: Bite[] | null = null;

/** Every bite in People/people.json whose source clip is on disk. */
export function loadPeople(): Bite[] {
  if (loaded) return loaded;
  const manifest = path.join(PEOPLE_DIR, "people.json");
  if (!fs.existsSync(manifest)) return (loaded = []);
  const { bites } = JSON.parse(fs.readFileSync(manifest, "utf-8")) as Manifest;
  loaded = bites.filter(b => fs.existsSync(path.join(PEOPLE_FOOTAGE_DIR, b.file))).map(makeBite);
  return loaded;
}

export function reloadPeople(): void {
  loaded = null;
}

/** A bite by id, or one of `kind` (optionally one person's / one habit's) picked with rng. */
export function pickBite(rng: () => number, q: { id?: string; kind?: BiteKind; person?: string; habit?: string; ids?: string[] }): Bite | null {
  const all = loadPeople();
  if (q.id) return all.find(b => b.id === q.id) ?? null;
  const pool = all.filter(b => (!q.kind || b.kind === q.kind) && (!q.person || b.person === q.person)
    && (!q.habit || b.habit === q.habit) && (!q.ids || q.ids.includes(b.id)));
  return pool.length ? pool[Math.floor(rng() * pool.length)] : null;
}

function makeBite(spec: BiteSpec): Bite {
  const src = path.join(PEOPLE_FOOTAGE_DIR, spec.file);
  const duration = Math.max(0.1, spec.out - spec.in);
  const words = loadWords(spec);
  const cuts = new Map<string, { at(t: number): Promise<Image> }>();
  let audio: string | null | undefined;
  let thumbing: Promise<string> | undefined;
  return {
    ...spec,
    duration,
    words,
    frames(W, H) {
      const key = `${W}x${H}`;
      let c = cuts.get(key);
      if (!c) { c = frameCut(spec, src, W, H); cuts.set(key, c); }
      return c;
    },
    thumbFile() {
      // One ffmpeg per bite, however many cards ask at once.
      if (!thumbing) thumbing = thumb(spec, src).catch(err => { thumbing = undefined; throw err; });
      return thumbing;
    },
    audioFile() {
      if (audio !== undefined) return audio;
      if ((spec.gain ?? 1) <= 0) return (audio = null);
      return (audio = extractVoice(spec, src));
    },
  };
}

/** Whisper's words inside the bite (relative to `in`), with the checked `line` swapped in. */
function loadWords(spec: BiteSpec): Word[] {
  const file = path.join(TRANSCRIPTS, spec.file.replace(/\.mp4$/i, ".json"));
  let heard: Word[] = [];
  if (fs.existsSync(file)) {
    const tx = JSON.parse(fs.readFileSync(file, "utf-8")) as { segments: { words: { w: string; s: number; e: number }[] }[] };
    heard = tx.segments.flatMap(s => s.words)
      .filter(w => w.s >= spec.in - 0.05 && w.e <= spec.out + 0.15 && w.w.trim())
      .map(w => ({ w: w.w.trim(), s: Math.max(0, w.s - spec.in), e: Math.min(spec.out - spec.in, w.e - spec.in) }));
  }
  if (!spec.line) return heard;
  const said = spec.line.split(/\s+/).filter(Boolean);
  if (heard.length === said.length) return heard.map((w, i) => ({ ...w, w: said[i] }));
  // Counts differ (Whisper merged or split words): spread the checked words over the heard span, by length.
  const s0 = heard[0]?.s ?? 0.1, e0 = heard[heard.length - 1]?.e ?? spec.out - spec.in - 0.1;
  const total = said.reduce((n, w) => n + w.length + 1, 0);
  let acc = 0;
  return said.map(w => {
    const s = s0 + ((e0 - s0) * acc) / total;
    acc += w.length + 1;
    return { w, s, e: s0 + ((e0 - s0) * acc) / total };
  });
}

/** Display size of a phone clip (rotation applied, as ffmpeg decodes it). */
function displaySize(file: string): [number, number] {
  const probe = FFMPEG_PATH!.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1");
  const out = execFileSync(probe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_side_data=rotation", "-of", "json", file], { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] });
  const s = JSON.parse(out).streams?.[0] ?? {};
  const rot = Math.abs(Number(s.side_data_list?.find((d: any) => d.rotation != null)?.rotation ?? 0)) % 180;
  return rot === 90 ? [s.height, s.width] : [s.width, s.height];
}

/** The bite's frames cut for WÃ—H (cover crop around focus, or a card over a blurred fill). */
function frameCut(spec: BiteSpec, src: string, W: number, H: number): { at(t: number): Promise<Image> } {
  const dir = path.join(CACHE, `${spec.id}_${W}x${H}`);
  let list: string[] | null = null;
  const split = (): string[] => {
    if (list) return list;
    const sig = JSON.stringify([fs.statSync(src).mtimeMs, spec.in, spec.out, spec.focus, spec.zoom, spec.fit]);
    const stamp = path.join(dir, ".source");
    if (!fs.existsSync(stamp) || fs.readFileSync(stamp, "utf-8") !== sig) {
      if (!FFMPEG_PATH) throw new Error("ffmpeg not found: can't read people footage.");
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const [sw, sh] = displaySize(src);
      const vf = spec.fit === "card" ? cardFilter(spec, sw, sh, W, H) : coverFilter(spec, sw, sh, W, H);
      ffmpegSync(["-y", "-v", "error", "-ss", String(spec.in), "-i", src, "-t", String(spec.out - spec.in),
        "-filter_complex", vf, "-q:v", "2", path.join(dir, "%04d.jpg")], `cut the frames of ${spec.id} (${spec.file})`);
      fs.writeFileSync(stamp, sig);
    }
    return (list = fs.readdirSync(dir).filter(f => f.endsWith(".jpg")).sort());
  };
  const lru = new Map<number, Promise<Image>>();
  return {
    at(t: number) {
      const frames = split();
      const i = Math.max(0, Math.min(frames.length - 1, Math.floor(t * FPS)));
      let p = lru.get(i);
      if (!p) {
        p = loadImage(fs.readFileSync(path.join(dir, frames[i])));
        lru.set(i, p);
        if (lru.size > 4) lru.delete(lru.keys().next().value as number);
      }
      return p;
    },
  };
}

/** The crop (in source px) that covers WÃ—H around the focus point, `zoom` tighter. */
function coverCrop(spec: BiteSpec, sw: number, sh: number, W: number, H: number): [number, number, number, number] {
  const a = W / H;
  let cw = sw / sh > a ? sh * a : sw, ch = sw / sh > a ? sh : sw / a;
  const z = Math.max(1, spec.zoom ?? 1);
  cw /= z; ch /= z;
  const [fx, fy] = spec.focus ?? [0.5, 0.5];
  const x = Math.max(0, Math.min(sw - cw, fx * sw - cw / 2));
  const y = Math.max(0, Math.min(sh - ch, fy * sh - ch / 2));
  return [Math.round(cw / 2) * 2, Math.round(ch / 2) * 2, Math.round(x), Math.round(y)];
}

function coverFilter(spec: BiteSpec, sw: number, sh: number, W: number, H: number): string {
  const [cw, ch, x, y] = coverCrop(spec, sw, sh, W, H);
  return `[0:v]fps=${FPS},crop=${cw}:${ch}:${x}:${y},scale=${W}:${H}:flags=lanczos,setsar=1`;
}

function cardFilter(spec: BiteSpec, sw: number, sh: number, W: number, H: number): string {
  const [cw, ch, x, y] = coverCrop({ ...spec, zoom: 1 }, sw, sh, W, H);
  // The shot fills the frame's width (zoomed a touch around focus); a blurred, dimmed copy fills the rest.
  const z = Math.max(1, spec.zoom ?? 1.15);
  const fw = Math.round(sw / z / 2) * 2, fh = Math.round(sh / z / 2) * 2;
  const [fx, fy] = spec.focus ?? [0.5, 0.5];
  const fxp = Math.max(0, Math.min(sw - fw, Math.round(fx * sw - fw / 2))), fyp = Math.max(0, Math.min(sh - fh, Math.round(fy * sh - fh / 2)));
  const cardW = W, cardH = Math.round((W * fh) / fw / 2) * 2;
  return `[0:v]fps=${FPS},split[a][b];`
    + `[a]crop=${cw}:${ch}:${x}:${y},scale=${Math.round(W / 4)}:${Math.round(H / 4)},boxblur=12:2,scale=${W}:${H},eq=brightness=-0.12:saturation=1.1[bg];`
    + `[b]crop=${fw}:${fh}:${fxp}:${fyp},scale=${cardW}:${cardH}:flags=lanczos[fg];`
    + `[bg][fg]overlay=0:(H-h)/2,setsar=1`;
}

/** One frame (mid-line, or at the habit beat) cut 9:16 like the video will, for the chooser. */
async function thumb(spec: BiteSpec, src: string): Promise<string> {
  const dir = path.join(CACHE, "thumbs");
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `${spec.id}.jpg`);
  const at = spec.in + (spec.beat ?? (spec.out - spec.in) * 0.55);
  const sig = JSON.stringify([fs.statSync(src).mtimeMs, at, spec.focus, spec.zoom, spec.fit]);
  const stamp = out + ".source";
  if (!fs.existsSync(out) || !fs.existsSync(stamp) || fs.readFileSync(stamp, "utf-8") !== sig) {
    const [sw, sh] = displaySize(src);
    const [W, H] = [216, 384];
    const vf = spec.fit === "card" ? cardFilter(spec, sw, sh, W, H) : coverFilter(spec, sw, sh, W, H);
    // Async: the wizard asks for a strip of these at once, and a render may be running.
    await run(FFMPEG_PATH!, ["-y", "-v", "error", "-ss", String(at), "-i", src, "-filter_complex", vf, "-frames:v", "1", "-q:v", "3", out]);
    fs.writeFileSync(stamp, sig);
  }
  return out;
}

const run = promisify(execFile);

/** The bite's voice: trimmed, monoâ†’stereo, loudness-matched so every person sits at the same level. */
function extractVoice(spec: BiteSpec, src: string): string {
  fs.mkdirSync(CACHE, { recursive: true });
  const out = path.join(CACHE, `${spec.id}.wav`);
  const sig = `${fs.statSync(src).mtimeMs}|${spec.in}|${spec.out}`;
  const stamp = out + ".source";
  if (!fs.existsSync(out) || !fs.existsSync(stamp) || fs.readFileSync(stamp, "utf-8") !== sig) {
    // Into a temp file, then renamed: a failed run never leaves a half-written voice behind.
    const tmp = path.join(CACHE, `${spec.id}.tmp.wav`);
    ffmpegSync(["-y", "-v", "error", "-ss", String(spec.in), "-i", src, "-t", String(spec.out - spec.in), "-vn",
      "-af", "highpass=f=90,loudnorm=I=-16:TP=-1.5:LRA=9,aresample=48000", "-ac", "2", tmp], `cut the voice of ${spec.id} (${spec.file})`);
    fs.renameSync(tmp, out);
    fs.writeFileSync(stamp, sig);
  }
  return out;
}
