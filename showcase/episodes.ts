// ----------------------------------------------------------------
// 🎬 The four episodes. Each one is a tiny story on the same spine:
//
//   PERSON  → a real person says a line about HabitBeast (People/)
//   LOG IT  → the real app: a habit gets logged on Iggs' phone (AppShots/)
//   BEAST   → the monster those habits feed, on stage (the app's rigs)
//   PLAY    → what you do with him (D20, battles, the dig)
//   PERSON  → a closing line, and the end card lands over it
//
//   meet    Meet Your Beast — the overview: intro → pick yours → he
//           grows → it's a real app → a taste of the games → closer.
//   glowup  Glow Up — opener → a real walk → every unlock in order,
//           LV 1 → LV 62 Iggs, then the real LV 62 Iggs on the phone.
//   fight   Habits Win Fights — a real swim → add + log Swimming → his
//           swim move lands the knockout → closer.
//   d20     Roll Ze D20 — intro → a habit → the daily roll → nat 20, slug
//           rain → a bounty on a habit → into the water → closer.
//
// The people are the one choice left: each episode has a few person
// SLOTS (intro, closer, a walk or swim B-roll), each taking any bite of
// the right kind from People/people.json. The wizard shows them as
// thumbnails; a slot left on Auto picks by seed (the best takes twice as
// often), never re-using a take another slot already has. Everything else
// is fixed: speed (1.25×), the hero (Iggs, showcase/hero.ts), the phone
// footage. The seed also varies the small things (dance, rival, turns).
// ----------------------------------------------------------------
import * as path from "path";
import { mulberry32, hashSeed } from "../utils/rng";
import { skinAccent } from "../d20/render";
import { DEFAULT_CTA } from "../constants";
import { PEOPLE_FOOTAGE_DIR } from "../config";
import { loadPeople, Bite, BiteKind } from "./people";
import { buildPersonShot, PersonShotOpts } from "./personShot";
import { loadAppShots, shotById, AppShot } from "./appShots";
import { buildPhoneClip } from "./phoneClip";
import { buildOutro } from "./appFrame";
import { buildLineupScene, buildGlowScene } from "./beastScene";
import { buildBattleScene } from "./battleScene";
import { buildD20Scene } from "./d20Scene";
import { HERO } from "./hero";
import type { Segment } from "./encode";
import { sfx, cues, AudioCue } from "./sfx";

export type EpisodeId = "meet" | "glowup" | "fight" | "d20";

export const EPISODES: { id: EpisodeId; title: string; story: string }[] = [
  { id: "meet", title: "Meet Your Beast", story: "Intro → pick your beast → habits grow him → the real app → D20, battles, the dig → closer: get it." },
  { id: "glowup", title: "Glow Up", story: "Opener → a real walk, logged → plain LV 1 Iggy unlocks everything up to LV 62 → the real Iggs on the phone → closer." },
  { id: "fight", title: "Habits Win Fights", story: "A real swim → Swimming added and logged → his swim move lands the knockout → closer." },
  { id: "d20", title: "Roll Ze D20", story: "Intro → a habit → the daily D20 rolls a nat 20 → bounty posted → a real swim → closer." },
];

const TEMPO = 1.25;
const MICHAEL = { name: "MICHAEL", role: "MADE HABIT BEAST" };

// ---------------------------------------------------------------- The cast

/** A person slot in an episode: which bites can fill it, and its best takes. */
export interface SlotDef {
  key: string;
  label: string;
  hint: string;
  accepts: (b: Bite) => boolean;
  /** The best takes for this beat: twice as likely when the slot is on Auto. */
  prefer: string[];
  /** Can be left out ("none"). */
  optional?: boolean;
  /** What the slot does when the wizard doesn't say (default "auto"). */
  initial?: "auto" | "none";
}

export const says = (...kinds: BiteKind[]) => (b: Bite) => kinds.includes(b.kind);
const doing = (habit: string) => (b: Bite) => b.kind === "habit" && b.habit === habit;

const INTRO = (prefer: string[]): SlotDef =>
  ({ key: "intro", label: "Intro", hint: "Says hi. Michael gets the name tag.", accepts: says("intro"), prefer });
const CLOSER = (prefer: string[]): SlotDef =>
  ({ key: "closer", label: "Closer", hint: "Says go get it. The end card lands halfway through the line.", accepts: says("cta"), prefer });
