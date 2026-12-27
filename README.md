# HB-Video

*Ah, Doctor. You have arrived. Good. The creatures are waiting.*

This is the video pipeline for **HabitBeast**, the gamified habit tracker where real-world consistency powers monster PvP battles. Your laboratory makes the videos: real people, the real app, and the app's own rigged monsters dancing, fighting and swapping limbs, rendered straight to MP4. Two formats: **Shorts** for TikTok, Instagram and YouTube, and **The Lab Report**, a monthly newsletter for Discord, LinkedIn and Medium.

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

## The Lab Report

A monthly issue, presented by the lab assistant: what changed in the app that month, condensed into about a minute. New art, new monsters, new features, the changelog ticking off like habits, and the whole roster posing for a family photo. Landscape (16:9) for Discord, LinkedIn and Medium embeds, or square (1:1) for the LinkedIn feed. Each render also writes a cover still and the three posts (Discord, LinkedIn, Medium), all built from the same issue file so the words can't drift from the video.

The issue's release date dresses it: one that comes out between December 1 and January 20 gets snow, string lights, a Santa hat, the monsters home for the holidays and fireworks for the new year.

| Issue | Out | What's in it |
|-------|-----|--------------|
| ❄️ #1 Year One | Dec 30, 2026 | The whole story, from Swollotto (April 2025) to 6.2.1, then December's news, Bonder, and a happy 2027 |

**Next month's issue:**
1. `npx ts-node --transpile-only tools/labReportDigest.ts 2027-01` writes `LabReport/digests/2027-01.md`: the month's commits, version bump, new art and release notes from the habitBeast repo, plus a timeline entry to fill in. Raw material, not copy.
2. Add the month's release to `LabReport/timeline.json` (date, version, a title, the line she says, the sentence for Medium, an image).
3. Copy `LabReport/issues/2026-12.json` to `LabReport/issues/2027-01.json`. Set `month`, `release`, `number`, and `"range": "month"` (only that month's milestones; `"all"` tells the whole story again).
4. Rewrite the sections. Pick from `masthead`, `gallery`, `thenNow`, `timeline`, `changelog`, `spotlight`, `family` and `outro`; most take a `title` and a few `say` lines.
5. On-screen copy is plain English. The bubbles are hers: terse, about six words, "ze", "dahling". Keep every claim literally true of the app, never say plain "free" (it's FREE TO PLAY · NO ADS), and never show the Profile screen.

Images are `stills/<file>` (in `LabReport/stills/`), `app:<path>` (the habitBeast repo) or `git:<commit>:<path>` (old art pulled out of the app's history).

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

Then open **http://localhost:3000**. Pick a format (📱 Shorts or 📰 The Lab Report), then an episode or issue, pick who's in it (or leave Auto) and an aspect ratio, then Generate. Reroll keeps your picks and re-rolls the rest; **Keep these people** pins an Auto pick you liked. Approve when it sings: finished videos land in `GoodToGo/`, with a Lab Report's cover and posts beside them. The result screen has each post in a tab with a copy button.

Or skip the server: `npx ts-node --transpile-only tools/renderEpisode.ts fight 7 9:16 swim=swim-handstand closer=swimmer-woo` (episode `meet` / `glowup` / `fight` / `d20`, then optional seed, aspect ratio and `slot=bite` picks) writes to `Generated/`. Add `--dry` to see who Auto would cast.

An issue works the same way: `npx ts-node --transpile-only tools/renderIssue.ts 2026-12 7 16:9 intro=michael-intro-tube` (issue, then optional seed, `16:9` / `1:1` and `intro=` / `closer=` picks). Add `--stills` for a contact sheet (three frames per section, in seconds rather than minutes) or `--only=timeline,family` to render just some sections.

---

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for the rig bridge, the episodes, what stays in sync with the app, and what was retired.

---

*The work continues, Doctor. It always continues.*
