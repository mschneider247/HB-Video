// Wizard flow: pick an episode -> cast it (who plays each person slot, + aspect
// ratio) -> generate -> watch -> reroll / change cast / approve / discard.
// The four episodes are stories with no knobs (showcase/episodes.ts) except
// the cast: each slot (intro, closer, a walk or swim B-roll) takes any real
// bite of the right kind, or Auto (picked by seed, never the same take
// twice in one video). Reroll keeps the picks and re-rolls the Auto slots.
// Picks are remembered per episode (localStorage). Plain vanilla JS,
// re-rendering #app's contents on every screen change.

const EPISODE_ICONS = { meet: "👋", glowup: "✨", fight: "🏊", d20: "🎲" };
const CAST_KEY = "hbv.casts";

const state = {
  screen: "pick",      // pick | cast | generating | result
  episodes: null,      // [{ id, title, story, slots }] from /api/episodes
  episode: null,
  aspectRatio: "9:16",
  casts: loadCasts(),  // { episodeId: { slotKey: biteId | "auto" | "none" } }
  error: null,         // shown on the pick / cast screen (generation failures)
  resultFile: null,    // filename staged in Generated/, awaiting approve/discard
  resultSeed: null,
  resultDescribe: null,
  resultCast: null,    // { slotKey: biteId | null }: who actually played each slot
  replaceFile: null,   // a render to discard once the next one lands (after "Change cast")
  actionError: null,   // shown on the result screen
};

function loadCasts() {
  try { return JSON.parse(localStorage.getItem(CAST_KEY)) || {}; } catch { return {}; }
}
function saveCasts() {
  try { localStorage.setItem(CAST_KEY, JSON.stringify(state.casts)); } catch { /* private mode */ }
}
const castOf = (epId) => state.casts[epId] || (state.casts[epId] = {});
const slotValue = (ep, slot) => castOf(ep.id)[slot.key] || slot.initial;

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
const thumbUrl = (biteId) => `/api/people/${encodeURIComponent(biteId)}/thumb`;
const personName = (p) => p.charAt(0).toUpperCase() + p.slice(1);

async function loadEpisodes() {
  try {
    state.episodes = (await Api.episodes()).episodes;
    // Forget picks of bites that are gone from People/people.json.
    for (const ep of state.episodes) {
      const cast = castOf(ep.id);
      for (const slot of ep.slots || []) {
        const v = cast[slot.key];
        if (v && v !== "auto" && !(v === "none" && slot.optional) && !slot.options.some(o => o.id === v)) delete cast[slot.key];
      }
    }
    saveCasts();
  } catch (err) {
    state.episodes = [];
    state.error = `Couldn't load the episodes: ${err.message}`;
  }
  render();
}

const episodeOf = (id) => (state.episodes || []).find(e => e.id === id) || { id, title: id, story: "", slots: [] };
const optionOf = (ep, biteId) => {
  for (const slot of ep.slots || []) { const o = slot.options.find(x => x.id === biteId); if (o) return o; }
  return null;
};

// ---- screens ----
function renderPickScreen(root) {
  const wizard = el("div", "wizard");
  wizard.appendChild(h("div", "screen-title", "Which episode?"));
  wizard.appendChild(h("div", "screen-sub", "Each one is a little story: real people, Iggs' real phone, and his rig on stage. Voices + app sounds; add music in TikTok."));
  if (state.error) wizard.appendChild(errorBanner(state.error));

  if (!state.episodes) {
    const block = el("div", "loading-block");
    block.appendChild(el("div", "spinner"));
    wizard.appendChild(block);
  } else {
    const grid = el("div", "type-grid");
    for (const ep of state.episodes) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "type-card";
      card.innerHTML = `<div class="icon">${EPISODE_ICONS[ep.id] || "🎬"}</div><h3></h3><p></p><p class="cast-line"></p>`;
      card.querySelector("h3").textContent = ep.title;
      card.querySelector("p").textContent = ep.story;
      const picked = (ep.slots || []).filter(s => slotValue(ep, s) !== s.initial).length;
      card.querySelector(".cast-line").textContent = `${(ep.slots || []).map(s => s.label).join(" · ")}${picked ? ` — ${picked} picked` : " — all Auto"}`;
      card.addEventListener("click", () => { state.episode = ep.id; state.error = null; state.screen = "cast"; render(); });
      grid.appendChild(card);
    }
    wizard.appendChild(grid);
  }
  root.appendChild(wizard);
}

