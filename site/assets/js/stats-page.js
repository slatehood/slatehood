/* SLATEHOOD /stats: the coin's road to migration, read from /api/pons/stats (Pons + Robinhood Chain explorer), refreshed every 20 s while visible. */
const D = document, $ = (k) => D.querySelector('[data-st="' + k + '"]');
const usd = (n) => (n == null ? '–' : n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + n.toFixed(2));
const eth = (n, d = 3) => (n == null ? '–' : n.toFixed(d) + ' ETH');
const int = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
const px = (n) => (n == null ? '–' : n >= 0.01 ? '$' + n.toFixed(4) : '$' + n.toPrecision(3));
const set = (k, v) => { const e = $(k); if (e) e.textContent = v; };
async function load() {
  try {
    const r = await fetch('/api/pons/stats', { cache: 'no-store' }); const s = await r.json();
    if (!s.live) { set('stage', 'not launched yet'); set('at', s.note || ''); return; }
    if (s.error) { set('at', s.error); return; }
    const pct = s.graduated ? 100 : (s.progressPct != null ? s.progressPct : (s.raisedEth && s.thresholdEth ? s.raisedEth / s.thresholdEth * 100 : 0));
    set('stage', s.graduated ? 'graduated to Uniswap v4' : 'on the Pons curve');
    set('pct', (s.graduated ? 100 : pct).toFixed(1) + '%');
    set('raised', eth(s.raisedEth, 3) + ' of ' + eth(s.thresholdEth || 4.2, 1) + ' raised');
    const bar = $('bar'); if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
    set('left', s.graduated ? 'Migrated. Trading continues on the Uniswap v4 pool.' : (s.thresholdEth && s.raisedEth != null ? eth(Math.max(0, s.thresholdEth - s.raisedEth), 3) + ' more on the curve and Pons migrates the coin.' : ''));
    set('mc', usd(s.marketCapUsd)); set('price', px(s.priceUsd)); set('trades', int(s.trades)); set('holders', int(s.holders));
    set('vol', s.volumeEth != null ? eth(s.volumeEth, 3) + (s.volumeUsd != null ? ' · ' + usd(s.volumeUsd) : '') : usd(s.volumeUsd));
    set('fees', eth(s.creatorFeesEth, 4)); set('tax', s.creatorTaxPct != null ? s.creatorTaxPct + '% of curve trades' : '–');
    const burned = (s.burns || []).reduce((a, b) => a + (b.amount || 0), 0); set('burned', burned ? int(burned) + ' SLATEHOOD' : '–');
    set('at', 'Updated ' + new Date(s.at * 1000).toISOString().slice(11, 19) + ' UTC');
    for (const a of D.querySelectorAll('[data-st-src]')) { const u = s.sources && s.sources[a.dataset.stSrc]; if (u) { a.href = u; a.target = '_blank'; a.rel = 'noopener'; } }
  } catch (e) { set('at', 'Could not reach the stats right now. Retrying…'); }
}
load(); setInterval(() => { if (D.visibilityState === 'visible') load(); }, 20000);