const WALK = (initial: "auto" | "none"): SlotDef =>
  ({ key: "walk", label: "Walk", hint: "A real walk, ticked off by the app's Walking chip, just before it's logged on the phone.",
    accepts: doing("Walking"), prefer: ["walk-skeleton", "walk-shallows"], optional: true, initial });
const SWIM = (prefer: string[]): SlotDef =>
  ({ key: "swim", label: "Swim", hint: "A real swim. The app's Swimming chip ticks as it lands.", accepts: doing("Swimming"), prefer });

export const SLOTS: Record<EpisodeId, SlotDef[]> = {
  meet: [
    INTRO(["michael-intro-tube", "michael-intro-rim", "michael-intro-beach"]),
    CLOSER(["michael-cta-tube", "michael-cta-ferns", "michael-cta-grin"]),
  ],
  glowup: [
    { key: "open", label: "Opener", hint: "Someone who uses it every day, or Michael saying hi.", accepts: says("testimonial", "intro"), prefer: ["swimmer-everyday"] },
    WALK("auto"),
    CLOSER(["swimmer-cta-selfie", "swimmer-cta-track", "michael-cta-whisper"]),
  ],
  fight: [
    SWIM(["swim-handstand", "swim-broll"]),
    CLOSER(["swimmer-woo", "swimmer-cta-water"]),
  ],
  d20: [
    INTRO(["michael-intro-volcano", "michael-intro-rim", "michael-intro-ferns"]),
    WALK("none"),                          // the episode already has a swim; a walk is there if you want it
    SWIM(["swim-broll", "swim-wade", "swim-armsout"]),
    CLOSER(["michael-wet-cta"]),           // he wades out of the sea: made for right after the swim
  ],
};

/** What the wizard sends: slot key → a bite id, "auto" or "none". Missing slots take their initial. */
export type CastChoice = Record<string, string>;
export type Cast = Record<string, Bite | null>;

/** Two bites are the same take when they overlap in the same clip (swimmer-everyday sits inside swimmer-woo). */
const sameTake = (a: Bite, b: Bite) => a.file === b.file && a.in < b.out && b.in < a.out;

function weighted(pool: Bite[], prefer: string[], rng: () => number): Bite {
  const w = pool.map(b => (prefer.includes(b.id) ? 2 : 1));
  let r = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) if ((r -= w[i]) < 0) return pool[i];
  return pool[pool.length - 1];
}

/** Fill the episode's slots: picks first (as given), then Auto slots by seed, around the takes already in. */
export function resolveCast(id: EpisodeId, seed: number, choice: CastChoice = {}): Cast {
  return resolveSlots(SLOTS[id], seed, choice, `cast:${id}`, id);
}

/** Fill any set of person slots (an episode's, a Lab Report's): picks first, then Auto by seed. `salt` keeps each production's rolls its own. */
export function resolveSlots(slots: SlotDef[], seed: number, choice: CastChoice, salt: string, id: string): Cast {
  const people = loadPeople();
  const rng = mulberry32((seed ^ hashSeed(salt)) >>> 0);
  const cast: Cast = {};
  const taken: Bite[] = [];
  for (const s of slots) {
    const want = choice[s.key];
    if (!want || want === "auto") continue;
    if (want === "none") {
      if (!s.optional) throw new Error(`${s.label} can't be left out of ${id}.`);
      cast[s.key] = null;
      continue;
    }
    const b = people.find(p => p.id === want);
    if (!b) throw new Error(`People/people.json has no bite "${want}" (or its clip is missing from ${PEOPLE_FOOTAGE_DIR}).`);
    if (!s.accepts(b)) throw new Error(`"${want}" can't play ${s.label} in ${id}.`);
    cast[s.key] = b;
    taken.push(b);
  }
  for (const s of slots) {
    if (s.key in cast) continue;
    if ((choice[s.key] ?? s.initial ?? "auto") === "none") { cast[s.key] = null; continue; }
    const pool = people.filter(b => s.accepts(b) && !taken.some(t => sameTake(t, b)));
    if (!pool.length) {
      if (s.optional) { cast[s.key] = null; continue; }
      throw new Error(`No bite left for ${s.label} in ${id}: add one to People/people.json.`);
    }
    const b = weighted(pool, s.prefer, rng);
    cast[s.key] = b;
    taken.push(b);
  }
  return cast;
}

