// Writes p/<name>/index.html for every project: a tiny page carrying that project's link-preview tags
// (WhatsApp, LinkedIn, Slack and X don't run JavaScript, so the single-page site can't give them per-project cards).
// A visitor who opens one is sent straight on to the project page at /#/p/<name>.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";

const USER = process.env.GH_USER || "whos-json";
const SITE = `https://${USER}.github.io`;
const data = JSON.parse(readFileSync("data.json", "utf8"));
const repoData = existsSync("data-repos.json") ? JSON.parse(readFileSync("data-repos.json", "utf8")) : {};
const previews = existsSync("previews.json") ? JSON.parse(readFileSync("previews.json", "utf8")) : {};
const repos = JSON.parse(data[`https://api.github.com/users/${USER}/repos?per_page=100&sort=pushed`])
  .filter(r => !r.fork && r.name.toLowerCase() !== `${USER}.github.io`.toLowerCase());
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Same order as the site: demo screenshot, else the README's first real image, else the site's own card
function image(r) {
  if (previews[r.name]) return `${SITE}/${previews[r.name]}`;
  const html = repoData[`application/vnd.github.html+json${`https://api.github.com/repos/${USER}/${r.name}/readme`}`];
  for (const [, src] of String(html || "").matchAll(/<img[^>]+src="([^"]+)"/g))
    if (!/shields\.io|badge|\.svg/i.test(src))
      return new URL(src.replace(/&amp;/g, "&"), `https://raw.githubusercontent.com/${USER}/${r.name}/${r.default_branch}/`).href;
  return `${SITE}/assets/og.png`;
}

rmSync("p", { recursive: true, force: true }); // drop pages of renamed or deleted projects
for (const r of repos) {
  const url = `${SITE}/p/${encodeURIComponent(r.name)}/`, target = `/#/p/${encodeURIComponent(r.name)}`;
  const desc = r.description || `${r.language ? r.language + " project" : "A project"} by justin.`;
  mkdirSync(`p/${r.name}`, { recursive: true });
  writeFileSync(`p/${r.name}/index.html`, `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(r.name)} · justin</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(r.name)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image(r))}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<script>location.replace(${JSON.stringify(target)})</script>
</head><body><p><a href="${esc(target)}">Continue to ${esc(r.name)}</a></p></body></html>
`);
}
console.log(`share pages: ${repos.length}`);
