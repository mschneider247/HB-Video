// Wizard flow: pick a format (📱 Shorts or 📰 The Lab Report) and an item ->
// cast it (who plays each person slot, + aspect ratio) -> generate -> watch ->
// reroll / change cast / approve / discard.
//
//   Shorts      the four episodes (showcase/episodes.ts): stories with no knobs
//               but the cast. For TikTok / Reels / Shorts.
//   Lab Report  monthly issues (newsletter/, LabReport/issues/*.json): the lab
//               assistant tells the month as a story in a few composite
//               pictures (plus a LinkedIn carousel PDF), with Discord / LinkedIn /
//               Medium posts that tell it picture by picture; the video is an
//               optional extra.
//
// Each slot (intro, closer, a walk or swim B-roll) takes any real bite of the
// right kind, or Auto (picked by seed, never the same take twice in one
// video). Reroll keeps the picks and re-rolls the Auto slots. Picks are
// remembered per episode / issue (localStorage). Plain vanilla JS,
// re-rendering #app's contents on every screen change.

const EPISODE_ICONS = { meet: "👋", glowup: "✨", fight: "🏊", d20: "🎲" };
const CAST_KEY = "hbv.casts";
const FORMAT_KEY = "hbv.format";

const FORMATS = {
  shorts: {
    tab: "📱 Shorts", where: "TikTok · Reels · Shorts", title: "Which episode?", back: "← Episodes",
    sub: "Each one is a little story: real people, Iggs' real phone, and his rig on stage. Voices + app sounds; add music in TikTok.",
    ratios: [["9:16", "9:16 Vertical"], ["1:1", "1:1 Square"], ["16:9", "16:9 Landscape"]],
  },
  report: {
    tab: "📰 The Lab Report", where: "Discord · LinkedIn · Medium", title: "Which issue?", back: "← Issues",
    sub: "A monthly issue presented by the lab assistant: the month told as a short story in a few busy pictures (new art, monsters and features packed together), with Discord, LinkedIn and Medium posts that tell it picture by picture. The video is optional. Issues live in LabReport/issues/.",
    ratios: [["1:1", "1:1 Square"], ["16:9", "16:9 Landscape"]],
  },
};
const POST_TABS = [["discord", "Discord"], ["linkedin", "LinkedIn"], ["medium", "Medium"]];

const state = {
  screen: "pick",      // pick | cast | generating | result
  format: loadFormat(), // shorts | report
  lists: { shorts: null, report: null }, // items per format, from /api/episodes and /api/reports
  loadErrors: {},      // format -> why its list didn't load
  item: null,          // the picked episode / issue id
  aspect: { shorts: "9:16", report: "1:1" },
  reportVideo: false,  // also render the Lab Report's video (minutes, vs seconds for the images)
  casts: loadCasts(),  // { itemKey: { slotKey: biteId | "auto" | "none" } }
  error: null,         // shown on the cast screen (generation failures)
  result: null,        // { file, seed, describe, cast } (+ a report's folder, images, pdf, video, posts): staged in Generated/, awaiting approve/discard
  postTab: "discord",
  replaceFile: null,   // a render to discard once the next one lands (after "Change cast")
  actionError: null,   // shown on the result screen
};

/** #report / #shorts in the URL picks the format (bookmarkable); else the last one used. */
function loadFormat() {
  const hash = location.hash.slice(1);
  if (hash in FORMATS) return hash;
  try { return localStorage.getItem(FORMAT_KEY) === "report" ? "report" : "shorts"; } catch { return "shorts"; }
}
function loadCasts() {
  try { return JSON.parse(localStorage.getItem(CAST_KEY)) || {}; } catch { return {}; }
}
function saveCasts() {
  try { localStorage.setItem(CAST_KEY, JSON.stringify(state.casts)); } catch { /* private mode */ }
}
const castOf = (key) => state.casts[key] || (state.casts[key] = {});
const slotValue = (it, slot) => castOf(it.key)[slot.key] || slot.initial;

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
    p.addEventListener("click", () => onPick(id, p));
    row.appendChild(p);
  }
  return row;
}
const thumbUrl = (biteId) => `/api/people/${encodeURIComponent(biteId)}/thumb`;
const videoUrl = (file) => `/videos/${file.split("/").map(encodeURIComponent).join("/")}`;
const personName = (p) => p.charAt(0).toUpperCase() + p.slice(1);
const titleCase = (s) => s.toLowerCase().replace(/(^|\s)(\w)/g, (_, a, b) => a + b.toUpperCase());

