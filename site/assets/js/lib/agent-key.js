/* SLATEHOOD — agent keys (window.SK): a self-custody secp256k1 key made in THIS browser and never sent anywhere.
   New key (crypto.getRandomValues, checked against the curve order), address (keccak, EIP-55 checksum), passphrase sealing
   (WebCrypto PBKDF2-SHA256 600,000 rounds → AES-256-GCM, random salt + iv, address bound as AAD), EIP-191 personal_sign + recover,
   EIP-1559 (type 2) transactions for Robinhood Chain (chain id 4663): RLP, signing hash, raw tx, and the RPC calls around them
   (nonce, fees, gas, eth_sendRawTransaction, receipt). Receipts: canonical JSON {v,agent,kind,data,at} signed with EIP-191.
   Spend rules (daily cap, per-action cap, allow-list) are checked here too, as pure functions.
   Needs /vendor/noble.js first (window.QHNoble: @noble/curves secp256k1 + @noble/hashes keccak_256). Plain script, no deps.
   Unit tests: tools/tests/agent-key.test.mjs (Node 22, viem as the reference). */
(() => {
  'use strict';
  const G = typeof window !== 'undefined' ? window : globalThis;
  const NB = () => { const n = G.QHNoble; if (!n || !n.secp256k1 || !n.keccak_256) throw new Error('The signing library did not load. Reload the page.'); return n; };
  const CHAIN = 4663;
  const ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const ITER = 600000, ITER_MIN = 310000, ITER_MAX = 5000000;
  const ETH = 10n ** 18n;
  const te = new TextEncoder();
  const fail = (msg, code, extra) => Object.assign(new Error(msg), { code }, extra || {});

  /* ---------- bytes ---------- */
  const strip = (h) => String(h).replace(/^0x/i, '');
  const isHex = (h) => typeof h === 'string' && /^0x[0-9a-fA-F]*$/.test(h);
  const HX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
  const hex = (b) => { let s = '0x'; for (let i = 0; i < b.length; i++) s += HX[b[i]]; return s; };
  function bytes(h) {
    if (h instanceof Uint8Array) return h;
    let s = strip(h); if (!/^[0-9a-fA-F]*$/.test(s)) throw fail('This is not hex: ' + String(h).slice(0, 24), 'BAD_HEX');
    if (s.length % 2) s = '0' + s;
    const out = new Uint8Array(s.length / 2); for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16); return out;
  }
  function concat(...a) { let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; }
  const toBytesBig = (v) => { v = BigInt(v); if (v < 0n) throw fail('Negative numbers cannot be encoded.', 'BAD_NUM'); if (v === 0n) return new Uint8Array(0); let h = v.toString(16); if (h.length % 2) h = '0' + h; return bytes(h); };
  const fromBytesBig = (b) => (b.length ? BigInt(hex(b)) : 0n);
  const pad32 = (v) => { const b = toBytesBig(v); if (b.length > 32) throw fail('Number too big for 32 bytes.', 'BAD_NUM'); const o = new Uint8Array(32); o.set(b, 32 - b.length); return o; };
  function big(v, what = 'value') { // bigint | safe integer | "123" | "0x7b" → bigint ≥ 0
    if (typeof v === 'bigint') { if (v < 0n) throw fail(what + ' cannot be negative.', 'BAD_NUM'); return v; }
    if (typeof v === 'number') { if (!Number.isSafeInteger(v) || v < 0) throw fail(what + ' must be a whole number.', 'BAD_NUM'); return BigInt(v); }
    if (typeof v === 'string' && (/^0x[0-9a-fA-F]+$/.test(v) || /^\d+$/.test(v))) return BigInt(v);
    if (v === '0x') return 0n;
    throw fail(what + ' is missing or not a number.', 'BAD_NUM');
  }
  const qty = (v) => '0x' + big(v).toString(16);
  const kec = (b) => NB().keccak_256(b instanceof Uint8Array ? b : te.encode(String(b)));
  const rand = (n) => { const b = new Uint8Array(n); G.crypto.getRandomValues(b); return b; };
  // base64 (storage) and base64url (receipts in a URL hash)
  function b64(b) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return G.btoa(s); }
  function unb64(s) { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, ''); while (s.length % 4) s += '='; const t = G.atob(s), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; }
  const b64url = (b) => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  /* ---------- RLP ---------- */
  function lenHead(len, off) { if (len < 56) return Uint8Array.of(off + len); const lb = toBytesBig(len); return concat(Uint8Array.of(off + 55 + lb.length), lb); }
  function rlp(x) { // Uint8Array | bigint | number | hex string | plain string | array
    if (Array.isArray(x)) { const body = concat(...x.map(rlp)); return concat(lenHead(body.length, 0xc0), body); }
    let b;
    if (x instanceof Uint8Array) b = x;
    else if (typeof x === 'bigint' || typeof x === 'number') b = toBytesBig(x);
    else if (isHex(x)) b = bytes(x);
    else if (typeof x === 'string') b = te.encode(x);
    else if (x == null) b = new Uint8Array(0);
    else throw fail('RLP cannot encode this value.', 'BAD_RLP');
    if (b.length === 1 && b[0] < 0x80) return b;
    return concat(lenHead(b.length, 0x80), b);
  }

  /* ---------- keys + addresses ---------- */
  function keyBytes(k) {
    const b = k instanceof Uint8Array ? k : bytes(k);
    if (b.length !== 32) throw fail('A private key is 32 bytes (64 hex characters).', 'BAD_KEY');
    const v = fromBytesBig(b); if (v === 0n || v >= ORDER) throw fail('This is not a valid secp256k1 private key.', 'BAD_KEY');
    return b;
  }
  const isKey = (k) => { try { keyBytes(k); return true; } catch (e) { return false; } };
  function newKey() { for (let i = 0; i < 64; i++) { const b = rand(32), v = fromBytesBig(b); if (v > 0n && v < ORDER) return hex(b); } throw fail('This browser could not make a random key.', 'NO_RANDOM'); }
  function checksum(a) {
    const s = strip(a).toLowerCase(); if (!/^[0-9a-f]{40}$/.test(s)) throw fail('This is not an address (0x + 40 hex characters).', 'BAD_ADDR');
    const h = hex(kec(te.encode(s))).slice(2); let o = '0x';
    for (let i = 0; i < 40; i++) o += parseInt(h[i], 16) >= 8 ? s[i].toUpperCase() : s[i];
    return o;
  }
  const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a == null ? '' : a).trim());
  const validChecksum = (a) => { a = String(a || '').trim(); if (!isAddr(a)) return false; const b = strip(a); return b === b.toLowerCase() || b === b.toUpperCase() || checksum(a) === a; };
  const sameAddr = (a, b) => isAddr(a) && isAddr(b) && a.toLowerCase() === b.toLowerCase();
  const pubToAddress = (pub) => checksum(hex(kec(pub.slice(1)).slice(12)));
  const address = (k) => pubToAddress(NB().secp256k1.getPublicKey(keyBytes(k), false));

  /* ---------- EIP-191 personal_sign ---------- */
  function msgBytes(m) {
    if (m instanceof Uint8Array) return m;
    if (m && typeof m === 'object' && m.raw != null) return bytes(m.raw);
    return te.encode(String(m == null ? '' : m));
  }
  const hashMessage = (m) => { const b = msgBytes(m); return kec(concat(te.encode('\x19Ethereum Signed Message:\n' + b.length), b)); };
  function signHash(k, h) { const s = NB().secp256k1.sign(h, keyBytes(k), { lowS: true }); return { r: s.r, s: s.s, yParity: s.recovery }; }
  const joinSig = (s) => hex(concat(pad32(s.r), pad32(s.s), Uint8Array.of(27 + s.yParity)));
  const signMessage = (k, m) => joinSig(signHash(k, hashMessage(m)));
  function splitSig(sig) {
    const sh = String(sig).trim().replace(/^0x/i, '');
    if (/^[0-9a-fA-F]+$/.test(sh) && sh.length % 2) throw fail('The signature has an odd number of hex characters, so it was probably cut short when copied.', 'BAD_SIG');
    let b; try { b = bytes(String(sig).trim()); } catch (e) { throw fail('The signature is not hex.', 'BAD_SIG'); }
    if (b.length === 65) { let v = b[64]; if (v >= 27) v -= 27; if (v !== 0 && v !== 1) throw fail('The signature ends with an unknown recovery byte.', 'BAD_SIG'); return { r: fromBytesBig(b.slice(0, 32)), s: fromBytesBig(b.slice(32, 64)), yParity: v }; }
    if (b.length === 64) { const vs = fromBytesBig(b.slice(32)); return { r: fromBytesBig(b.slice(0, 32)), s: vs & ((1n << 255n) - 1n), yParity: Number(vs >> 255n) }; } // EIP-2098
    throw fail('A signature is 65 bytes: 0x + 130 hex characters. This one has ' + b.length + ' bytes.', 'BAD_SIG');
  }
  function recoverHash(h, sig) {
    const p = typeof sig === 'string' ? splitSig(sig) : sig;
    try { const S = NB().secp256k1.Signature; return pubToAddress(new S(p.r, p.s).addRecoveryBit(p.yParity).recoverPublicKey(h).toRawBytes(false)); }
    catch (e) { throw fail('The signature does not fit the curve: it is broken or was changed.', 'BAD_SIG'); }
  }
  const recoverMessage = (m, sig) => recoverHash(hashMessage(m), sig);
  const verifyMessage = (m, sig, addr) => { try { return sameAddr(recoverMessage(m, sig), addr); } catch (e) { return false; } };

  /* ---------- EIP-1559 transactions (type 2) ---------- */
  function txFields(t) {
    if (!t || typeof t !== 'object') throw fail('No transaction fields.', 'BAD_TX');
    const f = {
      chainId: big(t.chainId == null ? CHAIN : t.chainId, 'chainId'), nonce: big(t.nonce, 'nonce'),
      maxPriorityFeePerGas: big(t.maxPriorityFeePerGas == null ? 0 : t.maxPriorityFeePerGas, 'maxPriorityFeePerGas'), maxFeePerGas: big(t.maxFeePerGas, 'maxFeePerGas'),
      gas: big(t.gas == null ? t.gasLimit : t.gas, 'gas'), to: t.to == null || t.to === '' ? null : t.to, value: big(t.value == null ? 0 : t.value, 'value'),
      data: t.data == null || t.data === '' ? '0x' : t.data, accessList: t.accessList || [],
    };
    if (f.to != null && !isAddr(f.to)) throw fail('The recipient is not an address.', 'BAD_ADDR');
    if (!isHex(f.data)) throw fail('Transaction data must be hex.', 'BAD_HEX');
    if (f.maxPriorityFeePerGas > f.maxFeePerGas) throw fail('The priority fee cannot be above the max fee.', 'BAD_FEE');
    if (f.gas < 21000n) throw fail('The gas limit is below 21,000.', 'BAD_GAS');
    return f;
  }
  const txList = (f) => [f.chainId, f.nonce, f.maxPriorityFeePerGas, f.maxFeePerGas, f.gas, f.to ? bytes(f.to) : new Uint8Array(0), f.value, bytes(f.data),
    f.accessList.map((e) => [bytes(e.address), (e.storageKeys || []).map((k) => bytes(k))])];
  function serializeTx(t, sig) {
    const l = txList(txFields(t));
    if (sig) l.push(sig.yParity ? 1n : 0n, sig.r, sig.s);
    return hex(concat(Uint8Array.of(2), rlp(l)));
  }
  const txSigningHash = (t) => kec(bytes(serializeTx(t)));
  function signTx(k, t) {
    const sig = signHash(k, txSigningHash(t)), raw = serializeTx(t, sig);
    return { raw, hash: hex(kec(bytes(raw))), from: address(k), sig };
  }
  const txHash = (raw) => hex(kec(bytes(raw)));

  /* ---------- ETH amounts (exact, 18 decimals) ---------- */
  function parseEth(str) { // "0.05" → wei bigint; null if not a plain positive decimal with ≤ 18 decimals
    str = String(str == null ? '' : str).trim().replace(/,/g, '.');
    if (!/^\d*\.?\d*$/.test(str) || str === '' || str === '.') return null;
    const [i, f = ''] = str.split('.');
    if (f.length > 18) return null;
    return BigInt(i || '0') * ETH + BigInt((f + '0'.repeat(18)).slice(0, 18));
  }
  function fmtEth(wei, max = 18) { // exact decimal, trailing zeros trimmed; max = decimals shown (rounded down)
    let b = big(wei); const i = b / ETH; let f = (b % ETH).toString().padStart(18, '0').slice(0, max).replace(/0+$/, '');
    return i.toString() + (f ? '.' + f : '');
  }

  /* ---------- spend rules ---------- */
  function normRules(r) {
    r = r || {};
    const cap = (v) => { const w = v === '' || v == null ? null : parseEth(v); return w == null || w === 0n ? '' : fmtEth(w); };
    const allow = []; const seen = new Set();
    for (const a of Array.isArray(r.allow) ? r.allow : []) { if (!isAddr(a)) continue; const c = checksum(a); if (!seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); allow.push(c); } }
    return { daily: cap(r.daily), per: cap(r.per), allowOn: !!r.allowOn, allow };
  }
  // → null when the spend is allowed, else { code, text } with the reason in plain words
  function checkSpend(rules, o) {
    const R = normRules(rules), value = big(o.value || 0n), spent = big(o.spent24 || 0n), to = o.to;
    if (R.per) { const cap = parseEth(R.per); if (value > cap) return { code: 'PER_CAP', text: `This send is ${fmtEth(value)} ETH. Your rule allows at most ${R.per} ETH per action.` }; }
    if (R.daily) {
      const cap = parseEth(R.daily);
      if (spent + value > cap) { const left = cap > spent ? cap - spent : 0n; return { code: 'DAILY_CAP', text: `Your agent already sent ${fmtEth(spent)} ETH in the last 24 hours. ${fmtEth(value)} ETH more would pass the daily cap of ${R.daily} ETH (${fmtEth(left)} ETH left).` }; }
    }
    if (R.allowOn && !(o.owner && sameAddr(o.owner, to)) && !R.allow.some((a) => sameAddr(a, to))) return { code: 'NOT_ALLOWED', text: `${isAddr(to) ? checksum(to) : 'This address'} is not on your allow-list. Add it under Rules, or turn the allow-list off.` };
    return null;
  }

  /* ---------- sealing the key with a passphrase ---------- */
  const subtle = () => { const s = G.crypto && G.crypto.subtle; if (!s) throw fail('This browser cannot encrypt here (WebCrypto needs https).', 'NO_CRYPTO'); return s; };
  const aad = (addr) => te.encode('slatehood-key:v1:' + addr.toLowerCase());
  async function deriveKey(pass, salt, iter) {
    const base = await subtle().importKey('raw', te.encode(String(pass).normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(k, pass, o = {}) {
    if (typeof pass !== 'string' || !pass.length) throw fail('Type a passphrase first.', 'NO_PASS');
    const iter = Math.min(ITER_MAX, Math.max(ITER_MIN, Math.floor(o.iter || ITER)));
    const kb = keyBytes(k), addr = address(kb), salt = rand(16), iv = rand(12);
    const ck = await deriveKey(pass, salt, iter);
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad(addr) }, ck, kb));
    return { v: 1, kdf: 'PBKDF2-SHA256', iter, cipher: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), ct: b64(ct), addr };
  }
  function checkBox(box) {
    if (!box || box.v !== 1 || box.kdf !== 'PBKDF2-SHA256' || box.cipher !== 'AES-256-GCM' || !isAddr(box.addr)) throw fail('This sealed key is not in a format Slatehood knows.', 'BAD_BOX');
    const iter = Number(box.iter); if (!Number.isSafeInteger(iter) || iter < ITER_MIN || iter > ITER_MAX) throw fail('This sealed key has an unsafe round count.', 'BAD_BOX');
    return iter;
  }
  async function decrypt(box, pass) { // → Uint8Array(32): the caller zeroes it when done
    const iter = checkBox(box);
    if (typeof pass !== 'string' || !pass.length) throw fail('Type your passphrase.', 'NO_PASS');
    let pt;
    try { const ck = await deriveKey(pass, unb64(box.salt), iter); pt = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(box.iv), additionalData: aad(box.addr) }, ck, unb64(box.ct))); }
    catch (e) { throw fail('Wrong passphrase. The seal did not open and nothing was unlocked. Check caps lock and try again.', 'BAD_PASS'); }
    let a; try { a = address(pt); } catch (e) { pt.fill(0); throw fail('The sealed key opened but is not a valid key. The stored copy is damaged.', 'BAD_BOX'); }
    if (!sameAddr(a, box.addr)) { pt.fill(0); throw fail('The sealed key opened to a different address than stored. The stored copy was changed.', 'BAD_BOX'); }
    return pt;
  }

  /* ---------- receipts: canonical JSON signed with EIP-191 ---------- */
  function canon(v) { // keys sorted, no spaces, bigint → decimal string, undefined dropped (RFC 8785 style)
    if (v === null) return 'null';
    switch (typeof v) {
      case 'bigint': return JSON.stringify(v.toString());
      case 'number': if (!Number.isFinite(v)) throw fail('A receipt cannot hold NaN or Infinity.', 'BAD_RECEIPT'); return JSON.stringify(v);
      case 'string': case 'boolean': return JSON.stringify(v);
      case 'object':
        if (Array.isArray(v)) return '[' + v.map((x) => (x === undefined || typeof x === 'function' ? 'null' : canon(x))).join(',') + ']';
        return '{' + Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== 'function').sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
      default: throw fail('A receipt cannot hold a ' + typeof v + '.', 'BAD_RECEIPT');
    }
  }
  const KIND = /^[a-z][a-z0-9_-]{0,23}$/;
  const MAX_DATA = 6000;
  const receiptBody = (r) => ({ v: r.v, agent: r.agent, kind: r.kind, data: r.data === undefined ? null : r.data, at: r.at });
  const receiptText = (r) => canon(receiptBody(r));
  function makeReceipt(k, kind, data, at) {
    if (!KIND.test(String(kind || ''))) throw fail('A receipt kind is a short lowercase word (a–z, 0–9, - or _).', 'BAD_RECEIPT');
    const t = at == null ? new Date() : new Date(at); if (isNaN(t)) throw fail('The receipt time is not a date.', 'BAD_RECEIPT');
    const body = { v: 1, agent: address(k), kind, data: data === undefined ? null : JSON.parse(canon(data === undefined ? null : data)), at: t.toISOString() };
    const text = canon(body); if (text.length > MAX_DATA + 200) throw fail('This receipt is too large (max about 6 KB of data).', 'BAD_RECEIPT');
    return { ...body, sig: signMessage(k, text) };
  }
  // accepts a receipt object, its JSON, its base64url code, or a /verify#r=… link → receipt object (throws with a plain reason)
  function readReceipt(x) {
    if (x && typeof x === 'object') return x;
    let s = String(x == null ? '' : x).trim();
    if (!s) throw fail('Paste a receipt first.', 'EMPTY');
    const m = s.match(/[#&?]r=([A-Za-z0-9_-]+)/); if (m) s = m[1];
    if (s[0] === '{') { try { return JSON.parse(s); } catch (e) { throw fail('This looks like JSON but does not parse: ' + e.message.replace(/^JSON\.parse: /, ''), 'BAD_JSON'); } }
    if (/^[A-Za-z0-9_-]+$/.test(s)) { try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(unb64(s))); } catch (e) { throw fail('This code is not a Slatehood receipt (it does not decode to JSON). Was it cut short when copied?', 'BAD_CODE'); } }
    throw fail('This is not a receipt. Paste the JSON, the receipt code, or a /verify link.', 'BAD_INPUT');
  }
  const packReceipt = (r) => b64url(te.encode(JSON.stringify(r)));
  // → { ok, signer, agent, body, text, reason, extra }
  function verifyReceipt(x) {
    let r; try { r = readReceipt(x); } catch (e) { return { ok: false, reason: e.message, code: e.code }; }
    const out = { ok: false, receipt: r };
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { ...out, reason: 'A receipt is a JSON object.', code: 'BAD_SHAPE' };
    if (r.v !== 1) return { ...out, reason: 'Unknown receipt version (expected v: 1).', code: 'BAD_VERSION' };
    if (!isAddr(r.agent)) return { ...out, reason: 'The receipt does not name an agent address.', code: 'BAD_SHAPE' };
    if (!KIND.test(String(r.kind || ''))) return { ...out, reason: 'The receipt kind is missing or not a short lowercase word.', code: 'BAD_SHAPE' };
    if (typeof r.at !== 'string' || isNaN(Date.parse(r.at))) return { ...out, reason: 'The receipt time is missing or not a date.', code: 'BAD_SHAPE' };
    if (typeof r.sig !== 'string') return { ...out, reason: 'The receipt has no signature (sig).', code: 'NO_SIG' };
    let text; try { text = receiptText(r); } catch (e) { return { ...out, reason: e instanceof RangeError ? 'The receipt data is nested too deeply to check.' : e.message, code: 'BAD_SHAPE' }; }
    out.text = text; out.body = receiptBody(r); out.agent = checksum(r.agent);
    out.extra = Object.keys(r).filter((k) => !['v', 'agent', 'kind', 'data', 'at', 'sig'].includes(k));
    let signer; try { signer = recoverMessage(text, r.sig); } catch (e) { return { ...out, reason: e.message, code: e.code || 'BAD_SIG' }; }
    out.signer = signer;
    if (!sameAddr(signer, r.agent)) return { ...out, reason: `The signature is real math, but it was made by ${signer}, not by the agent this receipt names (${out.agent}). The receipt was changed after signing, or signed by another key.`, code: 'WRONG_SIGNER' };
    out.ok = true; return out;
  }

  /* ---------- Robinhood Chain RPC (public nodes, publicnode first) ---------- */
  const NODES = () => { const c = (G.SLATEHOOD && G.SLATEHOOD.rpc) || []; return c.length ? c.slice() : ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://robinhood.daybreak-rpc.network']; };
  let rid = 0;
  async function post(url, body, ms) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
      if (r.status === 429) throw fail('The chain node is busy (rate limit). Wait a few seconds.', 'RATE', { retryAfter: Number(r.headers.get('retry-after')) || 10 });
      if (!r.ok) throw fail('Chain node error ' + r.status + '.', 'HTTP', { status: r.status });
      return await r.json();
    } catch (e) { if (e && e.name === 'AbortError') throw fail('The chain node took too long to answer.', 'TIMEOUT'); throw e; }
    finally { clearTimeout(t); }
  }
  async function rpc(method, params, o = {}) {
    let last;
    for (const u of o.nodes || NODES()) {
      let j; try { j = await post(u, { jsonrpc: '2.0', id: ++rid, method, params: params || [] }, o.timeout || 15000); } catch (e) { last = e; continue; }
      if (j && j.error) throw fail(j.error.message || 'The chain node refused this call.', 'RPC', { rpc: j.error, node: u });
      if (!j || !('result' in j)) { last = fail('The chain node sent an empty answer.', 'EMPTY'); continue; }
      return j.result;
    }
    throw last || fail('No Robinhood Chain node answered. Check your connection.', 'NO_NODE');
  }
  const balance = async (addr) => big(await rpc('eth_getBalance', [addr, 'latest']));
  const nonce = async (addr) => big(await rpc('eth_getTransactionCount', [addr, 'pending']));
  async function fees() { // base fee of the next block (eth_feeHistory) + tip (eth_maxPriorityFeePerGas, 0 on this chain); max = 2 × base + tip
    const [fh, tip, gp] = await Promise.all([rpc('eth_feeHistory', ['0x4', 'latest', []]).catch(() => null), rpc('eth_maxPriorityFeePerGas', []).catch(() => '0x0'), rpc('eth_gasPrice', []).catch(() => null)]);
    const bases = fh && Array.isArray(fh.baseFeePerGas) ? fh.baseFeePerGas.map((x) => big(x)) : [];
    let base = bases.length ? bases[bases.length - 1] : gp != null ? big(gp) : null;
    if (base == null) throw fail('Could not read the gas price from Robinhood Chain.', 'NO_FEE');
    const t = big(tip || '0x0');
    return { baseFee: base, maxPriorityFeePerGas: t, maxFeePerGas: base * 2n + t };
  }
  async function estimateGas(tx) { return big(await rpc('eth_estimateGas', [{ from: tx.from, to: tx.to, value: qty(tx.value || 0n), data: tx.data || '0x' }])); }
  // a ready-to-sign type-2 tx from live chain data; cost.likely ≈ what is charged, cost.max = the most it can cost
  async function prepare({ from, to, value = 0n, data = '0x', gasBuffer = 115 }) {
    if (!isAddr(from) || !isAddr(to)) throw fail('Both addresses must be 0x + 40 hex characters.', 'BAD_ADDR');
    const [n, f, est] = await Promise.all([nonce(from), fees(), estimateGas({ from, to, value, data })]);
    let gas = (est * BigInt(gasBuffer)) / 100n; if (gas < 21000n) gas = 21000n;
    const tx = { chainId: CHAIN, nonce: n, maxPriorityFeePerGas: f.maxPriorityFeePerGas, maxFeePerGas: f.maxFeePerGas, gas, to: checksum(to), value: big(value), data };
    return { tx, est, baseFee: f.baseFee, cost: { likely: est * (f.baseFee + f.maxPriorityFeePerGas), max: gas * f.maxFeePerGas } };
  }
  async function sendRaw(raw) {
    const h = txHash(raw);
    try { const r = await rpc('eth_sendRawTransaction', [raw]); return r || h; }
    catch (e) { if (/already known|known transaction|already imported/i.test(e.message)) return h; throw e; }
  }
  async function waitReceipt(hash, o = {}) {
    const t0 = Date.now(), ms = o.timeout || 120000; let wait = 600;
    while (Date.now() - t0 < ms) {
      if (o.signal && o.signal.aborted) throw fail('Stopped waiting.', 'ABORT');
      try { const r = await rpc('eth_getTransactionReceipt', [hash]); if (r && r.blockNumber) return r; } catch (e) {}
      await new Promise((res) => setTimeout(res, wait)); wait = Math.min(3000, Math.round(wait * 1.4));
    }
    throw fail('No block yet after ' + Math.round(ms / 1000) + ' s. Check the explorer link: it may still land.', 'TIMEOUT');
  }
  // chain / node errors → one plain sentence
  function explain(e) {
    const m = String((e && (e.message || e.reason)) || e || '');
    if (/insufficient funds/i.test(m)) return 'The agent does not hold enough ETH for this amount plus gas.';
    if (/nonce too low/i.test(m)) return 'Another transaction from this agent used the same slot. Wait a few seconds and try again.';
    if (/replacement transaction underpriced/i.test(m)) return 'A transaction from this agent is still waiting. Wait for it to land, then try again.';
    if (/intrinsic gas too low|gas limit.*(low|exceed)/i.test(m)) return 'The gas limit was too low for this network. Try again: the estimate is refreshed each time.';
    if (/execution reverted|revert/i.test(m)) return 'The receiving address is a contract that refused this transfer.';
    if (/max fee per gas less than block base fee|fee cap/i.test(m)) return 'Gas got more expensive while you were reviewing. Try again for a fresh price.';
    return m.length > 220 ? m.slice(0, 220) + '…' : m || 'Something went wrong.';
  }

  /* ---------- the agent's face: a small kaomoji in white strokes on black, like the big one on /verify, drawn sharp at any size.
     Brackets, eyes, nose and mouth and their spacing come from keccak("slatehood-face:" + address), so an address always gets
     the same face everywhere. awake = full white + a white ring around it, blink = eyes shut + the ring dimmed,
     asleep (locked) = eyes shut, grey, no ring, 'slatehood:unmade' (no agent yet) = a faint grey outline face. ---------- */
  const FACE_N = 256;
  function faceSeed(addr) { return kec(te.encode('slatehood-face:' + String(addr || 'slatehood').toLowerCase())); }
  function face(addr, o = {}) { // kept for callers that want raw RGBA: renders the face at 48 px
    const cv = drawFace(document.createElement('canvas'), addr, o), n = 48, out = document.createElement('canvas');
    out.width = out.height = n; const cx = out.getContext('2d'); cx.drawImage(cv, 0, 0, n, n);
    return { n, data: cx.getImageData(0, 0, n, n).data };
  }
  function drawFace(cv, addr, o = {}) {
    const S = FACE_N; if (cv.width !== S) { cv.width = S; cv.height = S; }
    const s = faceSeed(addr), ghost = /unmade/.test(String(addr || ''));
    const cx = cv.getContext('2d'); cx.clearRect(0, 0, S, S);
    const C = S / 2, R = S * 0.4, TAU = Math.PI * 2;
    const k = (i) => s[i % 32] / 255;
    const awake = !ghost && !!o.awake && !o.blink, blink = !ghost && !!o.awake && !!o.blink, shut = !ghost && !awake;
    const ink = ghost ? 'rgba(248, 243, 198, 0.38)' : awake || blink ? '#F8F3C6' : 'rgba(248, 243, 198, 0.6)';
    cx.fillStyle = '#000000'; cx.fillRect(0, 0, S, S);
    // the ring: only while the agent is unlocked (one hard-edged radial band just outside the face)
    if (awake || blink) {
      const a = awake ? 1 : 0.45, g = cx.createRadialGradient(C, C, R * 0.86, C, C, R * 1.24);
      g.addColorStop(0, 'rgba(248, 243, 198, 0)'); g.addColorStop(0.42, 'rgba(248, 243, 198, 0)'); g.addColorStop(0.42, `rgba(248, 243, 198, ${a})`);
      g.addColorStop(0.5, `rgba(248, 243, 198, ${a})`); g.addColorStop(0.5, 'rgba(248, 243, 198, 0)'); g.addColorStop(1, 'rgba(248, 243, 198, 0)');
      cx.fillStyle = g; cx.fillRect(0, 0, S, S);
    } else { cx.beginPath(); cx.arc(C, C, R * 1.04, 0, TAU); cx.lineWidth = 1.5; cx.strokeStyle = 'rgba(248, 243, 198, 0.22)'; cx.stroke(); }
    cx.strokeStyle = ink; cx.fillStyle = ink; cx.lineWidth = S * 0.042; cx.lineCap = 'butt'; cx.lineJoin = 'round';
    const W = R * (0.74 + k(9) * 0.06);                              // half width of the brackets
    const ey = C - R * (0.16 + k(7) * 0.12), ex = R * (0.3 + k(8) * 0.1), er = R * (0.1 + k(10) * 0.04);
    const my = C + R * (0.3 + k(11) * 0.1), mw = R * (0.16 + k(12) * 0.1);
    const brk = ghost ? 0 : s[2] % 3, eye = ghost ? 0 : s[3] % 5, mouth = ghost ? 2 : s[5] % 5, nose = !ghost && s[6] % 3 === 0;
    // brackets: ( ) · [ ] · ⸨ ⸩ (double round)
    const paren = (x, d, sh = 1) => { cx.beginPath(); cx.moveTo(x + d * R * 0.2 * sh, C - R * 0.78); cx.bezierCurveTo(x - d * R * 0.12, C - R * 0.42, x - d * R * 0.12, C + R * 0.42, x + d * R * 0.2 * sh, C + R * 0.78); cx.stroke(); };
    for (const d of [-1, 1]) {
      const x = C + d * W;
      if (brk === 0) paren(x, -d);
      else if (brk === 1) { cx.beginPath(); cx.moveTo(x - d * R * 0.16, C - R * 0.64); cx.lineTo(x, C - R * 0.64); cx.lineTo(x, C + R * 0.64); cx.lineTo(x - d * R * 0.16, C + R * 0.64); cx.stroke(); }
      else { paren(x, -d); paren(x - d * R * 0.14, -d, 0.6); }
    }
    // eyes: o · • · ^ · ᵔ (arch + ring) · > < ; shut eyes are a short downward arc
    for (const d of [-1, 1]) {
      const x = C + d * ex;
      cx.beginPath();
      if (shut || blink) { cx.arc(x, ey - er * 0.6, er * 1.2, Math.PI * 0.2, Math.PI * 0.8); cx.stroke(); continue; }
      if (eye === 0) { cx.arc(x, ey, er, 0, TAU); cx.stroke(); }
      else if (eye === 1) { cx.arc(x, ey, er * 0.9, 0, TAU); cx.fill(); }
      else if (eye === 2) { cx.moveTo(x - er * 1.2, ey + er * 0.7); cx.lineTo(x, ey - er * 0.7); cx.lineTo(x + er * 1.2, ey + er * 0.7); cx.stroke(); }
      else if (eye === 3) { cx.arc(x - er * 0.6, ey + er * 0.2, er * 1.3, Math.PI * 1.15, Math.PI * 1.75); cx.stroke(); cx.beginPath(); cx.arc(x + er * 0.5, ey + er * 0.1, er * 0.7, 0, TAU); cx.stroke(); }
      else { cx.moveTo(x - d * er, ey - er * 0.8); cx.lineTo(x + d * er * 0.6, ey); cx.lineTo(x - d * er, ey + er * 0.8); cx.stroke(); }
    }
    // nose: the hook from the /verify face
    if (nose) { cx.beginPath(); cx.moveTo(C, ey - er); cx.lineTo(C, my - R * 0.3); cx.quadraticCurveTo(C + R * 0.14, my - R * 0.24, C + R * 0.1, my - R * 0.12); cx.stroke(); }
    // mouth: ω · ‿ · _ · o · v
    cx.beginPath();
    if (mouth === 0) { cx.arc(C - mw * 0.5, my - mw * 0.1, mw * 0.5, 0, Math.PI); cx.stroke(); cx.beginPath(); cx.arc(C + mw * 0.5, my - mw * 0.1, mw * 0.5, 0, Math.PI); cx.stroke(); }
    else if (mouth === 1) { cx.arc(C, my - mw * 0.6, mw, Math.PI * 0.18, Math.PI * 0.82); cx.stroke(); }
    else if (mouth === 2) { cx.moveTo(C - mw, my); cx.lineTo(C + mw, my); cx.stroke(); }
    else if (mouth === 3) { cx.arc(C, my, mw * 0.42, 0, TAU); cx.stroke(); }
    else { cx.moveTo(C - mw * 0.7, my - mw * 0.35); cx.lineTo(C, my + mw * 0.35); cx.lineTo(C + mw * 0.7, my - mw * 0.35); cx.stroke(); }
    return cv;
  }
  function faceUrl(addr, size = 96, o) { // PNG data URL at any size
    const src = drawFace(document.createElement('canvas'), addr, o), out = document.createElement('canvas');
    out.width = out.height = size; const cx = out.getContext('2d'); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high'; cx.drawImage(src, 0, 0, size, size); return out.toDataURL('image/png');
  }

  G.SK = {
    CHAIN, ITER, ITER_MIN, ETH, face, drawFace, faceUrl,
    hex, bytes, concat, rlp, kec, b64, unb64, b64url, big, qty,
    newKey, isKey, address, checksum, isAddr, validChecksum, sameAddr,
    hashMessage, signMessage, recoverMessage, verifyMessage, splitSig, recoverHash,
    serializeTx, txSigningHash, signTx, txHash,
    parseEth, fmtEth, normRules, checkSpend,
    encrypt, decrypt,
    canon, makeReceipt, readReceipt, verifyReceipt, receiptText, packReceipt,
    rpc, balance, nonce, fees, estimateGas, prepare, sendRaw, waitReceipt, explain, nodes: NODES,
  };
})();
