// ----------------------------------------------------------------
// ⚔️ Battle Tape: two rigged monsters fight in the 6.2 replay style.
//
// The look follows habitBeast's BattleReplayScreen ("ze battle tape", Dec
// 2026): full-body fighters facing each other, name / class chip / HP bar
// with a damage ghost under each, ONE turn card at a time that crossfades in
// from the actor's side, damage numbers popping off the target, and the
// seismograph tape along the bottom. The moves are the app's own: each turn
// is a real battle action, played through battleSpecForAction →
// buildBattleMove (unique moves per action), the target reels with
// buildHitMove when the spark lands, both fighters square up with a taunt
// (RIG_TAUNTS) and the fight ends on a victory move and a sulk.
//
// The fight itself is scripted (a seeded, believable HP curve that ends in a
// knockout), not run through the battle engine: the video only needs to
// look like a real fight.
// ----------------------------------------------------------------
import { SKRSContext2D, Canvas, createCanvas, drawPopText, clamp01, easeOutBack, easeOutCubic, registerFonts, FONT_BANGERS, FONT_PLAYFAIR, loadImageCached, drawLabBackdrop } from "../utils/canvasKit";
import { mulberry32, pick, shuffle } from "../utils/rng";
import { LAB_BACKDROP, LAB_STYLES, LabStyle, skinAccent } from "../d20/render";
import { loadAppRig, SkiaRuntime } from "../rig/appRig";
import { RigActor, RigMove } from "../rig/host";
import { RigLayer } from "../rig/layer";
import { randomOutfit, rigRoster, findMonster, RigMonster } from "../rig/outfits";
import { boxTop, groundY, rigScaleFor, drawFloorLight, drawHeader, drawCtaBeat } from "./rigStage";
import type { Segment } from "./encode";
import { Camera } from "./camera";
import { drawSticker } from "./popups";
import { battleActionSfx, sfx, cues, AudioCue } from "./sfx";
import type { RigOutfit } from "../rig/host";

/** BATTLE_COLORS / _CHEM / _BIO from the app's theme.ts (the lab's forge palette). */
const PALETTES: Record<LabStyle, { primary: string; danger: string; accent: string; background: string; border: string }> = {
  steam: { primary: "#D4590A", danger: "#C92020", accent: "#B8860B", background: "#110A06", border: "#5A2A10" },
  chem: { primary: "#FF3300", danger: "#D43838", accent: "#C49A3A", background: "#070D16", border: "#2C4356" },
  bio: { primary: "#EC4E20", danger: "#9C3324", accent: "#B8A03A", background: "#0A150A", border: "#2A3D22" },
};
const TEXT = "#F4EBDD", TEXT_DIM = "#A99C8A", GHOST = "#F4E6D0", HEAL = "#39FF14", MISS = "#9A9A9A", SHIELD = "#00B4D8";
const CATEGORIES = ["exercise", "generalHealth", "cleanliness", "community", "creativity", "mentalHealth"];
const SPEC_IDS = ["reanimator", "apothecary", "sanitarian", "mesmerist", "artificer", "alienist"];

// Replay timing (BattleReplayScreen): pre-battle ≥ 1.8s, ≥ 2s per turn, a
// spark lands 520ms after the move lets go, cards crossfade 340 / 100ms.
const PRE_MIN = 1.8, TURN_MIN = 2.0, TRAVEL = 0.52, CARD_OUT = 0.34, CARD_IN_DELAY = 0.1, TAUNT_STAGGER = 0.25;

type Side = "left" | "right";
interface Turn {
  actor: Side; actionId: string; name: string; type: string; category: string; tier: number;
  damage: number; heal: number; shield: number; crit: boolean; missed: boolean;
  at: number; dur: number; release: number; impact: number;
  hp: Record<Side, number>; sh: Record<Side, number>;
}

export interface BattleSceneOpts {
  W: number; H: number; fps: number; seed: number; rng: () => number;
  left?: string; right?: string;
  lab?: LabStyle;
  turns: number;
  /** Move playback speed (1 = the app's timing). */
  tempo?: number;
  /** `subtext: ""` leaves the line out. */
  headline?: string; subtext?: string; cta?: string;
  /** The episode's hero on the left, in his own fit (rides come off: blades would roll into the foe). */
  hero?: { monsterId: string; outfit: RigOutfit; name: string; spec?: string; tier?: number };
  /** Who wins (default: a coin flip). */
  winner?: Side;
  /** The hero's opening move and finisher (app action ids); his other turns come from `heroCategory`. */
  heroMoves?: { first?: string; finisher?: string };
  heroCategory?: string;
  /** Size of the "POWERED BY YOUR … HABITS" sticker (default 34; 44+ puts it centre stage). */
  stickerSize?: number;
  /** The "POWERED BY YOUR … HABITS" sticker on the first move (default on; off when the story already said it). */
  poweredBy?: boolean;
  /** A sticker on the final blow (e.g. where the move came from). */
  finisherSticker?: string;
}

interface Fighter {
  side: Side; monster: RigMonster; actor: RigActor; holding: boolean; name: string;
  spec: string; tier: number; cx: number;
}

