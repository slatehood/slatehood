/* SLATEHOOD — #auto · Autopilot: your agent watches Launch Radar (/api/pons/radar) and, only inside the rules you set, opens and
   closes positions on new Pons launches. PAPER mode moves no ETH. LIVE mode trades on the coin's own Pons curve from the agent's
   wallet: buy(quoteIn, minOut, to) payable / approve + sell(tokensIn, minOut, to), each quoted first with eth_call and sent with a
   slippage floor through AGENT.autoTx (the agent's spend rules apply: per action, 24 h, allow-list). Coins that migrated off the curve
   are left for the owner to sell on Pons. Every decision (rules, each buy, each sell with its reason
   and P&L) is a receipt signed by the agent's own key (AGENT.receipt), so the record is public-checkable at /verify and can be
   published to the agent's profile (/agents). Runs while this app tab is open and the agent is unlocked; it pauses when it locks.
   P&L is from Pons market caps (fixed 1B supply, so the price ratio), before fees and slippage. State: localStorage per agent. */
(() => {
  'use strict';
  const X = window.BX, APP = window.BAPP = window.BAPP || { views: {} };
  const { $, esc } = X;
  const SY = () => window.AGENT;
  const DEF = { mode: 'paper', slip: 15, buy: '0.005', maxOpen: 3, maxAge: 20, maxWl: 0, maxTax: 0, socials: true, ethOnly: true, maxProg: 50, maxMc: 15000, tp: 50, sl: 30, hold: 120 };
  const TICK = 20000;
  let S = null, el = null, timer = null, busy = false, status = 'off', note = '', lastAt = 0;

  const who = () => { const s = SY() && SY().state(); return (s && s.address) || null; };
  const KEY = () => 'slatehood:auto:' + String(who() || 'none').toLowerCase();
  function load() { const v = X.store.get(KEY(), null) || {}; return { on: !!v.on, rules: { ...DEF, ...(v.rules || {}) }, pos: v.pos || [], seen: v.seen || [], log: v.log || [], started: v.started || null, addr: who() }; }
  const save = () => X.store.set(KEY(), { on: S.on, rules: S.rules, pos: S.pos.slice(0, 200), seen: S.seen.slice(-800), log: S.log.slice(0, 200), started: S.started });
  const usd = (n) => (n == null ? '–' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Math.round(n));
  const pct = (r) => (r == null ? '–' : (r >= 0 ? '+' : '') + r.toFixed(1) + '%');
  const ago = (t) => { const s = Math.max(0, Math.floor((Date.now() - t) / 1000)); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm'; };
  const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  function line(text, cls) { S.log.unshift({ at: Date.now(), text, cls: cls || '' }); if (S.log.length > 200) S.log.length = 200; }

  function why(c) {
    const p = [];
    p.push(c.whitelisted === 0 ? 'no whitelist' : c.whitelisted + ' whitelisted');
    p.push('tax ' + ((c.creatorTaxBps || 0) / 100) + '%');
    p.push(ago(c.createdAt * 1000) + ' old');
    p.push('curve ' + ((c.progress || 0) * 100).toFixed(1) + '%');
    p.push('MC ' + usd(c.marketCapUsd));
    return p.join(' · ');
  }
  function passes(c, R) {
    if (!c || !c.ca || !c.createdAt || !c.marketCapUsd) return 'no data';
    if (c.stage === 'graduated' || c.graduatedAt) return 'already migrated';
    if ((Date.now() / 1000 - c.createdAt) / 60 > +R.maxAge) return 'older than ' + R.maxAge + ' min';
    if ((c.whitelisted || 0) > +R.maxWl) return c.whitelisted + ' whitelisted wallets';
    if ((c.creatorTaxBps || 0) / 100 > +R.maxTax) return 'creator tax ' + (c.creatorTaxBps / 100) + '%';
    if (R.ethOnly && (c.quote || 'ETH') !== 'ETH') return 'paired with ' + c.quote;
    const s = c.socials || {}; if (R.socials && !s.x && !s.tg && !s.web) return 'no socials';
    if ((c.progress || 0) * 100 > +R.maxProg) return 'curve already ' + ((c.progress || 0) * 100).toFixed(0) + '%';
    if (c.marketCapUsd > +R.maxMc) return 'market cap ' + usd(c.marketCapUsd);
    return null;
  }
  async function shieldGate(c, R) {
    const SHD = window.ohShield;
    if (!SHD) return { ok: false, reasons: [{ rule: 'shield', text: 'Rug Shield did not load: reload the page' }] };
    try { return await SHD.check(c.ca, { source: 'autopilot', coin: c, symbol: c.symbol, spend: R.buy + ' ETH', mode: R.mode }); }
    catch (e) { return { ok: false, reasons: [{ rule: 'shield', text: 'could not verify: ' + String((e && e.message) || e).slice(0, 100) }] }; }
  }
  // the Telegram part listens here (window.ohNotify, app-tg.js); it must never break a trade
  const tell = (side, c, amountEth, note, mode) => { if (window.ohShield) window.ohShield.notify('auto', { side, ca: c.ca, symbol: c.symbol || c.sym || '?', amountEth: String(amountEth), note, mode }); else try { window.ohNotify && window.ohNotify('auto', { side, ca: c.ca, symbol: c.symbol || c.sym || '?', amountEth: String(amountEth), note, mode }); } catch (e) {} };
  async function getJ(u) { const r = await fetch(u, { cache: 'no-store' }); const j = await r.json().catch(() => null); if (!r.ok || !j) throw new Error((j && j.error && (j.error.message || j.error)) || 'Pons did not answer'); return j; }
  const sign = (kind, data) => { const s = SY(); return s ? s.receipt(kind, data) : null; };
  /* ---------- live trading on the Pons curve (quoted with eth_call, then sent by the agent) ---------- */
  const SKx = () => window.SK;
  const w = (v) => BigInt(v).toString(16).padStart(64, '0'), wa = (a) => String(a).toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const call = async (to, data, from, value) => { const r = await SKx().rpc('eth_call', [{ from, to, data, value: value ? '0x' + BigInt(value).toString(16) : undefined }, 'latest']); if (!/^0x[0-9a-fA-F]{64}/.test(r || '')) throw new Error('The curve did not return a quote.'); return BigInt(r.slice(0, 66)); };
  const tokBal = (tok, a) => call(tok, '0x70a08231' + wa(a));
  const allowance = (tok, a, sp) => call(tok, '0xdd62ed3e' + wa(a) + wa(sp));
  const ethS = (wei) => SKx().fmtEth(BigInt(wei));
  async function liveBuy(c, R, me) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(c.curve || '')) throw new Error('Pons gave no curve address for this coin.');
    const wei = SKx().parseEth(String(R.buy));
    const out = await call(c.curve, '0x59a87bc1' + w(wei) + w(0) + wa(me), me, wei);
    if (out <= 0n) throw new Error('The curve quoted 0 tokens.');
    const min = out * BigInt(100 - Math.round(R.slip)) / 100n, before = await tokBal(c.ca, me);
    const r = await SY().autoTx({ to: c.curve, value: wei, data: '0x59a87bc1' + w(wei) + w(min) + wa(me), label: `Autopilot buy $${c.symbol || '?'} (${R.buy} ETH)` });
    const got = (await tokBal(c.ca, me)) - before;
    return { hash: r.hash, tokens: (got > 0n ? got : out).toString(), wei: wei.toString() };
  }
  async function liveSell(p, R, me) {
    const bal = await tokBal(p.ca, me);
    if (bal === 0n) return { none: true };
    if ((await allowance(p.ca, me, p.curve)) < bal) await SY().autoTx({ to: p.ca, value: 0n, data: '0x095ea7b3' + wa(p.curve) + w(bal), label: `Autopilot approve $${p.sym} for its curve` });
    const out = await call(p.curve, '0xd04c6983' + w(bal) + w(0) + wa(me), me);
    const min = out * BigInt(100 - Math.round(R.slip)) / 100n;
    const r = await SY().autoTx({ to: p.curve, value: 0n, data: '0xd04c6983' + w(bal) + w(min) + wa(me), label: `Autopilot sell $${p.sym}` });
    return { hash: r.hash, ethOut: out.toString(), tokens: bal.toString() };
  }

  async function tick() {
    if (!S || !S.on || busy) return;
    const st = SY() && SY().state();
    if (!st || !st.address) { status = 'noagent'; note = 'Make an agent first: Autopilot signs every decision with its key.'; paint(); return; }
    if (!st.unlocked) { status = 'paused'; note = 'Paused: your agent is locked. Unlock it and Autopilot carries on (its key signs each decision).'; paint(); return; }
    busy = true; status = 'running'; note = '';
    const R = S.rules;
    try {
      // 1. exits for open positions
      const open = S.pos.filter((p) => p.st === 'open');
      for (let i = 0; i < open.length; i += 10) {
        const d = await getJ('/api/pons/coins?ca=' + open.slice(i, i + 10).map((p) => p.ca).join(','));
        for (const c of d.items || []) {
          const p = open.find((x) => x.ca.toLowerCase() === String(c.ca).toLowerCase()); if (!p || c.missing || !c.marketCapUsd) continue;
          p.mc = c.marketCapUsd; p.chk = Date.now();
          const r = p.mc / p.mcIn - 1, held = (Date.now() - p.at) / 60000;
          const exit = r >= R.tp / 100 ? 'take profit ' + pct(r * 100) : r <= -R.sl / 100 ? 'stop loss ' + pct(r * 100) : held >= +R.hold ? 'time limit (' + Math.round(held) + ' min)' : null;
          if (!exit) continue;
          if (p.mode === 'live') {
            if (c.stage === 'graduated' || c.graduatedAt) { if (!p.migr) { p.migr = true; line(`HOLD $${p.sym} · migrated off the curve: sell it on Pons yourself (${exit})`, 'warn'); } continue; }
            let res;
            try { res = await liveSell(p, R, st.address); }
            catch (e) { line(`SELL $${p.sym} failed · ${String(e.message || e).slice(0, 140)}`, 'bad'); if (e.code === 'LOCKED') { status = 'paused'; note = 'Paused: your agent is locked.'; break; } continue; }
            const ethOut = res.none ? 0n : BigInt(res.ethOut), lr = res.none ? -1 : Number(ethOut) / Number(BigInt(p.wei)) - 1;
            const rc = sign('auto', { mode: 'live', action: 'sell', token: p.ca, symbol: p.sym, tokens: res.tokens || '0', ethOut: ethS(ethOut), amount: p.eth, pnlPct: +(lr * 100).toFixed(2), why: res.none ? 'no tokens left in the agent' : exit, tx: res.hash || null });
            Object.assign(p, { st: 'closed', out: Date.now(), mcOut: p.mc, pnl: lr, exit: res.none ? 'no tokens left' : exit, sigOut: rc && rc.sig, txOut: res.hash || null, ethOut: ethS(ethOut) });
            line(`SELL $${p.sym} · ${exit} · got ${ethS(ethOut)} ETH for ${p.eth} ETH (${pct(lr * 100)}) · live`, lr >= 0 ? 'ok' : 'bad');
            tell('sell', p, p.eth, `live · ${exit} · got ${ethS(ethOut)} ETH (${pct(lr * 100)})`, 'live');
            continue;
          }
          const rc = sign('auto', { mode: 'paper', action: 'sell', token: p.ca, symbol: p.sym, amount: p.eth, mcIn: Math.round(p.mcIn), mcOut: Math.round(p.mc), pnlPct: +(r * 100).toFixed(2), why: exit });
          if (!rc) { status = 'paused'; note = 'Paused: the agent locked before it could sign. Unlock to carry on.'; break; }
          Object.assign(p, { st: 'closed', out: Date.now(), mcOut: p.mc, pnl: r, exit, sigOut: rc.sig });
          line(`SELL $${p.sym} · ${exit} · ${pct(r * 100)} on ${p.eth} ETH (paper)`, r >= 0 ? 'ok' : 'bad');
          tell('sell', p, p.eth, `paper · ${exit} · ${pct(r * 100)}`, 'paper');
        }
      }
      // 2. entries from Launch Radar
      if (status === 'running') {
        const d = await getJ('/api/pons/radar'); const seen = new Set(S.seen);
        for (const c of (d.items || []).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
          if (seen.has(c.ca)) continue; seen.add(c.ca); S.seen.push(c.ca);
          if (c.createdAt * 1000 < (S.started || 0) - 60000) continue;   // only launches that land after Start
          const bad = passes(c, R);
          if (bad) { line(`skip $${c.symbol || '?'} · ${bad}`, 'dim'); continue; }
          if (S.pos.filter((p) => p.st === 'open').length >= +R.maxOpen) { line(`skip $${c.symbol} · ${R.maxOpen} positions already open`, 'dim'); continue; }
          // Rug Shield: the agent's own launch rules, checked before every buy (paper and live); a refusal is a signed 'shield' receipt
          const sh = await shieldGate(c, R);
          if (!sh.ok) { line(`REFUSED $${c.symbol || '?'} · Rug Shield · ${sh.reasons.map((x) => x.text).join('; ')}`.slice(0, 260), 'bad'); if (sh.queued) { status = 'paused'; note = 'Paused: the agent locked before it could sign. Unlock to carry on.'; break; } continue; }
          if (R.mode === 'live') {
            let res;
            try { res = await liveBuy(c, R, st.address); }
            catch (e) { line(`BUY $${c.symbol} not done · ${String(e.message || e).slice(0, 160)}`, 'bad'); if (e.code === 'LOCKED') { status = 'paused'; note = 'Paused: your agent is locked.'; break; } if (e.code === 'FUNDS' || e.code === 'DAILY_CAP' || e.code === 'PER_CAP' || e.code === 'NOT_ALLOWED') { S.on = false; status = 'off'; line('STOP · ' + String(e.message).slice(0, 160), 'warn'); break; } continue; }
            const rc = sign('auto', { mode: 'live', action: 'buy', token: c.ca, symbol: c.symbol, amount: R.buy, tokens: res.tokens, mc: Math.round(c.marketCapUsd), why: why(c), tx: res.hash });
            S.pos.unshift({ mode: 'live', ca: c.ca, curve: c.curve, sym: c.symbol || '?', name: c.name || '', at: Date.now(), mcIn: c.marketCapUsd, mc: c.marketCapUsd, eth: R.buy, wei: res.wei, tokens: res.tokens, st: 'open', why: why(c), sigIn: rc && rc.sig, txIn: res.hash });
            line(`BUY $${c.symbol} · ${R.buy} ETH · live · tx ${res.hash.slice(0, 10)}… · ${why(c)}`, 'ok');
            tell('buy', c, R.buy, `live · ${why(c)}`, 'live');
            continue;
          }
          const rc = sign('auto', { mode: 'paper', action: 'buy', token: c.ca, symbol: c.symbol, amount: R.buy, mc: Math.round(c.marketCapUsd), why: why(c) });
          if (!rc) { status = 'paused'; note = 'Paused: the agent locked before it could sign. Unlock to carry on.'; break; }
          S.pos.unshift({ mode: 'paper', ca: c.ca, sym: c.symbol || '?', name: c.name || '', at: Date.now(), mcIn: c.marketCapUsd, mc: c.marketCapUsd, eth: R.buy, st: 'open', why: why(c), sigIn: rc.sig });
          line(`BUY $${c.symbol} · ${R.buy} ETH (paper) · ${why(c)}`, 'ok');
          tell('buy', c, R.buy, `paper · ${why(c)}`, 'paper');
        }
      }
      lastAt = Date.now();
    } catch (e) { note = 'Could not read Pons right now (' + String(e.message || e).slice(0, 80) + '). Trying again.'; }
    finally { busy = false; save(); paint(); }
  }
  function startLoop() { clearInterval(timer); timer = setInterval(tick, TICK); tick(); }

  /* ---------- UI ---------- */
  const FIELDS = [
    ['buy', 'Size per buy (ETH)', 'text'], ['slip', 'Slippage floor (%)', 'number'], ['maxOpen', 'Max open positions', 'number'], ['maxAge', 'Only coins younger than (min)', 'number'],
    ['maxWl', 'Max whitelisted wallets', 'number'], ['maxTax', 'Max creator tax (%)', 'number'], ['maxProg', 'Max curve progress (%)', 'number'],
    ['maxMc', 'Max market cap ($)', 'number'], ['tp', 'Take profit at (+%)', 'number'], ['sl', 'Stop loss at (−%)', 'number'], ['hold', 'Close after (min)', 'number'],
  ];
  function build() {
    el.innerHTML = `<div class="ap">
      <div class="bx-card ap-hero"><div class="ap-hero__t"><span class="ap-badge" data-ap="badge"></span><h2 class="bx-h2">Autopilot</h2>
        <p>Your agent watches every new Pons launch on <a href="/radar">Launch Radar</a> and opens and closes positions on its own, only inside the rules below. Each rule change, buy and sell is a receipt signed by your agent's key, so the record can be checked at <a href="/verify">/verify</a> and published to <a href="/agents">its public profile</a>. It runs while this tab is open and your agent is unlocked. Before every buy, paper or live, your agent's <a href="#agent/rules">Rug Shield</a> rules are checked too, and a launch that breaks one is refused with a signed receipt.</p></div>
        <div class="ap-hero__a"><div class="ap-st" data-ap="st"></div><button class="bx-btn bx-btn--ember" type="button" data-ap-go></button></div></div>
      <div class="ap-grid">
        <div class="bx-card"><div class="bx-card-h"><h3>Rules</h3><span class="ap-sub">signed by your agent when you start</span></div>
          <div class="ap-mode" role="radiogroup" aria-label="Mode"><label><input type="radio" name="ap-mode" data-r="mode" value="paper"> <b>Paper</b><small>no ETH moves</small></label><label><input type="radio" name="ap-mode" data-r="mode" value="live"> <b>Live</b><small>trades from the agent's own ETH</small></label></div>
          <div class="ap-form">${FIELDS.map(([k, l, t]) => `<label><span class="bx-lbl">${l}</span><input class="bx-in bx-in--sm" data-r="${k}" type="${t}" inputmode="decimal" min="0"></label>`).join('')}
            <label class="ap-chk"><input type="checkbox" data-r="socials"> Needs at least one social link</label>
            <label class="ap-chk"><input type="checkbox" data-r="ethOnly"> ETH-paired coins only</label></div>
          <p class="ap-sub" data-ap="rnote"></p></div>
        <div class="bx-card"><div class="bx-card-h"><h3>Paper results</h3><span class="ap-sub">before fees and slippage</span></div><div class="ap-stats" data-ap="stats"></div></div>
      </div>
      <div class="bx-card"><div class="bx-card-h"><h3>Positions</h3><span class="ap-sub" data-ap="pn"></span></div><div data-ap="pos"></div></div>
      <div class="bx-card ap-term"><div class="bx-card-h"><h3>Decision log</h3><span class="ap-sub">this browser · UTC</span></div><ol class="ap-log" data-ap="log"></ol></div>
    </div>`;
    el.dataset.built = '1';
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ap-go]'); if (!b) return;
      if (S.on) { S.on = false; status = 'off'; clearInterval(timer); line('STOP · Autopilot stopped by you', 'warn'); save(); paint(); return; }
      start();
    });
    el.addEventListener('change', (e) => { const i = e.target.closest('[data-r]'); if (!i) return; readRules(); save(); paintRules(); });
  }
  function readRules() {
    const R = { ...S.rules };
    for (const i of el.querySelectorAll('[data-r]')) { const k = i.dataset.r; if (i.type === 'radio') { if (i.checked) R[k] = i.value; continue; } R[k] = i.type === 'checkbox' ? i.checked : k === 'buy' ? String(i.value).replace(',', '.').replace(/[^\d.]/g, '') || DEF.buy : Math.max(0, +i.value || 0); }
    R.buy = (+R.buy > 0 ? +R.buy : +DEF.buy).toString(); R.maxOpen = Math.max(1, Math.min(10, Math.round(R.maxOpen))); R.tp = Math.max(1, R.tp); R.sl = Math.max(1, Math.min(99, R.sl)); R.hold = Math.max(1, R.hold); R.slip = Math.max(1, Math.min(50, R.slip || 15)); R.mode = R.mode === 'live' ? 'live' : 'paper';
    S.rules = R;
  }
  async function start() {
    readRules();
    const st = SY() && SY().state();
    if (!st || !st.address) { X.toast('Make your agent first (Agent tab): Autopilot signs every decision with its key.', 'warn'); APP.go && APP.go('agent'); return; }
    if (!st.unlocked) { X.toast('Unlock your agent first: its key signs the rules and every decision.', 'warn'); APP.go && APP.go('agent'); return; }
    if (S.rules.mode === 'live') {
      if (!SY().autoTx) { X.toast('Live mode needs the newest app. Reload the page.', 'warn'); return; }
      const R = S.rules, risk = (+R.buy * R.maxOpen).toFixed(4);
      const ok = await X.confirmBox({ title: 'Start Autopilot with real ETH?', ok: 'Start live', danger: true,
        html: `<p class="bx-modal__p">Your agent will buy new Pons launches with <b>its own ETH</b>: ${esc(R.buy)} ETH a buy, up to ${R.maxOpen} open, so up to <b>${risk} ETH</b> at risk at once. New launches often go to zero. It sells on its own at +${R.tp}% / −${R.sl}% / after ${R.hold} min with a ${R.slip}% slippage floor; coins that migrate off the curve are left for you to sell on Pons.</p><p class="bx-modal__p">Your agent's own rules still apply (per action, 24 h, allow-list). Every buy and sell is a signed receipt. Only fund the agent with what you can lose.</p>` });
      if (!ok) return;
    }
    const rc = sign('autorules', { ...S.rules });
    if (!rc) { X.toast('Could not sign the rules. Unlock your agent and try again.', 'warn'); return; }
    S.on = true; S.started = Date.now(); line('START (' + S.rules.mode + ') · rules signed · ' + rulesText(S.rules), 'ok'); save(); startLoop(); paint();
  }
  const rulesText = (R) => `${R.mode === 'live' ? 'LIVE · ' : ''}${R.buy} ETH a buy · ≤ ${R.maxOpen} open · younger than ${R.maxAge} min · ≤ ${R.maxWl} whitelisted · tax ≤ ${R.maxTax}% · curve ≤ ${R.maxProg}% · MC ≤ ${usd(+R.maxMc)} · TP +${R.tp}% · SL −${R.sl}% · close after ${R.hold} min · slippage ${R.slip}%${R.socials ? ' · needs socials' : ''}${R.ethOnly ? ' · ETH pairs' : ''}`;
  function paintRules() {
    for (const i of el.querySelectorAll('[data-r]')) { const v = S.rules[i.dataset.r]; if (i.type === 'radio') { i.checked = i.value === (v || 'paper'); i.disabled = S.on; continue; } if (i.type === 'checkbox') i.checked = !!v; else if (document.activeElement !== i) i.value = v; i.disabled = S.on; }
    $('[data-ap="rnote"]', el).textContent = S.on ? 'Stop Autopilot to change the rules.' : 'Starting signs these rules as a receipt.';
  }
  function paint() {
    if (!el || !S) return;
    const stEl = $('[data-ap="st"]', el), go = $('[data-ap-go]', el), live = S.rules.mode === 'live';
    const bd = $('[data-ap="badge"]', el); if (bd) { bd.textContent = live ? 'LIVE MODE · trades the agent\'s own ETH' : 'PAPER MODE · no ETH moves'; bd.classList.toggle('is-live', live); }
    const lbl = { running: ['Running', 'ok'], paused: ['Paused', 'warn'], noagent: ['No agent yet', 'warn'], off: ['Off', 'dim'] }[S.on ? status : 'off'] || ['Off', 'dim'];
    stEl.innerHTML = `<b class="is-${lbl[1]}"><i></i>${lbl[0]}</b><small>${esc(S.on ? (note || (lastAt ? 'Last check ' + ago(lastAt) + ' ago · every 20 s' : 'Starting…')) : 'Start signs your rules, then it checks Radar every 20 s.')}</small>`;
    go.textContent = S.on ? 'Stop Autopilot' : 'Start Autopilot'; go.classList.toggle('bx-btn--ember', !S.on); go.classList.toggle('bx-btn--out', S.on);
    paintRules();
    const closed = S.pos.filter((p) => p.st === 'closed'), open = S.pos.filter((p) => p.st === 'open');
    const wins = closed.filter((p) => p.pnl > 0).length, pnlEth = closed.reduce((a, p) => a + (+p.eth) * p.pnl, 0);
    const best = closed.reduce((m, p) => Math.max(m, p.pnl), -Infinity), worst = closed.reduce((m, p) => Math.min(m, p.pnl), Infinity);
    $('[data-ap="stats"]', el).innerHTML = [['Closed trades', closed.length], ['Win rate', closed.length ? Math.round(wins / closed.length * 100) + '%' : '–'], [(live ? 'P&L' : 'Paper P&L'), (pnlEth >= 0 ? '+' : '') + pnlEth.toFixed(4) + ' ETH'],
      ['Open now', open.length], ['Best', closed.length ? pct(best * 100) : '–'], ['Worst', closed.length ? pct(worst * 100) : '–']].map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('');
    $('[data-ap="pn"]', el).textContent = open.length + ' open · ' + closed.length + ' closed';
    const rows = S.pos.slice(0, 40);
    $('[data-ap="pos"]', el).innerHTML = rows.length ? `<ol class="ap-pos">${rows.map((p) => { const r = (p.st === 'closed' ? p.mcOut : p.mc) / p.mcIn - 1; return `<li class="is-${p.st}">
        <span class="ap-pos__s"><b>$${esc(p.sym)}</b><small>${p.mode === 'live' ? '<i class="ap-live">LIVE</i> ' : ''}${p.txIn ? `<a href="https://robinhoodchain.blockscout.com/tx/${esc(p.txIn)}" target="_blank" rel="noopener noreferrer">buy tx</a> · ` : ''}${p.txOut ? `<a href="https://robinhoodchain.blockscout.com/tx/${esc(p.txOut)}" target="_blank" rel="noopener noreferrer">sell tx</a> · ` : ''}<a href="/app#xray/${esc(p.ca)}">X-ray</a> · <a href="https://ponsfamily.com/launchpad/${esc(p.ca)}" target="_blank" rel="noopener noreferrer">Pons ↗</a></small></span>
        <span>${esc(p.st === 'open' ? 'open ' + ago(p.at) : 'closed · ' + (p.exit || ''))}</span><span>${usd(p.mcIn)} → ${usd(p.st === 'closed' ? p.mcOut : p.mc)}</span>
        <b class="${r >= 0 ? 'up' : 'down'}">${pct(r * 100)}</b><small class="ap-pos__w">${esc(p.why || '')}</small></li>`; }).join('')}</ol>`
      : X.empty({ title: 'No positions yet', text: 'When a new launch passes every rule, your agent opens a paper position here and signs a receipt for it.' });
    $('[data-ap="log"]', el).innerHTML = S.log.length ? S.log.slice(0, 80).map((l) => `<li class="${esc(l.cls)}"><time>${new Date(l.at).toISOString().slice(11, 19)}</time><span>${esc(l.text)}</span></li>`).join('') : '<li class="dim"><time>--:--:--</time><span>&gt; waiting for Start</span></li>';
  }

  APP.views.auto = {
    render(root) { el = root; if (!S || S.addr !== who()) S = load(); if (!el.dataset.built) build(); paint(); if (S.on && !timer) startLoop(); },
    leave() {},   // keeps running in the background while the app tab is open
    _t: { tick: () => tick(), state: () => S, set: (o) => { Object.assign(S, o); save(); paint(); } },   // QA hook (QA tests)
  };
  // resume after a reload if it was on (it waits for the agent to be unlocked)
  const boot = () => { S = load(); if (S.on) startLoop(); if (SY() && SY().on) SY().on(() => { if (S && S.addr !== who()) { clearInterval(timer); timer = null; S = load(); if (S.on) startLoop(); } paint(); }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 300)); else setTimeout(boot, 300);
})();
