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
const repos = JSON.parse(await save(`${API}/users/${USER}/repos?per_page=100&sort=pushed`)).filter(r => !r.fork);
for (const { name } of repos.slice(0, +process.env.MAX_REPOS || Infinity)) {
  const base = `${API}/repos/${USER}/`;
  await Promise.all([
    save(base + name + "/languages"),
    save(base + name + "/commits?per_page=6"),
    save(base + name + "/readme", HTML),
    save(base + name + "/contents"),
  ]);
}
// Commit totals: ask for one commit per page; the "last" page number in the Link header is the total
out.commitCounts = {};
for (const { name } of repos.slice(0, +process.env.MAX_REPOS || Infinity)) {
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
    body: JSON.stringify({ query: `{ user(login: "${USER}") { contributionsCollection { contributionCalendar { totalContributions } } } }` }) })
    .then(r => r.ok ? r.json() : null).catch(() => null);
  const total = g?.data?.user?.contributionsCollection?.contributionCalendar?.totalContributions;
  if (Number.isFinite(total)) out.contributions = total;
}
out.savedAt = new Date().toISOString();
writeFileSync("data.json", JSON.stringify(out));
console.log(`data.json: ${Object.keys(out).length - 1} responses for ${repos.length} repos`);
