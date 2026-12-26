// ----------------------------------------------------------------
// The app's own monster rig, running in Node.
//
// HabitBeast 6.2 draws every monster from parts on a skeleton (torso, head,
// arms and legs with bent drawings, stretching cloth, 48 moves, battle
// effects): ~7,000 lines of React Native Skia under
// habitBeast/src/components/monster/rig. Rather than port it (the D20 was a
// copy, and copies drift), this bundles the app's source as-is with esbuild
// on first use and runs it against headless Skia (CanvasKit, the same engine
// RN Skia uses on the web). Every render therefore matches the app's rig as
// it stands in the sibling repo today: new moves, art and fixes flow in
// with no edits here.
//
// What the bundle swaps out:
//   @shopify/react-native-skia → the real JsiSkApi over CanvasKit (+ its enums)
//   require('…webp' / '…png')  → the asset's absolute path (loaded by rig/host.ts)
//   react, react-native, reanimated, worklets, firebase → inert stubs (only
//     hooks and UI use them; the rig's math and drawing never do)
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { APP_DIR } from "../config";

const APP_SRC = path.join(APP_DIR, "src");
const APP_MODULES = path.join(APP_DIR, "node_modules");
const RIG_DIR = path.join(APP_SRC, "components", "monster", "rig");
const CACHE_DIR = path.join(__dirname, "..", ".cache");
const BUNDLE = path.join(CACHE_DIR, "appRig.cjs");

/** Everything the video scenes use from the app, namespaced by module. */
const ENTRY = `
export * as draw from './drawRig';
export * as cuts from './rigCuts';
export * as cloth from './rigCloth';
export * as geometry from './rigGeometry';
export * as anchors from './rigAnchors';
export * as moves from './rigMoves';
export * as soft from './rigSoft';
export * as critter from './rigCritter';
export * as outfit from './rigOutfit';
export * as battle from './rigBattleMoves';
export * as ride from './rigRide';
export * as idle from './rigIdle';
export * as rigs from '@constants/monsterRigs';
export * as monsters from '@constants/monsters';
export * as clothing from '@constants/clothing';
export * as actions from '@constants/battleActions';
export * as collections from '@constants/collections';
export * as specs from '@constants/specializations';
export * as mimic from '@utils/d20Mimic';
`;

const STUBBED = /^(react|react-native|react-native-reanimated|react-native-worklets|react-native-gesture-handler|@react-native-firebase\/.*|@react-native-async-storage\/.*)$/;

const STUB_SOURCE = `
const noop = () => undefined;
const handler = { get: (_t, k) => (k === '__esModule' ? false : k === 'default' ? stub : stub) };
const stub = new Proxy(function () { return undefined; }, { ...handler, apply: noop, construct: () => ({}) });
module.exports = stub;
`;

/** The app's rig modules as loaded in Node. Loosely typed: it's the app's
 *  own code, and its types live in the sibling repo. */
export type AppRig = Record<string, any> & {
  draw: any; cuts: any; cloth: any; geometry: any; anchors: any; moves: any; soft: any; critter: any;
  outfit: any; battle: any; ride: any; idle: any; rigs: any; monsters: any; clothing: any; actions: any; collections: any; specs: any;
  /** The nat-1 mimic's geometry and pose (src/utils/d20Mimic.ts): pure math, drawn by d20/mimic.ts. */
  mimic: any;
};

export interface SkiaRuntime {
  /** The raw CanvasKit module (for raster surfaces and pixel readback). */
  CanvasKit: any;
  /** RN Skia's API object (Skia.Paint(), Skia.Path.Make() …), as the rig calls it. */
  Skia: any;
  rig: AppRig;
}

/** Newest mtime under a folder (skips nothing: the rig, constants and assets are what change). */
function newestMtime(dir: string): number {
  let newest = 0;
  const walk = (d: string) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(ent.name)) newest = Math.max(newest, fs.statSync(p).mtimeMs);
    }
  };
  walk(dir);
  return newest;
}

/** Rebuilds the bundle when the app's rig or constants changed since the last build. */
async function buildBundle(): Promise<void> {
  const utilStamps = ["d20Mimic.ts", "d20Geometry.ts"].map(f => path.join(APP_SRC, "utils", f)).filter(fs.existsSync).map(f => fs.statSync(f).mtimeMs);
  const srcStamp = Math.max(newestMtime(RIG_DIR), newestMtime(path.join(APP_SRC, "constants")), newestMtime(path.join(APP_SRC, "types")), ...utilStamps);
  if (fs.existsSync(BUNDLE) && fs.statSync(BUNDLE).mtimeMs > srcStamp && fs.statSync(BUNDLE).mtimeMs > fs.statSync(__filename).mtimeMs) return;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  // Loaded lazily so the server boots without it when no rig video is asked for.
  const esbuild = await import("esbuild");
  const started = Date.now();
  await esbuild.build({
    stdin: { contents: ENTRY, resolveDir: RIG_DIR, loader: "ts", sourcefile: "hb-video-rig-entry.ts" },
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node18",
    outfile: BUNDLE,
    tsconfig: path.join(APP_DIR, "tsconfig.json"),
    logLevel: "silent",
    nodePaths: [APP_MODULES],
    plugins: [{
      name: "hb-video-app-shims",
      setup(b) {
        b.onResolve({ filter: /^@shopify\/react-native-skia$/ }, () => ({ path: "skia", namespace: "hb-skia" }));
        b.onLoad({ filter: /.*/, namespace: "hb-skia" }, () => ({ contents: "module.exports = globalThis.__hbVideoSkia;", loader: "js" }));
        b.onResolve({ filter: STUBBED }, a => ({ path: a.path, namespace: "hb-stub" }));
        b.onLoad({ filter: /.*/, namespace: "hb-stub" }, () => ({ contents: STUB_SOURCE, loader: "js" }));
        // Art: the app requires each file; here a require is just its path.
        b.onResolve({ filter: /\.(webp|png|jpe?g)$/ }, a => {
          const rel = a.path.startsWith("@assets/") ? path.join(APP_SRC, "assets", a.path.slice("@assets/".length)) : path.resolve(a.resolveDir, a.path);
          return { path: rel, namespace: "hb-asset" };
        });
        b.onLoad({ filter: /.*/, namespace: "hb-asset" }, a => ({ contents: `module.exports = ${JSON.stringify(a.path)};`, loader: "js" }));
      },
    }],
  });
  console.log(`🦴 Bundled the app's rig from ${path.relative(process.cwd(), RIG_DIR)} in ${Date.now() - started}ms`);
}

