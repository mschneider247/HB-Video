// A month's raw material for the next Lab Report, from the habitBeast repo's history:
//   npx ts-node --transpile-only tools/labReportDigest.ts <YYYY-MM>
// writes LabReport/digests/<YYYY-MM>.md:
//   - the app version at the start and the end of the month
//   - every commit subject, oldest first
//   - new art (images added under src/assets, one line per kind: Big + Small, -half / -quarter folded in; limbs by monster)
//   - release notes and checklists touched (*.md)
//   - a timeline.json entry and an issue file to start from
// It only reads git (dates and subjects; no authors or emails). The copy is still yours to
// write: check every claim against the app before it goes in an issue.
import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { APP_DIR } from "../config";
import { LAB_REPORT_DIR, monthLabel } from "../newsletter/issue";

const git = (...args: string[]) => execFileSync("git", ["-C", APP_DIR, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

function versionAt(isoDate: string): string | null {
  const sha = git("rev-list", "-1", `--before=${isoDate}`, "HEAD").trim();
  if (!sha) return null;
  try { return JSON.parse(git("show", `${sha}:package.json`)).version ?? null; } catch { return null; }
}

/**
 * src/assets/monsters-half/Big/Arms/Bonder/main.png → { kind: "monsters/Arms", size: "Big", name: "Bonder" }.
 * The -half / -quarter folders are downsized copies of the same art; under a kind, a sub-folder
 * (a monster's limbs) groups its files, else each file is its own name.
 */
function artOf(file: string): { kind: string; size: string | null; name: string } | null {
  const m = /^src\/assets\/(.+)\/([^/]+)\.(png|jpe?g|webp)$/i.exec(file);
  if (!m) return null;
  const parts = m[1].split("/");
  parts[0] = parts[0].replace(/-(half|quarter)$/, "");
  const sizeAt = parts.findIndex(p => p === "Big" || p === "Small");
  const size = sizeAt >= 0 ? parts.splice(sizeAt, 1)[0] : null;
  const kindParts = parts.slice(0, sizeAt >= 0 ? Math.max(sizeAt, 1) + 1 : 1);
  const sub = parts.slice(kindParts.length);
  return { kind: kindParts.join("/"), size, name: sub[0] ?? m[2] };
}

(() => {
  const month = process.argv[2];
  if (!/^\d{4}-\d{2}$/.test(month ?? "")) throw new Error("usage: labReportDigest.ts <YYYY-MM>");
  const [y, m] = month.split("-").map(Number);
  const start = `${month}-01`;
  const end = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const range = [`--since=${start}T00:00:00`, `--until=${end}T00:00:00`];

  const commits = git("log", ...range, "--reverse", "--date=short", "--format=%ad\t%s").trim().split("\n").filter(Boolean)
    .map(l => { const [date, ...s] = l.split("\t"); return { date, subject: s.join("\t") }; });
  const from = versionAt(start), to = versionAt(end);

  const added = [...new Set(git("log", ...range, "--diff-filter=A", "--name-only", "--format=", "--", "src/assets").split("\n").filter(Boolean))];
  const art = new Map<string, { sizes: Set<string>; names: Map<string, Set<string>> }>();
  for (const f of added) {
    const a = artOf(f);
    if (!a) continue;
    const k = art.get(a.kind) ?? { sizes: new Set(), names: new Map() };
    art.set(a.kind, k);
    if (a.size) k.sizes.add(a.size);
    const files = k.names.get(a.name) ?? new Set();
    files.add(path.basename(f).replace(/-(half|quarter)\b/, ""));
    k.names.set(a.name, files);
  }

  const notes = [...new Set(git("log", ...range, "--name-only", "--format=").split("\n")
    .filter(f => /\.md$/i.test(f) && /(release|checklist|notes|whatsnew|store-listing)/i.test(f)))].sort();

  const label = monthLabel(month);
  const out = [
    `# Lab Report digest: ${label}`,
    "",
    `From the habitBeast repo (${commits.length} commits). Raw material: check every claim against the app before it goes in an issue.`,
    "",
    "## Versions",
    "",
    from === to ? `- ${to ?? "unknown"} all month` : `- ${from ?? "?"} → ${to ?? "?"}`,
    "",
    "## Commits",
    "",
    ...(commits.length ? commits.map(c => `- ${c.date}: ${c.subject}`) : ["- (none)"]),
    "",
    "## New art",
    "",
    ...(art.size
      ? [...art.entries()].sort((a, b) => b[1].names.size - a[1].names.size).map(([kind, { sizes, names }]) => {
          const list = [...names.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
            .map(([name, files]) => (files.size > 1 ? `${name} ×${files.size}` : name));
          const sz = sizes.size ? ` (${[...sizes].sort().join(" + ")})` : "";
          return `- \`${kind}\`${sz}: ${list.slice(0, 10).join(", ")}${list.length > 10 ? `, … ${list.length - 10} more` : ""}`;
        })
      : ["- (no new images)"]),
    "",
    "## Release notes and checklists touched",
    "",
    ...(notes.length ? notes.map(f => `- \`${f}\``) : ["- (none)"]),
    "",
    "## To start the issue",
    "",
    "Add the month to `LabReport/timeline.json`:",
    "",
    "```json",
    JSON.stringify({ date: start, app: "HabitBeast", version: to ?? "", title: "A FEW WORDS", line: "What she says. Terse.", post: "One plain sentence for Medium.", image: "app:store-assets/…" }, null, 2),
    "```",
    "",
    `Then copy the last issue to \`LabReport/issues/${month}.json\`, set \`"month": "${month}"\`, \`release\`, \`number\` and \`"range": "month"\`, and rewrite its sections.`,
    "",
  ].join("\n");

  const dir = path.join(LAB_REPORT_DIR, "digests");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${month}.md`);
  fs.writeFileSync(file, out);
  console.log(`📝 ${file}: ${commits.length} commits, ${from ?? "?"} → ${to ?? "?"}, ${art.size} art folders, ${notes.length} notes`);
})();
