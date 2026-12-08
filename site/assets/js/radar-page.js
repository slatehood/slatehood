/* SLATEHOOD /radar · Launch Radar: the newest Pons launches on Robinhood Chain, read from /api/pons/radar (the site worker slims
   ponsfamily.com/api/launches?sort=newest), refreshed every 15 s while the tab is visible. Older pages load on demand.
   Every coin links to its Pons page, the explorer and Launch X-ray (/app#xray/<ca>). Plain script, no dependencies. */
(() => {
  const D = document, $ = (k) => D.querySelector('[data-rd="' + k + '"]');
  const list = $('list'); if (!list) return;
  const EXPLORER = 'https://robinhoodchain.blockscout.com';
  const OURS = String((window.SLATEHOOD && window.SLATEHOOD.contractAddress) || '').toLowerCase();   // config.js sets window.SLATEHOOD
  const byCa = new Map(), seen = new Set();
  let cursor = null, firstLoad = true, sort = 'new', busy = false;
  const st = { curve: false, nowl: false, q: '' };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => (n == null ? '–' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Math.round(n));
  const int = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
  const short = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
  const age = (t) => {
    if (!t) return '–';
    const s = Math.max(0, Math.floor(Date.now() / 1000 - t));
    if (s < 60) return s + 's'; if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h + 'h' + (m ? ' ' + m + 'm' : ''); }
    return Math.floor(s / 86400) + 'd';
  };
  const okUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : null);
  const artUrl = (a) => {
    if (typeof a !== 'string') return null;
    const m = a.match(/^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9]+)(\/[A-Za-z0-9._-]*)?$/); if (m) return 'https://dbk-vercel.vercel.app/api/ipfs/content/' + m[1] + (m[2] || '');
    if (/^https:\/\/([a-z0-9-]+\.)?gmgn\.ai\//i.test(a)) return null;   // gmgn.ai images send Cross-Origin-Resource-Policy: same-origin (never load here)
    return okUrl(a);
  };
  const qa = (n, q) => (n == null ? '–' : (q || 'ETH') === 'ETH' ? (+n).toFixed(n >= 1 ? 1 : 3) : Math.round(n).toLocaleString('en-US'));
  const grad = (c) => c.stage === 'graduated' || !!c.graduatedAt;
  const pct = (c) => (grad(c) ? 100 : c.progress != null ? c.progress * 100 : c.raisedEth != null && c.thresholdEth ? (c.raisedEth / c.thresholdEth) * 100 : 0);

  function tags(c) {
    const t = [];
    if (OURS && c.ca.toLowerCase() === OURS) t.push(['ok', 'this is $SLATEHOOD']);
    if (c.whitelisted > 0) t.push(['warn', c.whitelisted + ' whitelisted']);
    else if (c.whitelisted === 0) t.push(['', 'no whitelist']);
    if (c.creatorTaxBps > 0) t.push(['', 'tax ' + (c.creatorTaxBps / 100).toFixed(c.creatorTaxBps % 100 ? 1 : 0) + '%']);
    if (c.buyback) t.push(['cool', 'buyback on']);
    if (c.feesTo && c.feesTo !== 'creator') t.push(['ok', 'creator fee → ' + c.feesTo]);
    if (c.quote && c.quote !== 'ETH') t.push(['cool', 'paired with ' + c.quote]);
    const s = c.socials || {}; if (!okUrl(s.x) && !okUrl(s.tg) && !okUrl(s.web)) t.push(['dim', 'no socials']);
    if (c.lastTradeAt && Date.now() / 1000 - c.lastTradeAt > 1800) t.push(['dim', 'quiet ' + age(c.lastTradeAt)]);
    return t.map(([k, v]) => `<span class="rd-tag ${k}">${esc(v)}</span>`).join('') + shBadge(c);
  }
  /* Rug Shield verdict with the DEFAULT rules (app-shield.js, same reads as X-ray): read only when asked, one launch at a time,
     kept 10 minutes. A tax over the default limit is a refusal without any chain read. Nothing is signed here: no buy is asked. */
  const shWait = new Set();
  const SHI = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5.5c0 4.4-3 8.1-7 9.5-4-1.4-7-5.1-7-9.5V6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  function shBadge(c) {
    const S = window.ohShield; if (!S || !c || !c.ca) return '';
    const ca = c.ca.toLowerCase(), v = S.peek(ca), href = '/app#xray/' + esc(c.ca);
    if (v) {
      const why = v.ok ? 'Every default Rug Shield rule passed.' : 'Default Rug Shield rules: ' + v.reasons.map((r) => r.text).join('; ') + '.';
      return `<a class="rd-sh ${v.ok ? 'is-allow' : 'is-refuse'}" href="${href}" title="${esc(why + ' Open X-ray for the full read.')}">${SHI}Shield · ${v.ok ? 'would allow' : v.reasons.every((r) => r.unverified) ? 'would refuse · not verified' : 'would refuse'}</a>`;
    }
    if (shWait.has(ca)) return `<span class="rd-sh is-wait" role="status"><i aria-hidden="true"></i>Shield · reading…</span>`;
    const tax = S.defaults().tax;
    if (tax.on && c.creatorTaxBps > 0 && c.creatorTaxBps / 100 > tax.max) {
      const t = S.fmt.pct(c.creatorTaxBps / 100);
      return `<a class="rd-sh is-refuse" href="${href}" title="${esc('Default Rug Shield rules: creator tax is ' + t + ' (limit ' + S.fmt.pct(tax.max) + ').')}">${SHI}Shield · would refuse · tax ${esc(t)}</a>`;
    }
    return `<button type="button" class="rd-sh" data-sh="${esc(c.ca)}" title="Read this launch the way X-ray does and check it against the default Rug Shield rules">${SHI}Shield · check</button>`;
  }
  async function shCheck(ca) {
    const S = window.ohShield, c = byCa.get(ca); if (!S || !c) return;
    const k = ca.toLowerCase(); if (shWait.has(k)) return;
    shWait.add(k); render();
    try { await S.check(ca, { rules: S.defaults(), sign: false, source: 'radar', coin: c, symbol: c.symbol }); }
    catch (e) { /* the badge goes back to "check" */ }
    finally { shWait.delete(k); render(); }
  }
  function socials(c) {
    const s = c.socials || {}, out = [];
    if (okUrl(s.x)) out.push(`<a href="${esc(s.x)}" target="_blank" rel="noopener noreferrer nofollow">X</a>`);
    if (okUrl(s.tg)) out.push(`<a href="${esc(s.tg)}" target="_blank" rel="noopener noreferrer nofollow">TG</a>`);
    if (okUrl(s.web)) out.push(`<a href="${esc(s.web)}" target="_blank" rel="noopener noreferrer nofollow">Web</a>`);
    return out.length ? ' · ' + out.join(' · ') : '';
  }
  function row(c, isNew) {
    const p = pct(c), g = grad(c), art = artUrl(c.art), sym = (c.symbol || '?').toUpperCase();
    const cv = g ? '<span><b>Migrated</b> · Uniswap v4 pool</span>'
      : `<span><b>${p.toFixed(1)}%</b> · ${qa(c.raisedEth, c.quote)} of ${qa(c.thresholdEth || 4.2, c.quote)} ${esc(c.quote || 'ETH')}</span>`;
    return `<li class="rd-row${isNew ? ' is-new' : ''}">
      <div class="rd-coin"><span class="rd-art" data-l="${esc(sym.slice(0, 1))}">${art ? `<img src="${esc(art)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : esc(sym.slice(0, 1))}</span>
        <div class="rd-nm"><b>$${esc(sym)}</b><small>${esc(c.name || '')} · <a href="${EXPLORER}/token/${c.ca}" target="_blank" rel="noopener noreferrer">${short(c.ca)}</a>${socials(c)}</small></div></div>
      <div class="rd-meta"><span class="rd-age" data-t="${c.createdAt || ''}" title="Launched ${c.createdAt ? new Date(c.createdAt * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : ''}">${age(c.createdAt)}</span>
        <span class="rd-mc"><b>${usd(c.marketCapUsd)}</b></span></div>
      <div class="rd-cv${g ? ' is-grad' : ''}" style="--p:${Math.max(0, Math.min(100, p)).toFixed(1)}%"><i></i>${cv}</div>
      <div class="rd-tr">${int(c.trades)} trades<small>${usd(c.volumeUsd)} volume</small></div>
      <div class="rd-tags">${tags(c)}</div>
      <div class="rd-act"><a class="x" href="/app#xray/${c.ca}" title="Replay the first hour of this launch">X-ray</a><a href="https://ponsfamily.com/launchpad/${c.ca}" target="_blank" rel="noopener noreferrer">Pons ↗</a></div>
    </li>`;
  }
  function view() {
    let a = [...byCa.values()];
    if (st.curve) a = a.filter((c) => !grad(c));
    if (st.nowl) a = a.filter((c) => !(c.whitelisted > 0));
    if (st.q) { const q = st.q.toLowerCase(); a = a.filter((c) => (c.symbol || '').toLowerCase().includes(q) || (c.name || '').toLowerCase().includes(q) || c.ca.toLowerCase().includes(q)); }
    const k = { new: (c) => -(c.createdAt || 0), hot: (c) => -(c.trades || 0), mc: (c) => -(c.marketCapUsd || 0), mig: (c) => (grad(c) ? 1e9 : -pct(c)) }[sort];
    return a.sort((x, y) => k(x) - k(y));
  }
  function render(fresh) {
    const a = view();
    list.innerHTML = a.length ? a.map((c) => row(c, fresh && fresh.has(c.ca))).join('') : `<li class="rd-empty">${byCa.size ? 'No launch matches these filters.' : 'Reading Pons…'}</li>`;
    for (const img of list.querySelectorAll('.rd-art img')) img.addEventListener('error', () => { const s = img.parentNode; s.textContent = s.dataset.l || '?'; }, { once: true });
    const all = [...byCa.values()];
    $('n').textContent = int(all.length);
    $('curve').textContent = int(all.filter((c) => !grad(c)).length);
    $('grad').textContent = int(all.filter(grad).length);
    $('wl').textContent = int(all.filter((c) => c.whitelisted > 0).length);
    const nw = all.reduce((m, c) => Math.max(m, c.createdAt || 0), 0); $('newest').textContent = nw ? age(nw) + ' ago' : '–';
  }
  async function load(more) {
    if (busy) return; busy = true;
    const btn = $('more');
    try {
      const r = await fetch('/api/pons/radar' + (more && cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok || d.error) { $('at').textContent = (d.error && d.error.message) || d.error || 'Pons did not answer. Retrying…'; return; }
      const fresh = new Set();
      for (const c of d.items || []) { if (!seen.has(c.ca) && !firstLoad && !more) fresh.add(c.ca); seen.add(c.ca); byCa.set(c.ca, c); }
      if (more || firstLoad) cursor = d.nextCursor;
      firstLoad = false;
      render(fresh);
      if (btn) btn.hidden = !cursor;
      $('at').textContent = 'Updated ' + new Date((d.at || Date.now() / 1000) * 1000).toISOString().slice(11, 19) + ' UTC · refreshes every 15 s';
    } catch (e) { $('at').textContent = 'Could not reach Pons right now. Retrying…'; }
    finally { busy = false; }
  }

  for (const b of D.querySelectorAll('[data-sort]')) b.addEventListener('click', () => {
    sort = b.dataset.sort; for (const x of D.querySelectorAll('[data-sort]')) x.setAttribute('aria-selected', String(x === b)); render();
  });
  for (const i of D.querySelectorAll('[data-f]')) i.addEventListener(i.type === 'checkbox' ? 'change' : 'input', () => { st[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value.trim(); render(); });
  const more = $('more'); if (more) more.addEventListener('click', () => load(true));
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-sh]'); if (b) shCheck(b.dataset.sh); });
  setInterval(() => { for (const e of list.querySelectorAll('.rd-age[data-t]')) e.textContent = age(+e.dataset.t); const nw = [...byCa.values()].reduce((m, c) => Math.max(m, c.createdAt || 0), 0); if (nw) $('newest').textContent = age(nw) + ' ago'; }, 10000);
  load(false);
  setInterval(() => { if (D.visibilityState === 'visible') load(false); }, 15000);
})();
