// ----------------------------------------------------------------
// The written side of an issue: one post per place it goes, each telling the
// same story as the images, picture by picture. Every page of the issue
// (LabReport/issues/*.json `pages`) carries its own words, so the posts and
// the images can't drift apart.
//
//   Discord   the hook, a line per picture (its `short`), the sign-off and
//             the link. The pictures go in as attachments.
//   LinkedIn  the intro, a nudge to swipe, a paragraph per picture (the first
//             of its `story`), the sign-off, the link, a few hashtags. The
//             pictures go in as carousel.pdf, a swipeable document post.
//   Medium    the article: the cover, the intro, then each picture under its
//             heading with all of its story, then the sign-off. Each picture
//             is a ![caption](file) marker to drag the image onto.
//
// No changelog lists and no dated timelines: the road picture carries the
// dates, and the words tell what happened.
// ----------------------------------------------------------------
import { DEFAULT_CTA } from "../constants";
import { Issue, Page, PageType, REPORT_NAME, monthLabel } from "./issue";
import type { Season } from "./season";
import type { StillFile } from "./build";

const SMALL = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"]);
/** "ROLL THE D20" → "Roll the D20", "FULL-BODY BEASTS" → "Full-Body Beasts". */
const title = (s: string) => s.toLowerCase()
  .replace(/(^|[\s(\-])(\w+)/g, (m, a: string, w: string, at: number, all: string) =>
    (a === " " && SMALL.has(w) && !/[+:]$/.test(all.slice(0, at).trimEnd()) ? m : a + w.charAt(0).toUpperCase() + w.slice(1)))
  .replace(/\bHabitbeast\b/g, "HabitBeast");

/** Each picture's marker on Discord. */
const EMOJI: Record<PageType, string> = { cover: "📰", then: "🧪", road: "🗺️", now: "🕺" };

/** Tidies a list of lines: no blank line twice in a row, none at either end. */
const tidy = (lines: string[]) => lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();

export interface IssuePosts { discord: string; linkedin: string; medium: string }

/** The three posts, each ready to paste as-is. `images` are the issue's pictures, in order. */
export function issuePosts(issue: Issue, season: Season, images: StillFile[] = []): IssuePosts {
  const url = `https://${DEFAULT_CTA}`;
  const tags = (issue.post.hashtags ?? []).map(h => `#${h.replace(/^#/, "")}`).join(" ");
  const name = title(REPORT_NAME);
  const month = title(monthLabel(issue.month));
  const greeting = season.id === "winter" ? "🎄" : "🧪";
  // The pictures with their pages, in posting order (without images: the pages alone).
  const beats: { page: Page; image: StillFile | null }[] = images.length
    ? images.map(im => ({ page: issue.pages[im.page], image: im }))
    : issue.pages.map(page => ({ page, image: null }));
  const story = beats.filter(b => b.page.story.length);
  const teaser = issue.post.teaser ?? issue.post.intro.split(/(?<=[.!?])\s/)[0];

  const discord = tidy([
    `${greeting} **${name} #${issue.number}: ${title(issue.title)}**`,
    `${teaser} 👇`,
    "",
    ...beats.filter(b => b.page.short).map(b => `${EMOJI[b.page.type]} ${b.page.short}`),
    "",
    issue.post.outro,
    `🔗 ${url} · free to play, no ads`,
  ]);

  const linkedin = tidy([
    issue.post.headline,
    "",
    issue.post.intro,
    "",
    images.length > 1 ? `Swipe through: the year in ${images.length} pictures 👉` : "",
    "",
    ...story.flatMap(b => [b.page.story[0], ""]),
    "Every monster is hand-drawn. HabitBeast is free to play, with no ads, on iOS and Android.",
    "",
    issue.post.outro,
    "",
    url,
    "",
    tags,
  ]);

  const md: string[] = [`# ${issue.post.headline}`];
  if (issue.post.subtitle) md.push(`### ${issue.post.subtitle}`);
  md.push("");
  const pic = (im: StillFile | null) => (im ? [`![${title(im.caption)}](${im.file})`, ""] : []);
  const [first, ...rest] = beats;
  if (first?.page.type === "cover") md.push(...pic(first.image));
  md.push(`*${name} · Issue ${issue.number} · ${month}*`, "", issue.post.intro, "");
  if (first?.page.type === "cover") md.push(...first.page.story.flatMap(p => [p, ""]));
  for (const b of first?.page.type === "cover" ? rest : beats) {
    const heading = b.page.heading ?? (b.image ? title(b.image.caption) : "");
    if (heading) md.push(`## ${heading}`, "");
    md.push(...pic(b.image), ...b.page.story.flatMap(p => [p, ""]));
  }
  md.push("---", "", issue.post.outro, "", `HabitBeast is free to play with no ads, on iOS and Android: [${DEFAULT_CTA}](${url}).`);
  const medium = tidy(md);

  return { discord, linkedin, medium };
}

/** posts.md, saved with the images: which image goes where, then all three posts. */
export function issuePost(issue: Issue, season: Season, images: StillFile[] = [], extras: { pdf?: string; video?: string } = {}): string {
  const { discord, linkedin, medium } = issuePosts(issue, season, images);
  const list = images.map((im, i) => `${i + 1}. \`${im.file}\`: ${title(im.caption)}`);
  return [
    `<!-- ${REPORT_NAME} #${issue.number} (${issue.id}): posts and images, generated together. Edit LabReport/issues/${issue.id}.json and re-render to change them. -->`,
    "",
    `# ${title(REPORT_NAME)} #${issue.number}: ${title(issue.title)}`,
    "",
    "## Images",
    "",
    ...list,
    "",
    `- **Discord:** paste the post, then attach the ${images.length} images in order.`,
    `- **LinkedIn:** paste the post, then add ${extras.pdf ? `\`${extras.pdf}\` as a document (a swipeable carousel)` : "the images"}${extras.pdf ? ", or the images as photos" : ""}.`,
    `- **Medium:** paste the article, then drag each image onto its \`![…](file)\` marker.`,
    ...(extras.video ? [`- **Video:** \`${extras.video}\` (Discord and LinkedIn play it inline).`] : []),
    "",
    "## Discord", "", "```", discord, "```", "",
    "## LinkedIn", "", "```", linkedin, "```", "",
    "## Medium", "", medium, "",
  ].join("\n");
}
