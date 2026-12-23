// ----------------------------------------------------------------
// Shared auto-random model builder — extracted from routes/tempo.ts's
// makeCombo (the Tempo Reel route had the only working "build me a random
// monster" logic in the codebase). Split into two steps so all four video
// types can share one filesystem scan instead of each re-reading the asset
// folders on every pick: loadAssetPools() does the I/O once per request,
// pickRandomModel() is a pure function called as many times as needed
// (once for Character Spotlight, 8x for Squad Grid, many times for the
// Fast Montage's rapid-cut combos).
//
// Clothing slot assignment (which item goes in which bucket) comes from
// utils/clothingSlots.ts — the real app's authoritative mapping, also used
// by blink.ts's composeFrame for z-order placement, so both modules agree on
// what every item actually is instead of maintaining two guesses that could
// disagree with each other.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { MONSTERS_DIR } from "../config";
import { BIG_MONSTERS, SMALL_MONSTERS, type Monster } from "../constants";
import type { Mood } from "../blink";
import { pick } from "./rng";
import { type ClothingSlot as ClothingBucket, slotFor } from "./clothingSlots";

export const MOODS: Mood[] = ["happy", "okay", "excited", "sad", "upset"];

// Probability a given slot is filled at all. Chest/pants stay likely so
// monsters look properly dressed rather than bare; hat/beard/rollerblade are
// true accents. Shoes only get rolled when rollerblades didn't win (see
// pickRandomModel) — rollerblades already cover the feet, and a monster on
// rollerblades wouldn't also be riding a skateboard, so picking them skips
// both the shoes slot AND the bottom (ride-on) item entirely.
const SLOT_CHANCE: Record<ClothingBucket, number> = {
  hat: 0.50, chest: 0.85, pants: 0.85, shoes: 0.65, rollerblade: 0.25, beard: 0.25,
};
const BASE_CHANCE = 0.70;     // skin-color recolor overlay (Base/ folder)
const MAIN_HAND_CHANCE = 0.90; // held item
// Body swaps (6.0 Closet ARMS / EYE(S)): borrow a same-size species' arms or
// eyes. Kept rare so a swap reads as a fun surprise, not the default look.
const ARMS_SWAP_CHANCE = 0.20;
const EYES_SWAP_CHANCE = 0.15;

export interface AssetPools {
  validMonsters: Monster[];
  bigByBucket: Record<ClothingBucket, string[]>;
  smallByBucket: Record<ClothingBucket, string[]>;
  bigCapes: string[];   smallCapes: string[];
  bigWigs: string[];    smallWigs: string[];
  bigMustaches: string[]; smallMustaches: string[];
  bigBase: string[];    smallBase: string[];
  bigMainHand: string[]; smallMainHand: string[];
  bottomItems: string[];
  bgImages: string[];
}

function isBig(m: Monster): boolean {
  return (BIG_MONSTERS as readonly string[]).includes(m);
}

/** Scans the asset folders once. Call per-request, then feed the result into
 *  pickRandomModel as many times as needed — avoids redundant fs.readdirSync
 *  calls across e.g. Squad Grid's 8 picks. */
