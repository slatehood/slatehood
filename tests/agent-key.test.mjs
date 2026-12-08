// Unit tests for site/assets/js/lib/agent-key.js (window.SK). Pure functions only; NET=1 adds read-only RPC checks.
// usage: npm i viem && node tests/agent-key.test.mjs
// The site files are loaded the way the browser loads them: plain scripts that set globals on window (noble.js → QHNoble, then SK).
// viem (npm i viem, or VIEM_DIR=<path to viem/_esm>) is used ONLY here, as the independent reference. No transaction is ever sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '../site');
globalThis.window = globalThis;
for (const f of ['vendor/noble.js', 'assets/js/lib/agent-key.js']) vm.runInThisContext(fs.readFileSync(path.join(WEB, f), 'utf8'), { filename: f });
const SK = globalThis.SK;
const VIEM = process.env.VIEM_DIR || path.resolve(HERE, '../node_modules/viem/_esm');
const V = await import(pathToFileURL(path.join(VIEM, 'index.js')).href);
const VA = await import(pathToFileURL(path.join(VIEM, 'accounts/index.js')).href);

const K1 = '0x' + '0'.repeat(63) + '1';
const KW = '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318'; // web3.js docs key
const hexOf = (u8) => SK.hex(u8);

test('globals load like the browser', () => {
  assert.ok(globalThis.QHNoble && globalThis.QHNoble.secp256k1, 'noble.js sets window.QHNoble');
  assert.equal(typeof SK.newKey, 'function');
});

test('key 0x…01 → 0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf', () => {
  assert.equal(SK.address(K1), '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf');
  assert.equal(SK.address(KW), '0x2c7536E3605D9C16a7a3D7b1898e529396a65c23');
});

test('new keys are valid, random, and their addresses match viem', () => {
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const k = SK.newKey();
    assert.match(k, /^0x[0-9a-f]{64}$/); assert.ok(SK.isKey(k)); assert.ok(!seen.has(k)); seen.add(k);
    assert.equal(SK.address(k), VA.privateKeyToAccount(k).address);
  }
  assert.equal(SK.isKey('0x' + '0'.repeat(64)), false, 'zero key refused');
  assert.equal(SK.isKey('0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141'), false, 'curve order refused');
  assert.equal(SK.isKey('0x1234'), false, 'short key refused');
});

test('EIP-55 checksum + validation', () => {
  for (const a of ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359', '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB', '0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb']) {
    assert.equal(SK.checksum(a.toLowerCase()), a); assert.equal(V.getAddress(a.toLowerCase()), a); assert.ok(SK.validChecksum(a));
  }
  assert.equal(SK.validChecksum('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD'), false, 'one wrong capital is caught');
  assert.equal(SK.isAddr('0x123'), false);
});

test('RLP known vectors', () => {
  const r = (x) => hexOf(SK.rlp(x));
  assert.equal(r('dog'), '0x83646f67');
  assert.equal(r(['cat', 'dog']), '0xc88363617483646f67');
  assert.equal(r(''), '0x80');
  assert.equal(r([]), '0xc0');
  assert.equal(r(0n), '0x80');
  assert.equal(r(15n), '0x0f');
  assert.equal(r(1024n), '0x820400');
  assert.equal(r([[], [[]], [[], [[]]]]), '0xc7c0c1c0c3c0c1c0');
  assert.equal(r('Lorem ipsum dolor sit amet, consectetur adipisicing elit'), '0xb8384c6f72656d20697073756d20646f6c6f722073697420616d65742c20636f6e7365637465747572206164697069736963696e6720656c6974');
  const long = '0x' + 'ab'.repeat(300);
  assert.equal(r(long), V.toRlp(long));
});

test('EIP-191: known vector (web3.js docs) and viem agree', async () => {
  const sig = SK.signMessage(KW, 'Some data');
  assert.equal(sig, '0xb91467e570a6466aa9e9876cbcd013baba02900b8979d43fe208a4a4f339f5fd6007e74cd82e037b800186422fc2da167c747ef045e5d18a5f5d4300f8e1a0291c');
  assert.equal(hexOf(SK.hashMessage('Some data')), '0x1da44b586eb0729ff70a73c326926f6ed5a25f5b056e7f47fbc6e58d86871655');
  assert.equal(sig, await VA.privateKeyToAccount(KW).signMessage({ message: 'Some data' }));
});

