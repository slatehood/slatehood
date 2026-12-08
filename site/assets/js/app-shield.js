/* SLATEHOOD — Rug Shield (window.ohShield): X-ray findings turned into rules the agent checks BEFORE any buy (Swap, Autopilot paper
   and live, Watch). Rug Shield refuses launches that break the rules you set; it does not judge a token.
   Facts come from the same sources as Launch X-ray (window.XRAY: Transfer logs, balances now, Blockscout holders) plus the coin's
   Pons record (/api/pons/coins: creator tax, launch time). No fetcher of its own for chain data.
   Rules live inside the agent's signed 'rules' receipt (data.shield), next to the spend rules; with no agent (or unsigned rules) the
   defaults apply. A refusal is a 'shield' receipt signed by the agent key through the same pipeline as every other receipt
   (AGENT.refusal → signed now, or queued until the next unlock), so /verify checks it unchanged.
   Plain script, no dependencies; runs in the browser (window.ohShield) and in Node 22 (globalThis.ohShield) for tests.

   API
     ohShield.DEFS                       rule metadata [{ id, kind: 'max'|'min', unit, label, help }]
     ohShield.defaults() / norm(x)       a full rule set { creator:{on,max}, snipers:{on,max}, tax:{on,max}, holders:{on,min}, top10:{on,max},
                                         age:{on,min}, unverified: 'refuse'|'allow' } (norm fills and clamps anything)
     ohShield.evaluate(rules, facts, why) → { ok, verdict: 'allow'|'refuse', reasons, passed, skipped, on }   (pure)
     ohShield.factsFrom(report, coin, now) → { facts, why, notes }                                          (pure)
     ohShield.measure(ca, o) → Promise<{ ca, symbol, facts, why, notes, report, coin }>    o: { report, coin, signal, onProgress, fresh }
     ohShield.check(ca, o)   → Promise<{ ok, verdict, reasons, receipt, link, queued, text, facts, … }>   the gate before a buy
                             o: { source: 'swap'|'autopilot'|'watch'|…, spend: '0.005 ETH', mode, coin, symbol, rules, sign: true }
     ohShield.rulesInfo()    → { rules, from: 'agent'|'default'|'unsigned' }
     ohShield.refusalText / refusalData / peek(ca) / notify(kind, data) */
