// Unit tests for src/pure.js (sanitising, tool parsing/routing, answer cleaning, number check, speech text).
// run: node tests/pure.test.mjs
import assert from 'node:assert/strict';
import { clean, fit, parseTool, normTool, routeTool, cleanAnswer, unknownNumbers, speakable, looksLikeTool } from '../src/pure.js';

let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9', HASH = '0x' + 'ab'.repeat(32);

t('clean drops null/undefined/NaN/Infinity and empty values', () => {
  const c = clean({ a: null, b: undefined, c: NaN, d: Infinity, e: '', f: 'null', g: 'fee ≈ null ETH', h: [], i: {}, j: [null, 1, NaN], k: 'ok', l: 0, m: false, n: 'NaN%', o: 'undefined' });
  assert.deepEqual(c, { j: [1], k: 'ok', l: 0, m: false });
  assert.equal(JSON.stringify(c).match(/null|undefined|NaN/), null);
});
t('clean keeps "null address", caps strings/arrays/depth, strips bad keys', () => {
  const c = clean({ s: 'minted from the null address', long: 'x'.repeat(1000), arr: Array.from({ length: 100 }, (_, i) => i), deep: { a: { b: { c: { d: { e: { f: 1 } } } } } }, __proto__x: 1, 'we ird<k>': 2 });
  assert.equal(c.s, 'minted from the null address');
  assert.equal(c.long.length, 400);
  assert.equal(c.arr.length, 25);
  assert.equal(c.deep, undefined);   // the only leaf is below the depth cap, so the whole branch goes
  assert.equal(c.weirdk, 2);
});
t('clean rounds floats, keeps big ints, bigint → string', () => {
  const c = clean({ x: 0.1 + 0.2, y: 241000000, z: 10n ** 30n });
  assert.equal(c.x, 0.3); assert.equal(c.y, 241000000); assert.equal(c.z, '1000000000000000000000000000000');
});
t('fit trims to the size cap and keeps toolResult', () => {
  const big = { toolResult: { tool: 'xray', summary: 'ok' }, watch: Array.from({ length: 200 }, (_, i) => ({ line: 'event ' + i + ' ' + 'y'.repeat(300) })), agent: { name: 'Vera' } };
  const r = fit(big, 3000);
  assert.ok(r.json.length <= 3000, 'size ' + r.json.length);
  assert.equal(r.value.toolResult.summary, 'ok');
  assert.equal(r.trimmed, true);
  assert.equal(fit(null).json, '{}');
});
t('parseTool: plain, fenced, llama-native, string args, aliases, invalid', () => {
  assert.deepEqual(parseTool(`{"tool":"xray","args":{"ca":"${LTNS.toUpperCase().replace('0X', '0x')}"}}`), { tool: 'xray', args: { ca: LTNS } });
  assert.deepEqual(parseTool('```json\n{"tool":"tx","args":{"hash":"' + HASH + '"}}\n```'), { tool: 'tx', args: { hash: HASH } });
  assert.deepEqual(parseTool(`{"type":"function","name":"balance","parameters":{"address":"${LTNS}"}}`), { tool: 'balance', args: { address: LTNS } });
  assert.deepEqual(parseTool(`Sure. {"name":"x-ray","arguments":"{\\"ca\\":\\"${LTNS}\\"}"}`), { tool: 'xray', args: { ca: LTNS } });
  assert.equal(parseTool('{"tool":"xray","args":{"ca":"0x123"}}'), null);
  assert.equal(parseTool('{"tool":"send","args":{"to":"' + LTNS + '"}}'), null);
  assert.equal(parseTool('I see 3 buyers {not json}'), null);
  assert.equal(normTool('approvals', { owner: LTNS }).args.address, LTNS);
  assert.ok(looksLikeTool('{"tool": "xray"}')); assert.ok(!looksLikeTool('plain words'));
});
t('routeTool: tx hash, xray by CA or $SYMBOL, approvals, balance, nothing', () => {
  assert.deepEqual(routeTool('what happened in ' + HASH, {}), { tool: 'tx', args: { hash: HASH } });
  assert.deepEqual(routeTool('X-ray ' + LTNS, {}), { tool: 'xray', args: { ca: LTNS } });
  assert.deepEqual(routeTool('X-ray $LTNS', { tokens: [{ symbol: 'LTNS', ca: LTNS }] }), { tool: 'xray', args: { ca: LTNS } });
  assert.equal(routeTool('X-ray $LTNS', { tokens: [{ symbol: 'LTNS', ca: LTNS }], xray: { ca: LTNS } }), null);
  assert.equal(routeTool('X-ray ' + LTNS, { toolResult: { tool: 'xray' } }), null);
  const w = '0x' + '1'.repeat(40);
  assert.deepEqual(routeTool('Is my wallet exposed to old approvals?', { wallet: { address: w } }), { tool: 'approvals', args: { address: w } });
  assert.equal(routeTool('Is my wallet exposed to old approvals?', {}), null);
  assert.equal(routeTool('Is my wallet exposed to old approvals?', { agent: { address: w } }), null);   // no connected wallet: the agent says so
  assert.deepEqual(routeTool('Does my agent have open approvals?', { agent: { address: w } }), { tool: 'approvals', args: { address: w } });
  assert.equal(cleanAnswer("I'm not allowed to give investment advice. 34 wallets bought."), '34 wallets bought.');
  assert.deepEqual(routeTool('balance of ' + w, {}), { tool: 'balance', args: { address: w } });
  assert.equal(routeTool('What did my agent do today?', { agent: { address: w } }), null);
});
t('cleanAnswer removes disclaimers, null words, markdown, emojis, exclamation marks', () => {
  const a = cleanAnswer('**Here** is what I see! 34 wallets bought in the first 2 s. This is not financial advice. Always DYOR. The fee was null ETH. 🚀 Done.');
  assert.equal(a, 'Here is what I see. 34 wallets bought in the first 2 s. Done.');
  assert.equal(cleanAnswer('As an AI language model, I cannot predict. The creator bought 0.5 ETH.'), 'The creator bought 0.5 ETH.');
  assert.equal(cleanAnswer('Minted from the null address at block 126773496.'), 'Minted from the null address at block 126773496.');
  assert.equal(cleanAnswer(`The curve ${LTNS} got it in ${HASH}.`), 'The curve 0x6c29…4bf9 got it in 0xabab…abab.');
});
t('unknownNumbers: exact, rounded, separators, hex ignored; invented caught', () => {
  const src = JSON.stringify({ firstBuys2s: { wallets: 34, tokens: 241037112.5, pct: 24.1 }, created: '2026-11-30T19:44:20Z', block: 126773496, migration: { afterSec: 187 }, ca: LTNS });
  assert.deepEqual(unknownNumbers('34 wallets bought about 241M (24.1%) within 2 s, at 19:44 UTC on block 126,773,496; the pool came +187 s later. Token 0x6c29…4bf9.', src), []);
  assert.deepEqual(unknownNumbers('About 241 million tokens.', src), []);
  assert.deepEqual(unknownNumbers('The price is $0.0042 and 58 holders.', src), ['00042', '58'].map((x) => x === '00042' ? '0.0042' : x));
});
t('speakable shortens addresses and hashes, strips links and markdown, caps length', () => {
  const s = speakable(`I X-rayed **$LTNS** at ${LTNS}. See https://x.y/z. Tx ${HASH}.`);
  assert.equal(s, 'I X-rayed LTNS at the address ending in 4 b f 9. See Tx the transaction ending in a b a b.');
  assert.ok(speakable('word. '.repeat(200)).length <= 360);
  assert.equal(speakable('0x6c29…4bf9 bought'), 'the address ending in 4 b f 9 bought');
});
console.log(n, 'tests passed');
