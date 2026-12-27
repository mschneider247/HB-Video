// Renders one episode to Generated/ without the server:
//   npx ts-node --transpile-only tools/renderEpisode.ts <meet|glowup|fight|d20> [seed] [9:16|1:1|16:9] [slot=biteId|auto|none …]
// e.g.  tools/renderEpisode.ts fight 7 9:16 swim=swim-handstand closer=swimmer-cta-water
// Add --dry to print the cast Auto would pick (no render).
import * as path from "path";
import { OUTPUT_DIR } from "../config";
import { buildEpisode, resolveCast, EpisodeId, EPISODES, CastChoice } from "../showcase/episodes";
import { encodeSegments } from "../showcase/encode";

(async () => {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const cast: CastChoice = {};
  const plain: string[] = [];
  for (const a of args.filter(a => a !== "--dry")) {
    const m = /^(\w+)=(.+)$/.exec(a);
    if (m) cast[m[1]] = m[2]; else plain.push(a);
  }
  const id = plain[0] as EpisodeId;
  if (!EPISODES.some(e => e.id === id)) throw new Error(`episode must be one of: ${EPISODES.map(e => e.id).join(", ")}`);
  const seed = Number(plain[1] ?? Date.now() % 2147483647);
  if (dry) {
    const c = resolveCast(id, seed, cast);
    console.log(`${id} seed ${seed}: ${Object.entries(c).map(([k, b]) => `${k} ${b?.id ?? "—"}`).join(" · ")}`);
    return;
  }
  const ar = plain[2] ?? "9:16";
  const [W, H] = ar === "1:1" ? [1080, 1080] : ar === "16:9" ? [1920, 1080] : [1080, 1920];
  const fps = 30;
  const t0 = Date.now();
  const ep = await buildEpisode(id, { W, H, fps, seed }, cast);
  const frames = ep.segments.reduce((n, s) => n + s.frames, 0);
  console.log(`🎬 ${id} seed ${seed}: ${ep.describe} — ${frames} frames (${(frames / fps).toFixed(1)}s)`);
  const out = path.join(OUTPUT_DIR, `habitbeast_${id}_${seed}.mp4`);
  await encodeSegments(out, W, H, fps, ep.segments);
  console.log(`✅ ${out} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
})().catch(err => { console.error(err?.stack ?? err); process.exit(1); });
