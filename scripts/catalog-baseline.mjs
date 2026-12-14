// Adds the current release catalog's fingerprints to src/styles/catalog-baseline.ts, so an unedited
// copy of this release can upgrade later. Run before each release:
//   node scripts/run.mjs scripts/catalog-baseline.mjs
import {readFileSync, writeFileSync} from 'node:fs';
import {globalStyleCatalog} from '../src/styles/global-style-catalog.ts';
import {
  catalogBaseline,
  catalogSupportBaseline,
  catalogSurfaceBaseline,
} from '../src/styles/catalog-baseline.ts';
import {
  fingerprint,
  supportFingerprint,
  surfaceFingerprint,
} from '../src/styles/catalog-upgrade.ts';

const file = new URL('../src/styles/catalog-baseline.ts', import.meta.url);
let added = 0;
const record = (baseline, hash) => {
  const next = structuredClone(baseline);
  for (const r of globalStyleCatalog) {
    const list = (next[r.keyId] ||= []);
    const value = hash(r);
    if (!list.includes(value)) {
      list.push(value);
      added++;
    }
  }
  return Object.fromEntries(
    Object.keys(next)
      .sort()
      .map((k) => [k, next[k]]),
  );
};
const sorted = record(catalogBaseline, fingerprint);
const surfaces = record(catalogSurfaceBaseline, surfaceFingerprint);
const support = record(catalogSupportBaseline, (r) => supportFingerprint(r.supportingLinks));
const source = readFileSync(file, 'utf8');
const start = source.indexOf('export const catalogBaseline');
const end = source.indexOf('export const catalogBaselineLinks');
const surfaceStart = source.indexOf('// Title, summary, Use when and tags');
writeFileSync(
  file,
  source.slice(0, start) +
    `export const catalogBaseline: Record<string, string[]> = ${JSON.stringify(sorted, null, 2)};\n\n` +
    source.slice(end, surfaceStart) +
    '// Title, summary, Use when and tags of every released version since this baseline began.\n' +
    `export const catalogSurfaceBaseline: Record<string, string[]> = ${JSON.stringify(surfaces, null, 2)};\n\n` +
    '// Supporting links of every released version since this baseline began (by style key).\n' +
    `export const catalogSupportBaseline: Record<string, string[]> = ${JSON.stringify(support, null, 2)};\n`,
);
console.log(`catalog-baseline: ${added} new fingerprints`);
