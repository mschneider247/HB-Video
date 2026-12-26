// Wizard flow: pick type -> copy + options -> generate -> result.
// Every video draws the app's own monster rigs server-side (rig/appRig.ts);
// the options here only steer it (monster, lab, move set...), and anything
// left on Random is rolled from the seed. Plain vanilla JS, re-rendering
// #app's contents on every state change: small enough that a framework would
// be pure overhead.

const VIDEO_TYPES = [
  { id: "moves",  icon: "🕺", name: "Move Library",
    desc: "One monster runs through moves from the app's 48-move library, leveling up between them: each level-up unlocks a new player background behind it. Dances, magic, rides or a mood's own moves.",
    headline: "48 MOVES", subtext: "Every monster knows every move" },
  { id: "battle", icon: "⚔️", name: "Battle Tape",
    desc: "Two monsters fight it out in the battle replay style: a move for every action, hit reactions, HP ghost bars, the scrub-bar tape and a knockout. The camera leans into every hit.",
    headline: "BATTLE REPLAYS", subtext: "A unique move for every action" },
  { id: "squad",  icon: "👯", name: "Squad Dance",
    desc: "The roster on one stage in random Closet fits: a roll call, a dance-off where every beast does a different dance, the wave, two solos, and a big finish.",
    headline: "SQUAD GOALS", subtext: "All 10 beasts · a different dance each" },
  { id: "limbs",  icon: "🧬", name: "Limb Lab",
    desc: "Lightning zaps swap in another beast's arms, legs and eyes. IT'S ALIVE! Then it levels up, gets dressed from the Closet, dances, and rolls or walks off stage.",
    headline: "LIMB LAB", subtext: "Swap arms, legs & eyes between beasts" },
  { id: "d20",    icon: "🎲", name: "D20 Roll",
    desc: "The Home D20 in its Steam, Bio or Chem skin (or all three) rolls an encounter and your monster reacts. A nat 1 sprouts teeth and runs; a nat 20 rains brain slugs and posts a habit bounty.",
    headline: "ROLL ZE D20", subtext: "e.g. 27 encounters. One die." },
];

const LABS = [["random", "🎲 Random lab"], ["steam", "Steam"], ["bio", "Bio"], ["chem", "Chem"]];
const MOVE_SET_LABELS = [
  ["dances", "Dances"], ["magic", "Magic & battle styles"], ["rides", "Rides (blades / board)"], ["mix", "Whole library"],
  ["mood:excited", "Excited mood"], ["mood:happy", "Happy mood"], ["mood:okay", "Okay mood"], ["mood:sad", "Sad mood"], ["mood:upset", "Upset mood"],
];
const D20_SKINS = [["random", "🎲 Random lab"], ["steam", "Steam"], ["bio", "Bio"], ["chem", "Chem"], ["triple", "All three"]];
const D20_FACES = [["random", "Random (leans nat 20 / nat 1)"], ["20", "Nat 20"], ["1", "Nat 1"]];

const state = {
  screen: "type", // type | copy | generating | result
  videoType: null,
  aspectRatio: "9:16",
  speed: 1.25,       // monster action only; popups keep reading pace
  appFrame: true,    // phone intro + outro from real app captures (AppShots/)
  appShots: null,    // how many captures the server has (from /api/rig-roster)
  headline: "", subtext: "", cta: "",
  error: null,       // shown on the copy screen (generation failures)
  resultFile: null,  // filename currently staged in Generated/, awaiting approve/discard
  resultSeed: null,
  resultDescribe: null,
  actionError: null, // shown on the result screen (reroll/approve/discard failures)
  roster: null,      // [{ id, name, big }] from /api/rig-roster
  // Per-type options ("random" = rolled from the seed)
  lab: "random",
  monster: "random",
  moveSet: "dances", moveCount: 5,
  left: "random", right: "random", turns: 5,
  squadCount: 10,
  swaps: 4,
  d20Skin: "random", d20Face: "random", d20Assistant: true,
};

// ---- small DOM helpers ----
function el(tag, className) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}
function h(tag, className, text) {
  const e = el(tag, className);
  if (text != null) e.textContent = text;
  return e;
}
function backLink(text, onClick) {
  const b = document.createElement("button");
  b.className = "back-link"; b.type = "button"; b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}