test('EIP-191: sign → recover round trip, text + raw bytes + unicode, tamper fails', async () => {
  const k = SK.newKey(), a = SK.address(k), acct = VA.privateKeyToAccount(k);
  for (const m of ['hello agent', '', 'Ünïcødé ✓ 合成', '{"a":1}']) {
    const s = SK.signMessage(k, m);
    assert.equal(s, await acct.signMessage({ message: m }), 'same bytes as viem for ' + JSON.stringify(m));
    assert.equal(SK.recoverMessage(m, s), a);
    assert.equal(await V.recoverMessageAddress({ message: m, signature: s }), a);
    assert.ok(SK.verifyMessage(m, s, a));
    assert.ok(!SK.verifyMessage(m + '.', s, a), 'changed text fails');
  }
  const raw = '0xdeadbeef00ff';
  const s = SK.signMessage(k, { raw });
  assert.equal(s, await acct.signMessage({ message: { raw } }));
  assert.equal(SK.recoverMessage({ raw }, s), a);
  // v = 0/1 form and EIP-2098 compact form recover too
  const sp = SK.splitSig(s);
  const v01 = s.slice(0, 130) + (sp.yParity ? '01' : '00');
  assert.equal(SK.recoverMessage({ raw }, v01), a);
  const vs = (BigInt(sp.yParity) << 255n) | sp.s;
  assert.equal(SK.recoverMessage({ raw }, s.slice(0, 66) + vs.toString(16).padStart(64, '0')), a);
  assert.throws(() => SK.recoverMessage('x', '0x1234'), /65 bytes/);
});

test('EIP-1559 tx (chain 4663) is byte-identical to viem', async () => {
  const k = SK.newKey(), acct = VA.privateKeyToAccount(k);
  const cases = [
    { nonce: 0, maxPriorityFeePerGas: 0n, maxFeePerGas: 40067000n, gas: 24382n, to: '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf', value: 1234567890000000n, data: '0x' },
    { nonce: 1025, maxPriorityFeePerGas: 1n, maxFeePerGas: 2000000000n, gas: 21000n, to: '0x000000000000000000000000000000000000dEaD', value: 0n, data: '0x' },
    { nonce: 7, maxPriorityFeePerGas: 1500000000n, maxFeePerGas: 30000000000n, gas: 120000n, to: '0x5fc5360d0400a0fd4f2af552add042d716f1d168', value: 0n, data: '0xa9059cbb0000000000000000000000007e5f4552091a69125d5dfcb7b8c2659029395bdf00000000000000000000000000000000000000000000000000000000000f4240' },
    { nonce: 3, maxPriorityFeePerGas: 0n, maxFeePerGas: 40000000n, gas: 50000n, to: '0xcA11bde05977b3631167028862bE2a173976CA11', value: 10n ** 18n, data: '0x', accessList: [{ address: '0xcA11bde05977b3631167028862bE2a173976CA11', storageKeys: ['0x' + '0'.repeat(63) + '1'] }] },
  ];
  for (const c of cases) {
    const mine = SK.signTx(k, { chainId: 4663, ...c });
    const ref = await acct.signTransaction({ type: 'eip1559', chainId: 4663, nonce: c.nonce, maxPriorityFeePerGas: c.maxPriorityFeePerGas, maxFeePerGas: c.maxFeePerGas, gas: c.gas, to: c.to, value: c.value, data: c.data, accessList: c.accessList || [] });
    assert.equal(mine.raw, ref, 'raw tx matches viem for nonce ' + c.nonce);
    assert.equal(mine.hash, V.keccak256(ref));
    assert.equal(mine.from, acct.address);
    assert.equal(await V.recoverTransactionAddress({ serializedTransaction: mine.raw }), acct.address);
    const p = V.parseTransaction(mine.raw);
    assert.equal(p.chainId, 4663); assert.equal(p.type, 'eip1559'); assert.equal(p.value || 0n, c.value);
    // the unsigned serialization matches too
    assert.equal(SK.serializeTx({ chainId: 4663, ...c }), V.serializeTransaction({ type: 'eip1559', chainId: 4663, nonce: c.nonce, maxPriorityFeePerGas: c.maxPriorityFeePerGas, maxFeePerGas: c.maxFeePerGas, gas: c.gas, to: c.to, value: c.value, data: c.data, accessList: c.accessList || [] }));
  }
  assert.throws(() => SK.signTx(k, { nonce: 0, maxPriorityFeePerGas: 5n, maxFeePerGas: 1n, gas: 21000n, to: cases[0].to }), /priority fee/);
  assert.throws(() => SK.signTx(k, { nonce: 0, maxFeePerGas: 1n, gas: 21000n, to: '0x1234' }), /not an address/);
});

