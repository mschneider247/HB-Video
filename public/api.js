// Thin fetch wrappers — one per backend endpoint the wizard calls.
// Every render endpoint returns {success, file, seed, describe} or {error}
// (or a plain {error} with a non-2xx status, e.g. the busy-guard's 409).
async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function getJson(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const Api = {
  /** The four episodes with their person slots (routes/showcase.ts → showcase/episodes.ts). */
  episodes: () => getJson("/api/episodes"),
  /** opts: { aspectRatio, seed?, cast: { slotKey: biteId | "auto" | "none" } } → { file, seed, describe, cast } */
  generate: (episode, opts) => postJson(`/api/generate/episode/${encodeURIComponent(episode)}`, opts),
  /** The Lab Report issues (routes/newsletter.ts → LabReport/issues/*.json). */
  reports: () => getJson("/api/reports"),
  /** opts: { aspectRatio: "1:1" | "16:9", seed?, video?: boolean, cast: { intro, closer } }
   *  → { folder, images: [{ file, caption, section }], pdf, video, posts: { discord, linkedin, medium }, seed, describe, cast } (files relative to the folder) */
  generateReport: (issue, opts) => postJson(`/api/generate/report/${encodeURIComponent(issue)}`, opts),
  /** `file`: an episode's .mp4 or a Lab Report's folder, as the generate call returned it. */
  approve: (file) => postJson("/api/approve", { file }),
  reject:  (file) => postJson("/api/reject", { file }),
};
