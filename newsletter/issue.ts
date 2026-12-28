// ----------------------------------------------------------------
// 📰 The Lab Report's data: issues (LabReport/issues/<YYYY-MM>.json) and
// the all-time timeline (LabReport/timeline.json).
//
// An issue has two lists. `pages` are its images, a few composite posters
// that tell the story (newsletter/pages.ts), each with its part of the
// story in words: the posts are written from them (newsletter/post.ts).
// `sections` are the video's running order, which the lab assistant presents
// (newsletter/slides.ts, newsletter/rigSlides.ts). Its `range` picks which
// timeline milestones its timeline section shows: its own month ("month",
// the default: last month's changes) or everything from Swollotto on
// ("all": the all-time story). Its `season` ("auto" by default) comes from
// its release date and dresses the whole video (newsletter/season.ts).
//
// Images are refs, so an issue never copies art it can point at:
//   stills/<file>      LabReport/stills (old screenshots kept in the repo)
//   app:<path>         the habitBeast repo's working tree (store art, …)
//   git:<rev>:<path>   a file from habitBeast's git history (old monster art)
// ----------------------------------------------------------------
import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { APP_DIR } from "../config";
import type { SeasonId } from "./season";
import type { LabStyle } from "../d20/render";

export const LAB_REPORT_DIR = path.join(__dirname, "..", "LabReport");
const ISSUES_DIR = path.join(LAB_REPORT_DIR, "issues");
const GIT_CACHE = path.join(__dirname, "..", ".cache", "labreport", "git");

/** The newsletter's name, on the masthead and in the posts. */
export const REPORT_NAME = "THE LAB REPORT";

export interface Milestone {
  /** YYYY-MM (or YYYY-MM-DD). */
  date: string;
  app: string;
  version: string | null;
  /** On screen: short, plain English. */
  title: string;
  line: string;
  /** The written post's sentence. */
  post: string;
  image?: string;
}

/** Lines the lab assistant says over a section, in order (her voice: terse, ~6 words). */
type Say = { say?: string[] };

export type Section =
  | ({ type: "masthead" } & Say)
  | ({ type: "gallery"; kicker?: string; title: string; images: { src: string; caption?: string }[] } & Say)
  | ({ type: "thenNow"; kicker: string; title: string; nowKicker: string; nowTitle: string; then: { monster: string; art: string }[] } & Say)
  | ({ type: "timeline"; title?: string } & Say)
  | ({ type: "changelog"; kicker?: string; title: string; items: string[]; monster?: string } & Say)
  | ({ type: "spotlight"; kicker?: string; title: string; monster: string; outfit?: "bare" | "random" | "hero"; moves: string[]; sticker?: string } & Say)
  | ({ type: "family"; title?: string; caption?: string } & Say)
  | ({ type: "outro"; title?: string } & Say);

export type SectionType = Section["type"];

/** A crop of an image ref: [x, y, w, h] in the source's pixels. */
export type Crop = [number, number, number, number];

/**
 * The words that go with a page. `story` is the article's paragraphs for it
 * (Medium; LinkedIn uses the first); `short` is its one-liner (Discord);
 * `say` is her line on the image; `heading` titles it in the article.
 */
type PageText = { heading?: string; story: string[]; short?: string; say?: string };

/** A labelled pointer at part of a monster on the `now` page. */
export interface Callout { text: string; at: "head" | "arms" | "legs" | "feet" }

/**
 * One of the issue's images (newsletter/pages.ts draws them):
 *   cover  the masthead, a polaroid of where it started, an arrow to the whole roster posing now
 *   then   old screenshots beside the first monster art: what came before
 *   road   the timeline as a board-game path, one stop per release, YOU ARE HERE at the end
 *   now    the month's star monster and Iggs mid-move (onion-skinned), with callouts, a stamp and the sign-off
 */