function renderCastScreen(root) {
  const ep = episodeOf(state.episode);
  const wizard = el("div", "wizard wide");
  wizard.appendChild(backLink("← Episodes", backToPick));
  wizard.appendChild(h("div", "screen-title", `${EPISODE_ICONS[ep.id] || "🎬"} ${ep.title}`));
  wizard.appendChild(h("div", "screen-sub", ep.story));
  if (state.error) wizard.appendChild(errorBanner(state.error));

  const field = el("div", "field");
  field.appendChild(h("label", null, "Aspect ratio"));
  field.appendChild(pillRow([["9:16", "9:16 Vertical"], ["1:1", "1:1 Square"], ["16:9", "16:9 Landscape"]], state.aspectRatio, (id) => { state.aspectRatio = id; render(); }));
  wizard.appendChild(field);

  for (const slot of ep.slots || []) wizard.appendChild(slotField(ep, slot));

  const btnRow = el("div", "btn-row");
  btnRow.appendChild(actionButton("btn-primary", "🎬 Generate", () => runGenerate()));
  btnRow.appendChild(actionButton("btn-ghost", "🎲 Everyone on Auto", () => { state.casts[ep.id] = {}; saveCasts(); render(); }));
  wizard.appendChild(btnRow);
  root.appendChild(wizard);
}

/** One person slot: Auto, (Leave out), then every bite it can take as a 9:16 thumbnail. ★ = a best take. */
function slotField(ep, slot) {
  const field = el("div", "field");
  field.appendChild(h("label", null, slot.label));
  field.appendChild(h("div", "hint", slot.hint));
  const grid = el("div", "cast-grid");
  const current = slotValue(ep, slot);
  // Selecting toggles classes in place (no re-render), so the page doesn't jump.
  const pick = (value, card) => {
    castOf(ep.id)[slot.key] = value;
    saveCasts();
    grid.querySelectorAll(".cast-card").forEach(c => c.classList.toggle("active", c === card));
  };
  grid.appendChild(castCard({ icon: "🎲", who: "Auto", what: "Picked by seed. Reroll for another.", value: "auto" }, current, pick));
  if (slot.optional) grid.appendChild(castCard({ icon: "⊘", who: "Leave out", what: "Skip this beat.", value: "none" }, current, pick));
  for (const o of slot.options) {
    grid.appendChild(castCard({
      thumb: o.id, secs: o.seconds, value: o.id,
      who: personName(o.person) + (o.best ? " ★" : ""),
      what: o.line ? `“${o.line}”` : `${o.habit || "B-roll"}, no talking`,
      tip: [o.id, o.line && `“${o.line}”`, o.note].filter(Boolean).join("\n"),
    }, current, pick));
  }
  field.appendChild(grid);
  return field;
}

function castCard(c, current, onPick) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "cast-card" + (current === c.value ? " active" : "");
  if (c.tip) card.title = c.tip;
  const face = el("div", "face");
  if (c.thumb) {
    const img = document.createElement("img");
    img.src = thumbUrl(c.thumb); img.loading = "lazy"; img.alt = "";
    face.appendChild(img);
  } else {
    face.appendChild(h("div", "face-icon", c.icon));
  }
  if (c.secs) face.appendChild(h("span", "secs", `${c.secs}s`));
  card.appendChild(face);
  card.appendChild(h("div", "who", c.who));
  if (c.what) card.appendChild(h("div", "what", c.what));
  if (onPick) card.addEventListener("click", () => onPick(c.value, card));
  return card;
}

