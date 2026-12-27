// Renders a Lab Report issue to Generated/ without the server (video + post .md + cover .jpg):
//   npx ts-node --transpile-only tools/renderIssue.ts <YYYY-MM> [seed] [16:9|1:1] [intro=biteId|auto|none] [closer=…]
// e.g.  tools/renderIssue.ts 2026-12 7 16:9 intro=michael-intro-tube
// --stills   draws three frames of every section into one contact sheet instead of encoding (fast look)
// --only=<type>[,<type>]   keep only these section types (with --stills, or for a short test encode)
import * as fs from "fs";
import * as path from "path";
import { createCanvas } from "@napi-rs/canvas";
import { OUTPUT_DIR } from "../config";
import { CastChoice } from "../showcase/episodes";
import { encodeSegments } from "../showcase/encode";
import { buildReport } from "../newsletter/build";
import { issuePost } from "../newsletter/post";

(async () => {
  const args = process.argv.slice(2);
  const stills = args.includes("--stills");
  const only = args.find(a => a.startsWith("--only="))?.slice(7).split(",") ?? null;
  const cast: CastChoice = {};
  const plain: string[] = [];
  for (const a of args.filter(a => !a.startsWith("--"))) {
    const m = /^(\w+)=(.+)$/.exec(a);
    if (m) cast[m[1]] = m[2]; else plain.push(a);
  }
  const id = plain[0];
  if (!id) throw new Error("usage: renderIssue.ts <YYYY-MM> [seed] [16:9|1:1] [slot=bite …] [--stills] [--only=type,…]");
  const seed = Number(plain[1] ?? Date.now() % 2147483647);
  const [W, H] = plain[2] === "1:1" ? [1080, 1080] : [1920, 1080];
  const fps = 30;
  const t0 = Date.now();
  const rep = await buildReport(id, { W, H, fps, seed }, cast);
  let segments = rep.segments;
  if (only) segments = segments.filter(s => only.some(o => (s as any).describe?.toLowerCase().startsWith(o.toLowerCase())));
  const frames = segments.reduce((n, s) => n + s.frames, 0);
  console.log(`📰 ${id} seed ${seed} ${W}x${H}: ${rep.describe}\n   ${frames} frames (${(frames / fps).toFixed(1)}s) · cast ${JSON.stringify(rep.cast)}`);
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  if (stills) {
    const cellW = 640, cellH = Math.round((cellW * H) / W);
    const sheet = createCanvas(cellW * 3, cellH * segments.length);
    const sctx = sheet.getContext("2d");
    const frame = createCanvas(W, H);
    const ctx = frame.getContext("2d");
    for (const [row, seg] of segments.entries()) {
      for (const [col, u] of [0.3, 0.62, 0.93].entries()) {
        const f = Math.min(seg.frames - 1, Math.round(seg.frames * u));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
        await seg.draw(ctx, f, { prev: null });
        sctx.drawImage(frame, col * cellW, row * cellH, cellW, cellH);
      }
      sctx.fillStyle = "#fff"; sctx.font = "18px sans-serif";
      sctx.fillText(`${(seg as any).describe} · ${(seg.frames / fps).toFixed(1)}s`, 8, row * cellH + 22);
    }
    const out = path.join(OUTPUT_DIR, `labreport_${id}_${W}x${H}_stills.jpg`);
    fs.writeFileSync(out, await sheet.encode("jpeg", 82));
    console.log(`🖼️  ${out} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    return;
  }

  const stem = path.join(OUTPUT_DIR, `habitbeast_labreport_${id}_${W === H ? "1x1" : "16x9"}_${seed}`);
  await encodeSegments(`${stem}.mp4`, W, H, fps, segments);
  fs.writeFileSync(`${stem}.md`, issuePost(rep.issue, rep.season));
  await rep.writeCover(`${stem}.jpg`);
  console.log(`✅ ${stem}.mp4 (+ .md, .jpg) (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
})().catch(err => { console.error(err?.stack ?? err); process.exit(1); });
