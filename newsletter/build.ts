// ----------------------------------------------------------------
// 📰 Builds a Lab Report issue: its sections in order (each a Segment for
// showcase/encode.ts), plus the two people slots it shares with the shorts'
// cast chooser:
//
//   intro    Michael says hi before the masthead (optional, Auto by default)
//   closer   someone says go get it, right before the outro (optional, off)
//
// Besides the video, every render writes its companions next to it:
//   <name>.md    the Discord / LinkedIn / Medium posts (newsletter/post.ts)
//   <name>.jpg   a cover still: the masthead, settled (for Medium / LinkedIn)
// ----------------------------------------------------------------
import * as fs from "fs";
import { createCanvas } from "@napi-rs/canvas";
import { skinAccent } from "../d20/render";
import { SlotDef, CastChoice, resolveSlots, slotOptions, says } from "../showcase/episodes";
import type { Segment } from "../showcase/encode";
import { sfx } from "../showcase/sfx";
import { loadIssue, Issue, Section, monthLabel, milestonesFor } from "./issue";
import { seasonFor, Season } from "./season";
import { ReportCtx, reportStage } from "./kit";
import { Slide, buildMasthead, buildGallery, buildTimeline, buildOutro, buildCreatorCard } from "./slides";
import { buildThenNow, buildChangelog, buildSpotlight, buildFamily } from "./rigSlides";

/** The people slots every issue has (see showcase/episodes.ts for how a slot is filled). */
export const REPORT_SLOTS: SlotDef[] = [
  { key: "intro", label: "Hello", hint: "Michael says hi before the masthead, framed as a card on the stage.", accepts: says("intro"),
    prefer: ["michael-intro-tube", "michael-intro-forest", "michael-intro-rim"], optional: true, initial: "auto" },
  { key: "closer", label: "Sign-off", hint: "Someone says go get it, just before the outro.", accepts: says("cta"),
    prefer: ["michael-cta-tube", "michael-cta-ferns", "swimmer-cta-selfie"], optional: true, initial: "none" },
];

export interface ReportOpts { W: number; H: number; fps: number; seed: number }

export interface BuiltReport {
  segments: Segment[];
  describe: string;
  cast: Record<string, string | null>;
  issue: Issue;
  season: Season;
  /** Draws the cover still (the masthead, settled) to a JPEG. */
  writeCover(file: string): Promise<void>;
}

/** For the wizard: every issue with what it covers and its slots. */
export function reportSummary(issue: Issue) {
  const season = seasonFor(issue.release, issue.season);
  return {
    id: issue.id, number: issue.number, title: issue.title, month: issue.month, monthLabel: monthLabel(issue.month),
    release: issue.release, range: issue.range, milestones: milestonesFor(issue).length,
    season: { id: season.id, label: season.label }, sections: issue.sections.map(s => s.type), about: issue.about ?? null,
    slots: slotOptions(REPORT_SLOTS),
  };
}

export function resolveReportCast(issueId: string, seed: number, choice: CastChoice = {}) {
  return resolveSlots(REPORT_SLOTS, seed, choice, `report:${issueId}`, `issue ${issueId}`);
}

export async function buildReport(issueId: string, o: ReportOpts, choice: CastChoice = {}): Promise<BuiltReport> {
  const issue = loadIssue(issueId);
  const season = seasonFor(issue.release, issue.season);
  const cast = resolveReportCast(issueId, o.seed, choice);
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
  let masthead: { slide: Slide; k: ReportCtx } | null = null;
  for (const p of order) {
    const k: ReportCtx = { ...base, T0 };
    const slide = "person" in p
      ? await buildCreatorCard(k, cast[p.person]!, p.person)
      : await buildSection(k, p.section);
    if (!slide) continue;
    if ("section" in p && p.section.type === "masthead" && !masthead) masthead = { slide, k };
    segments.push(slide);
    T0 += slide.frames / o.fps;
  }
  segments.slice(0, -1).forEach(bridgeQuietTail);
  const ids = Object.fromEntries(Object.entries(cast).map(([key, b]) => [key, b?.id ?? null]));
  return {
    segments, issue, season, cast: ids,
    describe: `#${issue.number} ${issue.title} (${season.id}, ${issue.range}): ${segments.map(s => s.describe).join(" → ")}`,
    async writeCover(file: string) {
      const first = masthead ?? (segments[0] ? { slide: segments[0], k: { ...base, T0: 0 } } : null);
      if (!first) return;
      const c = createCanvas(o.W, o.H);
      const ctx = c.getContext("2d");
      // Late in the masthead: card landed, title in, greeting up, a line in her bubble.
      const f = Math.min(first.slide.frames - 1, Math.round(Math.min(first.slide.seconds - 0.3, 2.4) * o.fps));
      await first.slide.draw(ctx, f, { prev: null });
      fs.writeFileSync(file, await c.encode("jpeg", 90));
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
