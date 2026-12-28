// ----------------------------------------------------------------
// 📰 Builds a Lab Report issue: its sections in order (each a Segment for
// showcase/encode.ts), plus the two people slots it shares with the shorts'
// cast chooser:
//
//   intro    Michael says hi before the masthead (optional, Auto by default)
//   closer   someone says go get it, right before the outro (optional, off)
//
// The issue's images are its pages (newsletter/pages.ts), drawn by writeStills:
// a few composite posters, not a frame per section. Without people (images
// only) the person slots are skipped: they only exist in the video.
// newsletter/output.ts puts it all in a folder.
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { createCanvas } from "@napi-rs/canvas";
import { skinAccent } from "../d20/render";
import { SlotDef, CastChoice, resolveSlots, slotOptions, says } from "../showcase/episodes";
import { sfx } from "../showcase/sfx";
import { loadIssue, Issue, Section, PageType, monthLabel, milestonesFor } from "./issue";
import { seasonFor, Season } from "./season";
import { ReportCtx, reportStage } from "./kit";
import { buildPage } from "./pages";
import { Slide, buildMasthead, buildGallery, buildTimeline, buildOutro, buildCreatorCard } from "./slides";
import { buildThenNow, buildChangelog, buildSpotlight, buildFamily } from "./rigSlides";

/** The people slots every issue has (see showcase/episodes.ts for how a slot is filled). */
export const REPORT_SLOTS: SlotDef[] = [
  { key: "intro", label: "Hello", hint: "Michael says hi before the masthead, framed as a card on the stage.", accepts: says("intro"),
    prefer: ["michael-intro-tube", "michael-intro-forest", "michael-intro-rim"], optional: true, initial: "auto" },
  { key: "closer", label: "Sign-off", hint: "Someone says go get it, just before the outro.", accepts: says("cta"),
    prefer: ["michael-cta-tube", "michael-cta-ferns", "swimmer-cta-selfie"], optional: true, initial: "none" },
];

export interface ReportOpts {
  W: number; H: number; fps: number; seed: number;
  /** Build the person slots (default true). Off for images only: no voices or footage are read. */
  people?: boolean;
}

/** One image of the issue, as written by writeStills: `page` is its index in issue.pages. */
export interface StillFile { file: string; caption: string; type: PageType; page: number }

export interface BuiltReport {
  segments: Slide[];
  describe: string;
  cast: Record<string, string | null>;
  issue: Issue;
  season: Season;
  /** Draws the issue's pages into `dir` as 01-<name>.jpg, 02-…, in posting order. */
  writeStills(dir: string): Promise<StillFile[]>;
}

/** For the wizard: every issue with what it covers and its slots. */
export function reportSummary(issue: Issue) {
  const season = seasonFor(issue.release, issue.season);
  return {
    id: issue.id, number: issue.number, title: issue.title, month: issue.month, monthLabel: monthLabel(issue.month),
    release: issue.release, range: issue.range, milestones: milestonesFor(issue).length,
    season: { id: season.id, label: season.label }, pages: issue.pages.map(p => p.type), sections: issue.sections.map(s => s.type), about: issue.about ?? null,
    slots: slotOptions(REPORT_SLOTS),
  };
}

export function resolveReportCast(issueId: string, seed: number, choice: CastChoice = {}) {
  return resolveSlots(REPORT_SLOTS, seed, choice, `report:${issueId}`, `issue ${issueId}`);
}

export async function buildReport(issueId: string, o: ReportOpts, choice: CastChoice = {}): Promise<BuiltReport> {
  const issue = loadIssue(issueId);
  const season = seasonFor(issue.release, issue.season);
  const people = o.people ?? true;
  const cast = people ? resolveReportCast(issueId, o.seed, choice) : { intro: null, closer: null };
  const stage = await reportStage(issue.lab, o.W, o.H);
  const base = { ...o, issue, season, lab: issue.lab, accent: skinAccent(issue.lab), stage };

  // The running order: hello → the issue's sections (the sign-off just before its outro).
  type Piece = { section: Section } | { person: "intro" | "closer" };
  const order: Piece[] = [];
  if (cast.intro) order.push({ person: "intro" });
  for (const section of issue.sections) {
    if (section.type === "outro" && cast.closer) order.push({ person: "closer" });
    order.push({ section });
  }
  if (cast.closer && !issue.sections.some(s => s.type === "outro")) order.push({ person: "closer" });

  const segments: Slide[] = [];
  let T0 = 0;
  for (const p of order) {
    const k: ReportCtx = { ...base, T0 };
    const slide = "person" in p
      ? await buildCreatorCard(k, cast[p.person]!, p.person)
      : await buildSection(k, p.section);
    if (!slide) continue;
    segments.push(slide);
    T0 += slide.frames / o.fps;
  }
  segments.slice(0, -1).forEach(bridgeQuietTail);
  const ids = Object.fromEntries(Object.entries(cast).map(([key, b]) => [key, b?.id ?? null]));
  return {
    segments, issue, season, cast: ids,
    describe: `#${issue.number} ${issue.title} (${season.id}, ${issue.range}): ${segments.map(s => s.describe).join(" → ")}`,
    async writeStills(dir: string) {
      fs.mkdirSync(dir, { recursive: true });
      const out: StillFile[] = [];
      const c = createCanvas(o.W, o.H);
      const ctx = c.getContext("2d");
      for (const [i, page] of issue.pages.entries()) {
        // Each page at its own moment of the snow, so no two look alike.
        const img = await buildPage({ ...base, T0: 3 + i * 4.3 }, page);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#000"; ctx.fillRect(0, 0, o.W, o.H);
        await img.draw(ctx);
        const file = `${String(i + 1).padStart(2, "0")}-${img.name}.jpg`;
        fs.writeFileSync(path.join(dir, file), await c.encode("jpeg", 92));
        out.push({ file, caption: img.caption, type: page.type, page: i });
      }
      return out;
    },
  };
}

/**
 * A slide that goes quiet while her last bubble is read (her line is one
 * blip, then silence) gets a soft app whoosh into the next section, so the
 * cut never lands after seconds of dead air. One-shot cues count as ~1s.
 */
function bridgeQuietTail(slide: Slide) {
  const audio = (slide.audio ??= []);
  const soundUntil = Math.max(0, ...audio.map(c => c.at + (c.dur ?? 1)));
  if (soundUntil >= slide.seconds - 1.2) return;
  const whoosh = sfx("sweep", slide.seconds - 0.75, { gain: 0.4 });
  if (whoosh) audio.push(whoosh);
}

function buildSection(k: ReportCtx, s: Section): Promise<Slide | null> {
  switch (s.type) {
    case "masthead": return buildMasthead(k, s);
    case "gallery": return buildGallery(k, s);
    case "thenNow": return buildThenNow(k, s);
    case "timeline": return buildTimeline(k, s);
    case "changelog": return buildChangelog(k, s);
    case "spotlight": return buildSpotlight(k, s);
    case "family": return buildFamily(k, s);
    case "outro": return buildOutro(k, s);
  }
}
