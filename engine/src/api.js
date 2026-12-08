/* SLATEHOOD engine · accounts (wallet sign-in), me, plans, tier, stats, a small read-only MCP server and the router. */

// ---------------- accounts ----------------
function originOk(request) { const o = request.headers.get('origin'); return !o || ORIGINS.some((re) => re.test(o)); }
function siteDomain(env, request) { const o = request.headers.get('origin'); if (o && ORIGINS.some((re) => re.test(o))) return new URL(o).host; return env.SITE_DOMAIN || 'slatehood.xyz'; }
async function apiNonce(env, request, body, ctx) {
  limit('nonce|' + clientIp(request), 12, 60000);
  const addr = lowAddr(body && body.address);
  if (!addr) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.');
  const purpose = body && body.purpose === 'link' ? 'link' : 'signin';
  let acct = null;
  if (purpose === 'link') acct = (await session(env, request)).acct;
  const nonce = randHex(16), now = nowS();
  const message = purpose === 'link'
    ? `Link this wallet to Slatehood account ${acct}.\n\nAddress: ${addr}\nNonce: ${nonce}\nIssued at: ${isoOf(now)}\n\nSigning proves you own this wallet. It costs nothing and moves nothing.`
    : `${siteDomain(env, request)} wants you to sign in to Slatehood with your wallet.\n\nAddress: ${addr}\nNonce: ${nonce}\nIssued at: ${isoOf(now)}\n\nSigning proves you own this wallet. It costs nothing and moves nothing.`;
  await env.DB.prepare('INSERT INTO nonces (nonce, address, purpose, acct, msg, issued) VALUES (?, ?, ?, ?, ?, ?)').bind(nonce, addr, purpose, acct, message, now).run();
  if (Math.random() < 0.05) ctx.waitUntil(gc(env));
  return { message, nonce, expiresIn: 600 };
}
// housekeeping: expired nonces and follow-up tickets, usage rows older than 3 days
async function gc(env) {
  const old = utcDay(nowS() - 3 * DAY);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM nonces WHERE issued < ?').bind(nowS() - 3600),
    env.DB.prepare('DELETE FROM followups WHERE issued < ?').bind(nowS() - 3600),
    env.DB.prepare('DELETE FROM usage WHERE day < ?').bind(old),
  ]).catch(() => {});
}
async function useNonce(env, body, purpose) {
  const addr = lowAddr(body && body.address), nonce = String((body && body.nonce) || ''), sig = String((body && body.signature) || '');
  if (!addr) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.');
  if (!/^[0-9a-f]{32}$/.test(nonce)) throw new HErr(400, 'bad_nonce', 'nonce is missing. Ask /api/auth/nonce first.');
  const row = await env.DB.prepare('DELETE FROM nonces WHERE nonce = ? RETURNING address, purpose, acct, msg, issued').bind(nonce).first();
  if (!row) throw new HErr(400, 'bad_nonce', 'This nonce is unknown or already used. Ask for a new one.');
  if (row.address !== addr || row.purpose !== purpose) throw new HErr(400, 'bad_nonce', 'This nonce was issued for another address or purpose.');
  if (nowS() - row.issued > 600) throw new HErr(400, 'nonce_expired', 'This message expired. Ask for a new one.');
  let signer;
  try { signer = recoverSigner(row.msg, sig); } catch (e) { if (e instanceof HErr) throw e; throw new HErr(400, 'bad_signature', 'The signature could not be read.'); }
  if (signer.toLowerCase() !== addr) throw new HErr(401, 'signature_mismatch', 'The signature was made by another wallet.');
  return { addr, acct: row.acct };
}
async function accountOut(env, acct, current) {
  const ws = await walletsOf(env, acct);
  return { id: acct, wallets: ws.map((w) => ({ address: w.addr, linkedAt: w.linked, current: w.addr === current })) };
}
async function apiVerify(env, request, body, ctx) {
  limit('verify|' + clientIp(request), 12, 60000);
  const { addr } = await useNonce(env, body, 'signin');
  const now = nowS();
  let w = await env.DB.prepare('SELECT acct FROM wallets WHERE addr = ?').bind(addr).first();
  if (!w) {
    const acct = randHex(5);
    await env.DB.batch([env.DB.prepare('INSERT INTO accounts (id, created, sv) VALUES (?, ?, 0)').bind(acct, now), env.DB.prepare('INSERT INTO wallets (addr, acct, linked) VALUES (?, ?, ?)').bind(addr, acct, now)]);
    w = { acct };
  }
  const a = await env.DB.prepare('SELECT sv FROM accounts WHERE id = ?').bind(w.acct).first();
  const tok = await issueToken(env, w.acct, addr, a ? a.sv : 0);
  const plan = await planOf(env, w.acct).catch(() => null);
  bump(env, ctx, ['signins']);
  return { token: tok.token, expiresAt: tok.exp, address: addr, account: await accountOut(env, w.acct, addr), plan, limits: LIMITS[(plan && plan.tier) || 'free'] };
}
async function apiLogout(env, request) {
  const s = await session(env, request);
  await env.DB.prepare('UPDATE accounts SET sv = sv + 1 WHERE id = ?').bind(s.acct).run();
  return { ok: true };
}
async function apiMe(env, request) {
  const s = await session(env, request);
  const [plan, asks, acc] = await Promise.all([
    planOf(env, s.acct).catch((e) => ({ tier: 'free', live: false, error: e.message })),
    env.DB.prepare('SELECT n FROM usage WHERE k = ?').bind(`q|asks|a:${s.acct}|${utcDay()}`).first(),
    accountOut(env, s.acct, s.addr),
  ]);
  const limits = LIMITS[plan.tier] || LIMITS.free;
  return { account: acc, address: s.addr, sessionExpiresAt: s.exp, plan, limits, usage: { asks: Math.min(limits.asks, asks ? asks.n : 0), day: utcDay(), resetsAt: nextMidnight() } };
}
async function apiLink(env, request, body) {
  const s = await session(env, request);
  limit('link|' + s.acct, 10, 60000);
  const { addr, acct } = await useNonce(env, body, 'link');
  if (acct !== s.acct) throw new HErr(400, 'bad_nonce', 'This link message was made for another account.');
  const w = await env.DB.prepare('SELECT acct FROM wallets WHERE addr = ?').bind(addr).first();
  if (w && w.acct !== s.acct) throw new HErr(409, 'wallet_taken', 'This wallet is already linked to another Slatehood account. Unlink it there first.');
  if (!w) {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM wallets WHERE acct = ?').bind(s.acct).first();
    if ((n.n || 0) >= 10) throw new HErr(400, 'too_many_wallets', 'An account can link up to 10 wallets.');
    await env.DB.prepare('INSERT INTO wallets (addr, acct, linked) VALUES (?, ?, ?)').bind(addr, s.acct, nowS()).run();
  }
  const plan = await planOf(env, s.acct, true).catch(() => null);
  return { wallets: (await accountOut(env, s.acct, s.addr)).wallets, plan };
}
async function apiUnlink(env, request, body) {
  const s = await session(env, request);
  const addr = lowAddr(body && body.address);
  if (!addr) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.');
  if (addr === s.addr) throw new HErr(400, 'current_wallet', 'You are signed in with this wallet, so it cannot be unlinked now. Sign in with another linked wallet first.');
  const r = await env.DB.prepare('DELETE FROM wallets WHERE addr = ? AND acct = ?').bind(addr, s.acct).run();
  if (!r.meta || !r.meta.changes) throw new HErr(404, 'not_found', 'This wallet is not linked to your account.');
  const plan = await planOf(env, s.acct, true).catch(() => null);
  return { wallets: (await accountOut(env, s.acct, s.addr)).wallets, plan };
}
async function apiPlans(env) {
  const cfg = await siteCfg(env);
  return {
    token: 'SLATEHOOD', ca: cfg.ca, live: !!cfg.ca, holderMin: cfg.holderMin, proMin: cfg.proMin,
    tiers: [{ id: 'free', min: 0, limits: LIMITS.free }, { id: 'holder', min: cfg.holderMin, limits: LIMITS.holder }, { id: 'pro', min: cfg.proMin, limits: LIMITS.pro }],
    visitor: VISITOR,
    note: cfg.ca ? 'Holding is enough, no staking. Your $SLATEHOOD balance is summed over every wallet linked to your account, read on Robinhood Chain and refreshed every 10 minutes.' : 'The $SLATEHOOD contract is not deployed yet, so every account is on Free.',
  };
}
const tierMemo = new Map();
async function apiTier(env, addr) {
  const hit = tierMemo.get(addr);
  if (hit && Date.now() - hit.t < 60000) return hit.v;
  const p = await readPlan(env, [addr]);
  const v = { address: addr, tier: p.tier, balance: p.balance, live: p.live, ca: p.ca, holderMin: p.holderMin, proMin: p.proMin, block: p.block, note: p.note };
  tierMemo.set(addr, { t: Date.now(), v }); if (tierMemo.size > 500) tierMemo.clear();
  return v;
}

