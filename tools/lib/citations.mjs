// Citation numbers on the research page come from two sources, and the site
// always shows the higher one (Somesh's rule, Jan 2027):
//
//   - Google Scholar is the main source. It is read through Chrome on Somesh's
//     Mac mini by the Monday site refresh (tools/apply_scholar.mjs), or with
//     curl by tools/sync_sources.mjs when that gets through.
//   - OpenAlex is the fallback, read every Monday by a GitHub Action
//     (tools/sync_openalex.mjs).
//
// Each source keeps its own last reading in publications.json: the totals
// under stats.bySource.<source> and per-paper counts under citesBy.<source>.
// recompute() then sets the numbers the site shows (stats.citations, hIndex,
// i10 and each paper's cites) to the higher of the two, so a lower fallback
// reading never replaces a higher number already on the site. The source
// label names the source of the total; Scholar wins a tie.

export const SOURCES = { scholar: 'Google Scholar', openalex: 'OpenAlex' };
export const LISTS = ['papers', 'preprints', 'chapters', 'patents', 'theses', 'other'];

const norm = (s) => (s || '').normalize('NFKD').toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Same paper if the normalized titles match, one is a long prefix of the other
// (Scholar truncates long titles), or they share 85% of their words.
export function sameTitle(a, b) {
  const x = norm(a); const y = norm(b);
  if (!x || !y) return false;
  if (x === y || (Math.min(x.length, y.length) > 40 && (x.startsWith(y) || y.startsWith(x)))) return true;
  const A = new Set(x.split(' ')); const B = new Set(y.split(' '));
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / Math.max(A.size, B.size) >= 0.85;
}

const monthYear = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

// Stores one source's reading. perPaper maps each listed item (by object) to
// its count from that source; items the source does not have lose that count.
export function setReading(pubs, source, { citations, hIndex, i10, date }, perPaper) {
  if (!SOURCES[source]) throw new Error(`unknown citation source ${source}`);
  pubs.stats.bySource = pubs.stats.bySource || {};
  pubs.stats.bySource[source] = { citations: Number(citations), hIndex: Number(hIndex), i10: Number(i10), date };
  for (const list of LISTS) {
    for (const p of pubs[list] || []) {
      const n = perPaper.get(p);
      if (n) p.citesBy = { ...(p.citesBy || {}), [source]: n };
      else if (p.citesBy) delete p.citesBy[source];
      if (p.citesBy && !Object.keys(p.citesBy).length) delete p.citesBy;
    }
  }
}

// Sets the shown numbers to the higher of the stored readings. Returns the
// date of the reading the total came from (for site.json's "as of").
export function recompute(pubs) {
  const by = pubs.stats.bySource || {};
  const readings = Object.entries(by).sort(([a], [b]) => (a === 'scholar' ? -1 : b === 'scholar' ? 1 : 0));
  if (!readings.length) return null;
  const [winner, top] = readings.reduce((best, r) => (r[1].citations > best[1].citations ? r : best));
  const max = (k) => Math.max(...readings.map(([, r]) => r[k] || 0));
  pubs.stats.citations = String(top.citations);
  pubs.stats.hIndex = max('hIndex');
  pubs.stats.i10 = max('i10');
  pubs.stats.asOf = monthYear(top.date);
  pubs.stats.source = SOURCES[winner];
  // Keep the shown fields first in the file, then the readings.
  const { bySource, ...shown } = pubs.stats;
  pubs.stats = { ...shown, bySource };
  for (const list of LISTS) {
    for (const p of pubs[list] || []) {
      const n = Math.max(0, ...Object.values(p.citesBy || {}));
      if (n) p.cites = n; else delete p.cites;
    }
  }
  return top.date;
}

// Google Scholar profile: parses either the page's HTML or the compact JSON
// the Monday refresh saves from Chrome:
//   {"citations":766,"hIndex":13,"i10":13,"rows":[[cites, year, "title"], ...]}
export function parseScholar(text) {
  const t = text.trim();
  if (t.startsWith('{')) {
    const j = JSON.parse(t);
    const rows = (j.rows || []).map((r) => (Array.isArray(r) ? { cites: Number(r[0]) || 0, year: r[1] || null, title: r[2] } : r));
    return { citations: Number(j.citations), hIndex: Number(j.hIndex), i10: Number(j.i10), rows };
  }
  const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
  const strip = (s) => unescape(s.replace(/<[^>]+>/g, '')).trim();
  const std = [...t.matchAll(/<td class="gsc_rsb_std">(\d+)<\/td>/g)].map((m) => Number(m[1]));
  if (std.length < 6) return null;
  const rows = [...t.matchAll(/<tr class="gsc_a_tr">([\s\S]*?)<\/tr>/g)].map(([, r]) => {
    const title = strip((r.match(/class="gsc_a_at"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '');
    const grays = [...r.matchAll(/<div class="gs_gray">([\s\S]*?)<\/div>/g)].map((m) => strip(m[1]));
    const cites = Number(strip((r.match(/class="gsc_a_ac[^"]*"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || '')) || 0;
    const year = Number(strip((r.match(/class="gsc_a_h gsc_a_hc[^"]*"[^>]*>([\s\S]*?)<\/span>/) || [])[1] || '')) || null;
    const link = unescape((r.match(/href="(\/citations\?view_op=view_citation[^"]+)"/) || [])[1] || '');
    return { title, authors: grays[0] || '', venue: (grays[1] || '').replace(/,\s*\d{4}$/, ''), year, cites, link: link && `https://scholar.google.com${link}` };
  }).filter((r) => r.title);
  return { citations: std[0], hIndex: std[2], i10: std[4], rows };
}

// Stores a Scholar reading (from parseScholar) and recomputes. Refuses a
// reading that looks broken rather than wipe counts off the site.
export function applyScholar(pubs, page, date) {
  const prev = pubs.stats.bySource?.scholar?.citations || 0;
  if (!page || !page.citations || page.rows.length < 20 || page.citations < prev * 0.8) {
    throw new Error(`Scholar reading looks incomplete (${page?.rows?.length ?? 0} rows, ${page?.citations} citations, last reading ${prev}); nothing changed`);
  }
  const perPaper = new Map();
  for (const list of LISTS) {
    for (const p of pubs[list] || []) {
      const n = Math.max(0, ...page.rows.filter((r) => sameTitle(r.title, p.title)).map((r) => r.cites));
      if (n) perPaper.set(p, n);
    }
  }
  setReading(pubs, 'scholar', { ...page, date }, perPaper);
  return recompute(pubs);
}

// Sets site.json's citation date from recompute()'s result.
export function stampSite(site, date) {
  if (date) site.citations = date;
  delete site.scholar;
}
