# HB-Video — Architecture Notes

> **Project rename:** Was "Veo". Renamed to `HB-Video` to reflect the broader video pipeline purpose beyond any single AI model.

## What This Is

A TypeScript/Node.js toolchain for generating videos of **HabitBeast** (indie gamified habit tracker with PvP battles) monsters. Two output channels:
1. **Social media marketing content**: short vertical videos for TikTok / Instagram / Shorts
2. **In-app fight scenes**: eventually triggered by PvP battles inside HabitBeast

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
| `server.ts` | Thin Express bootstrap: static serving, output folders, mounts `routes/assets.ts` and `routes/showcase.ts`. |
| `routes/showcase.ts` | The video types (`POST /api/generate/{moves,battle,squad,limbs,d20}`) at full 1080p in 9:16 / 1:1 / 16:9, plus `GET /api/rig-roster` (live rigs, labs, move sets, AppShots count) for the wizard's pickers. Wraps each scene in the phone opener / outro when AppShots has footage (per-type hook copy in `FRAME_COPY`). Every render returns `{file, seed, describe, speed, framed}`. |
| `routes/assets.ts` | Review flow: `GET /api/goodtogo`, `POST /api/approve` (Generated/ → GoodToGo/), `POST /api/reject`. |
| `rig/appRig.ts` | **The bridge.** Bundles the app's rig + constants modules with esbuild into `.cache/appRig.cjs` (rebuilt when anything under `src/components/monster/rig`, `src/constants` or `src/types` is newer), with shims for React Native, Reanimated, Firebase and AsyncStorage, and image `require`s turned into absolute file paths. `loadAppRig()` boots CanvasKit, wires RN Skia's web `JsiSkApi` in as `@shopify/react-native-skia`, and returns `{CanvasKit, Skia, rig}` (rig = namespaces: `draw`, `moves`, `battle`, `idle`, `rigs`, `outfit`, `clothing`, `monsters`, `actions`, `specs`, ...). |
| `rig/host.ts` | `RigActor` (with `tempo`: moves play faster; `secs(move)` is the sped-up length): a Node port of the host logic in the app's `RiggedMonster.tsx`: loads one monster + outfit (layer order, sleeves, arm drawings, eye states, mouths, shadows, boards / blades, donor limbs and eyes, critters), schedules moves on a timeline (`play`, `playNamed`), seeded idle blinks and critter beats, held-item physics stepped on a fixed frame grid, and `draw(canvas, t, x, y, width)` → the app's `drawRig`. |
| `rig/layer.ts` | `RigLayer`: an RGBA CanvasKit surface the actors draw into, then unpremultiplied and composited onto the napi canvas frame (optionally at a lower internal scale). |
| `rig/outfits.ts` | `rigRoster` (the app's live rigs), `wardrobeFor` (every Closet item the app has art for on a monster), `randomOutfit` (seeded fits, incl. rides and rare limb / eye swaps), `moveLabel` (`tPose` → "T-POSE"), `itemInfo` (a Closet item's name + how it unlocks: "UNLOCKS LV 12", "DIG REWARD"...). |
| `showcase/movesScene.ts` | 🕺 Move Library: one monster, N moves from a set (dances / magic / rides / whole library / a mood's pool), each named on a card; it levels up between moves (habit toast → XP bar → LEVEL UP) and each level reveals the next player background (Closet `BACKGROUND_CATALOG`). |
| `showcase/battleScene.ts` | ⚔️ Battle Tape: a scripted, seeded fight in the 6.2 replay style (see below); the camera leans toward each target and kicks on hits (harder on crits); the first move carries a "POWERED BY YOUR <CATEGORY> HABITS" sticker. |
| `showcase/squadScene.ts` | 👯 Squad Dance: up to all 10 species in rows (Bigs back, Smalls front): roll call → dance-off (every beast a different dance, camera pans the line) → the wave → switch + two spotlight solos → big finish (each a different pose). |
| `showcase/limbScene.ts` | 🧬 Limb Lab: lightning zaps swap in same-size donors' arms, legs, eyes one at a time ("IT'S ALIVE!"), then a level-up dress-up from the Closet (poofs + item stickers), a dance, and an exit: rolls off on blades / board or walks off. |
| `showcase/d20Scene.ts` | 🎲 D20 Roll: the Home D20 in a lab skin (or all three); the monster reacts with a library move; nat 1 → the die sprouts teeth and runs (the app's mimic: caught = free reroll, or it escapes); nat 20 → brain slugs rain into the jar and the outro shows the bounty. Returns `outcome`. |
| `showcase/rigStage.ts` | Shared scene pieces: ground line / art-box placement (`groundY`, `boxTop`), pre-rendered lab backdrop (optionally supersampled for zooms), floor light, move card, header, flash, reveal banner, CTA beat. |
| `showcase/encode.ts` | `Segment` (frames + draw, `flashIn`) and `encodeSegments` (segments → MP4 with flash cuts; each draw gets `env.prev`, the previous segment's last frame). |
| `showcase/camera.ts` | `Camera`: keyed pans / zooms (log-space zoom, eased), beat `punch`es, and world→frame mapping so the rig layer draws sharp under zoom (`pt`, `len`, `maxZoom`). |
| `showcase/popups.ts` | Habit / XP explainer pieces: app-style habit toast (category colours from the app), XP pop, XP bar, LEVEL UP starburst, tap ripple, paper stickers. |
| `showcase/backgrounds.ts` | Player backgrounds from the Closet catalog, Lanczos-upscaled with the art's floor line on the monster's feet. |
| `showcase/appShots.ts` | The real-app footage library: `AppShots/shots.json` + captures (stills or recordings, split on first use to `.cache/appshots/`). `pickShot` picks by kind, preferring the scene's lab. |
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
| `public/` | The wizard: pick a type → copy + options (monster, lab, move set, turns...) → Generate → Reroll / Approve / Discard. Vanilla JS, no build step. |
| `archive/legacy/` | The retired sprite pipeline, kept for reference (not compiled). |

---

## The video types

All silent, 30 fps, 1080×1920 / 1080×1080 / 1920×1080. Anything left on Random is
rolled from the request's seed, so a seed reproduces a video exactly.

| Type | Endpoint | Options | Length | Render |
|------|----------|---------|--------|--------|
| 🕺 Move Library | `/api/generate/moves` | `monster`, `set` (dances, magic, rides, mix, `mood:<mood>`), `count` 2–10, `lab` | ~13–20s | ~1 min |
| ⚔️ Battle Tape | `/api/generate/battle` | `left`, `right`, `turns` 3–8, `lab` | ~20–25s | ~1.5 min |
| 👯 Squad Dance | `/api/generate/squad` | `count` 3–10 (or `monsters: [ids]`), `lab` | ~17s | ~2–3 min |
| 🧬 Limb Lab | `/api/generate/limbs` | `monster`, `swaps` 1–4, `lab` | ~20s | ~1 min |
| 🎲 D20 Roll | `/api/generate/d20` | `monster`, `skin` (lab / `triple`), `face`, `assistant` | ~8–11s | ~30s |

All take `texts: {headline, subtext, cta}` (blank = the type's default; CTA
defaults to `socialsin.com`), `aspectRatio`, `seed`, `speed` (1 / 1.25 / 1.5 / 2,
default 1.25: monster action only, explainer popups keep reading pace) and
`appFrame` (default true). Lengths include the ~2.2s phone opener and ~2.6s outro.

**Phone bookends** need real footage in `AppShots/` (`shots.json` describes each
capture: `kind`, the `lab` it was shot in, the monster `card` rect, a bounty `chip`,
the `tap` point and time, `trimStart`). Captured from the app on the emulator (adb
`screenrecord`; 6.2.1 production JS bundle via Metro, account Iggs). With no Home or
habit footage the bookends are skipped and each scene keeps its own CTA beat. The
`.mp4` captures are git-ignored by the root `*.mp4` rule; `shots.json` is tracked.

- `pickShot` prefers footage shot in the scene's own lab (Steam / Chem / Bio), so
  the phone matches the video's dressing; any lab otherwise.
- Opener: a `habit` shot (falls back to `home`). Outro: a `bounty` shot after a nat
  20; else the type's preferred kind (`OUTRO_KIND` in `routes/showcase.ts`: battle →
  `battle` tape, limblab → `closet`; a nat 1 → `mimic` chase); else `home`.
- Library-only kinds no scene asks for yet: `d20` (roll popups), `dig`,
  `quickfight`, `challenge`, `bountylog`, `bountyclaim`. `d20-storytime` is kept
  apart because its card names a real book.
- A recording is split into frames only when a render first draws it, and only
  its first 10s after `trimStart`.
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
