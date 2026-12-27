// ----------------------------------------------------------------
// The written side of an issue: one markdown file next to the video with a
// version for each place it goes, ready to paste.
//
//   Discord   short, a few emoji, the changelog as bullets.
//   LinkedIn  first person (Michael), the story in a paragraph, three or
//             four highlights, the link, a few hashtags.
//   Medium    the article: title, subtitle, intro, the timeline as dated
//             sections, the month's changelog, the sign-off.
//
// Everything comes from the issue (LabReport/issues/*.json: post.*, the
// changelog's items) and the timeline's `post` sentences, so the post and
// the video can't drift apart.
// ----------------------------------------------------------------
import { DEFAULT_CTA } from "../constants";
import { Issue, Milestone, REPORT_NAME, milestonesFor, monthLabel } from "./issue";
import type { Season } from "./season";

const SMALL = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"]);
/** "ROLL THE D20" → "Roll the D20", "FULL-BODY BEASTS" → "Full-Body Beasts". */
const title = (s: string) => s.toLowerCase()
  .replace(/(^|[\s(\-])(\w+)/g, (m, a: string, w: string, at: number, all: string) =>
    (a === " " && SMALL.has(w) && !/[+:]$/.test(all.slice(0, at).trimEnd()) ? m : a + w.charAt(0).toUpperCase() + w.slice(1)))
  .replace(/\bHabitbeast\b/g, "HabitBeast");

export interface IssuePosts { discord: string; linkedin: string; medium: string }

/** The three posts, each ready to paste as-is. */
export function issuePosts(issue: Issue, season: Season): IssuePosts {
  const ms = milestonesFor(issue);
  const changelog = issue.sections.find(s => s.type === "changelog") as Extract<Issue["sections"][number], { type: "changelog" }> | undefined;
  const items = changelog?.items ?? [];
  const tags = (issue.post.hashtags ?? []).map(h => `#${h.replace(/^#/, "")}`).join(" ");
  const url = `https://${DEFAULT_CTA}`;
  const name = title(REPORT_NAME);
  const month = title(monthLabel(issue.month));
  const greeting = season.id === "winter" ? "🎄" : "🧪";
  const sinceLabel = ms.length ? title(monthLabel(ms[0].date.slice(0, 7))) : month;

  const discord = [
    `${greeting} **${name} #${issue.number}: ${title(issue.title)}** (${month})`,
    "",
    issue.post.intro,
    "",
    items.length ? `**New this month**\n${items.map(i => `• ${i}`).join("\n")}` : "",
    "",
    issue.range === "all" && ms.length ? `**The story so far** (${sinceLabel} → now)\n${ms.map(m => `• ${shortDate(m)}: ${title(m.title)}`).join("\n")}` : "",
    "",
    issue.post.outro,
    `🎬 Video above · ${url}`,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();

  const highlights = (issue.range === "all" ? pickHighlights(ms) : []).map(m => `→ ${m.post}`);
  const linkedin = [
    issue.post.headline,
    "",
    issue.post.intro,
    "",
    ...(highlights.length ? [...highlights, ""] : []),
    items.length ? `New in ${month.split(" ")[0]}:\n${items.slice(0, 5).map(i => `• ${i}`).join("\n")}` : "",
    "",
    "Every monster is hand-drawn. HabitBeast is free to play, with no ads, on iOS and Android.",
    "",
    issue.post.outro,
    "",
    url,
    "",
    tags,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();

  const medium = [
    `# ${issue.post.headline}`,
    issue.post.subtitle ? `### ${issue.post.subtitle}` : "",
    "",
    `*${name} · Issue ${issue.number} · ${month}*`,
    "",
    issue.post.intro,
    "",
    "*(Video: the lab assistant presents this issue. Embed it here.)*",
    "",
    ...(ms.length ? [issue.range === "all" ? "## The story so far" : `## Released in ${month}`, "", ...ms.flatMap(m => [`**${shortDate(m)} · ${m.version ? `v${m.version}: ` : ""}${title(m.title)}**`, m.post, ""])] : []),
    ...(items.length ? [`## New this month`, "", ...items.map(i => `- ${i}`), ""] : []),
    `## ${title(season.outroTitle)}`,
    "",
    issue.post.outro,
    "",
    `HabitBeast is free to play with no ads, on iOS and Android: [${DEFAULT_CTA}](${url}).`,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();

  return { discord, linkedin, medium };
}

/** The companion .md saved next to the video: all three posts under headings. */
export function issuePost(issue: Issue, season: Season): string {
  const { discord, linkedin, medium } = issuePosts(issue, season);
  return [
    `<!-- ${REPORT_NAME} #${issue.number} (${issue.id}): companion posts, generated with the video. Edit LabReport/issues/${issue.id}.json and re-render to change them. -->`,
    "",
    "## Discord", "", "```", discord, "```", "",
    "## LinkedIn", "", "```", linkedin, "```", "",
    "## Medium", "", medium, "",
  ].join("\n");
}

const shortDate = (m: Milestone) => title(monthLabel(m.date.slice(0, 7), true));

/** For a long history: the first, the last and a couple from the middle. */
function pickHighlights(ms: Milestone[]): Milestone[] {
  if (ms.length <= 4) return ms;
  const mid = [ms[Math.floor(ms.length / 3)], ms[Math.floor((ms.length * 2) / 3)]];
  return [ms[0], ...mid, ms[ms.length - 1]];
}