export type Page =
  | ({ type: "cover"; then?: { src: string; crop?: Crop; caption?: string }; nowCaption?: string } & PageText)
  | ({ type: "then"; kicker?: string; title: string; phones: string[]; art: { monster: string; art: string }[]; gap?: string } & PageText)
  | ({ type: "road"; title?: string } & PageText)
  | ({ type: "now"; kicker?: string; title: string; star: string; starTag?: string; starMove?: string; heroMoves?: string[]; callouts?: Callout[]; stamp?: string } & PageText);

export type PageType = Page["type"];
const PAGE_TYPES: PageType[] = ["cover", "then", "road", "now"];

export interface Issue {
  /** The file name: YYYY-MM. */
  id: string;
  number: number;
  title: string;
  /** The month it covers, YYYY-MM. */
  month: string;
  /** When it goes out, YYYY-MM-DD: picks the season. */
  release: string;
  /** "month" (default): the timeline shows this month's milestones; "all": every one since Swollotto. */
  range: "month" | "all";
  season: SeasonId | "auto";
  lab: LabStyle;
  about?: string;
  /** The posts' own words: `teaser` is Discord's one-line hook (the intro's first sentence without it). */
  post: { headline: string; subtitle?: string; teaser?: string; intro: string; outro: string; hashtags?: string[] };
  /** The images, in posting order, each with its part of the story. */
  pages: Page[];
  /** The video's running order. */
  sections: Section[];
}

const SECTION_TYPES: SectionType[] = ["masthead", "gallery", "thenNow", "timeline", "changelog", "spotlight", "family", "outro"];

/** Every issue on disk, newest first. Throws with the file name on a malformed one. */
export function loadIssues(): Issue[] {
  if (!fs.existsSync(ISSUES_DIR)) return [];
  return fs.readdirSync(ISSUES_DIR)
    .filter(f => /^\d{4}-\d{2}\.json$/.test(f))
    .map(f => parseIssue(f.replace(/\.json$/, ""), fs.readFileSync(path.join(ISSUES_DIR, f), "utf-8")))
    .sort((a, b) => b.id.localeCompare(a.id));
}

export function loadIssue(id: string): Issue {
  const file = path.join(ISSUES_DIR, `${id}.json`);
  if (!/^\d{4}-\d{2}$/.test(id) || !fs.existsSync(file)) throw new Error(`No issue "${id}" in LabReport/issues.`);
  return parseIssue(id, fs.readFileSync(file, "utf-8"));
}

function parseIssue(id: string, text: string): Issue {
  const where = `LabReport/issues/${id}.json`;
  let raw: any;
  try { raw = JSON.parse(text); } catch (err: any) { throw new Error(`${where}: ${err.message}`); }
  const need = (cond: unknown, msg: string) => { if (!cond) throw new Error(`${where}: ${msg}`); };
  need(typeof raw.number === "number", "needs a `number`.");
  need(typeof raw.title === "string" && raw.title.trim(), "needs a `title`.");
  need(/^\d{4}-\d{2}-\d{2}$/.test(raw.release ?? ""), "needs a `release` date (YYYY-MM-DD).");
  need(raw.post && typeof raw.post.intro === "string" && typeof raw.post.outro === "string", "needs `post.intro` and `post.outro`.");
  need(Array.isArray(raw.pages) && raw.pages.length, "needs `pages` (the images and the story told with them).");
  raw.pages.forEach((p: any, i: number) => {
    const at = `page ${i + 1}`;
    need(PAGE_TYPES.includes(p?.type), `${at} has an unknown type "${p?.type}" (try: ${PAGE_TYPES.join(", ")}).`);
    need(Array.isArray(p.story) && p.story.every((l: unknown) => typeof l === "string"), `${at}: \`story\` is a list of paragraphs.`);
    if (p.say != null) need(typeof p.say === "string", `${at}: \`say\` is one line.`);
    if (p.type === "then") need(Array.isArray(p.phones) && Array.isArray(p.art) && p.art.length, `${at}: \`then\` needs \`phones\` and \`art\`.`);
    if (p.type === "now") need(typeof p.star === "string" && typeof p.title === "string", `${at}: \`now\` needs \`star\` (a monster id) and \`title\`.`);
  });
  need(Array.isArray(raw.sections) && raw.sections.length, "needs `sections`.");
  raw.sections.forEach((s: any, i: number) => {
    need(SECTION_TYPES.includes(s?.type), `section ${i + 1} has an unknown type "${s?.type}" (try: ${SECTION_TYPES.join(", ")}).`);
    if (s.say != null) need(Array.isArray(s.say) && s.say.every((l: unknown) => typeof l === "string"), `section ${i + 1}: \`say\` is a list of lines.`);
    if (s.type === "gallery") need(Array.isArray(s.images) && s.images.length, `section ${i + 1}: a gallery needs \`images\`.`);
    if (s.type === "thenNow") need(Array.isArray(s.then) && s.then.length, `section ${i + 1}: thenNow needs \`then\`.`);
    if (s.type === "changelog") need(Array.isArray(s.items) && s.items.length, `section ${i + 1}: a changelog needs \`items\`.`);
    if (s.type === "spotlight") need(typeof s.monster === "string" && Array.isArray(s.moves), `section ${i + 1}: a spotlight needs \`monster\` and \`moves\`.`);
  });
  return {
    id,
    number: raw.number,
    title: raw.title,
    month: /^\d{4}-\d{2}$/.test(raw.month ?? "") ? raw.month : id,
    release: raw.release,
    range: raw.range === "all" ? "all" : "month",
    season: raw.season ?? "auto",
    lab: (["steam", "chem", "bio"] as LabStyle[]).includes(raw.lab) ? raw.lab : "bio",
    about: raw.about,
    post: raw.post,
    pages: raw.pages,
    sections: raw.sections,
  };
}

