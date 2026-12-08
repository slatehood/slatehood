/* SLATEHOOD app — Agent on Telegram (holders only): window.ohNotify(kind, data) and the "Agent on Telegram" card in #account (window.OHTG).
   Linking (works for everyone): sign in (the engine's Bearer session) with your agent unlocked. This browser makes an ALERT KEY: a throwaway
   secp256k1 key that only signs alert requests, holds nothing and never leaves this browser (localStorage slatehood:tg:<agent>). Your agent
   signs ONE "telegram" receipt naming your account and that key; POST /api/tg/code answers a one-time code (10 min, single use) and
   t.me/<bot>?start=link_<code> lets the bot bind the private chat that presses Start.
   Alerts (holders: 1,000,000+ $SLATEHOOD summed over the account's linked wallets): ohNotify signs {kind, data, ts} with the alert key, so
   alerts keep working while the agent is locked, and POSTs /api/tg/notify. The server checks the signature, that this agent is linked with
   this key, the tier, duplicates (60 s) and 30 an hour. ohNotify never throws; it returns false at once (no request) when this agent is not
   linked from this browser, true when a request was queued.
   data per kind (other fields are ignored by the server):
     watch  { count, events: [{ who, text, tx?, token? }] }   (≤ 5 events; token = a watched token's address → X-ray / Pons buttons)
     auto   { mode: 'paper'|'live', side|action: 'buy'|'sell', ca|token, symbol, amountEth|amount, note|why?, mc?, pnlPct?, tx?, receipt? }
     shield { ca, symbol, action, reasons: [{ rule, limit, value }], receipt?, source?: 'autopilot'|'manual'|'watch'|'swap' }
   receipt = the signed Slatehood receipt object or its /verify#r=… link: the DM gets a "Verify receipt" button after the server re-checks
   that this agent signed it. Rug Shield rule ids (creator, snipers, tax, holders, top10, age) are shown with their units.
   Needs BX (app-util.js) + SK (lib/agent-key.js); BA (auth.js) and AGENT (app-agent.js) for linking. */
