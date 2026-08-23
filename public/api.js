// Thin fetch wrappers — one function per backend endpoint the wizard calls.
// Every render endpoint returns {success, file, seed} or {error} (or a plain
// {error} with a non-2xx status, e.g. the busy-guard's 409).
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

async function postForm(url, formData) {
  const res = await fetch(url, { method: "POST", body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
  return data;
}

const Api = {
  generateSpotlight: (opts) => postJson("/api/generate/spotlight", opts),
  generateGrid:       (opts) => postJson("/api/generate/grid", opts),
  generateWalkthrough:(opts) => postJson("/api/generate/walkthrough", opts),
  generateMontage:    (opts) => postJson("/api/tempo-reel", opts),

  uploadScreenshot: (file) => {
    const fd = new FormData();
    fd.append("file", file);
    return postForm("/api/upload/screenshot", fd);
  },
  uploadClip: (file) => {
    const fd = new FormData();
    fd.append("file", file);
    return postForm("/api/upload/clip", fd);
  },

  approve: (file) => postJson("/api/approve", { file }),
  reject:  (file) => postJson("/api/reject", { file }),
};
