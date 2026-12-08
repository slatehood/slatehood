/* SLATEHOOD — /app shell: hash router (#agent · #ask · #xray[/<ca>] · #auto · #watch · #swap · #account), left sidebar + top bar
   (breadcrumb, chain, ETH price, latest block, account chip + Logout always visible while connected), page header per view, wrong-network banner, EXAMPLE banner on previews, first-visit connect
   modal (dismissable: read-only parts stay public), reload-safe session. Views register on window.BAPP.views. */
(() => {
  'use strict';
  const X = window.BX, W = window.BW, A = window.BA, { $, $$, esc } = X;
  const APP = window.BAPP = window.BAPP || { views: {} };
  const VIEWS = ['agent', 'ask', 'xray', 'auto', 'watch', 'swap', 'account'];
  // page header per view: name · codename · one-line lead
  const META = {
    agent: ['Agent', 'Lead', 'Your agent is an AI with its own wallet. Its key is made and sealed in this browser and never leaves it. It moves funds only under your rules and signs a receipt for everything it does.'],
    ask: ['Ask', 'Prompter', 'Ask your agent in plain words. It answers only from what your browser read on Robinhood Chain, can run one read-only tool itself, and can answer out loud.'],
    xray: ['X-ray', 'Screen test', 'Paste a token contract. Your agent reads its first hour straight from the chain: who took tokens in the first seconds, what the creator bought, when a pool appeared and who holds it now. Read-only, no wallet needed.'],
    auto: ['Autopilot', 'Rolling', 'Your agent watches new Pons launches and opens and closes positions only inside your rules. Paper mode moves no ETH; every rule change, buy and sell is a signed receipt.'],
    watch: ['Watch', 'Monitor', 'Add a wallet or a token contract. While this tab is open, your agent reads every new block each 30 seconds: ETH in and out, token transfers, and what a watched token does. The list stays in this browser.'],
    swap: ['Swap', 'Cut', 'ETH, USDG and 96 Robinhood stock tokens, routed by LI.FI. <b>This part is real money:</b> your wallet signs every step, Slatehood adds no fee and never holds funds.'],
    account: ['Holder pass', 'Crew pass', "The pass is your wallet's $SLATEHOOD balance on Robinhood Chain, read live when you use a feature. Nothing to stake, nothing to lock, no sign-up."],
  };
  let cur = null;

  function parse() {
    const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
    const q = new URLSearchParams(location.search);
    const [v, ...rest] = h.split('/');
    return { view: VIEWS.includes(v) ? v : 'agent', arg: rest.join('/') || null };
  }
  APP.go = (view, arg) => { const h = '#' + view + (arg ? '/' + encodeURIComponent(arg) : ''); if (location.hash === h) route(); else location.hash = h; };

  function route() {
    const r = parse();
    const same = cur && cur.view === r.view && cur.arg === r.arg;
    if (cur && !same) { const v = APP.views[cur.view]; if (v && v.leave) try { v.leave(); } catch (e) { console.error(e); } }
    document.body.dataset.view = r.view;
    $$('[data-v]').forEach((s) => { s.hidden = s.dataset.v !== r.view; });
    $$('[data-nav]').forEach((a) => { const on = a.dataset.nav === r.view; a.classList.toggle('is-on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const m = META[r.view] || META.agent;
    document.title = m[0] + ' · ' + m[1] + ' · Slatehood';
    const set = (sel, t) => { const n = $(sel); if (n) n.textContent = t; };
    set('[data-crumb]', m[0]); set('[data-crumb-code]', '· ' + m[1]); set('[data-ph-name]', m[0]); set('[data-ph-code]', m[1]);
    const lead = $('[data-ph-lead]'); if (lead) lead.innerHTML = m[2];
    const el = $('#v-' + r.view), v = APP.views[r.view];
    if (!same) { if (v) { try { v.render(el, r.arg); } catch (e) { console.error(e); el.innerHTML = X.errorBox(e, () => route()); } } window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' }); }
    cur = r;
  }
  addEventListener('hashchange', route);

  /* ---------- header + banners ---------- */
  function paintHeader() {
    const on = !!W.addr;
    $$('[data-connect]').forEach((b) => { b.hidden = on; });
    $$('[data-acct]').forEach((el) => { el.hidden = !on; });
    if (on) {
      $('[data-short]').textContent = X.short(W.addr);
      const s = A.session();
      $('[data-acct-sub]').textContent = s ? 'Signed in' : W.provider ? 'Connected' : 'Not attached';
      const ic = $('[data-wicon]'); if (W.wallet && W.wallet.icon) ic.src = W.wallet.icon;
    }
    $('[data-wrongnet]').hidden = !(on && W.provider && W.chainId != null && !W.onChain());
    $('[data-noprov]').hidden = !(on && !W.provider);
  }
  X.on('example', (v) => { $('[data-example]').hidden = !v; });
  document.addEventListener('click', async (e) => {
    if (e.target.closest('[data-connect]')) { e.preventDefault(); await A.openConnect(); }
    else if (e.target.closest('[data-logout]')) { e.preventDefault(); await W.logout(); X.toast('logged out. your wallet is disconnected from slatehood.'); }
    else if (e.target.closest('[data-switch]')) { e.preventDefault(); const ok = await W.switchChain(); if (!ok) X.toast('Your wallet did not switch. Open it and pick Robinhood Chain.', 'warn'); paintHeader(); }
    else if (e.target.closest('[data-reconnect]')) { e.preventDefault(); await A.openConnect(); }
  });
  W.on((t) => { paintHeader(); X.emit('wallet', t); });
  A.on(() => { paintHeader(); X.emit('session'); });


  /* ---------- top bar: ETH price (LI.FI token list) + latest block, while the tab is visible ---------- */
  async function ticks() {
    if (document.hidden) return;
    const C = window.BC; if (!C) return;
    try {
      const n = parseInt(await C.rpc('eth_blockNumber', []), 16);
      const b = $('[data-tick="block"]'); if (b && n > 0) { $('b', b).textContent = n.toLocaleString('en-US'); b.hidden = false; }
    } catch (e) {}
    try {
      const p = await C.prices(); const eth = p && p['0x0000000000000000000000000000000000000000'];
      const t = $('[data-tick="eth"]'); if (t && eth > 0) { $('b', t).textContent = eth.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); t.hidden = false; }
    } catch (e) {}
  }

  /* ---------- boot ---------- */
  async function boot() {
    paintHeader();
    const had = await W.restore();
    paintHeader();
    route();
    // first visit: offer to connect (the desk stays public; the modal can be dismissed)
    if (!had && !X.store.sget('slatehood:asked') && !/[?&]noconnect=1/.test(location.search)) {
      X.store.sset('slatehood:asked', 1);
      setTimeout(() => { if (!W.addr) A.openConnect({ browse: true, title: 'Connect wallet', text: 'Connect to fund your agent, ask it questions and swap. Connecting shares your address only. Nothing is signed when you connect, and X-ray and Watch work without it.' }); }, 500);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { X.emit('visible'); ticks(); } });
    ticks(); setInterval(ticks, 15000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
