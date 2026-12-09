// Guards against the 8 Dec 2026 deploy failure: ECB answered 503 for 4 of 5 series, fetch-rates wrote a partial
// data/rates.json and exited 0, and build.mjs then died with "Cannot read properties of undefined (reading 'data')".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { assertRates, RATE_SERIES } from '../lib/rates.mjs';

const ROOT = new URL('..', import.meta.url);
const good = JSON.parse(fs.readFileSync(new URL('../data/rates.json', import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wm-rates-'));

test('assertRates accepts the committed rates and names every missing or empty series', () => {
  assert.doesNotThrow(() => assertRates(good));
  const partial = { ...good, series: { F: good.series.F } };
  assert.throws(() => assertRates(partial), /rate series: I, O, P, A\./);
  const empty = { ...good, series: { ...good.series, P: { ...good.series.P, data: [{ month: '2026-10', rate: null }] } } };
  assert.throws(() => assertRates(empty), /rate series: P\./);
  assert.throws(() => assertRates({}), new RegExp(RATE_SERIES.join(', ')));
});

test('build.mjs fails with a clear message, not a TypeError, when a rate series is missing', () => {
  const f = path.join(tmp, 'partial-rates.json');
  fs.writeFileSync(f, JSON.stringify({ ...good, series: { F: good.series.F } }));
  assert.throws(
    () => execFileSync(process.execPath, ['build.mjs'], { cwd: ROOT, env: { ...process.env, OUT: path.join(tmp, 'site'), RATES_FILE: f }, stdio: 'pipe' }),
    e => /missing or has no observations for rate series: I, O, P, A/.test(String(e.stderr)) && !/TypeError/.test(String(e.stderr)));
});

function ecb(failing) {
  const srv = http.createServer((req, res) => {
    const k = req.url.match(/A2C\.(\w)\.R/)[1];
    if (failing.has(k)) { res.statusCode = 503; return res.end('busy'); }
    const row = m => 'x,"Bank interest rates - ' + k + '",' + m + ',3.5';
    res.end(['KEY,TITLE,TIME_PERIOD,OBS_VALUE', row('2026-09'), row('2026-10')].join('\n') + '\n');
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}
const runFetch = (srv, out) => new Promise(resolve => execFile(process.execPath, ['scripts/fetch-rates.mjs'], {
  cwd: ROOT, env: { ...process.env, ECB_BASE: 'http://127.0.0.1:' + srv.address().port, RATES_OUT: out, ECB_ATTEMPTS: '2', ECB_RETRY_MS: '1' } },
  (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stderr })));

test('fetch-rates exits 1 and leaves the existing file untouched when any series keeps failing', async () => {
  const srv = await ecb(new Set(['I', 'P'])); const out = path.join(tmp, 'rates-keep.json'); fs.writeFileSync(out, 'COMMITTED');
  const r = await runFetch(srv, out); srv.close();
  assert.equal(r.code, 1);
  assert.match(r.stderr, /missing I, P/);
  assert.equal(fs.readFileSync(out, 'utf8'), 'COMMITTED');
});

test('fetch-rates writes all five series when the ECB answers', async () => {
  const srv = await ecb(new Set()); const out = path.join(tmp, 'rates-new.json');
  const r = await runFetch(srv, out); srv.close();
  assert.equal(r.code, 0);
  const d = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(Object.keys(d.series).sort(), [...RATE_SERIES].sort());
  assert.doesNotThrow(() => assertRates(d));
});
