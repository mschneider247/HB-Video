# HB-Video — Architecture Notes

> **Project rename:** Was "Veo". Renamed to `HB-Video` to reflect the broader video pipeline purpose beyond any single AI model.

## What This Is

A TypeScript/Node.js toolchain for generating videos of **HabitBeast** (indie gamified habit tracker with PvP battles) monsters. Output channels:
1. **Social media marketing content**: short vertical videos for TikTok / Instagram / Shorts (the episodes)
2. **The Lab Report**: a monthly newsletter of images + posts (and optionally a video), for Discord / LinkedIn / Medium (since Dec 2026)
3. **In-app fight scenes**: eventually triggered by PvP battles inside HabitBeast

Since Dec 2026 (app 6.2 / 6.2.1) every video draws the **app's own monster rigs**:
the rig source in `../habitBeast` runs inside Node, so outfits, moves, limb swaps
and battle moves look exactly as they do in the app and stay in sync without copies.

---

## Current Stack

| Layer | Tech |
|-------|------|
| Language | TypeScript 5 + ts-node |
| Runtime | Node.js on Windows (PowerShell) |
| Web server | Express 5.2 (port 3000) |
| Monster rendering | The app's `drawRig` (React Native Skia API) over **CanvasKit WASM** + RN Skia's web `JsiSkApi`, both loaded from `../habitBeast/node_modules`; app source bundled by **esbuild** |
| Scene drawing | @napi-rs/canvas (native Skia): backdrops, cards, HUD, text |
| Video | ffmpeg (raw RGBA frames piped to libx264) |
| Secrets | `.env` (API keys) |

