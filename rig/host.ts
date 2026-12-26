// ----------------------------------------------------------------
// RigActor: one rigged monster, drawn by the app's own drawRig.
//
// A Node port of the host half of habitBeast's RiggedMonster.tsx: it loads
// the same layers in the same order, builds the same cuts / stretching cloth
// / geometry, and draws the same per-frame pose adjustments (head flip,
// knee scale, resting face). What differs is the clock: the app plays moves
// on Reanimated's UI thread in real time; here a scene schedules moves on a
// timeline in seconds and draws any frame by sampling it, which makes every
// render deterministic (seeded blinks, no wall clock).
//
// Keep in step with RiggedMonster.tsx when its loading or picture block
// changes (the rig itself — moves, drawing, cloth — comes from the app).
// ----------------------------------------------------------------
import * as fs from "fs";
import type { SkiaRuntime } from "./appRig";
import { mulberry32 } from "../utils/rng";

export type RigMood = "happy" | "okay" | "excited" | "sad" | "upset";

/** The app's RigOutfit: equipped item ids by slot (Closet ids), plus mouth style,
 *  mustache, and body-swap donors (`eyes`, `mainArm`, `offArm`, `mainLeg`, `offLeg`). */
export type RigOutfit = Partial<Record<
  "base" | "rollerblade" | "bottom" | "shoes" | "pants" | "body" | "cape" | "wig" | "hat" | "beard" | "mainHand"
  | "mouth" | "mustache" | "eyes" | "mainArm" | "offArm" | "mainLeg" | "offLeg", string>>;

/** A move as the app builds it (rigMoves.ts RigMove): opaque here, sampled by the app. */
export type RigMove = { duration: number; tracks: unknown[] } & Record<string, unknown>;

export interface RigActorSpec {
  /** App monster id ('1' Franky … '11' Bonder). */
  monsterId: string;
  outfit?: RigOutfit;
  /** Which way the head faces on screen (1 right, -1 left); omit for as drawn. */
  facing?: 1 | -1;
  /** The mood's mouth, shown whenever a move isn't pulling its own face. */
  mood?: RigMood;
  /** Seed for idle blinks and a held critter's glances. */
  seed?: number;
  /** Idle blinks between moves (default on). */
  idleBlink?: boolean;
  /** The render's frame rate: held-item physics steps once per frame (default 30). */
  fps?: number;
  /** Playback speed of moves (1 = the app's own timing; 1.25 plays them 25% faster). */
  tempo?: number;
}

/** RiggedMonster's SLOT_BONE (drawRig bone ids are looked up at load). */
const SLOT_BONE_NAMES: Record<string, "B_TORSO" | "B_HEAD" | "B_MAIN_ITEM"> = {
  cape: "B_TORSO", capeBottom: "B_TORSO", wig: "B_HEAD", wigBottom: "B_HEAD", hat: "B_HEAD", beard: "B_HEAD", mainHand: "B_MAIN_ITEM",
};

/** Ze move's head-turn slide is keyed for a Small's 7px seat (RiggedMonster SMALL_FLIP_SHIFT). */
const SMALL_FLIP_SHIFT = 7;

// Reanimated easings the critter beats use (rigCritter BEAT_SMOOTH / BEAT_BOING).
const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOutBack26 = (t: number) => { const s = 2.6, u = 1 - t; return 1 - u * u * ((s + 1) * u - s); };

interface Scheduled { at: number; move: RigMove }

export class RigActor {
  readonly monsterId: string;
  readonly name: string;
  readonly big: boolean;
  readonly holding: boolean;
  readonly outfit: RigOutfit;
  private readonly rt: SkiaRuntime;
  private assets: any;
  private geometry: any;
  private data: any;
  private flip: boolean;
  private flipShift: number;
  private turnShift: number;
  private restMouth: number;
  private restEye: number;
  private timeline: Scheduled[] = [];
  private blinks: number[] = [];
  private cloudLoaded = false;
  // Physics (held soft items and critters), stepped frame to frame.
  private softItem: any;
  private critter: any;
  private springPoints: number[] = [];
  private soft: number[];
  private springs: number[];
  private glide: number[] | null = null;
  private lastFrame: number | null = null;
  private readonly fps: number;
  /** Move playback speed: a move of `duration` ms takes duration / tempo ms on the timeline. */
  readonly tempo: number;
  private beats: { at: number; ms: number; ease: number; face: { from: number[]; to: number[]; blinks: number } }[] = [];

