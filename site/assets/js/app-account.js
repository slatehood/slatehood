/* SLATEHOOD app — #account: the holder pass. The tier is read live from the connected wallet's $SLATEHOOD balance on Robinhood
   Chain (balanceOf via public RPC) at the moment it is shown; nothing is staked or locked. Before the token exists everyone has
   the free limits and the view says so. If the engine is reachable, /api/me adds today's usage (questions left).
   Below it: the "Agent on Telegram" card (app-tg.js, window.OHTG) in [data-tg], kept outside the repainted pass area. */
(() => {
  'use strict';
  const X = window.BX, W = window.BW, A = window.BA, C = window.BC, { $, esc } = X;
  const APP = window.BAPP = window.BAPP || { views: {} };
  const CFG = () => window.SLATEHOOD || {};
  const TIERS = [
    { id: 'free', name: 'Free', min: 0, ask: 15, watch: 3 },
    { id: 'holder', name: 'Holder', min: () => CFG().holderMin || 1000000, ask: 60, watch: 10 },
    { id: 'pro', name: 'Pro', min: () => CFG().proMin || 5000000, ask: 200, watch: 25 },
  ];
  const minOf = (t) => (typeof t.min === 'function' ? t.min() : t.min);
  const fmtN = (v) => Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  let el = null, seq = 0;

  async function balanceOf(ca, who) {
    const [dec, bal] = await Promise.all([
      C.rpc('eth_call', [{ to: ca, data: C.ERC.decimals }, 'latest']).catch(() => '0x12'),
      C.rpc('eth_call', [{ to: ca, data: C.ERC.balanceOf(who) }, 'latest']),
    ]);
    const d = Number(C.big(dec || '0x12')) || 18;
    const raw = C.big(bal || '0x0');
    return Number(raw / 10n ** BigInt(Math.max(0, d - 4))) / 1e4;
  }
  const tierFor = (bal) => [...TIERS].reverse().find((t) => bal >= minOf(t)) || TIERS[0];

  function table(cur) {
    return `<div class="acc-tiers">${TIERS.map((t) => `
      <div class="acc-tier ${cur && cur.id === t.id ? 'is-on' : ''}">
        <span class="acc-tier__n">${t.name}${cur && cur.id === t.id ? ' <i>· yours</i>' : ''}</span>
        <b>${minOf(t) ? fmtN(minOf(t)) + '+' : '0'}</b><small>$${esc(CFG().ticker || 'SLATEHOOD')} held</small>
        <ul><li>${t.ask} questions a day</li><li>${t.watch} watch slots</li><li>${t.id === 'free' ? 'Agent wallet, receipts, X-ray, swap' : t.id === 'holder' ? 'Everything in Free' : 'Everything in Holder'}</li>${t.id === 'free' ? '' : '<li>Agent alerts on Telegram</li>'}</ul>
      </div>`).join('')}</div>`;
  }

  // the pass area is repainted often; the Telegram card lives in its own slot after it and is mounted once per render
  let root = null;
  function frame(node) {
    root = node; node.innerHTML = '<div data-pass></div><div class="tg-slot" data-tg></div>';
    el = node.querySelector('[data-pass]');
    if (window.OHTG) window.OHTG.mount(node.querySelector('[data-tg]'));
  }
  async function paint() {
    if (!el) return;
    const my = ++seq, ca = CFG().contractAddress || '', addr = W.addr;
    const head = `<div class="acc-head"><div><p class="acc-k">Holder pass</p><h1 class="acc-t">What your agent can do</h1>
      <p class="acc-sub">The pass is your wallet's $${esc(CFG().ticker || 'SLATEHOOD')} balance on Robinhood Chain, read live when you use a feature. Nothing to stake, nothing to lock, no sign-up.</p></div></div>`;
    if (!addr) {
      el.innerHTML = head + `<div class="bx-card acc-card tick"><p>Connect a wallet to see your pass. Connecting shares your address only.</p><button class="bx-btn bx-btn--ember" type="button" data-connect>Connect wallet</button></div>` + table(null);
      return;
    }
    if (!/^0x[0-9a-fA-F]{40}$/.test(ca)) {
      el.innerHTML = head + `<div class="bx-card acc-card tick"><p class="acc-row"><span>Wallet</span><b class="mono">${esc(X.short(addr))}</b></p><p class="acc-row"><span>Your pass</span><b>Free</b></p>
        <p class="acc-note">$${esc(CFG().ticker || 'SLATEHOOD')} does not exist on chain yet, so everyone uses the free limits. When the token is live this page reads your balance by itself.</p></div>` + table(TIERS[0]) + usage();
      fillUsage(my);
      return;
    }
    el.innerHTML = head + `<div class="bx-card acc-card tick">${X.skeleton(3)}</div>` + table(null);
    try {
      const bal = await balanceOf(ca, addr);
      if (my !== seq) return;
      const t = tierFor(bal), next = TIERS[TIERS.indexOf(t) + 1];
      el.innerHTML = head + `<div class="bx-card acc-card tick">
        <p class="acc-row"><span>Wallet</span><b class="mono">${esc(X.short(addr))}</b></p>
        <p class="acc-row"><span>$${esc(CFG().ticker)} balance</span><b class="mono">${fmtN(bal)}</b></p>
        <p class="acc-row"><span>Your pass</span><b class="acc-pass">${t.name}</b></p>
        ${next ? `<p class="acc-note">${fmtN(Math.max(0, minOf(next) - bal))} more for ${next.name}.</p>` : '<p class="acc-note">Top tier.</p>'}
        <div class="acc-btns"><a class="bx-btn bx-btn--out bx-btn--sm" href="${esc(X.tokenUrl ? X.tokenUrl(ca) : '#')}" target="_blank" rel="noopener noreferrer">Token on explorer</a><a class="bx-btn bx-btn--ember bx-btn--sm" href="https://ponsfamily.com/launchpad/${esc(ca)}" target="_blank" rel="noopener noreferrer">Buy on Pons</a></div>
      </div>` + table(t) + usage();
      fillUsage(my);
    } catch (e) {
      if (my !== seq) return;
      el.innerHTML = head + `<div class="bx-card acc-card tick">${X.errorBox(e, paint)}</div>` + table(null);
    }
  }
  const usage = () => `<div class="bx-card acc-card tick" data-usage><p class="acc-k">Today</p><div data-usage-body class="acc-usage">${X.skeleton(1)}</div></div>`;
  async function fillUsage(my) {
    const box = el && $('[data-usage-body]', el); if (!box) return;
    if (!(A && A.session && A.session())) { box.innerHTML = `<p class="acc-note">Usage shows here once you sign in and ask your agent a question.</p>`; return; } // /api/me needs a session (401 otherwise)
    try {
      const me = await X.api('/me');
      if (my !== seq) return;
      const q = me && (me.quota || me.ask || me.usage);
      const used = q && (q.used ?? q.count ?? q.asks), lim = (q && (q.limit ?? q.max)) ?? (me && me.limits && me.limits.asks); // engine: usage.asks + limits.asks
      box.innerHTML = used != null && lim ? `<p class="acc-row"><span>Questions asked today</span><b class="mono">${used} / ${lim}</b></p><p class="acc-note">Resets at 00:00 UTC.</p>`
        : `<p class="acc-note">Usage shows here once you ask your agent a question.</p>`;
      if (me && me.__example) box.insertAdjacentHTML('beforeend', '<span class="pill pill--example">Example</span>');
    } catch (e) { box.innerHTML = `<p class="acc-note">Usage is not available right now. Your limits above still apply.</p>`; }
  }

  APP.views.account = {
    render(node) { frame(node); paint(); },
    leave() { seq++; if (window.OHTG) window.OHTG.unmount(); },
  };
  W.on(() => { if (el && document.body.dataset.view === 'account') paint(); });
  document.addEventListener('hd:ca', () => { if (el && document.body.dataset.view === 'account') paint(); });
})();