export async function buildBattleScene(o: BattleSceneOpts): Promise<Segment & { describe: string; lab: LabStyle }> {
  const { W, H, fps, rng } = o;
  const tempo = o.tempo ?? 1;
  const rt = await loadAppRig();
  const { rig } = rt;
  registerFonts();
  const portrait = W / H < 0.8;
  const unit = Math.min(W, H);
  const lab = o.lab ?? pick(LAB_STYLES, rng);
  const pal = PALETTES[lab];

  // ---- fighters ----
  const roster = rigRoster(rt);
  const leftM = findMonster(rt, o.hero?.monsterId ?? o.left) ?? pick(roster, rng);
  const rightM = findMonster(rt, o.right) ?? pick(roster.filter(m => m.id !== leftM.id), rng);
  const used = new Set<string>();
  const L = layout(W, H);
  const mkFighter = (side: Side, m: RigMonster, seedOff: number): Fighter => {
    // On foot: a fighter on blades would roll into its foe.
    let outfit = randomOutfit(rt, m.id, rng, { used, ride: "none" });
    if (side === "left" && o.hero) {
      outfit = { ...o.hero.outfit };
      delete outfit.rollerblade;
      delete outfit.bottom;
    }
    return {
      side, monster: m, holding: !!outfit.mainHand, name: side === "left" && o.hero ? o.hero.name : m.name,
      actor: RigActor.create(rt, { monsterId: m.id, outfit, facing: side === "left" ? 1 : -1, mood: "okay", seed: o.seed + seedOff, fps, tempo }),
      spec: side === "left" && o.hero?.spec ? o.hero.spec : pick(SPEC_IDS, rng),
      tier: side === "left" && o.hero?.tier ? o.hero.tier : 1 + Math.floor(rng() * 3),
      cx: side === "left" ? L.leftX : L.rightX,
    };
  };
  const F: Record<Side, Fighter> = { left: mkFighter("left", leftM, 1), right: mkFighter("right", rightM, 2) };
  const other = (s: Side): Side => (s === "left" ? "right" : "left");

  // ---- the fight script ----
  const n = Math.max(3, Math.min(8, Math.round(o.turns)));
  const winner: Side = o.winner ?? (rng() < 0.5 ? "left" : "right");
  const loser = other(winner);
  const first: Side = n % 2 === 1 ? winner : loser; // so the winner lands the last blow
  const pools = actionPools(rt);
  const cats = shuffle(CATEGORIES, rng);
  const maxHP = 40 + Math.floor(rng() * 4) * 5;
  const script: Omit<Turn, "at" | "dur" | "release" | "impact" | "hp" | "sh">[] = [];
  for (let i = 0; i < n; i++) {
    const actor: Side = i % 2 === 0 ? first : other(first);
    const last = i === n - 1;
    const support = !last && i > 0 && rng() < 0.28;
    const category = cats[i % cats.length];
    const kind = support ? pick(["heal", "defense", "buff"], rng) : (rng() < 0.3 ? "special" : "attack");
    const heroTurn = !!o.hero && actor === "left";
    const forced = heroTurn ? (i === 0 ? o.heroMoves?.first : last ? o.heroMoves?.finisher : undefined) : undefined;
    const cat = heroTurn && o.heroCategory ? o.heroCategory : category;
    const action = (forced ? pools.all.find(a => a.id === forced) : undefined)
      ?? pickAction(pools, cat, kind, rng) ?? pickAction(pools, cat, "attack", rng) ?? pick(pools.all, rng);
    script.push({
      actor, actionId: action.id, name: action.name, type: action.type, category: action.category, tier: action.tier,
      damage: 0, heal: 0, shield: 0, crit: false, missed: false,
    });
  }
  // HP: the loser goes down on the last blow, the winner ends bruised.
  const dealt = (s: Side) => script.filter(t => t.actor === s && (t.type === "attack" || t.type === "special"));
  for (const t of script) {
    if (t.type === "heal") t.heal = 4 + Math.floor(rng() * 6);
    if (t.type === "defense") t.shield = 5 + Math.floor(rng() * 5);
  }
  const loserSupport = script.filter(t => t.actor === loser).reduce((s, t) => s + t.heal + t.shield, 0);
  const winnerHits = dealt(winner);
  const need = maxHP + loserSupport;
  const weights = winnerHits.map((_, i) => 0.7 + rng() * 0.6 + (i === winnerHits.length - 1 ? 0.5 : 0));
  const wsum = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  winnerHits.forEach((t, i) => {
    t.damage = i === winnerHits.length - 1 ? need - acc : Math.max(2, Math.round((need * weights[i]) / wsum));
    acc += t.damage;
  });
  if (winnerHits.length) {
    const lastHit = winnerHits[winnerHits.length - 1];
    if (lastHit.damage < 4) { lastHit.damage += 6; }
    lastHit.crit = rng() < 0.6;
  }
  const loserHits = dealt(loser);
  const bruise = maxHP * (0.45 + rng() * 0.3);
  loserHits.forEach((t, i) => {
    t.missed = loserHits.length > 1 && i > 0 && rng() < 0.18;
    t.damage = t.missed ? 0 : Math.max(2, Math.round(bruise / loserHits.length * (0.7 + rng() * 0.6)));
    t.crit = !t.missed && rng() < 0.2;
  });
  winnerHits.slice(0, -1).forEach(t => { t.crit = rng() < 0.25; });

  // ---- timeline ----
  const tauntL = rig.idle.pickRigBeat(rig.idle.RIG_TAUNTS, F.left.holding, rng) as RigMove;
  const tauntR = rig.idle.pickRigBeat(rig.idle.RIG_TAUNTS, F.right.holding, rng) as RigMove;
  const INTRO = 0.6;
  F.left.actor.play(tauntL, INTRO);
  F.right.actor.play(tauntR, INTRO + TAUNT_STAGGER);
  const preDur = Math.max(PRE_MIN / tempo, Math.max(F.left.actor.secs(tauntL), F.right.actor.secs(tauntR) + TAUNT_STAGGER) + 0.4);
  let cursor = INTRO + preDur;
  const hp: Record<Side, number> = { left: maxHP, right: maxHP };
  const sh: Record<Side, number> = { left: 0, right: 0 };
  const turns: Turn[] = [];
  script.forEach((s, i) => {
    const fighter = F[s.actor];
    const aim = rig.rigs.rigDir(fighter.monster.id, s.actor === "left" ? 1 : -1);
    const spec = rig.battle.battleSpecForAction(s.actionId, aim);
    const move = (spec ? rig.battle.buildBattleMove(spec) : rig.moves.RIG_MOVES.punch) as RigMove & { release?: number };
    const at = cursor + 0.05;
    fighter.actor.play(move, at);
    const release = (move.release ?? 350) / 1000 / tempo;
    const offensive = s.type === "attack" || s.type === "special";
    const impact = offensive ? release + TRAVEL / tempo : release;
    // Apply the turn's numbers (shield soaks damage first).
    const target = other(s.actor);
    if (s.damage > 0) {
      const soak = Math.min(sh[target], s.damage);
      sh[target] -= soak;
      hp[target] = Math.max(0, hp[target] - (s.damage - soak));
      const hit = rig.battle.buildHitMove(rig.rigs.rigDir(F[target].monster.id, target === "left" ? 1 : -1), s.crit ? 1.8 : 1) as RigMove;
      F[target].actor.play(hit, at + impact);
    }
    if (s.heal > 0) hp[s.actor] = Math.min(maxHP, hp[s.actor] + s.heal);
    if (s.shield > 0) sh[s.actor] += s.shield;
    if (i === script.length - 1) hp[target] = 0;
    const dur = Math.max(TURN_MIN / tempo, fighter.actor.secs(move) + 0.3, impact + 0.9);
    turns.push({ ...s, at, dur, release, impact, hp: { ...hp }, sh: { ...sh } });
    cursor += dur;
  });
  const outcomeAt = cursor + 0.15;
  const victory = rig.idle.pickRigBeat(rig.idle.RIG_VICTORY, F[winner].holding, rng) as RigMove;
  const defeat = rig.idle.pickRigBeat(rig.idle.RIG_DEFEAT, F[loser].holding, rng) as RigMove;
  F[winner].actor.play(victory, outcomeAt + 0.2);
  F[loser].actor.play(defeat, outcomeAt + 0.2 + TAUNT_STAGGER);
  const outcomeDur = Math.max(1.6, Math.max(F[winner].actor.secs(victory), F[loser].actor.secs(defeat) + TAUNT_STAGGER) + 0.5);
  const endAt = outcomeAt + outcomeDur;
  const ctaSec = o.cta?.trim() ? 1.9 : 0;
  const totalSec = endAt + ctaSec;
  const frames = Math.round(totalSec * fps);

  // HP / shield before each stop (stop 0 = pre-battle, k = after turn k).
  const hpAt = (k: number): Record<Side, number> => (k <= 0 ? { left: maxHP, right: maxHP } : turns[Math.min(k, turns.length) - 1].hp);
  const shAt = (k: number): Record<Side, number> => (k <= 0 ? { left: 0, right: 0 } : turns[Math.min(k, turns.length) - 1].sh);
  const maxMoved = Math.max(1, ...turns.map(t => t.damage + t.heal + t.shield));
  const typeColors: Record<string, string> = rig.actions.ACTION_TYPE_COLORS;
  const catColors: Record<string, string> = rig.collections.CATEGORY_COLORS;

  // ---- art ----
  const backdrop = await battleBackdrop(lab, W, H, pal.background);
  // Camera: leans toward each target and kicks when a hit lands (harder on a crit).
  const cam = new Camera(W, H, [{ t: 0, zoom: 1.0 }, { t: INTRO + preDur, zoom: 1.04 }]);
  for (const tu of turns) {
    const target = tu.actor === "left" ? 1 : -1;
    cam.key({ t: tu.at + tu.impact, zoom: 1.07, x: W / 2 + target * W * 0.035, y: L.feetY - L.fighterW * 0.45, ease: "inOut" });
    if (tu.damage > 0) cam.punch(tu.at + tu.impact, tu.crit ? 0.12 : 0.045, tu.crit ? 0.6 : 0.35);
  }
  cam.key({ t: outcomeAt + 0.3, zoom: 1.0, ease: "out" });
  const layer = new RigLayer(rt, W, H, rigScaleFor(L.fighterW * cam.maxZoom));
  const catNames: Record<string, string> = rig.collections.CATEGORY_NAMES ?? {};
  const ground: Record<Side, number> = { left: groundY(rt, F.left.monster.id), right: groundY(rt, F.right.monster.id) };
  const headline = o.headline?.trim() || "BATTLE REPLAYS";
  const subtext = o.subtext === undefined ? "A unique move for every action" : o.subtext.trim();
  const specLabel = (f: Fighter) => {
    try { return rig.specs.formatSpecLabel(f.spec, f.tier); } catch { return `${f.spec.toUpperCase()} T${f.tier}`; }
  };
  const specColor = (f: Fighter) => rig.specs.SPEC_COLORS?.[f.spec] ?? pal.accent;

  const audio: AudioCue[] = cues(
    sfx("challengeSent", 0.15, { gain: 0.8 }),
    ...turns.map(tu => {
      const offensive = tu.type === "attack" || tu.type === "special";
      if (offensive && tu.missed) return sfx("sweep", tu.at + tu.impact, { gain: 0.5 });
      return battleActionSfx(tu.type, tu.crit, tu.at + (offensive ? tu.impact : tu.release));
    }),
    sfx("victory", outcomeAt + 0.1),
  );

  return {
    frames,
    lab,
    audio,
    describe: `${F.left.name} vs ${F.right.name} (${lab}) · ${turns.map(t => t.name).join(" → ")} · ${F[winner].name} wins`,
    async draw(ctx: SKRSContext2D, f: number) {
      const t = f / fps;
      const cs = cam.at(t);
      // Which stop the tape is on, and the turn playing now.
      let stop = 0;
      turns.forEach((tu, i) => { if (t >= tu.at - 0.05) stop = i + 1; });
      if (t >= outcomeAt) stop = turns.length + 1;
      const cur = stop >= 1 && stop <= turns.length ? turns[stop - 1] : null;

      // Screen shake on a crit landing.
      let shake = 0;
      if (cur && cur.crit && cur.damage > 0) {
        const k = t - (cur.at + cur.impact);
        if (k > 0 && k < 0.35) shake = Math.sin(k * 90) * unit * 0.012 * (1 - k / 0.35);
      }

      // The arena (backdrop, fighters, sparks, panels, numbers) rides the camera; the chrome (title, cards, tape) stays put.
      ctx.save();
      cam.apply(ctx, cs);
      ctx.drawImage(backdrop, 0, 0);
      for (const s of ["left", "right"] as Side[]) drawFloorLight(ctx, F[s].cx + shake, L.feetY, L.fighterW, lab, 0.8);
      ctx.restore();

      // Fighters (the loser dims a touch at the end, as the app fades it).
      layer.begin();
      for (const s of ["left", "right"] as Side[]) {
        const fx = F[s];
        const [x, y] = cam.pt(cs, fx.cx - L.fighterW / 2 + shake, boxTop(L.feetY, L.fighterW, ground[s]));
        layer.draw(fx.actor, t, x, y, cam.len(cs, L.fighterW));
      }
      layer.composite(ctx);

      ctx.save();
      cam.apply(ctx, cs);
      // Sparks: a comet from actor to target, then a burst where it lands.
      if (cur && (cur.type === "attack" || cur.type === "special")) {
        drawSpark(ctx, L, F, cur, t, catColors[cur.category] ?? typeColors[cur.type] ?? "#fff", unit);
      }

      // Numbers off the monsters.
      if (cur) drawPops(ctx, L, F, cur, t, unit);
      ctx.restore();

      // Fighter panels: name, class chip, HP bar with the damage ghost (UI: stays put).
      for (const s of ["left", "right"] as Side[]) {
        const fx = F[s];
        const { shown, ghost, shield } = hpView(s, t, turns, hpAt, shAt, maxHP);
        drawFighterPanel(ctx, L, s, fx.name, specLabel(fx), specColor(fx), shown, ghost, shield, maxHP, pal, unit);
      }

      if (t < endAt) {
        drawHeader(ctx, W, H, t, headline, subtext);
        drawTitleBar(ctx, L, t, stop, turns.length, pal);
      }

      // One turn card at a time, crossfading.
      drawCards(ctx, L, turns, t, stop, F, typeColors, catColors, pal, unit);
      // Ze first move says where moves come from: ze player's habits.
      if (turns.length && o.poweredBy !== false) {
        const t0 = turns[0];
        const cat = (catNames[t0.category] ?? t0.category).toUpperCase();
        const big = (o.stickerSize ?? 34) >= 44;
        drawSticker(ctx, {
          x: big ? L.W / 2 : t0.actor === "left" ? L.margin + L.cardW * 0.6 : L.W - L.margin - L.cardW * 0.6,
          y: big ? L.cardY - unit * 0.06 : L.cardY + L.cardH + unit * 0.012,
          text: `POWERED BY YOUR ${cat} HABITS`, t: t - t0.at - 0.35, life: Math.min(2.6, t0.dur + 0.5), unit, tilt: t0.actor === "left" ? -3 : 3, size: o.stickerSize ?? 34, paper: "#FFE566",
        });
      }

      if (o.finisherSticker && turns.length) {
        const tl = turns[turns.length - 1];
        drawSticker(ctx, {
          x: L.W / 2, y: L.cardY - unit * 0.06, text: o.finisherSticker,
          t: t - tl.at - tl.impact + 0.1, life: Math.max(1.2, outcomeAt - tl.at - tl.impact + 0.2), unit, tilt: 3, size: o.stickerSize ?? 44, paper: "#FFE566",
        });
      }

      // The tape.
      const marks = turns.map(tu => ({ side: tu.actor, color: typeColors[tu.type] ?? TEXT_DIM, weight: Math.sqrt((tu.damage + tu.heal + tu.shield) / maxMoved), crit: tu.crit, missed: tu.missed }));
      drawTape(ctx, L, marks, tapePosition(t, turns, outcomeAt), pal, "✕");

      // Outcome.
      if (t >= outcomeAt) drawOutcome(ctx, L, t - outcomeAt, F[winner].name, pal, unit, endAt - outcomeAt);
      if (ctaSec > 0) drawCtaBeat(ctx, W, H, o.cta!, t - endAt, skinAccent(lab));
    },
  };
}

