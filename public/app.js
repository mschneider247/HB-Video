// Wizard flow: pick type -> copy -> (walkthrough only) media -> generate -> result.
// Fully random model/outfit/animation/transitions happen server-side; nothing
// here does manual per-layer picking. Plain vanilla JS, re-rendering #app's
// contents on every state change — small enough that a framework would be
// pure overhead.

const VIDEO_TYPES = [
  { id: "spotlight",   icon: "🌟", name: "Character Spotlight",
    desc: "One monster, front and center — idle animation with a random wave, scratch, fart, or wink woven in." },
  { id: "montage",     icon: "⚡", name: "Fast Montage",
    desc: "Rapid-fire cuts through random monsters and outfits with punchy animated text. High energy." },
  { id: "grid",        icon: "🎬", name: "Squad Grid",
    desc: "All the monsters at once in a 3×3 grid around a title card, a couple of them showing off." },
  { id: "walkthrough", icon: "📱", name: "App Walkthrough",
    desc: "Your screenshots and clips, stitched together with a monster intro. Needs at least one screenshot or clip." },
];

const state = {
  screen: "type", // type | copy | media | generating | result
  videoType: null,
  aspectRatio: "9:16",
  headline: "", subtext: "", cta: "",
  media: [],       // { kind: 'screenshot'|'clip', file, name, previewUrl }
  uploading: false,
  error: null,       // shown on copy/media screens (generation or upload failures)
  resultFile: null,  // filename currently staged in Generated/, awaiting approve/discard
  resultSeed: null,
  actionError: null, // shown on the result screen (reroll/approve/discard failures)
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
function iconButton(text, onClick) {
  const b = document.createElement("button");
  b.className = "icon-btn"; b.type = "button"; b.textContent = text;
  b.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
  return b;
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

// ---- screens ----
function renderTypeScreen(root) {
  const wizard = el("div", "wizard");
  wizard.appendChild(h("div", "screen-title", "What kind of video?"));
  wizard.appendChild(h("div", "screen-sub", "Pick a format — everything else gets built automatically."));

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

function renderCopyScreen(root) {
  const type = VIDEO_TYPES.find(t => t.id === state.videoType);
  const wizard = el("div", "wizard");
  wizard.appendChild(backLink("← Change video type", () => { state.screen = "type"; state.error = null; render(); }));
  wizard.appendChild(h("div", "screen-title", `${type.icon} ${type.name}`));
  wizard.appendChild(h("div", "screen-sub", "Add copy if you want it — every field is optional."));

  if (state.error) wizard.appendChild(errorBanner(state.error));

  const arField = el("div", "field");
  arField.appendChild(h("label", null, "Aspect ratio"));
  const pillRow = el("div", "pill-row");
  for (const [id, label] of [["9:16", "9:16 Vertical"], ["1:1", "1:1 Square"], ["16:9", "16:9 Landscape"]]) {
    const p = document.createElement("button");
    p.type = "button";
    p.className = "pill" + (state.aspectRatio === id ? " active" : "");
    p.textContent = label;
    p.addEventListener("click", () => { state.aspectRatio = id; render(); });
    pillRow.appendChild(p);
  }
  arField.appendChild(pillRow);
  wizard.appendChild(arField);

  wizard.appendChild(textField("Headline", "headline", "e.g. New Feature"));
  wizard.appendChild(textField("Subtext", "subtext", "e.g. Try it free today"));
  if (state.videoType !== "grid") {
    wizard.appendChild(textField("Call to action", "cta", "e.g. Update Now"));
  }

  const btnRow = el("div", "btn-row spread");
  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "btn btn-primary";
  nextBtn.textContent = state.videoType === "walkthrough" ? "Next: Add Screenshots →" : "Generate →";
  nextBtn.addEventListener("click", () => {
    saveCopyToLocalStorage();
    if (state.videoType === "walkthrough") { state.error = null; state.screen = "media"; render(); }
    else { runGenerate(); }
  });
  btnRow.appendChild(nextBtn);
  wizard.appendChild(btnRow);

  root.appendChild(wizard);
}

function swapMedia(i, j) {
  [state.media[i], state.media[j]] = [state.media[j], state.media[i]];
  render();
}

async function handleFiles(fileList) {
  const files = Array.from(fileList);
  if (files.length === 0) return;
  state.uploading = true;
  state.error = null;
  render();
  for (const file of files) {
    try {
      const isVideo = file.type.startsWith("video/");
      const result = isVideo ? await Api.uploadClip(file) : await Api.uploadScreenshot(file);
      state.media.push({
        kind: isVideo ? "clip" : "screenshot",
        file: result.file,
        name: file.name,
        previewUrl: isVideo ? null : URL.createObjectURL(file),
      });
    } catch (err) {
      state.error = `${file.name}: ${err.message}`;
    }
  }
  state.uploading = false;
  render();
}

function renderMediaScreen(root) {
  const wizard = el("div", "wizard");
  wizard.appendChild(backLink("← Back to copy", () => { state.screen = "copy"; state.error = null; render(); }));
  wizard.appendChild(h("div", "screen-title", "📱 Screenshots & Clips"));
  wizard.appendChild(h("div", "screen-sub", "Add at least one — they'll appear in the order you add them."));

  const dz = el("div", "dropzone");
  dz.appendChild(document.createTextNode(state.uploading ? "Uploading…" : "Click to choose files, or drag them here"));
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = "image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm";
  input.addEventListener("change", () => { handleFiles(input.files); input.value = ""; });
  dz.appendChild(input);
  dz.addEventListener("click", () => input.click());
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("drag");
    handleFiles(e.dataTransfer.files);
  });
  wizard.appendChild(dz);

  if (state.error) wizard.appendChild(errorBanner(state.error));

  if (state.media.length > 0) {
    const list = el("div", "media-list");
    state.media.forEach((m, i) => {
      const item = el("div", "media-item");
      if (m.kind === "screenshot") {
        const img = document.createElement("img");
        img.className = "thumb";
        img.src = m.previewUrl;
        item.appendChild(img);
      } else {
        const box = h("div", "thumb", "🎞️");
        box.style.display = "flex";
        box.style.alignItems = "center";
        box.style.justifyContent = "center";
        item.appendChild(box);
      }
      item.appendChild(h("div", "name", m.name));
      item.appendChild(h("span", "type-tag", m.kind));
      if (i > 0) item.appendChild(iconButton("↑", () => swapMedia(i, i - 1)));
      if (i < state.media.length - 1) item.appendChild(iconButton("↓", () => swapMedia(i, i + 1)));
      item.appendChild(iconButton("✕", () => { state.media.splice(i, 1); render(); }));
      list.appendChild(item);
    });
    wizard.appendChild(list);
  }

  const btnRow = el("div", "btn-row spread");
  const genBtn = document.createElement("button");
  genBtn.type = "button";
  genBtn.className = "btn btn-primary";
  genBtn.textContent = "Generate →";
  genBtn.disabled = state.media.length === 0 || state.uploading;
  genBtn.addEventListener("click", () => runGenerate());
  btnRow.appendChild(genBtn);
  wizard.appendChild(btnRow);

  root.appendChild(wizard);
}

function renderGeneratingScreen(root) {
  const type = VIDEO_TYPES.find(t => t.id === state.videoType);
  const wizard = el("div", "wizard");
  const block = el("div", "loading-block");
  block.appendChild(el("div", "spinner"));
  block.appendChild(h("div", null, `Rendering your ${type.name.toLowerCase()}… this can take a moment.`));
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
  state.media = [];
  state.resultFile = null;
  state.resultSeed = null;
  state.error = null;
  state.actionError = null;
  // headline/subtext/cta intentionally preserved — see localStorage above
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

  if (state.resultSeed != null) wizard.appendChild(h("div", "seed-tag", `seed ${state.resultSeed}`));

  const btnRow = el("div", "btn-row");
  btnRow.appendChild(actionButton("btn-ghost", "🎲 Reroll", () => runGenerate()));
  btnRow.appendChild(actionButton("btn-success", "✅ Approve → GoodToGo", () =>
    runAction(() => Api.approve(state.resultFile), () => { resetWizardFields(); state.screen = "type"; })));
  btnRow.appendChild(actionButton("btn-danger", "🗑️ Discard", () =>
    runAction(() => Api.reject(state.resultFile), () => { resetWizardFields(); state.screen = "type"; })));
  wizard.appendChild(btnRow);

  root.appendChild(wizard);
}

async function runGenerate() {
  const isReroll = state.screen === "result";
  const previousFile = isReroll ? state.resultFile : null;
  const failScreen = state.videoType === "walkthrough" ? "media" : "copy";
  state.screen = "generating";
  state.error = null;
  render();

  try {
    const texts = { headline: state.headline.trim(), subtext: state.subtext.trim(), cta: state.cta.trim() };
    let resp;
    if (state.videoType === "spotlight") {
      resp = await Api.generateSpotlight({ texts, aspectRatio: state.aspectRatio });
    } else if (state.videoType === "grid") {
      resp = await Api.generateGrid({ titleText: texts.headline || undefined, titleSubtext: texts.subtext || undefined });
    } else if (state.videoType === "walkthrough") {
      resp = await Api.generateWalkthrough({
        media: state.media.map(m => ({ type: m.kind, file: m.file })),
        texts, aspectRatio: state.aspectRatio,
      });
    } else if (state.videoType === "montage") {
      resp = await Api.generateMontage({ texts: [texts.headline, texts.subtext, texts.cta], aspectRatio: state.aspectRatio });
    }
    state.resultFile = resp.file;
    state.resultSeed = resp.seed ?? null;
    state.actionError = null;
    state.screen = "result";
    if (previousFile) {
      // The user chose not to keep the pre-reroll render — clean it up so it
      // doesn't sit forever in Generated/ with no way to approve or discard it.
      Api.reject(previousFile).catch(() => {});
    }
  } catch (err) {
    if (isReroll) { state.actionError = err.message; state.screen = "result"; }
    else { state.error = err.message; state.screen = failScreen; }
  }
  render();
}

// ---- dispatcher ----
function render() {
  const root = document.getElementById("app");
  root.innerHTML = "";
  if (state.screen === "type") renderTypeScreen(root);
  else if (state.screen === "copy") renderCopyScreen(root);
  else if (state.screen === "media") renderMediaScreen(root);
  else if (state.screen === "generating") renderGeneratingScreen(root);
  else if (state.screen === "result") renderResultScreen(root);
}

loadCopyFromLocalStorage();
render();