// ---- the two kinds of item, in one shape: { key, id, icon, title, story, meta, slots } ----
function episodeItem(ep) {
  return { key: ep.id, id: ep.id, icon: EPISODE_ICONS[ep.id] || "🎬", title: ep.title, story: ep.story, meta: null, slots: ep.slots || [] };
}
function issueItem(is) {
  const span = is.range === "all" ? `the whole story (${is.milestones} milestones)` : `${is.milestones} milestone${is.milestones === 1 ? "" : "s"}`;
  const out = new Date(`${is.release}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return {
    key: `report:${is.id}`, id: is.id, icon: is.season?.id === "winter" ? "❄️" : "📰",
    title: `#${is.number} · ${titleCase(is.title)}`,
    story: is.about || `${titleCase(is.monthLabel)}: ${is.sections.join(" → ")}`,
    meta: `${titleCase(is.monthLabel)} · out ${out} · ${is.season?.label ?? "plain"} · ${span}`,
    slots: is.slots || [],
  };
}
const itemsOf = (format) => state.lists[format];
const itemOf = (id) => (itemsOf(state.format) || []).find(i => i.id === id) || { key: id, id, icon: "🎬", title: id, story: "", meta: null, slots: [] };
const optionOf = (it, biteId) => {
  for (const slot of it.slots) { const o = slot.options.find(x => x.id === biteId); if (o) return o; }
  return null;
};

async function loadList(format) {
  try {
    const items = format === "report"
      ? (await Api.reports()).issues.map(issueItem)
      : (await Api.episodes()).episodes.map(episodeItem);
    // Forget picks of bites that are gone from People/people.json.
    for (const it of items) {
      const cast = castOf(it.key);
      for (const slot of it.slots) {
        const v = cast[slot.key];
        if (v && v !== "auto" && !(v === "none" && slot.optional) && !slot.options.some(o => o.id === v)) delete cast[slot.key];
      }
    }
    saveCasts();
    state.lists[format] = items;
  } catch (err) {
    state.lists[format] = [];
    state.loadErrors[format] = `Couldn't load the ${format === "report" ? "issues" : "episodes"}: ${err.message}`;
  }
  if (state.screen === "pick") render();
}

// ---- screens ----
function renderPickScreen(root) {
  const fmt = FORMATS[state.format];
  const wizard = el("div", "wizard");

  const tabs = el("div", "format-tabs");
  for (const [id, f] of Object.entries(FORMATS)) {
    const t = document.createElement("button");
    t.type = "button";
    t.className = "format-tab" + (id === state.format ? " active" : "");
    t.innerHTML = `<span class="tab-name"></span><span class="tab-where"></span>`;
    t.querySelector(".tab-name").textContent = f.tab;
    t.querySelector(".tab-where").textContent = f.where;
    t.addEventListener("click", () => {
      state.format = id;
      try { localStorage.setItem(FORMAT_KEY, id); } catch { /* private mode */ }
      render();
    });
    tabs.appendChild(t);
  }
  wizard.appendChild(tabs);

  wizard.appendChild(h("div", "screen-title", fmt.title));
  wizard.appendChild(h("div", "screen-sub", fmt.sub));
  if (state.loadErrors[state.format]) wizard.appendChild(errorBanner(state.loadErrors[state.format]));

  const items = itemsOf(state.format);
  if (!items) {
    const block = el("div", "loading-block");
    block.appendChild(el("div", "spinner"));
    wizard.appendChild(block);
  } else {
    const grid = el("div", "type-grid");
    for (const it of items) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "type-card";
      card.innerHTML = `<div class="icon"></div><h3></h3><p class="meta"></p><p class="story"></p><p class="cast-line"></p>`;
      card.querySelector(".icon").textContent = it.icon;
      card.querySelector("h3").textContent = it.title;
      card.querySelector(".story").textContent = it.story;
      if (it.meta) card.querySelector(".meta").textContent = it.meta; else card.querySelector(".meta").remove();
      const picked = it.slots.filter(s => slotValue(it, s) !== s.initial).length;
      card.querySelector(".cast-line").textContent = `${it.slots.map(s => s.label).join(" · ")}${picked ? ` (${picked} picked)` : " (defaults)"}`;
      card.addEventListener("click", () => { state.item = it.id; state.error = null; state.screen = "cast"; render(); });
      grid.appendChild(card);
    }
    if (!items.length && state.format === "report" && !state.loadErrors.report) {
      wizard.appendChild(h("div", "screen-sub", "No issues yet: add one to LabReport/issues/ (see README)."));
    }
    wizard.appendChild(grid);
  }
  root.appendChild(wizard);
}

