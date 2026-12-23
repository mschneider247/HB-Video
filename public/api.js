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

/** Wizard type id → render endpoint (routes/showcase.ts). */
const GENERATE_ROUTES = {
  moves:  "/api/generate/moves",
  battle: "/api/generate/battle",
  squad:  "/api/generate/squad",
  limbs:  "/api/generate/limbs",
  d20:    "/api/generate/d20",
};

const Api = {
  generate: (type, opts) => postJson(GENERATE_ROUTES[type], opts),
  rigRoster: () => getJson("/api/rig-roster"),
  approve: (file) => postJson("/api/approve", { file }),
  reject:  (file) => postJson("/api/reject", { file }),
};