The original Google Veo 2 integration is long gone; the sprite pipeline that
replaced it is retired too (see [Retired](#retired-dec-2026)).

---

## Files

| File | Purpose |
|------|---------|
| `server.ts` | Thin Express bootstrap: static serving, output folders, mounts `routes/assets.ts`, `routes/showcase.ts` and `routes/newsletter.ts`. |
| `routes/showcase.ts` | The episodes: `GET /api/episodes` (with each one's person slots and the bites each can take), `GET /api/people/:id/thumb` (a 9:16 still of a bite), `POST /api/generate/episode/:id` (`{aspectRatio, seed, cast}` → `{file, seed, describe, cast}`; a bad pick is a 400), full 1080p in 9:16 / 1:1 / 16:9. The cast is the only option. |
| `routes/newsletter.ts` | The Lab Report: `GET /api/reports` (each issue's number, month, season, range, pages, sections and its two person slots), `POST /api/generate/report/:id` (`{aspectRatio: "1:1" \| "16:9", seed, video, cast}` → `{folder, images, pdf, video, posts: {discord, linkedin, medium}, seed, describe, cast}`). The cast only matters with `video: true`. |
| `routes/assets.ts` | Review flow: `GET /api/goodtogo`, `POST /api/approve` (Generated/ → GoodToGo/), `POST /api/reject`. A render is an episode's `.mp4` or a Lab Report folder (`labreport_…`), moved or deleted whole. |
| `rig/appRig.ts` | **The bridge.** Bundles the app's rig + constants modules with esbuild into `.cache/appRig.cjs` (rebuilt when anything under `src/components/monster/rig`, `src/constants` or `src/types` is newer), with shims for React Native, Reanimated, Firebase and AsyncStorage, and image `require`s turned into absolute file paths. `loadAppRig()` boots CanvasKit, wires RN Skia's web `JsiSkApi` in as `@shopify/react-native-skia`, and returns `{CanvasKit, Skia, rig}` (rig = namespaces: `draw`, `moves`, `battle`, `idle`, `rigs`, `outfit`, `clothing`, `monsters`, `actions`, `specs`, ...). |
| `rig/host.ts` | `RigActor` (with `tempo`: moves play faster; `secs(move)` is the sped-up length): a Node port of the host logic in the app's `RiggedMonster.tsx`: loads one monster + outfit (layer order, sleeves, arm drawings, eye states, mouths, shadows, boards / blades, donor limbs and eyes, critters), schedules moves on a timeline (`play`, `playNamed`), seeded idle blinks and critter beats, held-item physics stepped on a fixed frame grid, and `draw(canvas, t, x, y, width)` → the app's `drawRig`. |
| `rig/layer.ts` | `RigLayer`: an RGBA CanvasKit surface the actors draw into, then unpremultiplied and composited onto the napi canvas frame (optionally at a lower internal scale). |
| `rig/outfits.ts` | `rigRoster` (the app's live rigs), `wardrobeFor` (every Closet item the app has art for on a monster), `randomOutfit` (seeded fits, incl. rides and rare limb / eye swaps), `moveLabel` (`tPose` → "T-POSE"), `itemInfo` (a Closet item's name + how it unlocks: "UNLOCKS LV 12", "DIG REWARD"...). |
| `showcase/battleScene.ts` | ⚔️ Battle Tape: a scripted, seeded fight in the 6.2 replay style (see below); the camera leans toward each target and kicks on hits (harder on crits); the first move carries a "POWERED BY YOUR <CATEGORY> HABITS" sticker (`poweredBy: false` drops it; `subtext: ""` drops the subtitle). Takes a `hero` (left, in his own fit), `winner`, `heroMoves` (opening move + finisher by action id) and `heroCategory`; returns its hit / crit / victory sounds. |
| `showcase/limbScene.ts` | 🧬 Limb Lab (no route since the episodes): zaps swap in donor limbs, then a Closet dress-up and an exit. Its `drawPoof` / `drawBolts` are used by `beastScene.ts`. |
| `showcase/d20Scene.ts` | 🎲 D20 Roll: the Home D20 in a lab skin (or all three); the monster reacts with a library move; nat 1 → the die sprouts teeth and runs (the app's mimic: caught = free reroll, or it escapes); nat 20 → brain slugs rain into the jar and the outro shows the bounty. Returns `outcome`. Takes the hero's `outfit`; returns its rattle / reveal / slug / assistant sounds. |
| `showcase/rigStage.ts` | Shared scene pieces: ground line / art-box placement (`groundY`, `boxTop`), pre-rendered lab backdrop (optionally supersampled for zooms), floor light, move card, header, flash, reveal banner, CTA beat. |
| `showcase/encode.ts` | `Segment` (frames + draw, `flashIn`, `audio` cues) and `encodeSegments` (segments → silent MP4 with flash cuts, then every segment's cues mixed into one AAC track: `amix` → `loudnorm` −14 LUFS; no cues → a silent track). Each draw gets `env.prev`, the previous segment's last frame. |
| `showcase/episodes.ts` | 🎬 The four episodes (`meet`, `glowup`, `fight`, `d20`): each composes person shots, phone clips and rig scenes on one spine (see below). `SLOTS` names each episode's person slots; `resolveCast` fills them (picks, then Auto by seed); `castOptions` is what the wizard shows. |
| `showcase/hero.ts` | Iggs, the hero of every episode: Iggy in his real Closet fit (Green Cap, Lime Suit, Green Trunks, Battle Cape, Wrench, Emerald Roller Blades, Wrapps arms, Entsy legs), LV 62, Bio lab, and his unlock order. |
| `showcase/beastScene.ts` | `buildLineupScene` ("PICK YOUR BEAST": the roster in two rows, a spotlight hops onto Iggy) and `buildGlowScene` (LV 1 → LV 62: each beat a real habit ticks, the level jumps to the next unlock and it lands: Closet poofs, a new room irises in, bolts for Wrapps arms at LV 11 / Entsy legs at LV 60; then a dance in the full fit). Rooms are the Closet backgrounds rolled from the seed: full starts in a LV 0 room and two later rooms land at their unlock levels (on an item's beat when they share a level); short stays in one of the six. Levels and names come from `itemInfo`. |
| `showcase/phoneClip.ts` | `buildPhoneClip`: any window(s) of real app footage on the drawn phone, with taps, a +XP arc into the monster card, copy, stickers and an optional dive into the card. |
| `showcase/people.ts` | The people library: `People/people.json` bites (clip, in/out, checked line, focus, `fit` cover / card, `gain`, `beat` for habit B-roll) over the footage in `PEOPLE_FOOTAGE_DIR`; word timings from `People/transcripts/`; frames, loudness-matched voice and chooser thumbnails cached in `.cache/people/`. |
| `showcase/personShot.ts` | A person segment: the bite, burned-in captions, name tag, the app's habit chip ticking over B-roll, stickers, and the end card (TRAIN YOUR BEAST / CTA / FREE TO PLAY · NO ADS, + iOS + ANDROID when the line doesn't say it) over the closing line. Voice + tick sounds as audio cues. |
| `showcase/captions.ts` | Word-by-word captions (Bangers, ink stroke, the spoken word lit gold). |
| `showcase/sfx.ts` | The app's own sounds (`../habitBeast/src/assets/audio`) at the app's volumes (`src/utils/audio.ts`), as `AudioCue`s; `battleActionSfx`, `diceRattle`. |
| `tools/transcribe.py` | Local Whisper (faster-whisper, CPU) → `People/transcripts/<clip>.json` with word timings. Nothing leaves the machine. |
| `tools/renderEpisode.ts` | Render an episode without the server: `npx ts-node --transpile-only tools/renderEpisode.ts <id> [seed] [9:16] [slot=biteId|auto|none …]`; `--dry` prints the cast Auto would pick. |
| `showcase/camera.ts` | `Camera`: keyed pans / zooms (log-space zoom, eased), beat `punch`es, and world→frame mapping so the rig layer draws sharp under zoom (`pt`, `len`, `maxZoom`). |
| `showcase/popups.ts` | Habit / XP explainer pieces: app-style habit toast (category colours from the app), XP pop, XP bar, LEVEL UP starburst, tap ripple, paper stickers. |
| `showcase/backgrounds.ts` | Player backgrounds from the Closet catalog, Lanczos-upscaled with the art's floor line on the monster's feet. |
| `showcase/appShots.ts` | The real-app footage library: `AppShots/shots.json` + captures (stills or recordings, split on first use to `.cache/appshots/`). `pickShot` picks by kind, preferring the scene's lab; `shotById` for exact footage; a shot may set `seconds` (default 10). |
| `showcase/phone.ts` | The phone frame: geometry, screen↔frame mapping, body / rim / punch-hole / sheen, content clipped to the screen. |
| `showcase/appFrame.ts` | Phone bookends: the opener (real habit tap → +XP flies into the monster card → camera dives into the card → the scene) and the outro (scene shrinks into the phone → live Home → CTA; after a nat 20 the camera pushes in on a habit chip carrying the app's bounty badge and the assistant explains). |
| `showcase/slugs.ts` | Brain slug sprite (cut from the app's jar art), slug rain planner + painter, jar fill frames. |
| `d20/mimic.ts` | Canvas painter for the app's D20 mimic (teeth, eyes, tongue); pose and timing come live from `@utils/d20Mimic`. |
| `d20/` | The Home D20, ported from the app: `geometry.ts` + `motion.ts` mirror `src/utils/d20Geometry.ts` / `d20Motion.ts`; `render.ts` ports `src/components/game/d20Render.ts` to canvas with the Steam / Bio / Chem skins (and exports the lab backdrops + accents every scene uses); `encounters.ts` maps faces to encounter titles + assistant lines. |
| `utils/canvasKit.ts` | napi canvas helpers: fonts (`assets/fonts/`: Bangers, Playfair Display, both OFL), streaming `FrameEncoder`, cover-fit / lab backdrop, pop text. |
| `utils/labAssistant.ts` | The lab assistant figure + comic speech bubble (port of `habitBeast/store-assets/6.0.0/tools/compose.py`). |
| `utils/rng.ts` | Seeded PRNG (mulberry32) + pick / shuffle. |
| `utils/busyGuard.ts` | One render at a time (a second request gets a 409 instead of fighting for the CPU). |
| `utils/ffmpeg.ts` | ffmpeg path discovery (its older clip helpers served the retired pipeline). |
| `capture/` | Real-app capture pipeline (UiAutomator2 / adb), separate from the rig videos. |
| `newsletter/` | 📰 The Lab Report (see below): `issue.ts` (issue + timeline loading, image refs), `season.ts` (the release date picks the dressing), `presenter.ts` (the assistant hosts), `kit.ts` (stage, cards, photos, crossfade), `pages.ts` (the pictures: cover, then, road, now), `slides.ts` + `rigSlides.ts` (the video's section builders), `build.ts` (the running order, cast, `writeStills`), `post.ts` (Discord / LinkedIn / Medium, told picture by picture), `pdf.ts` (JPEGs → a PDF, no library), `output.ts` (`makeIssue`: one folder per render). |
| `LabReport/` | The newsletter's data: `timeline.json` (every release since Swollotto), `issues/YYYY-MM.json`, `stills/` (old screenshots, downsized), `digests/` (from `tools/labReportDigest.ts`). Not under `newsletter/` because Windows folders are case-insensitive. |
| `tools/labReportDigest.ts` | A month's raw material from the habitBeast repo's git (version bump, commit subjects, new art by kind, release notes touched, a timeline entry stub) → `LabReport/digests/YYYY-MM.md`. Reads dates and subjects only. |
| `tools/renderIssue.ts` | Render an issue without the server: `npx ts-node --transpile-only tools/renderIssue.ts <YYYY-MM> [seed] [1:1\|16:9] [--video] [intro=…] [closer=…]`; `--sheet [--only=type,…]` for a contact sheet of the motion. |
| `public/` | The wizard: pick a format (Shorts / The Lab Report), then an episode or issue → cast it (a thumbnail grid per person slot, Auto by default; picks remembered per episode in localStorage) + aspect ratio → it renders → Reroll (keeps picks, re-rolls Auto) / Keep these people / Change cast / Approve / Discard. A Lab Report makes images + posts by default (the person slots appear when **Also render the video** is ticked) and shows the images, the carousel PDF and each post in a tab with a copy button. Vanilla JS, no build step. |
| `archive/legacy/` | The retired sprite pipeline, kept for reference (not compiled). |

---

## The episodes

Since Dec 26 2026 the wizard makes four short stories instead of five feature
demos. Each sits on one spine: **PERSON** (a real person says a line) → **LOG IT**
(a habit logged on Iggs' real phone) → **BEAST** (the monster those habits feed,
on stage) → **PLAY** (the games) → **PERSON** + end card. Voices and the app's own
sounds only: music is added in TikTok. 30 fps, 1080×1920 / 1080×1080 / 1920×1080.
Speed is fixed (1.25×); the seed varies small things (dance, rival, turn order) and fills
person slots left on Auto.

| Episode | Story | Person slots · phone footage |
|---------|-------|---------|
| 👋 `meet` Meet Your Beast | intro → PICK YOUR BEAST lineup → short glow-up → walk logged on the phone → D20 / battle tape / dig, one beat each → closer + end card | intro, closer · `bio-habit-walk`, `bio-d20-gossip`, `chem-battletape`, `steam-dig` |
| ✨ `glowup` Glow Up | opener (best: swimmer "I use Habit Beast every day") → a real walk with the Walking chip → walk logged → LV 1 → LV 62 (every unlock in order) → the real LV 62 Iggs on the phone → closer + end card | opener, walk (optional), closer · `bio-habit-walk`, `bio-home-lv62` |
| 🏊 `fight` Habits Win Fights | swim B-roll with the Swimming chip → Swimming added from the catalog (its card names Splash Attack) → swim logged + HABIT COMBO → battle: Iggs opens and finishes with Daily Splash → closer (best: swimmer "Woo!") + end card | swim, closer · `bio-catalog-swim`, `bio-swim-log`, `bio-swim-combo` |
| 🎲 `d20` Roll Ze D20 | intro → (walk B-roll, off by default) → walk logged, dive into his card → nat 20, slug rain → bounty on a habit → swim B-roll (+1 brain slug) → closer (best: Michael wading out of the sea) + end card | intro, walk (optional, off), swim, closer · `bio-habit-walk`, a `bounty` shot |

**Copy is light** (Dec 26): one caption line per phone beat ("IT'S A REAL APP", "ADD A
HABIT, GET A MOVE"...), nothing the footage or the app's own UI already says (no item
names in the glow-up, no HABIT COMBO line, no battle subtitle, no POWERED BY sticker),
and Michael's name tag only carries what his line doesn't say. The end card's last line
is `END_CARD_TAG` (constants.ts): "FREE TO PLAY · NO ADS". Not plain "FREE": the app's
Monster Trainer Pro subscription lifts the free cap (LV 9, 6 habits) and the videos show LV 62.

**People** (`People/people.json`): bites cut from the Hawaii footage in
`../videoHabitBeast` (Sept 2026). Lines were transcribed locally
(`tools/transcribe.py`, Whisper medium.en) and checked by ear; captions use the
checked `line` with Whisper's word timings. Landscape takes use `fit: "card"`.
B-roll with chatter on its track is muted (`gain: 0`) and gets sea ambience instead
(each slot its own stretch of one long take); its `beat` is when the app's chip ticks.

**The cast** (`SLOTS` in `episodes.ts`): each episode has a few person slots, and a
slot takes any bite of its kind: Intro = `intro` bites, Closer = `cta` bites (the end
card lands halfway through the line, with at least 1.4 s left), Opener = `intro` or
`testimonial`, Walk / Swim = `habit` bites for that habit. A new bite in
`people.json` shows up in every slot that fits, with no code change. The wizard
shows each bite as a 9:16 thumbnail; a slot on **Auto** is picked by seed (the slot's
best takes, ★ in the wizard, twice as often) and never re-uses a take another slot
already has (bites that overlap in the same clip count as one take). Michael's intros
get the name tag. Added Dec 26 because the first renders kept showing the same 6 of
35 clips: the library went from 13 bites to 29.

**Phone bookends** need real footage in `AppShots/` (`shots.json` describes each
capture: `kind`, the `lab` it was shot in, the monster `card` rect, a bounty `chip`,
the `tap` point and time, `trimStart`). Captured from the app on the emulator (adb
`screenrecord`; 6.2.1 production JS bundle via Metro, account Iggs). With no Home or
habit footage the bookends are skipped and each scene keeps its own CTA beat. The
`.mp4` captures are git-ignored by the root `*.mp4` rule; `shots.json` is tracked.

- `pickShot` prefers footage shot in the scene's own lab (Steam / Chem / Bio), so
  the phone matches the video's dressing; any lab otherwise.
- The episodes ask for exact shots by id (`shotById`); the D20 episode's bounty
  beat uses `buildOutro` with `bounty: true` and no CTA.
- Dec 26 captures (Iggs, Bio lab): `bio-habit-walk` (Walk 100 min logged from its
  sheet), `bio-swim-log` + `bio-swim-combo` (Swimming 30m logged → HABIT COMBO +2.8
  XP), `bio-catalog-swim` / `bio-catalog-browse` (Add Habit: Exercise scroll, search
  "swim", the Swimming card, Add → CHOOSE YOUR COMMITMENT; cut from a 121s take),
  `bio-home-lv62`.
- Library-only kinds no episode asks for yet: `quickfight`, `challenge`,
  `bountylog`, `bountyclaim`, `closet`, `mimic`. `d20-storytime` is kept apart
  because its card names a real book.
- A recording is split into frames only when a render first draws it, and only
  its first `seconds` (default 10) after `trimStart`.
- Never capture Profile: its header shows the account email.

**Battle Tape** follows `BattleReplayScreen` (the 6.2 "battle tape"): full-body
fighters facing each other on the lab's forge palette, name / class chip / HP bar
with the cream damage ghost under each, ONE turn card at a time crossfading in from
the actor's side, damage / heal / shield pops, crit punch-in, and the seismograph
tape with type-coloured ticks and the playhead. Every turn is a real battle action
(`@constants/battleActions`) played through the app's `battleSpecForAction` →
`buildBattleMove`; the target plays `buildHitMove` when the spark lands; taunts
(`RIG_TAUNTS`) before, `RIG_VICTORY` / `RIG_DEFEAT` after. The fight is scripted
(a seeded HP curve that always ends in a knockout), not run through the battle engine.

### Rendering notes (why the bridge is fast enough)

- CanvasKit's default raster surface is BGRA, which pushes every draw through a slow
  swizzle path (~30ms per 600×800 draw). `RigLayer` uses an RGBA_8888 direct surface
  over a `Malloc`'d buffer (~1.4ms).
- The rig art is 600×800 PNGs that are mostly transparent. `cropTransparentDraws`
  (in `rig/appRig.ts`) patches `JsiSkCanvas.drawImageRectOptions` to crop each draw to
  the image's opaque bounds (computed once per image). A dressed monster mid-dance went
  from ~360ms to ~50ms.
- Unpremultiplying in JS from the WASM heap beats CanvasKit's unpremul `readPixels`
  (4ms vs 33ms at 720×1280).
- Typical full encodes: Battle Tape ~125ms/frame, Squad Dance (10 monsters) ~230ms/frame,
  Limb Lab ~60ms/frame.

### Staying in sync with the app

| What | Source in `../habitBeast` | How |
|------|---------------------------|-----|
| Rig drawing, moves, battle move specs, idle / mood pools, rides, limb swaps, cloth, critters | `src/components/monster/rig/*` | **Run live** (esbuild bundle, rebuilt on change) |
| Monsters, rigs, clothing catalog, battle actions, specializations, collections | `src/constants/*` | **Run live** |
| Monster + gear art | `src/assets/**`, `public/**` | Read live through the bundle's `require`s |
| RiggedMonster host logic (layer order, arm drawings, eye states, blinks, critter beats, Bigs mirrored) | `src/components/monster/rig/RiggedMonster.tsx` | **Ported: keep in sync** (`rig/host.ts`) |
| Battle replay look + timing (palettes, ghost bar, cards, tape, 1.8s pre-battle, 2s turns, 520ms spark) | `src/screens/battle/BattleReplayScreen.tsx`, `src/components/battle/replay/*`, `theme.ts` | **Copied: keep in sync** (`showcase/battleScene.ts`) |
| D20 geometry / motion / look, encounter titles | `src/utils/d20*.ts`, `src/constants/diceSkins.ts`, `src/components/game/d20Render.ts`, `src/utils/diceEncounters.ts` | **Copied: keep in sync** (`d20/`) |
| Lab backdrops | `public/{Steam,Bio,Chem}Lab.png` | Read live |
| Player backgrounds | `BACKGROUND_CATALOG` + `src/assets/clothing/Background/*.png` | Read live |
| D20 mimic pose / timing | `src/utils/d20Mimic.ts` | **Run live**; painting ported from `d20MimicRender.ts` (`d20/mimic.ts`) |
| Bounty badge (gold ring + countdown pill) | `src/components/game/ChipBountyBadge.tsx` | **Copied: keep in sync** (`drawBountyBadge` in `showcase/appFrame.ts`) |
| App screens in the bookends | the app itself | **Captured** (`AppShots/`): re-shoot when Home changes |

The app repo must have its `node_modules` installed (`canvaskit-wasm`,
`@shopify/react-native-skia`); HB-Video loads them from there.

---

## The Lab Report

A monthly issue is a JSON file (`LabReport/issues/YYYY-MM.json`) with two lists:
`pages` (the pictures, and the story told with them) and `sections` (the video's
running order). It's published as **images + posts** first. Each page is one composite
poster drawn by `newsletter/pages.ts`, packing several things into one beat of the
story, and each carries its own words (`story`, `short`, `heading`, her `say` line).
`post.ts` writes all three posts from those, so the pictures and the words tell the same
story in the same order, with no changelog lists. `writeStills` draws the pages as
`01-<name>.jpg`, …; `output.ts` adds `carousel.pdf` and `posts.md`, all in one folder.
Images only: no video segments are encoded and no footage or voices are read, so it takes seconds.

| Page | What it packs together |
|------|------------------------|
| `cover` | The masthead (a serif nameplate on paper), a taped polaroid of where it started (`then`, an image ref with an optional `crop`), an ink arrow to the whole roster posing in their fits, the season's greeting |
| `then` | Old screenshots on phones beside the first monster art on specimen cards, a strip of tape saying how long it took (`gap`) |
| `road` | Every milestone as a stop on a board-game path (snaking so it ends bottom right, away from her corner), START to YOU ARE HERE, with Iggs standing at the end of the road |
| `now` | The month's `star` and Iggs mid-move, onion-skinned like an animator's frames (two earlier frames tinted under the real one); lab-diagram `callouts` found from where he's actually drawn (the hands are searched for, not guessed); a rubber `stamp`; the sign-off and habitbeast.com |

The **video** is opt-in: `newsletter/build.ts` turns each section into one segment and
chains them with 0.4s crossfades (no flash cuts). The lab assistant (`Presenter`) stands in a corner and
says each section's `say` lines in comic bubbles, one assistant sound per line; a
line lasts 1.5–3s depending on its word count. The person slots are the same machinery
as the episodes (`resolveSlots` / `slotOptions` in `showcase/episodes.ts`): **Hello**
(Michael's intro, as a tilted portrait card before the masthead; Auto by default) and
**Sign-off** (a go-get-it line before the outro; left out by default).

| Section | What it shows |
|---------|---------------|
| `masthead` | THE LAB REPORT, the issue number and title, the month, the season's greeting |
| `gallery` | Old screenshots as phones (tall images) or polaroids, dealt onto the stage |
| `thenNow` | The original art as specimen cards, a zap, then today's rigs dancing and the newcomers dropping in |
| `timeline` | The camera pans release to release; long gaps get a dashed track and "N MONTHS LATER" |
| `changelog` | A paper card whose items tick off like habits, with Iggs cheering |
| `spotlight` | One monster drops in, gets stickers and runs its moves |
| `family` | The whole roster in fits (Iggs in his own), snapped into a polaroid |
| `outro` | The season's title (fireworks in winter), habitbeast.com, FREE TO PLAY · NO ADS · iOS + ANDROID |

`range: "all"` puts every milestone in the timeline; `"month"` only that month's.
`season: "auto"` picks the dressing from `release` (`newsletter/season.ts`: winter is
Dec 1 – Jan 20); `"winter"` / `"plain"` force it. Image refs: `stills/<file>`,
`app:<path>` (habitBeast repo), `git:<rev>:<path>` (pulled with `git show` once and
cached in `.cache/labreport/git/`).

Images + posts take about 5s; a 16:9 video of about 70s takes about 5 minutes; `--sheet` makes a contact sheet of the motion in seconds.

---

## Monster Roster

Read from the app (`MONSTERS` + `isRigged`), not kept here. As of 6.2.1, all 10
species are rigged:

- **Big:** Franky (1), Howe (2), Murk (5), Biggs (7), Bonder (11, new in 6.2)
- **Small:** Wrapps (3), Stumbles (4), Iggy (6), Entsy (8), Jimothy (9)

Limb and eye swaps only take donors from the same size group. Bigs are drawn
mirrored in rig space (as in the app). All rigs share the 600×800 art box with the
ground line at y = 612.

> `habitBeast/public/Monsters/<name>.png` now holds only the **torso** cut the rig is
> built from; full-body art lives in `src/assets/monsters/`. Anything that composites
> those PNGs directly gets headless, legless monsters.

---

## Retired (Dec 2026)

Character Spotlight, Fast Montage, Squad Grid, App Walkthrough and Demo Reel, plus
`blink.ts` (the PNG sprite compositor), `utils/autoModel.ts`, `clothingSlots.ts`,
`composite.ts`, `textOverlay.ts`, `demoClips.ts` and the `/api/blink*`, `/api/tempo-reel`,
upload, splice and `/api/assets` routes. They composited `public/Monsters/*.png`
sprites, which broke when those became torso cuts; the rig videos replace them. All
of it is in `archive/legacy/` (see its README).

Dec 26 2026: the per-type videos (Move Library, Battle Tape, Squad Dance, Limb Lab,
D20 Roll, with their speed / count / monster / lab / copy options) gave way to the
episodes. `movesScene.ts` and `squadScene.ts` moved to `archive/legacy/showcase/`;
the battle, D20 and limb scenes live on inside the episodes.

---

## Known Tech Debt

- `rig/host.ts` and `showcase/battleScene.ts` port app logic and constants by hand; an app
  change to RiggedMonster's host or the replay layout needs a matching edit here.
- Renders are single-threaded. `RigActor.physicsTo` already supports rendering frame
  ranges independently, so a worker-pool renderer (chunks → MP4 parts → ffmpeg concat)
  is a straightforward speed-up if render times start to hurt.
- `.env` with plaintext API key — confirm `.gitignore` entry
- `dist/` build artifacts and old test videos in the repo root

---

## Future Direction: Unity Integration

### Vision
Migrate from Node.js to a **Unity-based animation pipeline** for deterministic, reusable fight choreography:

1. **Monster models** (rigged 2D sprites or 3D models) animated inside Unity — no AI API dependency for common sequences
2. **Firebase backend** (already used by HabitBeast) as the bridge: Unity → Firebase → HabitBeast app
3. **Short animations** generated on-demand per PvP battle result, delivered back to the app as video URLs via Firebase Storage

> Dec 2026: the rig bridge already delivers much of this without Unity: the app's
> own 2D rigs, deterministic choreography from a seed, and the battle replay's moves
> rendered to MP4 headlessly. A server-side "render this battle" endpoint could reuse
> `showcase/battleScene.ts` with a real battle log in place of the scripted fight.

### Integration Shape (TBD)
```
HabitBeast app (Android)
        ↓  battle result event
  Firebase Cloud Function
        ↓  triggers
  Unity animation renderer (or the Node rig renderer)
        ↓  outputs MP4
  Firebase Storage
        ↓  URL back to app
  HabitBeast in-app video playback
```

---

## Open Questions

- [ ] Will fight animations be pre-rendered (per outcome) or generated on-demand?
- [ ] Who triggers generation — client or server (Firebase Function)?
- [ ] How does video get back to the app — Firebase Storage URL, bundled asset, or streaming?
- [ ] Is there a latency budget? (on-demand vs. pre-rendered per battle outcome)
