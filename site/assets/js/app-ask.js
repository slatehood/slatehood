/* SLATEHOOD app — Ask (#ask[/question]): a chat with your agent (POST /api/ask). The browser gathers the context (the agent's state
   and activity, the connected wallet, the last X-ray, the watch feed), the agent answers from it in the first person, and when it
   needs fresh data it asks for ONE read-only tool that runs here: xray (window.XRAY.run), balance (RPC eth_getBalance/balanceOf),
   tx (RPC eth_getTransactionReceipt) or approvals (Blockscout tx list + RPC allowance). The result goes back once and the agent
   answers. Voice: POST /api/tts (Deepgram Aura 2, calm female voice), the browser's own voice as fallback. Also provides
   window.AGENT.say(text) for other views (kept when app-agent.js owns window.AGENT). Needs BX; uses BA, BW, AGENT, XRAY if present. */
(() => {
  'use strict';
  const X = window.BX, APP = window.BAPP = window.BAPP || { views: {} };
  if (!X) { console.error('app-ask: load app-util.js first'); return; }
  const { $, esc } = X;
  const A = () => window.BA, W = () => window.BW, SY = () => window.AGENT, XR = () => window.XRAY;
  const CFG = () => window.SLATEHOOD || {};
  const EXP = () => String(CFG().explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const ST = X.store || { get: (k, d) => d, set() {}, sget: (k, d) => d, sset() {} };
  const REDUCE = !!X.REDUCE;
  const ADDR = /^0x[0-9a-fA-F]{40}$/, HASH = /^0x[0-9a-fA-F]{64}$/;
  const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9';
  const short = (a, n = 4) => (a ? String(a).slice(0, 2 + n) + '…' + String(a).slice(-n) : '');
  const sv = (d, w = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    send: sv('<path d="M5 12h13M13 6l6 6-6 6"/>', 2),
    vol: sv('<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
    mute: sv('<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
    stop: sv('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
    copy: sv('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>'),
    ext: sv('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    xray: sv('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h6M11 8v6"/>'),
    bal: sv('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 12.5h2M3 10h18"/>'),
    tx: sv('<path d="M4 8h13l-3-3M20 16H7l3 3"/>'),
    shield: sv('<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
    lock: sv('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    retry: sv('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>'),
    x: sv('<path d="M6 6l12 12M18 6L6 18"/>', 2),
    arrow: sv('<path d="M5 12h14M13 6l6 6-6 6"/>', 2),
  };
  const SUGG = [
    { q: 'X-ray $LTNS', hint: 'Launch X-ray' },
    { q: 'What did my agent do today?', hint: 'Activity' },
    { q: 'Is my wallet exposed to old approvals?', hint: 'Approvals' },
    { q: 'What do I hold right now?', hint: 'Balances' },
  ];
  // shown only while the engine cannot be reached, always labelled EXAMPLE (numbers from our own $LTNS check, 2 Dec 2026)
  const EXAMPLES = {
    'X-ray $LTNS': '$LTNS was created on 2026-11-30 at 19:44:20 UTC, block 126,773,496. In the first 2 seconds about 241M of its 1B tokens, 24.1%, left the launch curve. Before the first transfer into a pool at +187 s, 34 addresses had received 583M, 58.3% of the supply.',
    'What did my agent do today?': 'Today you funded me with 0.0125 ETH at 02:10 UTC, and I signed one X-ray receipt for $LTNS at 03:00 UTC. I have sent nothing, so 0.0125 ETH is still in my wallet.',
    'Is my wallet exposed to old approvals?': 'In the last 40 transactions your wallet sent, I found 3 token approvals. One is still open: an unlimited USDG allowance for 0x1111…2222. The other two are back to zero.',
    'What do I hold right now?': 'My wallet holds 0.0125 ETH on Robinhood Chain. Your connected wallet holds 0.41 ETH.',
  };
  const EX_DEFAULT = 'I answer from what I can see: my own wallet and what I did, your connected wallet, the last X-ray and the watch feed. When I need fresh data I X-ray a launch, read a balance or a transaction, or check open approvals, right here in your browser.';

  const S = {
    msgs: ST.sget('slatehood:ask:msgs', []) || [], busy: false, quota: null, offline: false, health: null,
    voice: ST.get('slatehood:voice', false), speaking: null, abort: null, lastXray: null, walletEth: null, walletEthAt: 0,
  };
  let el = null;
  const save = () => ST.sset('slatehood:ask:msgs', S.msgs.filter((m) => m.role !== 'think').slice(-40));

  /* =========================================================== voice =========================================================== */
  const V = { audio: null, cache: new Map(), queue: [], playing: false, gen: 0 };
  // the browser's own speech engine (Web Speech API), used when the engine's voice is unavailable
  const WS = () => window['speech' + 'S' + 'ynthesis'] || null, WSU = () => window['Speech' + 'S' + 'ynthesisUtterance'] || null;
  function voiceStop() {
    V.gen++; V.queue = [];
    if (V.audio) { try { V.audio.pause(); } catch (e) {} V.audio = null; }
    try { if (WS()) WS().cancel(); } catch (e) {}
    V.playing = false; setSpeaking(null);
  }
  async function ttsUrl(text) {
    if (V.cache.has(text)) return V.cache.get(text);
    const r = await X.api('/tts', { method: 'POST', body: { text }, raw: true, timeout: 25000 });
    if (!/audio/.test(r.headers.get('content-type') || '')) throw new Error('no audio');
    const url = URL.createObjectURL(await r.blob());
    V.cache.set(text, url);
    if (V.cache.size > 24) { const [k, u] = V.cache.entries().next().value; V.cache.delete(k); try { URL.revokeObjectURL(u); } catch (e) {} }
    return url;
  }
  function browserVoice(text) {
    return new Promise((done) => {
      try {
        if (!WS() || !WSU()) return done();
        const U = WSU(), u = new U(text); u.lang = 'en-US'; u.rate = 0.98; u.pitch = 1.02;
        const vs = WS().getVoices();
        const v = vs.find((x) => /^en/i.test(x.lang) && /(Samantha|Serena|Karen|Moira|Tessa|Aria|Jenny|Zira|Libby|Sonia|Google UK English Female|Google US English)/i.test(x.name)) || vs.find((x) => /^en/i.test(x.lang) && /female/i.test(x.name)) || vs.find((x) => /^en/i.test(x.lang));
        if (v) u.voice = v;
        u.onend = done; u.onerror = done; WS().speak(u);
      } catch (e) { done(); }
    });
  }
  async function playOne(text, tag) {
    const g = V.gen; V.playing = true; setSpeaking(tag);
    try {
      let url = null;
      try { url = await ttsUrl(text); } catch (e) { url = null; }
      if (g !== V.gen) return;
      if (url) {
        await new Promise((done) => {
          const a = new Audio(url); V.audio = a;
          a.onended = done; a.onerror = () => { browserVoice(text).then(done); };
          a.play().catch(() => browserVoice(text).then(done));
        });
      } else await browserVoice(text);
    } finally {
      if (g === V.gen) { V.audio = null; V.playing = false; setSpeaking(null); const next = V.queue.shift(); if (next) playOne(next.text, next.tag); }
    }
  }
  // speak(text, { interrupt, tag }): interrupt stops what is playing; otherwise it queues (at most 3 waiting lines)
  function speak(text, o = {}) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 600); if (!text) return;
    if (o.interrupt) voiceStop();
    if (V.playing) { if (V.queue.length < 3) V.queue.push({ text, tag: o.tag }); return; }
    playOne(text, o.tag);
  }
  function setSpeaking(tag) {
    S.speaking = tag == null ? null : tag;
    if (!el) return;
    el.classList.toggle('is-speaking', S.speaking != null);
    el.querySelectorAll('[data-say]').forEach((b) => { const on = String(b.dataset.say) === String(S.speaking); b.innerHTML = on ? IC.stop : IC.vol; b.setAttribute('aria-label', on ? 'Stop' : 'Read aloud'); b.classList.toggle('is-on', on); });
  }
  // window.AGENT.say(text) for other views (#watch voice lines). app-agent.js keeps one window.AGENT and takes over say().
  const say = (text) => speak(text, { tag: 'ext' });
  function attachSay() {
    try { const s = window.AGENT; if (s && typeof s === 'object') { if (s.say !== say) s.say = say; } else window.AGENT = { say }; } catch (e) {}
  }
  attachSay();
  document.addEventListener('DOMContentLoaded', attachSay);

  /* ============================================================ RPC ============================================================ */
  const rpcList = () => {
    const l = (CFG().rpc || ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://robinhood.daybreak-rpc.network']).filter((u) => !/rpc\.mainnet\.chain\.robinhood\.com/.test(u));
    return [...l, '/api/rpc'];
  };
  async function rpc(calls, signal) {
    let last = null;
    for (const u of rpcList()) {
      if (signal && signal.aborted) throw Object.assign(new Error('Stopped.'), { name: 'AbortError' });
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
      if (signal) signal.addEventListener('abort', () => ctl.abort(), { once: true });
      try {
        const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal, body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c[0], params: c[1] }))) });
        const j = await r.json();
        if (Array.isArray(j)) { const out = new Array(calls.length).fill(undefined); j.forEach((x) => { if (x && x.id != null && !x.error) out[x.id] = x.result; }); if (out.some((x) => x !== undefined)) return out; }
      } catch (e) { last = e; } finally { clearTimeout(t); }
    }
    throw new Error('Robinhood Chain RPC did not answer' + (last && last.name === 'AbortError' ? ' in time.' : '.'));
  }
  const pad32 = (a) => String(a).toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const big = (h) => { try { return h && h !== '0x' ? BigInt(h) : 0n; } catch (e) { return 0n; } };
  const fmtUnits = (raw, dec = 18, keep = 6) => {
    const d = 10n ** BigInt(dec), w = raw / d, f = (raw % d).toString().padStart(dec, '0').slice(0, keep).replace(/0+$/, '');
    return Number(w.toString() + (f ? '.' + f : ''));
  };
  const abiStr = (h) => {
    try {
      const s = String(h || '').replace(/^0x/, ''); if (s.length < 64) return undefined;
      const bytes = (hex) => new Uint8Array((hex.match(/../g) || []).map((x) => parseInt(x, 16)));
      if (s.length === 64) return new TextDecoder().decode(bytes(s).filter((x) => x)).trim() || undefined;
      const len = parseInt(s.slice(64, 128), 16); if (!(len > 0 && len < 200)) return undefined;
      return new TextDecoder().decode(bytes(s.slice(128, 128 + len * 2))).replace(/[\u0000-\u001f]/g, '').trim() || undefined;
    } catch (e) { return undefined; }
  };
  const isoOf = (sec) => new Date(Number(sec) * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const isoSafe = (t) => { try { const d = new Date(typeof t === 'number' && t < 1e12 ? t * 1000 : t); return t && !isNaN(d) ? d.toISOString().replace(/\.\d{3}Z$/, 'Z') : undefined; } catch (e) { return undefined; } };
  async function tokenMeta(list, signal) {   // [ca] → { ca: { symbol, decimals } }
    const out = {}; if (!list.length) return out;
    const calls = []; list.forEach((t) => calls.push(['eth_call', [{ to: t, data: '0x95d89b41' }, 'latest']], ['eth_call', [{ to: t, data: '0x313ce567' }, 'latest']]));
    const r = await rpc(calls, signal).catch(() => []);
    list.forEach((t, i) => { const d = r[i * 2 + 1]; out[t] = { symbol: abiStr(r[i * 2]), decimals: d && d !== '0x' ? Number(big(d)) : undefined }; });
    return out;
  }

  /* =========================================================== tools =========================================================== */
  const XRAY_ERR = { BAD_ADDRESS: 'That is not a token address.', EOA: 'That address is a wallet, not a token contract.', NOT_TOKEN: 'That contract is not an ERC-20 token.', RPC: 'The Robinhood Chain nodes did not answer.', NO_CREATION: 'I could not find when this token was created.', ABORTED: 'You stopped the X-ray.' };
  const pick = (o, ks) => { if (!o || typeof o !== 'object') return undefined; const r = {}; ks.forEach((k) => { if (o[k] != null && o[k] !== '') r[k] = o[k]; }); return Object.keys(r).length ? r : undefined; };
  function slimXray(r) {
    if (!r || !r.token) return null;
    const g = r.migration || {}, h = r.holders || {};
    return {
      ca: r.ca, token: pick(r.token, ['name', 'symbol', 'decimals', 'supply']),
      creation: pick(r.creation, ['iso', 'block', 'creator', 'launchpad']),
      launcher: pick(r.launcher, ['address', 'kind', 'pct']),
      creatorBuy: r.creatorBuy && r.creatorBuy.tokens > 0 ? pick(r.creatorBuy, ['tokens', 'pct']) : r.creation && r.creation.creator ? { tokens: 0, note: 'no buy in the creation block' } : undefined,
      first2s: pick(r.first2s, ['wallets', 'buyers', 'transfers', 'tokens', 'pct']),
      first60s: pick(r.first60s, ['wallets', 'buyers', 'transfers', 'tokens', 'pct']),
      migration: g.found && g.firstIn ? { found: true, pool: g.pool, afterSec: g.firstIn.dt, before: pick(g.before, ['wallets', 'buyers', 'transfers', 'tokens', 'pct']) } : g.found === false ? { found: false } : undefined,
      firstHour: pick(r.firstHour, ['wallets', 'buyers', 'transfers', 'sells', 'netPct', 'complete']),
      holders: { source: h.source, top10WalletsPct: h.top10WalletsPct, topWallet: pick(h.topWallet, ['address', 'pct', 'tag']) },
      creatorNow: pick(r.creatorNow, ['tokens', 'pct']),
      scan: pick(r.scan, ['blocks', 'seconds', 'partial']),
      findings: Array.isArray(r.lines) ? r.lines.slice(0, 12) : undefined,
    };
  }
  async function toolXray(a, card, signal) {
    const XRAY = XR();
    if (!XRAY || typeof XRAY.run !== 'function') return { tool: 'xray', ca: a.ca, error: 'The X-ray is not loaded on this page. Open the X-ray tab and run it there.' };
    try {
      const r = await XRAY.run(a.ca, { signal, onProgress: (p) => card.progress(p) });
      S.lastXray = r; ST.set('slatehood:ask:lastxray', a.ca.toLowerCase());
      return { tool: 'xray', ...slimXray(r) };
    } catch (e) {
      if (signal.aborted || (e && e.code === 'ABORTED')) throw e;
      return { tool: 'xray', ca: a.ca, error: XRAY_ERR[e && e.code] || (e && e.message) || 'The X-ray failed.' };
    }
  }
  async function toolBalance(a, card, signal) {
    const syn = ADDR.test(CFG().contractAddress || '') ? CFG().contractAddress.toLowerCase() : null;
    const toks = [...new Set([a.token, syn].filter(Boolean).map((x) => x.toLowerCase()))].slice(0, 2);
    card.line('eth_getBalance ' + short(a.address));
    const calls = [['eth_getBalance', [a.address, 'latest']], ['eth_getCode', [a.address, 'latest']], ['eth_blockNumber', []]];
    toks.forEach((t) => calls.push(['eth_call', [{ to: t, data: '0x70a08231' + pad32(a.address) }, 'latest']]));
    const r = await rpc(calls, signal);
    const meta = await tokenMeta(toks, signal);
    const code = r[1] || '0x';
    const out = { tool: 'balance', address: a.address, kind: code === '0x' || /^0xef0100/i.test(code) ? 'wallet' : 'contract', block: r[2] ? Number(big(r[2])) : undefined, eth: r[0] != null ? fmtUnits(big(r[0]), 18) : undefined, tokens: [] };
    toks.forEach((t, i) => { const m = meta[t] || {}; if (r[3 + i] !== undefined && m.decimals != null) out.tokens.push({ ca: t, symbol: m.symbol || (t === syn ? 'SLATEHOOD' : undefined), balance: fmtUnits(big(r[3 + i]), m.decimals) }); });
    card.line(`ETH ${out.eth}${out.tokens.map((x) => ' · ' + (x.symbol || short(x.ca)) + ' ' + x.balance).join('')}`, 'ok');
    return out;
  }
  async function toolTx(a, card, signal) {
    card.line('eth_getTransactionReceipt ' + short(a.hash, 6));
    const [rc, tx] = await rpc([['eth_getTransactionReceipt', [a.hash]], ['eth_getTransactionByHash', [a.hash]]], signal);
    if (!rc && !tx) return { tool: 'tx', hash: a.hash, found: false, note: 'No transaction with this hash on Robinhood Chain.' };
    let time;
    if (rc && rc.blockNumber) { const [b] = await rpc([['eth_getBlockByNumber', [rc.blockNumber, false]]], signal).catch(() => []); if (b && b.timestamp) time = isoOf(Number(big(b.timestamp))); }
    const T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
    const logs = ((rc && rc.logs) || []).filter((l) => l.topics && l.topics[0] === T && l.topics.length === 3).slice(0, 12);
    const meta = await tokenMeta([...new Set(logs.map((l) => l.address.toLowerCase()))].slice(0, 4), signal);
    const transfers = logs.map((l) => { const m = meta[l.address.toLowerCase()] || {}; return { token: m.symbol || short(l.address), ca: l.address.toLowerCase(), from: '0x' + l.topics[1].slice(26), to: '0x' + l.topics[2].slice(26), amount: m.decimals != null ? fmtUnits(big(l.data), m.decimals) : undefined }; });
    const fee = rc ? big(rc.gasUsed) * big(rc.effectiveGasPrice || (tx && tx.gasPrice)) : null;
    const out = { tool: 'tx', hash: a.hash, found: true, status: rc ? (rc.status === '0x1' ? 'success' : 'failed') : 'pending', block: rc ? Number(big(rc.blockNumber)) : undefined, time,
      from: tx && tx.from, to: tx && tx.to, valueEth: tx ? fmtUnits(big(tx.value), 18) : undefined, feeEth: fee != null ? fmtUnits(fee, 18, 9) : undefined, logs: rc ? rc.logs.length : undefined, transfers };
    card.line(`${out.status} · block ${out.block || '–'}${time ? ' · ' + time.replace('T', ' ').replace('Z', ' UTC') : ''}`, out.status === 'success' ? 'ok' : 'warn');
    return out;
  }
  // approvals: approve()/increaseAllowance() calls in the address's recent outgoing transactions (Blockscout v2, read in this
  // browser), then the allowance that is still set today (RPC). Honest scope: only the transactions read.
  async function toolApprovals(a, card, signal) {
    const items = []; let next = null;
    for (let page = 0; page < 3; page++) {
      card.line(`reading sent transactions${page ? ' · page ' + (page + 1) : ''}`);
      const q = new URLSearchParams({ filter: 'from', ...(next || {}) });
      let j;
      try {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000); signal.addEventListener('abort', () => ctl.abort(), { once: true });
        const r = await fetch(`${EXP()}/api/v2/addresses/${a.address}/transactions?${q}`, { headers: { accept: 'application/json' }, signal: ctl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        j = await r.json();
      } catch (e) {
        if (signal.aborted) throw e;
        if (!items.length) return { tool: 'approvals', address: a.address, error: 'Blockscout did not return the transaction history for this address, so approvals could not be checked.' };
        break;
      }
      items.push(...(j.items || []));
      next = j.next_page_params || null;
      if (!next || items.length >= 150) break;
    }
    const pairs = new Map();
    for (const t of items) {
      const inp = String(t.raw_input || '').toLowerCase(), to = t.to && t.to.hash ? t.to.hash.toLowerCase() : null;
      if (!to || t.status === 'error' || !/^0x(095ea7b3|39509351)/.test(inp) || inp.length < 138) continue;
      const spender = '0x' + inp.slice(34, 74);
      const k = to + '|' + spender; if (!pairs.has(k)) pairs.set(k, { token: to, spender, at: t.timestamp, tx: t.hash });
    }
    card.line(`${items.length} sent transactions read · ${pairs.size} approval${pairs.size === 1 ? '' : 's'} found`);
    const list = [...pairs.values()].slice(0, 20);
    if (!items.length) return { tool: 'approvals', address: a.address, checkedTxs: 0, approvalsFound: 0, open: [], note: 'This address has not sent any transactions, so it has given no token approvals.' };
    if (!list.length) return { tool: 'approvals', address: a.address, checkedTxs: items.length, approvalsFound: 0, open: [], note: `No approve() calls in the last ${items.length} transactions this address sent.` };
    const r = await rpc(list.map((p) => ['eth_call', [{ to: p.token, data: '0xdd62ed3e' + pad32(a.address) + pad32(p.spender) }, 'latest']]), signal);
    const meta = await tokenMeta([...new Set(list.map((p) => p.token))].slice(0, 10), signal);
    const open = [];
    list.forEach((p, i) => {
      const raw = big(r[i]); if (r[i] === undefined || raw === 0n) return;
      const m = meta[p.token] || {};
      open.push({ token: m.symbol || short(p.token), ca: p.token, spender: p.spender, allowance: raw >= 2n ** 255n || (m.decimals != null && raw / 10n ** BigInt(m.decimals) > 10n ** 15n) ? 'unlimited' : m.decimals != null ? fmtUnits(raw, m.decimals) : raw.toString(), approvedAt: p.at, tx: p.tx });
    });
    card.line(`${open.length} still open`, open.length ? 'warn' : 'ok');
    return { tool: 'approvals', address: a.address, checkedTxs: items.length, approvalsFound: list.length, open, closed: list.length - open.length, note: `From the last ${items.length} transactions this address sent (Blockscout), allowances read now on Robinhood Chain.` };
  }
  const TOOL_RUN = { xray: toolXray, balance: toolBalance, tx: toolTx, approvals: toolApprovals };
  const TOOL_META = { xray: ['X-ray', IC.xray], balance: ['Balance', IC.bal], tx: ['Tx', IC.tx], approvals: ['Approvals', IC.shield] };

  /* ========================================================== context ========================================================== */
  async function walletEth(addr) {
    if (S.walletEthFor === addr && Date.now() - S.walletEthAt < 60000) return S.walletEth;
    try { const [b] = await rpc([['eth_getBalance', [addr, 'latest']]]); S.walletEth = b != null ? fmtUnits(big(b), 18) : null; S.walletEthAt = Date.now(); S.walletEthFor = addr; } catch (e) { S.walletEth = null; }
    return S.walletEth;
  }
  function lastXray() {
    if (S.lastXray) return S.lastXray;
    const XRAY = XR(); if (!XRAY) return null;
    if (XRAY.last && XRAY.last.token) return XRAY.last;
    const ca = ST.get('slatehood:ask:lastxray', null) || ST.get('slatehood:xray:last', null);
    try { return ca && XRAY.cached ? XRAY.cached(ca) : null; } catch (e) { return null; }
  }
  async function gather() {
    const c = { app: { site: 'slatehood.xyz', chain: 'Robinhood Chain (4663)', token: '$SLATEHOOD', tokenCA: ADDR.test(CFG().contractAddress || '') ? CFG().contractAddress : 'not out yet' } };
    const s = SY(); let st = null;
    try { st = s && typeof s.state === 'function' ? s.state() : null; } catch (e) {}
    if (st && st.address) {
      let act = [];
      try { act = typeof s.activity === 'function' ? s.activity(12) : []; } catch (e) {}
      c.agent = { name: st.name, address: st.address, owner: st.owner, created: isoSafe(st.created), unlocked: !!st.unlocked, rules: st.rules, spent24hEth: st.spent24h,
        balances: st.balances ? { eth: st.balances.eth, slatehood: st.balances.token } : undefined, receipts: st.receipts, activity: act.map((x) => ({ at: x.at, kind: x.kind, text: x.text, tx: x.tx, status: x.status })) };
    } else c.agent = { made: false, note: 'Your owner has not made you in this browser yet: you have no wallet, no balance and no activity. The Agent tab makes you (a name and a passphrase). You can still X-ray launches and read the chain.' };
    const w = W();
    if (w && w.addr) c.wallet = { address: w.addr, onRobinhoodChain: typeof w.onChain === 'function' ? !!w.onChain() : undefined, signedIn: !!(A() && A().session && A().session()), eth: await walletEth(w.addr) };
    else c.wallet = { connected: false };
    const xr = lastXray(); if (xr) c.xray = slimXray(xr);
    try { const f = window.WATCH && typeof window.WATCH.feed === 'function' ? window.WATCH.feed(10) : null; if (Array.isArray(f) && f.length) c.watch = f.slice(0, 10); } catch (e) {}
    const toks = [{ symbol: 'LTNS', ca: LTNS }];
    if (xr && xr.token && xr.token.symbol) toks.push({ symbol: xr.token.symbol, ca: xr.ca });
    if (ADDR.test(CFG().contractAddress || '')) toks.push({ symbol: 'SLATEHOOD', ca: CFG().contractAddress });
    c.tokens = toks;
    return c;
  }
  const historyOut = () => S.msgs.filter((m) => (m.role === 'user' || m.role === 'agent') && !m.example && !m.quiet && m.text).slice(-6).map((m) => ({ role: m.role, text: m.text.slice(0, 500) }));

  /* ============================================================ UI ============================================================ */
  const agentInfo = () => { try { const s = SY(); const st = s && s.state ? s.state() : null; return st && st.address ? st : null; } catch (e) { return null; } };
  const nameOf = () => { const st = agentInfo(); return (st && st.name) || 'Your agent'; };
  const avMemo = { k: null, u: null };
  function avatarUrl(px = 96) {
    const s = SY(), st = agentInfo(), k = (st ? st.address + (st.unlocked ? ':on' : ':off') : 'none') + ':' + px;
    if (avMemo.k === k) return avMemo.u;
    let u = null;
    try { if (s && typeof s.avatarUrl === 'function') u = s.avatarUrl(st ? st.address : null, px); } catch (e) {}
    avMemo.k = k; avMemo.u = u; return u;
  }
  const avHtml = (cls = '') => { const u = avatarUrl(128); return `<span class="sa-av ${cls}" aria-hidden="true">${u ? `<img src="${esc(u)}" alt="" width="48" height="48">` : '<i class="sa-av__mark"></i>'}<b class="sa-av__ring"></b></span>`; };

  function shell() {
    return `<div class="sa">
      <section class="sa-chat" aria-label="Chat with your agent">
        <span class="sa-tick sa-tick--tl"></span><span class="sa-tick sa-tick--br"></span>
        <header class="sa-head">
          <span data-avh>${avHtml('sa-av--head')}</span>
          <div class="sa-id"><b class="sa-name" data-name>${esc(nameOf())}</b><span class="sa-state" data-state><i></i><span>Connecting</span></span></div>
          <div class="sa-ctl">
            <span class="sa-quota" data-quota hidden></span>
            <button class="sa-voice" type="button" data-voice aria-pressed="false"></button>
          </div>
        </header>
        <div class="sa-log" data-log aria-live="polite" aria-relevant="additions"></div>
        <form class="sa-compose" data-form autocomplete="off">
          <label class="sa-compose__box"><span class="sa-sr">Your question</span>
            <span class="sa-prompt" aria-hidden="true">›</span>
            <textarea rows="1" maxlength="500" placeholder="Ask your agent…" data-q></textarea>
            <button class="sa-send" type="submit" aria-label="Send" data-send>${IC.send}</button>
          </label>
          <div class="sa-compose__meta"><span>Answers come only from what your agent can see. Tools run here, read-only.</span><span class="sa-kbd">Enter to send · Shift+Enter new line</span></div>
        </form>
      </section>
      <aside class="sa-rail" aria-label="Your agent">
        <div class="sa-panel sa-me" data-me></div>
        <div class="sa-panel">
          <h3 class="sa-label">What I can read</h3>
          <ul class="sa-caps">
            <li>${IC.xray}<span><b>X-ray</b> any launch on Robinhood Chain</span></li>
            <li>${IC.bal}<span><b>Balances</b> of any address</span></li>
            <li>${IC.tx}<span><b>Transactions</b> by hash</span></li>
            <li>${IC.shield}<span><b>Approvals</b> still open on a wallet</span></li>
          </ul>
          <p class="sa-fine">${IC.lock}<span>Read-only. Nothing is signed or sent from this chat.</span></p>
        </div>
        <div class="sa-panel" data-plan></div>
      </aside>
    </div>`;
  }

  function paintState() {
    const s = el && $('[data-state]', el); if (!s) return;
    const think = S.busy, off = S.offline;
    s.className = 'sa-state' + (off ? ' is-off' : think ? ' is-think' : S.speaking != null ? ' is-talk' : '');
    const model = S.health && S.health.model ? S.health.model : 'LLAMA 3.3 70B';
    s.innerHTML = `<i></i><span>${off ? 'Engine offline · example' : think ? 'Thinking' : S.speaking != null ? 'Speaking' : 'Online · ' + esc(model)}</span>`;
  }
  function paintVoice() {
    const b = el && $('[data-voice]', el); if (!b) return;
    b.innerHTML = (S.voice ? IC.vol : IC.mute) + `<span>${S.voice ? 'Voice on' : 'Voice off'}</span>`;
    b.setAttribute('aria-pressed', String(S.voice)); b.classList.toggle('is-on', S.voice);
    b.title = S.voice ? 'Answers are read aloud. Click to mute.' : 'Click to have answers read aloud.';
  }
  const PLAN = { free: 'Free', holder: 'Holder', pro: 'Pro', visitor: 'Free · not signed in' };
  function paintQuota() {
    const q = el && $('[data-quota]', el), p = el && $('[data-plan]', el); if (!q || !p) return;
    const z = S.quota, signed = !!(A() && A().session && A().session());
    if (z) {
      const left = Math.max(0, z.limit - z.used), pct = z.limit ? Math.min(100, (z.used / z.limit) * 100) : 0;
      q.hidden = false; q.className = 'sa-quota' + (left === 0 ? ' is-out' : left <= 2 ? ' is-low' : '');
      q.innerHTML = `<b>${z.used}</b>/${z.limit}<small>Today</small>`;
      q.title = `${left} question${left === 1 ? '' : 's'} left today. Resets 00:00 UTC.`;
      p.innerHTML = `<h3 class="sa-label">Today</h3><div class="sa-meter"><i style="width:${pct.toFixed(1)}%"></i></div>
        <p class="sa-planline"><b>${z.used} of ${z.limit}</b> questions · ${esc(PLAN[z.plan] || z.plan)}</p>
        <p class="sa-fine">Resets at 00:00 UTC.${S.plans && S.plans.live ? ` Holder ${S.plans.tiers[1].limits.asks} a day, Pro ${S.plans.tiers[2].limits.asks}.` : S.plans ? ' ' + esc(S.plans.note) : ''}</p>
        ${signed ? '' : `<button type="button" class="sa-btn sa-btn--ghost" data-signin>${IC.lock}Sign in for your own count</button>`}`;
    } else {
      q.hidden = true;
      p.innerHTML = `<h3 class="sa-label">Today</h3><p class="sa-planline"><b>${S.plans ? S.plans.visitor.asks : 15} questions</b> a day${signed ? '' : ' without signing in'}</p>
        <p class="sa-fine">${S.plans && S.plans.live ? `Holding $SLATEHOOD raises it to ${S.plans.tiers[1].limits.asks} (Holder) or ${S.plans.tiers[2].limits.asks} (Pro).` : S.plans ? esc(S.plans.note) : 'Resets at 00:00 UTC.'}</p>
        ${signed ? '' : `<button type="button" class="sa-btn sa-btn--ghost" data-signin>${IC.lock}Sign in for your own count</button>`}`;
    }
  }
  function paintMe() {
    const box = el && $('[data-me]', el); if (!box) return;
    const st = agentInfo();
    const hv = $('[data-avh]', el); if (hv) hv.innerHTML = avHtml('sa-av--head');
    const nm = $('[data-name]', el); if (nm) nm.textContent = nameOf();
    if (!st) { box.innerHTML = `${avHtml('sa-av--big')}<div><h3 class="sa-label">No agent yet</h3><p class="sa-fine">I can already X-ray launches and read the chain. Make an agent to give me a wallet of my own.</p><a class="sa-btn sa-btn--lime" href="#agent">Make my agent ${IC.arrow}</a></div>`; return; }
    const b = st.balances || {};
    box.innerHTML = `${avHtml('sa-av--big')}<div class="sa-me__t"><h3 class="sa-label">AGENT · ${st.unlocked ? '<em class="is-up">Unlocked</em>' : '<em>Locked</em>'}</h3>
      <b class="sa-me__n">${esc(st.name || 'Unnamed agent')}</b>
      <a class="sa-addr" href="${esc(EXP() + '/address/' + st.address)}" target="_blank" rel="noopener">${esc(short(st.address, 6))}${IC.ext}</a>
      <dl class="sa-kv"><div><dt>ETH</dt><dd>${b.eth != null ? esc(String(b.eth)) : '–'}</dd></div>${b.token != null ? `<div><dt>$SLATEHOOD</dt><dd>${esc(String(b.token))}</dd></div>` : ''}<div><dt>Receipts</dt><dd>${st.receipts || 0}</dd></div></dl></div>`;
  }

  function msgHtml(m, i) {
    if (m.role === 'user') return `<div class="sa-msg sa-msg--me"><p>${esc(m.text)}</p><time>${esc(hm(m.at))}</time></div>`;
    if (m.role === 'sys') return `<div class="sa-msg sa-msg--sys ${m.tone ? 'is-' + m.tone : ''}">${m.html}</div>`;
    if (m.role === 'tool') {
      const [lab, icon] = TOOL_META[m.tool] || ['TOOL', IC.tx];
      const arg = m.args ? m.args.ca || m.args.address || m.args.hash : '';
      const link = m.tool === 'xray' && arg ? `<a class="sa-tool__go" href="#xray/${esc(arg)}">Open the full X-ray ${IC.arrow}</a>` : arg ? `<a class="sa-tool__go" href="${esc(EXP() + (m.tool === 'tx' ? '/tx/' : '/address/') + arg)}" target="_blank" rel="noopener">Explorer ${IC.ext}</a>` : '';
      return `<div class="sa-tool is-${m.state || 'run'}" data-tool="${i}">
        <div class="sa-tool__h">${icon}<b>${lab}</b><code>${esc(short(arg, m.tool === 'tx' ? 6 : 4))}</code><span class="sa-tool__st">${m.state === 'done' ? 'DONE' : m.state === 'err' ? 'FAILED' : m.state === 'stop' ? 'STOPPED' : 'RUNNING'}</span>${m.state === 'run' ? `<button type="button" class="sa-tool__x" data-stop aria-label="Stop">${IC.x}</button>` : ''}</div>
        <div class="sa-tool__bar"><i style="width:${Math.round((m.pct || 0) * 100)}%"></i></div>
        <ol class="sa-tool__log">${(m.lines || []).slice(-5).map((l) => `<li class="${l.tone ? 'is-' + l.tone : ''}">${esc(l.t)}</li>`).join('')}</ol>
        ${m.state !== 'run' ? link : ''}</div>`;
    }
    if (m.role === 'think') return `<div class="sa-msg sa-msg--agent is-think">${avHtml()}<div class="sa-msg__b"><p class="sa-dots"><i></i><i></i><i></i><span>${esc(m.text || 'Thinking')}</span></p></div></div>`;
    const tag = m.example ? '<span class="sa-tag sa-tag--ex">Example</span>' : m.model === 'none' ? '<span class="sa-tag">Facts only</span>' : m.model === 'route' ? '' : m.model ? `<span class="sa-tag">${/8b/i.test(m.model) ? 'LLAMA 3.1 8B' : 'LLAMA 3.3 70B'}</span>` : '';
    return `<div class="sa-msg sa-msg--agent" data-i="${i}">${avHtml()}<div class="sa-msg__b">
      <p class="sa-msg__a" data-text>${esc(m.text)}</p>
      <div class="sa-msg__f"><button type="button" class="sa-ib" data-say="${i}" aria-label="Read aloud">${IC.vol}</button><button type="button" class="sa-ib" data-copytext="${i}" aria-label="Copy">${IC.copy}</button><time>${esc(hm(m.at))}</time>${tag}</div>
      </div></div>`;
  }
  const hm = (t) => { const d = new Date(t || Date.now()); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`; };
  function emptyHtml() {
    const st = agentInfo();
    return `<div class="sa-empty">${avHtml('sa-av--hero')}
      <h2>${st && st.name ? `I'm ${esc(st.name)}.` : "I'm your agent."}</h2>
      <p>Ask me about ${st ? 'my wallet, what I did,' : ''} your wallet, a transaction or any launch on Robinhood Chain. I answer only from what I can see, and I fetch fresh data when I need it.</p>
      <div class="sa-sugg">${SUGG.map((s) => `<button type="button" class="sa-chip" data-sugg="${esc(s.q)}"><small>${esc(s.hint)}</small>${esc(s.q)}</button>`).join('')}</div>
    </div>`;
  }
  function paintLog(scroll = true) {
    const box = el && $('[data-log]', el); if (!box) return;
    box.innerHTML = S.msgs.length ? S.msgs.map(msgHtml).join('') : emptyHtml();
    setSpeaking(S.speaking);
    if (scroll) box.scrollTop = box.scrollHeight;
  }
  const scrollEnd = () => { const box = el && $('[data-log]', el); if (box) box.scrollTop = box.scrollHeight; };
  function typeIn(i) {
    const p = el && $(`[data-i="${i}"] [data-text]`, el); if (!p || REDUCE) return;
    const full = S.msgs[i].text, parts = full.split(/(\s+)/); let k = 0;
    p.textContent = ''; p.classList.add('is-typing');
    const step = () => {
      if (!p.isConnected) return;
      k = Math.min(parts.length, k + 2); p.textContent = parts.slice(0, k).join(''); scrollEnd();
      if (k < parts.length) setTimeout(step, 26 + Math.random() * 22); else p.classList.remove('is-typing');
    };
    step();
  }
  function toolCard(i) {
    const m = S.msgs[i];
    const repaint = () => { const n = el && $(`[data-tool="${i}"]`, el); if (n) { n.outerHTML = msgHtml(m, i); scrollEnd(); } };
    let t = 0;
    return {
      progress(p) { if (p && typeof p.pct === 'number') m.pct = Math.max(m.pct || 0, Math.min(1, p.pct)); if (p && p.line) m.lines = [...(m.lines || []), { t: p.line, tone: p.tone }].slice(-8); const now = Date.now(); if (now - t > 120) { t = now; repaint(); } },
      line(text, tone) { m.lines = [...(m.lines || []), { t: text, tone }].slice(-8); m.pct = Math.min(0.95, (m.pct || 0) + 0.3); repaint(); },
      done(state) { m.state = state; if (state === 'done') m.pct = 1; repaint(); },
    };
  }

  /* ========================================================== asking ========================================================== */
  function addMsg(m) { S.msgs.push({ at: Date.now(), ...m }); return S.msgs.length - 1; }
  function dropThink() { S.msgs = S.msgs.filter((m) => m.role !== 'think'); }
  function answer(text, extra = {}) {
    dropThink();
    const i = addMsg({ role: 'agent', text, ...extra });
    S.busy = false; paintLog(); typeIn(i); paintState(); save();
    if (S.voice) speak(text, { interrupt: true, tag: i });
    return i;
  }
  function exampleAnswer(q) { answer(EXAMPLES[q] || EX_DEFAULT, { example: true }); }
  function setQuota(z) { if (z && Number.isFinite(z.limit)) { S.quota = { used: z.used, limit: z.limit, plan: z.plan }; paintQuota(); } }
  const isOffline = (e) => e && (e.status === 0 || (e.status === 404 || e.status === 405 || e.status === 501) && /^HTTP_/.test(e.code || '') || e.status === 502 || e.status === 503 && e.code !== 'tts_unavailable' && e.code !== 'storage_limit' || e.status >= 520 || e.code === 'NETWORK' || e.code === 'engine_unreachable');

  async function ask(qIn) {
    const q = String(qIn || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (!q || S.busy) return;
    voiceStop();
    addMsg({ role: 'user', text: q });
    S.busy = true; addMsg({ role: 'think', text: 'Reading what I can see' }); paintLog(); paintState();
    const send = el && $('[data-send]', el); if (send) send.disabled = true;
    try {
      if (S.offline) { await sleep(700); exampleAnswer(q); return; }
      let ctx = await gather();
      const history = historyOut().slice(0, -1);
      let r = await X.api('/ask', { method: 'POST', body: { question: q, context: ctx, history }, timeout: 45000 });
      setQuota(r.quota);
      if (r.tool && TOOL_RUN[r.tool.tool]) {
        // the agent asked for one tool: run it here, then ask once more with the result
        dropThink();
        if (r.say) addMsg({ role: 'agent', text: r.say, model: 'route', quiet: true });
        const ti = addMsg({ role: 'tool', tool: r.tool.tool, args: r.tool.args, state: 'run', pct: 0.04, lines: [] });
        paintLog();
        const card = toolCard(ti), ctl = new AbortController(); S.abort = ctl;
        let result;
        try { result = await TOOL_RUN[r.tool.tool](r.tool.args, card, ctl.signal); }
        catch (e) {
          if (ctl.signal.aborted || (e && (e.name === 'AbortError' || e.code === 'ABORTED'))) { card.done('stop'); S.busy = false; paintState(); save(); return; }
          result = { tool: r.tool.tool, error: (e && e.message) || 'The check failed.' };
        } finally { S.abort = null; }
        card.done(result && result.error ? 'err' : 'done');
        addMsg({ role: 'think', text: 'Reading the result' }); paintLog();
        ctx = { ...(await gather()), toolResult: result };
        if (result && result.tool === 'xray') delete ctx.xray;   // the same report once, as the tool result
        r = await X.api('/ask', { method: 'POST', body: { question: q, context: ctx, history, followup: r.followup }, timeout: 45000 });
        setQuota(r.quota);
      }
      answer(r.answer || 'I could not form an answer from what I can see.', { model: r.model });
    } catch (e) {
      dropThink(); S.busy = false;
      if (isOffline(e)) { S.offline = true; paintState(); exampleAnswer(q); return; }
      let html;
      if (e.code === 'quota') {
        const x = e.extra || {}; setQuota({ used: x.limit, limit: x.limit, plan: x.plan });
        const signed = !!(A() && A().session && A().session());
        html = `<b>That's today's questions.</b><p>${esc(e.message)}</p>${!signed ? `<button type="button" class="sa-btn sa-btn--lime" data-signin>${IC.lock}Sign in with your wallet</button>` : ''}`;
      } else if (e.code === 'rate_limited') html = `<b>One moment.</b><p>${esc(e.message)}</p>`;
      else html = `<b>I could not answer.</b><p>${esc(X.errText ? X.errText(e) : e.message || String(e))}</p><button type="button" class="sa-btn sa-btn--ghost" data-retry="${esc(q)}">${IC.retry}Ask again</button>`;
      addMsg({ role: 'sys', html, tone: e.code === 'quota' ? 'warn' : 'err' }); paintLog(); paintState(); save();
    } finally {
      S.busy = false; paintState();
      const b = el && $('[data-send]', el); if (b) b.disabled = false;
    }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function initRemote() {
    // engine reachable? (EXAMPLE answers while it is not) + plans + the signed-in count
    try { S.health = await X.api('/health', { timeout: 8000, auth: false }); S.offline = false; } catch (e) { S.offline = isOffline(e); }
    try { S.plans = await X.api('/plans', { timeout: 8000, auth: false }); } catch (e) {}
    const a = A();
    if (!S.offline && a && a.session && a.session()) { try { const me = await X.api('/me', { timeout: 8000 }); setQuota({ used: me.usage.asks, limit: me.limits.asks, plan: me.plan.tier }); } catch (e) {} }
    paintState(); paintQuota();
  }

  /* ========================================================== wiring ========================================================== */
  function wire() {
    const form = $('[data-form]', el), ta = $('[data-q]', el);
    if (!el._saWired) { el._saWired = true; el.addEventListener('click', onClick); }
    const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(150, ta.scrollHeight) + 'px'; };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', (e) => { e.preventDefault(); const q = ta.value; ta.value = ''; grow(); ask(q); });
  }
  async function onClick(e) {
      const t = e.target;
      const sg = t.closest('[data-sugg]'); if (sg) { ask(sg.dataset.sugg); return; }
      const sy = t.closest('[data-say]'); if (sy) { const i = sy.dataset.say; if (String(S.speaking) === String(i)) voiceStop(); else { const m = S.msgs[Number(i)]; if (m && m.text) speak(m.text, { interrupt: true, tag: i }); } return; }
      const cp = t.closest('[data-copytext]'); if (cp) { const m = S.msgs[Number(cp.dataset.copytext)]; if (m) { if (X.copy) X.copy(m.text); else try { await navigator.clipboard.writeText(m.text); } catch (er) {} } return; }
      if (t.closest('[data-voice]')) { S.voice = !S.voice; ST.set('slatehood:voice', S.voice); if (!S.voice) voiceStop(); paintVoice(); return; }
      if (t.closest('[data-stop]')) { if (S.abort) S.abort.abort(); return; }
      const rt = t.closest('[data-retry]'); if (rt) { S.msgs = S.msgs.filter((m) => m.role !== 'sys'); const last = S.msgs[S.msgs.length - 1]; if (last && last.role === 'user') S.msgs.pop(); ask(rt.dataset.retry); return; }
      if (t.closest('[data-signin]')) {
        const a = A(); if (!a || !a.ensure) return;
        try { await a.ensure('Signing in gives you your own daily count of questions with your agent.'); S.msgs = S.msgs.filter((m) => !(m.role === 'sys' && m.tone === 'warn')); paintLog(false); await initRemote(); } catch (er) {}
      }
  }
  function onSession() { if (el && el.isConnected && !el.hidden) { S.quota = null; initRemote(); paintMe(); } }
  try { if (window.BA && window.BA.on) window.BA.on(onSession); } catch (e) {}
  if (X.on) {
    X.on('agent', () => { if (el && el.isConnected && !el.hidden) { paintMe(); if (!S.msgs.length) paintLog(false); } });
    X.on('xray', (r) => { if (r && r.token) S.lastXray = r; });   // the X-ray view may announce its finished report
  }

  APP.views.ask = {
    render(root, arg) {
      el = root; root.classList.add('sa-root');
      root.innerHTML = shell();
      wire(); paintVoice(); paintState(); paintQuota(); paintMe(); paintLog();
      initRemote();
      attachSay();
      if (arg && arg.length > 1) { let q = arg; try { q = decodeURIComponent(arg); } catch (e) {} if (q !== S.autoAsked) { S.autoAsked = q; setTimeout(() => ask(q), 200); } }
      setTimeout(() => { const t = $('[data-q]', root); if (t && matchMedia('(hover: hover)').matches) t.focus({ preventScroll: true }); }, 120);
    },
    leave() { if (S.abort) S.abort.abort(); voiceStop(); el = null; },
  };
})();