// ---------------------------------------------------------------- layout

interface Layout {
  W: number; H: number; portrait: boolean;
  feetY: number; fighterW: number; leftX: number; rightX: number;
  titleY: number; panelY: number; panelW: number; margin: number;
  cardY: number; cardW: number; cardH: number; tapeY: number; tapeW: number; tapeH: number;
}

function layout(W: number, H: number): Layout {
  const portrait = W / H < 0.8;
  if (portrait) {
    const fighterW = W * 0.52;
    return {
      W, H, portrait, fighterW, feetY: H * 0.565, leftX: W * 0.25, rightX: W * 0.75,
      titleY: H * 0.172, panelY: H * 0.585, panelW: W * 0.41, margin: W * 0.05,
      cardY: H * 0.715, cardW: W * 0.82, cardH: H * 0.135, tapeY: H * 0.905, tapeW: W * 0.88, tapeH: H * 0.062,
    };
  }
  const square = W / H < 1.4;
  const fighterW = square ? W * 0.36 : H * 0.62;
  return {
    W, H, portrait, fighterW, feetY: square ? H * 0.6 : H * 0.62, leftX: square ? W * 0.27 : W * 0.3, rightX: square ? W * 0.73 : W * 0.7,
    titleY: square ? H * 0.205 : H * 0.12, panelY: square ? H * 0.615 : H * 0.635, panelW: square ? W * 0.38 : W * 0.3, margin: W * 0.04,
    cardY: square ? H * 0.75 : H * 0.765, cardW: square ? W * 0.74 : W * 0.5, cardH: H * 0.12, tapeY: H * 0.935, tapeW: square ? W * 0.86 : W * 0.6, tapeH: H * 0.06,
  };
}

