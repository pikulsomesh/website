// Refreshes the research metrics in assets/data/publications.json from OpenAlex.
// No dependencies; Node 22+. Run weekly by .github/workflows/openalex.yml.
//
//   node tools/sync_openalex.mjs          # update publications.json and site.json
//   node tools/sync_openalex.mjs --dry    # print what would change, write nothing
//
// OpenAlex is the fallback source for citation numbers; Google Scholar is the
// main one. This stores OpenAlex's reading (total, h-index, i10-index and
// per-paper counts) and the site shows the higher of the two sources, so a
// lower OpenAlex number never replaces a higher Scholar one (see
// tools/lib/citations.mjs).
//
// Works OpenAlex credits to Somesh that the site does not list yet are added
// automatically (journal articles to papers, preprints to preprints, and so
// on). A work already on the site under another record (same DOI or title,
// including the talks list) is not added twice. List a DOI or title in
// tools/inbox/openalex-ignore.txt to keep a work off the site for good.
//
// Set OPENALEX_API_KEY to use a free OpenAlex key; without one the requests
// share the anonymous limit, which is enough for this but can run out.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setReading, recompute, stampSite } from './lib/citations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'assets/data');
const IGNORE = path.join(ROOT, 'tools/inbox/openalex-ignore.txt');
const AUTHOR = 'A5062779610'; // ORCID 0000-0001-9498-3834
const LISTS = ['papers', 'preprints', 'chapters', 'theses', 'other'];
const DRY = process.argv.includes('--dry');
const KEY = process.env.OPENALEX_API_KEY || '';
const today = new Date().toISOString().slice(0, 10);

const readJSON = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const writeJSON = (f, obj) => { if (!DRY) fs.writeFileSync(path.join(DATA, f), `${JSON.stringify(obj, null, 2)}\n`); };
const norm = (s) => (s || '').normalize('NFKD').toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Same test as sync_sources.mjs: equal, one a long prefix of the other, or 85% shared words.
function sameTitle(a, b) {
  const x = norm(a); const y = norm(b);
  if (!x || !y) return false;
  if (x === y || (Math.min(x.length, y.length) > 40 && (x.startsWith(y) || y.startsWith(x)))) return true;
  const A = new Set(x.split(' ')); const B = new Set(y.split(' '));
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / Math.max(A.size, B.size) >= 0.85;
}

// A comparable DOI from a doi.org or arxiv.org link, or null.
function doiOf(url) {
  if (!url) return null;
  const d = url.match(/doi\.org\/(10\.[^\s?#]+)/i);
  if (d) return decodeURIComponent(d[1]).toLowerCase();
  const a = url.match(/arxiv\.org\/abs\/([\w.]+?)(v\d+)?$/i);
  return a ? `10.48550/arxiv.${a[1].toLowerCase()}` : null;
}

async function api(pathAndQuery) {
  const url = new URL(`https://api.openalex.org/${pathAndQuery}`);
  if (KEY) url.searchParams.set('api_key', KEY);
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'someshmohapatra.in site refresh' } });
    if (res.ok) return res.json();
    if (attempt >= 3 || ![429, 500, 502, 503, 504].includes(res.status)) {
      throw new Error(`OpenAlex ${res.status} for /${pathAndQuery.split('?')[0]}: ${(await res.text()).slice(0, 200)}`);
    }
    await new Promise((r) => setTimeout(r, 5000 * attempt));
  }
}

console.error(KEY ? 'OpenAlex: using the API key from OPENALEX_API_KEY' : 'OpenAlex: no API key set; using the anonymous limit');
const author = await api(`authors/${AUTHOR}?select=id,display_name,cited_by_count,summary_stats,works_count`);
const works = [];
for (let cursor = '*'; cursor;) {
  const page = await api(`works?filter=author.id:${AUTHOR}&per_page=200&cursor=${encodeURIComponent(cursor)}&select=id,doi,title,publication_year,cited_by_count,type,primary_location`);
  works.push(...page.results);
  cursor = page.results.length ? page.meta.next_cursor : null;
}

const pubs = readJSON('publications.json');
const SITE = path.join(DATA, 'site.json');
const site = JSON.parse(fs.readFileSync(SITE, 'utf8'));

// Refuse a reply that looks broken rather than wipe counts off the site.
const prev = pubs.stats.bySource?.openalex?.citations ?? (pubs.stats.source === 'OpenAlex' ? Number(pubs.stats.citations) : 0);
if (works.length < 20 || !author.summary_stats || author.cited_by_count < prev * 0.8) {
  throw new Error(`OpenAlex reply looks incomplete (${works.length} works, ${author.cited_by_count} citations, site has ${prev}); nothing changed`);
}

const report = { source: 'OpenAlex', author: author.id, statsChanged: false, citesChanged: [], unmatchedOnSite: [], added: [] };