  private constructor(rt: SkiaRuntime, spec: RigActorSpec) {
    this.rt = rt;
    this.monsterId = spec.monsterId;
    this.outfit = { ...(spec.outfit ?? {}) };
    const { rig } = rt;
    this.name = rig.monsters.getMonsterNameById(spec.monsterId);
    this.big = rig.rigs.rigSizeGroup(spec.monsterId) === "Big";
    this.holding = !!this.outfit.mainHand;
    this.soft = rig.soft.SOFT_REST;
    this.springs = rig.critter.SPRINGS_UNPRIMED;
    this.flip = false; this.flipShift = 0; this.turnShift = 1; this.restMouth = 0; this.restEye = 0;
    this.fps = spec.fps ?? 30;
    this.tempo = Math.max(0.25, Math.min(4, spec.tempo ?? 1));
  }

  /** Loads the monster's parts and outfit (synchronous decode; Node has the files on disk). */
  static create(rt: SkiaRuntime, spec: RigActorSpec): RigActor {
    const a = new RigActor(rt, spec);
    a.load(spec);
    return a;
  }

  private image(src: unknown): any {
    if (src == null) return null;
    return loadSkImage(this.rt, String(src));
  }

  private load(spec: RigActorSpec): void {
    const { rig } = this.rt;
    const R = rig.rigs, M = rig.monsters, C = rig.clothing;
    const id = this.monsterId, fit = this.outfit, tier = "full";
    if (!rig.outfit.isRigged(id)) throw new Error(`Monster ${id} has no live rig in the app.`);
    const images = R.getRigImages(id, tier);
    const armDonors = rig.outfit.rigOutfitArmDonors(fit);
    const legDonors = rig.outfit.rigOutfitLegDonors(fit);
    const baseData = R.getRigData(id);
    const baseSkel = R.getRigSkeleton(id);
    const data = R.withDonorArmData(baseData, armDonors);
    const skel = R.withDonorLegSkeleton(R.withDonorArmSkeleton(baseSkel, armDonors), legDonors);
    this.data = data;

    const specs = layerSpecs(rig, id, fit, tier);
    const mouthStyle = fit.mouth ?? "default";
    const mainSrc = fit.mainArm ?? id, offSrc = fit.offArm ?? id;
    const mainImages = R.getRigImages(mainSrc, tier) ?? images;
    const mainLegImages = R.getRigImages(fit.mainLeg ?? id, tier) ?? images;
    const offLegImages = R.getRigImages(fit.offLeg ?? id, tier) ?? images;
    const ride = R.getRigRide(fit);

    const [torso, head] = [images.torso, images.head].map(s => this.image(s));
    const [mainLeg, mainLegBent, offLeg, offLegBent] =
      [mainLegImages.mainLeg, mainLegImages.mainLegBent, offLegImages.offLeg, offLegImages.offLegBent].map(s => this.image(s));
    const mainArm = [M.getMainArmImage(mainSrc, "rest", tier), mainImages.mainArmBent, M.getMainArmImage(mainSrc, "fist", tier), mainImages.mainArmFistBent].map(s => this.image(s));
    const offArm = R.OFF_ARM_DRAWINGS.map((pose: string) => this.image(M.getOffArmImage(offSrc, pose, tier)));
    const eyes = R.RIG_EYE_STATES.map((state: string) => this.image(M.getEyeImage(fit.eyes ?? id, state, tier, id)));
    const mouths = R.RIG_MOUTHS.map((expr: string) => this.image(M.getMouthImage(id, expr, mouthStyle, tier)));
    const mustaches = fit.mustache ? R.RIG_MOUTHS.map((expr: string) => this.image(M.getMustacheImage(id, expr, fit.mustache, tier))) : [];
    const shadows = R.RIG_SHADOW_POSES.map((pose: string) => this.image(R.getShadowImage(pose, "half")));
    const board = fit.bottom && ride?.deckBottom ? this.image(C.getClothingImage(id, fit.bottom, "bottom", tier)) : null;
    const layerImages = specs.map(s => this.image(s.source));
    const rolling = specs.map(s => (s.slot === "rollerblade" ? this.image(R.getRigBladeRollImage(id, s.itemId, tier)) : null));
    if (!torso || !head || !mainLeg || !mainLegBent || !offLeg || !offLegBent) throw new Error(`Rig art missing for monster ${id}.`);

    // Stretching cloth: split each cut item by who owns its pixels (rigCloth.ts).
    const reaches = specs.map(s => rig.cloth.rigClothReach(s.slot, s.itemId));
    let own: any = null;
    if (data && mainArm[0] && offArm[0] && reaches.some((r: any) => r?.arms && !r.precut)) {
      const key = [id, tier, images.torso, mainLegImages.mainLeg, offLegImages.offLeg,
        M.getMainArmImage(mainSrc, "rest", tier), M.getOffArmImage(offSrc, R.OFF_ARM_DRAWINGS[0], tier)].join("|");
      try {
        own = rig.cloth.rigOwnersFor(key, { torso, mainArm: mainArm[0], offArm: offArm[0], mainLeg, offLeg }, !!data.mirror, data.headCut);
      } catch (e) { console.warn("[rig cloth] owners failed, sleeves stay rigid", e); }
    }
    const geometry = rig.geometry.rigGeometry(data, skel);
    const cuts = rig.cuts.buildRigCuts(data, skel);
    const D = rig.draw;
    const layers: any[] = [];
    specs.forEach((s, i) => {
      const image = layerImages[i];
      if (!image) return;
      const reach = reaches[i];
      const owned = !!reach?.arms && !reach.precut;
      let clothArt: any = null;
      try {
        clothArt = data && reach && (!owned || own) ? rig.cloth.splitRigCloth(image, !!data.mirror, owned && own ? own.owners : null) : null;
      } catch (e) { console.warn(`[rig cloth] ${s.itemId} split failed, stays rigid`, e); }
      let skin: any = null;
      try {
        skin = clothArt && reach ? rig.cloth.buildRigSkin(clothArt, reach, data, skel, cuts.head, own) : null;
      } catch (e) { console.warn(`[rig cloth] ${s.itemId} skin failed, stays rigid`, e); }
      const critter = s.slot === "mainHand" ? R.getRigCritter(id, s.itemId, tier) : null;
      layers.push({
        image: clothArt ? clothArt.body.image : image,
        pass: s.pass,
        bone: D[SLOT_BONE_NAMES[s.slot] ?? "B_TORSO"],
        needsFist: s.slot === "mainHand",
        rolling: rolling[i],
        pieces: skin ? [] : rig.cuts.rigItemPieces(s.slot, s.itemId, cuts),
        skin,
        soft: s.slot === "mainHand" ? R.getRigSoftItem(id, s.itemId) : null,
        critter: critter ? D.makeCritterArt(critter) : null,
      });
    });

    this.assets = {
      torso, head, mainLeg, mainLegBent, offLeg, offLegBent, mainArm, offArm, eyes, mouths, mustaches, shadows, layers,
      board, deckBottom: ride?.deckBottom ?? 800, cloud: [],
      holding: !!fit.mainHand,
      longPants: !!fit.pants && R.RIG_LONG_PANTS.has(fit.pants),
      closedShoes: [fit.shoes, fit.rollerblade].some(x => !!x && R.RIG_CLOSED_SHOES.has(x)),
    };
    this.geometry = geometry;

    // Facing and resting face (RiggedMonster's picture block constants).
    const mirror = !!data.mirror;
    const rigFacing = spec.facing === undefined ? undefined : mirror ? -spec.facing : spec.facing;
    this.flip = rigFacing !== undefined && rigFacing !== data.headFacing;
    this.flipShift = data.headFlipShift ?? 0;
    this.turnShift = this.flipShift / SMALL_FLIP_SHIFT;
    this.restMouth = spec.mood ? Math.max(0, R.RIG_MOUTHS.indexOf(spec.mood)) : 0;
    this.restEye = 0;

    this.softItem = R.getRigSoftItem(id, fit.mainHand);
    this.critter = R.getRigCritter(id, fit.mainHand, tier);
    this.springPoints = this.critter ? rig.critter.critterSprings(this.critter) : [];

    // Seeded idle blinks (the app: every 2.5–5.5 s while no move plays).
    const rnd = mulberry32((spec.seed ?? 1) * 7919 + Number(id));
    if (spec.idleBlink !== false) {
      for (let t = 0.6 + rnd() * 1.5; t < 600; t += 2.5 + rnd() * 3) this.blinks.push(t);
    }
    // A held critter glances and blinks on its own clock (rigCritter nextCritterBeat).
    if (this.critter) {
      let current = [0, 0, 0];
      const saveRandom = Math.random;
      Math.random = rnd; // nextCritterBeat draws from Math.random; seed it for a reproducible render
      try {
        for (let t = 0.6 + rnd() * 1.4; t < 120;) {
          const plan = rig.critter.nextCritterBeat(current, this.critter);
          this.beats.push({ at: t, ms: plan.ms, ease: plan.ease, face: { from: current, to: plan.to, blinks: plan.blinks } });
          current = plan.to;
          t += (plan.ms + plan.wait) / 1000;
        }
      } finally { Math.random = saveRandom; }
    }
  }