function renderCastScreen(root) {
  const fmt = FORMATS[state.format];
  const it = itemOf(state.item);
  const wizard = el("div", "wizard wide");
  wizard.appendChild(backLink(fmt.back, backToPick));
  wizard.appendChild(h("div", "screen-title", `${it.icon} ${it.title}`));
  wizard.appendChild(h("div", "screen-sub", it.meta ? `${it.meta}. ${it.story}` : it.story));
  if (state.error) wizard.appendChild(errorBanner(state.error));

  const report = state.format === "report";
  const field = el("div", "field");
  field.appendChild(h("label", null, "Aspect ratio"));
  if (report) field.appendChild(h("div", "hint", "Square works in all three places (and as LinkedIn's swipeable carousel). Landscape reads as wide headers on Medium."));
  field.appendChild(pillRow(fmt.ratios, state.aspect[state.format], (id) => { state.aspect[state.format] = id; render(); }));
  wizard.appendChild(field);

  if (report) {
    const check = el("label", "check-field");
    const box = document.createElement("input");
    box.type = "checkbox"; box.checked = state.reportVideo;
    box.addEventListener("change", () => { state.reportVideo = box.checked; render(); });
    check.appendChild(box);
    check.appendChild(document.createTextNode(" 🎬 Also render the video (about a minute long, takes a few minutes; voices + app sounds)"));
    wizard.appendChild(check);
  }
  // The person slots only exist in the video.
  if (!report || state.reportVideo) for (const slot of it.slots) wizard.appendChild(slotField(it, slot));

  const btnRow = el("div", "btn-row");
  btnRow.appendChild(actionButton("btn-primary", report ? (state.reportVideo ? "📰 Make the issue + video" : "📰 Make the issue") : "🎬 Generate", () => runGenerate()));
  if (!report || state.reportVideo) btnRow.appendChild(actionButton("btn-ghost", "↺ Back to defaults", () => { state.casts[it.key] = {}; saveCasts(); render(); }));
  wizard.appendChild(btnRow);
  root.appendChild(wizard);
}