function errorBanner(msg) {
  const b = el("div", "status-banner error");
  b.textContent = "⚠️ " + msg;
  return b;
}
function actionButton(cls, text, onClick) {
  const b = document.createElement("button");
  b.className = "btn " + cls; b.type = "button"; b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}
function pillRow(options, current, onPick) {
  const row = el("div", "pill-row");
  for (const [id, label] of options) {
    const p = document.createElement("button");
    p.type = "button";
    p.className = "pill" + (String(current) === String(id) ? " active" : "");
    p.textContent = label;
    p.addEventListener("click", () => onPick(id));
    row.appendChild(p);
  }
  return row;
}
function pillField(labelText, options, key, cast) {
  const field = el("div", "field");
  field.appendChild(h("label", null, labelText));
  field.appendChild(pillRow(options, state[key], (id) => { state[key] = cast ? cast(id) : id; render(); }));
  return field;
}
function checkField(labelText, checked, onChange) {
  const label = el("label", "check-field");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.addEventListener("change", () => onChange(input.checked));
  label.appendChild(input);
  label.appendChild(document.createTextNode(" " + labelText));
  return label;
}
function textField(labelText, key, placeholder) {
  const field = el("div", "field");
  field.appendChild(h("label", null, labelText));
  const input = document.createElement("input");
  input.type = "text";
  input.value = state[key];
  input.placeholder = placeholder;
  input.maxLength = 60;
  input.addEventListener("input", () => { state[key] = input.value; });
  field.appendChild(input);
  return field;
}
/** Monster pills from the app's live rigs (Random first). */
function monsterOptions(randomLabel = "🎲 Random") {
  return [["random", randomLabel], ...(state.roster || []).map(m => [m.id, m.name])];
}
const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => [lo + i, String(lo + i)]);

// ---- localStorage: copy text only (cheap insurance against a stray refresh) ----
const COPY_STORAGE_KEY = "hbvideo:copy";
function saveCopyToLocalStorage() {
  try {
    localStorage.setItem(COPY_STORAGE_KEY, JSON.stringify({
      headline: state.headline, subtext: state.subtext, cta: state.cta,
    }));
  } catch { /* private browsing, storage disabled, etc. — fine to skip */ }
}
function loadCopyFromLocalStorage() {
  try {
    const raw = localStorage.getItem(COPY_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    state.headline = saved.headline || "";
    state.subtext  = saved.subtext  || "";
    state.cta      = saved.cta      || "";
  } catch { /* ignore a corrupt value */ }
}

async function loadRoster() {
  try {
    const data = await Api.rigRoster();
    state.roster = data.monsters;
    state.appShots = typeof data.appShots === "number" ? data.appShots : null;
  } catch (err) {
    state.roster = [];
    state.error = `Couldn't load the app's monster rigs: ${err.message}`;
  }
  render();
}

// ---- screens ----
function renderTypeScreen(root) {
  const wizard = el("div", "wizard");
  wizard.appendChild(h("div", "screen-title", "What kind of video?"));
  wizard.appendChild(h("div", "screen-sub", "Every one runs the app's real monster rigs: outfits, moves and all."));

  const grid = el("div", "type-grid");
  for (const t of VIDEO_TYPES) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "type-card";
    card.innerHTML = `<div class="icon">${t.icon}</div><h3>${t.name}</h3><p>${t.desc}</p>`;
    card.addEventListener("click", () => {
      state.videoType = t.id;
      state.screen = "copy";
      render();
    });
    grid.appendChild(card);
  }
  wizard.appendChild(grid);
  root.appendChild(wizard);
}