export function loadAssetPools(): AssetPools {
  const allMonsters = [...BIG_MONSTERS, ...SMALL_MONSTERS] as Monster[];
  const validMonsters = allMonsters.filter(m => fs.existsSync(path.join(MONSTERS_DIR, "Monsters", `${m}.png`)));

  function loadClothing(size: "Big" | "Small"): string[] {
    const dir = path.join(MONSTERS_DIR, size);
    if (!fs.existsSync(dir)) return [];
    const single = (f: string) => f.endsWith(".png") && !f.endsWith("Bottom.png") && !f.endsWith("Top.png");
    // Class/ holds the specialization art: paired capes/wigs (handled by
    // loadPaired) plus single-layer hats/bodies (brainCrown, herbalistHat,
    // pressedWhite) that slot into the normal buckets via their "Class/" prefix.
    const classDir = path.join(dir, "Class");
    const classItems = fs.existsSync(classDir) ? fs.readdirSync(classDir).filter(single).map(f => `Class/${f}`) : [];
    return [...fs.readdirSync(dir).filter(single), ...classItems];
  }
  function bucketClothing(items: string[]): Record<ClothingBucket, string[]> {
    const b: Record<ClothingBucket, string[]> = { hat: [], chest: [], pants: [], shoes: [], rollerblade: [], beard: [] };
    for (const item of items) {
      const slot = slotFor(item);
      if (slot) b[slot].push(item);
      // Items with no known slot (shouldn't happen for the current asset
      // set — every file matches CLOTHING_CATALOG) are skipped rather than
      // dumped in a guessed bucket, so a future unrecognized file just
      // doesn't get worn instead of silently miscategorized.
    }
    return b;
  }
  const bigByBucket   = bucketClothing(loadClothing("Big"));
  const smallByBucket = bucketClothing(loadClothing("Small"));

  function loadPaired(size: "Big" | "Small"): { capes: string[]; wigs: string[] } {
    const result = { capes: [] as string[], wigs: [] as string[] };
    const dirs: Array<[string, string]> = [
      [path.join(MONSTERS_DIR, size, "Paired"), ""],
      [path.join(MONSTERS_DIR, size, "Class"),  "Class/"],
    ];
    for (const [dir, prefix] of dirs) {
      if (!fs.existsSync(dir)) continue;
      const files = fs.readdirSync(dir);
      const tops = new Set(files.filter(f => /Top\.png$/i.test(f)).map(f => f.replace(/Top\.png$/i, "")));
      const bots = new Set(files.filter(f => /Bottom\.png$/i.test(f)).map(f => f.replace(/Bottom\.png$/i, "")));
      for (const name of [...tops].filter(n => bots.has(n)).sort()) {
        const full = prefix + name;
        if (/Wig$/i.test(name)) result.wigs.push(full);
        else result.capes.push(full);
      }
    }
    return result;
  }
  const { capes: bigCapes, wigs: bigWigs }     = loadPaired("Big");
  const { capes: smallCapes, wigs: smallWigs } = loadPaired("Small");

  const MOOD_CAPS = ["Happy", "Sad", "Okay", "Excited", "Upset"];
  const KNOWN_MUSTACHES = new Set(["founder", "greenStash", "hairy"]);
  function loadMustaches(size: "Big" | "Small"): string[] {
    const dir = path.join(MONSTERS_DIR, size, "Mouths");
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter(f => f.endsWith(".png"));
    const prefixes = new Set<string>();
    for (const f of files) {
      const name = f.replace(/\.png$/i, "");
      for (const cap of MOOD_CAPS) {
        if (name.endsWith(cap) && name.length > cap.length) {
          prefixes.add(name.slice(0, -cap.length));
          break;
        }
      }
    }
    return [...prefixes].filter(p => KNOWN_MUSTACHES.has(p) && MOOD_CAPS.every(c => files.includes(`${p}${c}.png`)));
  }
  const bigMustaches   = loadMustaches("Big");
  const smallMustaches = loadMustaches("Small");

  function loadFolder(size: "Big" | "Small", sub: string): string[] {
    const dir = path.join(MONSTERS_DIR, size, sub);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith(".png")) : [];
  }
  const bigBase   = loadFolder("Big", "Base");
  const smallBase = loadFolder("Small", "Base");
  const bigMainHand   = loadFolder("Big", "Main");
  const smallMainHand = loadFolder("Small", "Main");

  const bottomDir = path.join(MONSTERS_DIR, "Bottom");
  const bottomItems = fs.existsSync(bottomDir) ? fs.readdirSync(bottomDir).filter(f => f.endsWith(".png")) : [];

  const bgFolder = path.join(MONSTERS_DIR, "Background");
  const bgImages = fs.existsSync(bgFolder)
    ? fs.readdirSync(bgFolder).filter(f => f.endsWith(".png")).map(f => "Background/" + f)
    : [];

  return {
    validMonsters, bigByBucket, smallByBucket, bigCapes, smallCapes, bigWigs, smallWigs,
    bigMustaches, smallMustaches, bigBase, smallBase, bigMainHand, smallMainHand, bottomItems, bgImages,
  };
}

export interface RandomModel {
  monster: Monster;
  mood: Mood;
  bgColor: string;
  backgroundImage?: string;
  clothing: string[];
  cape?: string;
  wig?: string;
  bottom?: string;
  mustache?: string;
  base?: string;
  mainHand?: string;
  /** Body swaps: same-size donor species whose arms / eyes are drawn instead. */
  armsFrom?: Monster;
  eyesFrom?: Monster;
}

