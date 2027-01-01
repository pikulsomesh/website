// Stores a Google Scholar reading of Somesh's profile and updates the numbers
// on the research page to the higher of Scholar and OpenAlex
// (tools/lib/citations.mjs). No dependencies; Node 22+.
//
//   node tools/apply_scholar.mjs scholar.json   # JSON saved from Chrome
//   node tools/apply_scholar.mjs profile.html   # or the profile page's HTML
//   add --dry to print what would change without writing
//
// The Monday site refresh reads the profile in Chrome on Somesh's Mac mini
// (scholar.google.com/citations?user=xIx9ENcAAAAJ&hl=en&pagesize=100) and
// saves {"citations":N,"hIndex":N,"i10":N,"rows":[[cites, year, "title"], ...]}
// taken from the page (td.gsc_rsb_std cells 0, 2, 4; one row per tr.gsc_a_tr).
// Prints a JSON report on the last line of stdout.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseScholar, applyScholar, stampSite, LISTS } from './lib/citations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'assets/data');
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const file = args.find((a) => a !== '--dry');
if (!file) { console.error('usage: node tools/apply_scholar.mjs <scholar.json|profile.html> [--dry]'); process.exit(2); }
const today = new Date().toISOString().slice(0, 10);

const PUBS = path.join(DATA, 'publications.json');
const SITE = path.join(DATA, 'site.json');
const pubs = JSON.parse(fs.readFileSync(PUBS, 'utf8'));
const site = JSON.parse(fs.readFileSync(SITE, 'utf8'));

const before = { ...pubs.stats, bySource: undefined };
const shown = new Map(LISTS.flatMap((k) => (pubs[k] || []).map((p) => [p, p.cites ?? 0])));
const page = parseScholar(fs.readFileSync(file, 'utf8'));
const date = applyScholar(pubs, page, today);
const after = { ...pubs.stats, bySource: undefined };

const report = { source: 'Google Scholar', scholar: { citations: page.citations, hIndex: page.hIndex, i10: page.i10 }, statsChanged: false, citesChanged: [] };
if (['citations', 'hIndex', 'i10', 'source'].some((k) => String(before[k]) !== String(after[k]))) report.statsChanged = { from: before, to: after };
for (const [p, was] of shown) if ((p.cites ?? 0) !== was) report.citesChanged.push({ title: p.title, from: was, to: p.cites ?? 0 });

stampSite(site, date);
if (report.statsChanged || report.citesChanged.length) site.updated = today;
if (!DRY) {
  fs.writeFileSync(PUBS, `${JSON.stringify(pubs, null, 2)}\n`);
  fs.writeFileSync(SITE, `${JSON.stringify(site, null, 2)}\n`);
}
console.error(`Scholar: ${page.citations} citations, h-index ${page.hIndex}; site shows ${after.citations} (${after.source})`);
console.log(JSON.stringify(report));