test('ETH amounts parse and format exactly', () => {
  assert.equal(SK.parseEth('0.05'), 50000000000000000n);
  assert.equal(SK.parseEth('1'), 10n ** 18n);
  assert.equal(SK.parseEth('.5'), 5n * 10n ** 17n);
  assert.equal(SK.parseEth('0,25'), 25n * 10n ** 16n);
  assert.equal(SK.parseEth('0.000000000000000001'), 1n);
  assert.equal(SK.parseEth('0.0000000000000000001'), null, '19 decimals refused');
  for (const bad of ['', '.', '-1', '1e3', 'abc', '1.2.3']) assert.equal(SK.parseEth(bad), null, bad);
  assert.equal(SK.parseEth('0.05'), V.parseEther('0.05'));
  assert.equal(SK.fmtEth(1234567890000000n), '0.00123456789');
  assert.equal(SK.fmtEth(10n ** 18n), '1');
  assert.equal(SK.fmtEth(0n), '0');
  assert.equal(SK.fmtEth(1999999999999999999n, 6), '1.999999');
});

test('rules refuse over-cap and off-list sends with a plain reason', () => {
  const owner = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf', friend = '0x2c7536E3605D9C16a7a3D7b1898e529396a65c23', stranger = '0x000000000000000000000000000000000000dEaD';
  const R = SK.normRules({ daily: '0.05', per: '0.01', allowOn: true, allow: [friend.toLowerCase(), 'junk', friend] });
  assert.deepEqual(R, { daily: '0.05', per: '0.01', allowOn: true, allow: [friend] });
  assert.equal(SK.checkSpend(R, { to: friend, value: SK.parseEth('0.01'), spent24: 0n }), null, 'at the cap is fine');
  const per = SK.checkSpend(R, { to: friend, value: SK.parseEth('0.02'), spent24: 0n });
  assert.equal(per.code, 'PER_CAP'); assert.match(per.text, /at most 0\.01 ETH per action/);
  const day = SK.checkSpend(R, { to: friend, value: SK.parseEth('0.01'), spent24: SK.parseEth('0.045') });
  assert.equal(day.code, 'DAILY_CAP'); assert.match(day.text, /0\.005 ETH left/);
  const off = SK.checkSpend(R, { to: stranger, value: 1n, spent24: 0n });
  assert.equal(off.code, 'NOT_ALLOWED'); assert.match(off.text, /not on your allow-list/);
  assert.equal(SK.checkSpend(R, { to: owner, owner, value: 1n, spent24: 0n }), null, 'the owner is always on the list');
  assert.equal(SK.checkSpend(SK.normRules({}), { to: stranger, value: 10n ** 20n, spent24: 10n ** 20n }), null, 'no rules = no limit');
});

