// Tests for site/assets/js/lib/xray.js against the real Robinhood Chain (read-only).
// run: node tests/xray.test.mjs [--fresh] [--only=ltns,few,...]
// Immutable RPC answers (log windows, past getCode probes, headers, txs) are cached in tests/.cache/xray-memo.json, so a
// rerun only makes a handful of "latest" calls (head block, totalSupply, balances now). --fresh ignores that cache.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.join(HERE, '..', 'site', 'assets', 'js', 'lib', 'xray.js');
const CACHE_DIR = path.join(HERE, '.cache'), MEMO_FILE = path.join(CACHE_DIR, 'xray-memo.json');
const args = process.argv.slice(2), FRESH = args.includes('--fresh');
const ONLY = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

// count requests per host (proves the tests stay light on the public nodes)
const hits = {};
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => { const h = String(url).replace(/^https?:\/\//, '').split('/')[0]; hits[h] = (hits[h] || 0) + 1; return realFetch(url, init); };

(0, eval)(fs.readFileSync(LIB, 'utf8'));
const X = globalThis.XRAY;
assert.ok(X && typeof X.run === 'function', 'window.XRAY.run exists');

fs.mkdirSync(CACHE_DIR, { recursive: true });
let store = {};
if (!FRESH && fs.existsSync(MEMO_FILE)) { try { store = JSON.parse(fs.readFileSync(MEMO_FILE, 'utf8')); } catch (e) { store = {}; } }
let dirty = false;
const memo = { get: (k) => store[k], set: (k, v) => { store[k] = v; dirty = true; } };
const save = () => { if (dirty) { fs.writeFileSync(MEMO_FILE, JSON.stringify(store)); dirty = false; } };

const F = X.fmt;
const results = []; let failed = 0;
async function test(id, name, fn) {
  if (ONLY.length && !ONLY.includes(id)) return;
  const t = Date.now();
  try { await fn(); results.push(['ok', name, Date.now() - t]); console.log(`  ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); }
  catch (e) { failed++; results.push(['FAIL', name]); console.log(`  FAIL ${name}\n       ${e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e}`); }
  finally { save(); }
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: got ${a}, want ${b} ± ${tol}`);
const lines = [];
const opt = (extra = {}) => ({ memo, fresh: true, blockscout: false, onProgress: (p) => { lines.push(p.line); }, ...extra });
const show = (r) => {
  const g = r.migration;
  console.log(`       ${r.token.name} ($${r.token.symbol}) · created ${r.creation.iso} block ${r.creation.block} · creator ${r.creation.creator} via ${r.creation.via}`);
  console.log(`       launcher ${r.launcher ? r.launcher.address + ' (' + r.launcher.kind + ', ' + F.tokens(r.launcher.minted) + ')' : '–'} · scan ${r.scan.blocks} blocks / ${r.scan.windows} windows / ${r.scan.transfers} transfers / ${F.dur(r.scan.seconds)}${r.scan.partial ? ' PARTIAL' : ''}`);
  console.log(`       2 s: ${r.first2s.transfers} tx, ${r.first2s.wallets} addr (${r.first2s.buyers} end wallets), ${F.tokens(r.first2s.tokens)} = ${F.pct(r.first2s.pct)} · 60 s: ${r.first60s.wallets} addr, ${F.pct(r.first60s.pct)} · 1 h: ${r.firstHour.transfers} tx, ${r.firstHour.wallets} addr, ${F.pct(r.firstHour.pct)}, sells ${r.firstHour.sells}`);
  console.log(`       creator buy ${r.creatorBuy ? F.tokens(r.creatorBuy.tokens) + ' (' + F.pct(r.creatorBuy.pct) + ')' : '–'} · creator now ${r.creatorNow ? F.tokens(r.creatorNow.tokens) + ' (' + F.pct(r.creatorNow.pct) + ')' : '–'}`);
  console.log(`       migration ${g.found ? `pool ${g.pool} · first in +${g.firstIn.dt} s · before: ${g.before.transfers} tx / ${g.before.wallets} addr / ${F.tokens(g.before.tokens)}` + (g.liquidity ? ` · liquidity ${F.tokens(g.liquidity.tokens)} at +${F.dur(g.liquidity.dt)}` : '') + (g.handoff ? ` · handoff ${F.tokens(g.handoff.tokens)} → ${g.handoff.to}` : '') : 'none in scan'}`);
  console.log(`       holders (${r.holders.source}, ${r.holders.checked} checked): top10 ${F.pct(r.holders.top10Pct)} · top10 wallets ${F.pct(r.holders.top10WalletsPct)} · ${r.holders.top.slice(0, 3).map((h) => F.short(h.address) + ' ' + F.pct(h.pct) + (h.tag ? ' ' + h.tag : '')).join(' · ')}`);
  console.log(`       summary: ${r.summary}`);
};

console.log('xray.test · lib ' + path.relative(process.cwd(), LIB) + (FRESH ? ' · fresh' : ' · memo ' + Object.keys(store).length + ' keys'));
const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9';
let ltns = null;

await test('bad', 'bad address strings are refused before any request', async () => {
  const before = JSON.stringify(hits);
  for (const s of ['', 'hello', '0x123', '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf', '6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9', '0xZZ29b040f7d139c93d22f8d6e29b1528e3ca4bf9', null]) {
    await assert.rejects(X.run(s, opt()), (e) => e.code === 'BAD_ADDRESS' && /0x followed by 40/.test(e.message));
  }
  assert.equal(JSON.stringify(hits), before, 'no network calls for bad input');
  assert.equal(X.isAddress('  ' + LTNS + ' '), true);
});

await test('ltns', '$LTNS reproduces the 2 Dec reference numbers', async () => {
  const t = Date.now(); lines.length = 0;
  const r = await X.run(LTNS, opt());
  ltns = r; show(r);
  console.log(`       (${((Date.now() - t) / 1000).toFixed(1)} s, ${lines.length} progress lines, e.g. "${lines.find((l) => /^window/.test(l))}")`);
  assert.equal(r.token.symbol, 'LTNS');
  assert.equal(r.creation.block, 126773496, 'creation block');
  assert.equal(r.creation.iso, '2026-11-30 19:44:20 UTC', 'creation time');
  assert.equal(r.launcher.address, '0x4e15b98e7f48fc709b597431753640ae1f2dccd7', 'curve');
  near(r.launcher.minted, 1e9, 1, 'minted to curve');
  near(r.first2s.tokens / 1e6, 241, 1, 'first 2 s (M tokens)');
  assert.equal(r.migration.found, true, 'pool found');
  assert.equal(r.migration.pool, '0x8366a39cc670b4001a1121b8f6a443a643e40951', 'pool');
  assert.equal(r.migration.firstIn.dt, 187, 'first pool transfer at +187 s');
  assert.equal(r.migration.before.wallets, 34, 'unique receivers before pool');
  assert.equal(r.migration.before.transfers, 45, 'curve transfers before pool');
  near(r.migration.before.tokens / 1e6, 583, 1, 'tokens before pool (M)');
  assert.equal(r.creation.creator, '0xc06aceb6b9560f60d5ae671ee14f67dd010ddefc', 'creator');
  assert.ok(r.creatorBuy && r.creatorBuy.tokens > 23e6 && r.creatorBuy.tokens < 24e6, 'creator bought ~23.4M in the creation block');
  assert.equal(r.scan.windows, 20); assert.equal(r.scan.partial, false);
  assert.ok(r.timeline.length > 50 && r.timeline.every((e) => e.t >= 0 && e.t < 3600), 'timeline: first hour only');
  assert.ok(!r.timeline.some((e) => e.v > 2e8), 'migration moves are not in the timeline');
  assert.ok(r.holders.top.length === 10 && r.holders.source === 'chain');
  assert.ok(!/\b(scam|safe|rug|not financial advice)\b/i.test(r.summary), 'no verdict words');
  assert.ok(!/null|undefined|NaN|\de-\d/.test(r.summary), 'no null/undefined/NaN/exponent in the summary');
  assert.equal(r.creation.launchpad, 'Pons'); assert.equal(r.launcher.kind, 'curve');
  assert.ok(JSON.stringify(r).length < 400000, 'report stays small for localStorage');
});

await test('ltns-cache', 'a rerun of $LTNS uses the memo (no log or archive calls)', async () => {
  if (!ltns) throw new Error('needs the ltns test');
  const before = { ...hits };
  const r = await X.run(LTNS, opt());
  const d = Object.fromEntries(Object.entries(hits).map(([k, v]) => [k, v - (before[k] || 0)]).filter(([, v]) => v));
  console.log('       requests on rerun: ' + JSON.stringify(d));
  assert.ok(!d['robinhood.drpc.org'] || d['robinhood.drpc.org'] <= 2, 'no archive search on rerun');
  assert.equal(r.migration.before.wallets, 34);
});

await test('deeper', 'Scan deeper (60,000 blocks) reuses the first windows and adds 10 more', async () => {
  lines.length = 0;
  const r = await X.run(LTNS, opt({ blocks: 60000 }));
  assert.equal(r.scan.windows, 30);
  assert.ok(r.scan.transfers >= (ltns ? ltns.scan.transfers : 0));
  console.log(`       60k blocks: ${r.scan.transfers} transfers, ${F.dur(r.scan.seconds)}, holders top10 wallets ${F.pct(r.holders.top10WalletsPct)}`);
});

await test('abort', 'abort mid-scan stops with ABORTED', async () => {
  const ctl = new AbortController(); let seen = 0;
  await assert.rejects(X.run(LTNS, opt({ signal: ctl.signal, onProgress: (p) => { if (p.phase === 'scan' && p.i && ++seen === 2) ctl.abort(); } })), (e) => e.code === 'ABORTED' && e.name === 'AbortError');
  const ctl2 = new AbortController(); ctl2.abort();
  await assert.rejects(X.run(LTNS, opt({ signal: ctl2.signal })), (e) => e.code === 'ABORTED');
});

await test('eoa', 'a wallet (the $LTNS creator) is reported as EOA', async () => {
  await assert.rejects(X.run('0xc06aceb6b9560f60d5ae671ee14f67dd010ddefc', opt()), (e) => e.code === 'EOA' && /wallet/.test(e.message));
});

await test('nottoken', 'contracts that are not ERC-20 (Multicall3, the Pons curve) are NOT_TOKEN', async () => {
  await assert.rejects(X.run('0xcA11bde05977b3631167028862bE2a173976CA11', opt()), (e) => e.code === 'NOT_TOKEN');
  await assert.rejects(X.run('0x4e15B98E7f48fc709B597431753640ae1f2dCCD7', opt()), (e) => e.code === 'NOT_TOKEN');
});

await test('few', 'a Pons token with very few transfers still gives a clean report', async () => {
  const r = await X.run('0x67a9a2d4bf96ed142fcebb9f628db497b9c08663', opt());
  show(r);
  assert.ok(r.scan.transfers < 60, 'few transfers');
  assert.ok(r.launcher, 'mint found');
  assert.ok(!/null|undefined|NaN|\de-\d/.test(r.summary), 'clean summary');
  assert.equal(r.migration.found, false, 'no pool for a token that never traded');
});

for (const [id, ca, sym] of [['launch-b', '0x23a3141de742A54a397A0cAC3083bd2c8F437735', 'launch B'], ['launch-c', '0x55c3C07A5AE88F7E54df1249C35f95eA82E8f50f', 'launch C']]) {
  await test(id, `${sym} sanity check`, async () => {
    const r = await X.run(ca, opt());
    show(r);
    assert.ok(r.creation.block > 0 && r.launcher, 'creation + mint');
    assert.ok(r.first2s.pct >= 0 && r.first2s.pct <= 100);
    assert.ok(!/null|undefined|NaN|\de-\d/.test(r.summary), 'clean summary');
  });
}

save();
console.log(`\n${results.filter((r) => r[0] === 'ok').length} passed, ${failed} failed · requests this run: ${JSON.stringify(hits)}`);
process.exit(failed ? 1 : 0);