  /** Mood for the resting mouth from here on (a reaction can change it). */
  setMood(mood: RigMood): void {
    this.restMouth = Math.max(0, this.rt.rig.rigs.RIG_MOUTHS.indexOf(mood));
  }

  /** Plays `move` starting at `atSec` (a later move cuts in on an earlier one, as in the app). */
  play(move: RigMove, atSec: number): void {
    this.timeline.push({ at: atSec, move });
    this.timeline.sort((x, y) => x.at - y.at);
    if (!this.cloudLoaded && move.tracks[this.rt.rig.rigs.RIG_CH.cloud]) {
      this.assets.cloud = this.rt.rig.rigs.RIG_CLOUD_FRAMES.map((f: string) => this.image(f)).filter(Boolean);
      this.cloudLoaded = true;
    }
  }

  /** Plays a named library move (RIG_LIBRARY: jump, floss, megaBurp, rideTrick, stroll …). */
  playNamed(name: string, atSec: number, ride: any = null, stroll: any = null): RigMove {
    const move = this.rt.rig.idle.idleMove(name, ride, stroll) as RigMove;
    this.play(move, atSec);
    return move;
  }

  /** Seconds `move` lasts on this actor's timeline (its duration at this tempo). */
  secs(move: RigMove): number {
    return move.duration / 1000 / this.tempo;
  }