test('seal: encrypt → decrypt round trip, wrong passphrase and tampering fail clearly', async () => {
  const k = SK.newKey();
  const t0 = Date.now();
  const box = await SK.encrypt(k, 'correct horse battery staple');
  const ms = Date.now() - t0;
  assert.ok(box.iter >= 310000, 'PBKDF2 rounds ≥ 310k'); assert.equal(box.iter, SK.ITER);
  assert.equal(box.addr, SK.address(k)); assert.equal(box.kdf, 'PBKDF2-SHA256'); assert.equal(box.cipher, 'AES-256-GCM');
  assert.ok(!JSON.stringify(box).includes(k.slice(2)), 'the key is not in the sealed box');
  const back = await SK.decrypt(box, 'correct horse battery staple');
  assert.equal(SK.hex(back), k);
  await assert.rejects(SK.decrypt(box, 'correct horse battery stapl'), (e) => e.code === 'BAD_PASS' && /Wrong passphrase/.test(e.message));
  await assert.rejects(SK.decrypt(box, ''), (e) => e.code === 'NO_PASS');
  const ct = SK.unb64(box.ct); ct[3] ^= 1;
  await assert.rejects(SK.decrypt({ ...box, ct: SK.b64(ct) }, 'correct horse battery staple'), (e) => e.code === 'BAD_PASS');
  await assert.rejects(SK.decrypt({ ...box, addr: '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf' }, 'correct horse battery staple'), (e) => e.code === 'BAD_PASS', 'address is bound as AAD');
  await assert.rejects(SK.decrypt({ ...box, iter: 1000 }, 'x'), (e) => e.code === 'BAD_BOX', 'weak round count refused');
  const b2 = await SK.encrypt(k, 'correct horse battery staple');
  assert.notEqual(b2.salt, box.salt); assert.notEqual(b2.iv, box.iv); assert.notEqual(b2.ct, box.ct);
  console.log(`  # one seal (PBKDF2 ${box.iter} rounds) took ${ms} ms`);
});

test('receipts: canonical JSON, sign → verify, tamper and wrong signer fail', async () => {
  const k = SK.newKey(), a = SK.address(k);
  assert.equal(SK.canon({ b: 2, a: [1, { d: 'x', c: true }], z: undefined, n: null, big: 10n }), '{"a":[1,{"c":true,"d":"x"}],"b":2,"big":"10","n":null}');
  const r = SK.makeReceipt(k, 'send', { to: '0x000000000000000000000000000000000000dEaD', amount: '0.01', tx: '0x' + 'ab'.repeat(32) }, Date.UTC(2026, 11, 3, 8, 0, 0));
  assert.equal(r.v, 1); assert.equal(r.agent, a); assert.equal(r.at, '2026-12-03T08:00:00.000Z');
  const v = SK.verifyReceipt(r);
  assert.equal(v.ok, true); assert.equal(v.signer, a);
  assert.equal(v.text, '{"agent":"' + a + '","at":"2026-12-03T08:00:00.000Z","data":{"amount":"0.01","to":"0x000000000000000000000000000000000000dEaD","tx":"0x' + 'ab'.repeat(32) + '"},"kind":"send","v":1}');
  assert.equal(await V.recoverMessageAddress({ message: v.text, signature: r.sig }), a, 'any EIP-191 tool recovers the same signer from the shown text');
  // key order in the pasted JSON does not matter
  const shuffled = JSON.parse(JSON.stringify({ sig: r.sig, data: { tx: r.data.tx, amount: '0.01', to: r.data.to }, at: r.at, kind: 'send', agent: a, v: 1 }));
  assert.equal(SK.verifyReceipt(JSON.stringify(shuffled)).ok, true);
  // base64url code and /verify link
  const code = SK.packReceipt(r); assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.equal(SK.verifyReceipt(code).ok, true);
  assert.equal(SK.verifyReceipt('https://slatehood.xyz/verify#r=' + code).ok, true);
  // tampering
  const t1 = SK.verifyReceipt({ ...r, data: { ...r.data, amount: '0.02' } });
  assert.equal(t1.ok, false); assert.equal(t1.code, 'WRONG_SIGNER'); assert.match(t1.reason, /changed after signing/);
  const other = SK.makeReceipt(SK.newKey(), 'send', r.data, r.at);
  const t2 = SK.verifyReceipt({ ...other, agent: a });
  assert.equal(t2.ok, false); assert.equal(t2.code, 'WRONG_SIGNER');
  assert.equal(SK.verifyReceipt({ ...r, sig: '0x1234' }).code, 'BAD_SIG');
  assert.equal(SK.verifyReceipt('not a receipt !!').ok, false);
  assert.equal(SK.verifyReceipt('eyJ2Ijo').ok, false, 'cut-short code is explained');
  assert.equal(SK.verifyReceipt({ ...r, v: 2 }).code, 'BAD_VERSION');
  const ex = SK.verifyReceipt({ ...r, note: 'added later' });
  assert.equal(ex.ok, true); assert.deepEqual(ex.extra, ['note'], 'extra fields are reported as not signed');
  assert.throws(() => SK.makeReceipt(k, 'Bad Kind', {}), /lowercase/);
  assert.throws(() => SK.makeReceipt(k, 'xray', { s: 'x'.repeat(7000) }), /too large/);
});