/** The slots as the wizard shows them: every bite each one can take, best takes first. */
export function castOptions(id: EpisodeId) {
  return slotOptions(SLOTS[id]);
}

export function slotOptions(slots: SlotDef[]) {
  const people = loadPeople();
  return slots.map(s => {
    const rank = (b: Bite) => { const i = s.prefer.indexOf(b.id); return i < 0 ? s.prefer.length : i; };
    return {
      key: s.key, label: s.label, hint: s.hint, optional: !!s.optional, initial: s.initial ?? "auto",
      options: people.filter(s.accepts).sort((a, b) => rank(a) - rank(b)).map(b => ({
        id: b.id, person: b.person, kind: b.kind, habit: b.habit ?? null, line: b.line ?? null,
        seconds: Math.round(b.duration * 10) / 10, note: b.note ?? null, best: s.prefer.includes(b.id),
      })),
    };
  });
}

// ---------------------------------------------------------------- Building

export interface EpisodeCtx { W: number; H: number; fps: number; seed: number }
export interface BuiltEpisode {
  segments: Segment[];
  describe: string;
  /** Who played each slot (bite ids; null = left out), so a reroll can keep them. */
  cast: Record<string, string | null>;
}

export async function buildEpisode(id: EpisodeId, c: EpisodeCtx, choice: CastChoice = {}): Promise<BuiltEpisode> {
  const cast = resolveCast(id, c.seed, choice);
  const shots = await loadAppShots();
  const shot = (sid: string): AppShot => {
    const s = shotById(shots, sid);
    if (!s) throw new Error(`AppShots/shots.json has no shot "${sid}" on disk.`);
    return s;
  };
  const kit: Kit = { ...c, lab: HERO.lab, accent: skinAccent(HERO.lab), shot, shots, cast };
  const ep = await ({ meet, glowup, fight, d20 })[id](kit);
  const ids = Object.fromEntries(Object.entries(cast).map(([k, b]) => [k, b?.id ?? null]));
  const who = Object.entries(ids).map(([k, b]) => `${k} ${b ?? "—"}`).join(" · ");
  return { segments: ep.segments, describe: `${ep.describe} | ${who}`, cast: ids };
}

type Kit = EpisodeCtx & { lab: typeof HERO.lab; accent: string; shot: (id: string) => AppShot; shots: AppShot[]; cast: Cast };

const need = (k: Kit, key: string): Bite => {
  const b = k.cast[key];
  if (!b) throw new Error(`The ${key} slot is empty.`);
  return b;
};

/** The sea under muted B-roll (a long take with no talking; 113 s, so each slot gets its own stretch). */
function sea(from = 20, gain = 0.35): AudioCue {
  return { file: path.join(PEOPLE_FOOTAGE_DIR, "20260916_061321.mp4"), at: 0, from, gain };
}

/** What the bite says out loud (the checked line, else Whisper's words), for not saying it twice on screen. */
const said = (b: Bite) => (b.line ?? b.words.map(w => w.w).join(" ")).toLowerCase();

/** Someone saying their line. Michael's intros get the name tag, minus what the caption already says. */
function lineShot(k: Kit, b: Bite) {
  let nameTag: PersonShotOpts["nameTag"];
  if (b.person === "michael" && b.kind === "intro") {
    const name = said(b).includes("michael") ? "" : MICHAEL.name;
    const role = said(b).includes("creator") ? "" : MICHAEL.role;
    if (name || role) nameTag = { name, role };
  }
  return buildPersonShot({ W: k.W, H: k.H, fps: k.fps, bite: b, nameTag });
}

/** The closing person: the end card lands halfway through the line, with at least 1.4 s left to read it.
 *  It names the stores only when the line doesn't ("…on iOS and Android" mostly does). */
function closerShot(k: Kit, b: Bite) {
  const w = b.words;
  const mid = w.length ? (w[0].s + w[w.length - 1].e) / 2 : b.duration - 2;
  const at = Math.max(0.6, Math.min(b.duration - 1.4, mid));
  const stores = !/\b(ios|android)\b/.test(said(b));
  return buildPersonShot({ W: k.W, H: k.H, fps: k.fps, bite: b, cta: { text: DEFAULT_CTA, at, accent: k.accent, stores } });
}