/** The all-time timeline, oldest first. */
export function loadTimeline(): Milestone[] {
  const file = path.join(LAB_REPORT_DIR, "timeline.json");
  if (!fs.existsSync(file)) return [];
  const { milestones } = JSON.parse(fs.readFileSync(file, "utf-8")) as { milestones: Milestone[] };
  return [...milestones].sort((a, b) => a.date.localeCompare(b.date));
}

/** The milestones an issue's timeline shows: its month, or all of them. */
export function milestonesFor(issue: Issue): Milestone[] {
  const all = loadTimeline();
  return issue.range === "all" ? all : all.filter(m => m.date.slice(0, 7) === issue.month);
}

const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

/** "2026-12" → "DECEMBER 2026"; short: "DEC 2026". */
export function monthLabel(ym: string, short = false): string {
  const [y, m] = ym.split("-").map(Number);
  const name = MONTHS[(m || 1) - 1] ?? "";
  return `${short ? name.slice(0, 3) : name} ${y}`;
}

/** An image ref → a file on disk (git refs are pulled out of the app's history once and cached). */
export function resolveImage(ref: string): string {
  if (ref.startsWith("app:")) return existing(path.join(APP_DIR, ref.slice(4)), ref);
  if (ref.startsWith("git:")) {
    const m = /^git:([^:]+):(.+)$/.exec(ref);
    if (!m) throw new Error(`Bad git image ref "${ref}" (git:<rev>:<path>).`);
    const [, rev, file] = m;
    fs.mkdirSync(GIT_CACHE, { recursive: true });
    const out = path.join(GIT_CACHE, `${rev}_${file.replace(/[\\/:]/g, "_")}`);
    if (!fs.existsSync(out)) {
      let buf: Buffer;
      try {
        buf = execFileSync("git", ["-C", APP_DIR, "show", `${rev}:${file}`], { maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
      } catch {
        throw new Error(`Image "${ref}": git couldn't find ${file} at ${rev} in ${APP_DIR}.`);
      }
      fs.writeFileSync(out, buf);
    }
    return out;
  }
  return existing(path.join(LAB_REPORT_DIR, ref), ref);
}

function existing(file: string, ref: string): string {
  if (!fs.existsSync(file)) throw new Error(`Image "${ref}" not found (${file}).`);
  return file;
}
