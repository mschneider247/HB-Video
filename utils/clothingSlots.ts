// ----------------------------------------------------------------
// Single source of truth for "what slot does this clothing item belong to,"
// copied directly from the real app's authoritative mapping
// (habitBeast/src/constants/clothing.ts's CLOTHING_CATALOG /
// BATTLE_REWARD_CATALOG) — not a filename-pattern guess.
//
// Lives in its own module (not utils/autoModel.ts) specifically so blink.ts
// can import it too: blink.ts's composeFrame needs the same slot data to
// place each clothing item at the correct z-depth, and utils/autoModel.ts
// already imports types from blink.ts, so blink.ts importing back from
// autoModel.ts would be a circular dependency.
// ----------------------------------------------------------------
export type ClothingSlot = "hat" | "chest" | "pants" | "shoes" | "rollerblade" | "beard";

// "body" in the real app's ClothingSlot naming = "chest" here.
export const SLOT_BY_ITEM: Record<string, ClothingSlot> = {
  // hat
  greyWizardHat: "hat", redCowboyHat: "hat", baseballCap: "hat", greenCap: "hat",
  brownCowboyHat: "hat", orangeCap: "hat", blueCowboyHat: "hat", greenWizardHat: "hat",
  brokenCrown: "hat", constructionHat: "hat", yellowUmbrella: "hat", redPropeller: "hat",
  tealPropeller: "hat", purpleUmbrella: "hat", blackCowboyHat: "hat", whiteCowboyHat: "hat",
  // chest
  greenSash: "chest", greyTank: "chest", purpleVest: "chest", redTank: "chest",
  blueVest: "chest", greenSkullTee: "chest", redVest: "chest", flamingSkullTee: "chest",
  pressedBlack: "chest", blueNail: "chest", pinkNail: "chest", constructionVest: "chest",
  blackSash: "chest", greenVest: "chest",
  // pants
  pinkPants: "pants", purplePants: "pants", blueTrunks: "pants", bellBottoms: "pants",
  runningPants: "pants", elvisPants: "pants", bananaPants: "pants", greenTrunks: "pants",
  purpleTrunks: "pants", redTrunks: "pants", battlePants: "pants",
  // shoes
  tealSlippas: "shoes", whiteSlippas: "shoes", redKicks: "shoes", elvisKicks: "shoes",
  oliveKicks: "shoes", blackSlippas: "shoes", timbalunds: "shoes",
  // rollerblade — its own slot in the real app, distinct from shoes
  redRollerblades: "rollerblade", goldRollerblades: "rollerblade",
  // beard
  greenBeard: "beard", chinStrap: "beard", foundersBeard: "beard",
};

export function slotFor(filename: string): ClothingSlot | undefined {
  const base = filename.replace(/^Class\//i, "").replace(/\.png$/i, "");
  return SLOT_BY_ITEM[base];
}
