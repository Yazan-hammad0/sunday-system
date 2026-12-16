#!/usr/bin/env node
/* Fast checks with no dependencies. Run: node tools/check.js
   1. No em or en dashes and no middle dots in the app's text or docs.
   2. Every plan file parses and follows docs/PLAN-FORMAT.md.
   3. Every file the service worker caches exists, every js/ file is cached, loaded by index.html and covered by release.py.
   4. js/config.js never holds a secret key. */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const exists = (f) => fs.existsSync(path.join(root, f));
let bad = 0;
const fail = (m) => { console.log("FAIL  " + m); bad++; };

const jsFiles = fs.readdirSync(path.join(root, "js")).filter((f) => f.endsWith(".js"));
const planFiles = fs.readdirSync(path.join(root, "plans")).filter((f) => f.endsWith(".json"));

/* 1. dashes and dots */
const textFiles = ["index.html", "css/app.css", "manifest.webmanifest", "README.md", "CLAUDE.md", "docs/BACKEND.md", "docs/PLAN-FORMAT.md"]
  .concat(jsFiles.map((f) => "js/" + f), planFiles.map((f) => "plans/" + f));
for (const f of textFiles) {
  if (!exists(f)) continue;
  const s = read(f);
  if (/[—–]/.test(s)) fail(`em or en dash in ${f}`);
  if (/·/.test(s)) fail(`middle dot in ${f}`);
}

/* 2. plans */
const date = /^\d{4}-\d{2}-\d{2}$/;
for (const f of planFiles) {
  let p;
  try { p = JSON.parse(read("plans/" + f)); } catch (e) { fail(`plans/${f} is not valid JSON: ${e.message}`); continue; }
  const week = f.replace(/\.json$/, "");
  if (!/^\d{4}-W\d{2}$/.test(week)) fail(`plans/${f}: name must be like 2026-W52.json`);
  if (p.week !== week) fail(`plans/${f}: "week" says ${p.week}`);
  if (!Array.isArray(p.dinners) || !p.dinners.length) { fail(`plans/${f}: no dinners`); continue; }
  const seen = new Set();
  for (const d of p.dinners) {
    const where = `plans/${f} ${d.date}`;
    if (!date.test(d.date || "")) fail(`${where}: date must be YYYY-MM-DD`);
    if (seen.has(d.date)) fail(`${where}: two dinners on one date`);
    seen.add(d.date);
    if (!d.name) fail(`${where}: no name`);
    if (d.source && !/^https:\/\//.test(d.source)) fail(`${where}: source must be https`);
    if (!Array.isArray(d.ingredients)) fail(`${where}: ingredients must be a list`);
    for (const x of d.ingredients || []) {
      if (!x.item) fail(`${where}: ingredient without item`);
      if (typeof x.have !== "boolean") fail(`${where}: ${x.item} needs "have": true or false`);
    }
    if (!Array.isArray(d.steps) || !d.steps.length) fail(`${where}: no steps`);
    for (const s of d.steps || []) {
      if (!s.text) fail(`${where}: step without text`);
      if (!(Number(s.minutes) > 0)) fail(`${where}: "${s.text}" needs minutes above 0`);
    }
  }
}

/* 3. service worker, index.html and release lists */
const sw = read("sw.js"), rel = read("release.py"), html = read("index.html");
for (const m of sw.matchAll(/"\.\/([^"]+)"/g)) if (m[1] && !exists(m[1])) fail(`sw.js caches ./${m[1]} but the file does not exist`);
for (const f of jsFiles) {
  if (!sw.includes(`"./js/${f}"`)) fail(`js/${f} is not in the sw.js cache list`);
  if (!html.includes(`src="js/${f}"`)) fail(`js/${f} is not loaded by index.html`);
  if (f !== "shell.js" && !rel.includes(`"js/${f}"`)) fail(`js/${f} is not in the release.py files list`);
}

/* 4. secrets */
const cfg = read("js/config.js");
if (/service_role|sb_secret_/.test(cfg.replace(/\/\*[\s\S]*?\*\//g, ""))) fail("js/config.js holds a secret key. Only the public anon or publishable key goes there.");

if (bad) { console.log(`\n${bad} problem(s)`); process.exit(1); }
console.log("check ok");
