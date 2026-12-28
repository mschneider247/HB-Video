// ----------------------------------------------------------------
// One Lab Report render = one folder in Generated/, everything to post:
//
//   labreport_<issue>_<1x1|16x9>_<seed>/
//     01-masthead.jpg … NN-outro.jpg   the issue's images, in order
//     carousel.pdf                     the same images, one per page (LinkedIn document post)
//     posts.md                         which image goes where + the Discord / LinkedIn / Medium posts
//     video.mp4                        only when asked for: the presented video
//
// Images and posts take seconds; the video takes minutes, so it's opt-in.
// Approve / Discard (routes/assets.ts) move or delete the folder.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { OUTPUT_DIR } from "../config";
import { CastChoice } from "../showcase/episodes";
import { encodeSegments } from "../showcase/encode";
import { buildReport, StillFile } from "./build";
import { issuePost, issuePosts, IssuePosts } from "./post";
import { writeJpegPdf } from "./pdf";
import { REPORT_NAME } from "./issue";

export interface IssueOutput {
  /** The folder's name in Generated/ (what Approve / Discard take). */
  folder: string;
  dir: string;
  images: StillFile[];
  posts: IssuePosts;
  pdf: string;
  video: string | null;
  describe: string;
  cast: Record<string, string | null>;
  seconds: number | null;
}

/**
 * A fresh folder for a re-render of the same seed. Windows won't remove a folder that's open
 * somewhere (an Explorer window, a shell sitting in it): then its files are emptied one by one
 * and the new ones overwrite them.
 */
function clearFolder(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      try { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); } catch { /* in use: overwritten below */ }
    }
  }
  fs.mkdirSync(dir, { recursive: true });
}

export async function makeIssue(id: string, o: { W: number; H: number; fps: number; seed: number }, choice: CastChoice = {},
  opts: { video?: boolean } = {}): Promise<IssueOutput> {
  const video = !!opts.video;
  const rep = await buildReport(id, { ...o, people: video }, choice);
  const folder = `labreport_${id}_${o.W === o.H ? "1x1" : "16x9"}_${o.seed}`;
  const dir = path.join(OUTPUT_DIR, folder);
  clearFolder(dir);

  const images = await rep.writeStills(dir);
  const pdf = "carousel.pdf";
  writeJpegPdf(path.join(dir, pdf), images.map(im => fs.readFileSync(path.join(dir, im.file))), `${REPORT_NAME} #${rep.issue.number}: ${rep.issue.title}`);
  let seconds: number | null = null;
  if (video) {
    await encodeSegments(path.join(dir, "video.mp4"), o.W, o.H, o.fps, rep.segments);
    seconds = rep.segments.reduce((n, s) => n + s.frames, 0) / o.fps;
  }
  fs.writeFileSync(path.join(dir, "posts.md"), issuePost(rep.issue, rep.season, images, { pdf, video: video ? "video.mp4" : undefined }));
  return {
    folder, dir, images, pdf, video: video ? "video.mp4" : null, seconds,
    posts: issuePosts(rep.issue, rep.season, images),
    describe: rep.describe, cast: rep.cast,
  };
}