(function (G) {
  'use strict';
  const DEFS = [
    { id: 'creator', kind: 'max', unit: '%', def: [true, 10], label: 'Creator holding', what: 'the creator holding',
      help: 'The wallet that created the token holds at most this share of the supply now.' },
    { id: 'snipers', kind: 'max', unit: '%', def: [true, 20], label: 'Early-buyer cluster', what: 'the first-seconds buys',
      help: 'Share of the supply that left the launch curve in the first 2 seconds, creation block included (X-ray’s first number).' },
    { id: 'tax', kind: 'max', unit: '%', def: [true, 5], label: 'Creator tax', what: 'the creator tax',
      help: 'The fee the creator takes on every trade, as Pons reports it for the coin.' },
    { id: 'holders', kind: 'min', unit: 'holders', def: [true, 10], label: 'Holders', what: 'the holder count',
      help: 'At least this many addresses hold the token now (the explorer’s count).' },
    { id: 'top10', kind: 'max', unit: '%', def: [true, 40], label: 'Top 10 holders', what: 'the top 10 holders',
      help: 'The 10 biggest holders together, with the curve, the pool and burn addresses left out, as X-ray counts them.' },
    { id: 'age', kind: 'min', unit: 'min', def: [false, 10], label: 'Token age', what: 'the token age',
      help: 'Only launches at least this many minutes old.' },
  ];
  const BY = Object.fromEntries(DEFS.map((d) => [d.id, d]));
  const CAP = { '%': 100, holders: 1000000, min: 525600 };
  const VERIFY_TTL = 60000, DEDUPE_MS = 120000;
  const ADDR = /^0x[0-9a-fA-F]{40}$/;
  const BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';

  /* ---------- formatting ---------- */
  const r2 = (v) => Math.round(Number(v) * 100) / 100;
  const trim = (s) => s.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
  const fmtP = (v) => { v = Number(v); const a = Math.abs(v); return trim(a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : a > 0 ? v.toFixed(2) : '0') + '%'; };
  const fmtN = (v) => Math.round(Number(v)).toLocaleString('en-US');
  const fmtAge = (m) => { m = Math.max(0, Math.round(Number(m))); if (m < 60) return m + ' min'; if (m < 1440) { const h = Math.floor(m / 60), r = m % 60; return h + ' h' + (r ? ' ' + r + ' min' : ''); } const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d + ' d' + (h ? ' ' + h + ' h' : ''); };
  const fmtV = (id, v) => (v == null ? '–' : BY[id].unit === '%' ? fmtP(v) : BY[id].unit === 'min' ? fmtAge(v) : fmtN(v));
  const short = (a) => (a ? String(a).slice(0, 6) + '…' + String(a).slice(-4) : '');
  const limText = (id, lim) => (BY[id].kind === 'max' ? '≤ ' : '≥ ') + fmtV(id, lim);
  const SAY = {
    creator: (v, l) => `creator holds ${fmtP(v)} (your limit ${fmtP(l)})`,
    snipers: (v, l) => `${fmtP(v)} of the supply was bought in the first 2 seconds (your limit ${fmtP(l)})`,
    tax: (v, l) => `creator tax is ${fmtP(v)} (your limit ${fmtP(l)})`,
    holders: (v, l) => `${fmtN(v)} holder${Math.round(v) === 1 ? '' : 's'} (your minimum ${fmtN(l)})`,
    top10: (v, l) => `top 10 holders hold ${fmtP(v)} (your limit ${fmtP(l)})`,
    age: (v, l) => `token is ${fmtAge(v)} old (your minimum ${fmtAge(l)})`,
  };

  /* ---------- rules ---------- */
  function defaults() { const o = {}; for (const d of DEFS) o[d.id] = { on: d.def[0], [d.kind]: d.def[1] }; o.unverified = 'refuse'; return o; }
  function num(v, unit) {
    const n = typeof v === 'string' ? Number(v.replace(',', '.').trim()) : Number(v);
    if (v === '' || v == null || !Number.isFinite(n) || n < 0) return null;
    const c = Math.min(CAP[unit], n);
    return unit === '%' ? r2(c) : Math.round(c);
  }
  function norm(x) {
    const s = x && typeof x === 'object' ? x : {}, o = {};
    for (const d of DEFS) {
      const r = s[d.id] && typeof s[d.id] === 'object' ? s[d.id] : {};
      const lim = num(r[d.kind], d.unit);
      o[d.id] = { on: typeof r.on === 'boolean' ? r.on : d.def[0], [d.kind]: lim == null ? d.def[1] : lim };
    }
    o.unverified = s.unverified === 'allow' ? 'allow' : 'refuse';
    return o;
  }
  // checks typed values: → { rules } or { error } (plain words)
  function parse(input) {
    const o = {};
    for (const d of DEFS) {
      const r = (input && input[d.id]) || {}, raw = r[d.kind];
      const n = typeof raw === 'string' ? Number(raw.replace(',', '.').trim()) : Number(raw);
      if (raw === '' || raw == null || !Number.isFinite(n) || n < 0) return { error: `${d.label}: type a number${d.unit === '%' ? ' from 0 to 100' : ' of 0 or more'}.` };
      if (d.unit === '%' && n > 100) return { error: `${d.label}: a share of the supply is at most 100%.` };
      if (d.unit !== '%' && n > CAP[d.unit]) return { error: `${d.label}: at most ${fmtN(CAP[d.unit])}.` };
      if (d.unit !== '%' && !Number.isInteger(n)) return { error: `${d.label}: use a whole number.` };
      o[d.id] = { on: !!r.on, [d.kind]: n };
    }
    o.unverified = input && input.unverified === 'allow' ? 'allow' : 'refuse';
    return { rules: norm(o) };
  }
  const anyOn = (R) => DEFS.some((d) => R[d.id] && R[d.id].on);
  function summary(R) { R = norm(R); const on = DEFS.filter((d) => R[d.id].on); return on.length ? on.map((d) => d.label.toLowerCase() + ' ' + limText(d.id, R[d.id][d.kind])).join(', ') : 'all rules off'; }

  /* ---------- evaluation (pure) ---------- */
  function evaluate(rulesIn, facts, why) {
    const R = norm(rulesIn), f = facts || {}, w = why || {}, reasons = [], passed = [], skipped = [];
    let on = 0;
    for (const d of DEFS) {
      const r = R[d.id]; if (!r.on) continue; on++;
      const lim = r[d.kind], v = f[d.id];
      if (v == null || !Number.isFinite(Number(v))) {
        const it = { rule: d.id, limit: lim, value: null, unit: d.unit, unverified: true, text: `could not verify ${d.what}: ${w[d.id] || 'no data'}` };
        (R.unverified === 'allow' ? skipped : reasons).push(it); continue;
      }
      const val = d.unit === '%' ? r2(v) : Math.round(Number(v) * 10) / 10;
      const bad = d.kind === 'max' ? val > lim : val < lim;
      (bad ? reasons : passed).push({ rule: d.id, limit: lim, value: val, unit: d.unit, text: SAY[d.id](val, lim) });
    }
    return { ok: reasons.length === 0, verdict: reasons.length ? 'refuse' : 'allow', reasons, passed, skipped, on, unverified: R.unverified };
  }
  const symOf = (s) => '$' + String(s || '?').replace(/^\$/, '').slice(0, 24);
  function refusalText(symbol, ca, reasons) {
    return `REFUSED buy of ${symOf(symbol)} ${short(ca)}: ` + (reasons || []).map((r) => r.text).join('; ');
  }
  // the data of a 'shield' receipt: the rule, the limit and the measured value of every failing rule, plus every fact read
  function refusalData(o) {
    const d = {
      action: 'buy', verdict: 'refused', ca: String(o.ca).toLowerCase(), symbol: String(o.symbol || '?').replace(/^\$/, '').slice(0, 24),
      text: refusalText(o.symbol, o.ca, o.reasons).slice(0, 600),
      reasons: (o.reasons || []).map((r) => ({ rule: r.rule, limit: r.limit, value: r.value, unit: r.unit })),
      facts: {}, unverified: o.unverified === 'allow' ? 'allow' : 'refuse', source: String(o.source || 'manual').slice(0, 24),
    };
    for (const k of DEFS.map((x) => x.id)) d.facts[k] = o.facts && o.facts[k] != null && Number.isFinite(Number(o.facts[k])) ? Number(o.facts[k]) : null;
    if (o.spend) d.spend = String(o.spend).slice(0, 40);
    if (o.mode) d.mode = String(o.mode).slice(0, 12);
    if (o.read) d.read = o.read;
    return d;
  }

  /* ---------- facts from an X-ray report + the coin's Pons record (pure) ---------- */
  function factsFrom(r, coin, now) {
    now = now || Date.now();
    const facts = { creator: null, snipers: null, tax: null, holders: null, top10: null, age: null }, why = {}, notes = [];
    // Pons: creator tax + launch time (coin: object | {missing:true} | null = Pons did not answer)
    if (coin && !coin.missing) {
      if (coin.creatorTaxBps != null && Number.isFinite(Number(coin.creatorTaxBps))) facts.tax = r2(Number(coin.creatorTaxBps) / 100); else why.tax = 'Pons reports no creator tax for this coin';
    } else why.tax = coin && coin.missing ? 'Pons has no record of this coin, so there is no creator tax to read' : 'Pons did not answer';
    if (coin && !coin.missing && coin.createdAt) facts.age = r2((now / 1000 - Number(coin.createdAt)) / 60);
    if (!r) {
      for (const k of ['creator', 'snipers', 'holders', 'top10']) why[k] = 'the launch could not be read from Robinhood Chain';
      if (facts.age == null) why.age = 'the launch time could not be read';
      return { facts, why, notes };
    }
    if (r.creation && r.creation.time) facts.age = r2((now / 1000 - r.creation.time) / 60);
    // a coin Pons lists as launched straight into a pool: the contract that took ≥50% in the first seconds is that pool (liquidity),
    // left out like X-ray leaves the pool out. Only when Pons confirms it and X-ray found no pool of its own.
    let seed = null;
    const direct = coin && !coin.missing && coin.graduatedAt && coin.createdAt && Math.abs(Number(coin.graduatedAt) - Number(coin.createdAt)) <= 120;
    if (direct && !(r.migration && r.migration.found)) {
      const h = ((r.holders && r.holders.top) || []).find((x) => x && x.contract === true && !x.tag && x.pct >= 50);
      if (h) { seed = h; notes.push(`Pons lists this coin as launched straight into a pool; the contract ${short(h.address)} that holds ${fmtP(h.pct)} is read as that pool and left out.`); }
    }
    // creator holding now
    if (!r.creation || !r.creation.creator) why.creator = 'X-ray found no creator wallet';
    else if (!r.creatorNow) why.creator = 'the creator balance could not be read';
    else facts.creator = r2(r.creatorNow.pct);
    // early-buyer cluster: first 2 seconds
    const firstWin = r.scan && r.creation ? (r.scan.failed || []).some((x) => x.from <= r.creation.block && x.to >= r.creation.block) : false;
    if (!r.launcher) why.snipers = 'no launch mint in the scanned blocks';
    else if (firstWin) why.snipers = 'the first block window could not be read';
    else {
      let v = Number(r.first2s && r.first2s.pct) || 0;
      if (seed) { const tl = (r.timeline || []).filter((e) => e.t < 2 && e.k === 'buy' && String(e.a).toLowerCase() === seed.address); v -= tl.reduce((s, e) => s + (Number(e.p) || 0), 0); if (!tl.length && r.first2s && r.first2s.wallets === 1) v = 0; }
      facts.snipers = r2(Math.max(0, v));
    }
    // holders + top 10
    const H = r.holders || {};
    if (H.count != null && Number.isFinite(Number(H.count))) facts.holders = Number(H.count); else why.holders = 'the explorer gave no holder count';
    if (H.source === 'blockscout' || (H.source === 'chain' && r.scan && r.scan.reachedLatest)) facts.top10 = r2(Math.max(0, (Number(H.top10WalletsPct) || 0) - (seed ? seed.pct : 0)));
    else why.top10 = H.source === 'chain' ? 'holders who arrived after the scanned blocks are not counted' : 'balances now could not be read';
    if (r.scan && r.scan.partial) notes.push(`${(r.scan.failed || []).length} block window(s) could not be read, so some counts may be low.`);
    return { facts, why, notes };
  }

  /* ---------- reading (browser: XRAY + /api/pons/coins) ---------- */
  const XR = () => G.XRAY;
  const mem = new Map(), inflight = new Map();   // ca → { at, m } · ca → promise
  let qTail = Promise.resolve();
  const serial = (fn) => { const p = qTail.then(fn, fn); qTail = p.catch(() => {}); return p; };   // one chain read at a time
  async function ponsCoin(ca, o) {
    if (o.coin && String(o.coin.ca || '').toLowerCase() === ca) return o.coin;
    if (!BROWSER || !/^https?:$/.test(location.protocol) || typeof fetch !== 'function') return null;
    const once = async () => {
      const r = await fetch('/api/pons/coins?ca=' + ca, { cache: 'no-store', signal: o.signal });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !Array.isArray(j.items)) return null;
      return j.items.find((x) => x && String(x.ca).toLowerCase() === ca) || { ca, missing: true };
    };
    try {
      let c = await once();
      // "missing" is also what a slow Pons answer looks like: ask once more (the worker keeps an answer 10 s)
      if (!c || c.missing) { await new Promise((res) => setTimeout(res, 10500)); const c2 = await once(); if (c2) c = c2; }
      return c;
    } catch (e) { if (e && e.name === 'AbortError' && o.signal && o.signal.aborted) throw e; return null; }
  }
  async function measure(caIn, o = {}) {
    const ca = String(caIn || '').trim().toLowerCase();
    if (!ADDR.test(ca)) throw Object.assign(new Error('That is not a token contract address.'), { code: 'BAD_ADDRESS' });
    const hit = mem.get(ca);
    if (!o.fresh && !o.report && hit && Date.now() - hit.at < VERIFY_TTL) return hit.m;
    if (!o.report && inflight.has(ca)) return inflight.get(ca);
    const run = (async () => {
      const coinP = ponsCoin(ca, o);
      let rep = o.report || null, err = null;
      if (!rep) {
        const X = XR();
        if (!X) err = Object.assign(new Error('the X-ray reader did not load'), { code: 'NO_XRAY' });
        else {
          rep = (!o.fresh && (X.cached(ca, X.DEF_BLOCKS))) || null;
          if (!rep) {
            try { rep = await serial(() => X.run(ca, { signal: o.signal, onProgress: o.onProgress, fresh: !!o.fresh })); }
            catch (e) { if (e && e.code === 'ABORTED') throw e; err = e; }
          }
        }
      }
      const coin = await coinP;
      const fr = factsFrom(rep, coin);
      if (err) { const msg = err.code === 'EOA' ? 'this address is a wallet, not a token' : err.code === 'NOT_TOKEN' ? 'this contract is not an ERC-20 token' : 'Robinhood Chain did not answer (' + String(err.message || err).slice(0, 90) + ')'; for (const k of ['creator', 'snipers', 'holders', 'top10']) fr.why[k] = msg; if (fr.facts.age == null) fr.why.age = msg; }
      const symbol = (rep && rep.token && rep.token.symbol) || (coin && !coin.missing && coin.symbol) || o.symbol || '?';
      const m = { ca, symbol, name: (rep && rep.token && rep.token.name) || (coin && coin.name) || '', facts: fr.facts, why: fr.why, notes: fr.notes, error: err ? { code: err.code || 'RPC', message: String(err.message || err).slice(0, 200) } : null,
        read: rep ? { blocks: [rep.scan.from, rep.scan.to], holders: rep.holders.source, pons: !!(coin && !coin.missing) } : { pons: !!(coin && !coin.missing) }, report: rep, coin, at: Date.now() };
      if (!err && !o.report) mem.set(ca, { at: Date.now(), m });
      if (mem.size > 200) mem.delete(mem.keys().next().value);
      return m;
    })();
    if (!o.report) { inflight.set(ca, run); run.finally(() => inflight.delete(ca)).catch(() => {}); }
    return run;
  }

  /* ---------- the agent's rules ---------- */
  function rulesInfo() {
    const A = G.AGENT;
    if (A && typeof A.shield === 'function') { try { const s = A.shield(); if (s && s.rules) return { rules: norm(s.rules), from: s.from || 'agent', at: s.at || null }; } catch (e) {} }
    return { rules: defaults(), from: 'default', at: null };
  }

  /* ---------- notify (Telegram part): never throws into the flow ---------- */
  function notify(kind, data) {
    try { const f = G.ohNotify; if (typeof f === 'function') { const r = f(kind, data); if (r && typeof r.then === 'function') r.then(null, () => {}); } } catch (e) {}
  }

  /* ---------- the gate before a buy ---------- */
  const recent = new Map();   // ca|source|reasons → { at, out } (one refusal receipt per attempt burst)
  const verdicts = new Map(); // ca → last verdict with the DEFAULT rules (radar badges)
  async function check(caIn, o = {}) {
    const ca = String(caIn || '').trim().toLowerCase();
    const info = o.rules ? { rules: norm(o.rules), from: 'given' } : rulesInfo(), R = info.rules;
    const base = { ca, symbol: o.symbol || (o.coin && o.coin.symbol) || '?', rules: R, from: info.from, receipt: null, link: null, queued: false, text: null, facts: null, why: {}, notes: [], reasons: [], passed: [], skipped: [] };
    if (!ADDR.test(ca)) { const rs = [{ rule: 'token', limit: null, value: null, unit: '', text: 'could not verify the token: that is not a contract address' }]; return Object.assign(base, { ok: false, verdict: 'refuse', reasons: rs, text: refusalText(base.symbol, ca, rs) }); }
    if (!anyOn(R)) return Object.assign(base, { ok: true, verdict: 'allow', off: true });
    let m;
    try { m = await measure(ca, o); }
    catch (e) { if (e && (e.code === 'ABORTED' || e.name === 'AbortError')) throw e; m = { ca, symbol: base.symbol, facts: {}, why: Object.fromEntries(DEFS.map((d) => [d.id, String((e && e.message) || e).slice(0, 120)])), notes: [], read: null }; }
    const ev = evaluate(R, m.facts, m.why);
    const out = Object.assign(base, { symbol: m.symbol && m.symbol !== '?' ? m.symbol : base.symbol, name: m.name || '', facts: m.facts, why: m.why, notes: m.notes || [], read: m.read || null, ok: ev.ok, verdict: ev.verdict, reasons: ev.reasons, passed: ev.passed, skipped: ev.skipped });
    if (info.from === 'default' || o.rules) verdicts.set(ca, { at: Date.now(), ok: ev.ok, reasons: ev.reasons, symbol: out.symbol });
    if (!ev.ok) {
      out.text = refusalText(out.symbol, ca, ev.reasons);
      if (o.sign !== false) Object.assign(out, refuse(out, o));
    }
    if (BROWSER) { try { document.dispatchEvent(new CustomEvent('ohshield', { detail: out })); } catch (e) {} }
    return out;
  }
  function refuse(out, o) {
    const key = out.ca + '|' + (o.source || 'manual') + '|' + out.reasons.map((r) => r.rule + ':' + r.value).join(',');
    const prev = recent.get(key);
    if (prev && Date.now() - prev.at < DEDUPE_MS) return prev.res;
    const data = refusalData({ ca: out.ca, symbol: out.symbol, reasons: out.reasons, facts: out.facts, unverified: out.rules.unverified, source: o.source, spend: o.spend, mode: o.mode, read: out.read || undefined });
    let receipt = null, queued = false, agent = false;
    const A = G.AGENT;
    if (A && typeof A.refusal === 'function') { try { const r = A.refusal(data); if (r) { agent = true; receipt = r.receipt || null; queued = !!r.queued; } } catch (e) { console.warn('shield: could not sign the refusal', e); } }
    let link = null;
    if (receipt) { try { const rel = typeof A.link === 'function' ? A.link(receipt) : null; link = rel ? (BROWSER ? location.origin : 'https://slatehood.xyz') + rel : null; } catch (e) {} }
    const res = { receipt, link, queued, agent, data };
    recent.set(key, { at: Date.now(), res }); if (recent.size > 100) recent.delete(recent.keys().next().value);
    notify('shield', { ca: out.ca, symbol: out.symbol, action: 'buy', reasons: out.reasons.map((r) => ({ rule: r.rule, limit: r.limit, value: r.value })), receipt: link, text: out.text, source: o.source || 'manual', queued });
    return res;
  }
  const peek = (ca) => { const v = verdicts.get(String(ca || '').toLowerCase()); return v && Date.now() - v.at < 600000 ? v : null; };

  G.ohShield = { DEFS, defaults, norm, parse, anyOn, summary, evaluate, factsFrom, measure, check, rulesInfo, refusalText, refusalData, peek, notify,
    fmt: { pct: fmtP, n: fmtN, age: fmtAge, value: fmtV, limit: limText, short } };
})(typeof window !== 'undefined' ? window : globalThis);
