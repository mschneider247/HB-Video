export const BIG_MONSTERS   = ["frank", "wolf", "murk", "biggs"] as const;
export const SMALL_MONSTERS = ["stumbles", "iggs", "wrapps", "entsy", "jimothy"] as const;

export type BigMonster   = typeof BIG_MONSTERS[number];
export type SmallMonster = typeof SMALL_MONSTERS[number];
export type Monster      = BigMonster | SmallMonster;

// Per-monster asset subfolder name — shared by Eyes/ and Arms/ (both live at
// {Big|Small}/{Eyes|Arms}/{folder}/). Single source of truth so blink.ts and
// routes/assets.ts don't maintain their own copies.
export const MONSTER_FOLDER: Record<Monster, string> = {
  frank: "Frank", wolf: "Wolf", murk: "Murk", biggs: "Biggs",
  stumbles: "Stumbles", iggs: "Iggs", wrapps: "Wrapps", entsy: "Entsy", jimothy: "Jimothy",
};
