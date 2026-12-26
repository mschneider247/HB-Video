// ----------------------------------------------------------------
// Random rig outfits, picked from the app's own Closet catalog.
//
// Replaces utils/autoModel.ts for the rig videos: instead of scanning the
// public/ PNG folders and guessing slots, it reads every {id, slot} entry the
// app exports from src/constants/clothing.ts and keeps only the items the app
// has art for on this monster (getClothingImage etc.), so new gear (emerald
// blades, Bonder's grille, sleeved tops) shows up with no edits here.
// ----------------------------------------------------------------
import type { SkiaRuntime } from "./appRig";
import type { RigMood, RigOutfit } from "./host";
import { pick } from "../utils/rng";

export interface RigMonster { id: string; name: string; big: boolean }

/** The app's species that move (its live rigs), in species order. */
export function rigRoster(rt: SkiaRuntime): RigMonster[] {
  const { rig } = rt;
  return (rig.monsters.MONSTERS as { id: string; name: string }[])
    .filter(m => rig.outfit.isRigged(m.id))
    .map(m => ({ id: m.id, name: m.name, big: rig.rigs.rigSizeGroup(m.id) === "Big" }));
}

/** Looks a monster up by app id ('11') or name ('bonder', 'Iggy'). */
export function findMonster(rt: SkiaRuntime, key: string | undefined | null): RigMonster | null {
  if (!key) return null;
  const k = String(key).toLowerCase();
  return rigRoster(rt).find(m => m.id === k || m.name.toLowerCase() === k) ?? null;
}

type Slot = "base" | "hat" | "body" | "pants" | "shoes" | "rollerblade" | "bottom" | "beard" | "cape" | "wig" | "mainHand" | "mustache";

const SLOT_CHANCE: Record<Slot, number> = {
  hat: 0.55, body: 0.85, pants: 0.75, shoes: 0.6, rollerblade: 0.2, bottom: 0.12, beard: 0.18,
  cape: 0.35, wig: 0.22, mainHand: 0.7, base: 0.45, mustache: 0.18,
};
/** Body swaps (Closet LIMBS / EYES): rare, so a swap reads as a surprise. */
const LIMB_CHANCE = 0.1;
const EYES_CHANCE = 0.1;

const catalogCache = new WeakMap<object, Map<string, Set<string>>>();

/** Every {id, slot} entry the app's clothing module exports, by slot. */
function catalogBySlot(rt: SkiaRuntime): Map<string, Set<string>> {
  let cached = catalogCache.get(rt.rig);
  if (cached) return cached;
  cached = new Map();
  for (const value of Object.values(rt.rig.clothing)) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      if (item && typeof item === "object" && typeof (item as any).id === "string" && typeof (item as any).slot === "string") {
        const slot = (item as any).slot as string;
        if (!cached.has(slot)) cached.set(slot, new Set());
        cached.get(slot)!.add((item as any).id);
      }
    }
  }
  catalogCache.set(rt.rig, cached);
  return cached;
}

/** The items the app has art for on this monster, per slot. */
export function wardrobeFor(rt: SkiaRuntime, monsterId: string): Record<Slot, string[]> {
  const { rig } = rt;
  const C = rig.clothing, M = rig.monsters;
  const cat = catalogBySlot(rt);
  const out = {} as Record<Slot, string[]>;
  for (const slot of Object.keys(SLOT_CHANCE) as Slot[]) {
    const ids = [...(cat.get(slot) ?? [])];
    out[slot] = ids.filter(id => {
      if (slot === "mustache") return M.getMustacheImage(monsterId, "happy", id, "full") != null;
      return C.getClothingImage(monsterId, id, slot, "full") != null;
    }).sort();
  }
  return out;
}

export interface OutfitOpts {
  /** Prefer items not in this set (so a squad doesn't share a hat); adds what it picks. */
  used?: Set<string>;
  /** Force a ride: 'blades' | 'board' | 'none'. */
  ride?: "blades" | "board" | "none";
  /** Force something in the hand (true) or an empty hand (false). */
  holding?: boolean;
  /** Allow limb / eye swaps (default true). */
  swaps?: boolean;
  /** Fixed items by slot (e.g. {rollerblade: 'emeraldRollerblades'}). */
  fixed?: RigOutfit;
}

