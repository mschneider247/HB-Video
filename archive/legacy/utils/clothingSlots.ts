// ----------------------------------------------------------------
// Single source of truth for "what slot does this clothing item belong to".
//
// Read live from the real app's catalog (habitBeast/src/constants/clothing.ts:
// CLOTHING_CATALOG, BATTLE_REWARD_CATALOG, DIG_REWARD_CATALOG,
// SPEC_CLOTHING_CATALOG, FOUNDER_REWARD_CATALOG) at startup, so new gear the
// app ships (6.0's overalls, silo suits, black slacks, hiking boots...) shows
// up in generated videos without anyone editing this file. The static table
// below is only a fallback for when the sibling repo isn't on disk.
//
// Lives in its own module (not utils/autoModel.ts) so blink.ts can import it
// too: composeFrame needs the same slot data to place each item at the right
// z-depth, and autoModel.ts already imports types from blink.ts, so blink.ts
// importing back from autoModel.ts would be circular.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";

export type ClothingSlot = "hat" | "chest" | "pants" | "shoes" | "rollerblade" | "beard";

/** The app's slot names → the buckets this repo renders. "body" in the app is "chest" here.
 *  Everything else (cape, wig, base, bottom, mainHand, mouth, mustache, background)
 *  has its own dedicated layer in composeFrame, not a clothing bucket. */
const APP_SLOT_TO_BUCKET: Record<string, ClothingSlot> = {
  hat: "hat", body: "chest", pants: "pants", shoes: "shoes", rollerblade: "rollerblade", beard: "beard",
};

const APP_CLOTHING_TS = path.join(__dirname, "..", "..", "habitBeast", "src", "constants", "clothing.ts");

// Fallback snapshot of the app catalog as of v6.0.0 (2026-11-26).
const FALLBACK_SLOTS: Record<string, ClothingSlot> = {
  // hat
  greyWizardHat: "hat", redCowboyHat: "hat", baseballCap: "hat", greenCap: "hat",
  brownCowboyHat: "hat", orangeCap: "hat", blueCowboyHat: "hat", greenWizardHat: "hat",
  brokenCrown: "hat", constructionHat: "hat", yellowUmbrella: "hat", redPropeller: "hat",
  tealPropeller: "hat", purpleUmbrella: "hat", blackCowboyHat: "hat", whiteCowboyHat: "hat",
  herbalistHat: "hat", brainCrown: "hat",
  // chest (app slot "body")
  greenSash: "chest", greyTank: "chest", purpleVest: "chest", redTank: "chest",
  blueVest: "chest", greenSkullTee: "chest", redVest: "chest", flamingSkullTee: "chest",
  pressedBlack: "chest", blueNail: "chest", pinkNail: "chest", constructionVest: "chest",
  blackSash: "chest", greenVest: "chest", pressedWhite: "chest",
  siloSuit: "chest", siloLime: "chest", siloNightmare: "chest", siloCaptain: "chest",
  // pants
  pinkPants: "pants", purplePants: "pants", blueTrunks: "pants", bellBottoms: "pants",
  runningPants: "pants", elvisPants: "pants", bananaPants: "pants", greenTrunks: "pants",
  purpleTrunks: "pants", redTrunks: "pants", battlePants: "pants", blackSlacks: "pants",
  blueOveralls: "pants", greyOveralls: "pants", brownOveralls: "pants", paintSplatterOveralls: "pants",
  // shoes
  tealSlippas: "shoes", whiteSlippas: "shoes", redKicks: "shoes", elvisKicks: "shoes",
  oliveKicks: "shoes", blackSlippas: "shoes", timbalunds: "shoes", hikingBoots: "shoes",
  // rollerblade: its own slot in the real app, distinct from shoes
  redRollerblades: "rollerblade", goldRollerblades: "rollerblade",
  // beard
  greenBeard: "beard", chinStrap: "beard", foundersBeard: "beard",
};

/** Parses every `{id: 'x', slot: 'y'` entry out of the app's clothing.ts. Text
 *  parsing on purpose: importing the .ts would drag in React Native `require()`
 *  image calls. Returns null when the file is missing or yields nothing. */
function loadFromApp(): Record<string, ClothingSlot> | null {
  if (!fs.existsSync(APP_CLOTHING_TS)) return null;
  const src = fs.readFileSync(APP_CLOTHING_TS, "utf8");
  const out: Record<string, ClothingSlot> = {};
  const re = /\{\s*id:\s*'([A-Za-z0-9_]+)',\s*slot:\s*'([A-Za-z]+)'/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const bucket = APP_SLOT_TO_BUCKET[m[2]];
    if (bucket) out[m[1]] = bucket;
  }
  return Object.keys(out).length > 0 ? out : null;
}

const fromApp = loadFromApp();
export const SLOT_SOURCE: "app" | "fallback" = fromApp ? "app" : "fallback";
export const SLOT_BY_ITEM: Record<string, ClothingSlot> = fromApp ?? FALLBACK_SLOTS;

// Case-insensitive index: the art folder has e.g. "RedVest.png" for catalog id
// "redVest", which an exact-match lookup silently skipped.
const SLOT_BY_ITEM_LOWER: Record<string, ClothingSlot> = Object.fromEntries(
  Object.entries(SLOT_BY_ITEM).map(([id, slot]) => [id.toLowerCase(), slot]),
);

export function slotFor(filename: string): ClothingSlot | undefined {
  const base = filename.replace(/^Class\//i, "").replace(/\.png$/i, "");
  return SLOT_BY_ITEM[base] ?? SLOT_BY_ITEM_LOWER[base.toLowerCase()];
}