/** Pure — picks a random monster + outfit from already-loaded pools. Always
 *  prefers one of the illustrated backgrounds over a flat color when any
 *  exist — flat colors are only a fallback for a missing/empty Background/
 *  folder. */
export function pickRandomModel(
  pools: AssetPools, rng: () => number,
  opts: { monsterPool?: Monster[]; usedItems?: Set<string> } = {},
): RandomModel {
  const monsterPool = opts.monsterPool ?? pools.validMonsters;

  const monster = pick(monsterPool, rng);
  const mood = pick(MOODS, rng);

  // When the caller is tracking items already used elsewhere (e.g. Squad
  // Grid, so 8 monsters don't end up in the same hat), prefer an item this
  // Set hasn't seen yet; fall back to the full pool once every option in it
  // has already been used, rather than leaving the slot empty.
  const used = opts.usedItems;
  const pickFresh = (items: string[]): string => {
    const avail = used ? items.filter(it => !used.has(it)) : items;
    const chosen = avail.length > 0 ? pick(avail, rng) : pick(items, rng);
    used?.add(chosen);
    return chosen;
  };

  let bgColor = "#1a1a24";
  let backgroundImage: string | undefined;
  if (pools.bgImages.length > 0) {
    backgroundImage = pick(pools.bgImages, rng);
  } else {
    bgColor = pick(["#87CEEB", "#00CC44", "#3399FF", "#FFB877", "#C8A4FF"], rng);
  }

  const big = isBig(monster);
  const byBucket = big ? pools.bigByBucket : pools.smallByBucket;

  // Feet are mutually exclusive: rollerblades win outright when rolled (they
  // already cover the feet, and a monster wearing them wouldn't also be
  // riding a skateboard — see the `bottom` pick below), otherwise fall back
  // to a normal shoes roll.
  const clothing: string[] = [];
  let wearingRollerblades = false;
  const rollerblades = byBucket.rollerblade;
  if (rollerblades.length > 0 && rng() < SLOT_CHANCE.rollerblade) {
    clothing.push(pickFresh(rollerblades));
    wearingRollerblades = true;
  } else if (byBucket.shoes.length > 0 && rng() < SLOT_CHANCE.shoes) {
    clothing.push(pickFresh(byBucket.shoes));
  }
  for (const bucket of ["hat", "chest", "pants", "beard"] as ClothingBucket[]) {
    const items = byBucket[bucket];
    if (items.length > 0 && rng() < SLOT_CHANCE[bucket]) clothing.push(pickFresh(items));
  }

  const capes = big ? pools.bigCapes : pools.smallCapes;
  const cape = capes.length > 0 && rng() < 0.70 ? pickFresh(capes) : undefined;

  const wigs = big ? pools.bigWigs : pools.smallWigs;
  const wig = wigs.length > 0 && rng() < 0.60 ? pickFresh(wigs) : undefined;

  // Skateboard/hoverboard-type ride-on item — skipped if already on rollerblades.
  const bottom = !wearingRollerblades && pools.bottomItems.length > 0 && rng() < 0.60
    ? pickFresh(pools.bottomItems) : undefined;

  const mustaches = big ? pools.bigMustaches : pools.smallMustaches;
  const mustache = mustaches.length > 0 && rng() < 0.50 ? pickFresh(mustaches) : undefined;

  const baseOptions = big ? pools.bigBase : pools.smallBase;
  const base = baseOptions.length > 0 && rng() < BASE_CHANCE
    ? pickFresh(baseOptions).replace(/\.png$/i, "") : undefined;

  const mainHandOptions = big ? pools.bigMainHand : pools.smallMainHand;
  const mainHand = mainHandOptions.length > 0 && rng() < MAIN_HAND_CHANCE
    ? pickFresh(mainHandOptions).replace(/\.png$/i, "") : undefined;

  // Rolled last so adding swaps did not reshuffle every other pick for a given seed.
  const donors = pools.validMonsters.filter(m => m !== monster && isBig(m) === big);
  const armsFrom = donors.length > 0 && rng() < ARMS_SWAP_CHANCE ? pick(donors, rng) : undefined;
  const eyesFrom = donors.length > 0 && rng() < EYES_SWAP_CHANCE ? pick(donors, rng) : undefined;

  return { monster, mood, bgColor, backgroundImage, clothing, cape, wig, bottom, mustache, base, mainHand, armsFrom, eyesFrom };
}