/** One person slot: Auto, (Leave out), then every bite it can take as a 9:16 thumbnail. ★ = a best take. */
function slotField(it, slot) {
  const field = el("div", "field");
  field.appendChild(h("label", null, slot.label));
  field.appendChild(h("div", "hint", slot.hint));
  const grid = el("div", "cast-grid");
  const current = slotValue(it, slot);
  // Selecting toggles classes in place (no re-render), so the page doesn't jump.
  const pick = (value, card) => {
    castOf(it.key)[slot.key] = value;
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
  const it = itemOf(state.item);
  const wizard = el("div", "wizard");
  const block = el("div", "loading-block");
  block.appendChild(el("div", "spinner"));
  block.appendChild(h("div", null, state.format !== "report"
    ? `Rendering ${it.title}… every frame is drawn, so give it a few minutes.`
    : state.reportVideo
      ? `Making ${it.title}: the images and posts, then about a minute of video (every frame drawn, so a few minutes).`
      : `Making ${it.title}: drawing the images and writing the posts… a few seconds.`));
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
  state.result = null;
  state.actionError = null;
}

function discardQuietly(file) {
  if (file) Api.reject(file).catch(() => {});
}

function backToPick() {
  // Best-effort cleanup of an abandoned render so it doesn't sit in Generated/.
  discardQuietly(state.result?.file);
  discardQuietly(state.replaceFile);
  state.replaceFile = null;
  clearResult();
  state.error = null;
  state.screen = "pick";
  render();
}

/** Who played each slot in this render; "Keep these people" pins them so a reroll only changes the rest. */
function castStrip(it) {
  const wrap = el("div", "field");
  wrap.appendChild(h("label", null, "Cast"));
  const row = el("div", "cast-strip");
  const chosen = castOf(it.key);
  for (const slot of it.slots) {
    const id = state.result.cast?.[slot.key] ?? null;
    const o = id ? optionOf(it, id) : null;
    const how = (chosen[slot.key] || slot.initial) === "auto" ? "auto" : "picked";
    row.appendChild(castCard(o
      ? { thumb: o.id, who: slot.label, what: `${personName(o.person)} · ${how}`, tip: [o.id, o.line && `“${o.line}”`].filter(Boolean).join("\n") }
      : { icon: "⊘", who: slot.label, what: "left out" }, null, null));
  }
  wrap.appendChild(row);
  return wrap;
}

/** A report's images in posting order (click one for full size), then its folder's other files. */
function imageGrid(r) {
  const wrap = el("div", "field");
  wrap.appendChild(h("label", null, `Images (${r.images.length})`));
  wrap.appendChild(h("div", "hint", `All in Generated/${r.folder}/, numbered in posting order: drag them from there into Discord, LinkedIn or Medium.`));
  const grid = el("div", "image-grid");
  r.images.forEach((im) => {
    const a = document.createElement("a");
    a.href = videoUrl(`${r.folder}/${im.file}`); a.target = "_blank"; a.rel = "noopener"; a.className = "image-card"; a.title = im.file;
    const img = document.createElement("img");
    img.src = a.href; img.loading = "lazy"; img.alt = im.caption;
    a.appendChild(img);
    a.appendChild(h("div", "image-caption", `${im.file.slice(0, 2)} · ${im.caption}`));
    grid.appendChild(a);
  });
  wrap.appendChild(grid);
  const links = el("div", "btn-row");
  for (const [file, label] of [[r.pdf, "📄 carousel.pdf (LinkedIn)"], ["posts.md", "📝 posts.md"]]) {
    if (!file) continue;
    const a = document.createElement("a");
    a.href = videoUrl(`${r.folder}/${file}`); a.target = "_blank"; a.rel = "noopener"; a.textContent = label; a.className = "btn btn-ghost link-btn";
    links.appendChild(a);
  }
  wrap.appendChild(links);
  return wrap;
}

/** The issue's posts: a tab per platform, the text ready to paste, a copy button. Switching tabs doesn't re-render (the video keeps playing). */
function postsPanel(r) {
  const wrap = el("div", "field");
  wrap.appendChild(h("label", null, "Posts"));
  wrap.appendChild(h("div", "hint", "Written from the issue file, around the images. Discord: paste, then attach the images in order. LinkedIn: paste, then add carousel.pdf as a document (or the images). Medium is markdown: paste, then drag each image onto its ![…](file) marker."));
  const box = el("textarea", "post-text");
  box.readOnly = true;
  box.spellcheck = false;
  const copy = actionButton("btn-ghost", "📋 Copy", async () => {
    try {
      await navigator.clipboard.writeText(box.value);
    } catch {
      box.select(); document.execCommand("copy");
    }
    copy.textContent = "✅ Copied";
    setTimeout(() => { copy.textContent = "📋 Copy"; }, 1400);
  });
  // Fit the box to the post (wrapped lines included), up to a scroll; measured once it's in the page.
  const fit = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight + 4, 640)}px`; };
  const show = (tab) => {
    state.postTab = tab;
    box.value = r.posts[tab] || "";
    requestAnimationFrame(fit);
  };
  const tabs = pillRow(POST_TABS, state.postTab, (id, pill) => {
    show(id);
    tabs.querySelectorAll(".pill").forEach(p => p.classList.toggle("active", p === pill));
  });
  const bar = el("div", "btn-row spread");
  bar.appendChild(tabs);
  bar.appendChild(copy);
  wrap.appendChild(bar);
  wrap.appendChild(box);
  show(state.postTab);
  return wrap;
}

function renderResultScreen(root) {
  const fmt = FORMATS[state.format];
  const it = itemOf(state.item);
  const r = state.result;
  const wizard = el("div", "wizard" + (state.format === "report" ? " wide" : ""));
  wizard.appendChild(backLink(fmt.back, backToPick));
  wizard.appendChild(h("div", "screen-title", `${it.icon} ${it.title}`));
  if (state.actionError) wizard.appendChild(errorBanner(state.actionError));

  const report = state.format === "report";
  const videoFile = report ? (r.video ? `${r.folder}/${r.video}` : null) : r.file;
  if (videoFile) {
    const frame = el("div", "video-frame");
    const video = document.createElement("video");
    video.src = videoUrl(videoFile);
    video.controls = true;
    video.autoplay = true;
    video.loop = true;
    video.playsInline = true;
    frame.appendChild(video);
    wizard.appendChild(frame);
  }

  if (report && r.images) {
    wizard.appendChild(imageGrid(r));
    wizard.appendChild(postsPanel(r));
  }

  if (r.cast) wizard.appendChild(castStrip(it));
  if (r.describe) wizard.appendChild(h("div", "seed-tag", r.describe));
  if (r.seed != null) wizard.appendChild(h("div", "seed-tag", `seed ${r.seed}`));

  const btnRow = el("div", "btn-row");
  btnRow.appendChild(actionButton("btn-ghost", "🎲 Reroll", () => runGenerate()));
  const auto = it.slots.some(s => slotValue(it, s) === "auto");
  if (auto && r.cast) {
    btnRow.appendChild(actionButton("btn-ghost", "📌 Keep these people", (e) => {
      const cast = castOf(it.key);
      for (const slot of it.slots) cast[slot.key] = r.cast[slot.key] ?? "none";
      saveCasts();
      e.target.textContent = "📌 Kept: rerolls keep this cast";
      e.target.disabled = true;
    }));
  }
  btnRow.appendChild(actionButton("btn-ghost", report ? "⚙️ Change options" : "🎭 Change cast", () => {
    state.replaceFile = r.file;   // discarded once the new render lands, or on ← back
    clearResult();
    state.screen = "cast";
    render();
  }));
  btnRow.appendChild(actionButton("btn-success", "✅ Approve → GoodToGo", () =>
    runAction(() => Api.approve(r.file), () => { clearResult(); state.screen = "pick"; })));
  btnRow.appendChild(actionButton("btn-danger", "🗑️ Discard", () =>
    runAction(() => Api.reject(r.file), () => { clearResult(); state.screen = "pick"; })));
  wizard.appendChild(btnRow);
  root.appendChild(wizard);
}

async function runGenerate() {
  const from = state.screen;                // "cast" or "result" (reroll)
  const previousFile = from === "result" ? state.result?.file : state.replaceFile;
  const it = itemOf(state.item);
  state.screen = "generating";
  state.error = null;
  render();
  try {
    const opts = { aspectRatio: state.aspect[state.format], cast: castOf(it.key) };
    if (state.format === "report") {
      const resp = await Api.generateReport(it.id, { ...opts, video: state.reportVideo });
      // The folder is the render: Approve / Discard move or delete all of it.
      state.result = {
        file: resp.folder, folder: resp.folder, images: resp.images, pdf: resp.pdf, video: resp.video, posts: resp.posts,
        seed: resp.seed ?? null, describe: resp.describe ?? null, cast: resp.cast ?? null,
      };
    } else {
      const resp = await Api.generate(it.id, opts);
      state.result = { file: resp.file, seed: resp.seed ?? null, describe: resp.describe ?? null, cast: resp.cast ?? null };
    }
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
loadList("shorts");
loadList("report");