function renderGeneratingScreen(root) {
  const wizard = el("div", "wizard");
  const block = el("div", "loading-block");
  block.appendChild(el("div", "spinner"));
  block.appendChild(h("div", null, `Rendering ${episodeOf(state.episode).title}… every frame is drawn, so give it a few minutes.`));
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

function clearResult() {
  state.resultFile = null;
  state.resultSeed = null;
  state.resultDescribe = null;
  state.resultCast = null;
  state.actionError = null;
}

function discardQuietly(file) {
  if (file) Api.reject(file).catch(() => {});
}

function backToPick() {
  // Best-effort cleanup of an abandoned render so it doesn't sit in Generated/.
  discardQuietly(state.resultFile);
  discardQuietly(state.replaceFile);
  state.replaceFile = null;
  clearResult();
  state.error = null;
  state.screen = "pick";
  render();
}

/** Who played each slot in this render; "Keep these people" pins them so a reroll only changes the rest. */
function castStrip(ep) {
  const wrap = el("div", "field");
  wrap.appendChild(h("label", null, "Cast"));
  const row = el("div", "cast-strip");
  const chosen = castOf(ep.id);
  for (const slot of ep.slots || []) {
    const id = state.resultCast?.[slot.key] ?? null;
    const o = id ? optionOf(ep, id) : null;
    const how = (chosen[slot.key] || slot.initial) === "auto" ? "auto" : "picked";
    row.appendChild(castCard(o
      ? { thumb: o.id, who: slot.label, what: `${personName(o.person)} · ${how}`, tip: [o.id, o.line && `“${o.line}”`].filter(Boolean).join("\n") }
      : { icon: "⊘", who: slot.label, what: "left out" }, null, null));
  }
  wrap.appendChild(row);
  return wrap;
}

function renderResultScreen(root) {
  const ep = episodeOf(state.episode);
  const wizard = el("div", "wizard");
  wizard.appendChild(backLink("← Episodes", backToPick));
  wizard.appendChild(h("div", "screen-title", `${EPISODE_ICONS[ep.id] || "🎬"} ${ep.title}`));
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

  if (state.resultCast) wizard.appendChild(castStrip(ep));
  if (state.resultDescribe) wizard.appendChild(h("div", "seed-tag", state.resultDescribe));
  if (state.resultSeed != null) wizard.appendChild(h("div", "seed-tag", `seed ${state.resultSeed}`));

  const btnRow = el("div", "btn-row");
  btnRow.appendChild(actionButton("btn-ghost", "🎲 Reroll", () => runGenerate()));
  const auto = (ep.slots || []).some(s => slotValue(ep, s) === "auto");
  if (auto && state.resultCast) {
    btnRow.appendChild(actionButton("btn-ghost", "📌 Keep these people", (e) => {
      const cast = castOf(ep.id);
      for (const slot of ep.slots || []) cast[slot.key] = state.resultCast[slot.key] ?? "none";
      saveCasts();
      e.target.textContent = "📌 Kept: rerolls keep this cast";
      e.target.disabled = true;
    }));
  }
  btnRow.appendChild(actionButton("btn-ghost", "🎭 Change cast", () => {
    state.replaceFile = state.resultFile;   // discarded once the new render lands, or on ← Episodes
    clearResult();
    state.screen = "cast";
    render();
  }));
  btnRow.appendChild(actionButton("btn-success", "✅ Approve → GoodToGo", () =>
    runAction(() => Api.approve(state.resultFile), () => { clearResult(); state.screen = "pick"; })));
  btnRow.appendChild(actionButton("btn-danger", "🗑️ Discard", () =>
    runAction(() => Api.reject(state.resultFile), () => { clearResult(); state.screen = "pick"; })));
  wizard.appendChild(btnRow);
  root.appendChild(wizard);
}

async function runGenerate() {
  const from = state.screen;                // "cast" or "result" (reroll)
  const previousFile = from === "result" ? state.resultFile : state.replaceFile;
  state.screen = "generating";
  state.error = null;
  render();
  try {
    const resp = await Api.generate(state.episode, { aspectRatio: state.aspectRatio, cast: castOf(state.episode) });
    state.resultFile = resp.file;
    state.resultSeed = resp.seed ?? null;
    state.resultDescribe = resp.describe ?? null;
    state.resultCast = resp.cast ?? null;
    state.actionError = null;
    state.screen = "result";
    // The new render replaces the old one: clean it up.
    discardQuietly(previousFile);
    state.replaceFile = null;
  } catch (err) {
    if (from === "result") { state.actionError = err.message; state.screen = "result"; }
    else { state.error = err.message; state.screen = "cast"; }
  }
  render();
}

// ---- dispatcher ----
function render() {
  const root = document.getElementById("app");
  root.innerHTML = "";
  if (state.screen === "pick") renderPickScreen(root);
  else if (state.screen === "cast") renderCastScreen(root);
  else if (state.screen === "generating") renderGeneratingScreen(root);
  else if (state.screen === "result") renderResultScreen(root);
}

render();
loadEpisodes();
