// Screenshots each project's live demo into previews/<name>.jpg and lists them in previews.json.
// Only re-shoots a project with no screenshot yet or one pushed in the last 2 hours,
// so the hourly job doesn't commit fresh-but-identical images every run.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";

const USER = process.env.GH_USER || "whos-json";
const data = JSON.parse(readFileSync("data.json", "utf8"));
const repos = JSON.parse(data[`https://api.github.com/users/${USER}/repos?per_page=100&sort=pushed`]);
const file = name => `previews/${name.replace(/[^\w.-]/g, "_")}.jpg`;
mkdirSync("previews", { recursive: true });

const browser = await chromium.launch();
// A project's demo: its homepage, else its GitHub Pages site (the portfolio itself excluded)
const demo = r => /^https?:\/\//.test(r.homepage || "") ? r.homepage
  : r.has_pages && r.name.toLowerCase() !== `${USER}.github.io`.toLowerCase() ? `https://${USER}.github.io/${r.name}/` : null;
for (const r of repos.filter(demo)) {
  const fresh = Date.now() - Date.parse(r.pushed_at) < 2 * 3600e3;
  if (existsSync(file(r.name)) && !fresh) continue;
  // A tab each: a failed demo's late error page would interrupt the next one's load
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(demo(r), { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForTimeout(1500); // let intro animations settle
    await page.screenshot({ path: file(r.name), type: "jpeg", quality: 70 });
    console.log("shot", r.name);
  } catch (e) {
    console.log("skip", r.name, e.message.split("\n")[0]); // one broken demo shouldn't fail the job
  }
}
await browser.close();

const map = {};
for (const r of repos) if (existsSync(file(r.name))) map[r.name] = file(r.name);
writeFileSync("previews.json", JSON.stringify(map));
console.log(`previews.json: ${Object.keys(map).length} previews`);
