// R-6 corroboration — PageSpeed Insights API, 5 calls per
// strategy (desktop + mobile) against the same live target,
// median of the successful calls reported alongside the
// GitHub Actions sweep. CORROBORATION ONLY: this script never
// fails the workflow (exit 0 in all paths) and its figures
// never substitute for the sweep's.
//
// API key: OPTIONAL, never required. If the repo secret
// PSI_API_KEY is set (a free Google Cloud API key, no billing
// needed) it is used. Without a key the anonymous shared daily
// quota applies — dry-checked 2026-11-27 from the build lane
// and found EXHAUSTED (HTTP 429, RESOURCE_EXHAUSTED for the
// anonymous consumer), so a keyless run may record zero
// successful calls. That outcome is reported plainly in the
// summary, not hidden and not treated as a sweep failure.
//
// Inputs (env): TARGET_URL, PSI_API_KEY (optional),
//               PSI_CALLS (default 5)
// Output: ./psi/psi-{strategy}-{i}.json (raw responses),
//         ./psi/psi-summary.json (per-strategy medians + n)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'psi');
fs.mkdirSync(OUT, { recursive: true });
const SUMMARY = process.env.GITHUB_STEP_SUMMARY || path.join(HERE, 'summary.md');

const TARGET = process.env.TARGET_URL || 'https://bigdog-editor-prototype.pages.dev/dev/';
const CALLS = Math.max(1, parseInt(process.env.PSI_CALLS || '5', 10));
const KEY = process.env.PSI_API_KEY || '';
const CATS = ['performance', 'accessibility', 'best-practices', 'seo'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const results = {};
for (const strategy of ['desktop', 'mobile']) {
  const scores = [];
  const notes = [];
  for (let i = 1; i <= CALLS; i++) {
    const u = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    u.searchParams.set('url', TARGET);
    u.searchParams.set('strategy', strategy);
    for (const c of CATS) u.searchParams.append('category', c);
    if (KEY) u.searchParams.set('key', KEY);
    try {
      const res = await fetch(u);
      const body = await res.json();
      fs.writeFileSync(path.join(OUT, `psi-${strategy}-${i}.json`), JSON.stringify(body, null, 2));
      if (res.ok && body.lighthouseResult) {
        const c = body.lighthouseResult.categories;
        const row = Object.fromEntries(CATS.map((k) => [k, Math.round(c[k].score * 100)]));
        scores.push(row);
        console.log(`psi ${strategy} ${i}: ${JSON.stringify(row)}`);
      } else {
        const msg = body && body.error ? `${res.status} ${body.error.status || ''} ${body.error.message || ''}`.trim() : `HTTP ${res.status}`;
        notes.push(`call ${i}: ${msg}`);
        console.log(`psi ${strategy} ${i}: FAILED ${msg}`);
      }
    } catch (err) {
      notes.push(`call ${i}: ${err.message}`);
      console.log(`psi ${strategy} ${i}: FAILED ${err.message}`);
    }
    if (i < CALLS) await sleep(2000);
  }
  const med = scores.length
    ? Object.fromEntries(CATS.map((k) => [k, median(scores.map((s) => s[k]))]))
    : null;
  results[strategy] = { n: scores.length, calls: CALLS, scores, medians: med, notes };
}

fs.writeFileSync(path.join(OUT, 'psi-summary.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  target: TARGET,
  keyUsed: Boolean(KEY),
  results,
}, null, 2));

const lines = [];
lines.push('## R-6 corroboration — PageSpeed Insights (medians of successful calls)');
lines.push('');
lines.push('| Strategy | n | Perf | A11y | Best Practices | SEO |');
lines.push('|---|---|---|---|---|---|');
for (const strategy of ['desktop', 'mobile']) {
  const r = results[strategy];
  if (r.medians) {
    lines.push(`| ${strategy} | ${r.n}/${r.calls} | ${r.medians.performance} | ${r.medians.accessibility} | ${r.medians['best-practices']} | ${r.medians.seo} |`);
  } else {
    lines.push(`| ${strategy} | 0/${r.calls} | — | — | — | — |`);
  }
}
lines.push('');
lines.push(KEY
  ? 'PSI ran with the optional PSI_API_KEY secret.'
  : 'PSI ran KEYLESS against the anonymous shared daily quota; zero successful calls usually means that quota is exhausted (dry-checked exhausted 2026-11-27). Set the optional PSI_API_KEY secret (free Google Cloud key) for a reliable corroboration.');
for (const strategy of ['desktop', 'mobile']) {
  for (const n of results[strategy].notes) lines.push(`- psi ${strategy}: ${n}`);
}
lines.push('');
fs.appendFileSync(SUMMARY, lines.join('\n'));
console.log('PSI_DONE');
process.exit(0);