  /** The move playing at `t`, and its local clock in ms (null = resting). */
  private active(t: number): { move: RigMove | null; ms: number } {
    let cur: Scheduled | null = null;
    for (const s of this.timeline) { if (s.at <= t) cur = s; else break; }
    const ms = cur ? (t - cur.at) * 1000 * this.tempo : 0;
    if (cur && ms < cur.move.duration) return { move: cur.move, ms };
    const busyUntil = cur ? cur.at + this.secs(cur.move) : -1;
    const blink = this.blinks.find(b => b <= t && t < b + 0.14 && b > busyUntil);
    if (blink !== undefined) return { move: this.rt.rig.moves.RIG_BLINK, ms: (t - blink) * 1000 };
    return { move: null, ms: 0 };
  }

  /** Seconds until the actor's last scheduled move ends. */
  get busyUntil(): number {
    return this.timeline.reduce((m, s) => Math.max(m, s.at + this.secs(s.move)), 0);
  }

  /**
   * Brings the held item's swing and the critter's springs up to frame `f`.
   * Physics steps on a fixed frame grid from frame 0, so a frame range drawn
   * on its own (a parallel worker's chunk) swings exactly as it would in a
   * straight render; going back in time replays from the start.
   */
  private physicsTo(f: number): void {
    if (!this.softItem && !this.critter) return;
    if (this.lastFrame === null || f < this.lastFrame) {
      this.soft = this.rt.rig.soft.SOFT_REST;
      this.springs = this.rt.rig.critter.SPRINGS_UNPRIMED;
      this.glide = null;
      this.lastFrame = -1;
    }
    for (let k = (this.lastFrame as number) + 1; k <= f; k++) {
      const t = k / this.fps;
      const { move, ms } = this.active(t);
      this.stepPhysics(this.rt.rig.moves.sampleMove(move, ms), k === 0 ? 0 : 1 / this.fps, k === 0);
    }
    this.lastFrame = f;
  }

