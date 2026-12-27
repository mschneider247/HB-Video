# HB-Video

*Ah, Doctor. You have arrived. Good. The creatures are waiting.*

This is the video pipeline for **HabitBeast**, the gamified habit tracker where real-world consistency powers monster PvP battles. Your laboratory makes the videos: real people, the real app, and the app's own rigged monsters dancing, fighting and swapping limbs, rendered straight to MP4 for TikTok, Instagram and Shorts.

*Come. I will show you everything.*

---

## The Monsters

Ten subjects, all rigged. The roster is read from the app itself, so new arrivals walk in on their own.

| Name | Size |
|------|------|
| **Franky**, **Howe**, **Murk**, **Biggs**, **Bonder** | Big |
| **Wrapps**, **Stumbles**, **Iggy**, **Entsy**, **Jimothy** | Small |

The art and the rigs live in the sibling repo `../habitBeast`. Keep it close, and keep its `node_modules` installed.

---

## The Episodes

Four little stories, each starring Iggs (Michael's own Iggy, LV 62) and real people from the Hawaii shoot. Voices and the app's own sounds; music goes on in TikTok.

| | Episode | What happens |
|-|---------|--------------|
| 👋 | Meet Your Beast | Someone says hi, you pick your beast, habits grow him, the real app, a taste of the games, someone says go get it |
| ✨ | Glow Up | "I use Habit Beast every day" → a real walk, logged → a plain LV 1 Iggy unlocks everything up to LV 62 → the real Iggs on the phone |
| 🏊 | Habits Win Fights | A real morning swim → Swimming added and logged → his swim move lands the knockout → go get it |
| 🎲 | Roll Ze D20 | A habit → the daily roll → nat 20, slug rain, a bounty → into the sea → go get it |

You choose who's in each one: every episode has a few person slots (intro, closer, a walk or swim) and the wizard shows every take that fits as a thumbnail, or leave a slot on Auto and the seed picks. The people live in `People/people.json` (bites of `../videoHabitBeast`; add one and it shows up in every slot that fits), the phone footage in `AppShots/`.

---

## The Laboratory

| Layer | Apparatus |
|-------|-----------|
| Language | TypeScript 5 + ts-node |
| Runtime | Node.js (Windows / PowerShell) |
| Server | Express 5.2, port 3000 |
| Monsters | The app's own rig code, run in Node (esbuild + CanvasKit) |
| Scenes | @napi-rs/canvas |
| Video | ffmpeg |

---

## Setup

```powershell
npm install
```

ffmpeg must be installed and on your PATH. [Download here](https://ffmpeg.org/download.html). The `../habitBeast` repo needs `npm install` too: HB-Video borrows its CanvasKit and Skia.

---

## Operation

```powershell
npm run start
```

Then open **http://localhost:3000**. Pick an episode, pick who's in it (or leave Auto) and an aspect ratio, then Generate. Reroll keeps your picks and re-rolls the rest; **Keep these people** pins an Auto pick you liked. Approve when it sings: finished videos land in `GoodToGo/`.

Or skip the server: `npx ts-node --transpile-only tools/renderEpisode.ts fight 7 9:16 swim=swim-handstand closer=swimmer-woo` (episode `meet` / `glowup` / `fight` / `d20`, then optional seed, aspect ratio and `slot=bite` picks) writes to `Generated/`. Add `--dry` to see who Auto would cast.

---

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for the rig bridge, the episodes, what stays in sync with the app, and what was retired.

---

*The work continues, Doctor. It always continues.*