/** A random outfit for one monster (pure given `rng`). */
export function randomOutfit(rt: SkiaRuntime, monsterId: string, rng: () => number, opts: OutfitOpts = {}): RigOutfit {
  const { rig } = rt;
  const ward = wardrobeFor(rt, monsterId);
  const used = opts.used;
  const fresh = (items: string[]): string | undefined => {
    if (!items.length) return undefined;
    const avail = used ? items.filter(i => !used.has(i)) : items;
    const chosen = pick(avail.length ? avail : items, rng);
    used?.add(chosen);
    return chosen;
  };
  const roll = (slot: Slot) => (rng() < SLOT_CHANCE[slot] ? fresh(ward[slot]) : undefined);
  const outfit: RigOutfit = {};

  // Feet and rides: blades or a board replace shoes (the app rides them).
  const ride = opts.ride ?? (rng() < SLOT_CHANCE.rollerblade ? "blades" : rng() < SLOT_CHANCE.bottom ? "board" : "none");
  if (ride === "blades") outfit.rollerblade = fresh(ward.rollerblade);
  else if (ride === "board") outfit.bottom = fresh(ward.bottom.filter(id => !!rig.rigs.getRigRide({ bottom: id })));
  if (!outfit.rollerblade && ride !== "board") outfit.shoes = roll("shoes");
  if (ride === "board" && rng() < 0.5) outfit.shoes = fresh(ward.shoes);

  for (const slot of ["base", "hat", "body", "pants", "beard", "cape", "wig", "mustache"] as Slot[]) {
    const id = roll(slot);
    if (id) (outfit as any)[slot] = id;
  }
  const holding = opts.holding ?? rng() < SLOT_CHANCE.mainHand;
  if (holding) outfit.mainHand = fresh(ward.mainHand);

  // Swaps: another species of the same size group lends an arm, a leg or its eyes.
  if (opts.swaps !== false) {
    const big = rig.rigs.rigSizeGroup(monsterId);
    const donors = rigRoster(rt).filter(m => m.id !== monsterId && rig.rigs.rigSizeGroup(m.id) === big && rig.rigs.rigLimbDonorReady(m.id)).map(m => m.id);
    if (donors.length) {
      for (const limb of ["mainArm", "offArm", "mainLeg", "offLeg"] as const) {
        if (rng() < LIMB_CHANCE) outfit[limb] = pick(donors, rng);
      }
      if (rng() < EYES_CHANCE) outfit.eyes = pick(donors, rng);
    }
  }
  return { ...cleanOutfit(outfit), ...(opts.fixed ?? {}) };
}

function cleanOutfit(o: RigOutfit): RigOutfit {
  const out: RigOutfit = {};
  for (const [k, v] of Object.entries(o)) if (v) (out as any)[k] = v;
  return out;
}

/** The app's ride for an outfit, as rigIdle's RigIdleRide (rolling off screen right). */
export function rideFor(rt: SkiaRuntime, monsterId: string, outfit: RigOutfit, canRoll = true): any {
  return rt.rig.idle.rigIdleRide(monsterId, outfit, canRoll);
}

/** The app's stroll for a monster on foot (null on a ride). */
export function strollFor(rt: SkiaRuntime, monsterId: string, outfit: RigOutfit): any {
  return rt.rig.idle.rigIdleStroll(monsterId, outfit);
}

export const MOODS: RigMood[] = ["excited", "happy", "okay", "sad", "upset"];

/** Display name of a library move ("tPose" → "T-POSE", "megaBurp" → "MEGA BURP"). */
export function moveLabel(name: string): string {
  const special: Record<string, string> = {
    tPose: "T-POSE", antiGrav: "ANTI-GRAVITY", eyeRoll: "EYE ROLL", footTap: "FOOT TAP", tada: "TA-DA!",
    megaBurp: "MEGA BURP", powerUp: "POWER UP", rideRoll: "ROLL OUT", rideTrick: "KICKFLIP",
    zombie: "ZOMBIE SHUFFLE", haymaker: "HAYMAKER", secret: "SECRET FORMULA", combo: "HABIT COMBO",
    orb: "ARCANE ORB", paint: "PAINT SPLASH", shout: "WAR CRY", bubbles: "SOAP BUBBLES", strike: "POWER STRIKE",
    heal: "TONIC", shield: "SHIELD UP", rainbow: "RAINBOW", hops: "BUNNY HOPS", nope: "NOPE",
  };
  return special[name] ?? name.replace(/([A-Z])/g, " $1").toUpperCase();
}

export interface ItemInfo { name: string; slot: string; level: number | null; how: string }

const infoCache = new WeakMap<object, Map<string, ItemInfo>>();

/** A Closet item's display name and how a player earns it (level, ranked wins, a dig milestone …), from the app's catalogs. */
export function itemInfo(rt: SkiaRuntime, id: string): ItemInfo | null {
  let map = infoCache.get(rt.rig);
  if (!map) {
    map = new Map();
    for (const value of Object.values(rt.rig.clothing)) {
      if (!Array.isArray(value)) continue;
      for (const it of value as any[]) {
        if (!it || typeof it.id !== "string" || typeof it.slot !== "string" || map.has(it.id)) continue;
        const level = typeof it.unlockLevel === "number" ? it.unlockLevel : null;
        const how = level != null ? (level > 0 ? `UNLOCKS LV ${level}` : "STARTER GEAR")
          : it.rankedWinsRequired ? `${it.rankedWinsRequired} RANKED WINS`
          : it.friendlyGamesRequired ? `${it.friendlyGamesRequired} FRIENDLY BATTLES`
          : it.stat ? "DIG REWARD"
          : "RARE FIND";
        map.set(it.id, { name: String(it.name ?? it.id), slot: it.slot, level, how });
      }
    }
    infoCache.set(rt.rig, map);
  }
  return map.get(id) ?? null;
}
