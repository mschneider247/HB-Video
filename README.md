# HB-Video

*Ah, Doctor. You have arrived. Good. The creatures are waiting.*

This is the video pipeline for **HabitBeast**, the gamified habit tracker where real-world consistency powers monster PvP battles. Your laboratory makes the videos: the app's own rigged monsters dancing, fighting and swapping limbs, rendered straight to MP4 for TikTok, Instagram and Shorts.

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

## The Experiments

| | Video | What happens |
|-|-------|--------------|
| 🕺 | Move Library | One beast runs through the 48-move library: dances, magic, rides, or a mood's own moves |
| ⚔️ | Battle Tape | Two beasts fight in the new battle replay style, a move for every action, down to the knockout |
| 👯 | Squad Dance | The whole roster dances as one: unison, the wave, freestyle, big finish |
| 🧬 | Limb Lab | Lightning swaps in another beast's arms, legs and eyes. IT'S ALIVE! |
| 🎲 | D20 Roll | The Home D20 rolls an encounter; your beast reacts |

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

Then open **http://localhost:3000**. Pick an experiment, add copy if you like, Generate. Reroll until it sings, then Approve: finished videos land in `GoodToGo/`.

---

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for the rig bridge, the video types, what stays in sync with the app, and what was retired.

---

*The work continues, Doctor. It always continues.*