const reading = { citations: author.cited_by_count, hIndex: author.summary_stats.h_index, i10: author.summary_stats.i10_index, date: today };
const before = { ...pubs.stats, bySource: undefined };
const shownCites = new Map(); // listed item -> count shown before this run
const perPaper = new Map(); // listed item -> OpenAlex count

// Match each listed item to one OpenAlex record: DOI first, then title
// (highest count wins when a paper has several records, e.g. preprint copies).
const used = new Set();
for (const list of LISTS) {
  for (const p of pubs[list] || []) {
    const doi = doiOf(p.url);
    const hit = (doi && works.find((w) => w.doi && w.doi.toLowerCase().endsWith(doi)))
      || works.filter((w) => sameTitle(w.title, p.title)).sort((a, b) => b.cited_by_count - a.cited_by_count)[0];
    shownCites.set(p, p.cites ?? 0);
    if (!hit) {
      if (p.citesBy?.openalex) report.unmatchedOnSite.push({ title: p.title, droppedOpenAlexCount: p.citesBy.openalex });
      continue;
    }
    used.add(hit.id);
    if (hit.cited_by_count) perPaper.set(p, hit.cited_by_count);
  }
}

// Records OpenAlex credits to Somesh that the site does not list.
const ignored = fs.existsSync(IGNORE)
  ? fs.readFileSync(IGNORE, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  : [];
const isIgnored = (w) => ignored.some((i) => (/^10\./.test(i) ? (w.doi || '').toLowerCase().endsWith(i.toLowerCase()) : sameTitle(i, w.title)));
// Where a new work goes, by OpenAlex type; anything else lands in "other".
const PLACE = { article: ['papers'], preprint: ['preprints'], 'book-chapter': ['chapters'], dissertation: ['theses'] };
// Record types that are not publications to list on the site.
const SKIP_TYPES = new Set(['paratext', 'erratum', 'retraction', 'peer-review', 'supplementary-materials', 'editorial', 'letter', 'dataset', 'other', 'book-review', 'conference-abstract']);
const listedTitles = [...LISTS, 'conference'].flatMap((k) => (pubs[k] || []).map((p) => p.title));
const found = works.filter((w) => w.title && !used.has(w.id) && !isIgnored(w)
  && !SKIP_TYPES.has(w.type) && !listedTitles.some((t) => sameTitle(t, w.title)));
for (const w of found) {
  const [list, kind] = PLACE[w.type] || ['other', w.type.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())];
  const entry = {
    year: w.publication_year,
    venue: w.primary_location?.source?.display_name || '',
    title: w.title.replace(/<[^>]+>/g, '').trim(),
    url: w.doi || w.primary_location?.landing_page_url || w.id,
    ...(kind ? { kind } : {}),
    ...(w.cited_by_count ? { cites: w.cited_by_count } : {}),
  };
  pubs[list] = pubs[list] || [];
  // Newest first, like the rest of the file.
  const at = pubs[list].findIndex((p) => (p.year || 0) <= entry.year);
  pubs[list].splice(at < 0 ? pubs[list].length : at, 0, entry);
  listedTitles.push(entry.title);
  if (w.cited_by_count) perPaper.set(entry, w.cited_by_count);
  report.added.push({ list, title: entry.title, year: entry.year, venue: entry.venue, url: entry.url });
}

// Store this reading, then show the higher of OpenAlex and Scholar.
setReading(pubs, 'openalex', reading, perPaper);
const shownDate = recompute(pubs);
const stats = { ...pubs.stats, bySource: undefined };
if (['citations', 'hIndex', 'i10', 'source'].some((k) => String(before[k]) !== String(stats[k]))) {
  report.statsChanged = { from: before, to: stats };
}
for (const [p, was] of shownCites) {
  if ((p.cites ?? 0) !== was) report.citesChanged.push({ title: p.title, from: was, to: p.cites ?? 0 });
}
report.openalex = reading;

console.error(`OpenAlex: read ${works.length} works; ${author.cited_by_count} citations, h-index ${reading.hIndex}; site shows ${stats.citations} (${stats.source})`);
const changed = report.statsChanged || report.citesChanged.length || report.unmatchedOnSite.length || report.added.length;
pubs._comment = (pubs._comment || '').replace("'cites' = OpenAlex count, refreshed weekly by tools/sync_openalex.mjs", "'cites' = higher of Google Scholar and OpenAlex ('citesBy' keeps each source's count; see tools/lib/citations.mjs)");
writeJSON('publications.json', pubs);
stampSite(site, shownDate);
if (changed) site.updated = today;
if (!DRY) fs.writeFileSync(SITE, `${JSON.stringify(site, null, 2)}\n`);

console.log(JSON.stringify(report));