function renderOptions(wizard) {
  const v = state.videoType;
  if (v === "moves") {
    wizard.appendChild(pillField("Monster", monsterOptions(), "monster"));
    wizard.appendChild(pillField("Moves", MOVE_SET_LABELS, "moveSet"));
    wizard.appendChild(pillField("How many", range(3, 8), "moveCount", Number));
    wizard.appendChild(pillField("Lab", LABS, "lab"));
  } else if (v === "battle") {
    wizard.appendChild(pillField("Left fighter", monsterOptions(), "left"));
    wizard.appendChild(pillField("Right fighter", monsterOptions(), "right"));
    wizard.appendChild(pillField("Turns", range(3, 7), "turns", Number));
    wizard.appendChild(pillField("Lab", LABS, "lab"));
  } else if (v === "squad") {
    wizard.appendChild(pillField("How many beasts", range(4, 10), "squadCount", Number));
    wizard.appendChild(pillField("Lab", LABS, "lab"));
  } else if (v === "limbs") {
    wizard.appendChild(pillField("Patient", monsterOptions(), "monster"));
    wizard.appendChild(pillField("Zaps", [[1, "1 · arm"], [2, "2 · both arms"], [3, "3 · + legs"], [4, "4 · + eyes"]], "swaps", Number));
    wizard.appendChild(pillField("Lab", LABS, "lab"));
  } else if (v === "d20") {
    wizard.appendChild(pillField("Monster", monsterOptions(), "monster"));
    wizard.appendChild(pillField("Dice skin", D20_SKINS, "d20Skin"));
    wizard.appendChild(pillField(state.d20Skin === "triple" ? "Hero die lands on" : "Lands on", D20_FACES, "d20Face"));
    wizard.appendChild(checkField("Lab assistant speech bubble on the reveal", state.d20Assistant, (val) => { state.d20Assistant = val; }));
  }
}

function renderCopyScreen(root) {
  const type = VIDEO_TYPES.find(t => t.id === state.videoType);
  const wizard = el("div", "wizard");
  wizard.appendChild(backLink("← Change video type", () => { state.screen = "type"; state.error = null; render(); }));
  wizard.appendChild(h("div", "screen-title", `${type.icon} ${type.name}`));
  wizard.appendChild(h("div", "screen-sub", "Every field is optional: blanks use the defaults, Random is rolled from the seed."));

  if (state.error) wizard.appendChild(errorBanner(state.error));

  wizard.appendChild(pillField("Aspect ratio", [["9:16", "9:16 Vertical"], ["1:1", "1:1 Square"], ["16:9", "16:9 Landscape"]], "aspectRatio"));
  wizard.appendChild(pillField("Speed", [[1, "1× app timing"], [1.25, "1.25×"], [1.5, "1.5×"], [2, "2×"]], "speed", Number));
  const noShots = state.appShots === 0;
  wizard.appendChild(checkField(
    noShots ? "Phone intro + outro (no app captures in AppShots/ yet, so it's skipped)" : "Phone intro + outro: real app footage, habit → XP → monster",
    state.appFrame, (val) => { state.appFrame = val; }));
  wizard.appendChild(textField("Headline", "headline", `Default: ${type.headline}`));
  wizard.appendChild(textField("Subtext", "subtext", type.id === "d20" ? type.subtext : `Default: ${type.subtext}`));
  wizard.appendChild(textField("Call to action", "cta", "Default: socialsin.com"));

  if (!state.roster) {
    const block = el("div", "loading-block");
    block.appendChild(el("div", "spinner"));
    block.appendChild(h("div", null, "Loading the app's rigs…"));
    wizard.appendChild(block);
  } else {
    renderOptions(wizard);
  }

  const btnRow = el("div", "btn-row spread");
  const nextBtn = actionButton("btn-primary", "Generate →", () => { saveCopyToLocalStorage(); runGenerate(); });
  btnRow.appendChild(nextBtn);
  wizard.appendChild(btnRow);
  root.appendChild(wizard);
}

function renderGeneratingScreen(root) {
  const type = VIDEO_TYPES.find(t => t.id === state.videoType);
  const wizard = el("div", "wizard");
  const block = el("div", "loading-block");
  block.appendChild(el("div", "spinner"));
  block.appendChild(h("div", null, `Rendering your ${type.name.toLowerCase()}… the rigs draw every frame, so give it a minute or two.`));
  wizard.appendChild(block);
  root.appendChild(wizard);
}

async function runAction(apiCall, onSuccess) {
  state.actionError = null;
  try {
    await apiCall();
    onSuccess();
  } catch (err) {
    state.actionError = err.message;
  }
  render();
}

function resetWizardFields() {
  state.videoType = null;
  state.resultFile = null;
  state.resultSeed = null;
  state.resultDescribe = null;
  state.error = null;
  state.actionError = null;
  // headline/subtext/cta and the option picks intentionally preserved
}

