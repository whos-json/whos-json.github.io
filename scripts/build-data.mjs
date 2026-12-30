// Saves every GitHub API answer the site needs into data.json, keyed exactly as index.html's get() asks for them.
// Run by .github/workflows/data.yml; locally: node scripts/build-data.mjs  (MAX_REPOS=3 to stay under the anonymous limit)
import { writeFileSync } from "node:fs";

const USER = process.env.GH_USER || "whos-json";
const API = "https://api.github.com";
const HTML = "application/vnd.github.html+json";
const headers = { "User-Agent": "portfolio-data", ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) };

const out = {};
async function save(url, accept = "") {
  const r = await fetch(url, { headers: { ...headers, Accept: accept || "application/vnd.github+json" } });
  if (r.status === 404 || r.status === 409) return (out[accept + url] = false), null; // missing README / empty repo
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const body = await r.text();
  out[accept + url] = body;
  return body;
}

await save(`${API}/users/${USER}`);
await save(`${API}/users/${USER}/events/public?per_page=30`); // recent activity on the GitHub page
const REPOS_URL = `${API}/users/${USER}/repos?per_page=100&sort=pushed`;
const repos = JSON.parse(await save(REPOS_URL));
for (const { name } of repos.slice(0, +process.env.MAX_REPOS || Infinity)) {
  const base = `${API}/repos/${USER}/`;
  // One repo failing (rate limit, DMCA block, 5xx) skips that repo instead of stopping the whole refresh
  await Promise.all([
    save(base + name + "/languages"),
    save(base + name + "/commits?per_page=6"),
    save(base + name + "/readme", HTML),
    save(base + name + "/contents"),
  ]).catch(e => console.warn(`skipped ${name}: ${e.message}`));
}
// A repo with no description on GitHub borrows the first sentence of its README
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };
for (const r of repos.filter(r => !r.description)) {
  const paras = [...String(out[`${HTML}${API}/repos/${USER}/${r.name}/readme`] || "").matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)]
    .map(([, p]) => p.replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENT[e]).replace(/\s+/g, " ").trim());
  const first = paras.find(p => p.length > 30)?.match(/^.*?[.!?](?=\s|$)|^.*/)[0]; // short ones are badges and links
  if (first) r.description = first.length > 200 ? first.slice(0, 200).replace(/\s+\S*$/, "") + "…" : first;
}
out[REPOS_URL] = JSON.stringify(repos);
// First real README picture per repo, so home-page thumbnails don't need the heavy READMEs file
out.readmeImages = {};
for (const { name, default_branch } of repos) {
  for (const [, src] of String(out[`${HTML}${API}/repos/${USER}/${name}/readme`] || "").matchAll(/<img[^>]+src="([^"]+)"/g))
    if (!/shields\.io|badge|\.svg/i.test(src)) {
      out.readmeImages[name] = new URL(src.replace(/&amp;/g, "&"), `https://raw.githubusercontent.com/${USER}/${name}/${default_branch}/`).href;
      break;
    }
}
// Commit totals: ask for one commit per page; the "last" page number in the Link header is the total
// Forks are left out: their history is upstream's, and would skew Featured and the "since" year
out.commitCounts = {};
for (const { name } of repos.slice(0, +process.env.MAX_REPOS || Infinity).filter(r => !r.fork)) {
  const r = await fetch(`${API}/repos/${USER}/${name}/commits?per_page=1`, { headers: { ...headers, Accept: "application/vnd.github+json" } });
  if (!r.ok) { out.commitCounts[name] = 0; continue; } // 409 = empty repo
  const last = (r.headers.get("link") || "").match(/[?&]page=(\d+)>; rel="last"/);
  const total = last ? +last[1] : (await r.json()).length;
  out.commitCounts[name] = total;
  // The commit on the last page is the repo's oldest; keep the earliest across all repos
  const oldest = await fetch(`${API}/repos/${USER}/${name}/commits?per_page=1&page=${total}`, { headers: { ...headers, Accept: "application/vnd.github+json" } })
    .then(x => x.ok ? x.json() : []).catch(() => []);
  const when = oldest[0]?.commit?.author?.date;
  if (when && (!out.firstCommit || when < out.firstCommit)) out.firstCommit = when;
}
// Contributions in the last year, the same total the profile page shows (includes private work if the profile shares it)
if (process.env.GITHUB_TOKEN) {
  const g = await fetch(`${API}/graphql`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ query: `{ user(login: "${USER}") { contributionsCollection { contributionCalendar { totalContributions
      weeks { contributionDays { date contributionCount } } } } } }` }) })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  const cal = g?.data?.user?.contributionsCollection?.contributionCalendar;
  if (Number.isFinite(cal?.totalContributions)) out.contributions = cal.totalContributions;
  // The profile's green-squares calendar: first day, then each week's daily counts (Sunday first)
  if (cal?.weeks?.length) out.calendar = { start: cal.weeks[0].contributionDays[0].date,
    weeks: cal.weeks.map(w => w.contributionDays.map(d => d.contributionCount)) };
}
out.savedAt = new Date().toISOString();
// Project-page-only answers (READMEs, file lists, recent commits) go in a second file, so the home page stays light
const heavy = k => /\/(readme|contents|commits\?per_page=6)$/.test(k);
const light = {}, repoData = {};
for (const [k, v] of Object.entries(out)) (heavy(k) ? repoData : light)[k] = v;
writeFileSync("data.json", JSON.stringify(light));
writeFileSync("data-repos.json", JSON.stringify(repoData));
console.log(`data.json: ${Object.keys(out).length - 1} responses for ${repos.length} repos`);