/** XP on the app's chip over habit B-roll: the same as logging it on Iggs' phone. */
const HABIT_XP: Record<string, number> = { Walking: 5, Swimming: 3 };

/** Habit B-roll: the app's chip ticks as the real habit lands (the bite's `beat`); the sea under a muted take. */
function habitShot(k: Kit, b: Bite, seaFrom: number, stickers?: (chipAt: number) => PersonShotOpts["stickers"]) {
  const at = b.beat ?? 0.3;
  return buildPersonShot({
    W: k.W, H: k.H, fps: k.fps, bite: b,
    ambient: (b.gain ?? 1) <= 0 ? sea(seaFrom) : null,
    chip: { name: b.habit ?? "Habit", cat: "exercise", at, xp: HABIT_XP[b.habit ?? ""] ?? 5 },
    stickers: stickers?.(at),
  });
}

/** Walk logged on Iggs' Home: the sheet's LOG chip, the sheet closes, +XP into his card. */
function walkLog(k: Kit, hook: [string, string?], dive: boolean, flashIn = true) {
  const walk = k.shot("bio-habit-walk");
  const from = 0.6;                       // the shot's tap is at 1.3 (after trimStart)
  const tapAt = (walk.tap?.t ?? 1.3) - from;
  return buildPhoneClip({
    W: k.W, H: k.H, fps: k.fps, lab: k.lab, flashIn,
    cuts: [{ shot: walk, from, dur: 2.3 }],
    hook, lineAt: tapAt + 0.6,
    taps: [{ x: walk.tap!.x, y: walk.tap!.y, at: tapAt }],
    xp: { at: tapAt + 0.55, x: walk.tap!.x, y: walk.tap!.y, label: "+5 XP" },
    dive,
  });
}

type Built = { segments: Segment[]; describe: string };

// ---------------------------------------------------------------- Meet Your Beast

async function meet(k: Kit): Promise<Built> {
  const { W, H, fps, seed } = k;
  const intro = lineShot(k, need(k, "intro"));
  const lineup = await buildLineupScene({ W, H, fps, seed, tempo: TEMPO, lab: k.lab });
  const glow = await buildGlowScene({ W, H, fps, seed, tempo: TEMPO, lab: k.lab, length: "short" });
  const log = await walkLog(k, ["IT'S A REAL APP"], false);
  // A taste of the games: real captures, one beat each.
  const games = await Promise.all([
    // The die is tapped at ~3.4s; ROLLED 14 · LAB GOSSIP lands at ~4s.
    buildPhoneClip({ W, H, fps, lab: k.lab, enter: false, cuts: [{ shot: k.shot("bio-d20-gossip"), from: 3.0, dur: 1.7 }], hook: ["ROLL ZE D20"] }),
    buildPhoneClip({ W, H, fps, lab: k.lab, enter: false, cuts: [{ shot: k.shot("chem-battletape"), from: 0.2, dur: 1.4 }], hook: ["BATTLE YOUR FRIENDS"] }),
    buildPhoneClip({ W, H, fps, lab: k.lab, enter: false, cuts: [{ shot: k.shot("steam-dig"), from: 0.5, dur: 1.3 }], hook: ["DIG FOR GEAR"] }),
  ]);
  const outro = closerShot(k, need(k, "closer"));
  return {
    segments: [intro, lineup, glow, log, ...games, outro],
    describe: `intro → ${lineup.describe} → ${glow.describe} → walk logged → D20 / battle / dig → closer`,
  };
}

// ---------------------------------------------------------------- Glow Up

async function glowup(k: Kit): Promise<Built> {
  const { W, H, fps, seed } = k;
  const open = lineShot(k, need(k, "open"));
  const walk = k.cast.walk ? habitShot(k, k.cast.walk, 45) : null;
  const log = await walkLog(k, ["HABITS GROW YOUR BEAST"], false);
  const glow = await buildGlowScene({ W, H, fps, seed, tempo: TEMPO, lab: k.lab, length: "full" });
  const real = await buildPhoneClip({
    W, H, fps, lab: k.lab, cuts: [{ shot: k.shot("bio-home-lv62"), from: 0.4, dur: 2.2 }],
    hook: ["SAME BEAST, REAL APP"],
  });
  const outro = closerShot(k, need(k, "closer"));
  const segments: Segment[] = walk ? [open, walk, log, glow, real, outro] : [open, log, glow, real, outro];
  return { segments, describe: `opener → ${walk ? "walk → " : ""}walk logged → ${glow.describe} → real Iggs → closer` };
}