async function battleBackdrop(lab: LabStyle, W: number, H: number, bg: string): Promise<Canvas> {
  const c = createCanvas(W, H);
  const ctx = c.getContext("2d");
  const img = await loadImageCached(LAB_BACKDROP[lab]);
  drawLabBackdrop(ctx, img, 0, 0, W, H, 1.25);
  // The forge palette over it: the replay screen is the lab's darkest room.
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  return c;
}

// ---------------------------------------------------------------- pieces

function font(size: number, family = FONT_PLAYFAIR, weight = ""): string {
  return `${weight ? weight + " " : ""}${Math.round(size)}px "${family}"`;
}

function drawTitleBar(ctx: SKRSContext2D, L: Layout, t: number, stop: number, n: number, pal: (typeof PALETTES)["steam"]): void {
  const unit = Math.min(L.W, L.H);
  const a = clamp01((t - 0.2) / 0.3);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = font(unit * 0.05);
  ctx.fillStyle = TEXT;
  ctx.fillText("BATTLE TAPE", L.W / 2, L.titleY);
  const counter = stop === 0 ? "PRE-BATTLE" : stop > n ? `FINAL · ${n} TURNS` : `TURN ${stop} / ${n}`;
  ctx.font = font(unit * 0.028, FONT_BANGERS);
  ctx.fillStyle = pal.accent;
  ctx.fillText(counter, L.W / 2, L.titleY + unit * 0.045);
  ctx.restore();
}

