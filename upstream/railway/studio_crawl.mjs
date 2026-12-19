#!/usr/bin/env node
// Crawl every Studio page reachable from the sidebar/sub-navigation of a deploy; record failed
// API calls (>=400, excluding the basic-auth 401 challenge) and screenshot each page.
//   npm i --prefix /tmp/crawl playwright-core   # once; uses the system Chromium
//   NODE_PATH=/tmp/crawl/node_modules node studio_crawl.mjs <envoy url> <dashboard user> <password> <outdir>
// Review: <outdir>/report.json, then contact sheets, e.g.
//   montage -label '%f' <outdir>/*.png -tile 3x4 -geometry 640x400+6+18 sheet.png
// 503s on static JS chunks are transient; reload those pages before calling them broken.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright-core");

const [base, user, pass, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ httpCredentials: { username: user, password: pass }, viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
const log = {};
let current = null;
page.on("response", (r) => {
  if (current && r.status() >= 400 && r.status() !== 401 && r.url().startsWith(base)) log[current].failed.push(`${r.status()} ${r.request().method()} ${r.url().replace(base, "")}`);
});

const seen = new Set(), queue = ["/project/default"];
while (queue.length && seen.size < 150) {
  const path = queue.shift();
  if (seen.has(path)) continue;
  seen.add(path);
  current = path;
  log[path] = { failed: [] };
  try {
    await page.goto(base + path, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(2500);
  } catch (e) {
    log[path].failed.push(`NAVIGATION ${e.message.split("\n")[0]}`);
  }
  await page.screenshot({ path: `${out}/${path.replace(/[^a-z0-9]+/gi, "_")}.png` }).catch(() => {});
  const links = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href"))).catch(() => []);
  for (const l of new Set(links.filter((h) => h?.startsWith("/project/default")).map((h) => h.split(/[?#]/)[0]))) {
    if (!seen.has(l) && l.split("/").length <= Math.max(path.split("/").length + 1, 5)) queue.push(l);
  }
  console.log(`${log[path].failed.length ? "WARN" : "ok  "} ${path}`);
}
writeFileSync(`${out}/report.json`, JSON.stringify(log, null, 2));
await browser.close();