// ---------------------------------------------------------------- Habits Win Fights

async function fight(k: Kit): Promise<Built> {
  const { W, H, fps, seed } = k;
  const swim = habitShot(k, need(k, "swim"), 20);
  // Add Swimming from the catalog: its card names the battle move it brings.
  const catalog = k.shot("bio-catalog-swim");
  const addFrom = (catalog.tap?.t ?? 10) - 1.5;
  const add = await buildPhoneClip({
    W, H, fps, lab: k.lab, cuts: [{ shot: catalog, from: addFrom, dur: 2.4 }],
    hook: ["ADD A HABIT, GET A MOVE"],
    taps: [{ x: catalog.tap!.x, y: catalog.tap!.y, at: 1.5 }],
  });
  // Log the swim (pick 30m, tap again to log), then the HABIT COMBO it earned, then into his card.
  const swimLog = k.shot("bio-swim-log");
  const combo = k.shot("bio-swim-combo");
  const logFrom = 1.6;                    // select at 2.1, log at 3.3 (after trimStart)
  const log = await buildPhoneClip({
    W, H, fps, lab: k.lab,
    cuts: [{ shot: swimLog, from: logFrom, dur: 2.2 }, { shot: combo, from: 0.5, dur: 1.5 }],
    hook: ["LOG ZE SWIM"],                 // the app says HABIT COMBO! itself
    taps: [{ x: 872, y: 1733, at: 2.1 - logFrom }, { x: 872, y: 1733, at: 3.3 - logFrom }],
    dive: true,
    flashIn: true,
  });
  log.audio = [...(log.audio ?? []), ...cues(sfx("habitComplete", 3.3 - logFrom + 0.1))];
  const battle = await buildBattleScene({
    W, H, fps, seed, rng: mulberry32(seed ^ 0xf1647), tempo: TEMPO, lab: k.lab, turns: 3,
    hero: { monsterId: HERO.monsterId, outfit: HERO.outfit, name: HERO.name, spec: HERO.spec, tier: HERO.tier }, winner: "left",
    heroMoves: { first: "daily_splash", finisher: "daily_splash" }, heroCategory: "exercise",
    headline: "BATTLE YOUR FRIENDS", subtext: "", poweredBy: false, stickerSize: 56,
    finisherSticker: "KO! FROM HIS SWIM HABIT",
  });
  const outro = closerShot(k, need(k, "closer"));
  return { segments: [swim, add, log, battle, outro], describe: `swim → Swimming added → swim logged + combo → ${battle.describe} → closer` };
}

// ---------------------------------------------------------------- Roll Ze D20

async function d20(k: Kit): Promise<Built> {
  const { W, H, fps, seed } = k;
  const intro = lineShot(k, need(k, "intro"));
  const walk = k.cast.walk ? habitShot(k, k.cast.walk, 60) : null;
  const log = await walkLog(k, ["FINISH A HABIT"], true);   // …and the next shot's headline finishes it: ROLL ZE D20
  const roll = await buildD20Scene({
    W, H, fps, mode: k.lab, faces: [20], seed, tempo: TEMPO, monster: HERO.monsterId, outfit: HERO.outfit,
    headline: "ROLL ZE D20", subtext: "", assistant: true, cta: "",
  });
  const bounty = await buildOutro({
    W, H, fps, lab: k.lab, accent: k.accent, shots: k.shots, rng: mulberry32(seed ^ 0xb0), cta: "",
    copy: { hook: ["", ""] }, bounty: true,
  });
  const swimBite = need(k, "swim");
  const swim = habitShot(k, swimBite, 30, at => [
    { text: "BOUNTY DONE · +1 BRAIN SLUG", at: Math.min(at + 0.6, swimBite.duration - 0.9), size: 46, paper: "#FFE566", tilt: 3 },
  ]);
  const outro = closerShot(k, need(k, "closer"));
  const segments: Segment[] = [intro];
  if (walk) segments.push(walk);
  segments.push(log, roll);
  if (bounty) segments.push(bounty);
  segments.push(swim, outro);
  return { segments, describe: `intro → ${walk ? "walk → " : ""}walk logged → ${roll.describe} → bounty → swim → closer` };
}
