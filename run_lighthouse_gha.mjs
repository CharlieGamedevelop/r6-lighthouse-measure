// R-6 dedicated-runner sweep — GitHub Actions variant of the
// Phase 3 / R5 / R6 sweep script (run_lighthouse_r6.mjs).
//
// Method carried over VERBATIM from the prior sweeps so the
// figures are same-instrument against them: Lighthouse 13.6.0,
// simulated throttling, the identical DESKTOP / MOBILE config
// objects (the stock desktop preset and the stock default
// mobile emulation, spelled out in full — see the 2026-11-24
// record), sequential runs, every run executed exactly once,
// NO retry-until-green and no hidden re-rolls, shell loaded
// with the engine NOT loaded (Lighthouse never clicks the
// gate button — same posture as every prior sweep).
//
// The ONLY deliberate differences from the local script are
// measurement plumbing that exists solely because of this
// estate's local VM egress and does not apply on a GitHub
// runner: no local CONNECT relay, no --proxy-server flag, no
// --ignore-certificate-errors. A GitHub-hosted runner reaches
// the target directly over a normal network path with valid
// TLS — which is precisely the property R-6 has owed since
// KL-2 (see R6_RERUN_RECORD_2026-11-24.md, verdict section).
//
// Inputs (env):
//   TARGET_URL     default https://bigdog-editor-prototype.pages.dev/dev/
//   RUNS_PER_FORM  default 5
// Output: ./lhr/dev-{desktop,mobile}-{1..N}.json + .html
// Exit code: 0 if at least one run per form factor produced a
// report; 1 otherwise. Per-run failures are logged, never
// silently retried.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const lighthouse = require('lighthouse/core/index.js').default;
const { launch } = require('chrome-launcher');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'lhr');
fs.mkdirSync(OUT, { recursive: true });

const TARGET_URL = process.env.TARGET_URL || 'https://bigdog-editor-prototype.pages.dev/dev/';
const RUNS = Math.max(1, parseInt(process.env.RUNS_PER_FORM || '5', 10));

const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];
const DESKTOP = {
  extends: 'lighthouse:default',
  settings: {
    onlyCategories: CATEGORIES,
    formFactor: 'desktop',
    throttlingMethod: 'simulate',
    throttling: { rttMs: 40, throughputKbps: 10240, requestLatencyMs: 0,
                  downloadThroughputKbps: 0, uploadThroughputKbps: 0,
                  cpuSlowdownMultiplier: 1 },
    screenEmulation: { mobile: false, width: 1350, height: 940,
                       deviceScaleFactor: 1, disabled: false },
    emulatedUserAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
  },
};
const MOBILE = {
  extends: 'lighthouse:default',
  settings: {
    onlyCategories: CATEGORIES,
    formFactor: 'mobile',
    throttlingMethod: 'simulate',
    throttling: { rttMs: 150, throughputKbps: 1638.4, requestLatencyMs: 562.5,
                  downloadThroughputKbps: 1474.56, uploadThroughputKbps: 675,
                  cpuSlowdownMultiplier: 4 },
    screenEmulation: { mobile: true, width: 412, height: 823,
                       deviceScaleFactor: 1.75, disabled: false },
    emulatedUserAgent: 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36',
  },
};

console.log(`target=${TARGET_URL} runs_per_form=${RUNS}`);
const succeeded = { desktop: 0, mobile: 0 };
for (const [form, config] of [['desktop', DESKTOP], ['mobile', MOBILE]]) {
  for (let i = 1; i <= RUNS; i++) {
    const outJson = path.join(OUT, `dev-${form}-${i}.json`);
    const outHtml = path.join(OUT, `dev-${form}-${i}.html`);
    // Chrome is the GitHub runner's preinstalled Google Chrome,
    // discovered by chrome-launcher from PATH. No proxy flags,
    // no certificate bypass — direct egress, valid TLS.
    const chrome = await launch({
      chromeFlags: ['--no-sandbox', '--headless', '--disable-dev-shm-usage'],
    });
    try {
      const result = await lighthouse(TARGET_URL, {
        port: chrome.port, output: ['json', 'html'], logLevel: 'error',
      }, config);
      fs.writeFileSync(outJson, JSON.stringify(result.lhr));
      fs.writeFileSync(outHtml, result.report[1]);
      if (result.lhr.runtimeError) {
        console.log(`RUNTIME-ERROR dev ${form} ${i}: ${result.lhr.runtimeError.code} ${result.lhr.runtimeError.message}`);
        continue;
      }
      succeeded[form]++;
      const c = result.lhr.categories;
      const a = result.lhr.audits;
      console.log(`done dev ${form} ${i}: perf=${c.performance.score} a11y=${c.accessibility.score} bp=${c['best-practices'].score} seo=${c.seo.score} lcp=${Math.round(a['largest-contentful-paint'].numericValue)} cls=${a['cumulative-layout-shift'].numericValue} tbt=${Math.round(a['total-blocking-time'].numericValue)}`);
    } catch (err) {
      console.log(`RUN-FAILED dev ${form} ${i}: ${err && err.message ? err.message : err}`);
    } finally {
      await chrome.kill();
    }
  }
}
console.log(`succeeded desktop=${succeeded.desktop}/${RUNS} mobile=${succeeded.mobile}/${RUNS}`);
console.log('ALL_DONE');
if (succeeded.desktop === 0 || succeeded.mobile === 0) process.exit(1);
