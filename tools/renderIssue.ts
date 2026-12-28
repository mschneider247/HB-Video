// Renders a Lab Report issue without the server, into one folder in Generated/
// (images + carousel.pdf + posts.md, and video.mp4 with --video; see newsletter/output.ts):
//   npx ts-node --transpile-only tools/renderIssue.ts <YYYY-MM> [seed] [1:1|16:9] [--video] [intro=biteId|auto|none] [closer=…]
// e.g.  tools/renderIssue.ts 2026-12 7 1:1
//       tools/renderIssue.ts 2026-12 7 16:9 --video intro=michael-intro-tube
// --sheet   draws three frames of every section into one contact sheet instead (a fast look at the motion)
// --only=<type>[,<type>]   with --sheet: only these sections
import * as fs from "fs";
import * as path from "path";
import { createCanvas } from "@napi-rs/canvas";
import { OUTPUT_DIR } from "../config";
import { CastChoice } from "../showcase/episodes";
import { buildReport } from "../newsletter/build";
import { makeIssue } from "../newsletter/output";

(async () => {
  const args = process.argv.slice(2);
  const sheet = args.includes("--sheet");
  const video = args.includes("--video");
  const only = args.find(a => a.startsWith("--only="))?.slice(7).split(",") ?? null;
  const cast: CastChoice = {};
  const plain: string[] = [];
  for (const a of args.filter(a => !a.startsWith("--"))) {
    const m = /^(\w+)=(.+)$/.exec(a);
    if (m) cast[m[1]] = m[2]; else plain.push(a);
  }
  const id = plain[0];
  if (!id) throw new Error("usage: renderIssue.ts <YYYY-MM> [seed] [1:1|16:9] [--video] [slot=bite …] [--sheet] [--only=type,…]");
  const seed = Number(plain[1] ?? Date.now() % 2147483647);
  const [W, H] = plain[2] === "16:9" ? [1920, 1080] : [1080, 1080];
  const fps = 30;
  const t0 = Date.now();
  const secs = () => ((Date.now() - t0) / 1000).toFixed(0);

  if (!sheet) {
    const out = await makeIssue(id, { W, H, fps, seed }, cast, { video });
    console.log(`📰 ${out.describe}`);
    console.log(`✅ ${out.dir}: ${out.images.length} images, ${out.pdf}, posts.md${out.video ? `, ${out.video} (${out.seconds?.toFixed(1)}s, cast ${JSON.stringify(out.cast)})` : ""} (${secs()}s)`);
    return;
  }

  const rep = await buildReport(id, { W, H, fps, seed }, cast);
  let segments = rep.segments;
  if (only) segments = segments.filter(s => only.some(o => s.describe.toLowerCase().startsWith(o.toLowerCase())));
  const frames = segments.reduce((n, s) => n + s.frames, 0);
  console.log(`📰 ${id} seed ${seed} ${W}x${H}: ${rep.describe}\n   ${frames} frames (${(frames / fps).toFixed(1)}s) · cast ${JSON.stringify(rep.cast)}`);
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const cellW = 640, cellH = Math.round((cellW * H) / W);
  const board = createCanvas(cellW * 3, cellH * segments.length);
  const bctx = board.getContext("2d");
  const frame = createCanvas(W, H);
  const ctx = frame.getContext("2d");
  for (const [row, seg] of segments.entries()) {
    for (const [col, u] of [0.3, 0.62, 0.93].entries()) {
      const f = Math.min(seg.frames - 1, Math.round(seg.frames * u));
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
      await seg.draw(ctx, f, { prev: null });
      bctx.drawImage(frame, col * cellW, row * cellH, cellW, cellH);
    }
    bctx.fillStyle = "#fff"; bctx.font = "18px sans-serif";
    bctx.fillText(`${seg.describe} · ${(seg.frames / fps).toFixed(1)}s`, 8, row * cellH + 22);
  }
  const file = path.join(OUTPUT_DIR, `labreport_${id}_${W}x${H}_sheet.jpg`);
  fs.writeFileSync(file, await board.encode("jpeg", 82));
  console.log(`🖼️  ${file} (${secs()}s)`);
})().catch(err => { console.error(err?.stack ?? err); process.exit(1); });
