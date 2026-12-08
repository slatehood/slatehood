/* SLATEHOOD home, trader desk (index.html only). Real data only, nothing invented:
   - tape at the foot of the hero: newest + closest-to-graduating Pons launches (/api/pons/radar) and the ETH price (/api/prices);
   - desk: paste any Pons CA → Rug Shield (window.ohShield, the same code the app's agent runs before every buy) reads the launch in
     this browser (window.XRAY: Robinhood Chain + Pons + Blockscout) and judges it with the DEFAULT rules. No wallet, nothing signed.
     While it reads: a scan-line sweep, the real progress in big type and a rolling log of the X-ray's last 4 lines. Then the verdict
     scrambles in, the numbers count up, the top 10 holders stand as a skyline (explorer links) and the first minute replays as dots
     on a time axis (creation block marked, the first 2 seconds shaded: that window is the early-buyer rule);
   - board "pons right now": newest · near graduation · most traded · biggest, refreshed while on screen; a row click scans it.
   Deep link: /#scan/0x… runs the desk on load. Polls only while the tab is visible. One rAF loop for every tween, idle when none run;
   prefers-reduced-motion = final states, no tweens. */
(() => {
  'use strict';
  const D = document, W = window, CFG = W.SLATEHOOD || {};
  const $ = (s, r = D) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EXP = (CFG.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const PONS = 'https://ponsfamily.com/launchpad/';
  const ADDR = /0x[0-9a-fA-F]{40}/;
  const CRUDE = /p[\W_]*[e3=][\W_]*n[\W_]*[i1!][\W_]*s|f[\W_]*u[\W_]*c[\W_]*k|n[i1]gg|porn|\bsex|\bcum\b|cock|dick|puss|rape|nazi|hitler|shit|t[o0]pl[e3]ss|nud[e3]|n[a4]k[e3]d|b[o0]{2}b|\bt[i1]ts?\b|hentai|onlyfans/i;
  const clean = (x) => x && x.ca && !CRUDE.test((x.symbol || '') + ' ' + (x.name || ''));
  const sym = (s) => '$' + String(s || '?').replace(/^\$/, '').slice(0, 14);
  const usd = (v) => { v = Number(v); if (!Number.isFinite(v) || v <= 0) return '–'; const a = Math.abs(v);
    const f = (n, u) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1') + u;
    return '$' + (a >= 1e9 ? f(a / 1e9, 'b') : a >= 1e6 ? f(a / 1e6, 'm') : a >= 1e3 ? f(a / 1e3, 'k') : f(a, '')); };
  const age = (s) => { if (!s) return '–'; const d = Math.max(0, Date.now() / 1000 - s); return d < 60 ? Math.floor(d) + 's' : d < 3600 ? Math.floor(d / 60) + 'm' : d < 86400 ? Math.floor(d / 3600) + 'h' : Math.floor(d / 86400) + 'd'; };
  const pct = (p) => (p == null || !Number.isFinite(Number(p)) ? null : Math.round(Number(p) * 1000) / 10);
  const n0 = (v) => (v == null ? '–' : Math.round(Number(v)).toLocaleString('en-US'));
  const utc = (d) => d.toISOString().slice(11, 19) + ' utc';
  const scrollTo = (el) => { if (!el) return; if (W.lenis && W.lenis.scrollTo) W.lenis.scrollTo(el, { offset: 0 }); else el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const short = (a) => (a ? String(a).slice(0, 6) + '…' + String(a).slice(-4) : '');
  // % like the shield's rule rows: 1 decimal from 10%, 2 below, '<0.01%' for dust
  const pc = (p) => { p = Number(p) || 0; return (p >= 10 ? p.toFixed(1) : p >= 0.01 ? p.toFixed(2) : p > 0 ? '<0.01' : '0').replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1') + '%'; };
  const RMQ = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => RMQ.matches;
  const rem = () => parseFloat(getComputedStyle(D.documentElement).fontSize) || 10;

  /* one shared reader for every live block on the home (tape, board, case, race): answers are kept 10 s and calls in flight are
     shared, so the page stays far under the worker's 60/min limit. Returns { items (clean, fresh array), example, at } */
  const RC = new Map();
  async function radar(sort) {
    sort = sort || 'newest';
    const hit = RC.get(sort);
    if (hit && (hit.p || Date.now() - hit.at < 10000)) { const v = hit.p ? await hit.p : hit.v; return { ...v, items: v.items.slice() }; }
    const q = sort === 'progress' ? 'sort=progress&stage=curve' : 'sort=' + sort;
    const p = (async () => {
      const r = await fetch('/api/pons/radar?' + q, { cache: 'no-store' });
      if (!r.ok) throw new Error('pons ' + r.status);
      const d = await r.json();
      return { items: (d.items || []).filter(clean), example: r.headers.get('x-slatehood-example') === '1', at: Date.now() };
    })();
    RC.set(sort, { p });
    try { const v = await p; RC.set(sort, { v, at: Date.now() }); return { ...v, items: v.items.slice() }; }
    catch (e) { RC.delete(sort); throw e; }
  }

  /* ================= motion: one rAF for every tween, idle when none run ================= */
  const FX = (() => {
    const q = new Set(); let raf = 0;
    const tick = (now) => {
      raf = 0;
      for (const t of q) {
        if (t.t0 == null) t.t0 = now + t.delay;
        if (now < t.t0) continue;
        const k = Math.min(1, (now - t.t0) / t.dur);
        try { t.fn(k, now - t.t0); } catch (e) { q.delete(t); continue; }
        if (k >= 1) q.delete(t);
      }
      if (q.size) raf = requestAnimationFrame(tick);
    };
    return {
      // fn(k 0..1, ms) paints one frame; with reduced motion only the final frame is painted
      run(fn, dur, delay = 0, tag = '') {
        if (still()) { fn(1, dur); return null; }
        fn(0, 0);
        const t = { fn, dur, delay, tag }; q.add(t);
        if (!raf) raf = requestAnimationFrame(tick);
        return t;
      },
      // stop every tween with this tag on its final frame (never leaves a half-scrambled word behind)
      drop(tag) { for (const t of q) if (t.tag === tag) { q.delete(t); try { t.fn(1, t.dur); } catch (e) { /* element gone */ } } },
    };
  })();
  const ease = (k) => 1 - Math.pow(1 - k, 3);
  const GLY = 'abcdefghijklmnopqrstuvwxyz';
  // the verdict types itself in: letters scramble, then settle left to right (fixed width, so the box does not jump)
  function scramble(el, word, delay) {
    el.textContent = word;
    if (still()) return;
    const w = el.getBoundingClientRect().width;
    el.style.width = w + 'px';
    FX.run((k, ms) => {
      if (k >= 1) { el.textContent = word; el.style.width = ''; return; }
      const tk = Math.floor(ms / 55); let s = '';
      for (let i = 0; i < word.length; i++) s += k * 1.3 > (i + 1) / word.length ? word[i] : GLY[(i * 31 + tk * 17 + i * tk * 7) % 26];
      el.textContent = s;
    }, 820, delay || 0, 'desk');
  }
  // a number inside a text counts up from 0 with the same decimals and suffix ("12.5%", "18,596", "$32.2k" stays as it is)
  function countUp(el, text, delay, dur) {
    const m = /^(\$?)(\d[\d,]*(?:\.\d+)?)([^\d]*)$/.exec(String(text));
    el.textContent = text;
    if (!m || still()) return;
    const raw = m[2], v = Number(raw.replace(/,/g, '')), dec = (raw.split('.')[1] || '').length, commas = raw.includes(',');
    if (!Number.isFinite(v) || v === 0) return;
    FX.run((k) => {
      const x = k >= 1 ? v : v * ease(k);
      el.textContent = m[1] + (commas ? x.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : x.toFixed(dec)) + m[3];
    }, dur || 900, delay || 0, 'desk');
  }

  /* ================= desk ================= */
  const form = $('[data-desk-form]'), inp = $('[data-desk-in]'), go = $('[data-desk-go]'), log = $('[data-desk-log]'), lines = $('[data-desk-lines]'), bar = $('[data-desk-bar]');
  const big = $('[data-desk-pct]'), stage = $('[data-desk-stage]');
  const err = $('[data-desk-err]'), out = $('[data-desk-out]'), tryEl = $('[data-desk-try]'), desk = $('#desk');
  const copyBtn = $('[data-desk-copy]');
  let ctl = null, runId = 0, t0 = 0, lastLine = '', curCa = '', shown = false;
  const PHASE = { check: 'chain', creation: 'creation', scan: 'scan', holders: 'holders', done: 'done', pons: 'pons' };

  function say(msg) { err.textContent = msg; err.hidden = false; }
  function busy(on) { go.disabled = on; go.textContent = on ? 'reading the chain…' : 'would my agent buy it?'; }
  // the rolling log: the X-ray's last 4 progress lines, newest at the bottom, the older ones fading
  function logLine(text, phase, tone) {
    if (!lines) return;
    let t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (phase && t.startsWith(phase + ' · ')) t = t.slice(phase.length + 3);   // the tag already says it
    t = t.slice(0, 160);
    if (!t || t === lastLine) return;
    lastLine = t;
    const li = D.createElement('li');
    li.className = 'kd-ln' + (tone ? ' is-' + tone : '');
    li.innerHTML = '<span class="kd-ln__t">+' + ((performance.now() - t0) / 1000).toFixed(1) + 's</span><span class="kd-ln__p">' + esc(PHASE[phase] || phase || '') + '</span><span class="kd-ln__x">' + esc(t) + '</span>';
    lines.appendChild(li);
    let cut = 0;
    while (lines.children.length > 4) { lines.firstElementChild.remove(); cut++; }
    if (cut && !still() && lines.animate) lines.animate([{ transform: 'translate3d(0,' + li.offsetHeight + 'px,0)' }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
  function setPct(p) {
    if (!Number.isFinite(p)) return;
    p = Math.max(0.02, Math.min(1, p));
    bar.style.setProperty('--p', String(p));
    if (big) big.textContent = Math.round(p * 100) + '%';
  }

  async function scan(raw, opts = {}) {
    const S = W.ohShield;
    const m0 = String(raw || '').match(ADDR);
    err.hidden = true;
    if (!m0) { say('that is not a token address. paste the 0x… contract of a pons launch (42 characters).'); return; }
    const ca = m0[0].toLowerCase();
    inp.value = m0[0]; inp.classList.add('is-addr');
    if (!S) { say('the shield did not load. reload the page, or open the full x-ray in the app.'); return; }
    if (ctl) ctl.abort();
    ctl = new AbortController();
    const my = ++runId;
    if (opts.scroll) scrollTo(desk);
    try { history.replaceState(null, '', '#scan/' + ca); } catch (e) { /* file:// */ }
    FX.drop('desk'); FX.drop('fm');
    t0 = performance.now(); lastLine = '';
    if (lines) lines.textContent = '';
    stage.classList.add('is-scan');
    out.classList.toggle('is-stale', shown && !out.hidden);
    log.hidden = false; setPct(0.02); busy(true);
    logLine('asking robinhood chain about ' + short(ca), 'check');
    let m;
    try {
      m = await S.measure(ca, {
        signal: ctl.signal,
        onProgress: (p) => { if (my !== runId || !p) return; if (p.line) logLine(p.line, p.phase, p.tone); if (Number.isFinite(p.pct)) setPct(p.pct); },
      });
      // a cached answer comes back at once: keep the sweep on screen a beat so the swap reads as a scan, not a flash
      const left = 700 - (performance.now() - t0);
      if (left > 0 && !still()) await new Promise((r) => setTimeout(r, left));
    } catch (e) {
      if (my !== runId) return;
      busy(false); log.hidden = true; stage.classList.remove('is-scan'); out.classList.remove('is-stale');
      if (e && (e.code === 'ABORTED' || e.name === 'AbortError')) return;
      out.hidden = true;
      say(e && e.code === 'BAD_ADDRESS' ? 'that is not a token contract address.' : 'robinhood chain did not answer just now. try again in a moment, or open the full x-ray.');
      return;
    }
    if (my !== runId) return;
    busy(false); log.hidden = true; stage.classList.remove('is-scan'); out.classList.remove('is-stale');
    try { render(m); }
    catch (e) { out.hidden = true; say('the result could not be drawn. open the full x-ray in the app.'); }
  }

  function render(m) {
    const S = W.ohShield, R = S.defaults(), ev = S.evaluate(R, m.facts, m.why), F = S.fmt, coin = m.coin && !m.coin.missing ? m.coin : null;
    const allUnread = Object.values(m.facts || {}).every((v) => v == null);
    if (m.error && allUnread) {
      out.hidden = true;
      say(m.error.code === 'EOA' ? 'this address is a wallet, not a token.' : m.error.code === 'NOT_TOKEN' ? 'this contract is not an erc-20 token.' : 'the launch could not be read from robinhood chain just now. try again, or open the full x-ray.');
      return;
    }
    curCa = m.ca;
    $('[data-desk-name]').innerHTML = '<span class="kd-sym">' + esc(sym(m.symbol)) + '</span>' + (m.name ? ' · <span class="kd-sym">' + esc(String(m.name).slice(0, 48)) + '</span>' : '');
    $('[data-desk-ca]').textContent = m.ca;
    const v = $('[data-desk-verdict]');
    v.classList.toggle('is-refuse', !ev.ok);
    const broke = ev.reasons.filter((r) => !r.unverified).length, unread = ev.reasons.length - broke;
    $('[data-desk-sub]').textContent = ev.ok
      ? 'all ' + ev.on + ' default rules pass. with these rules your agent would let the buy through.'
      : (broke ? broke + ' of ' + ev.on + ' default rules broken' : '') + (broke && unread ? ', ' : '') + (unread ? unread + ' could not be checked' : '') +
        '. your agent would refuse the buy and sign the refusal: ' + ev.reasons.map((r) => r.text).join('; ') + '.';
    const byRule = new Map([...ev.passed.map((r) => [r.rule, ['pass', r]]), ...ev.reasons.map((r) => [r.rule, [r.unverified ? 'unread' : 'refuse', r]]), ...ev.skipped.map((r) => [r.rule, ['skipped', r]])]);
    $('[data-desk-rows]').innerHTML = S.DEFS.map((d) => {
      const rule = R[d.id], hit = byRule.get(d.id), val = m.facts ? m.facts[d.id] : null;
      if (!rule.on) return '<li class="kd-row is-off"><span>' + esc(d.label.toLowerCase()) + '<small>off by default</small></span><span data-n>' + esc(F.value(d.id, val)) + '</span><span>' + esc(F.limit(d.id, rule[d.kind])) + '</span><b>off</b></li>';
      const st = hit ? hit[0] : 'unread', bad = st === 'refuse' || st === 'unread';
      const small = st === 'unread' ? (m.why && m.why[d.id]) || 'no data' : d.help.toLowerCase();
      return '<li class="kd-row' + (bad ? ' is-bad' : '') + '"><span>' + esc(d.label.toLowerCase()) + '<small>' + esc(String(small).toLowerCase()) + '</small></span><span data-n>' + esc(F.value(d.id, val)) +
        '</span><span>limit ' + esc(F.limit(d.id, rule[d.kind])) + '</span><b>' + (st === 'pass' ? 'pass' : st === 'unread' ? 'unread' : 'refuse') + '</b></li>';
    }).join('');
    const facts = [];
    if (coin) {
      if (coin.marketCapUsd) facts.push('market cap ' + usd(coin.marketCapUsd));
      if (coin.stage === 'graduated') facts.push('graduated'); else if (pct(coin.progress) != null) facts.push('curve ' + pct(coin.progress) + '% to graduate');
      if (coin.trades != null) facts.push(n0(coin.trades) + ' trades');
      if (coin.volumeUsd) facts.push('volume ' + usd(coin.volumeUsd));
      if (coin.createdAt) facts.push('launched ' + age(coin.createdAt) + ' ago');
      if (coin.feesTo) facts.push('creator fee to ' + coin.feesTo);
    } else facts.push('pons has no record of this coin');
    (m.notes || []).slice(0, 2).forEach((t) => facts.push(String(t).toLowerCase()));
    $('[data-desk-facts]').innerHTML = facts.map((t) => '<li><span class="kh-chip">' + esc(t) + '</span></li>').join('');
    $('[data-desk-full]').href = '/app#xray/' + m.ca;
    $('[data-desk-pons]').href = PONS + m.ca;
    $('[data-desk-exp]').href = EXP + '/token/' + m.ca;
    if (copyBtn) { copyBtn.textContent = 'copy scan link'; copyBtn.classList.remove('ok'); }
    const r = m.report && typeof m.report === 'object' ? m.report : null;
    out.hidden = false; shown = true;                            // visible first: the strip is drawn at its real width
    safe(() => sky(r, m), $('[data-desk-sky]'), 'the holders could not be drawn.');
    safe(() => minute(r, m), $('[data-desk-fm]'), 'the first minute could not be drawn.');
    // motion: the verdict scrambles in, the measured values count up
    scramble(v, ev.ok ? 'allow' : 'refuse', 60);
    out.querySelectorAll('.kd-row [data-n]').forEach((el, i) => countUp(el, el.textContent, 260 + i * 70, 900));
    watch();
  }
  function safe(fn, box, msg) {
    if (!box) return;
    try { fn(); } catch (e) { box.innerHTML = '<p class="kd-x0">' + esc(msg) + '</p>'; }
  }

  /* ---- holders skyline: the top 10 holders now as bars, % of the supply; curve, pool and burn drawn hollow; every address linked ---- */
  const TAGS = { curve: 'curve', pool: 'pool', creator: 'creator', burn: 'burn', migrator: 'migrator', migration: 'from migration' };
  const INFRA = ['curve', 'pool', 'burn', 'migrator'];
  function sky(r) {
    const box = $('[data-desk-sky]');
    const h = r && r.holders, top = h && Array.isArray(h.top) ? h.top.filter((x) => x && x.address && Number.isFinite(Number(x.pct))).slice(0, 10) : [];
    const head = (right) => '<div class="kd-xh"><h3>holders now</h3><p>' + right + '</p></div>';
    if (!r) { box.innerHTML = head('top 10, % of the supply') + '<p class="kd-x0">could not read the holders from robinhood chain just now. the full x-ray retries block by block.</p>'; return; }
    if (!top.length) { box.innerHTML = head('top 10, % of the supply') + '<p class="kd-x0">could not read any holders for this token' + (h && h.note ? ': ' + esc(String(h.note).toLowerCase()) : '.') + '</p>'; return; }
    const wal = top.filter((x) => !INFRA.includes(x.tag));
    const S = Math.max(0.5, ...(wal.length ? wal : top).map((x) => Number(x.pct))) * 1.12;
    const src = h.source === 'blockscout' ? 'blockscout' : h.source === 'chain' ? 'robinhood chain' : 'scan end';
    const right = [h.top10WalletsPct != null ? 'top 10 wallets hold <b>' + esc(pc(h.top10WalletsPct)) + '</b> (curve, pool, burn left out)' : '', h.count ? '<b>' + esc(n0(h.count)) + '</b> holders' : '', 'source ' + esc(src)].filter(Boolean).join(' · ');
    const items = top.map((x, i) => {
      const p = Number(x.pct), tag = x.tag ? TAGS[x.tag] || x.tag : x.contract ? 'contract' : '', cut = p > S, hh = Math.max(0.004, Math.min(1, p / S));
      const cls = 'kd-hb' + (INFRA.includes(x.tag) ? ' is-infra' : '') + (x.tag === 'creator' ? ' is-creator' : '') + (cut ? ' is-cut' : '');
      return '<li class="' + cls + '" style="--h:' + hh.toFixed(4) + ';--i:' + i + '">' +
        '<span class="kd-hb__v" data-n>' + esc(pc(p)) + '</span>' +
        '<span class="kd-hb__col"><i class="kd-hb__bar"></i></span>' +
        '<span class="kd-hb__k"><span class="kd-hb__n">' + String(i + 1).padStart(2, '0') + '</span>' + (tag ? '<em>' + esc(tag) + '</em>' : '') + '</span>' +
        '<a class="kd-hb__a kd-ad" href="' + EXP + '/address/' + esc(x.address) + '" target="_blank" rel="noopener noreferrer" title="' + esc(x.address) + ' · ' + esc(pc(p)) + ' of the supply">' + esc(short(x.address)) + '</a></li>';
    }).join('');
    box.innerHTML = head(right) + '<ol class="kd-sky__bars" aria-label="top 10 holders now, share of the supply">' + items + '</ol>' +
      '<p class="kd-xf"><span><i class="kd-k kd-k--w"></i>wallet</span><span><i class="kd-k kd-k--c"></i>creator</span><span><i class="kd-k kd-k--i"></i>curve, pool, burn</span>' +
      (top.some((x) => Number(x.pct) > S) ? '<span><i class="kd-k kd-k--x"></i>bar cut to fit, the number is the real share</span>' : '') + '</p>';
    box.classList.remove('is-in');
    box.dataset.anim = still() ? '' : '1';
  }

  /* ---- first minute: every buy and sell of the first 60 s as a dot (size = % of supply), buys above the axis, sells below;
         the creation block marked, the first 2 s shaded. Replays left to right once it scrolls into view. ---- */
  let fmR = null, fmPlayed = false;
  function minute(r) {
    const box = $('[data-desk-fm]');
    fmR = r; fmPlayed = false;
    const a2 = r && r.first2s, a60 = r && r.first60s;
    const right = a2 && a60 ? 'first 2 s <b>' + esc(pc(a2.pct)) + '</b> bought by ' + esc(n0(a2.buyers != null ? a2.buyers : a2.wallets)) + ((a2.buyers != null ? a2.buyers : a2.wallets) === 1 ? ' wallet' : ' wallets') + ' · first 60 s <b>' + esc(pc(a60.pct)) + '</b> bought, ' + esc(n0(a60.sells)) + ' sell' + (a60.sells === 1 ? '' : 's') : 'buys and sells, % of the supply';
    const head = '<div class="kd-xh"><h3>first minute</h3><p>' + right + '</p></div>';
    const tl = r && Array.isArray(r.timeline) ? r.timeline : null;
    if (!r || !tl || !r.creation) { box.innerHTML = head + '<p class="kd-x0">could not read the first minute from robinhood chain just now. the full x-ray replays it block by block.</p>'; return; }
    const notes = [];
    if (a60 && a60.complete === false) notes.push('some of the first blocks could not be read, so this minute may be incomplete.');
    if (r.creatorBuy && r.creatorBuy.pct) notes.push('the creator bought ' + pc(r.creatorBuy.pct) + ' in the creation block.');
    box.innerHTML = head + '<div class="kd-fm__plot" data-fm-plot></div>' +
      '<p class="kd-xf"><span><i class="kd-k kd-k--dot"></i>buy</span><span><i class="kd-k kd-k--ring"></i>sell</span><span><i class="kd-k kd-k--cdot"></i>creator</span><span><i class="kd-k kd-k--sh"></i>first 2 s: the early-buyer rule</span><span>dot size = % of the supply · tap a dot for its tx</span></p>' +
      (notes.length ? '<p class="kd-x0 kd-x0--s">' + esc(notes.join(' ')) + '</p>' : '');
    drawMinute(still() ? 60 : 0);
  }
  function drawMinute(upTo) {
    const box = $('[data-fm-plot]'), r = fmR; if (!box || !r) return;
    const Wd = Math.max(280, box.clientWidth), phone = Wd < 640, rm = rem(), fs = Math.max(10.5, Math.round(rm * 1.15));
    const H = phone ? 210 : Math.round(Math.max(220, rm * 26)), T = 60;
    const m = { l: 1, r: 1, t: fs * 3.4, b: fs * 2.6 }, pw = Wd - m.l - m.r;
    const axis = Math.round(m.t + (H - m.t - m.b) * 0.7);
    const x = (t) => m.l + (Math.min(t, T) / T) * pw;
    const creator = r.creation && r.creation.creator ? String(r.creation.creator).toLowerCase() : '';
    const ev = r.timeline.filter((e) => e && Number.isFinite(Number(e.t)) && e.t >= 0 && e.t <= T).map((e) => ({ ...e, p: Number(e.p) || 0 }));
    const P = [];
    // shade: the first 2 seconds
    P.push('<rect class="sh" x="' + x(0).toFixed(1) + '" y="' + (m.t - fs * 0.4).toFixed(1) + '" width="' + (x(2) - x(0)).toFixed(1) + '" height="' + (H - m.b - m.t + fs * 0.4).toFixed(1) + '"/>');
    P.push('<text class="lb" x="' + (x(2) + 6).toFixed(1) + '" y="' + (m.t + fs * 0.6).toFixed(1) + '">first 2 s' + (r.first2s ? ' · ' + esc(pc(r.first2s.pct)) : '') + '</text>');
    // the creation block
    P.push('<line class="cr" x1="' + x(0).toFixed(1) + '" x2="' + x(0).toFixed(1) + '" y1="' + (fs * 0.5).toFixed(1) + '" y2="' + (H - m.b).toFixed(1) + '"/>');
    P.push('<text class="lb lb--w" x="' + (x(0) + 6).toFixed(1) + '" y="' + (fs * 1.4).toFixed(1) + '">' + (phone ? 'block #' : 'creation block #') + esc(n0(r.creation.block)) + (r.creation.time ? ' · ' + esc(new Date(r.creation.time * 1000).toISOString().slice(0, 19).replace('T', ' ')) + ' utc' : '') + '</text>');
    // axis + seconds
    P.push('<line class="ax" x1="' + x(0).toFixed(1) + '" x2="' + x(T).toFixed(1) + '" y1="' + axis + '" y2="' + axis + '"/>');
    for (let t = 0; t <= T; t += phone ? 15 : 10) {
      P.push('<line class="tk" x1="' + x(t).toFixed(1) + '" x2="' + x(t).toFixed(1) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b + 5) + '"/>');
      P.push('<text class="tx" x="' + x(t).toFixed(1) + '" y="' + (H - fs * 0.5).toFixed(1) + '" text-anchor="' + (t === 0 ? 'start' : t === T ? 'end' : 'middle') + '">' + (t === 0 ? '0 s' : t + ' s') + '</text>');
    }
    // dots: stacked per second (buys up, sells down), the biggest first so they sit on the axis; what does not fit becomes "+n"
    const by = new Map();
    for (const e of ev) { const k = e.t + (e.k === 'sell' ? 's' : 'b'); if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
    const dots = [], more = [];
    const rr = (p) => Math.min(phone ? 8 : 11, (phone ? 2 : 2.6) + Math.sqrt(p) * (phone ? 2.4 : 3.2));
    for (const [k, list] of by) {
      const sell = k.endsWith('s'), t = list[0].t, room = sell ? H - m.b - axis - 3 : axis - m.t - 2;
      list.sort((a, b) => b.p - a.p);
      let cum = 1.5, n = 0;
      for (const e of list) {
        const r0 = rr(e.p);
        if (cum + 2 * r0 > room) break;
        const cy = sell ? axis + cum + r0 : axis - cum - r0;
        cum += 2 * r0 + 1.5; n++;
        dots.push({ e, cx: x(t), cy, r: r0 });
      }
      if (n < list.length) more.push('<text class="mo" x="' + x(t).toFixed(1) + '" y="' + (sell ? H - m.b - 2 : m.t - 2).toFixed(1) + '" text-anchor="middle">+' + (list.length - n) + '</text>');
    }
    dots.sort((a, b) => a.e.t - b.e.t);
    const hx = (h) => (/^0x[0-9a-fA-F]{64}$/.test(String(h || '')) ? EXP + '/tx/' + h : '');
    P.push(dots.map((d, i) => {
      const e = d.e, cls = 'dt ' + (e.k === 'sell' ? 's' : 'b') + (creator && String(e.a || '').toLowerCase() === creator ? ' c' : '') + (e.t <= upTo ? ' on' : '');
      const ttl = '+' + e.t + ' s · ' + (e.k === 'sell' ? 'sell' : 'buy') + ' ' + pc(e.p) + ' of the supply · ' + short(e.a) + (e.via === 'pool' ? ' · pool' : '');
      const c = '<circle class="' + cls + '" data-i="' + i + '" cx="' + d.cx.toFixed(1) + '" cy="' + d.cy.toFixed(1) + '" r="' + d.r.toFixed(1) + '"><title>' + esc(ttl) + '</title></circle>';
      const u = hx(e.x);
      return u ? '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + c + '</a>' : c;
    }).join(''));
    P.push(more.join(''));
    P.push('<g class="ph" data-ph' + (upTo >= T ? ' visibility="hidden"' : '') + '><line x1="0" x2="0" y1="' + (m.t - fs * 0.4).toFixed(1) + '" y2="' + (H - m.b).toFixed(1) + '"/><text x="6" y="' + (H - m.b - 6).toFixed(1) + '" data-ph-t>0 s</text></g>');
    box.innerHTML = '<svg class="kd-fm__svg" viewBox="0 0 ' + Wd + ' ' + H + '" width="' + Wd + '" height="' + H + '" style="--fs:' + fs + 'px" role="img" aria-label="' +
      esc(ev.length ? ev.length + ' trades in the first 60 seconds after the creation block, ' + ev.filter((e) => e.k !== 'sell').length + ' buys' : 'no buys or sells in the first 60 seconds') + '">' + P.join('') + '</svg>' +
      (ev.length ? '' : '<p class="kd-fm__none">no buys or sells in the first 60 seconds.</p>');
    box.dataset.w = String(Wd);
    if (upTo < T) {
      const ph = $('[data-ph]', box), pt = $('[data-ph-t]', box), cs = [...box.querySelectorAll('circle.dt')];
      box._play = () => {
        let j = 0;
        FX.run((k) => {
          const t = k * T, px = x(t);
          ph.setAttribute('transform', 'translate(' + px.toFixed(1) + ',0)');
          pt.textContent = Math.floor(t) + ' s';
          pt.setAttribute('text-anchor', px > Wd - 60 ? 'end' : 'start'); pt.setAttribute('x', px > Wd - 60 ? '-6' : '6');
          while (j < cs.length && dots[j].e.t <= t) cs[j++].classList.add('on');
          if (k >= 1) { while (j < cs.length) cs[j++].classList.add('on'); ph.setAttribute('visibility', 'hidden'); }
        }, 2600, 0, 'fm');
      };
    } else box._play = null;
  }

  // start the skyline and the replay only when they scroll into view
  const io = 'IntersectionObserver' in W ? new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      if (e.target.matches('[data-desk-sky]')) { e.target.classList.add('is-in'); e.target.querySelectorAll('[data-n]').forEach((el, i) => countUp(el, el.textContent, 120 + i * 70, 900)); }
      if (e.target.matches('[data-desk-fm]') && !fmPlayed) { fmPlayed = true; const p = $('[data-fm-plot]'); if (p && p._play) p._play(); }
    }
  }, { threshold: 0.25 }) : null;
  function watch() {
    const s = $('[data-desk-sky]'), f = $('[data-desk-fm]');
    if (!io || still()) { if (s) s.classList.add('is-in'); fmPlayed = true; const p = $('[data-fm-plot]'); if (p && p._play) { p._play(); } return; }
    if (s) { io.unobserve(s); io.observe(s); }
    if (f) { io.unobserve(f); io.observe(f); }
  }
  // redraw the strip at its new width (no replay)
  if ('ResizeObserver' in W) {
    let rT = 0;
    new ResizeObserver(() => { clearTimeout(rT); rT = setTimeout(() => { const p = $('[data-fm-plot]'); if (p && fmR && !out.hidden && Math.abs(p.clientWidth - Number(p.dataset.w || 0)) > 2) { FX.drop('fm'); fmPlayed = true; drawMinute(60); } }, 150); }).observe(out);
  }

  if (copyBtn) {
    let cT = 0;
    copyBtn.addEventListener('click', async () => {
      if (!curCa) return;
      const url = location.origin + '/#scan/' + curCa;
      let ok = false;
      try { await navigator.clipboard.writeText(url); ok = true; }
      catch (e) {
        try { const ta = D.createElement('textarea'); ta.value = url; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0'; D.body.appendChild(ta); ta.select(); ok = D.execCommand('copy'); ta.remove(); } catch (e2) { ok = false; }
      }
      copyBtn.textContent = ok ? 'copied' : 'copy failed, the link is in the address bar';
      copyBtn.classList.toggle('ok', ok);
      if (!ok) try { history.replaceState(null, '', '#scan/' + curCa); } catch (e) { /* file:// */ }
      clearTimeout(cT); cT = setTimeout(() => { copyBtn.textContent = 'copy scan link'; copyBtn.classList.remove('ok'); }, 1800);
    });
  }

  if (form) {
    form.addEventListener('submit', (e) => { e.preventDefault(); scan(inp.value); });
    inp.addEventListener('paste', () => setTimeout(() => { if (ADDR.test(inp.value)) scan(inp.value); }, 0));
    inp.addEventListener('input', () => inp.classList.toggle('is-addr', ADDR.test(inp.value)));
    tryEl.addEventListener('click', (e) => { const b = e.target.closest('[data-ca]'); if (b) scan(b.dataset.ca); });
    const h = location.hash.match(/^#scan\/(0x[0-9a-fA-F]{40})$/);
    if (h) W.addEventListener('load', () => setTimeout(() => scan(h[1], { scroll: true }), 300), { once: true });
  }

  /* ================= tape ================= */
  const tape = $('[data-tape]'), run = $('[data-tape-run]'), ethEl = $('[data-tape-eth]');
  let triedSet = false;
  async function fillTape() {
    try {
      const [a, b] = await Promise.all([radar('newest'), radar('progress')]);
      const newest = a.items.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 8);
      const near = b.items.slice(0, 6);
      const item = (x, kind) => '<button class="kt-i" type="button" data-ca="' + esc(x.ca) + '" title="run the shield on ' + esc(sym(x.symbol)) + '"><span class="kd-sym">' + esc(sym(x.symbol)) + '</span>' +
        (kind === 'new' ? '<span>new ' + esc(age(x.createdAt)) + '</span>' : '<span><em>' + esc(pct(x.progress)) + '%</em> to graduate</span>') + '<span>mc ' + esc(usd(x.marketCapUsd)) + '</span></button>';
      const html = newest.map((x) => item(x, 'new')).join('') + near.map((x) => item(x, 'near')).join('') + (a.example ? '<span class="kt-i">example data</span>' : '');
      if (!html) return;
      run.innerHTML = html + html;
      run.removeAttribute('data-still');
      run.style.setProperty('--kt-s', Math.max(30, Math.round(run.scrollWidth / 2 / 45)) + 's');
      if (!triedSet && tryEl) {
        triedSet = true;
        const pick = [newest[0] && [newest[0], 'new ' + age(newest[0].createdAt)], near[0] && [near[0], pct(near[0].progress) + '% to graduate'], near[1] && [near[1], pct(near[1].progress) + '% to graduate']].filter(Boolean);
        tryEl.insertAdjacentHTML('beforeend', pick.map(([x, t]) => '<button class="kh-chip" type="button" data-ca="' + esc(x.ca) + '"><span class="kd-sym">' + esc(sym(x.symbol)) + '</span> · ' + esc(t) + '</button>').join(''));
      }
    } catch (e) { /* keep the last good tape */ }
    try {
      const r = await fetch('/api/prices', { cache: 'no-store' });
      const j = r.ok ? await r.json() : null, p = j && j.prices && j.prices['0x0000000000000000000000000000000000000000'];
      if (p) ethEl.textContent = '· eth $' + Number(p).toLocaleString('en-US', { maximumFractionDigits: 0 });
    } catch (e) { /* no price, no label */ }
  }
  if (tape) {
    run.addEventListener('click', (e) => { const b = e.target.closest('[data-ca]'); if (b) scan(b.dataset.ca, { scroll: true }); });
    let tT = 0;
    const loop = async () => { clearTimeout(tT); if (!D.hidden) await fillTape(); tT = setTimeout(loop, 45000); };
    loop();
    D.addEventListener('visibilitychange', () => { if (!D.hidden) loop(); });
  }

  /* ================= board ================= */
  const board = $('[data-board]'), list = $('[data-board-list]'), at = $('[data-board-at]');
  if (board) {
    let sort = 'newest', on = false, tB = 0, seq = 0;
    const row = (x, i) => {
      const p = pct(x.progress), grad = x.stage === 'graduated';
      return '<li class="kd-li"><button type="button" data-ca="' + esc(x.ca) + '" aria-label="run the shield on ' + esc(sym(x.symbol)) + '">' +
        '<span class="kd-n">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="kd-s"><span class="kd-sym">' + esc(sym(x.symbol)) + '</span><small>' + esc(String(x.name || '').slice(0, 40)) + ' · <span class="kd-ad">' + esc(x.ca.slice(0, 6) + '…' + x.ca.slice(-4)) + '</span></small></span>' +
        '<span class="kd-m">' + esc(usd(x.marketCapUsd)) + '<small>market cap</small></span>' +
        '<span class="kd-p">' + (grad ? 'graduated' : p == null ? '–' : p + '% <small style="display:inline">to graduate</small>') + (grad ? '' : '<span class="kd-bar"><i style="--p:' + (p == null ? 0 : Math.min(1, p / 100)) + '"></i></span>') + '</span>' +
        '<span class="kd-a">' + esc(age(x.createdAt)) + '<small>' + esc(n0(x.trades)) + ' trades · vol ' + esc(usd(x.volumeUsd)) + '</small></span>' +
        '<span class="kd-go2">run shield</span></button></li>';
    };
    async function fill() {
      const my = ++seq;
      try {
        const d = await radar(sort);
        if (my !== seq) return;
        let items = d.items;
        if (sort === 'newest') items = items.sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0));
        items = items.slice(0, 10);
        list.innerHTML = items.length ? items.map(row).join('') : '<li class="kd-empty">pons returned no coins for this list right now.</li>';
        at.textContent = 'updated ' + utc(new Date()) + ' · live from the pons api' + (d.example ? ' · example data' : '');
      } catch (e) { if (my === seq && !list.querySelector('.kd-li')) list.innerHTML = '<li class="kd-empty">pons did not answer just now. it retries by itself.</li>'; }
    }
    const loop = async () => { clearTimeout(tB); if (on && !D.hidden) await fill(); tB = setTimeout(loop, 20000); };
    board.addEventListener('click', (e) => {
      const t = e.target.closest('[data-sort]');
      if (t) { sort = t.dataset.sort; board.querySelectorAll('[data-sort]').forEach((b) => b.setAttribute('aria-pressed', String(b === t))); list.innerHTML = '<li class="kd-empty">reading pons…</li>'; fill(); return; }
      const b = e.target.closest('[data-ca]'); if (b) scan(b.dataset.ca, { scroll: true });
    });
    new IntersectionObserver(([e]) => { const was = on; on = e.isIntersecting; if (on && !was) loop(); }, { rootMargin: '300px 0px' }).observe(board);
    D.addEventListener('visibilitychange', () => { if (!D.hidden && on) loop(); });
  }

  /* shared helpers for the other home blocks (home-slate.js): one source of truth for data, formats and the scan */
  W.KHDESK = { scan, radar, fmt: { usd, age, pct, n0, sym, utc, esc }, clean, scrollTo };
})();
