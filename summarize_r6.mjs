// R-6 sweep summarizer — reads ./lhr/dev-{form}-{i}.json,
// computes per-form-factor medians over the runs that produced
// a report (n is always stated; no run is dropped silently and
// none is re-rolled), writes ./medians.json, and appends a
// Markdown table to $GITHUB_STEP_SUMMARY (or ./summary.md when
// run outside GitHub Actions, for local dry-checks).
//
// Median definition: sort the run scores ascending; for an odd
// count take the middle value; for an even count take the mean
// of the two middle values. Scores are reported on the 0–100
// scale, as in every prior R-6 record.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LHR = path.join(HERE, 'lhr');
const SUMMARY = process.env.GITHUB_STEP_SUMMARY || path.join(HERE, 'summary.md');

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const score100 = (v) => (v == null ? null : Math.round(v * 100));

const forms = {};
for (const form of ['desktop', 'mobile']) {
  const runs = [];
  if (fs.existsSync(LHR)) {
    for (const f of fs.readdirSync(LHR).sort()) {
      const match = f.match(new RegExp(`^dev-${form}-(\\d+)\\.json$`));
      if (!match) continue;
      const lhr = JSON.parse(fs.readFileSync(path.join(LHR, f), 'utf8'));
      if (lhr.runtimeError) {
        runs.push({ run: Number(match[1]), file: f, runtimeError: lhr.runtimeError.code || 'RUNTIME_ERROR' });
        continue;
      }
      const c = lhr.categories;
      const a = lhr.audits;
      runs.push({
        run: Number(match[1]),
        file: f,
        performance: score100(c.performance.score),
        accessibility: score100(c.accessibility.score),
        bestPractices: score100(c['best-practices'].score),
        seo: score100(c.seo.score),
        lcpMs: Math.round(a['largest-contentful-paint'].numericValue),
        cls: Math.round(a['cumulative-layout-shift'].numericValue * 10000) / 10000,
        tbtMs: Math.round(a['total-blocking-time'].numericValue),
      });
    }
  }
  runs.sort((x, y) => x.run - y.run);
  const ok = runs.filter((r) => !r.runtimeError);
  const med = (key) => (ok.length ? median(ok.map((r) => r[key])) : null);
  forms[form] = {
    n: ok.length,
    runs,
    medians: ok.length
      ? {
          performance: med('performance'),
          accessibility: med('accessibility'),
          bestPractices: med('bestPractices'),
          seo: med('seo'),
          lcpMs: med('lcpMs'),
          cls: med('cls'),
          tbtMs: med('tbtMs'),
        }
      : null,
  };
}

const out = {
  generatedAt: new Date().toISOString(),
  target: process.env.TARGET_URL || 'https://bigdog-editor-prototype.pages.dev/dev/',
  forms,
};
fs.writeFileSync(path.join(HERE, 'medians.json'), JSON.stringify(out, null, 2));

const lines = [];
lines.push('## R-6 Lighthouse — dedicated-runner sweep');
lines.push('');
lines.push(`Target: ${out.target}`);
lines.push('');
for (const form of ['desktop', 'mobile']) {
  const d = forms[form];
  lines.push(`### ${form} — n=${d.n} successful run(s)`);
  lines.push('');
  lines.push('| Run | Perf | A11y | Best Practices | SEO | LCP (ms) | CLS | TBT (ms) |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const r of d.runs) {
    if (r.runtimeError) {
      lines.push(`| ${r.run} | FAILED (${r.runtimeError}) | | | | | | |`);
    } else {
      lines.push(`| ${r.run} | ${r.performance} | ${r.accessibility} | ${r.bestPractices} | ${r.seo} | ${r.lcpMs} | ${r.cls} | ${r.tbtMs} |`);
    }
  }
  if (d.medians) {
    const m = d.medians;
    lines.push(`| **Median** | **${m.performance}** | **${m.accessibility}** | **${m.bestPractices}** | **${m.seo}** | **${m.lcpMs}** | **${m.cls}** | **${m.tbtMs}** |`);
  }
  lines.push('');
}
lines.push('Caveats that ride every figure: SEO is the deliberate staging `noindex`');
lines.push('posture (the `is-crawlable` audit) until production — by design, not a');
lines.push('defect. Figures are a live-delivery measure from the GitHub runner');
lines.push('network; compare live-to-live only, never against local loopback');
lines.push('medians. Full runner self-description is in the uploaded artifact');
lines.push('(runner-info.txt). Raw reports: lhr/ in the same artifact.');
lines.push('');
fs.appendFileSync(SUMMARY, lines.join('\n'));
console.log(JSON.stringify(forms, null, 2));
console.log(`summary appended to ${SUMMARY}`);
