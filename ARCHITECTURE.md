# HB-Video — Architecture Notes

> **Project rename:** Was "Veo". Renamed to `HB-Video` to reflect the broader video pipeline purpose beyond any single AI model.

## What This Is

A TypeScript/Node.js toolchain for generating monster fight videos for **HabitBeast** (indie Android gamified habit tracker with PvP battles). Two output channels:
1. **Social media marketing content** — fight clips for TikTok/Instagram
2. **In-app fight scenes** — eventually triggered by PvP battles inside HabitBeast

---

## Current Stack

| Layer | Tech |
|-------|------|
| Language | TypeScript 5.0 + ts-node |
| Runtime | Node.js on Windows (PowerShell) |
| Web server | Express 5.2 (port 3000) |
| Image processing | sharp (PNG compositing) |
| Video processing | ffmpeg via fluent-ffmpeg |
| Secrets | `.env` (API keys) |
| Build output | `dist/` (CommonJS) |

> **Note:** The original Google Veo 2 integration has been fully removed —
> `generate.ts` no longer exists in this repo. `blink.ts`'s header comments
> still reference Veo 2 by way of explaining *why* the local sprite renderer
> exists instead; that's documentation, not dead code.

---

## Files

| File | Purpose |
|------|---------|
| `server.ts` | Thin Express bootstrap (~65 lines) — static file serving, directory setup, mounts the routers below. |
| `routes/*.ts` | The actual API surface, split by concern: `assets.ts` (asset discovery, screenshots, approve/reject), `blink.ts` (single-clip render modes), `tempo.ts` (Fast Montage), `generate.ts` (the quick-start wizard's Spotlight/Grid/Walkthrough endpoints), `upload.ts` (screenshot/clip uploads), `video.ts` (splice/filter/transition utilities). |
| `blink.ts` | The render engine. `composeFrame` does per-frame PNG layer compositing; `generateTimeline` drives the mood/blink state machine; `renderBlinkClip`/`renderFartClip`/`renderGestureClip`/`renderBradyBunch`/`renderLineupPan` are the render modes. No AI API involved — pure sprite compositing + ffmpeg. |
| `utils/autoModel.ts` | The auto-random model builder shared by all four quick-start video types — picks a monster + full outfit from the asset folders given a seeded RNG. |
| `utils/rng.ts` | Shared seeded PRNG (mulberry32) + hashing/picking helpers. |
| `utils/textOverlay.ts` | Static (non-animated) headline/subtext/CTA burn-in, shared by Spotlight/Grid/Walkthrough. |
| `utils/busyGuard.ts` | Single-render-at-a-time guard — most render paths shell out to ffmpeg via blocking `execSync`, so a second concurrent request would otherwise wedge the whole server rather than queue. |
| `constants.ts` | Single source of truth for the monster roster (`BIG_MONSTERS`/`SMALL_MONSTERS`) and the per-monster asset-folder name map. |
| `public/` | The frontend — a small wizard (`index.html` shell + `app.js` state/flow + `api.js` fetch wrappers + `style.css`), not a build step. |
| `memory/projects/habitbeast.md` | HabitBeast game mechanics, monster roster, prompt engineering notes. |

---

## Local Animation Pipeline

```
Eye state sprites (open/partial/closed/wink, per monster)
  + Arm sprites (rest/fist main arm; rest/scratch/wave off arm — separate
    layer, always rendered behind the body)
        ↓
  Blink + gesture state machine (ported from HabitBeast's MonsterAvatar.tsx)
        ↓
  ffmpeg composite → looping MP4
```

**Asset compositing path:**
```
PNG layers (background + arms + monster body + clothing/accessories)
        ↓
  sharp composite → rendered frame
        ↓
  ffmpeg: concat frames / prepend intro / apply filter / append end card
        ↓
  Approve → GoodToGo/
```

**Quick-start wizard** (`public/`, `routes/generate.ts`, `utils/autoModel.ts`):
pick a video type (Character Spotlight, Fast Montage, Squad Grid, App
Walkthrough) → optional headline/subtext/CTA → optional screenshots/clips
(App Walkthrough only) → Generate. Monster, outfit, gesture, background, and
(for App Walkthrough) zoom style/filter/transition are all auto-randomized
server-side from a seed — no manual per-layer picking. Reroll re-runs with a
fresh seed; Approve/Discard are the first working path this tool has had to
`GoodToGo/`.

---

## Monster Roster

9 monsters, defined once in `constants.ts`: **Frank, Wolf, Murk, Biggs**
(big) and **Stumbles, Iggs, Wrapps, Entsy, Jimothy** (small). Each has:
- 8 eye states (open, openWide, partial, partialLeft, partialRight, closed,
  openUp, wink)
- Independent main-arm (rest/fist) and off-arm (rest/scratch1-2/wave1-2)
  layers — the body art itself has no arms baked in
- Configurable clothing, capes, wigs, mouths, mustaches
- Big vs. small size groups (affects compositing math)

Monster image assets live in `../habitBeast/public` (sibling repo) —
specifically `Monsters/`, `Big/`, `Small/`, `Bottom/`, `Background/`, `Fart/`.

---

## Known Redundancy & Tech Debt

- No TypeScript interfaces for some API request/response bodies (still heavy
  use of `any` at the Express boundary in a few routes)
- `.env` with plaintext API key — confirm `.gitignore` entry
- `dist/` build artifacts tracked in repo (should be `.gitignore`d) — not
  addressed in the quick-start wizard rebuild, still open

---

## Future Direction: Unity Integration

### Vision
Migrate from Node.js to a **Unity-based animation pipeline** for deterministic, reusable fight choreography:

1. **Monster models** (rigged 2D sprites or 3D models) animated inside Unity — no AI API dependency for common sequences
2. **Firebase backend** (already used by HabitBeast) as the bridge: Unity → Firebase → HabitBeast app
3. **Short animations** generated on-demand per PvP battle result, delivered back to the app as video URLs via Firebase Storage

### Integration Shape (TBD)
```
HabitBeast app (Android)
        ↓  battle result event
  Firebase Cloud Function
        ↓  triggers
  Unity animation renderer
        ↓  outputs MP4
  Firebase Storage
        ↓  URL back to app
  HabitBeast in-app video playback
```

### What Should Survive the Migration
- Monster roster data and descriptions → shared config / Firebase document
- Blink state machine logic → port to C# or keep as reference
- Approval workflow concept (curated vs. auto-generated)
- Asset compositing knowledge (clothing layers, size groups)

### What Unity Unlocks Over Current Approach
- Deterministic, scriptable fight choreography (not prompt-based lottery)
- Reuse of HabitBeast's own monster assets directly (rigged vs. flat PNG)
- No per-video API cost for common animations (idle, blink, win/lose)
- Optional AI generation (e.g. future Veo successor) reserved for hero moments only

---

## Open Questions

- [ ] Will fight animations be pre-rendered (per outcome) or generated on-demand?
- [ ] Do monsters need rigged 3D models, or is sprite-based Unity sufficient?
- [ ] Who triggers generation — client (Unity standalone) or server (Firebase Function)?
- [ ] How does video get back to the app — Firebase Storage URL, bundled asset, or streaming?
- [ ] Is there a latency budget? (on-demand vs. pre-rendered per battle outcome)
- [ ] Should the Express server evolve into a Firebase Cloud Function, or be replaced entirely?

---

## Immediate Cleanup (Before Unity Work Starts)

Done as part of the quick-start wizard rebuild: `generate.ts` removed,
`server.ts` reduced to a thin bootstrap over `routes/*.ts`, `constants.ts`
extracted as the single source of truth for the monster roster.

Still open:
1. Add `.gitignore` entries: `dist/`, `.env`, `node_modules/`
2. Archive old test videos out of root folder
3. Archive `generation-log.json` (historical only)