  private stepPhysics(p0: number[], dt: number, fresh: boolean): void {
    const { rig } = this.rt;
    const g = this.geometry, CH = rig.rigs.RIG_CH, A = rig.anchors;
    const p = p0.slice();
    p[CH.fist] = 1;
    const gl = rig.soft.glideStep(fresh ? null : this.glide, p[CH.sway]);
    this.glide = gl;
    const slide = gl[0] + gl[1];
    const lift = Math.max(0, p[CH.lift]);
    if (this.softItem) {
      const mirrored = g.mirror;
      const held = A.itemPoint(p, g, mirrored ? 600 - this.softItem.pivot.x : this.softItem.pivot.x, this.softItem.pivot.y);
      const w = A.tipPoint(p, g, held[0], held[1]);
      const ta = A.itemPoint(p, g, 0, 0), tb = A.itemPoint(p, g, 100, 0);
      const ra = A.tipPoint(p, g, ta[0], ta[1]), rb = A.tipPoint(p, g, tb[0], tb[1]);
      const turn = Math.atan2(rb[1] - ra[1], rb[0] - ra[0]);
      const prev = fresh ? rig.soft.SOFT_REST : this.soft;
      this.soft = rig.soft.stepSoftItem(prev, this.softItem, w[0], w[1] - lift, dt, slide, turn, mirrored);
    }
    if (this.critter) {
      const n = this.springPoints.length / 3;
      const world: number[] = [];
      for (let j = 0; j < n; j++) {
        const held = A.itemPoint(p, g, this.springPoints[j * 3], this.springPoints[j * 3 + 1]);
        const w = A.tipPoint(p, g, held[0], held[1]);
        world.push(w[0], w[1] - lift);
      }
      const a0 = A.itemPoint(p, g, 0, 0), b0 = A.itemPoint(p, g, 100, 0);
      const a = A.tipPoint(p, g, a0[0], a0[1]), b = A.tipPoint(p, g, b0[0], b0[1]);
      const prev = fresh ? rig.critter.SPRINGS_UNPRIMED : this.springs;
      this.springs = rig.critter.stepCritterSprings(prev, this.springPoints, world, Math.atan2(b[1] - a[1], b[0] - a[0]), this.critter, dt, slide);
    }
  }

  private critterFrame(t: number): number[] {
    const { rig } = this.rt;
    let face = rig.critter.CRITTER_STILL, ft = 1;
    for (const b of this.beats) {
      if (b.at > t) break;
      face = b.face;
      const u = Math.min(1, (t - b.at) / Math.max(0.001, b.ms / 1000));
      ft = b.ease === rig.critter.BEAT_BOING ? easeOutBack26(u) : b.ease === rig.critter.BEAT_SMOOTH ? easeInOutQuad(u) : u;
    }
    const f = rig.critter.critterFace(face, ft);
    const n = this.springPoints.length / 3;
    for (let j = 0; j < n; j++) {
      const o = rig.critter.springOffset(this.springs, j);
      f.push(o[0], o[1]);
    }
    return f;
  }