function hpView(s: Side, t: number, turns: Turn[], hpAt: (k: number) => Record<Side, number>, shAt: (k: number) => Record<Side, number>, maxHP: number): { shown: number; ghost: number; shield: number } {
  // HP changes when the turn's numbers land: damage on impact, heals on release.
  let shown = maxHP, ghost = maxHP, shield = 0;
  for (let i = 0; i < turns.length; i++) {
    const tu = turns[i];
    const target = tu.actor === "left" ? "right" : "left";
    const landAt = tu.at + (s === target && tu.damage > 0 ? tu.impact : tu.release);
    if (t < landAt) break;
    const before = hpAt(i)[s], after = hpAt(i + 1)[s];
    shield = shAt(i + 1)[s];
    shown = after;
    if (after < before) {
      // The lost chunk hangs for a beat, then drains.
      const k = t - landAt;
      ghost = k < 0.45 ? before : k < 0.8 ? before + (after - before) * easeOutCubic((k - 0.45) / 0.35) : after;
    } else ghost = after;
  }
  return { shown, ghost, shield };
}

function drawFighterPanel(ctx: SKRSContext2D, L: Layout, s: Side, name: string, spec: string, specColor: string, hp: number, ghost: number, shield: number, maxHP: number, pal: (typeof PALETTES)["steam"], unit: number): void {
  const right = s === "right";
  const x0 = right ? L.W - L.margin - L.panelW : L.margin;
  const align = right ? "right" : "left";
  const ax = right ? x0 + L.panelW : x0;
  let y = L.panelY;
  ctx.save();
  ctx.textAlign = align as "left" | "right" | "center";
  ctx.textBaseline = "top";
  ctx.font = font(unit * 0.046);
  ctx.fillStyle = TEXT;
  ctx.fillText(name.toUpperCase(), ax, y);
  y += unit * 0.058;
  ctx.font = font(unit * 0.026, FONT_BANGERS);
  ctx.fillStyle = specColor;
  ctx.fillText(spec, ax, y);
  y += unit * 0.04;
  // HP track, ghost, fill.
  const bh = unit * 0.024, r = bh / 2;
  const ratio = clamp01(hp / maxHP), gRatio = clamp01(ghost / maxHP);
  ctx.fillStyle = pal.background;
  ctx.strokeStyle = pal.border;
  ctx.lineWidth = unit * 0.003;
  ctx.beginPath(); ctx.roundRect(x0, y, L.panelW, bh, r); ctx.fill(); ctx.stroke();
  const barX = (k: number) => (right ? x0 + L.panelW * (1 - k) : x0);
  if (gRatio > ratio) {
    ctx.fillStyle = GHOST;
    ctx.beginPath(); ctx.roundRect(barX(gRatio), y, L.panelW * gRatio, bh, r); ctx.fill();
  }
  if (ratio > 0) {
    const fill = ratio > 0.5 ? "#3DAA6B" : ratio > 0.25 ? "#E8C84A" : pal.danger;
    const g = ctx.createLinearGradient(0, y, 0, y + bh);
    g.addColorStop(0, lighten(fill, 0.35));
    g.addColorStop(1, fill);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(barX(ratio), y, L.panelW * ratio, bh, r); ctx.fill();
  }
  y += bh + unit * 0.012;
  ctx.font = font(unit * 0.026, FONT_BANGERS);
  ctx.fillStyle = TEXT_DIM;
  const hpText = `${Math.max(0, Math.round(hp))}/${maxHP}`;
  ctx.fillText(shield > 0 ? (right ? `SHIELD ${shield}   ${hpText}` : `${hpText}   SHIELD ${shield}`) : hpText, ax, y);
  ctx.restore();
}