/**
 * Speed, not looks: every rig part and clothing layer is a full 600×800
 * canvas, mostly transparent, drawn with linear filtering under a bone
 * transform. Native Skia shrugs that off; CanvasKit's WASM rasterizer pays
 * for every transparent pixel (~80ms per scaled draw, measured). So each
 * image's opaque bounds are found once (alpha scan, padded 2px) and every
 * drawImageRectOptions — the only way the rig draws images — is cropped to
 * them. The pixels outside were transparent, so the output is the same.
 */
function cropTransparentDraws(ck: any, JsiSkCanvas: any): void {
  const proto = JsiSkCanvas.prototype;
  if (proto.__hbCropped) return;
  const original = proto.drawImageRectOptions;
  const PAD = 2;
  const boundsOf = (img: any): { x: number; y: number; w: number; h: number } | null => {
    if (img.__hbBounds !== undefined) return img.__hbBounds;
    const w = img.width(), h = img.height();
    let px: Uint8Array | null = null;
    try {
      px = img.ref.readPixels(0, 0, { width: w, height: h, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Premul, colorSpace: ck.ColorSpace.SRGB });
    } catch { px = null; }
    let b: { x: number; y: number; w: number; h: number } | null = null;
    if (px) {
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y++) {
        const row = y * w * 4;
        for (let x = 0; x < w; x++) {
          if (px[row + x * 4 + 3] !== 0) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            y1 = y;
          }
        }
      }
      b = x1 < 0 ? { x: 0, y: 0, w: 0, h: 0 }
        : { x: Math.max(0, x0 - PAD), y: Math.max(0, y0 - PAD), w: Math.min(w, x1 + 1 + PAD) - Math.max(0, x0 - PAD), h: Math.min(h, y1 + 1 + PAD) - Math.max(0, y0 - PAD) };
    }
    img.__hbBounds = b;
    return b;
  };
  proto.drawImageRectOptions = function (img: any, src: any, dest: any, fm: any, mm: any, paint: any) {
    const b = boundsOf(img);
    if (!b) return original.call(this, img, src, dest, fm, mm, paint);
    if (b.w === 0 || b.h === 0) return; // fully transparent: nothing to draw
    const sx = src.x, sy = src.y, sw = src.width, sh = src.height;
    const cx0 = Math.max(sx, b.x), cy0 = Math.max(sy, b.y);
    const cx1 = Math.min(sx + sw, b.x + b.w), cy1 = Math.min(sy + sh, b.y + b.h);
    if (cx1 <= cx0 || cy1 <= cy0) return;
    const kx = dest.width / sw, ky = dest.height / sh;
    const src2 = { x: cx0, y: cy0, width: cx1 - cx0, height: cy1 - cy0 };
    const dst2 = { x: dest.x + (cx0 - sx) * kx, y: dest.y + (cy0 - sy) * ky, width: (cx1 - cx0) * kx, height: (cy1 - cy0) * ky };
    return original.call(this, img, src2, dst2, fm, mm, paint);
  };
  proto.__hbCropped = true;
}

let runtime: Promise<SkiaRuntime> | null = null;

/** CanvasKit + the app's rig, loaded once per process (rebuilt if the app changed since). */
export function loadAppRig(): Promise<SkiaRuntime> {
  if (!runtime) {
    runtime = (async () => {
      if (!fs.existsSync(RIG_DIR)) throw new Error(`HabitBeast rig not found at ${RIG_DIR}. HB-Video needs the habitBeast repo as a sibling folder.`);
      const ckPath = path.join(APP_MODULES, "canvaskit-wasm", "bin", "full", "canvaskit.js");
      const skiaWeb = path.join(APP_MODULES, "@shopify", "react-native-skia", "lib", "commonjs", "skia");
      if (!fs.existsSync(ckPath)) throw new Error(`canvaskit-wasm not found in ${APP_MODULES}. Run npm install in the habitBeast repo.`);
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const CanvasKit = await require(ckPath)();
      (globalThis as any).CanvasKit = CanvasKit;
      const { JsiSkApi } = require(path.join(skiaWeb, "web"));
      const types = require(path.join(skiaWeb, "types"));
      const Skia = JsiSkApi(CanvasKit);
      cropTransparentDraws(CanvasKit, require(path.join(skiaWeb, "web", "JsiSkCanvas")).JsiSkCanvas);
      (globalThis as any).__hbVideoSkia = { ...types, Skia };
      await buildBundle();
      const rig = require(BUNDLE) as AppRig;
      return { CanvasKit, Skia, rig };
    })();
    runtime.catch(() => { runtime = null; });
  }
  return runtime;
}
