/* SLATEHOOD app — Watch (#watch[/<address>]): follow wallets and tokens on Robinhood Chain while this tab is open. Every 30 s (only
   while the page is visible) the agent reads the new blocks over public RPC: ETH balance changes, token transfers in and out of
   watched wallets, and transfers of watched tokens. Live feed, optional voice line (window.AGENT.say) and browser notification.
   Slots: 3 free; 10 for wallets holding ≥ holderMin $SLATEHOOD once the contract exists (balanceOf read on-chain). Stored in this
   browser only. Read-only. Exposes window.BWATCH.add(addr, label, kind) for other views. Needs lib/xray.js (window.XRAY.net). */
(() => {
  'use strict';
  const X = window.BX, APP = window.BAPP = window.BAPP || { views: {} }, { $, $$, esc, I } = X;
  const NET = () => window.XRAY && window.XRAY.net;
  const KEY = 'slatehood:watch:v1', TOKS = 'slatehood:watch:tok', POLL = 30000, FEED_MAX = 120, CATCHUP = 6000, FREE = 3, HOLDER = 10, PRO = 25; // = engine plans
  const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const eye = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const bell = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.3 20a2 2 0 0 0 3.4 0"/></svg>';
  const scanIc = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>';
  const cs = (a) => (a && window.BC && window.BC.checksum ? (() => { try { return window.BC.checksum(a); } catch (e) { return a; } })() : a || '');
  const big = (h) => { try { return h == null || h === '0x' ? 0n : BigInt(h); } catch (e) { return 0n; } };
  const hex = (n) => '0x' + n.toString(16);
  const pad = (a) => '0x' + a.replace(/^0x/, '').toLowerCase().padStart(64, '0');
  const tAddr = (t) => '0x' + String(t).slice(-40).toLowerCase();
  const n0 = (v) => Number(v || 0).toLocaleString('en-US');

  const load = () => { const s = X.store.get(KEY, null) || {}; return { items: Array.isArray(s.items) ? s.items.filter((i) => i && X.ADDR.test(i.addr)) : [], feed: Array.isArray(s.feed) ? s.feed.slice(0, FEED_MAX) : [], voice: !!s.voice, notify: !!s.notify }; };
  let S = load();
  const save = () => X.store.set(KEY, { items: S.items, feed: S.feed.slice(0, FEED_MAX), voice: S.voice, notify: S.notify });
  const toks = X.store.get(TOKS, {}) || {};
  let el = null, active = false, timer = null, cdT = null, nextAt = 0, last = 0, busy = false, pctl = null, tierC = { at: 0, v: null, who: null }, stat = { tone: 'idle', text: 'Starting…', block: 0 };
  const base = new Map(), seen = new Map(); // addr → ETH wei (this session) · addr → transfers seen this session

  /* ---------- tier ---------- */
  async function tier(force) {
    const CFG = window.SLATEHOOD || {}, W = window.BW, ca = String(CFG.contractAddress || '').trim();
    if (!X.ADDR.test(ca)) return { n: FREE, kind: 'free', why: 'noca' };
    if (!W || !W.addr) return { n: FREE, kind: 'free', why: 'noconnect' };
    if (!force && tierC.v && tierC.who === W.addr && Date.now() - tierC.at < 300000) return tierC.v;
    let v;
    try {
      const [b, d] = await NET().batch('state', [{ method: 'eth_call', params: [{ to: ca, data: '0x70a08231' + pad(W.addr).slice(2) }, 'latest'] }, { method: 'eth_call', params: [{ to: ca, data: '0x313ce567' }, 'latest'] }], { tries: 3 });
      if (!b.result) throw new Error('no balance');
      const dec = d.result ? Number(big(d.result.slice(0, 66))) : 18, bal = big(b.result.slice(0, 66));
      const need = BigInt(Math.round(Number(CFG.holderMin) || 0)) * 10n ** BigInt(dec), pro = BigInt(Math.round(Number(CFG.proMin) || 0)) * 10n ** BigInt(dec), whole = Number(bal / 10n ** BigInt(dec));
      v = pro > 0n && bal >= pro ? { n: PRO, kind: 'pro', bal: whole } : need > 0n && bal >= need ? { n: HOLDER, kind: 'holder', bal: whole } : { n: FREE, kind: 'free', why: 'low', bal: whole };
    } catch (e) { v = { n: FREE, kind: 'free', why: 'err' }; }
    tierC = { at: Date.now(), v, who: W.addr };
    return v;
  }
  function tierText(t) {
    const CFG = window.SLATEHOOD || {}, min = n0(CFG.holderMin);
    if (t.kind === 'pro') return `<b>Pro</b> · ${S.items.length} of ${PRO} slots · you hold ${n0(t.bal)} $${esc(CFG.ticker || 'SLATEHOOD')}`;
    if (t.kind === 'holder') return `<b>Holder</b> · ${S.items.length} of ${HOLDER} slots · you hold ${n0(t.bal)} $${esc(CFG.ticker || 'SLATEHOOD')}`;
    if (t.why === 'noca') return `<b>Free</b> · ${S.items.length} of ${FREE} slots`;
    if (t.why === 'noconnect') return `<b>Free</b> · ${S.items.length} of ${FREE} slots · connect a wallet holding ${min} $${esc(CFG.ticker || 'SLATEHOOD')} for ${HOLDER}`;
    if (t.why === 'err') return `<b>Free</b> · ${S.items.length} of ${FREE} slots · your $${esc(CFG.ticker || 'SLATEHOOD')} balance could not be read just now`;
    return `<b>Free</b> · ${S.items.length} of ${FREE} slots · hold ${min} $${esc(CFG.ticker || 'SLATEHOOD')} for ${HOLDER} (you hold ${n0(t.bal)})`;
  }

  /* ---------- add / remove ---------- */
  async function add(addrIn, label, kindHint) {
    const a = String(addrIn || '').trim();
    if (!X.ADDR.test(a)) return { ok: false, why: 'That is not an address. It should be 0x followed by 40 letters and numbers.' };
    if (!NET()) return { ok: false, why: 'The chain reader did not load. Reload the page.' };
    const addr = a.toLowerCase();
    if (S.items.some((i) => i.addr === addr)) return { ok: false, why: 'This address is already on your watch list.' };
    const t = await tier();
    if (S.items.length >= t.n) return { ok: false, why: t.kind !== 'free' ? `All ${t.n} slots are in use. Remove one first.` : `All ${FREE} free slots are in use. Remove one first${t.why === 'noca' ? '' : ', or hold ' + n0((window.SLATEHOOD || {}).holderMin) + ' $' + ((window.SLATEHOOD || {}).ticker || 'SLATEHOOD') + ' for ' + HOLDER}.` };
    let res;
    try {
      const c = (d) => ({ method: 'eth_call', params: [{ to: addr, data: d }, 'latest'] });
      res = await NET().batch('state', [{ method: 'eth_getCode', params: [addr, 'latest'] }, c('0x313ce567'), c('0x95d89b41'), c('0x06fdde03'), { method: 'eth_getBalance', params: [addr, 'latest'] }, c('0x18160ddd')], { tries: 4 });
    } catch (e) { return { ok: false, why: 'The chain nodes did not answer. Try again in a moment.' }; }
    if (res[0].error) return { ok: false, why: 'The chain nodes did not answer. Try again in a moment.' };
    const code = res[0].result && res[0].result !== '0x', isTok = code && res[1].result && res[1].result.length >= 66 && res[5].result && res[5].result.length >= 66;
    const item = { addr, kind: isTok ? 'token' : code ? 'contract' : 'wallet', label: String(label || '').trim().slice(0, 40), at: Date.now() };
    if (kindHint === 'token' && !isTok) return { ok: false, why: 'This address does not answer like a token.' };
    if (isTok) { item.dec = Number(big(res[1].result.slice(0, 66))); item.sym = NET().decStr(res[2].result) || '?'; item.name = NET().decStr(res[3].result) || ''; toks[addr] = { s: item.sym, d: item.dec }; X.store.set(TOKS, toks); }
    if (!item.label) item.label = isTok ? '$' + item.sym : code ? 'Contract ' + X.short(addr, 3) : 'Wallet ' + X.short(addr, 3);
    if (!isTok && res[4].result) base.set(addr, big(res[4].result));
    S.items.push(item); save();
    pushFeed([{ tone: 'flat', who: item.label, text: `Now watching ${item.kind === 'token' ? 'token' : item.kind} ${X.short(cs(addr))}${!isTok && res[4].result ? ` · ${fmtEth(big(res[4].result))} ETH` : ''}.`, b: stat.block }], true);
    if (el && active) { paint(); kick(800); }
    return { ok: true, item };
  }
  function remove(addr) {
    const i = S.items.findIndex((x) => x.addr === addr); if (i < 0) return;
    const [it] = S.items.splice(i, 1); base.delete(addr); save();
    const fe = el && $('[data-ferr]', el); if (fe) fe.hidden = true; // a "slots in use" error is stale once a slot is free
    pushFeed([{ tone: 'flat', who: it.label, text: 'Removed from the watch list.', b: stat.block }], true);
    paint();
  }

  /* ---------- feed ---------- */
  const fmtEth = (wei) => { const v = Number(X.units(wei < 0n ? -wei : wei, 18)); return (wei < 0n ? '−' : '') + (v >= 1 ? v.toFixed(4) : v >= 0.0001 ? v.toPrecision(4) : v > 0 ? '<0.0001' : '0'); };
  const fmtTok = (raw, dec) => X.num(Number(X.units(raw, dec)));
  function pushFeed(list, quiet) {
    if (!list.length) return;
    const now = Date.now();
    list.forEach((e, k) => { e.id = now.toString(36) + k + Math.random().toString(36).slice(2, 5); e.at = e.at || now; });
    S.feed = list.concat(S.feed).slice(0, FEED_MAX); save();
    if (el && active) paintFeed(list.length);
    if (quiet) return;
    const first = list[0], line = list.length === 1 ? `${first.who}: ${first.say || first.text}` : `${list.length} new events. ${first.who}: ${first.say || first.text}`;
    if (S.voice && window.AGENT && typeof window.AGENT.say === 'function') { try { window.AGENT.say(line.slice(0, 220)); } catch (e) {} }
    if (S.notify && 'Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) { try { new Notification('Slatehood · Watch', { body: line.slice(0, 180), icon: '/icon-192.png', tag: 'slatehood-watch' }); } catch (e) {} }
    // Agent on Telegram (app-tg.js): a DM for holders whose agent is linked; a no-op otherwise
    if (typeof window.ohNotify === 'function') {
      try {
        const loud = list.filter((e) => !e.quiet), kindOf = new Map(S.items.map((i) => [i.addr, i.kind]));
        if (loud.length) window.ohNotify('watch', { count: loud.length, events: loud.slice(0, 5).map((e) => ({ who: String(e.who || '').slice(0, 40), text: String(e.text || '').slice(0, 200), tx: e.tx || undefined, token: kindOf.get(e.addr) === 'token' ? e.addr : undefined })) });
      } catch (e) {}
    }
  }

  /* ---------- polling ---------- */
  async function tokMeta(addrs, sig) {
    const need = [...new Set(addrs)].filter((a) => !toks[a]).slice(0, 12); if (!need.length) return;
    const calls = []; need.forEach((a) => { calls.push({ method: 'eth_call', params: [{ to: a, data: '0x95d89b41' }, 'latest'] }, { method: 'eth_call', params: [{ to: a, data: '0x313ce567' }, 'latest'] }); });
    try { const r = await NET().batch('state', calls, { signal: sig, tries: 2 }); need.forEach((a, k) => { const s = r[k * 2], d = r[k * 2 + 1]; if (d && d.result && d.result.length >= 66) toks[a] = { s: NET().decStr(s && s.result) || '?', d: Number(big(d.result.slice(0, 66))) }; }); X.store.set(TOKS, toks); } catch (e) {}
  }
  const tokName = (a) => (toks[a] ? '$' + toks[a].s : 'token ' + X.short(a, 3));
  async function poll() {
    if (busy || !active || document.hidden || !NET()) return;
    busy = true; pctl = new AbortController(); const sig = pctl.signal;
    try {
      const t = await tier(), items = S.items.slice(0, t.n);
      if (!items.length) { setStat('idle', 'Add a wallet or a token to start.'); return; }
      const head = Number(big(await NET().call('state', 'eth_blockNumber', [], { signal: sig, tries: 3 })));
      const wallets = items.filter((i) => i.kind !== 'token'), tokens = items.filter((i) => i.kind === 'token');
      const out = [];
      if (wallets.length) {
        const rs = await NET().batch('state', wallets.map((i) => ({ method: 'eth_getBalance', params: [i.addr, 'latest'] })), { signal: sig, tries: 3 });
        wallets.forEach((i, k) => {
          const r = rs[k]; if (!r || r.result == null) return; const v = big(r.result), old = base.get(i.addr);
          if (old != null && v !== old) { const d = v - old; out.push({ tone: d > 0n ? 'up' : 'down', who: i.label, addr: i.addr, text: `ETH ${d > 0n ? '+' : ''}${fmtEth(d)} · now ${fmtEth(v)} ETH`, say: `${d > 0n ? 'received' : 'sent'} ${fmtEth(d < 0n ? -d : d)} ETH`, b: head }); }
          base.set(i.addr, v); i.eth = v.toString();
        });
      }
      let skipped = 0;
      if (!last) last = head;
      else if (head > last) {
        let from = last + 1; const to = head;
        if (to - from + 1 > CATCHUP) { skipped = to - CATCHUP + 1 - from; from = to - CATCHUP + 1; }
        const logs = new Map();
        for (let a = from; a <= to; a += 2000) {
          const b = Math.min(to, a + 1999), qs = [];
          if (tokens.length) qs.push(NET().call('logs', 'eth_getLogs', [{ address: tokens.map((i) => i.addr), topics: [TRANSFER], fromBlock: hex(a), toBlock: hex(b) }], { signal: sig, tries: 4 }));
          if (wallets.length) { const tp = wallets.map((i) => pad(i.addr)); qs.push(NET().call('logs', 'eth_getLogs', [{ topics: [TRANSFER, tp], fromBlock: hex(a), toBlock: hex(b) }], { signal: sig, tries: 4 }), NET().call('logs', 'eth_getLogs', [{ topics: [TRANSFER, null, tp], fromBlock: hex(a), toBlock: hex(b) }], { signal: sig, tries: 4 })); }
          (await Promise.all(qs)).forEach((arr) => (arr || []).forEach((l) => { if (l && !l.removed && l.topics && l.topics.length >= 3) logs.set(l.transactionHash + ':' + l.logIndex, l); }));
        }
        const L = [...logs.values()].sort((x, y) => Number(big(x.blockNumber) - big(y.blockNumber)) || Number(big(x.logIndex) - big(y.logIndex)));
        await tokMeta(L.filter((l) => l.topics.length === 3).map((l) => String(l.address).toLowerCase()), sig);
        out.push(...events(L, wallets, tokens));
        last = to;
      }
      if (skipped > 0) out.push({ tone: 'flat', who: 'Watch', text: `${n0(skipped)} blocks were skipped while this tab was hidden or offline; only the last ${n0(CATCHUP)} were read.`, b: head, quiet: true });
      stat.block = head;
      setStat('ok', `Live · #${n0(head)}`);
      const loud = out.filter((e) => !e.quiet);
      pushFeed(out.reverse(), !loud.length);
      paintItems();
    } catch (e) {
      if (e && e.code === 'ABORTED') return;
      setStat('err', 'The chain nodes did not answer. Trying again in 30 s.');
    } finally { busy = false; if (active) schedule(); }
  }
  function events(L, wallets, tokens) {
    const out = [], W = new Map(wallets.map((i) => [i.addr, i])), T = new Map(tokens.map((i) => [i.addr, i]));
    // watched tokens: one line per transfer when few, otherwise a summary
    const byTok = new Map(); for (const l of L) { const a = String(l.address).toLowerCase(); if (T.has(a)) { let g = byTok.get(a); if (!g) byTok.set(a, (g = [])); g.push(l); } }
    for (const [a, g] of byTok) {
      const it = T.get(a), dec = it.dec != null ? it.dec : 18; seen.set(a, (seen.get(a) || 0) + g.length);
      if (g.length <= 4) g.forEach((l) => out.push({ tone: 'flat', who: it.label, addr: a, text: `${X.short(cs(tAddr(l.topics[1])))} → ${X.short(cs(tAddr(l.topics[2])))} · ${fmtTok(big(l.data.slice(0, 66)), dec)} ${it.sym ? '$' + it.sym : ''}`, say: `${fmtTok(big(l.data.slice(0, 66)), dec)} moved`, tx: l.transactionHash, b: Number(big(l.blockNumber)) }));
      else { let sum = 0n, top = null; g.forEach((l) => { const v = big(l.data.slice(0, 66)); sum += v; if (!top || v > big(top.data.slice(0, 66))) top = l; }); out.push({ tone: 'flat', who: it.label, addr: a, text: `${g.length} transfers · ${fmtTok(sum, dec)} moved · biggest ${fmtTok(big(top.data.slice(0, 66)), dec)} ${X.short(cs(tAddr(top.topics[1])))} → ${X.short(cs(tAddr(top.topics[2])))}`, say: `${g.length} transfers`, tx: top.transactionHash, b: Number(big(top.blockNumber)) }); }
    }
    // watched wallets: in / out
    for (const [a, it] of W) {
      const mine = L.filter((l) => tAddr(l.topics[1]) === a || tAddr(l.topics[2]) === a);
      if (!mine.length) continue; seen.set(a, (seen.get(a) || 0) + mine.length);
      if (mine.length <= 5) mine.forEach((l) => {
        const ta = String(l.address).toLowerCase(), inn = tAddr(l.topics[2]) === a, other = inn ? tAddr(l.topics[1]) : tAddr(l.topics[2]);
        const nft = l.topics.length === 4, m = toks[ta];
        const amt = nft ? `NFT #${big(l.topics[3]).toString().slice(0, 12)}` : m ? `${fmtTok(big(l.data.slice(0, 66)), m.d)} $${m.s}` : `${tokName(ta)} (amount unknown decimals)`;
        out.push({ tone: inn ? 'up' : 'down', who: it.label, addr: a, text: `${inn ? 'received' : 'sent'} ${amt} ${inn ? 'from' : 'to'} ${other === '0x0000000000000000000000000000000000000000' ? 'the zero address' : X.short(cs(other))}`, say: `${inn ? 'received' : 'sent'} ${nft ? 'an NFT' : amt}`, tx: l.transactionHash, b: Number(big(l.blockNumber)) });
      });
      else { const ins = mine.filter((l) => tAddr(l.topics[2]) === a).length, cnt = new Map(); mine.forEach((l) => { const ta = String(l.address).toLowerCase(); cnt.set(ta, (cnt.get(ta) || 0) + 1); }); const topT = [...cnt].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([ta, n]) => `${tokName(ta)} ×${n}`).join(', ');
        out.push({ tone: 'flat', who: it.label, addr: a, text: `${mine.length} token transfers (${ins} in, ${mine.length - ins} out) · ${topT}`, say: `${mine.length} token transfers`, tx: mine[mine.length - 1].transactionHash, b: Number(big(mine[mine.length - 1].blockNumber)) }); }
    }
    return out;
  }
  function schedule() { clearTimeout(timer); if (!active || document.hidden) return; nextAt = Date.now() + POLL; timer = setTimeout(poll, POLL); }
  function kick(ms) { clearTimeout(timer); if (!active || document.hidden) return; nextAt = Date.now() + (ms || 0); timer = setTimeout(poll, ms || 0); }
  function setStat(tone, text) { stat.tone = tone; stat.text = text; paintStat(); }
  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) { clearTimeout(timer); if (pctl) pctl.abort(); setStat('idle', 'Paused while this tab is hidden'); }
    else kick(400);
  });

  /* ---------- UI ---------- */
  function build() {
    const canSay = !!(window.AGENT && typeof window.AGENT.say === 'function'), canNote = 'Notification' in window;
    el.innerHTML = `<div class="xr wt">
      <header class="xr-hero">
        <div class="xr-hero__t"><span class="xr-kick"><i></i>Watch · Robinhood Chain</span><h1 class="xr-h1">Watch wallets and tokens.</h1>
          <p class="xr-lead">Add a wallet or a token contract. While this tab is open, your agent reads every new block each 30 seconds: ETH in and out, token transfers, and what a watched token does. The list stays in this browser.</p></div>
        <form class="xr-form wt-form" data-add novalidate>
          <label class="xr-field"><span class="xr-field__p">0x</span><input data-addr placeholder="Wallet or token address" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Address to watch"></label>
          <label class="xr-field wt-label"><input data-label placeholder="Label (optional)" maxlength="40" autocomplete="off" aria-label="Label"></label>
          <button class="bx-btn bx-btn--ember xr-go" type="submit">${I.plus}<span>Watch</span></button>
        </form>
        <p class="xr-ferr" data-ferr role="alert" hidden></p>
        <div class="wt-bar"><span class="wt-tier" data-tier>…</span><span class="wt-opts">
          ${canSay ? `<button class="xr-chip" type="button" data-opt="voice" aria-pressed="${S.voice}">${I.vol}<span>Voice</span></button>` : ''}
          ${canNote ? `<button class="xr-chip" type="button" data-opt="notify" aria-pressed="${S.notify}">${bell}<span>Notify</span></button>` : ''}
          ${window.BW && window.BW.addr ? `<button class="xr-chip" type="button" data-mine>${I.wallet}<span>Watch my wallet</span></button>` : ''}</span></div>
      </header>
      <section class="wt-items" data-items></section>
      <section class="xr-panel xr-term wt-feed" aria-label="Live feed">
        <div class="xr-term__bar"><span class="xr-pulse" data-wpulse></span><b data-wst>Starting</b><span class="xr-term__sp"></span><span class="xr-term__time mono" data-wcd></span><button class="xr-btn-s" type="button" data-now>${I.refresh}<span>Check now</span></button><button class="xr-btn-s" type="button" data-clear>${I.trash}<span>Clear</span></button></div>
        <ol class="xr-log mono wt-log" data-feed aria-live="polite"></ol>
      </section>
      <p class="xr-fine">${I.info}<span>Reads public Robinhood Chain RPC only while this page is visible: no server keeps watching for you, and closing the tab stops it. Blocks missed while hidden are read when you come back (up to the last ${n0(CATCHUP)}, about 10 minutes). Times are UTC.</span></p>
    </div>`;
    $('[data-add]', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('[data-add] button[type=submit]', el), a = $('[data-addr]', el).value, lb = $('[data-label]', el).value, fe = $('[data-ferr]', el);
      btn.disabled = true; fe.hidden = true;
      const r = await add(a, lb); btn.disabled = false;
      if (r.ok) { $('[data-addr]', el).value = ''; $('[data-label]', el).value = ''; X.toast(`Watching ${r.item.label}.`); }
      else { fe.hidden = false; fe.textContent = r.why; }
    });
    el.addEventListener('click', onClick);
    el.dataset.built = '1';
  }
  async function onClick(e) {
    const b = e.target.closest('button,[data-x]'); if (!b) return;
    if (b.dataset.opt) {
      const k = b.dataset.opt;
      if (k === 'notify' && !S.notify && 'Notification' in window && Notification.permission !== 'granted') {
        let p = Notification.permission; try { p = await Notification.requestPermission(); } catch (er) {}
        if (p !== 'granted') { X.toast('Notifications are blocked for this site in your browser settings.', 'warn'); return; }
      }
      S[k] = !S[k]; save(); b.setAttribute('aria-pressed', String(S[k]));
      if (k === 'voice' && S.voice && window.AGENT && window.AGENT.say) try { window.AGENT.say('Voice is on. I will read new watch events out loud.'); } catch (er) {}
    } else if (b.hasAttribute('data-now')) kick(0);
    else if (b.hasAttribute('data-clear')) { S.feed = []; save(); paintFeed(0); }
    else if (b.hasAttribute('data-mine')) { const r = await add(window.BW.addr, 'My wallet'); X.toast(r.ok ? 'Watching your wallet.' : r.why, r.ok ? '' : 'warn'); }
    else if (b.dataset.rm) { const it = S.items.find((x) => x.addr === b.dataset.rm); if (it && (await X.confirmBox({ title: 'Stop watching?', text: `${esc(it.label)} (${esc(X.short(cs(it.addr)))}) leaves the list. You can add it again any time.`, ok: 'Remove' }))) remove(it.addr); }
    else if (b.dataset.ren) {
      const it = S.items.find((x) => x.addr === b.dataset.ren); if (!it) return;
      const card = b.closest('.wt-item'), h = $('.wt-item__l', card); const inp = document.createElement('input'); inp.className = 'wt-ren'; inp.value = it.label; inp.maxLength = 40; inp.setAttribute('aria-label', 'New label');
      h.replaceWith(inp); inp.focus(); inp.select();
      const done = (ok) => { if (ok && inp.value.trim()) { it.label = inp.value.trim().slice(0, 40); save(); } paintItems(); };
      inp.addEventListener('keydown', (k) => { if (k.key === 'Enter') done(true); if (k.key === 'Escape') done(false); });
      inp.addEventListener('blur', () => done(true), { once: true });
    }
  }
  async function paint() { if (!el) return; paintItems(); paintFeed(0); paintStat(); const t = await tier(); const tt = $('[data-tier]', el); if (tt) tt.innerHTML = tierText(t); paintItems(t.n); }
  function paintItems(n) {
    const box = el && $('[data-items]', el); if (!box) return;
    const lim = n || (tierC.v && tierC.v.n) || FREE;
    if (!S.items.length) { box.innerHTML = `<div class="xr-panel xr-state wt-empty"><span class="xr-state__ic">${eye}</span><b>Nothing on the list yet</b><p>Paste a wallet or a token contract above. Tokens show every transfer; wallets show ETH and token moves in and out.</p></div>`; return; }
    box.innerHTML = S.items.map((it, k) => {
      const paused = k >= lim, eth = it.eth != null ? fmtEth(big(it.eth)) : base.has(it.addr) ? fmtEth(base.get(it.addr)) : null, n2 = seen.get(it.addr) || 0;
      const lastE = S.feed.find((f) => f.addr === it.addr && f.tone !== 'flat') || S.feed.find((f) => f.addr === it.addr);
      return `<article class="xr-panel wt-item${paused ? ' is-paused' : ''}">
        <div class="wt-item__h"><span class="xr-pill">${it.kind === 'token' ? 'Token' : it.kind === 'contract' ? 'Contract' : 'Wallet'}</span><b class="wt-item__l">${esc(it.label)}</b>
          <span class="wt-item__a"><button class="xr-ib" type="button" data-ren="${it.addr}" aria-label="Rename">${I.studio}</button><button class="xr-ib" type="button" data-rm="${it.addr}" aria-label="Remove">${I.x}</button></span></div>
        <div class="wt-item__ad"><a class="mono" href="${it.kind === 'token' ? X.tokenUrl(it.addr) : X.addrUrl(it.addr)}" target="_blank" rel="noopener noreferrer">${esc(X.short(cs(it.addr), 6))}</a><button class="xr-ib" type="button" data-copy="${esc(cs(it.addr))}" aria-label="Copy address">${I.copy}</button></div>
        <div class="wt-item__v">${it.kind === 'token' ? `<b class="mono">${n2}</b><small>transfers seen since you opened Watch${it.name ? ' · ' + esc(it.name) : ''}</small>` : `<b class="mono">${eth != null ? eth + ' ETH' : '…'}</b><small>${n2 ? n2 + ' token transfer' + (n2 === 1 ? '' : 's') + ' seen this session' : 'balance now'}</small>`}</div>
        <p class="wt-item__last">${paused ? 'Paused: over your slot limit.' : lastE ? esc(lastE.text) + ` <time>${esc(X.ago(lastE.at))}</time>` : 'No activity seen yet.'}</p>
        ${it.kind === 'token' ? `<a class="xr-linkbtn" href="#xray/${it.addr}">${scanIc}<span>X-ray this token</span></a>` : ''}
      </article>`;
    }).join('');
  }
  function paintFeed(fresh) {
    const ol = el && $('[data-feed]', el); if (!ol) return;
    if (!S.feed.length) { ol.innerHTML = `<li class="wt-none"><span>No events yet. New blocks are read every 30 s.</span></li>`; return; }
    ol.innerHTML = S.feed.slice(0, 80).map((f, i) => {
      const d = new Date(f.at), tm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
      return `<li data-tone="${f.tone === 'up' ? 'ok' : f.tone === 'down' ? 'down' : ''}" class="${i < fresh ? 'is-new' : ''}"><time title="UTC">${tm}</time><span class="xr-tag">${esc(String(f.who || '').slice(0, 18))}</span><span>${esc(f.text)}${f.tx ? ` · <a href="${X.txUrl(f.tx)}" target="_blank" rel="noopener noreferrer">tx</a>` : ''}${f.b ? ` <small>#${n0(f.b)}</small>` : ''}</span></li>`;
    }).join('');
  }
  function paintStat() {
    if (!el) return; const p = $('[data-wpulse]', el), s = $('[data-wst]', el); if (!s) return;
    s.textContent = stat.text; p.dataset.tone = stat.tone;
  }
  function countdown() { const c = el && $('[data-wcd]', el); if (!c) return; if (!active || document.hidden || !S.items.length) { c.textContent = ''; return; } const s = Math.max(0, Math.round((nextAt - Date.now()) / 1000)); c.textContent = busy ? 'reading…' : `next check ${s} s`; }

  window.BWATCH = { add, remove, list: () => S.items.slice(), tier };
  // for Ask: the latest watch events in plain text
  window.WATCH = { feed: (n = 12) => S.feed.slice(0, Math.max(1, Math.min(FEED_MAX, n))).map((f) => ({ at: new Date(f.at).toISOString(), text: `${f.who}: ${f.text}`, tx: f.tx || null })), list: () => S.items.map((i) => ({ address: i.addr, kind: i.kind, label: i.label })) };
  APP.views.watch = {
    render(root, arg) {
      el = root; S = load(); if (!el.dataset.built || !$('.wt', el)) build();
      active = true; last = 0;
      if (arg && X.ADDR.test(arg)) { $('[data-addr]', el).value = arg; if (!S.items.some((i) => i.addr === arg.toLowerCase())) setTimeout(() => $('[data-label]', el) && $('[data-label]', el).focus(), 60); }
      paint(); setStat('idle', 'Reading the latest block…');
      clearInterval(cdT); cdT = setInterval(countdown, 1000);
      kick(150);
    },
    leave() { active = false; clearTimeout(timer); clearInterval(cdT); if (pctl) pctl.abort(); busy = false; },
  };
  if (window.BX && X.on) X.on('wallet', () => { tierC = { at: 0, v: null, who: null }; if (active && el) paint(); });
})();
