# Legacy video pipeline (retired Dec 2026)

Moved here when HB-Video switched to the 6.2 rig videos (see ARCHITECTURE.md).
Nothing in the server imports these files any more, and `tsconfig.json` only
compiles what `server.ts` reaches, so they are kept for reference only. The
import paths inside are still relative to their old homes (`../config` and so on).

| File | What it was |
|------|-------------|
| `blink.ts` | Sprite compositor (`composeFrame`) + blink timelines over `habitBeast/public/` PNGs |
| `routes/generate.ts` | 🌟 Character Spotlight, 🎬 Squad Grid, 📱 App Walkthrough |
| `routes/tempo.ts` | ⚡ Fast Montage (`/api/tempo-reel`) |
| `routes/blink.ts` | `/api/blink*` dev endpoints (gesture, grid, fart, lineup) |
| `routes/video.ts` | append-screenshots / prepend-intro / splice helpers |
| `routes/upload.ts` | Screenshot and clip uploads for the walkthrough |
| `showcase/demoReel.ts` | 📼 Demo Reel (store demo clips + lab assistant captions) |
| `showcase/stage.ts` | `MonsterSprite` (blink sprites on a canvas backdrop) and its reaction track |
| `utils/autoModel.ts`, `clothingSlots.ts` | Random outfits by scanning the PNG folders |
| `utils/composite.ts`, `textOverlay.ts` | sharp layer compositing, ffmpeg drawtext overlays |
| `utils/demoClips.ts` | Store demo clip discovery under `habitBeast/store-assets/<version>/video/web` |

Why they were retired: since the 6.2 rig work, `habitBeast/public/Monsters/<name>.png`
holds only the torso cut the rig is built from (full-body art moved to
`src/assets/monsters/`), so every sprite these files composited came out headless
and legless. The rig videos run the app's own `drawRig` instead (`rig/appRig.ts`).
| `showcase/movesScene.ts` | 🕺 Move Library (one random monster runs the move library over unlocking backgrounds). Retired Dec 26 2026 for the episodes; needs `../rig/...` paths fixed to run again |
| `showcase/squadScene.ts` | 👯 Squad Dance (the roster dances as a crew). Retired Dec 26 2026 for the episodes |
