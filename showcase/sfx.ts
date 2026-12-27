// ----------------------------------------------------------------
// The app's own sound effects, for the video's audio track. Files are read
// live from ../habitBeast/src/assets/audio; each key carries the volume (and
// pitch) the app plays it at (sfx.* in habitBeast/src/utils/audio.ts), so a
// level-up sounds in the video exactly as it does on the phone.
//
// Scenes return AudioCues on their Segment; encodeSegments mixes them with the
// people's voices into the final track (showcase/encode.ts).
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { APP_DIR } from "../config";

/** One sound on the timeline. */
export interface AudioCue {
  /** Absolute path to the audio (or video) file. */
  file: string;
  /** Seconds into the segment it belongs to. */
  at: number;
  /** Linear gain (default 1). */
  gain?: number;
  /** Seconds into the file to start from (default 0). */
  from?: number;
  /** Seconds to play (default: the whole file). */
  dur?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** Playback rate: pitch and speed together, like the app's pitchRate. */
  rate?: number;
}

const AUDIO_DIR = path.join(APP_DIR, "src", "assets", "audio");

/** key → [folder/file, app volume, app pitchRate]. */
const SFX = {
  tapChip: ["ui/tap_chip.mp3", 1],
  tapPrimary: ["ui/tap_primary.mp3", 1],
  modalOpen: ["ui/modal_open.mp3", 1],
  labAssistant: ["ui/lab_assistant.mp3", 0.75],
  habitComplete: ["gameplay/habit_complete.mp3", 0.5],
  tierUnlock: ["gameplay/tier_unlock.mp3", 1],
  levelUp: ["gameplay/level_up.mp3", 1],
  newActionEarned: ["gameplay/new_action_earned.mp3", 1],
  clothingEquip: ["gameplay/clothing_equip.mp3", 1],
  brainSwap: ["gameplay/brain_swap.mp3", 1],
  monsterWelcome: ["gameplay/monster_welcome.mp3", 0.8],
  monsterGrumble: ["gameplay/monster_grumble.mp3", 0.75],
  monsterQuestion: ["gameplay/monster_question.mp3", 0.8],
  bubbles: ["gameplay/bubbles_popping.mp3", 0.7],
  sweep: ["gameplay/sweep.mp3", 0.55],
  steamHiss: ["gameplay/steam_hiss.mp3", 0.6],
  friendAdded: ["gameplay/friend_added.mp3", 1],
  challengeSent: ["gameplay/challenge_sent.mp3", 0.9],
  attack: ["battle/attack_base.mp3", 1],
  crit: ["battle/crit_hit.mp3", 1],
  heal: ["battle/heal_apply.mp3", 1],
  shield: ["battle/shield_apply.mp3", 1],
  victory: ["battle/battle_victory.mp3", 1],
  defeat: ["battle/battle_defeat.mp3", 0.5],
} as const satisfies Record<string, readonly [string, number, number?]>;

export type SfxKey = keyof typeof SFX;

/** The app plays its sounds over silence; under a voice track they need ~6 dB more to read. */
const SFX_BOOST = 2.0;

/** A cue for one of the app's sounds at `at` seconds (gain scales the app's own volume). */
export function sfx(key: SfxKey, at: number, opts: { gain?: number; rate?: number } = {}): AudioCue | null {
  const [rel, vol, rate] = SFX[key] as readonly [string, number, number?];
  const file = path.join(AUDIO_DIR, rel);
  if (!fs.existsSync(file)) return null;
  return { file, at, gain: vol * SFX_BOOST * (opts.gain ?? 1), rate: opts.rate ?? rate };
}

/** The app's battle sound for an action (sfx.battleAction): crits and specials hit hardest. */
export function battleActionSfx(type: string, crit: boolean, at: number): AudioCue | null {
  if (crit) return sfx("crit", at);
  switch (type) {
    case "attack": return sfx("attack", at);
    case "defense": return sfx("shield", at);
    case "heal": return sfx("heal", at);
    case "buff": return sfx("newActionEarned", at, { rate: 0.9, gain: 0.8 });
    case "special": return sfx("crit", at, { rate: 0.85 });
  }
  return sfx("attack", at);
}

/** The Home D20's rattle (the app's d20 tap: three quick chip taps). */
export function diceRattle(at: number): AudioCue[] {
  return [sfx("tapChip", at, { gain: 0.7 }), sfx("tapChip", at + 0.07, { gain: 0.5 }), sfx("tapChip", at + 0.15, { gain: 0.35 })].filter(Boolean) as AudioCue[];
}

/** Drops nulls (sounds missing from the app checkout) so scenes can push sfx() results straight in. */
export function cues(...list: (AudioCue | AudioCue[] | null | undefined)[]): AudioCue[] {
  return list.flat().filter((c): c is AudioCue => !!c);
}
