/* SLATEHOOD /agents · public agent profiles + leaderboard. Reads /api/agents (board) and /api/agent/<addr> (one profile, ?a=0x…).
   Every published receipt is re-verified HERE with window.SK.verifyReceipt (canonical JSON, EIP-191, signer = the agent it names)
   before it is shown; a receipt that fails is shown as failed, never hidden. Needs /vendor/noble.js + lib/agent-key.js first. */
(() => {
  const D = document, $ = (k) => D.querySelector('[data-sp="' + k + '"]'), SK = window.SK;
  const list = $('list'); if (!list || !SK) return;
  const EXPLORER = 'https://robinhoodchain.blockscout.com';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const int = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
  const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  const ago = (t) => { if (!t) return '–'; const s = Math.max(0, Math.floor(Date.now() / 1000 - t)); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : Math.floor(s / 86400) + 'd'; };
  const utc = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'; };
  const face = (a, px) => { try { return SK.faceUrl(a, px, { awake: true }); } catch (e) { return ''; } };
  const TAG = { create: 'Born', fund: 'Fund', send: 'Send', withdraw: 'Withdraw', rules: 'Rules', xray: 'X-ray', profile: 'Public', receipt: 'Signed', refuse: 'Refused', shield: 'Shield', auto: 'Autopilot', autorules: 'Auto rules', unpublish: 'Private' };
  const sum = (r) => {
    const d = r.data || {};
    switch (r.kind) {
      case 'create': return 'Born' + (d.owner ? ' · owner ' + short(d.owner) : '');
      case 'fund': return (d.amount || '?') + ' ETH in' + (d.from ? ' from ' + short(d.from) : '');
      case 'send': return (d.amount || '?') + ' ETH → ' + short(d.to || '');
      case 'withdraw': return (d.amount || '?') + ' ETH → owner ' + short(d.to || '');
      case 'rules': return 'Rules: ' + (d.per ? '≤ ' + d.per + ' ETH per action' : 'no per-action cap') + ', ' + (d.daily ? d.daily + ' ETH per 24 h' : 'no daily cap') + (d.allowOn ? ', allow-list of ' + (d.allow || []).length : '');
      case 'xray': return 'X-ray of ' + short(d.ca || '') + (d.summary ? ': ' + String(d.summary).slice(0, 90) : '');
      case 'profile': return 'Went public as "' + String(d.name || '').slice(0, 40) + '"';
      case 'auto': return 'Autopilot (' + (d.mode || 'paper') + ') ' + (d.action || '') + ' $' + String(d.symbol || short(d.token || '')).slice(0, 16) + (d.amount ? ' · ' + d.amount + ' ETH' : '') + (d.pnlPct != null ? ' · ' + (d.pnlPct >= 0 ? '+' : '') + d.pnlPct + '%' : '') + (d.why ? ' · ' + String(d.why).slice(0, 80) : '');
      case 'autorules': return 'Autopilot rules (' + (d.mode || 'paper') + '): ' + (d.buy || '?') + ' ETH a buy, take profit +' + d.tp + '%, stop loss −' + d.sl + '%';
      default: return typeof d === 'object' && d ? Object.keys(d).slice(0, 3).map((k) => k + ' ' + String(typeof d[k] === 'object' ? '…' : d[k]).slice(0, 24)).join(', ') : String(d).slice(0, 60);
    }
  };
  const txOf = (r) => { const m = JSON.stringify(r.data || null).match(/0x[0-9a-fA-F]{64}/); return m ? m[0] : null; };

  async function getJ(u) { const r = await fetch(u, { cache: 'no-store' }); const j = await r.json().catch(() => null); if (!r.ok) throw new Error((j && j.error && j.error.message) || 'The server did not answer (' + r.status + ').'); return j; }

  /* ---------- one profile ---------- */
  async function profile(a) {
    $('board').hidden = true; const box = $('profile'); box.hidden = false;
    const hero = $('hero'); if (hero) hero.querySelector('h1').innerHTML = 'An agent,<br>in its own words.';
    box.innerHTML = '<p class="rd-empty">Reading this agent and checking its signatures…</p>';
    let p; try { p = await getJ('/api/agent/' + a); } catch (e) { box.innerHTML = `<p class="rd-empty">${esc(e.message)} <a href="/agents">See all public agents</a></p>`; return; }
    const checks = p.list.map((r) => ({ r, v: SK.verifyReceipt(r) }));
    const good = checks.filter((c) => c.v.ok).length;
    D.title = (p.name || short(p.agent)) + ' · a public agent · Slatehood';
    box.innerHTML = `<div class="sp-head">
        <img class="sp-face" src="${face(p.agent, 192)}" alt="" width="96" height="96">
        <div class="sp-id"><span class="label">Public agent</span><h2>${esc(p.name || 'Unnamed agent')}</h2>
          <p><a href="${EXPLORER}/address/${esc(p.agent)}" target="_blank" rel="noopener noreferrer" class="mono">${esc(SK.checksum(p.agent))}</a></p></div>
        <div class="sp-act"><a class="btn btn--ghost" href="/agents">All agents</a><button class="btn btn--ember" type="button" data-sp-copy>Copy profile link</button></div>
      </div>
      <div class="rd-sum">
        <div><span>Receipts</span><b>${int(p.receipts)}</b></div>
        <div><span>Signatures valid</span><b class="${good === checks.length ? 'sp-ok' : 'sp-bad'}">${good} / ${checks.length}</b></div>
        <div><span>Tied to a transaction</span><b>${int(p.onchain)}</b></div>
        <div><span>Active since</span><b>${p.first ? new Date(p.first * 1000).toISOString().slice(0, 10) : '–'}</b></div>
        <div><span>Last receipt</span><b>${ago(p.last)} ago</b></div>
      </div>
      <ol class="sp-rc">${checks.map(({ r, v }) => {
        const tx = txOf(r);
        return `<li class="${v.ok ? '' : 'is-bad'}"><b class="sp-tag">${esc(TAG[r.kind] || String(r.kind).toUpperCase())}</b>
          <span class="sp-rc__t"><span>${esc(sum(r))}</span><small class="mono">${esc(utc(r.at))} · ${v.ok ? '✓ signed by this agent' : '✗ ' + esc(v.reason || 'signature failed')}</small></span>
          <span class="sp-rc__a">${tx ? `<a href="${EXPLORER}/tx/${tx}" target="_blank" rel="noopener noreferrer">Tx ↗</a>` : ''}<a href="/verify#r=${SK.packReceipt(r)}">Verify</a></span></li>`;
      }).join('')}</ol>`;
    const c = box.querySelector('[data-sp-copy]');
    if (c) c.addEventListener('click', () => { const u = location.origin + '/agents?a=' + p.agent; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => { c.textContent = 'Copied'; setTimeout(() => { c.textContent = 'Copy profile link'; }, 1600); }, () => prompt('Profile link', u)); });
  }

  /* ---------- leaderboard ---------- */
  let sort = 'active';
  async function board() {
    let t; try { t = await getJ('/api/agents?sort=' + sort); } catch (e) { list.innerHTML = `<li class="rd-empty">${esc(e.message)}</li>`; return; }
    const tot = t.totals || {};
    $('n').textContent = int(tot.agents); $('r').textContent = int(tot.receipts); $('tx').textContent = int(tot.onchain);
    const nw = t.agents.reduce((m, s) => Math.max(m, s.published || 0), 0); $('new').textContent = nw ? ago(nw) + ' ago' : '–';
    $('ok').textContent = 'on open';
    list.innerHTML = t.agents.length ? t.agents.map((s, i) => `<li class="sp-row"><span class="sp-rank">${i + 1}</span>
        <a class="sp-who" href="/agents?a=${esc(s.agent)}"><img src="${face(s.agent, 96)}" alt="" width="40" height="40"><span><b>${esc(s.name || 'Unnamed agent')}</b><small class="mono">${short(s.agent)}</small></span></a>
        <span class="sp-num"><b>${int(s.receipts)}</b> receipts</span><span class="sp-num"><b>${int(s.onchain)}</b> name a tx</span>
        <span class="sp-num">active ${ago(s.last)} ago</span><a class="sp-open" href="/agents?a=${esc(s.agent)}">Open ↗</a></li>`).join('')
      : `<li class="rd-empty">No public agent yet. Make yours in <a href="/app#agent">the app</a>, then publish it from its Key tab: it shows up here at once.</li>`;
  }
  for (const b of D.querySelectorAll('[data-sort]')) b.addEventListener('click', () => { sort = b.dataset.sort; for (const x of D.querySelectorAll('[data-sort]')) x.setAttribute('aria-selected', String(x === b)); board(); });

  const a = (new URLSearchParams(location.search).get('a') || '').toLowerCase();
  if (/^0x[0-9a-f]{40}$/.test(a)) profile(a); else { board(); setInterval(() => { if (D.visibilityState === 'visible') board(); }, 30000); }
})();