// The agent face is drawn on a canvas (drawFace). Node has no canvas, so a recording 2D context logs every drawing call:
// the log IS the picture, which makes determinism and per-address differences testable without a browser.
function recCanvas() {
  const log = [];
  const grad = (kind, args) => { const g = { stops: [], addColorStop: (o, c) => g.stops.push([o, c]) }; log.push([kind, args.map((n) => +n.toFixed(4)), g.stops]); return g; };
  const cx = new Proxy({}, {
    get: (t, p) => p === 'createRadialGradient' ? (...a) => grad('radial', a) : p === 'createLinearGradient' ? (...a) => grad('linear', a)
      : p in t ? t[p] : (...a) => { log.push([String(p), a.map((n) => (typeof n === 'number' ? +n.toFixed(4) : n))]); },
    set: (t, p, v) => { t[p] = v; log.push(['set', String(p), typeof v === 'object' ? 'gradient' : v]); return true; },
  });
  return { cv: { width: 0, height: 0, getContext: () => cx }, log };
}
const orb = (addr, o) => { const r = recCanvas(); SK.drawFace(r.cv, addr, o); return { w: r.cv.width, log: JSON.stringify(r.log) }; };

test('face: deterministic per address (any case), different per address, halo only when awake, frosted when unmade', () => {
  const a = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf', b = '0x2c7536E3605D9C16a7a3D7b1898e529396a65c23';
  const f1 = orb(a), f2 = orb(a.toLowerCase()), g = orb(b);
  assert.equal(f1.w, 256, 'drawn at 256 px');
  assert.equal(f1.log, f2.log, 'same address (any case) → the same orb');
  assert.notEqual(f1.log, g.log, 'other address → another orb');
  const awake = orb(a, { awake: true }), blink = orb(a, { awake: true, blink: true });
  const halo = (l) => (l.match(/"radial",\[128,128,88\.064,128,128,126\.976\]/g) || []).length;   // R*0.86 → R*1.24 around the centre
  assert.equal(halo(f1.log), 0, 'asleep (locked): no halo');
  assert.equal(halo(awake.log), 1, 'awake: a halo');
  assert.equal(halo(blink.log), 1, 'blink: halo kept, dimmed');
  assert.notEqual(awake.log, blink.log, 'blink dims the colours');
  const ghost = orb('slatehood:unmade');
  assert.ok(!/rgba\((110,240,224|157,245,122|245,226,122|247,166,232|165,139,255|120,190,255)/.test(ghost.log), 'no agent yet: frosted grey glass, no accent colours');
});

test('NET=1: read-only chain calls (fees, nonce, gas) build a sane tx', { skip: process.env.NET !== '1' }, async () => {
  const from = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
  globalThis.SLATEHOOD = { rpc: ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org'] };
  const f = await SK.fees();
  assert.ok(f.baseFee > 0n && f.maxFeePerGas >= f.baseFee);
  const p = await SK.prepare({ from, to: '0x000000000000000000000000000000000000dEaD', value: 0n });
  assert.equal(p.tx.chainId, 4663); assert.ok(p.tx.gas >= 21000n); assert.ok(p.cost.max >= p.cost.likely);
  const signed = SK.signTx(SK.newKey(), { ...p.tx, nonce: 0 });
  assert.match(signed.raw, /^0x02/);
  console.log(`  # live: base fee ${f.baseFee} wei, gas est ${p.est}, nonce ${p.tx.nonce}, max cost ${SK.fmtEth(p.cost.max)} ETH (nothing sent)`);
});