function lighten(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v + (255 - v) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function chest(L: Layout, F: Record<Side, Fighter>, s: Side): [number, number] {
  return [F[s].cx, L.feetY - L.fighterW * 0.62];
}

function drawSpark(ctx: SKRSContext2D, L: Layout, F: Record<Side, Fighter>, tu: Turn, t: number, color: string, unit: number): void {
  const from = chest(L, F, tu.actor), to = chest(L, F, tu.actor === "left" ? "right" : "left");
  const k = t - (tu.at + tu.release);
  if (k < 0) return;
  const rand = mulberry32(Math.round(tu.at * 1000));
  const travel = tu.impact - tu.release;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (k < travel) {
    // Ease in: it leaves slowly and slams in.
    const p = (k / travel) ** 2;
    const x = from[0] + (to[0] - from[0]) * p, y = from[1] + (to[1] - from[1]) * p - Math.sin(p * Math.PI) * unit * 0.05;
    for (let i = 0; i < 7; i++) {
      const q = Math.max(0, p - i * 0.035);
      const tx = from[0] + (to[0] - from[0]) * q, ty = from[1] + (to[1] - from[1]) * q - Math.sin(q * Math.PI) * unit * 0.05;
      const r = unit * (0.022 - i * 0.0026);
      const g = ctx.createRadialGradient(tx, ty, 0, tx, ty, r * 2);
      g.addColorStop(0, `rgba(255,255,255,${0.9 - i * 0.1})`);
      g.addColorStop(0.35, hexA(color, 0.8 - i * 0.1));
      g.addColorStop(1, hexA(color, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(tx, ty, r * 2, 0, Math.PI * 2); ctx.fill();
    }
    void x; void y;
  } else if (!tu.missed && k < travel + 0.5) {
    const b = (k - travel) / 0.5;
    const big = tu.crit ? 1.6 : 1;
    // Ring + sparks flying out.
    ctx.strokeStyle = hexA(color, 0.9 * (1 - b));
    ctx.lineWidth = unit * 0.012 * (1 - b);
    ctx.beginPath(); ctx.arc(to[0], to[1], unit * 0.03 + unit * 0.14 * big * easeOutCubic(b), 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 16; i++) {
      const a = rand() * Math.PI * 2, sp = (0.5 + rand()) * unit * 0.2 * big;
      const px = to[0] + Math.cos(a) * sp * easeOutCubic(b), py = to[1] + Math.sin(a) * sp * easeOutCubic(b) + b * b * unit * 0.05;
      ctx.fillStyle = hexA(i % 3 ? color : "#FFFFFF", 1 - b);
      ctx.beginPath(); ctx.arc(px, py, unit * 0.007 * (1 - b * 0.6), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

function hexA(hex: string, a: number): string {
  if (hex.startsWith("rgb")) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

function drawPops(ctx: SKRSContext2D, L: Layout, F: Record<Side, Fighter>, tu: Turn, t: number, unit: number): void {
  const target: Side = tu.actor === "left" ? "right" : "left";
  const pops: { side: Side; text: string; color: string; at: number; big: boolean }[] = [];
  if (tu.damage > 0) pops.push({ side: target, text: `−${tu.damage}${tu.crit ? "!" : ""}`, color: "#FF4D4D", at: tu.impact, big: tu.crit });
  else if (tu.missed) pops.push({ side: target, text: "MISS", color: MISS, at: tu.impact, big: false });
  if (tu.heal > 0) pops.push({ side: tu.actor, text: `+${tu.heal}`, color: HEAL, at: tu.release, big: false });
  if (tu.shield > 0) pops.push({ side: tu.actor, text: `SHIELD +${tu.shield}`, color: SHIELD, at: tu.release, big: false });
  if (tu.type === "buff") pops.push({ side: tu.actor, text: "POWER UP", color: "#E8C84A", at: tu.release, big: false });
  for (const p of pops) {
    const k = t - (tu.at + p.at);
    if (k < 0 || k > 1.1) continue;
    const [x, y0] = chest(L, F, p.side);
    const y = y0 - L.fighterW * 0.25 - easeOutCubic(k / 1.1) * unit * 0.1;
    ctx.save();
    ctx.globalAlpha = clamp01((1.1 - k) / 0.3);
    const s = (p.big ? 1.35 : 1) * Math.max(0.01, easeOutBack(clamp01(k / 0.22)));
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = font(unit * 0.075);
    ctx.lineJoin = "round";
    ctx.lineWidth = unit * 0.012;
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.strokeText(p.text, 0, 0);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, 0, 0);
    ctx.restore();
  }
}

function drawCards(ctx: SKRSContext2D, L: Layout, turns: Turn[], t: number, stop: number, F: Record<Side, Fighter>,
  typeColors: Record<string, string>, catColors: Record<string, string>, pal: (typeof PALETTES)["steam"], unit: number): void {
  // Stop 0: the pre-battle card; then each turn's card. The old card fades out
  // where it stood while the new one fades in from its actor's side.
  const cards: { key: number; at: number; until: number }[] = [{ key: 0, at: 0.7, until: turns[0]?.at ?? Infinity }];
  turns.forEach((tu, i) => cards.push({ key: i + 1, at: tu.at, until: turns[i + 1]?.at ?? tu.at + tu.dur + 0.15 }));
  for (const c of cards) {
    const inK = t - (c.at + (c.key > 0 ? CARD_IN_DELAY : 0));
    const outK = t - c.until;
    if (inK < 0 || outK > CARD_OUT) continue;
    const alpha = clamp01(inK / 0.28) * (outK > 0 ? 1 - outK / CARD_OUT : 1);
    if (c.key === 0) {
      drawPreCard(ctx, L, F, alpha, pal, unit);
      continue;
    }
    const tu = turns[c.key - 1];
    const fromSide = tu.actor === "left" ? -1 : 1;
    const slide = outK > 0 ? 0 : (1 - easeOutCubic(clamp01(inK / 0.3))) * unit * 0.06 * fromSide;
    let shakeX = 0, scale = 1;
    if (tu.type === "special" && inK < 0.4) shakeX = Math.sin(inK * 70) * unit * 0.008 * (1 - inK / 0.4);
    if (tu.crit && outK <= 0) scale = 1 + 0.12 * (1 - easeOutCubic(clamp01(inK / 0.25)));
    drawTurnCard(ctx, L, tu, c.key, turns.length, F[tu.actor].name, alpha, slide + shakeX, scale, typeColors, catColors, pal, unit);
  }
}

function cardBox(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, side: Side, border: string, pal: (typeof PALETTES)["steam"], unit: number): void {
  const r = unit * 0.024, sq = unit * 0.006;
  ctx.fillStyle = hexA(pal.background, 0.94);
  ctx.strokeStyle = border;
  ctx.lineWidth = unit * 0.004;
  ctx.beginPath();
  // The corner nearest the speaker squares off, like a chat bubble.
  ctx.roundRect(x, y, w, h, side === "left" ? [sq, r, r, r] : [r, sq, r, r]);
  ctx.fill();
  ctx.stroke();
}

function drawPreCard(ctx: SKRSContext2D, L: Layout, F: Record<Side, Fighter>, alpha: number, pal: (typeof PALETTES)["steam"], unit: number): void {
  const w = L.cardW * 0.86, h = L.cardH * 0.8;
  const x = (L.W - w) / 2, y = L.cardY;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = hexA(pal.background, 0.94);
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = unit * 0.004;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, unit * 0.024); ctx.fill(); ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.font = font(unit * 0.026, FONT_BANGERS);
  ctx.fillStyle = pal.accent;
  ctx.fillText("ZE FIGHTERS SQUARE UP", L.W / 2, y + h * 0.3);
  ctx.font = font(unit * 0.05);
  ctx.fillStyle = TEXT;
  ctx.fillText(`${F.left.name.toUpperCase()}  vs  ${F.right.name.toUpperCase()}`, L.W / 2, y + h * 0.66, w * 0.92);
  ctx.restore();
}

function drawTurnCard(ctx: SKRSContext2D, L: Layout, tu: Turn, k: number, n: number, actorName: string, alpha: number, dx: number, scale: number,
  typeColors: Record<string, string>, catColors: Record<string, string>, pal: (typeof PALETTES)["steam"], unit: number): void {
  const typeColor = typeColors[tu.type] ?? TEXT;
  const w = L.cardW, h = L.cardH;
  const x = tu.actor === "left" ? L.margin : L.W - L.margin - w;
  const y = L.cardY;
  const right = tu.actor === "right";
  const pad = unit * 0.03;
  const ax = right ? x + w - pad : x + pad;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x + w / 2 + dx, y + h / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(x + w / 2), -(y + h / 2));
  cardBox(ctx, x, y, w, h, tu.actor, hexA(typeColor, 0.75), pal, unit);
  // A wash of the move's color along the actor's edge.
  const g = ctx.createLinearGradient(right ? x + w : x, 0, right ? x + w * 0.45 : x + w * 0.55, 0);
  g.addColorStop(0, hexA(catColors[tu.category] ?? typeColor, 0.22));
  g.addColorStop(1, hexA(catColors[tu.category] ?? typeColor, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  ctx.textAlign = (right ? "right" : "left") as "left" | "right" | "center";
  ctx.textBaseline = "top";
  ctx.font = font(unit * 0.024, FONT_BANGERS);
  ctx.fillStyle = TEXT_DIM;
  ctx.fillText(`TURN ${k}/${n}  ·  ${actorName.toUpperCase()}`, ax, y + pad * 0.8);
  ctx.font = font(unit * 0.056);
  ctx.fillStyle = typeColor;
  ctx.fillText(tu.name, ax, y + pad * 0.8 + unit * 0.038, w - pad * 2);
  // Badges.
  const badges: { text: string; color: string }[] = [{ text: tu.type.toUpperCase(), color: typeColor }, { text: `T${tu.tier}`, color: TEXT_DIM }];
  if (tu.crit) badges.push({ text: "CRIT!", color: "#FFBF00" });
  if (tu.missed) badges.push({ text: "MISS", color: MISS });
  if (tu.damage > 0) badges.push({ text: `${tu.damage} DMG`, color: "#FF4D4D" });
  if (tu.heal > 0) badges.push({ text: `+${tu.heal} HP`, color: HEAL });
  if (tu.shield > 0) badges.push({ text: `SHIELD +${tu.shield}`, color: SHIELD });
  ctx.font = font(unit * 0.024, FONT_BANGERS);
  const by = y + h - pad * 0.8 - unit * 0.036;
  let bx = right ? x + w - pad : x + pad;
  for (const b of badges) {
    const tw = ctx.measureText(b.text).width + unit * 0.024;
    const left = right ? bx - tw : bx;
    ctx.strokeStyle = hexA(b.color, 0.9);
    ctx.fillStyle = hexA(b.color, 0.14);
    ctx.lineWidth = unit * 0.0025;
    ctx.beginPath(); ctx.roundRect(left, by, tw, unit * 0.036, unit * 0.008); ctx.fill(); ctx.stroke();
    ctx.fillStyle = b.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.text, left + tw / 2, by + unit * 0.019);
    bx = right ? left - unit * 0.012 : left + tw + unit * 0.012;
  }
  ctx.restore();
}

function tapePosition(t: number, turns: Turn[], outcomeAt: number): number {
  // Glide 260ms ease-out to each stop as it's reached.
  const stops = [0, ...turns.map(tu => tu.at - 0.05), outcomeAt];
  let pos = 0;
  for (let i = 1; i < stops.length; i++) {
    const k = t - stops[i];
    if (k < 0) break;
    pos = i - 1 + easeOutCubic(clamp01(k / 0.26));
  }
  return pos;
}

function drawTape(ctx: SKRSContext2D, L: Layout, marks: { side: Side; color: string; weight: number; crit: boolean; missed: boolean }[], pos: number, pal: (typeof PALETTES)["steam"], endGlyph: string): void {
  const unit = Math.min(L.W, L.H);
  const x0 = (L.W - L.tapeW) / 2, x1 = x0 + L.tapeW, mid = L.tapeY;
  const stops = marks.length + 1;
  const xFor = (s: number) => x0 + (s / stops) * L.tapeW;
  const maxTick = L.tapeH * 0.42;
  ctx.save();
  // Panel behind the tape.
  ctx.fillStyle = hexA(pal.background, 0.86);
  ctx.strokeStyle = hexA(pal.border, 1);
  ctx.lineWidth = unit * 0.003;
  ctx.beginPath(); ctx.roundRect(x0 - unit * 0.03, mid - L.tapeH * 0.62, L.tapeW + unit * 0.06, L.tapeH * 1.24, unit * 0.02); ctx.fill(); ctx.stroke();
  const drawTicks = (lit: boolean) => {
    ctx.strokeStyle = lit ? hexA(pal.accent, 0.9) : "rgba(244,235,221,0.25)";
    ctx.lineWidth = unit * 0.003;
    ctx.beginPath(); ctx.moveTo(x0, mid); ctx.lineTo(x1, mid); ctx.stroke();
    marks.forEach((m, i) => {
      const x = xFor(i + 1);
      const hgt = Math.max(unit * 0.008, m.weight * maxTick) * (m.side === "left" ? -1 : 1);
      ctx.lineWidth = unit * 0.008;
      ctx.lineCap = "round";
      ctx.strokeStyle = lit ? m.color : hexA(m.color.startsWith("#") ? m.color : "#888888", 0.3);
      if (m.missed) {
        ctx.lineWidth = unit * 0.004;
        ctx.strokeRect(x - unit * 0.006, Math.min(mid, mid + hgt * 0.4), unit * 0.012, Math.abs(hgt * 0.4));
      } else {
        ctx.beginPath(); ctx.moveTo(x, mid); ctx.lineTo(x, mid + hgt); ctx.stroke();
        if (m.crit) { ctx.fillStyle = lit ? "#FFFFFF" : "rgba(255,255,255,0.3)"; ctx.beginPath(); ctx.arc(x, mid + hgt + Math.sign(hgt) * unit * 0.008, unit * 0.006, 0, Math.PI * 2); ctx.fill(); }
      }
    });
  };
  drawTicks(false);
  // The played stretch, lit, clipped to the playhead.
  const px = xFor(pos);
  ctx.save();
  ctx.beginPath(); ctx.rect(x0 - unit * 0.01, mid - L.tapeH, px - x0 + unit * 0.01, L.tapeH * 2); ctx.clip();
  drawTicks(true);
  ctx.restore();
  // End glyph and the knob.
  ctx.font = font(unit * 0.034, FONT_BANGERS);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = pos >= stops - 0.01 ? pal.danger : TEXT_DIM;
  ctx.fillText(endGlyph, x1, mid);
  ctx.fillStyle = TEXT;
  ctx.strokeStyle = pal.background;
  ctx.lineWidth = unit * 0.005;
  ctx.beginPath(); ctx.arc(px, mid, unit * 0.014, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

function drawOutcome(ctx: SKRSContext2D, L: Layout, k: number, winner: string, pal: (typeof PALETTES)["steam"], unit: number, life: number): void {
  const a = clamp01(k / 0.25) * clamp01((life - k) / 0.25 + 1);
  const s = Math.max(0.01, easeOutBack(clamp01(k / 0.35)));
  const y = L.cardY + L.cardH * 0.5;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(L.W / 2, y);
  ctx.scale(s, s);
  const w = L.cardW * 0.95, h = L.cardH * 1.05;
  ctx.fillStyle = hexA(pal.background, 0.95);
  ctx.strokeStyle = pal.primary;
  ctx.lineWidth = unit * 0.006;
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, unit * 0.026); ctx.fill(); ctx.stroke();
  ctx.restore();
  drawPopText(ctx, "KNOCKOUT!", { x: L.W / 2, y: y - h * s * 0.18, size: unit * 0.085 * s, maxW: w * 0.9, appear: 1, color: pal.primary, alpha: a });
  drawPopText(ctx, `${winner} wins`, { x: L.W / 2, y: y + h * s * 0.24, size: unit * 0.052 * s, maxW: w * 0.9, appear: 1, color: "#FFFFFF", alpha: a });
}

// ---------------------------------------------------------------- actions

interface ActionRow { id: string; name: string; type: string; category: string; tier: number }

function actionPools(rt: SkiaRuntime): { all: ActionRow[]; by: Map<string, ActionRow[]> } {
  const { rig } = rt;
  const all: ActionRow[] = [];
  for (const id of Object.keys(rig.actions.ACTION_ID_TO_NUMBER)) {
    const a = rig.actions.getActionById(id);
    const s = rig.battle.battleSpecForAction(id, 1);
    if (!a || !s) continue;
    all.push({ id, name: a.name, type: a.type, category: s.category, tier: s.tier });
  }
  const by = new Map<string, ActionRow[]>();
  for (const r of all) {
    const key = `${r.category}|${r.type}`;
    if (!by.has(key)) by.set(key, []);
    by.get(key)!.push(r);
  }
  return { all, by };
}

function pickAction(pools: ReturnType<typeof actionPools>, category: string, type: string, rng: () => number): ActionRow | undefined {
  const rows = pools.by.get(`${category}|${type}`);
  if (!rows?.length) return undefined;
  // Higher tiers have the bigger, showier moves: lean toward them.
  const weighted = rows.flatMap(r => Array(1 + r.tier).fill(r));
  return pick(weighted, rng);
}
