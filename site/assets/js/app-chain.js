/* SLATEHOOD app — Robinhood Chain plumbing (window.BC): JSON-RPC straight to the public nodes (publicnode first: the official
   host is DNS-blocked by some ISPs), ABI helpers, Multicall3 balances, receipts, USD prices and the LI.FI client.
   Read-only: every transaction is signed by the user's own wallet (wallet.js). Needs /vendor/noble.js (keccak) + app-util.js. */
(() => {
  'use strict';
  const X = window.BX, N = window.QHNoble, CFG = X.CFG;
  const { keccak_256, bytesToHex, hexToBytes, utf8ToBytes } = N;
  const CHAIN = 4663, CHAIN_HEX = '0x1237';
  const PUBLIC = (CFG.rpc && CFG.rpc.length ? CFG.rpc : ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org']).slice(0, 3);
  const MC3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

  /* ---------- bytes ---------- */
  const strip = (x) => String(x).replace(/^0x/i, '');
  const by = (x) => (x instanceof Uint8Array ? x : hexToBytes(strip(x).length % 2 ? '0' + strip(x) : strip(x)));
  const kec = (b) => keccak_256(b instanceof Uint8Array ? b : by(b));
  const big = (h) => { try { return h == null || h === '0x' || h === '' ? 0n : BigInt(h); } catch (e) { return 0n; } };
  const qty = (v) => '0x' + BigInt(v).toString(16);
  const w32 = (v) => BigInt(v).toString(16).padStart(64, '0');
  const wAddr = (a) => strip(a).toLowerCase().padStart(64, '0');
  function checksum(addr) {
    const a = strip(addr).toLowerCase(), h = bytesToHex(kec(utf8ToBytes(a)));
    let o = '0x'; for (let i = 0; i < 40; i++) o += parseInt(h[i], 16) >= 8 ? a[i].toUpperCase() : a[i]; return o;
  }
  const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || '').trim());
  const validChecksum = (a) => { a = String(a || '').trim(); if (!isAddr(a)) return false; const b = strip(a); return b === b.toLowerCase() || b === b.toUpperCase() || checksum(a) === a; };

  /* ---------- ERC-20 calldata ---------- */
  const ERC = {
    balanceOf: (o) => '0x70a08231' + wAddr(o),
    allowance: (o, s) => '0xdd62ed3e' + wAddr(o) + wAddr(s),
    approve: (s, v) => '0x095ea7b3' + wAddr(s) + w32(v),
    decimals: '0x313ce567', symbol: '0x95d89b41', totalSupply: '0x18160ddd',
  };

  /* ---------- RPC (public nodes, first that answers) ---------- */
  let rid = 0, lastNode = null;
  async function post(url, body, ms = 20000) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, cache: 'no-store' });
      if (r.status === 429) { const e = new Error('The chain node is rate limiting. Wait a few seconds.'); e.code = 'RATE'; e.retryAfter = Number(r.headers.get('retry-after')) || 10; throw e; }
      if (!r.ok) { const e = new Error('Chain node error ' + r.status); e.status = r.status; throw e; }
      return await r.json();
    } finally { clearTimeout(t); }
  }
  async function rpcBatch(calls) {
    let last;
    for (const u of PUBLIC) {
      try {
        const body = calls.map((c) => ({ jsonrpc: '2.0', id: ++rid, method: c.method, params: c.params || [] }));
        const j = await post(u, body.length === 1 ? body[0] : body);
        const arr = Array.isArray(j) ? j : [j];
        const byId = new Map(arr.map((x) => [x && x.id, x]));
        lastNode = u;
        return body.map((b) => byId.get(b.id) || { error: { message: 'no answer' } });
      } catch (e) { last = e; }
    }
    throw last || new Error('No Robinhood Chain node answered.');
  }
  async function rpc(method, params) {
    const [x] = await rpcBatch([{ method, params }]);
    if (x.error) { const e = new Error(x.error.message || 'RPC error'); e.rpc = x.error; e.data = x.error.data; throw e; }
    return x.result;
  }

  /* ---------- Multicall3 aggregate3((address,bool,bytes)[]) ---------- */
  function encAggregate3(calls) {
    const n = calls.length, heads = [], tails = [];
    let off = n * 32;
    for (const c of calls) {
      const data = strip(c.data), len = data.length / 2, padded = data.padEnd(Math.ceil(len / 32) * 64, '0');
      const t = wAddr(c.target) + w32(c.allowFailure === false ? 0 : 1) + w32(96) + w32(len) + padded;
      heads.push(w32(off)); tails.push(t); off += t.length / 2;
    }
    return '0x82ad56cb' + w32(32) + w32(n) + heads.join('') + tails.join('');
  }
  function decAggregate3(ret) {
    const h = strip(ret), word = (i) => h.slice(i * 2, i * 2 + 64), at = (i) => Number(BigInt('0x' + word(i)));
    const base = at(0), n = at(base), out = [];
    for (let k = 0; k < n; k++) {
      const p = base + 32 + at(base + 32 + k * 32);
      const ok = BigInt('0x' + word(p)) === 1n, bo = p + at(p + 32), len = at(bo);
      out.push({ ok, data: '0x' + h.slice((bo + 32) * 2, (bo + 32 + len) * 2) });
    }
    return out;
  }
  async function multicall(calls, chunk = 300) {
    const parts = []; for (let i = 0; i < calls.length; i += chunk) parts.push(calls.slice(i, i + chunk));
    const res = await rpcBatch(parts.map((p) => ({ method: 'eth_call', params: [{ to: MC3, data: encAggregate3(p) }, 'latest'] })));
    const out = [];
    res.forEach((x) => { if (x.error || !x.result) throw new Error((x.error && x.error.message) || 'Multicall failed'); out.push(...decAggregate3(x.result)); });
    return out;
  }
  // ETH + USDG + every stock token for some owners → { owner: { eth, t: { token: bigint } } } (zero balances left out)
  async function balances(owners, tokens) {
    tokens = tokens || X.TOKENS.filter((t) => !t.native).map((t) => t.a);
    const calls = [];
    for (const o of owners) {
      calls.push({ target: MC3, data: '0x4d2301cc' + wAddr(o) });
      for (const t of tokens) calls.push({ target: t, data: ERC.balanceOf(o) });
    }
    const res = await multicall(calls);
    const out = {}; let i = 0;
    for (const o of owners) {
      const e = res[i++]; const row = { eth: e && e.ok ? big(e.data) : 0n, t: {} };
      for (const t of tokens) { const r = res[i++]; if (r && r.ok && r.data.length >= 66) { const v = big(r.data.slice(0, 66)); if (v > 0n) row.t[t] = v; } }
      out[o.toLowerCase()] = row;
    }
    return out;
  }
  async function receipt(hash, ms = 180000) {
    const t0 = Date.now(); let wait = 700;
    while (Date.now() - t0 < ms) {
      try { const r = await rpc('eth_getTransactionReceipt', [hash]); if (r && r.blockNumber) return r; } catch (e) {}
      await X.sleep(wait); wait = Math.min(3000, wait * 1.4);
    }
    const e = new Error('Still waiting for the block after ' + Math.round(ms / 1000) + ' s. Check the explorer link.'); e.code = 'TIMEOUT'; throw e;
  }

  /* ---------- USD prices (LI.FI token list, from the browser) ---------- */
  let P = { t: 0, v: null }, pLoad = null;
  async function prices(force) {
    if (!force && P.v && Date.now() - P.t < 120000) return P.v;
    if (pLoad) return pLoad;
    pLoad = (async () => {
      try {
        const j = await lifiGet('/tokens?chains=4663');
        const list = ((j.tokens || {})['4663'] || []), v = {};
        for (const t of list) { const p = Number(t.priceUSD); if (p > 0) v[t.address.toLowerCase()] = p; }
        P = { t: Date.now(), v };
      } catch (e) {}
      return P.v || {};
    })().finally(() => { pLoad = null; });
    return pLoad;
  }
  const priceOf = (addr) => (P.v ? P.v[String(addr).toLowerCase()] || 0 : 0);

  /* ---------- LI.FI (quotes, status) ---------- */
  const LIFI = 'https://li.quest/v1';
  async function lifiGet(path, o = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), o.timeout || 30000);
    if (o.signal) o.signal.addEventListener('abort', () => ctl.abort());
    try {
      const r = await fetch(LIFI + path, { signal: ctl.signal, cache: 'no-store' });
      let j = null; try { j = await r.json(); } catch (e) {}
      if (r.status === 429) { const e = new Error('Price requests are rate limited right now. Try again in a minute.'); e.code = 'RATE'; e.status = 429; e.retryAfter = Math.min(600, Number(r.headers.get('retry-after')) || 60); throw e; }
      if (!r.ok) { const e = new Error((j && (j.message || (j.error && j.error.message))) || 'LI.FI error ' + r.status); e.status = r.status; e.body = j; throw e; }
      return j;
    } finally { clearTimeout(t); }
  }
  const lifi = {
    quote: (q, o) => lifiGet('/quote?' + new URLSearchParams({ integrator: 'slatehood', ...q }).toString(), o),
    status: (q) => lifiGet('/status?' + new URLSearchParams(q).toString()),
  };
  function lifiError(e) {
    const b = e && e.body, m = (b && b.message) || (e && e.message) || '';
    if (e && e.code === 'RATE') return e.message;
    if (e && e.name === 'AbortError') return 'LI.FI took too long to answer. Try again.';
    if (/no available quotes|no route|NotFoundError|1002/i.test(m) || (e && e.status === 404)) return 'No route for this pair and amount right now. Try a different amount or token.';
    if (/amount.*too low|too small|minimum/i.test(m)) return 'The amount is too small for any route. Try a bigger amount.';
    return m ? m.slice(0, 200) : 'No quote right now.';
  }

  window.BC = { CHAIN, CHAIN_HEX, MC3, PUBLIC, rpc, rpcBatch, multicall, balances, ERC, checksum, isAddr, validChecksum, by, kec, big, qty, w32, wAddr, strip,
    receipt, prices, priceOf, lifi, lifiGet, lifiError, encAggregate3, decAggregate3, node: () => lastNode };
})();
