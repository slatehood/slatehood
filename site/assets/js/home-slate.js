/* SLATEHOOD home (index.html only), on top of home-desk.js (the screen test desk: window.KHDESK) and core.js (window.HD).
   - hero: the giant wordmark is fixed and docks into the header's logo spot as you scroll (the header's own logo hides on this page,
     the header rides under the wordmark until it docks). Reduced motion: the wordmark simply scrolls away with the hero.
   - loops: every <video data-src> gets its source by viewport (portrait cut on phones), its poster only when near, and plays only
     while on screen; accordion loops play only while their reel is open.
   - NOW / SHOWING: 7 reels; hover, focus or tap opens one; each carries a LIVE readout (Pons API, Rug Shield's real default rules,
     a real signed receipt).
   - the live tape (hero foot) and the board (framed cards): real Pons data via KHDESK.radar (shared 10 s cache); a card = screen test.
     Tape colours = the market cap's change since this browser first read that coin (kept 30 min), so nothing is invented.
   - the crew: config.devWallets (role, address, sell rule); empty = "listed here before the CA goes live".
   The cursor, the grid lines and the header are the site's own (slate.css, core.js, _partials). */
(() => {
  'use strict';
  const D = document, W = window, CFG = W.SLATEHOOD || {}, root = D.documentElement;
  const $ = (s, r = D) => r.querySelector(s), $$ = (s, r = D) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  const FINE = matchMedia('(hover: hover) and (pointer: fine)');
  const MOB = matchMedia('(max-width: 767px)');
  const EXP = (CFG.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const ADDR = /^0x[0-9a-fA-F]{40}$/;
  const K = () => W.KHDESK || null;
  const short = (a) => (a ? String(a).slice(0, 6) + '…' + String(a).slice(-4) : '');
  const sym = (s) => '$' + String(s || '?').replace(/^\$/, '').slice(0, 14);
  const usd = (v) => { const k = K(); return k ? k.fmt.usd(v) : '–'; };
  const age = (s) => { const k = K(); return k ? k.fmt.age(s) : '–'; };
  const pct = (p) => (p == null || !Number.isFinite(Number(p)) ? null : Math.round(Number(p) * 1000) / 10);
  // every home section carries the header's air in its own top padding (home-slate.css --hs-top), so a jump lands on its top edge
  const go = (id) => { const el = D.getElementById(id); if (!el) return; if (W.lenis && W.lenis.scrollTo) W.lenis.scrollTo(el, { offset: 0 }); else el.scrollIntoView({ behavior: RM.matches ? 'auto' : 'smooth', block: 'start' }); };

  /* ================= loops ================= */
  const vids = $$('video[data-src]');
  const srcOf = (v) => (MOB.matches && v.dataset.srcP ? v.dataset.srcP : v.dataset.src);
  function arm(v) {
    const p = MOB.matches && v.dataset.posterP ? v.dataset.posterP : v.dataset.poster;
    if (p && v.getAttribute('poster') !== p) v.setAttribute('poster', p);
  }
  function load(v) { const s = srcOf(v); if (v.dataset.cur !== s) { v.dataset.cur = s; v.src = s; } }
  function play(v) { if (RM.matches) return; arm(v); load(v); const p = v.play(); if (p && p.catch) p.catch(() => { /* autoplay refused: the poster stays */ }); }
  function stop(v) { if (!v.paused) v.pause(); }
  const inReel = (v) => !!v.closest('.hs-col');
  const reelOpen = (v) => { const c = v.closest('.hs-col'); return !c || MOB.matches || c.classList.contains('is-open'); };
  // posters one screen ahead; play while visible (reels: only while open, except on phones where every reel is a card)
  const near = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { arm(e.target); near.unobserve(e.target); } }), { rootMargin: '120% 0px' });
  const seen = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target; v._vis = e.isIntersecting;
    if (e.isIntersecting && reelOpen(v)) play(v); else stop(v);
  }), { rootMargin: '0px 0px', threshold: 0.01 });
  vids.forEach((v) => { if (v.hasAttribute('data-hero-v')) arm(v); else near.observe(v); seen.observe(v); });
  MOB.addEventListener('change', () => vids.forEach((v) => { if (v._vis && reelOpen(v)) play(v); else { stop(v); } }));
  D.addEventListener('visibilitychange', () => vids.forEach((v) => { if (D.hidden) stop(v); else if (v._vis && reelOpen(v)) play(v); }));

  /* ================= hero: the wordmark docks into the header ================= */
  const wm = $('[data-hs-wm]'), hero = $('[data-hs-hero]');
  const AR = 4257.2 / 1750;   // wordmark.svg viewBox
  let nav = null, logo = null, geo = null, ticking = false;
  // ease-out: the wordmark shrinks fast at first, so it is already small when the ticket and the copy under it scroll up to it
  const ease = (k) => 1 - Math.pow(1 - k, 3);
  function findNav() {
    nav = D.getElementById('nav') || $('body > header');
    logo = nav && ($('[data-nav-logo]', nav) || $('.s-nav__logo img, .s-nav__logo, .k-nav__mark', nav) || $('a[href="/"] img, a[href="/"] svg', nav) || $('a[href="/"]', nav));
  }
  function measure() {
    if (!wm || !hero) return;
    if (nav) nav.style.translate = '';
    const vw = root.clientWidth, vh = innerHeight, mob = MOB.matches, m = mob ? 10 : 20;
    // phones: the full width. Wider screens: about a third of the screen's height (the reference's giant title takes ~28%), centred,
    // so the loop under it breathes; never stretched, the letters keep the logo's own proportions
    const w0 = mob ? Math.min(vw - 2 * m, Math.max(320, vh * .3) * AR) : Math.min(vw - 2 * m, Math.max(200, vh * .36) * AR), h0 = w0 / AR, x0 = (vw - w0) / 2;
    root.style.setProperty('--hs-wmh', h0.toFixed(1) + 'px');
    root.style.setProperty('--hs-wmw', w0.toFixed(1) + 'px');
    let t = logo && logo.getBoundingClientRect();
    if (!t || t.width < 4 || t.height < 4 || t.top > vh * .4) {   // no header logo to dock into: a sensible spot of our own
      const w = mob ? 120 : 190, h = w / AR;
      t = { left: mob ? m : (vw - w) / 2, top: mob ? 10 : 14, width: w, height: h };
    }
    const s = t.width / Math.max(1, t.height) > 1.8 ? t.width / w0 : t.height / h0;
    const tx = t.left + t.width / 2 - (w0 * s) / 2, ty = t.top + t.height / 2 - (h0 * s) / 2;
    const nr = nav ? nav.getBoundingClientRect() : null;
    const shift = nr ? Math.max(0, m + h0 - (mob ? 2 : 6) - nr.top) : 0;
    geo = { m, x0, w0, h0, s, tx, ty, shift, end: Math.max(240, Math.min(vh * (mob ? .42 : .58), hero.offsetHeight * .62)), docked: null };
    wm.style.width = w0 + 'px';
    frame();
  }
  function frame() {
    ticking = false;
    if (!geo) return;
    const y = W.scrollY || 0;
    if (RM.matches) {   // no motion: the wordmark scrolls away with the hero; the header's own logo shows once the header is back on top
      if (nav) nav.style.translate = '0 ' + Math.max(0, geo.shift - y).toFixed(1) + 'px';
      if (logo) logo.style.visibility = y >= geo.shift - 1 ? '' : 'hidden';
      return;
    }
    const e = ease(clamp(y / geo.end, 0, 1));
    const s = 1 + (geo.s - 1) * e, x = geo.x0 + (geo.tx - geo.x0) * e, yy = geo.m + (geo.ty - geo.m) * e;
    wm.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + yy.toFixed(2) + 'px,0) scale(' + s.toFixed(5) + ')';
    if (nav) nav.style.translate = '0 ' + (geo.shift * (1 - e)).toFixed(1) + 'px';
    const docked = e >= .999;
    if (docked !== geo.docked) {   // docked: the header's own logo shows (crisp at its real size), the scaled copy hides
      geo.docked = docked;
      root.classList.toggle('hs-docked', docked);
      wm.style.visibility = docked && logo ? 'hidden' : '';
      if (logo) logo.style.visibility = docked ? '' : 'hidden';
    }
  }
  function wireHero() {
    if (!wm || !hero) return;
    findNav();
    if (!RM.matches) root.classList.add('hs-dock');
    if (logo && !RM.matches) logo.style.visibility = 'hidden';   // our wordmark takes its place on this page
    wm.addEventListener('click', (e) => { e.preventDefault(); if (W.lenis && W.lenis.scrollTo) W.lenis.scrollTo(0); else W.scrollTo({ top: 0, behavior: RM.matches ? 'auto' : 'smooth' }); });
    addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
    let rT = 0;
    addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(measure, 120); });
    measure();
    // the header partial may restyle after fonts load: measure again once things settle
    if (D.fonts && D.fonts.ready) D.fonts.ready.then(measure);
    addEventListener('load', () => { findNav(); if (logo && !RM.matches) logo.style.visibility = 'hidden'; measure(); }, { once: true });
  }

  /* in-page jumps (ticket buttons, reels, section links) */
  D.addEventListener('click', (e) => {
    const a = e.target.closest('[data-hs-to]'); if (!a) return;
    const col = a.closest('.hs-col');
    if (col && FINE.matches === false && !MOB.matches && !col.classList.contains('is-open')) return;   // first tap on a tablet opens the reel
    e.preventDefault();
    if (a.dataset.sort) setSort(a.dataset.sort);
    go(a.dataset.hsTo);
  });

  /* ================= NOW / SHOWING: the accordion ================= */
  const acc = $('[data-hs-acc]');
  function open(col) {
    if (!acc) return;
    $$('.hs-col', acc).forEach((c) => {
      const on = c === col; c.classList.toggle('is-open', on);
      const v = $('video', c); if (!v) return;
      if (on && !MOB.matches) play(v); else if (!MOB.matches) stop(v);
    });
    acc.classList.toggle('is-on', !!col);
  }
  if (acc) {
    let lT = 0;
    acc.addEventListener('pointerover', (e) => { if (e.pointerType !== 'mouse' || MOB.matches) return; const c = e.target.closest('.hs-col'); if (c && !c.classList.contains('is-open')) { clearTimeout(lT); open(c); } });
    acc.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'mouse' || MOB.matches) return; clearTimeout(lT); lT = setTimeout(() => open(null), 80); });
    acc.addEventListener('focusin', (e) => { if (MOB.matches) return; const c = e.target.closest('.hs-col'); if (c) open(c); });
    acc.addEventListener('focusout', () => { if (MOB.matches) return; setTimeout(() => { if (!acc.contains(D.activeElement)) open(null); }, 0); });
    // touch on a wide screen: the first tap opens a reel, the second follows its link
    acc.addEventListener('click', (e) => {
      if (MOB.matches || FINE.matches) return;
      const c = e.target.closest('.hs-col'); if (!c) return;
      if (!c.classList.contains('is-open')) { e.preventDefault(); e.stopPropagation(); open(c); }
    }, true);
    MOB.addEventListener('change', () => open(null));
  }

  /* ---- live readouts inside the reels ---- */
  const live = (k) => $('[data-live="' + k + '"]');
  const lines = (arr) => arr.map((t) => '<span>' + t + '</span>').join('');
  async function fillReels() {
    const H = K(); if (!H) return;
    try {
      const [a, b, c] = await Promise.all([H.radar('newest'), H.radar('progress'), H.radar('volume')]);
      const newest = a.items.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
      const ex = a.example ? ' <em>example data</em>' : '';
      const n3 = newest.slice(0, 3), p3 = b.items.slice(0, 3), v3 = c.items.slice(0, 3);
      const el = (k) => live(k);
      if (el('newest') && n3.length) el('newest').innerHTML = lines(n3.map((x) => '<b>' + esc(sym(x.symbol)) + '</b> <em>new ' + esc(age(x.createdAt)) + '</em> · mc ' + esc(usd(x.marketCapUsd)))) + ex;
      if (el('progress') && p3.length) el('progress').innerHTML = lines(p3.map((x) => '<b>' + esc(sym(x.symbol)) + '</b> · ' + esc(pct(x.progress)) + '% <em>to graduate</em>')) + ex;
      if (el('volume') && v3.length) el('volume').innerHTML = lines(v3.map((x) => '<b>' + esc(sym(x.symbol)) + '</b> · vol ' + esc(usd(x.volumeUsd)) + ' <em>' + esc(Math.round(x.trades || 0).toLocaleString('en-US')) + ' trades</em>')) + ex;
      if (el('monitor') && n3.length) el('monitor').innerHTML = lines(n3.map((x) => '<b>' + esc(sym(x.symbol)) + '</b> <em>dev</em> <span class="kd-ad" style="display:inline;text-transform:none">' + esc(short(x.deployer)) + '</span> · tax ' + esc(((x.creatorTaxBps || 0) / 100).toFixed(0)) + '%' + (x.whitelisted ? ' · wl ' + esc(x.whitelisted) : ''))) + ex;
      if (el('screen') && n3[0]) el('screen').innerHTML = lines(['paste a ca: six rules, one verdict.', 'try it on <b>' + esc(sym(n3[0].symbol)) + '</b> <em>new ' + esc(age(n3[0].createdAt)) + '</em>']);
      const sc = $('[data-reel="screen"] [data-hs-to]');
      if (sc && n3[0]) sc.dataset.ca = n3[0].ca;
    } catch (e) { /* keep the last good readouts */ }
  }
  function fillRules() {
    const S = W.ohShield, el = live('rolling'); if (!S || !el) return;
    try {
      const R = S.defaults();
      el.innerHTML = lines(S.DEFS.map((d) => '<b>' + esc(d.label) + '</b> ' + (R[d.id].on ? esc(S.fmt.limit(d.id, R[d.id][d.kind])) : '<em>off by default</em>')));
    } catch (e) { /* the static line stays */ }
  }
  function fillReceipt() {
    const a = $('[data-receipt]'), el = live('log'); if (!a || !el) return;
    try {
      const b = a.getAttribute('href').split('#r=')[1];
      const bin = atob(b.replace(/-/g, '+').replace(/_/g, '/')), r = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
      const at = String(r.at || '').replace('T', ' ').slice(0, 16) + ' utc';
      el.innerHTML = lines(['<b>' + esc(String(r.kind || '').toUpperCase() === 'XRAY' ? 'screen test' : r.kind) + '</b> · ' + esc(sym(r.data && r.data.symbol)) + ' <em>' + esc(at) + '</em>',
        '<em>agent</em> <span style="text-transform:none">' + esc(short(r.agent)) + '</span> · <em>sig</em> <span style="text-transform:none">' + esc(short(r.sig)) + '</span>',
        '<em>a real receipt, signed in a browser by a test agent. play it back</em>']);
      $$('[data-hs-receipt]').forEach((x) => { x.href = a.getAttribute('href'); });
    } catch (e) { /* the static line stays */ }
  }
  // the screen-test reel scans the newest coin when it is followed
  D.addEventListener('click', (e) => {
    const a = e.target.closest('[data-reel="screen"] [data-hs-to]'); const H = K();
    if (a && a.dataset.ca && H && (FINE.matches || MOB.matches || a.closest('.hs-col').classList.contains('is-open'))) setTimeout(() => H.scan(a.dataset.ca), 60);
  });

  /* ================= live tape ================= */
  const tape = $('[data-hs-tape]'), run = $('[data-hs-tape-run]'), ethEl = $('[data-hs-eth]');
  const BASE_KEY = 'hs-mc0';
  const base = (() => { try { const j = JSON.parse(sessionStorage.getItem(BASE_KEY) || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; } })();
  function delta(x) {
    const now = Date.now(), v = Number(x.marketCapUsd); if (!x.ca || !Number.isFinite(v) || v <= 0) return null;
    const b = base[x.ca];
    if (!b || now - b.t > 30 * 60000) { base[x.ca] = { v, t: now }; return null; }
    if (now - b.t < 20000) return null;
    return (v - b.v) / b.v * 100;
  }
  const saveBase = () => { try { const keep = Object.entries(base).sort((p, q) => q[1].t - p[1].t).slice(0, 80); sessionStorage.setItem(BASE_KEY, JSON.stringify(Object.fromEntries(keep))); } catch (e) { /* private mode */ } };
  let triedSet = false;
  async function fillTape() {
    const H = K(); if (!H || !run) return;
    try {
      const [a, b] = await Promise.all([H.radar('newest'), H.radar('progress')]);
      const newest = a.items.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 8);
      const nearG = b.items.slice(0, 6);
      const item = (x, kind) => {
        const d = delta(x), dc = d == null || Math.abs(d) < .05 ? '' : d > 0 ? 'is-up' : 'is-down';
        const ds = d == null || Math.abs(d) < .05 ? '' : '<span class="' + dc + '">' + (d > 0 ? '▲' : '▼') + ' ' + Math.abs(d).toFixed(1) + '%</span>';
        return '<button class="hs-tape__i" type="button" data-ca="' + esc(x.ca) + '" title="screen-test ' + esc(sym(x.symbol)) + '"><b>' + esc(sym(x.symbol)) + '</b>' +
          (kind === 'new' ? '<span>new ' + esc(age(x.createdAt)) + '</span>' : '<span>' + esc(pct(x.progress)) + '% to graduate</span>') +
          '<span class="' + dc + '">mc ' + esc(usd(x.marketCapUsd)) + '</span>' + ds + '</button>';
      };
      const html = newest.map((x) => item(x, 'new')).join('') + nearG.map((x) => item(x, 'near')).join('') + (a.example ? '<span class="hs-tape__i"><span class="hs-ex">example data</span></span>' : '');
      saveBase();
      if (html) {
        run.innerHTML = html + html;
        run.removeAttribute('data-still');
        run.style.setProperty('--hs-s', Math.max(30, Math.round(run.scrollWidth / 2 / 45)) + 's');
      }
      if (!triedSet) {
        const tryEl = $('[data-desk-try]');
        if (tryEl) {
          triedSet = true;
          const pick = [newest[0] && [newest[0], 'new ' + age(newest[0].createdAt)], nearG[0] && [nearG[0], pct(nearG[0].progress) + '% to graduate'], nearG[1] && [nearG[1], pct(nearG[1].progress) + '% to graduate']].filter(Boolean);
          tryEl.insertAdjacentHTML('beforeend', pick.map(([x, t]) => '<button class="kh-chip" type="button" data-ca="' + esc(x.ca) + '"><b>' + esc(sym(x.symbol)) + '</b> · ' + esc(t) + '</button>').join(''));
        }
      }
    } catch (e) { /* keep the last good tape */ }
    try {
      const r = await fetch('/api/prices', { cache: 'no-store' });
      const j = r.ok ? await r.json() : null, p = j && j.prices && j.prices['0x0000000000000000000000000000000000000000'];
      if (p && ethEl) {
        const prev = Number(ethEl.dataset.v || 0), cls = prev && p !== prev ? (p > prev ? 'is-up' : 'is-down') : '';
        ethEl.dataset.v = p;
        ethEl.innerHTML = ' · eth <span class="' + cls + '">$' + esc(Number(p).toLocaleString('en-US', { maximumFractionDigits: 0 })) + '</span>';
      }
    } catch (e) { /* no price, no label */ }
  }
  if (tape) {
    run.addEventListener('click', (e) => { const b = e.target.closest('[data-ca]'); const H = K(); if (b && H) H.scan(b.dataset.ca, { scroll: true }); });
  }

  /* ================= the board: framed cards ================= */
  const board = $('[data-hs-board]'), cards = $('[data-hs-cards]'), at = $('[data-hs-board-at]');
  let sort = 'newest', bOn = false, bT = 0, seq = 0;
  const big = (u) => {
    if (!u) return '';
    // the Pons thumbnails come through wsrv at 72 px: ask for a size that fills a card
    if (/^https:\/\/wsrv\.nl\//.test(u)) return u.replace(/([?&])w=\d+/, '$1w=640').replace(/([?&])h=\d+/, '$1h=640');
    // other hosts (some refuse cross-site embedding): through the same image proxy Pons itself uses
    if (/^https:\/\//.test(u)) return 'https://wsrv.nl/?url=' + encodeURIComponent(u) + '&w=640&h=640&fit=cover';
    return u;
  };
  function artOf(x) { const H = W.HD; const u = H && H.artUrl ? H.artUrl(x.art || x.artwork) : ''; return big(u); }
  function label(x) {
    const p = pct(x.progress), grad = x.stage === 'graduated';
    const state = grad ? 'graduated' : p == null ? '' : p + '% to graduate';
    if (sort === 'progress') return [state, 'mc ' + usd(x.marketCapUsd)];
    if (sort === 'volume') return ['vol ' + usd(x.volumeUsd), Math.round(x.trades || 0).toLocaleString('en-US') + ' trades'];
    if (sort === 'marketcap') return ['mc ' + usd(x.marketCapUsd), state];
    return ['new ' + age(x.createdAt), 'mc ' + usd(x.marketCapUsd)];
  }
  function card(x, i) {
    const u = artOf(x), l = label(x).filter(Boolean).join(' · ');
    return '<li class="hs-card' + (i === 0 ? ' hs-card--big' : '') + '"><button type="button" data-ca="' + esc(x.ca) + '" aria-label="screen-test ' + esc(sym(x.symbol)) + '">' +
      '<span class="hs-card__img" aria-hidden="true">' + (u ? '<img src="' + esc(u) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-hide-broken>' : '') + '</span>' +
      '<span class="hs-card__n">' + String(i + 1).padStart(2, '0') + '</span><span class="hs-card__go">screen test →</span>' +
      '<span class="hs-card__c"><span class="hs-card__t">' + esc(sym(x.symbol)) + '</span><span class="hs-card__l">(' + esc(l) + ')</span></span></button></li>';
  }
  async function fillBoard() {
    const H = K(); if (!H || !cards) return;
    const my = ++seq;
    try {
      const d = await H.radar(sort);
      if (my !== seq) return;
      let items = d.items;
      if (sort === 'newest') items = items.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
      items = items.slice(0, 7);
      cards.innerHTML = items.length ? items.map(card).join('') : '<li class="hs-cards__empty">pons returned no coins for this list right now.</li>';
      if (at) at.innerHTML = 'updated ' + esc(new Date().toISOString().slice(11, 19)) + ' utc · live from the pons api' + (d.example ? ' · <span class="hs-ex">example data</span>' : '');
    } catch (e) { if (my === seq && !cards.querySelector('.hs-card')) cards.innerHTML = '<li class="hs-cards__empty">pons did not answer just now. it retries by itself.</li>'; }
  }
  function setSort(s) {
    if (!board || !s || s === sort) return;
    sort = s;
    $$('[data-hs-sort]', board).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hsSort === s)));
    cards.innerHTML = '<li class="hs-cards__empty">reading pons…</li>';
    fillBoard();
  }
  if (board) {
    board.addEventListener('click', (e) => {
      const t = e.target.closest('[data-hs-sort]'); if (t) { setSort(t.dataset.hsSort); return; }
      const b = e.target.closest('[data-ca]'); const H = K(); if (b && H) H.scan(b.dataset.ca, { scroll: true });
    });
    const loop = async () => { clearTimeout(bT); if (bOn && !D.hidden) await fillBoard(); bT = setTimeout(loop, 20000); };
    new IntersectionObserver(([e]) => { const was = bOn; bOn = e.isIntersecting; if (bOn && !was) loop(); }, { rootMargin: '400px 0px' }).observe(board);
    D.addEventListener('visibilitychange', () => { if (!D.hidden && bOn) loop(); });
  }

  /* one slow loop for the tape and the reels (shared cache keeps the API calls low) */
  let tT = 0;
  const tick = async () => { clearTimeout(tT); if (!D.hidden) { await fillTape(); await fillReels(); } tT = setTimeout(tick, 45000); };
  D.addEventListener('visibilitychange', () => { if (!D.hidden) tick(); });

  /* ================= the crew ================= */
  function crew() {
    const box = $('[data-hs-crew]'), roles = $('[data-hs-crew-roles]'); if (!box) return;
    const list = (CFG.devWallets || []).filter((w) => w && ADDR.test(w.address || ''));
    if (!list.length) return;
    box.innerHTML = '<ul class="hs-crew__list">' + list.map((w) => '<li><b>' + esc(w.role || 'Team') + '</b><a href="' + esc(EXP + '/address/' + w.address) + '" target="_blank" rel="noopener noreferrer">' + esc(w.address) + '</a><span>' + esc(w.rule || '') + '</span></li>').join('') + '</ul>' +
      '<p class="hs-crew__p" style="margin-top:18px">Every wallet the dev or the team holds, with its role and its sell rule. The same list is on /token.</p>';
    if (roles) roles.innerHTML = [...new Set(list.map((w) => w.role || 'Team'))].map((r, i) => '<li' + (i === 0 ? ' class="is-on"' : '') + '>' + esc(r) + '</li>').join('');
  }

  /* sections that need a link from config.js (SOURCE needs the GitHub link) */
  function needs() {
    const H = W.HD;
    $$('[data-hs-needs]').forEach((el) => { const u = H && H.linkFor ? H.linkFor(el.dataset.hsNeeds) : (CFG.links || {})[el.dataset.hsNeeds]; el.hidden = !(u && u !== 'off'); });
  }

  function boot() {
    wireHero();
    fillRules(); fillReceipt(); crew(); needs();
    tick();
    setInterval(needs, 15000);
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
})();