(() => {
  'use strict';
  const G = window, X = G.BX, SK = G.SK;
  if (!X || !SK) { console.error('app-tg: load app-util.js and lib/agent-key.js first'); return; }
  const { esc } = X;
  const KINDS = ['watch', 'auto', 'shield'], PFX = 'Slatehood Telegram alert key\n', BOT = 'slatehood_bot';
  const TIER = { free: 'Free', holder: 'Holder', pro: 'Pro' };
  const CFG = () => G.SLATEHOOD || {};
  const KEY = (a) => 'slatehood:tg:' + a;
  const agentAddr = () => { try { const s = G.AGENT && G.AGENT.state && G.AGENT.state(); return s && SK.isAddr(s.address) ? s.address.toLowerCase() : null; } catch (e) { return null; } };
  const read = (a) => { const v = X.store.get(KEY(a), null); return v && typeof v === 'object' ? v : {}; };
  const patch = (a, p) => { const v = { ...read(a), ...p }; for (const k of Object.keys(p)) if (p[k] === undefined) delete v[k]; X.store.set(KEY(a), v); return v; };
  const subs = new Set();
  const changed = () => { subs.forEach((f) => { try { f(); } catch (e) {} }); if (el) paint(); };

  /* ---------- alert key + signed requests ---------- */
  function alertKey(a) { // made once per agent in this browser
    const st = read(a);
    if (st.k && SK.isKey(st.k) && st.a) return st;
    const k = SK.newKey();
    return patch(a, { k, a: SK.address(k).toLowerCase(), linked: false });
  }
  const plain = (d) => JSON.parse(JSON.stringify(d == null ? {} : d, (k, v) => (typeof v === 'bigint' ? v.toString() : v)));
  // body {agent, ts, …extra, sig}; sig = EIP-191 over PFX + canonical JSON {app, op, agent, ts, …extra} (the server rebuilds the same text)
  function signed(op, a, k, extra = {}) {
    const ts = Math.floor(Date.now() / 1000);
    return { agent: a, ts, ...extra, sig: SK.signMessage(k, PFX + SK.canon({ app: 'slatehood-tg', op, agent: a, ts, ...extra })) };
  }
  // plain fetch, no session header: these answers must never sign anyone out (the shared /api client clears the session on 401)
  async function post(path, body) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch('/api/tg/' + path, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body), cache: 'no-store', signal: ctl.signal });
      let j = null; try { j = await r.json(); } catch (e) {}
      return { status: r.status, j: j || {} };
    } finally { clearTimeout(t); }
  }
  const errOf = (r) => (r && r.j && r.j.error && typeof r.j.error === 'object' ? r.j.error : {});

  /* ---------- window.ohNotify ---------- */
  let chain = Promise.resolve(); // one request at a time, in order
  G.ohNotify = function ohNotify(kind, data) {
    try {
      if (!KINDS.includes(kind)) return false;
      const a = agentAddr(); if (!a) return false;
      const st = read(a);
      if (!st.linked || !st.k || !SK.isKey(st.k)) return false;
      if (st.quiet && Date.now() < st.quiet) return false; // the server said "not a holder" / "off" / "capped" a moment ago
      const body = signed('notify', a, st.k, { kind, data: plain(data) });
      chain = chain.then(() => post('notify', body)).then((r) => {
        const j = r.j, e = errOf(r);
        if (r.status === 404 && e.code === 'not_linked') patch(a, { linked: false, quiet: undefined });
        else if (r.status === 429) patch(a, { quiet: Date.now() + Math.min(3600, Number(e.retryAfter) || 60) * 1000 });
        else if (j.skipped === 'tier') patch(a, { tier: j.tier || 'free', quiet: Date.now() + 5 * 60000 });
        else if (j.skipped === 'off' || j.skipped === 'blocked') patch(a, { alerts: false, quiet: Date.now() + 10 * 60000 });
        else if (j.sent) patch(a, { lastAt: Math.floor(Date.now() / 1000), lastTitle: j.title || null, tier: j.tier || read(a).tier, alerts: true });
        else return;
        changed();
      }).catch(() => {});
      return true;
    } catch (e) { return false; }
  };

  /* ---------- link state ---------- */
  async function status(force) {
    const a = agentAddr(); if (!a) return null;
    const st = read(a); if (!st.k || !SK.isKey(st.k)) return st;
    if (!force && st.chk && Date.now() - st.chk < 60000) return st;
    let r;
    try { r = await post('status', signed('status', a, st.k)); }
    catch (e) { const v = patch(a, { chk: Date.now(), err: 'The Slatehood server did not answer. Try again in a moment.' }); changed(); return v; }
    let v;
    if (r.status !== 200) v = patch(a, { chk: Date.now(), err: errOf(r).message || 'Telegram status is not available right now (' + r.status + ').' });
    else if (r.j.linked) {
      const j = r.j;
      v = patch(a, { linked: true, chk: Date.now(), err: undefined, pending: undefined, quiet: undefined, tier: j.tier || 'free', tierUnknown: !!j.tierUnknown, alerts: !!j.alerts,
        user: j.user || null, linkedAt: j.linkedAt || null, lastAt: j.lastAt || null, lastTitle: j.lastTitle || null, holderMin: j.holderMin || null, bot: j.bot || BOT });
    } else v = patch(a, { linked: false, chk: Date.now(), err: undefined, bot: r.j.bot || st.bot });
    changed();
    return v;
  }
  async function requestCode() {
    const a = agentAddr(); if (!a) throw Object.assign(new Error('Make your agent first.'), { code: 'NO_AGENT' });
    if (!G.AGENT.state().unlocked) throw Object.assign(new Error('Unlock your agent first: it signs the link receipt.'), { code: 'LOCKED' });
    const me = await X.api('/me');
    const acct = me && me.account && me.account.id;
    if (!acct) throw new Error('The server did not return your account. Sign in again.');
    const st = alertKey(a);
    const rc = G.AGENT.receipt('telegram', { action: 'link', account: String(acct), key: st.a });
    if (!rc) throw Object.assign(new Error('Your agent locked itself. Unlock it and press Connect Telegram again.'), { code: 'LOCKED' });
    const r = await X.api('/tg/code', { method: 'POST', body: { receipt: rc } });
    patch(a, { pending: { url: r.url, code: r.code, until: Date.now() + (Number(r.expiresIn) || 600) * 1000 }, bot: r.bot || BOT, err: undefined });
    changed();
    return r;
  }
  async function unlink() {
    const a = agentAddr(), st = a ? read(a) : null;
    if (!st || !st.k) return false;
    const r = await post('unlink', signed('unlink', a, st.k));
    if (r.status !== 200) throw new Error(errOf(r).message || 'Could not unlink right now (' + r.status + ').');
    patch(a, { linked: false, pending: undefined, quiet: undefined, lastAt: undefined, lastTitle: undefined });
    changed();
    return true;
  }

  /* ---------- the card (#account) ---------- */
  const TG_IC = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.4 4.2L18.3 19.3c-.2 1-.9 1.3-1.7.8l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.4-4.9 8.9-8c.4-.3-.1-.5-.6-.2L6.2 13.1 1.5 11.6c-1-.3-1-1 .2-1.5L20 3c.9-.3 1.6.2 1.4 1.2z"/></svg>';
  let el = null, pollT = null, busy = '', uiErr = '', seen = '';
  const fmtN = (v) => Number(v).toLocaleString('en-US');
  const minOf = (st) => Number((st && st.holderMin) || CFG().holderMin || 1000000);
  const left = (until) => { const s = Math.max(0, Math.round((until - Date.now()) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const caOk = () => /^0x[0-9a-fA-F]{40}$/.test(CFG().contractAddress || '');

  function html() {
    const a = agentAddr(), st = a ? read(a) : {}, bot = st.bot || BOT, tick = esc(CFG().ticker || 'SLATEHOOD');
    const head = (on, label) => `<div class="tg-head"><span class="tg-ic">${TG_IC}</span><div class="tg-hd"><p class="tg-k">Agent on Telegram</p><p class="tg-sub">Alerts from your agent in a private chat with @${esc(bot)}</p></div><span class="tg-st${on ? ' is-on' : ''}"><i></i>${esc(label)}</span></div>`;
    const e = uiErr || st.err, err = e ? `<p class="tg-err" role="alert">${esc(e)}</p>` : '';
    const perks = `<p class="acc-note">A DM when Watch sees a move, when Autopilot makes a trade and when Rug Shield refuses a buy, with buttons to the app, the signed receipt on /verify, X-ray and Pons. Linking works for everyone; alerts are for holders of ${fmtN(minOf(st))}+ $${tick} (summed over the wallets linked to your account), at most 30 an hour.</p>`;
    const buy = caOk() ? `<a class="bx-btn bx-btn--quiet bx-btn--sm" href="https://ponsfamily.com/launchpad/${esc(CFG().contractAddress)}" target="_blank" rel="noopener noreferrer">Buy on Pons</a>` : '';
    if (!a) return head(false, 'No agent') + perks + `<div class="acc-btns"><a class="bx-btn bx-btn--ember bx-btn--sm" href="#agent">Make your agent</a></div>`;
    if (st.linked) {
      const hold = st.tier === 'holder' || st.tier === 'pro';
      const tierTxt = st.tierUnknown ? 'Could not be read just now' : (TIER[st.tier] || 'Free') + (hold ? '' : ` · alerts need ${fmtN(minOf(st))}+ $${tick}`);
      const alertsTxt = st.alerts === false ? 'Off · send /alerts on to the bot' : hold || st.tierUnknown ? 'On' : 'Waiting for the holder pass';
      return head(true, 'Linked') + `
        <p class="acc-row"><span>Agent</span><b class="mono">${esc(X.short(a))}</b></p>
        <p class="acc-row"><span>Telegram</span><b>${st.user ? esc(st.user) + ' · ' : ''}${st.linkedAt ? 'since ' + esc(X.utc(st.linkedAt)) : 'linked'}</b></p>
        <p class="acc-row"><span>Tier</span><b data-tg-tier>${tierTxt}</b></p>
        <p class="acc-row"><span>Alerts</span><b>${esc(alertsTxt)}</b></p>
        <p class="acc-row"><span>Last alert</span><b>${st.lastAt ? esc(X.utc(st.lastAt)) + (st.lastTitle ? ' · ' + esc(st.lastTitle) : '') : 'None yet'}</b></p>
        ${err}
        <div class="acc-btns"><a class="bx-btn bx-btn--ember bx-btn--sm" href="https://t.me/${esc(bot)}" target="_blank" rel="noopener noreferrer">Open the chat</a>${hold ? '' : buy}<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-tg-refresh ${busy ? 'disabled' : ''}>Refresh</button><button class="bx-btn bx-btn--danger bx-btn--sm" type="button" data-tg-unlink ${busy ? 'disabled' : ''}>${busy ? '<span class="bx-spin"></span>' + esc(busy) : 'Unlink'}</button></div>
        <p class="tg-fine">In the chat: /myagent (address, ETH, tier, last alerts) · /alerts on|off · /unlink. Alerts are signed in this browser by a key that only sends alerts, so they keep working while your agent is locked.</p>`;
    }
    const p = st.pending && st.pending.until > Date.now() ? st.pending : null;
    if (p) return head(false, 'Waiting for Start') + `
      <div class="tg-code"><p class="acc-note"><b>Open Telegram and press Start.</b> The bot links that chat to your agent. This code works once and expires in <b class="mono" data-tg-left>${esc(left(p.until))}</b>.</p>
        <div class="acc-btns"><a class="bx-btn bx-btn--ember bx-btn--sm" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" data-tg-open>Open @${esc(bot)}</a><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-copy="/start link_${esc(p.code)}" data-copy-msg="Copied. Send it to @${esc(bot)}.">Copy the /start code</button><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-tg-cancel>Cancel</button></div>
        <p class="tg-fine">Telegram on another device? Open t.me/${esc(bot)} there and send <code class="mono">/start link_${esc(p.code)}</code>.</p></div>${err}`;
    const unlocked = !!(G.AGENT && G.AGENT.state && G.AGENT.state().unlocked);
    return head(false, 'Not linked') + perks + err + `
      <div class="acc-btns"><button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-tg-connect ${busy ? 'disabled' : ''}>${busy ? '<span class="bx-spin"></span>' + esc(busy) : 'Connect Telegram'}</button>${unlocked ? '' : '<a class="bx-btn bx-btn--quiet bx-btn--sm" href="#agent">Unlock your agent</a>'}</div>
      <p class="tg-fine">Your agent signs one link receipt${unlocked ? '' : ', so it needs to be unlocked'}, and you sign in once with your wallet (free, no transaction). Slatehood never asks for a seed phrase or a key, and the bot writes to you only after you press Start.</p>`;
  }
  function paint() { if (!el || !el.isConnected) return; el.innerHTML = `<section class="bx-card acc-card tg-card" aria-label="Agent on Telegram">${html()}</section>`; }
  function stopPoll() { clearInterval(pollT); pollT = null; }
  function startPoll() {
    stopPoll();
    let n = 0;
    pollT = setInterval(async () => {
      const a = agentAddr(), st = a ? read(a) : null;
      if (!el || !el.isConnected || !st || !st.pending) { stopPoll(); return; }
      if (st.pending.until < Date.now()) { patch(a, { pending: undefined }); uiErr = 'The link code expired before Start was pressed. Press Connect Telegram again.'; stopPoll(); paint(); return; }
      const lf = el.querySelector('[data-tg-left]'); if (lf) lf.textContent = left(st.pending.until);
      if (++n % 4 || document.hidden) return;
      const v = await status(true).catch(() => null);
      if (v && v.linked) { stopPoll(); X.toast('Telegram linked. Your agent reports to @' + (v.bot || BOT) + '.'); }
    }, 1000);
  }
  async function connect() {
    if (busy) return;
    uiErr = '';
    const a = agentAddr(); if (!a) { location.hash = '#agent'; return; }
    try {
      if (!G.AGENT.state().unlocked) { uiErr = 'Unlock your agent first (Agent tab): it signs the link receipt. Then press Connect Telegram again.'; paint(); return; }
      if (!(G.BA && G.BA.session && G.BA.session())) { busy = 'Sign in…'; paint(); await G.BA.ensure('Sign in once so Telegram is linked to your Slatehood account: your holder pass is read from its wallets.'); }
      busy = 'Linking…'; paint();
      const r = await requestCode();
      busy = ''; paint();
      try { const w = G.open(r.url, '_blank'); if (w) w.opener = null; } catch (e) {}
      startPoll();
    } catch (e) {
      busy = '';
      if (!(e && e.code === 'CLOSED')) uiErr = X.errText(e);
      paint();
    }
  }
  async function doUnlink() {
    if (busy) return;
    const ok = await X.confirmBox({ title: 'Unlink Telegram?', text: 'Your agent stops sending alerts to that chat. You can link again any time.', ok: 'Unlink', danger: true });
    if (!ok) return;
    busy = 'Unlinking…'; uiErr = ''; paint();
    try { await unlink(); X.toast('Telegram unlinked.'); } catch (e) { uiErr = X.errText(e); }
    busy = ''; paint();
  }
  function wire(node) {
    if (node._tgWired) return;
    node._tgWired = true;
    node.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tg-connect],[data-tg-unlink],[data-tg-cancel],[data-tg-refresh]'); if (!b) return;
      e.preventDefault();
      if (b.hasAttribute('data-tg-connect')) connect();
      else if (b.hasAttribute('data-tg-unlink')) doUnlink();
      else if (b.hasAttribute('data-tg-refresh')) { uiErr = ''; status(true).catch(() => {}); }
      else { const a = agentAddr(); if (a) patch(a, { pending: undefined }); stopPoll(); uiErr = ''; paint(); }
    });
  }

  G.OHTG = {
    mount(node) {
      if (!node) return;
      el = node; wire(node); paint();
      const a = agentAddr(), st = a ? read(a) : null;
      if (st && st.k) status(false).catch(() => {});
      if (st && st.pending && st.pending.until > Date.now()) startPoll();
    },
    unmount() { stopPoll(); el = null; },
    status, requestCode, unlink,
    // public view of the link (never the alert key)
    state() { const a = agentAddr(); if (!a) return null; const s = read(a); return { agent: a, linked: !!s.linked, tier: s.tier || null, alerts: s.alerts !== false, lastAt: s.lastAt || null, lastTitle: s.lastTitle || null, pending: !!(s.pending && s.pending.until > Date.now()) }; },
    on(f) { subs.add(f); return () => subs.delete(f); },
  };
  // repaint when the agent appears, changes or locks/unlocks; keep the link state in sync once per load (bot-side /unlink, /alerts)
  if (X.on) X.on('agent', (s) => { const k = (s && s.address) + '|' + !!(s && s.unlocked); if (k !== seen) { seen = k; if (el) paint(); } });
  const boot = () => setTimeout(() => { const a = agentAddr(); if (a && read(a).k) status(false).catch(() => {}); }, 3000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
