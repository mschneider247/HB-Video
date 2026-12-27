// ----------------------------------------------------------------
// The one beast every episode follows: Iggs, Michael's own Iggy on the
// emulator account the phone footage (AppShots/) was shot on. Dressed
// exactly as his Closet shows (Dec 26), so the rig on stage and the
// monster on the phone are the same character.
//
// `unlocks` is his glow-up in the order a player earns it: every level is
// the app's own (clothing.ts unlockLevel / body swap levels), read back
// through itemInfo when drawn, so a tag can't drift from the app.
//
// His Closet's room is the Play Ground, but the stage doesn't use it: the
// glow-up rolls its rooms from the seed (beastScene) so the videos show
// all six of the app's backgrounds, not one schoolyard every time.
// ----------------------------------------------------------------
import type { RigOutfit } from "../rig/host";
import type { LabStyle } from "../d20/render";

export interface HeroUnlock {
  /** RigOutfit slot (arms / legs set both sides). */
  slot: keyof RigOutfit | "arms" | "legs";
  /** Closet item id (a donor monster id for arms / legs). */
  id: string;
  /** Catalog id for itemInfo (the swap's own id, e.g. wrappsArms). */
  catalogId: string;
}

export const HERO = {
  monsterId: "6",
  name: "IGGS",
  level: 62,
  lab: "bio" as LabStyle,
  /** His class on Home: ARTIFICER T2. */
  spec: "artificer",
  tier: 2,
  /** Iggs' Closet: hat, body, pants, cape, wrench, emerald blades, Wrapps arms, Entsy legs. */
  outfit: {
    hat: "greenCap",
    body: "siloLime",
    pants: "greenTrunks",
    cape: "battleCape",
    mainHand: "wrench",
    rollerblade: "emeraldRollerblades",
    mainArm: "3", offArm: "3",
    mainLeg: "8", offLeg: "8",
  } as RigOutfit,
  unlocks: [
    { slot: "hat", id: "greenCap", catalogId: "greenCap" },                 // LV 6
    { slot: "body", id: "siloLime", catalogId: "siloLime" },                // LV 10
    { slot: "arms", id: "3", catalogId: "wrappsArms" },                     // LV 11: IT'S ALIVE!
    { slot: "pants", id: "greenTrunks", catalogId: "greenTrunks" },         // LV 17
    { slot: "cape", id: "battleCape", catalogId: "battleCape" },            // LV 57
    { slot: "legs", id: "8", catalogId: "entsyLegs" },                      // LV 60
    { slot: "rollerblade", id: "emeraldRollerblades", catalogId: "emeraldRollerblades" }, // LV 61
    { slot: "mainHand", id: "wrench", catalogId: "wrench" },                // rare find
  ] as HeroUnlock[],
};

/** The hero's outfit with one more unlock applied. */
export function wearUnlock(outfit: RigOutfit, u: HeroUnlock): RigOutfit {
  const next: RigOutfit = { ...outfit };
  if (u.slot === "arms") { next.mainArm = u.id; next.offArm = u.id; return next; }
  if (u.slot === "legs") { next.mainLeg = u.id; next.offLeg = u.id; return next; }
  (next as any)[u.slot] = u.id;
  if (u.slot === "rollerblade") delete next.shoes;
  return next;
}
