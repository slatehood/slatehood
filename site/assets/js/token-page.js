/* SLATEHOOD: the token page extras (ES module; an inline script would be blocked by the CSP).
   1. Our wallets: config.js devWallets ({ address, role, rule }) → rows of [data-wallets]: role · address · sell rule · explorer link.
   2. Burns: config.js burns ({ tx, amount, at, from }) → rows of [data-burns], each linked to its transaction.
   3. The ca line + status rows: "ca · soon" until config.js has a contract address, then "· live on the home page" (the address itself
      is shown only in the home hero). Re-read with config.js (core.js polls it and fires hd:ca). */
const D = document;
const cfg = () => window.SLATEHOOD || {};
const ADDR = /^0x[0-9a-fA-F]{40}$/;
function cell(tag, text, cls) { const e = D.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; }
function link(href, text, cls) { const a = cell('a', text, cls); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
function head(u) { const h = u.querySelector('.k-rows__head'); u.textContent = ''; if (h) u.append(h); }
function wallets() {
  const c = cfg(), u = D.querySelector('[data-wallets]'), w = (c.devWallets || []).filter((x) => x && ADDR.test(x.address || ''));
  if (!u || !w.length) return;
  head(u);
  for (const x of w) {
    const li = D.createElement('li');
    li.append(cell('span', String(x.role || 'wallet').toLowerCase()), link((c.explorer || '') + '/address/' + x.address, x.address, 'mono'), cell('span', x.rule || '–'), link((c.explorer || '') + '/address/' + x.address, 'blockscout ↗'));
    u.append(li);
  }
}
function burns() {
  const c = cfg(), u = D.querySelector('[data-burns]'), list = (c.burns || []).filter((x) => x && /^0x[0-9a-fA-F]{64}$/.test(x.tx || ''));
  if (!u || !list.length) return;
  u.textContent = '';
  let total = 0;
  for (const x of list) {
    total += +x.amount || 0;
    const li = D.createElement('li');
    li.append(cell('span', 'burn'), link((c.explorer || '') + '/tx/' + x.tx, x.tx.slice(0, 10) + '…' + x.tx.slice(-6), 'mono'),
      cell('span', Number(x.amount).toLocaleString('en-US') + ' $SLATEHOOD from the ' + String(x.from || 'creator').toLowerCase() + ' wallet'),
      cell('span', String(x.at || '').replace('T', ' ').replace(/:00(\.000)?Z$/, ' UTC')));
    u.append(li);
  }
  const li = D.createElement('li');
  li.append(cell('span', 'total'), cell('span', total.toLocaleString('en-US') + ' $SLATEHOOD'), cell('span', (total / 1e7).toFixed(2) + '% of supply'), cell('span', ''));
  u.append(li);
}
function status(caNow) {
  const c = cfg(), w = (c.devWallets || []).length, n = (c.burns || []).length;
  const ca = ADDR.test(caNow != null ? caNow : c.contractAddress || '');
  const set = (sel, t) => { const el = D.querySelector(sel); if (el) el.textContent = t; };
  set('[data-tk-wallets]', w ? w + ' listed below' : 'listed here before the ca goes live');
  set('[data-tk-burns]', n ? n + ' listed below' : 'none');
  set('[data-tk-ca]', ca ? '· live on the home page' : '· soon');
}
function boot() { wallets(); burns(); status(); D.addEventListener('hd:ca', (e) => status(e.detail || '')); }
if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