function resetToStart() {
  if (state.resultFile) {
    // Best-effort cleanup of the abandoned staged render so it doesn't sit
    // forever in Generated/ with no path to approve or discard it.
    Api.reject(state.resultFile).catch(() => {});
  }
  resetWizardFields();
  state.screen = "type";
  render();
}

function renderResultScreen(root) {
  const type = VIDEO_TYPES.find(t => t.id === state.videoType);
  const wizard = el("div", "wizard");
  wizard.appendChild(backLink("← Start over", resetToStart));
  wizard.appendChild(h("div", "screen-title", `${type.icon} ${type.name}`));

  if (state.actionError) wizard.appendChild(errorBanner(state.actionError));

  const frame = el("div", "video-frame");
  const video = document.createElement("video");
  video.src = `/videos/${encodeURIComponent(state.resultFile)}`;
  video.controls = true;
  video.autoplay = true;
  video.loop = true;
  video.playsInline = true;
  frame.appendChild(video);
  wizard.appendChild(frame);

  if (state.resultDescribe) wizard.appendChild(h("div", "seed-tag", state.resultDescribe));
  if (state.resultSeed != null) wizard.appendChild(h("div", "seed-tag", `seed ${state.resultSeed}`));

  const btnRow = el("div", "btn-row");
  btnRow.appendChild(actionButton("btn-ghost", "🎲 Reroll", () => runGenerate()));
  btnRow.appendChild(actionButton("btn-ghost", "✏️ Change options", () => {
    if (state.resultFile) Api.reject(state.resultFile).catch(() => {});
    state.resultFile = null; state.screen = "copy"; render();
  }));
  btnRow.appendChild(actionButton("btn-success", "✅ Approve → GoodToGo", () =>
    runAction(() => Api.approve(state.resultFile), () => { resetWizardFields(); state.screen = "type"; })));
  btnRow.appendChild(actionButton("btn-danger", "🗑️ Discard", () =>
    runAction(() => Api.reject(state.resultFile), () => { resetWizardFields(); state.screen = "type"; })));
  wizard.appendChild(btnRow);

  root.appendChild(wizard);
}

/** The request body for the current type and options. */
function requestBody() {
  const texts = { headline: state.headline.trim(), subtext: state.subtext.trim(), cta: state.cta.trim() };
  const common = { texts, aspectRatio: state.aspectRatio, speed: state.speed, appFrame: state.appFrame };
  const base = { ...common, lab: state.lab };
  switch (state.videoType) {
    case "moves":  return { ...base, monster: state.monster, set: state.moveSet, count: state.moveCount };
    case "battle": return { ...base, left: state.left, right: state.right, turns: state.turns };
    case "squad":  return { ...base, count: state.squadCount };
    case "limbs":  return { ...base, monster: state.monster, swaps: state.swaps };
    case "d20":    return {
      ...common, monster: state.monster, skin: state.d20Skin,
      face: state.d20Face === "random" ? "random" : Number(state.d20Face), assistant: state.d20Assistant,
    };
  }
  return base;
}

async function runGenerate() {
  const isReroll = state.screen === "result";
  const previousFile = isReroll ? state.resultFile : null;
  state.screen = "generating";
  state.error = null;
  render();

  try {
    const resp = await Api.generate(state.videoType, requestBody());
    state.resultFile = resp.file;
    state.resultSeed = resp.seed ?? null;
    state.resultDescribe = resp.describe ?? null;
    state.actionError = null;
    state.screen = "result";
    if (previousFile) {
      // The user chose not to keep the pre-reroll render — clean it up so it
      // doesn't sit forever in Generated/ with no way to approve or discard it.
      Api.reject(previousFile).catch(() => {});
    }
  } catch (err) {
    if (isReroll) { state.actionError = err.message; state.screen = "result"; }
    else { state.error = err.message; state.screen = "copy"; }
  }
  render();
}

// ---- dispatcher ----
function render() {
  const root = document.getElementById("app");
  root.innerHTML = "";
  if (state.screen === "type") renderTypeScreen(root);
  else if (state.screen === "copy") renderCopyScreen(root);
  else if (state.screen === "generating") renderGeneratingScreen(root);
  else if (state.screen === "result") renderResultScreen(root);
}

loadCopyFromLocalStorage();
render();
loadRoster();