  /**
   * Draws the monster at time `t` (seconds) with its 600×800 art box at
   * (x, y) and `width` px wide. Call frames in time order (held-item physics).
   */
  draw(canvas: any, t: number, x: number, y: number, width: number): void {
    const { rig } = this.rt;
    const CH = rig.rigs.RIG_CH;
    this.physicsTo(Math.round(t * this.fps));
    const { move, ms } = this.active(t);
    const p = (rig.moves.sampleMove(move, ms) as number[]).slice();
    const g = this.geometry;
    if (this.turnShift !== 1) p[CH.headShift] = p[CH.headShift] * this.turnShift;
    const knee = g.kneeScale;
    if (knee !== 1) { p[CH.mainFoot] *= knee; p[CH.offFoot] *= knee; }
    if (this.flip) {
      const s = p[CH.headScaleX];
      p[CH.headScaleX] = -s;
      p[CH.headShift] = p[CH.headShift] + this.flipShift * s;
    }
    if (p[CH.mouth] === 0) p[CH.mouth] = this.restMouth;
    if (p[CH.eye] === 0) p[CH.eye] = this.restEye;
    const face = this.critter ? this.critterFrame(t) : [];

    canvas.save();
    canvas.translate(x, y);
    const s = width / 600;
    canvas.scale(s, s);
    if (this.data.mirror) {
      canvas.translate(300, 400);
      canvas.scale(-1, 1);
      canvas.translate(-300, -400);
    }
    rig.draw.drawRig(canvas, p, this.assets, g, false, null, this.soft, face);
    canvas.restore();
  }
}

interface LayerSpec { source: unknown; slot: string; itemId: string; pass: number }

/** RiggedMonster's layerSpecs: the outfit's layers in draw order. */
function layerSpecs(rig: SkiaRuntime["rig"], monsterId: string, outfit: RigOutfit, tier: string): LayerSpec[] {
  const C = rig.clothing, R = rig.rigs;
  const specs: LayerSpec[] = [];
  const add = (slot: string, itemId: string, pass: number, source: unknown) => {
    if (source != null) specs.push({ slot, itemId, pass, source });
  };
  if (outfit.wig) add("wigBottom", outfit.wig, 0, C.getClassPairedBottomImage(monsterId, outfit.wig, tier));
  if (outfit.cape) add("capeBottom", outfit.cape, 0, C.getClassPairedBottomImage(monsterId, outfit.cape, tier));
  if (outfit.mainHand) add("mainHand", outfit.mainHand, 0, C.getClothingImage(monsterId, outfit.mainHand, "mainHand", tier));
  for (const slot of ["base", "rollerblade", "shoes", "pants", "body", "cape"] as const) {
    const id = outfit[slot];
    if (!id) continue;
    const top = slot === "body" ? R.getRigTopArt(monsterId, id, tier) : null;
    if (top) {
      add(R.RIG_SLEEVES_SLOT, id, 1, top.sleeves);
      add(slot, id, 1, top.chest);
      continue;
    }
    add(slot, id, 1, C.getClothingImage(monsterId, id, slot, tier));
  }
  for (const slot of ["wig", "hat", "beard"] as const) {
    const id = outfit[slot];
    if (id) add(slot, id, 2, C.getClothingImage(monsterId, id, slot, tier));
  }
  return specs;
}

const skImageCache = new Map<string, any>();
/**
 * Decodes an image file into a raster SkImage once per process. CanvasKit's
 * MakeImageFromEncoded is lazy (decoded on draw, held in a small decode
 * cache), and a monster draws ~40 full-canvas layers a frame, so it would
 * re-decode webp every frame; the pixels are copied into a plain raster
 * image instead.
 */
export function loadSkImage(rt: SkiaRuntime, file: string): any {
  let img = skImageCache.get(file);
  if (img === undefined) {
    const data = rt.Skia.Data.fromBytes(new Uint8Array(fs.readFileSync(file)));
    const lazy = rt.Skia.Image.MakeImageFromEncoded(data);
    img = lazy ? toRaster(rt, lazy) : null;
    skImageCache.set(file, img);
  }
  return img;
}

function toRaster(rt: SkiaRuntime, lazy: any): any {
  const ck = rt.CanvasKit;
  const w = lazy.width(), h = lazy.height();
  const info = { width: w, height: h, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Premul, colorSpace: ck.ColorSpace.SRGB };
  const px: Uint8Array | null = lazy.ref.readPixels(0, 0, info);
  if (!px) return lazy;
  const raster = ck.MakeImage(info, px, w * 4);
  if (!raster) return lazy;
  // Wrap it back into RN Skia's JsiSkImage so the rig's calls (makeShaderOptions …) work.
  const JsiSkImage = Object.getPrototypeOf(lazy).constructor;
  return new JsiSkImage(ck, raster);
}
