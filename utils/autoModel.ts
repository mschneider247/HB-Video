// ----------------------------------------------------------------
// Shared auto-random model builder — extracted from routes/tempo.ts's
// makeCombo (the Tempo Reel route had the only working "build me a random
// monster" logic in the codebase). Split into two steps so all four video
// types can share one filesystem scan instead of each re-reading the asset
// folders on every pick: loadAssetPools() does the I/O once per request,
// pickRandomModel() is a pure function called as many times as needed
// (once for Character Spotlight, 8x for Squad Grid, many times for the
// Fast Montage's rapid-cut combos).
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { MONSTERS_DIR } from "../config";
import { BIG_MONSTERS, SMALL_MONSTERS, type Monster } from "../constants";
import type { Mood } from "../blink";
import { pick } from "./rng";

export const MOODS: Mood[] = ["happy", "okay", "excited", "sad", "upset"];

const FLAT_COLORS = [
  "#FFFFFF", "#FFF8E7", "#D0D0D0", "#87CEEB", "#00CC44",
  "#FFE566", "#FF6B6B", "#3399FF", "#C8A4FF", "#FFB877",
];

type ClothingBucket = "hat" | "chest" | "pants" | "shoes" | "beard" | "other";
function clothingBucket(filename: string): ClothingBucket {
  const base = filename.replace(/^Class\//i, "").replace(/\.png$/i, "");
  if (/(Beard|Strap)$/i.test(base))                                             return "beard";
  if (/(CowboyHat|WizardHat|Hat|Cap|Crown)$/i.test(base))                      return "hat";
  if (/(Vest|Sash|Tee|Shirt|Tank|Nail)$/i.test(base) || /^pressed/i.test(base)) return "chest";
  if (/(Pants|Bottoms|Trunks)$/i.test(base))                                    return "pants";
  if (/(Kicks|Shoes|Boots|Slippas|Rollerblades)$/i.test(base))                 return "shoes";
  return "other";
}

export interface AssetPools {
  validMonsters: Monster[];
  bigByBucket: Record<ClothingBucket, string[]>;
  smallByBucket: Record<ClothingBucket, string[]>;
  bigCapes: string[];   smallCapes: string[];
  bigWigs: string[];    smallWigs: string[];
  bigMustaches: string[]; smallMustaches: string[];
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
    return fs.readdirSync(dir).filter(f => f.endsWith(".png") && !f.endsWith("Bottom.png") && !f.endsWith("Top.png"));
  }
  function bucketClothing(items: string[]): Record<ClothingBucket, string[]> {
    const b: Record<ClothingBucket, string[]> = { hat: [], chest: [], pants: [], shoes: [], beard: [], other: [] };
    for (const item of items) b[clothingBucket(item)].push(item);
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

  const bottomDir = path.join(MONSTERS_DIR, "Bottom");
  const bottomItems = fs.existsSync(bottomDir) ? fs.readdirSync(bottomDir).filter(f => f.endsWith(".png")) : [];

  const bgFolder = path.join(MONSTERS_DIR, "Background");
  const bgImages = fs.existsSync(bgFolder)
    ? fs.readdirSync(bgFolder).filter(f => f.endsWith(".png")).map(f => "Background/" + f)
    : [];

  return { validMonsters, bigByBucket, smallByBucket, bigCapes, smallCapes, bigWigs, smallWigs, bigMustaches, smallMustaches, bottomItems, bgImages };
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
}

/** Pure — picks a random monster + outfit from already-loaded pools.
 *  bgMode mirrors Tempo Reel's existing option: "illustrations" always
 *  prefers a background image (falling back to a flat color only when none
 *  exist); "mixed" (default) uses an illustration 30% of the time. */
export function pickRandomModel(
  pools: AssetPools, rng: () => number,
  opts: { monsterPool?: Monster[]; bgMode?: "mixed" | "illustrations" } = {},
): RandomModel {
  const monsterPool = opts.monsterPool ?? pools.validMonsters;
  const bgMode = opts.bgMode ?? "mixed";

  const monster = pick(monsterPool, rng);
  const mood = pick(MOODS, rng);

  let bgColor = "#1a1a24";
  let backgroundImage: string | undefined;
  if (bgMode === "illustrations" && pools.bgImages.length > 0) {
    backgroundImage = pick(pools.bgImages, rng);
  } else if (bgMode === "illustrations") {
    bgColor = pick(FLAT_COLORS, rng); // fallback if no images
  } else if (pools.bgImages.length > 0 && rng() < 0.3) {
    backgroundImage = pick(pools.bgImages, rng);
  } else {
    bgColor = pick(FLAT_COLORS, rng);
  }

  const big = isBig(monster);
  const byBucket = big ? pools.bigByBucket : pools.smallByBucket;

  // Fill every clothing slot that has items — one item per slot.
  const clothing: string[] = [];
  for (const bucket of ["hat", "chest", "pants", "shoes", "beard", "other"] as ClothingBucket[]) {
    const items = byBucket[bucket];
    if (items.length > 0) clothing.push(pick(items, rng));
  }

  const capes = big ? pools.bigCapes : pools.smallCapes;
  const cape = capes.length > 0 && rng() < 0.70 ? pick(capes, rng) : undefined;

  const wigs = big ? pools.bigWigs : pools.smallWigs;
  const wig = wigs.length > 0 && rng() < 0.60 ? pick(wigs, rng) : undefined;

  const bottom = pools.bottomItems.length > 0 && rng() < 0.60 ? pick(pools.bottomItems, rng) : undefined;

  const mustaches = big ? pools.bigMustaches : pools.smallMustaches;
  const mustache = mustaches.length > 0 && rng() < 0.50 ? pick(mustaches, rng) : undefined;

  return { monster, mood, bgColor, backgroundImage, clothing, cape, wig, bottom, mustache };
}

export type Gesture = "wave" | "scratch" | "fart" | "none";

/** Weighted so fart — which alone takes up most of a short clip — comes up
 *  less often than the others. */
export function pickRandomGesture(rng: () => number): Gesture {
  const r = rng();
  if (r < 0.30) return "wave";
  if (r < 0.60) return "scratch";
  if (r < 0.75) return "fart";
  return "none";
}