// ---------------- stats (public counters) ----------------
async function apiStats(env) {
  const day = utcDay();
  const [tot, today, ai, acc] = await Promise.all([
    env.DB.prepare('SELECT k, n FROM counters').all(),
    env.DB.prepare('SELECT k, n FROM usage WHERE day = ? AND k LIKE ?').bind(day, 'c|%').all(),
    env.DB.prepare('SELECT n FROM usage WHERE k = ?').bind('ai|' + day).first(),
    env.DB.prepare('SELECT COUNT(*) AS n FROM accounts').first(),
  ]);
  const T = Object.fromEntries((tot.results || []).map((r) => [r.k, r.n])), D = Object.fromEntries((today.results || []).map((r) => [r.k.split('|')[1], r.n]));
  const c = (k) => ({ total: T[k] || 0, today: D[k] || 0 });
  return { ok: true, now: nowS(), day, asksAnswered: c('asks'), xraysExplained: c('xrays'), voicesPlayed: c('voices'), signIns: c('signins'), accounts: acc ? acc.n : 0,
    ai: { neuronsToday: ai ? ai.n : 0, budget: AI_DAY_BUDGET, model: AI_BIG, fallback: AI_SMALL, voice: TTS[0].model + ':' + TTS[0].voice } };
}

// ---------------- MCP (JSON-RPC 2.0 over HTTP), read-only ----------------
const MCP_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const A_PROP = { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' };
const MCP_TOOLS = [
  { name: 'balance', title: 'Balance', description: 'ETH balance of an address on Robinhood Chain (chain 4663), plus one ERC-20 balance when `token` is given. Read with eth_getBalance / balanceOf at the latest block.', inputSchema: { type: 'object', properties: { address: { ...A_PROP, description: 'Wallet or contract address' }, token: { ...A_PROP, description: 'Optional ERC-20 token address' } }, required: ['address'], additionalProperties: false } },
  { name: 'tx', title: 'Transaction', description: 'A Robinhood Chain transaction by hash: status, block, time (UTC), from, to, value, fee, and ERC-20 Transfer logs.', inputSchema: { type: 'object', properties: { hash: { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' } }, required: ['hash'], additionalProperties: false } },
  { name: 'token', title: 'Token facts', description: 'Name, symbol, decimals and total supply of an ERC-20 token on Robinhood Chain, read with eth_call. (The full launch X-ray runs in the browser at slatehood.xyz/app#xray.)', inputSchema: { type: 'object', properties: { ca: { ...A_PROP, description: 'Token contract address' } }, required: ['ca'], additionalProperties: false } },
  { name: 'plans', title: 'Slatehood plans', description: 'Slatehood tiers, daily question limits and the $SLATEHOOD contract address when it exists.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'stats', title: 'Slatehood counters', description: 'Public counters: questions answered, X-rays explained, voice lines played.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
];
const ERC20_STR = (h) => {
  try {
    const s = String(h || '').replace(/^0x/, '');
    if (s.length < 64) return null;
    if (s.length === 64) return new TextDecoder().decode(Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)).filter((x) => x))).trim() || null;
    const len = parseInt(s.slice(64, 128), 16); if (!(len > 0 && len < 200)) return null;
    return new TextDecoder().decode(Uint8Array.from(s.slice(128, 128 + len * 2).match(/../g).map((x) => parseInt(x, 16)))).replace(/[\u0000-\u001f]/g, '').trim() || null;
  } catch (e) { return null; }
};
async function tokenFacts(ca) {
  const { out } = await rpcBatch([
    { method: 'eth_call', params: [{ to: ca, data: '0x06fdde03' }, 'latest'] }, { method: 'eth_call', params: [{ to: ca, data: '0x95d89b41' }, 'latest'] },
    { method: 'eth_call', params: [{ to: ca, data: '0x313ce567' }, 'latest'] }, { method: 'eth_call', params: [{ to: ca, data: '0x18160ddd' }, 'latest'] },
    { method: 'eth_getCode', params: [ca, 'latest'] },
  ], { partial: true });
  const isContract = !!(out[4] && out[4] !== '0x' && !/^0xef0100/i.test(out[4]));
  const dec = out[2] && out[2] !== '0x' ? Number(bigOf(out[2])) : null;
  const sup = out[3] && out[3] !== '0x' ? bigOf(out[3]) : null;
  const v = { ca, contract: isContract, name: ERC20_STR(out[0]), symbol: ERC20_STR(out[1]), decimals: dec, totalSupply: sup != null && dec != null && dec <= 36 ? units(sup, dec) : undefined };
  return clean(v) || { ca };
}
async function mcpTool(env, name, args) {
  args = args || {};
  if (name === 'plans') return apiPlans(env);
  if (name === 'stats') { const s = await apiStats(env); return { asksAnswered: s.asksAnswered, xraysExplained: s.xraysExplained, voicesPlayed: s.voicesPlayed }; }
  if (name === 'token') { const ca = lowAddr(args.ca); if (!ca) throw new HErr(400, 'bad_address', 'ca must be 0x followed by 40 hex characters.'); return tokenFacts(ca); }
  if (name === 'balance') {
    const a = lowAddr(args.address), t = args.token ? lowAddr(args.token) : null;
    if (!a || (args.token && !t)) throw new HErr(400, 'bad_address', 'address (and token) must be 0x followed by 40 hex characters.');
    const calls = [{ method: 'eth_getBalance', params: [a, 'latest'] }, { method: 'eth_blockNumber', params: [] }];
    if (t) calls.push({ method: 'eth_call', params: [{ to: t, data: '0x70a08231' + pad32(a) }, 'latest'] }, { method: 'eth_call', params: [{ to: t, data: '0x313ce567' }, 'latest'] }, { method: 'eth_call', params: [{ to: t, data: '0x95d89b41' }, 'latest'] });
    const { out } = await rpcBatch(calls, { partial: true });
    const v = { address: a, block: out[1] ? Number(bigOf(out[1])) : undefined, eth: out[0] ? units(bigOf(out[0]), 18) : undefined };
    if (t) { const dec = out[3] && out[3] !== '0x' ? Number(bigOf(out[3])) : null; v.token = { ca: t, symbol: ERC20_STR(out[4]), balance: out[2] && dec != null && dec <= 36 ? units(bigOf(out[2]), dec) : undefined }; }
    return clean(v) || { address: a };
  }
  if (name === 'tx') {
    const h = String(args.hash || '').toLowerCase(); if (!HASH_RE.test(h)) throw new HErr(400, 'bad_hash', 'hash must be 0x followed by 64 hex characters.');
    const { out } = await rpcBatch([{ method: 'eth_getTransactionReceipt', params: [h] }, { method: 'eth_getTransactionByHash', params: [h] }], { partial: true });
    const rc = out[0], tx = out[1];
    if (!rc && !tx) return { hash: h, found: false };
    let at;
    if (rc && rc.blockNumber) { try { const b = await rpcBatch([{ method: 'eth_getBlockByNumber', params: [rc.blockNumber, false] }]); at = isoOf(Number(bigOf(b.out[0].timestamp))); } catch (e) {} }
    const TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
    const transfers = ((rc && rc.logs) || []).filter((l) => l.topics && l.topics[0] === TOPIC && l.topics.length === 3).slice(0, 12)
      .map((l) => ({ token: l.address.toLowerCase(), from: '0x' + l.topics[1].slice(26), to: '0x' + l.topics[2].slice(26), raw: bigOf(l.data).toString() }));
    const gas = rc ? bigOf(rc.gasUsed) * bigOf(rc.effectiveGasPrice || (tx && tx.gasPrice)) : null;
    return clean({ hash: h, found: true, status: rc ? (rc.status === '0x1' ? 'success' : 'failed') : 'pending', block: rc ? Number(bigOf(rc.blockNumber)) : undefined, time: at,
      from: tx && tx.from, to: tx && tx.to, valueEth: tx ? units(bigOf(tx.value), 18) : undefined, feeEth: gas != null ? units(gas, 18) : undefined, logs: rc ? rc.logs.length : undefined, transfers });
  }
  throw new HErr(400, 'unknown_tool', 'Unknown tool: ' + name);
}
async function mcpOne(env, msg) {
  const id = msg && msg.id !== undefined ? msg.id : null, isNote = !msg || msg.id === undefined;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  const bad = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return isNote ? null : bad(-32600, 'Invalid request');
  if (isNote) return null;
  const p = msg.params || {};
  switch (msg.method) {
    case 'initialize':
      return ok({ protocolVersion: MCP_VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : MCP_VERSIONS[0], capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'slatehood', title: 'Slatehood', version: '1.0.0' },
        instructions: 'Read-only tools for Robinhood Chain (chain id 4663): balances, transactions and token facts read from public RPC, plus Slatehood plans and counters. Nothing is signed or sent.' });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: MCP_TOOLS });
    case 'tools/call': {
      const name = String(p.name || '');
      if (!MCP_TOOLS.some((t) => t.name === name)) return bad(-32602, 'Unknown tool: ' + name);
      try {
        const data = await mcpTool(env, name, p.arguments);
        return ok({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: false });
      } catch (e) {
        const m = e instanceof HErr ? e.message : 'The tool failed: ' + String((e && e.message) || e).slice(0, 160);
        return ok({ content: [{ type: 'text', text: m }], isError: true });
      }
    }
    case 'resources/list': return ok({ resources: [] });
    case 'prompts/list': return ok({ prompts: [] });
    default: return bad(-32601, 'Method not found: ' + msg.method);
  }
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, accept, mcp-session-id, mcp-protocol-version', 'access-control-expose-headers': 'mcp-session-id' };
async function mcp(env, request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method === 'GET') return J({ name: 'slatehood', transport: 'Streamable HTTP (JSON responses only)', post: 'JSON-RPC 2.0: initialize, tools/list, tools/call', tools: MCP_TOOLS.map((t) => t.name) }, 405, { ...CORS, allow: 'POST, OPTIONS' });
  if (request.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return J({ error: { code: 'method_not_allowed', message: 'POST JSON-RPC to /mcp.' } }, 405, CORS);
  limit('mcp|' + clientIp(request), 60, 60000);
  const t = await request.text();
  if (t.length > 16384) return J({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413, CORS);
  const body = jp(t, undefined);
  if (body === undefined) return J({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400, CORS);
  const list = Array.isArray(body) ? body.slice(0, 10) : [body];
  const out = (await Promise.all(list.map((m) => mcpOne(env, m)))).filter(Boolean);
  const h = { ...CORS }; if (list.some((m) => m && m.method === 'initialize')) h['mcp-session-id'] = randHex(16);
  if (!out.length) return new Response(null, { status: 202, headers: h });
  return J(Array.isArray(body) ? out : out[0], 200, h);
}

// ---------------- public agent profiles: an agent publishes its OWN signed receipts, anyone re-checks them ----------------
// POST /api/agent/publish {receipts:[…]} needs one "profile" receipt signed in the last 15 min (the key holder's consent, and the
// display name). Every receipt is re-verified here (canonical JSON, EIP-191, signer = the agent it names) before it is stored;
// browsers re-verify again on the profile page. POST /api/agent/unpublish {receipt} with a fresh "unpublish" receipt removes it all.
const SY_KIND = /^[a-z][a-z0-9_-]{0,23}$/, SY_MAX = 300, SY_FRESH = 15 * 60;
const SECP_HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;
function canonJ(v) {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'number': if (!Number.isFinite(v)) throw new HErr(400, 'bad_receipt', 'A receipt cannot hold NaN or Infinity.'); return JSON.stringify(v);
    case 'string': case 'boolean': return JSON.stringify(v);
    case 'object':
      if (Array.isArray(v)) return '[' + v.map((x) => (x === undefined || typeof x === 'function' ? 'null' : canonJ(x))).join(',') + ']';
      return '{' + Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== 'function').sort().map((k) => JSON.stringify(k) + ':' + canonJ(v[k])).join(',') + '}';
    default: throw new HErr(400, 'bad_receipt', 'A receipt cannot hold a ' + typeof v + '.');
  }
}
function checkReceipt(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || r.v !== 1) throw new HErr(400, 'bad_receipt', 'Each item must be a Slatehood receipt (v: 1).');
  const agent = lowAddr(r.agent);
  if (!agent) throw new HErr(400, 'bad_receipt', 'A receipt names no agent address.');
  if (!SY_KIND.test(String(r.kind || ''))) throw new HErr(400, 'bad_receipt', 'A receipt kind is missing.');
  if (typeof r.at !== 'string' || isNaN(Date.parse(r.at))) throw new HErr(400, 'bad_receipt', 'A receipt time is missing.');
  if (typeof r.sig !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(r.sig)) throw new HErr(400, 'bad_receipt', 'A receipt has no signature.');
  // one form per signature (low s, v = 27/28): a malleated copy of a stored receipt is not a second receipt
  if (BigInt('0x' + r.sig.slice(66, 130)) > SECP_HALF_N) throw new HErr(400, 'bad_signature', 'A receipt signature is not in canonical (low-s) form.');
  const vb = parseInt(r.sig.slice(130, 132), 16), sig = (r.sig.slice(0, 130) + (vb < 27 ? vb + 27 : vb).toString(16)).toLowerCase();
  const body = { v: 1, agent: r.agent, kind: r.kind, data: r.data === undefined ? null : r.data, at: r.at };
  let text; try { text = canonJ(body); } catch (e) { if (e instanceof HErr) throw e; throw new HErr(400, 'bad_receipt', 'A receipt is nested too deeply.'); }
  if (text.length > 6400) throw new HErr(413, 'too_large', 'One receipt is too large.');
  let signer; try { signer = recoverSigner(text, sig); } catch (e) { throw new HErr(400, 'bad_signature', 'A receipt signature could not be read.'); }
  if (signer.toLowerCase() !== agent) throw new HErr(400, 'wrong_signer', 'A receipt was not signed by the agent it names.');
  return { agent, kind: r.kind, at: Math.floor(Date.parse(r.at) / 1000), sig, json: JSON.stringify({ ...body, sig }), tx: /0x[0-9a-fA-F]{64}/.test(JSON.stringify(body.data)) ? 1 : 0, data: body.data };
}
function freshConsent(list, kind) {
  const now = nowS(), c = list.filter((x) => x.kind === kind).sort((a, b) => b.at - a.at)[0];
  if (!c) throw new HErr(400, 'no_consent', kind === 'profile' ? 'Add a fresh "profile" receipt signed by the agent.' : 'Add a fresh "unpublish" receipt signed by the agent.');
  if (Math.abs(now - c.at) > SY_FRESH) throw new HErr(400, 'stale_consent', 'The ' + kind + ' receipt is older than 15 minutes. Sign a new one.');
  return c;
}
async function agentRow(env, a) {
  return env.DB.prepare('SELECT agent, name, first, last, n, txn, published FROM pub_agents WHERE agent = ?').bind(a).first();
}
async function apiAgentPublish(env, request, body) {
  limit('sypub|' + clientIp(request), 20, 60000);   // the app sends up to 12 calls of 24 receipts for one publish
  const arr =body && Array.isArray(body.receipts) ? body.receipts : null;
  if (!arr || !arr.length) throw new HErr(400, 'bad_request', 'Send {receipts: [...]}.');
  if (arr.length > 25) throw new HErr(400, 'too_many', 'At most 25 receipts per call.');
  const list = arr.map(checkReceipt), agent = list[0].agent;
  if (list.some((x) => x.agent !== agent)) throw new HErr(400, 'mixed', 'All receipts in one call must come from the same agent.');
  const prof = freshConsent(list, 'profile');
  // a profile receipt signed before the agent's last removal cannot bring the profile back (replay of a public receipt)
  const tomb = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind('unpub:' + agent).first();
  if (tomb && prof.at <= Number(tomb.v)) throw new HErr(409, 'stale_consent', 'This agent removed its public profile after that "profile" receipt was signed. Sign a new one.');
  const name =String((prof.data && prof.data.name) || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || null;
  const had = await env.DB.prepare('SELECT COUNT(*) AS n FROM pub_receipts WHERE agent = ?').bind(agent).first();
  const room = SY_MAX - ((had && had.n) || 0);
  const add = list.filter((x) => x.kind !== 'unpublish').slice(0, Math.max(0, room));
  const now = nowS();
  if (add.length) await env.DB.batch(add.map((x) => env.DB.prepare('INSERT OR IGNORE INTO pub_receipts (sig, agent, kind, at, tx, json) VALUES (?, ?, ?, ?, ?, ?)').bind(x.sig, agent, x.kind, x.at, x.tx, x.json)));
  const agg = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(tx) AS txn, MIN(at) AS first, MAX(at) AS last FROM pub_receipts WHERE agent = ?').bind(agent).first();
  await env.DB.prepare('INSERT INTO pub_agents (agent, name, first, last, n, txn, published) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(agent) DO UPDATE SET name = excluded.name, first = excluded.first, last = excluded.last, n = excluded.n, txn = excluded.txn')
    .bind(agent, name, agg.first || now, agg.last || now, agg.n || 0, agg.txn || 0, now).run();
  return { ok: true, agent, name, stored: agg.n || 0, onchain: agg.txn || 0, full: (agg.n || 0) >= SY_MAX, url: 'https://slatehood.xyz/agents?a=' + agent };
}
async function apiAgentUnpublish(env, request, body) {
  limit('syunpub|' + clientIp(request), 10, 60000);   // own bucket: removing a profile must work right after a big publish
  const r = checkReceipt(body && body.receipt);
  freshConsent([r], 'unpublish');
  await env.DB.batch([env.DB.prepare('DELETE FROM pub_receipts WHERE agent = ?').bind(r.agent), env.DB.prepare('DELETE FROM pub_agents WHERE agent = ?').bind(r.agent),
    env.DB.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = CAST(MAX(CAST(meta.v AS INTEGER), CAST(excluded.v AS INTEGER)) AS TEXT)").bind('unpub:' + r.agent, String(r.at))]);
  return { ok: true, agent: r.agent, removed: true };
}
async function apiAgentGet(env, a) {
  const row = await agentRow(env, a);
  if (!row) throw new HErr(404, 'not_published', 'This agent has no public profile.');
  const rs = await env.DB.prepare('SELECT json FROM pub_receipts WHERE agent = ? ORDER BY at DESC LIMIT ?').bind(a, SY_MAX).all();
  const receipts = (rs.results || []).map((x) => jp(x.json, null)).filter(Boolean);
  const kinds = {}; for (const r of receipts) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
  return { ok: true, agent: row.agent, name: row.name, first: row.first, last: row.last, receipts: row.n, onchain: row.txn, published: row.published, kinds, list: receipts };
}
async function apiAgentTop(env, sort) {
  const order = sort === 'onchain' ? 'txn DESC, n DESC' : sort === 'new' ? 'published DESC' : sort === 'recent' ? 'last DESC' : 'n DESC, last DESC';
  const rs = await env.DB.prepare('SELECT agent, name, first, last, n, txn, published FROM pub_agents ORDER BY ' + order + ' LIMIT 50').all();
  const tot = await env.DB.prepare('SELECT COUNT(*) AS agents, COALESCE(SUM(n), 0) AS receipts, COALESCE(SUM(txn), 0) AS onchain FROM pub_agents').first();
  return { ok: true, sort: sort || 'active', totals: tot, agents: (rs.results || []).map((x) => ({ agent: x.agent, name: x.name, first: x.first, last: x.last, receipts: x.n, onchain: x.txn, published: x.published })) };
}

// ---------------- router ----------------
const EDGE_TTL = { '/api/plans': 60, '/api/stats': 15 };
async function readBody(request, max) {
  const t = await request.text();
  if (t.length > max) throw new HErr(413, 'too_large', 'The request body is too large.');
  if (!t) return {};
  const j = jp(t, undefined);
  if (j === undefined || typeof j !== 'object' || j === null || Array.isArray(j)) throw new HErr(400, 'bad_json', 'The body must be a JSON object.');
  return j;
}
async function route(request, env, ctx, p) {
  const m = request.method, parts = p.split('/').filter(Boolean).slice(1);
  if (!env.DB) throw new HErr(503, 'not_configured', 'The engine database is not connected.');
  const ip = clientIp(request);
  if (m === 'GET') {
    limit('get|' + ip, 240, 60000);
    switch (p) {
      case '/api/health': return J({ ok: true, engine: 'slatehood', now: nowS(), ai: !!env.AI, db: !!env.DB, via: request.headers.get('cf-worker') || null });
      case '/api/stats': return J(await apiStats(env));
      case '/api/plans': return J(await apiPlans(env));
      case '/api/me': return J(await apiMe(env, request));
    }
    if (p === '/api/agents') { limit('sytop|' + ip, 60, 60000); return J(await apiAgentTop(env, new URL(request.url).searchParams.get('sort'))); }
    if (parts[0] === 'agent' && parts.length === 2) { const a = lowAddr(parts[1]); if (!a) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.'); limit('syget|' + ip, 60, 60000); return J(await apiAgentGet(env, a)); }
    if (parts[0] === 'tier' && parts.length === 2) { const a = lowAddr(parts[1]); if (!a) throw new HErr(400, 'bad_address', 'address must be 0x followed by 40 hex characters.'); limit('tier|' + ip, 30, 60000); return J(await apiTier(env, a)); }
    throw new HErr(404, 'not_found', 'Unknown endpoint.');
  }
  if (m === 'POST') {
    if (!originOk(request)) throw new HErr(403, 'bad_origin', 'Cross-site requests are not allowed.');
    limit('post|' + ip, 60, 60000);
    const body = await readBody(request, p === '/api/ask' ? 32768 : p === '/api/agent/publish' ? 180000 : 8192);
    switch (p) {
      case '/api/ask': return J(await apiAsk(env, request, body, ctx));
      case '/api/tts': return apiTts(env, request, body, ctx);
      case '/api/auth/nonce': return J(await apiNonce(env, request, body, ctx));
      case '/api/auth/verify': return J(await apiVerify(env, request, body, ctx));
      case '/api/auth/logout': return J(await apiLogout(env, request));
      case '/api/wallets/link': return J(await apiLink(env, request, body));
      case '/api/wallets/unlink': return J(await apiUnlink(env, request, body));
      case '/api/agent/publish': return J(await apiAgentPublish(env, request, body));
      case '/api/agent/unpublish': return J(await apiAgentUnpublish(env, request, body));
    }
    throw new HErr(404, 'not_found', 'Unknown endpoint.');
  }
  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'GET, POST' } });
  throw new HErr(405, 'method_not_allowed', 'Use GET or POST.');
}
function errorResponse(e) {
  const msg = String((e && e.message) || e);
  if (e instanceof HErr) return ERR(e.status, e.code, e.message, e.extra);
  if (/daily row (read|write) limit|exceeded D1|D1_ERROR.*limit/i.test(msg)) return ERR(503, 'storage_limit', 'The Slatehood engine reached its daily database limit. It resumes at 00:00 UTC.', { retryAfter: nextMidnight() - nowS() });
  return ERR(500, 'internal', 'Something went wrong on our side.');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/mcp' || url.pathname === '/mcp/') { try { return await mcp(env, request); } catch (e) { return errorResponse(e); } }
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Slatehood engine', { status: 200 });
    const p = url.pathname.replace(/\/+$/, '');
    // public GETs are cached at the edge, so D1 reads depend on time, not on the number of visitors
    const ttl = request.method === 'GET' && !request.headers.get('authorization') ? EDGE_TTL[p] || 0 : 0;
    const ckey = ttl ? new Request(ENGINE_ORIGIN + '/__c' + p) : null;
    if (ckey) {
      const hit = await caches.default.match(ckey).catch(() => null);
      if (hit) { const r = new Response(hit.body, hit); r.headers.set('cache-control', 'no-store'); r.headers.set('x-cache', 'hit'); return r; }
    }
    let res;
    try { res = await route(request, env, ctx, p); } catch (e) { res = errorResponse(e); }
    if (ckey && res.status === 200) {
      const copy = new Response(res.clone().body, res);
      copy.headers.set('cache-control', 'public, max-age=' + ttl);
      ctx.waitUntil(caches.default.put(ckey, copy).catch(() => {}));
    }
    return res;
  },
};
