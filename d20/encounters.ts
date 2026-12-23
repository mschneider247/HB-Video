/**
 * What each D20 face means, for the reveal in D20 videos.
 *
 * `title` mirrors the encounter card titles in habitBeast/src/utils/
 * diceEncounters.ts (face → encounter from DICE_FACES in
 * src/constants/diceEncounters.ts; faces holding two encounters use the
 * first). `bubble` is the lab assistant's short take for the speech bubble,
 * written for video, not copied from the app.
 */
export interface D20Reveal { title: string; bubble: string }

export const D20_REVEALS: Record<number, D20Reveal> = {
  1:  { title: "CRITICAL FUMBLE!",            bubble: "Ze die has TEETH, dahling!" },
  2:  { title: "WARDROBE MALFUNCTION",        bubble: "Vat comes out is... a choice." },
  3:  { title: "BRAIN SWAP",                  bubble: "Ze jars are bubbling, dahling." },
  4:  { title: "RANDOMIZE ZE REGIMEN",        bubble: "Fresh habits. Today only." },
  5:  { title: "FRESH SPECIMEN",              bubble: "Ze dice pick a new habit." },
  6:  { title: "AMBUSH!",                     bubble: "Somezing lurks outside ze lab." },
  7:  { title: "ZE SILO CALLS",               bubble: "Grab ze pick, dahling." },
  8:  { title: "SHENANIGANS",                 bubble: "Poke it. I take no blame." },
  9:  { title: "ZE FORGE IS HOT",             bubble: "Stack two habits. Forge a move." },
  10: { title: "UNFINISHED BUSINESS",         bubble: "Ze oldest task still vaits." },
  11: { title: "PARCHED",                     bubble: "Vater, before it crumbles!" },
  12: { title: "STORM WARNING",               bubble: "Save ze streak, win ze shield." },
  13: { title: "POP QUIZ!",                   bubble: "Right now. Ze timer starts." },
  14: { title: "LAB GOSSIP",                  bubble: "Have you heard, dahling?" },
  15: { title: "GLIMPSE OF ZE FUTURE",        bubble: "Ze crystal jar shows new gear." },
  16: { title: "SCOUT ZE COMPETITION",        bubble: "Look zem in ze eye, dahling." },
  17: { title: "PHOTO OP",                    bubble: "Never looked better, dahling." },
  18: { title: "STORY TIME",                  bubble: "Open ze book, dahling." },
  19: { title: "ZE TAPE ROOM",                bubble: "Vatch ze tape. Learn." },
  20: { title: "CRITICAL SUCCESS — BOUNTY!",  bubble: "Ze dice smile on you!" },
};

/** Small label above the title: the roll itself. */
export function rollLabel(face: number): string {
  if (face === 20) return "NAT 20!";
  if (face === 1) return "NAT 1...";
  return `ROLLED ${face}`;
}

/** Default landing face when the caller leaves it random: lean on the
 *  dramatic ones (nat 20 / nat 1) since those make the best clips. */
export function pickDramaticFace(rng: () => number): number {
  const r = rng();
  if (r < 0.4) return 20;
  if (r < 0.55) return 1;
  return 2 + Math.floor(rng() * 18);
}
