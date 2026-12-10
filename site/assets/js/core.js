/* SLATEHOOD: shared runtime for every page: formatting, API client, load states, config polling (CA + links),
   coming-soon dialog, nav, session, motion (GSAP/Lenis, light-sweep titles, magnetic buttons), the night desk (home-night.js), 3D mounting.
   Public: window.HD (alias window.BS). Events on document: hd:ca (detail = CA or ''), hd:example, hd:session. */
(() => {
  'use strict';
  const D = document, CFG = window.SLATEHOOD || {}, Q = new URLSearchParams(location.search);
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const $ = (s, r = D) => r.querySelector(s);
  const $$ = (s, r = D) => [...r.querySelectorAll(s)];
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const EXP = (CFG.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const ADDR = /^0x[0-9a-fA-F]{40}$/;

  /* ---------- icons (inline, stroke = currentColor) ---------- */
  const sv = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    arrow: sv('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    ext: sv('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    copy: sv('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>'),
    check: sv('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 2.4),
    x: sv('<path d="M6 6l12 12M18 6L6 18"/>'),
    retry: sv('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>'),
    alert: sv('<path d="M12 8v5M12 16.5v.5"/><path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'),
    inbox: sv('<path d="M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 13h5l1 3h6l1-3h5"/>'),
    clock: sv('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    shield: sv('<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
    lock: sv('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
    menu: sv('<path d="M4 8h16M4 16h16"/>'),
    x_logo: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.8 8 10.2h-6.3l-4.9-6.4L5.3 21H2.2l7.3-8.3L1.8 3h6.4l4.4 5.9zm-1.1 16.2h1.7L7.4 4.7H5.6z"/></svg>',
    tg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.4 4.2L18.3 19.3c-.2 1-.9 1.3-1.7.8l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.4-4.9 8.9-8c.4-.3-.1-.5-.6-.2L6.2 13.1 1.5 11.6c-1-.3-1-1 .2-1.5L20 3c.9-.3 1.6.2 1.4 1.2z"/></svg>',
  };

  /* ---------- formatting (all public times in UTC) ---------- */
  const MIN = '−';
  const n = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  const fmt = {
    cls: (v) => (n(v) == null || Math.abs(v) < 0.05 ? 'flat' : v > 0 ? 'up' : 'down'),
    pct: (v, dp = 1) => { v = n(v); if (v == null) return '–'; const s = Math.abs(v).toFixed(dp); return (v > 0 && +s ? '+' : v < 0 && +s ? MIN : '') + s + '%'; },
    pts: (v, dp = 1) => { v = n(v); if (v == null) return '–'; const s = Math.abs(v).toFixed(dp); return (v > 0 && +s ? '+' : v < 0 && +s ? MIN : '') + s + ' pts'; },
    int: (v) => { v = n(v); return v == null ? '–' : Math.round(v).toLocaleString('en-US'); },
    usd: (v) => {
      v = n(v); if (v == null) return '–';
      const a = Math.abs(v);
      if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
      if (a >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
      if (a >= 1e4) return '$' + (v / 1e3).toFixed(1) + 'K';
      if (a >= 100) return '$' + Math.round(v).toLocaleString('en-US');
      return '$' + v.toFixed(2);
    },
    money: (v) => { v = n(v); if (v == null) return '–'; const s = '$' + Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 2); return v < 0 ? MIN + s : (v > 0 ? '+' : '') + s; },
    // tiny token prices: 0.00000001157 → 0.0₇1157 (subscript = number of zeros after the point)
    eth: (v, unit = true) => {
      v = n(v); if (v == null) return '–';
      let s;
      if (v === 0) s = '0';
      else if (Math.abs(v) >= 0.001) s = Number(v.toPrecision(4)).toString();
      else {
        const e = Math.floor(Math.log10(Math.abs(v))), zeros = -e - 1;
        const digits = Math.round(Math.abs(v) * 10 ** (-e + 3)).toString().slice(0, 4).replace(/0+$/, '') || '0';
        const sub = String(zeros).split('').map((d) => '₀₁₂₃₄₅₆₇₈₉'[d]).join('');
        s = (v < 0 ? MIN : '') + '0.0' + sub + digits;
      }
      return unit ? s + ' ETH' : s;
    },
    ts: (t) => { if (t == null || t === '') return null; if (typeof t === 'number') return t < 1e12 ? t * 1000 : t; const p = Date.parse(t); return Number.isNaN(p) ? null : p; },
    time: (t, withYear) => {
      const ms = fmt.ts(t); if (ms == null) return '–';
      const d = new Date(ms), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
      return `${M} ${d.getUTCDate()}${withYear ? ', ' + d.getUTCFullYear() : ''}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
    },
    day: (t) => { const ms = fmt.ts(t); if (ms == null) return '–'; const d = new Date(ms); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate(); },
    ago: (t) => {
      const ms = fmt.ts(t); if (ms == null) return '–';
      const s = Math.max(0, (Date.now() - ms) / 1000);
      if (s < 45) return 'just now';
      if (s < 3600) return Math.round(s / 60) + ' min ago';
      if (s < 86400) return Math.round(s / 3600) + ' h ago';
      return Math.round(s / 86400) + ' d ago';
    },
    age: (min) => { min = n(min); if (min == null) return '–'; if (min < 60) return Math.max(0, Math.round(min)) + 'm'; if (min < 1440) { const h = Math.floor(min / 60), m = Math.round(min % 60); return h + 'h' + (m ? ' ' + m + 'm' : ''); } return Math.round(min / 1440) + 'd'; },
    short: (a, k = 6) => (a ? String(a).slice(0, k) + '…' + String(a).slice(-4) : '–'),
    hours: (h) => { h = n(h); if (h == null) return '–'; return h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' d'; },
  };
  const scoreTone = (s) => (s == null ? '' : s >= 80 ? 'ok' : s >= 60 ? 'warn' : 'bad');
  const verdictText = (v, s) => v || (s == null ? 'Scanning' : s >= 80 ? 'Looks clean' : s >= 60 ? 'Caution' : 'Risky');
  const tx = (h) => (h ? `${EXP}/tx/${h}` : null);
  const addrUrl = (a) => `${EXP}/address/${a}`;
  const tokenUrl = (a) => `${EXP}/token/${a}`;
  const ponsUrl = (a) => 'https://ponsfamily.com/launchpad/' + a;
  const artUrl = (a) => {
    if (!a) return '';
    if (/^https:\/\//.test(a) || /^\/api\/art\/[A-Za-z0-9]+$/.test(a)) return a;
    const m = String(a).match(/^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9]+)/);
    return m ? 'https://dbk-vercel.vercel.app/api/ipfs/content/' + m[1] : '';
  };
  const avatar = (L, cls = '') => {
    const sym = esc(String((L && (L.symbol || L.name)) || '?').replace(/^\$/, '').slice(0, 2).toUpperCase());
    const u = artUrl(L && L.artwork);
    return `<span class="ava ${cls}">${sym}${u ? `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" data-hide-broken>` : ''}</span>`;
  };
  D.addEventListener('error', (e) => { const t = e.target; if (t && t.tagName === 'IMG' && t.hasAttribute('data-hide-broken')) t.remove(); }, true);
  const scoreHtml = (s, size = '') => { const t = scoreTone(s); return `<span class="score ${size ? 'score--' + size : ''} score--${t || 'warn'}" style="--v:${s == null ? 0 : Math.max(0, Math.min(100, s))}" title="Safety score ${s == null ? 'pending' : s + ' of 100'}"><b>${s == null ? '…' : Math.round(s)}</b></span>`; };
  const actHtml = (a) => `<span class="act act--${esc(a || 'skip')}">${esc(a || 'skip')}</span>`;

  /* ---------- API client ---------- */
  class ApiError extends Error { constructor(status, code, message, retryAfter) { super(message); this.status = status; this.code = code; this.retryAfter = retryAfter; } }
  let example = false;
  // optional sample answers for a preview without the API: /fixtures/<name>.json, registered by a page (HD.fixtures['/path'] = 'name')
  const fixtures = {};
  function fixtureFor(path, method) { return method === 'GET' ? fixtures[path.split('?')[0]] || null : null; }
  function markExample(on = true, why) {
    if (!on) {
      if (!example) return; example = false;
      D.documentElement.classList.remove('is-example');
      $$('[data-example-note]').forEach((el) => { el.hidden = true; });
      const f = $('#ex-flag'); if (f) f.remove();
      D.dispatchEvent(new Event('hd:example')); return;
    }
    const txt = why || 'Sample data. The live Slatehood API is not connected to this preview yet.';
    if (example) { const f = $('#ex-flag span:last-child'); if (f) f.textContent = txt; return; }
    example = true;
    D.documentElement.classList.add('is-example');
    $$('[data-example-note]').forEach((el) => { el.hidden = false; });
    const f = D.createElement('div'); f.id = 'ex-flag'; f.className = 'ex-flag'; f.setAttribute('role', 'status');
    f.innerHTML = '<span class="pill pill--example">EXAMPLE</span><span></span>';
    f.lastChild.textContent = txt;
    D.body.appendChild(f);
    D.dispatchEvent(new Event('hd:example'));
  }
  async function fixture(path, method, why) {
    const fx = fixtureFor(path, method); if (!fx) return null;
    const f = await fetch('/fixtures/' + fx + '.json', { cache: 'no-store' }).catch(() => null);
    if (!f || !f.ok) return null;
    markExample(true, why);
    return f.json();
  }
  let lastApi = 0;
  async function api(path, opts = {}) {
    lastApi = Date.now();
    const method = (opts.method || 'GET').toUpperCase();
    const headers = { accept: 'application/json' };
    if (opts.body !== undefined) headers['content-type'] = 'application/json';
    const s = session.get();
    if (opts.auth && s && s.token) headers.authorization = 'Bearer ' + s.token;
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), opts.timeout || 20000);
    let r;
    try {
      r = await fetch('/api' + path, { method, headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, signal: ctl.signal, cache: 'no-store' });
    } catch (e) {
      clearTimeout(to);
      if (method === 'GET' && !opts.auth && opts.fallback !== false) { const fx = await fixture(path, method, 'Sample data. The Slatehood API could not be reached; this page switches back to live data by itself.'); if (fx) return fx; }
      throw new ApiError(0, 'NETWORK', e && e.name === 'AbortError' ? 'The Slatehood API took too long to answer.' : 'Could not reach the Slatehood API. Check your connection.');
    }
    clearTimeout(to);
    const ct = r.headers.get('content-type') || '';
    if (r.status === 404 && !/json/.test(ct)) {
      const fx = await fixture(path, method);
      if (fx) return fx;
      throw new ApiError(503, 'ENGINE_OFFLINE', 'The Slatehood API is not connected to this preview yet.');
    }
    let j = null; try { j = await r.json(); } catch (e) {}
    if (r.headers.get('x-slatehood-example') === '1') markExample();
    else if (r.ok && method === 'GET') markExample(false);
    if (r.status >= 500 && method === 'GET' && !opts.auth && opts.fallback !== false) {
      const fx = await fixture(path, method, 'Sample data. The Slatehood API is unavailable right now; this page switches back to live data by itself.');
      if (fx) return fx;
    }
    if (!r.ok) {
      const er = (j && j.error) || {};
      const ra = Number((j && (j.retryAfter || (j.error && j.error.retryAfter))) || r.headers.get('retry-after') || 0) || (r.status === 429 ? 30 : 0);
      if (r.status === 401 && opts.auth) { session.clear(); D.dispatchEvent(new Event('hd:session')); }
      throw new ApiError(r.status, er.code || (r.status === 429 ? 'RATE_LIMITED' : 'HTTP_' + r.status), er.message || (r.status === 429 ? 'Too many requests right now.' : 'The Slatehood API answered with an error (' + r.status + ').'), ra);
    }
    return j;
  }

  /* ---------- load states: skeleton → data | empty | error (+ countdown on rate limit) ---------- */
  function skeleton(rows = 4, h = 18) { return `<div class="sk-rows" style="display:flex;flex-direction:column;gap:14px;padding:8px 0">${Array.from({ length: rows }, (_, i) => `<span class="sk" style="height:${h}px;width:${92 - (i % 3) * 14}%"></span>`).join('')}</div>`; }
  function emptyHtml(o = {}) { return `<div class="state"><span class="state__icon">${I.inbox}</span><b>${esc(o.title || 'Nothing here yet')}</b>${o.text ? `<p>${o.text}</p>` : ''}${o.action || ''}</div>`; }
  function errorHtml(err) {
    const rl = err && (err.status === 429 || err.code === 'RATE_LIMITED');
    const t = rl ? 'Busy for a moment' : err && err.code === 'ENGINE_OFFLINE' ? 'API not connected' : 'Could not load this';
    return `<div class="state state--err"><span class="state__icon">${rl ? I.clock : I.alert}</span><b>${t}</b><p>${esc((err && err.message) || 'Something went wrong.')}</p><button class="btn btn--ghost btn--sm" type="button" data-retry${rl ? ` data-wait="${Math.ceil(err.retryAfter || 30)}" disabled` : ''}>${I.retry}<span>${rl ? 'Try again in ' + Math.ceil(err.retryAfter || 30) + ' s' : 'Try again'}</span></button></div>`;
  }
  function armRetry(el, again) {
    const b = $('[data-retry]', el); if (!b) return;
    b.addEventListener('click', again, { once: true });
    if (b.dataset.wait) {
      let left = +b.dataset.wait; const s = $('span', b);
      const t = setInterval(() => { left--; if (left <= 0) { clearInterval(t); b.disabled = false; s.textContent = 'Try again'; } else s.textContent = 'Try again in ' + left + ' s'; }, 1000);
    }
  }
  // load(el, fetcher, render, {skeleton, empty, isEmpty, quiet}) — seq-guarded so an old answer never overwrites a newer one
  function load(el, fetcher, render, o = {}) {
    if (!el) return Promise.resolve();
    const seq = (el._seq = (el._seq || 0) + 1);
    if (!o.quiet) el.innerHTML = o.skeleton != null ? o.skeleton : skeleton();
    const again = () => load(el, fetcher, render, { ...o, quiet: false });
    return Promise.resolve().then(fetcher).then((data) => {
      if (seq !== el._seq) return;
      const isEmpty = o.isEmpty ? o.isEmpty(data) : (Array.isArray(data) ? !data.length : !data);
      if (isEmpty) { el.innerHTML = emptyHtml(o.empty); return; }
      render(data, el);
    }).catch((err) => {
      if (seq !== el._seq) return;
      if (o.quiet && el.dataset.loaded) return; // background refresh failed: keep what is on screen
      el.innerHTML = errorHtml(err); armRetry(el, again);
      if (o.onError) o.onError(err);
    }).finally(() => { if (seq === el._seq) el.dataset.loaded = '1'; });
  }

  /* ---------- session (signed-in wallet) ---------- */
  const SKEY = 'bs-session';
  const session = {
    get() { try { const s = JSON.parse(localStorage.getItem(SKEY) || 'null'); if (s && s.token && (!s.exp || s.exp > Date.now())) return s; } catch (e) {} return null; },
    set(s) { try { localStorage.setItem(SKEY, JSON.stringify(s)); } catch (e) {} },
    clear() { try { localStorage.removeItem(SKEY); } catch (e) {} },
  };

  /* ---------- toast + copy ---------- */
  let toastT;
  function toast(t) {
    let el = $('#toast'); if (!el) { el = D.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); D.body.appendChild(el); }
    el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const t = D.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; D.body.appendChild(t); t.select();
      let ok = false; try { ok = D.execCommand('copy'); } catch (_) {} t.remove(); return ok;
    }
  }

  /* ---------- config polling: CA (home hero only) + official links ---------- */
  const state = { ca: '', links: { ...(CFG.links || {}) }, launchAt: CFG.launchAt || '', launchAtFrom: CFG.launchAtFrom || '' };
  // launchAt text shows only from launchAtFrom (ISO UTC) on, so the reveal needs no deploy at that moment
  const laText = () => { const f = Date.parse(state.launchAtFrom || ''); return state.launchAt && (!f || Date.now() >= f) ? state.launchAt : ''; };
  function parseCfg(txt) {
    const pick = (k) => { const m = txt.match(new RegExp('(?:^|[\\s,{])' + k + "\\s*:\\s*(['\"])([^'\"]*)\\1", 'm')); return m ? m[2].trim() : null; };
    return { ca: pick('contractAddress'), x: pick('x'), telegram: pick('telegram'), github: pick('github'), chat: pick('chat'), pons: pick('pons'), launchAt: pick('launchAt'), launchAtFrom: pick('launchAtFrom') };
  }
  function linkFor(kind) {
    const l = state.links || {};
    if (kind === 'pons') return l.pons || (state.ca ? ponsUrl(state.ca) : '');
    return l[kind] || '';
  }
  function applyLinks() {
    $$('[data-link]').forEach((a) => {
      const url = linkFor(a.dataset.link);
      if (url && url !== 'off') { a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.removeAttribute('data-soon'); a.hidden = false; }
      else { a.href = '#'; a.removeAttribute('target'); a.dataset.soon = '1'; a.hidden = true; }   // an empty link in config.js is not shown at all
    });
  }
  function applyCA(ca) {
    const test = Q.get('ca');
    if (test && ADDR.test(test)) ca = test; // preview only (?ca=), never stored
    ca = ADDR.test(ca || '') ? ca : '';
    const changed = ca !== state.ca; state.ca = ca;
    $$('[data-ca]').forEach((box) => {
      const la = laText();
      if (!changed && box.dataset.ready && box.dataset.la === la) return; box.dataset.ready = '1'; box.dataset.la = la;
      $('.ca-soon', box).hidden = !!ca; $('.ca-live', box).hidden = !ca;
      const soon = $('.ca-soon-t', box); if (soon) soon.textContent = !ca && la ? la : 'ca · soon';
      if (ca) $('.ca-addr', box).textContent = ca;
    });
    $$('[data-has-ca]').forEach((el) => { el.hidden = !ca; });
    $$('[data-no-ca]').forEach((el) => { el.hidden = !!ca; });
    applyLinks();
    if (changed) D.dispatchEvent(new CustomEvent('hd:ca', { detail: ca }));
  }
  async function pollCfg() {
    try {
      const r = await fetch('/config.js?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const c = parseCfg(await r.text());
      ['x', 'telegram', 'chat', 'pons', 'github'].forEach((k) => { if (c[k] !== null) state.links[k] = c[k]; });
      if (c.launchAt !== null) state.launchAt = c.launchAt;
      if (c.launchAtFrom !== null) state.launchAtFrom = c.launchAtFrom;
      applyCA(c.ca || '');
    } catch (e) { /* offline: keep what we have */ }
  }
  function wireCA() {
    applyCA(CFG.contractAddress || '');
    // first check right away (the browser may hold an older config.js); then every 15 s, or every 3 s inside the launch window
    // (CFG.caWatchFrom … +90 min) while the CA is still empty, so a fresh CA shows within seconds of the deploy
    const fastWin = () => { const f = Date.parse(CFG.caWatchFrom || ''); const n = Date.now(); return !!f && n >= f && n < f + 90 * 60000 && !/^0x[0-9a-fA-F]{40}$/.test(state.ca || ''); };
    const loop = async () => { await pollCfg(); setTimeout(loop, fastWin() ? 3000 : 15000); };
    loop();
    D.addEventListener('visibilitychange', () => { if (D.visibilityState === 'visible') pollCfg(); });
    D.addEventListener('click', async (e) => {
      const btn = e.target.closest('.ca-copy'); if (!btn || !state.ca) return;
      const ok = await copy(state.ca);
      const s = $('span', btn); btn.classList.toggle('ok', ok); if (s) s.textContent = ok ? 'copied' : 'copy failed';
      clearTimeout(btn._t); btn._t = setTimeout(() => { btn.classList.remove('ok'); if (s) s.textContent = 'copy'; }, 1600);
    });
  }

  /* ---------- coming soon dialog ---------- */
  function wireSoon() {
    const names = { x: 'Our X account', telegram: 'Our Telegram channel', chat: 'Our Telegram chat', pons: 'Buying on Pons', github: 'Our public source code' };
    let dlg = null;
    const close = () => { if (dlg) dlg.hidden = true; };
    D.addEventListener('click', (e) => {
      const a = e.target.closest('[data-link]');
      if (a && a.dataset.soon) {
        e.preventDefault();
        pollCfg().then(() => {  // the link may have gone live since this page last checked
          const url = linkFor(a.dataset.link);
          if (url && url !== 'off') { window.open(url, '_blank', 'noopener'); return; }
          showSoon(a);
        });
      }
    });
    function showSoon(a) {
      {
        if (!dlg) {
          dlg = D.createElement('div'); dlg.className = 'modal'; dlg.hidden = true; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-labelledby', 'soon-t');
          dlg.innerHTML = `<div class="modal__box" style="text-align:center"><button class="modal__x" type="button" data-close aria-label="Close">${I.x}</button><img class="soon-mark" src="/assets/img/mark.svg?v=cdc00548b8" alt="" style="margin:0 auto 14px"><h2 id="soon-t">soon</h2><p id="soon-s" style="margin-top:8px"></p><button class="btn btn--ink" type="button" data-close style="margin-top:20px">Got it</button></div>`;
          D.body.appendChild(dlg);
          dlg.addEventListener('click', (ev) => { if (ev.target === dlg || ev.target.closest('[data-close]')) close(); });
        }
        $('#soon-s', dlg).textContent = (names[a.dataset.link] || 'This link') + ' goes live soon. This page updates by itself when it does.';
        dlg.hidden = false; $('[data-close]', dlg).focus();
      }
    }
    D.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); $$('.modal:not([hidden])').forEach((m) => { if (m.dataset.esc !== 'no') m.hidden = true; }); } });
  }

  /* ---------- nav: current page (white box), phone menu, the wallet item (connect → short address + logout) ---------- */
  function wireNav() {
    const path = location.pathname.replace(/\.html$/, '').replace(/\/$/, '') || '/';
    $$('.k-nav__list a, .k-menu a, .nav__links a, .side__nav a').forEach((a) => {
      const raw = a.getAttribute('href') || '';
      if (a.hasAttribute('data-link') || raw.includes('#')) return;
      const h = raw.split('?')[0].replace(/\/$/, '') || '/';
      if (h === path || (h === '/docs' && path.startsWith('/docs'))) a.setAttribute('aria-current', 'page');
    });
    const nav = $('.nav');
    if (nav) { const on = () => nav.classList.toggle('is-scrolled', scrollY > 8); on(); addEventListener('scroll', on, { passive: true }); }
    // menu dialog: every button that controls it follows its state; Escape closes it and gives focus back to the menu button
    const setMenu = (target, open, focus) => {
      target.hidden = !open; D.documentElement.style.overflow = open ? 'hidden' : '';
      const btns = $$('.menu-btn').filter((x) => x.getAttribute('aria-controls') === target.id);
      btns.forEach((x) => { x.setAttribute('aria-expanded', String(open)); x.textContent = open ? 'close' : 'menu'; });
      if (focus && btns[0]) btns[0].focus();
    };
    $$('.menu-btn').forEach((b) => {
      const target = $('#' + b.getAttribute('aria-controls')); if (!target) return;
      b.addEventListener('click', () => setMenu(target, target.hidden, false));
      if (target.dataset.wired) return; target.dataset.wired = '1';
      target.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(target, false, false); });
      D.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !target.hidden) setMenu(target, false, true); });
    });
    navWallet();
    $$('[data-who]').forEach((el) => {
      const s = session.get();
      if (s && s.address) el.innerHTML = `<a class="who" href="/app" style="text-decoration:none"><span><b class="mono">${esc(fmt.short(s.address))}</b><small class="ok">verified · ${esc(String(s.tier || 'free').toLowerCase())}</small></span></a>`;
    });
  }
  // The nav's wallet item on every page but /app (there app.js paints it from the live wallet): the address the app remembered
  // (localStorage slatehood:wallet, written by wallet.js) shows as a short address + logout. Logout here forgets it and ends the session.
  const WKEY = 'slatehood:wallet';
  const savedWallet = () => { try { const w = JSON.parse(localStorage.getItem(WKEY) || 'null'); return w && /^0x[0-9a-f]{40}$/i.test(w.addr || '') ? w : null; } catch (e) { return null; } };
  function forgetWallet() { try { localStorage.removeItem(WKEY); } catch (e) { /* storage blocked */ } }
  function navWallet() {
    if (window.BW) return;
    const w = savedWallet();
    $$('[data-connect]').forEach((a) => { a.hidden = !!w; });
    $$('[data-acct]').forEach((el) => { el.hidden = !w; });
    if (w) {
      $$('[data-short]').forEach((el) => { el.textContent = fmt.short(w.addr); });
      $$('[data-wicon]').forEach((im) => { if (w.wallet && /^(data:image\/|\/assets\/wallets\/)/.test(w.wallet.icon || '')) im.src = w.wallet.icon; });
    }
    if (navWallet.wired) return; navWallet.wired = true;
    D.addEventListener('click', (e) => {
      if (window.BW || !e.target.closest('[data-logout]')) return;
      e.preventDefault();
      const s = session.get();
      if (s && s.token) fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + s.token }, body: '{}' }).catch(() => {});
      forgetWallet(); session.clear(); navWallet(); toast('logged out. this browser forgot your wallet.');
    });
    addEventListener('storage', (e) => { if (e.key === WKEY || e.key === 'bs-session') navWallet(); });
  }

  /* ---------- motion: words, reveals, counters, magnetic buttons, smooth scroll ---------- */
  const G = () => (!REDUCE && window.gsap ? window.gsap : null);
  function splitWords(root) {
    const walk = (node) => {
      [...node.childNodes].forEach((c) => {
        if (c.nodeType === 3) {
          const parts = c.textContent.split(/(\s+)/); const frag = D.createDocumentFragment();
          parts.forEach((p) => { if (!p) return; if (/^\s+$/.test(p)) frag.appendChild(D.createTextNode(p)); else { const s = D.createElement('span'); s.className = 'w'; s.textContent = p; frag.appendChild(s); } });
          c.replaceWith(frag);
        } else if (c.nodeType === 1 && !c.classList.contains('w')) walk(c);
      });
    };
    walk(root);
  }
  function reveals(scope = D) {
    const g = G();
    const words = $$('.words:not([data-split])', scope);
    words.forEach((el) => { el.dataset.split = '1'; if (g) splitWords(el); });
    const items = $$('[data-reveal]:not([data-rv])', scope);
    items.forEach((el) => { el.dataset.rv = '1'; });
    const sweeps = $$('.sweep:not([data-sw])', scope);
    sweeps.forEach((el) => { el.dataset.sw = '1'; });
    if (!g || !window.ScrollTrigger) return;
    words.forEach((el) => {
      const ws = $$('.w', el);
      g.set(ws, { yPercent: 60, opacity: 0, rotate: 2 });
      window.ScrollTrigger.create({ trigger: el, start: 'top 88%', once: true, onEnter: () => g.to(ws, { yPercent: 0, opacity: 1, rotate: 0, duration: .9, ease: 'expo.out', stagger: .045 }) });
    });
    // section titles: a band of candle light sweeps across and uncovers the words behind it
    sweeps.forEach((el) => {
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      const band = D.createElement('span'); band.className = 'sweep__band'; band.setAttribute('aria-hidden', 'true'); el.appendChild(band);
      el.classList.add('is-sweeping'); el.style.setProperty('--clip', '100%');
      g.set(el, { y: 18 });
      const o = { k: 0 };
      window.ScrollTrigger.create({ trigger: el, start: 'top 86%', once: true, onEnter: () => {
        g.to(el, { y: 0, duration: 1.3, ease: 'expo.out' });
        g.to(o, { k: 1, duration: 1.35, ease: 'power2.inOut', onUpdate: () => {
          const k = o.k, edge = k * 118 - 9;   // % of the width
          el.style.setProperty('--clip', Math.max(0, 100 - edge) + '%');
          band.style.transform = `translate3d(${((edge - 14) * 5).toFixed(1)}%, 0, 0)`; band.style.opacity = String(Math.sin(Math.PI * Math.min(1, k * 1.05)));
        }, onComplete: () => { el.classList.remove('is-sweeping'); band.parentNode && band.parentNode.removeChild(band); el.style.removeProperty('--clip'); } });
      } });
    });
    if (!items.length) return;
    g.set(items, { y: 28, opacity: 0 });
    window.ScrollTrigger.batch(items, { start: 'top 90%', once: true, onEnter: (b) => g.to(b, { y: 0, opacity: 1, duration: .9, ease: 'expo.out', stagger: .07, overwrite: 'auto', clearProps: 'y,opacity' }) });
  }
  // odometer: digits roll to the new value (live tickers)
  function odo(el, value) {
    const v = n(value); if (v == null) { el.textContent = '–'; return; }
    const txt = Math.round(v).toLocaleString('en-US');
    if (el.dataset.v === txt) return;
    const first = !el.dataset.v; el.dataset.v = txt; el.setAttribute('aria-label', txt);
    if (REDUCE) { el.textContent = txt; return; }
    const cols = [...txt].map((ch) => /\d/.test(ch) ? `<span class="odo__d" data-d="${ch}"><span>${'0123456789'.split('').map((d) => `<i>${d}</i>`).join('')}</span></span>` : `<span class="odo__s">${ch}</span>`).join('');
    el.innerHTML = `<span class="odo" aria-hidden="true">${cols}</span>`;
    const set = () => $$('.odo__d', el).forEach((d) => { $('span', d).style.transform = `translateY(-${+d.dataset.d * 10}%)`; });
    if (first) requestAnimationFrame(() => requestAnimationFrame(set)); else set();
  }
  // counters roll when they first scroll into view; later values (live refresh) roll from the current digits
  const cio = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { cio.unobserve(e.target); e.target._seen = true; if (e.target.dataset.count !== '') odo(e.target, e.target.dataset.count); } }), { rootMargin: '0px 0px -8% 0px' }) : null;
  function counters(scope = D) {
    $$('[data-count]:not([data-cw])', scope).forEach((el) => { el.dataset.cw = '1'; if (cio) cio.observe(el); else el._seen = true; });
  }
  function setCount(el, v) { if (!el) return; el.dataset.count = v == null ? '' : v; if (el._seen && v != null) odo(el, v); }
  // magnetic buttons: they lean toward a nearby cursor (the label leans a little more), and spring back
  const mags = [];
  let magRaf = 0, mx = -1e4, my = -1e4;
  function magnetic(scope = D) {
    if (!FINE || REDUCE) return;
    $$('.btn--magnetic:not([data-mg])', scope).forEach((b) => {
      b.dataset.mg = '1';
      if (!b.querySelector('.mg')) { const sp = D.createElement('span'); sp.className = 'mg'; sp.style.cssText = 'display:inline-flex;align-items:center;gap:inherit;pointer-events:none'; while (b.firstChild) sp.appendChild(b.firstChild); b.appendChild(sp); }
      mags.push({ b, inner: b.querySelector('.mg'), x: 0, y: 0 });
    });
    if (mags.length && !magnetic.on) {
      magnetic.on = true;
      addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; if (!magRaf) magRaf = requestAnimationFrame(magFrame); }, { passive: true });
    }
  }
  function magFrame() {
    magRaf = 0;
    mags.forEach((m) => {
      const r = m.b.getBoundingClientRect(); if (!r.width) return;
      const cx = r.left + r.width / 2 - m.x, cy = r.top + r.height / 2 - m.y, dx = mx - cx, dy = my - cy, reach = Math.max(r.width, r.height) * 0.5 + 60;
      const d = Math.hypot(dx, dy), k = d < reach ? Math.pow(1 - d / reach, 0.7) : 0;
      const x = dx * 0.32 * k, y = dy * 0.38 * k;
      if (Math.abs(x - m.x) < 0.05 && Math.abs(y - m.y) < 0.05) return;
      m.x = x; m.y = y;
      m.b.style.transform = k ? `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)` : '';
      if (m.inner) m.inner.style.transform = k ? `translate3d(${(x * 0.35).toFixed(1)}px, ${(y * 0.35).toFixed(1)}px, 0)` : '';
    });
  }
  let lenis = null;
  function smooth() {
    if (REDUCE || !window.Lenis || !D.body.hasAttribute('data-smooth')) return;
    lenis = new window.Lenis({ duration: 1.1, smoothWheel: true, wheelMultiplier: .95 });
    window.lenis = lenis;
    const g = window.gsap;
    if (g && window.ScrollTrigger) { lenis.on('scroll', window.ScrollTrigger.update); g.ticker.add((t) => lenis.raf(t * 1000)); g.ticker.lagSmoothing(0); }
    else { const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); }; requestAnimationFrame(raf); }
    D.addEventListener('click', (e) => {
      const a = e.target.closest('a[href^="#"], a[href^="/#"]'); if (!a || a.dataset.link || a.hasAttribute('data-hs-to')) return;   // the home page jumps its own [data-hs-to] links
      const h = a.getAttribute('href'); if (h.startsWith('/#') && location.pathname !== '/' && location.pathname !== '/index.html') return;
      const id = h.slice(h.indexOf('#')); if (id.length < 2) return;
      // land clear of the fixed header: the same offset a native jump uses (html scroll-padding-top + the target's scroll-margin-top)
      const px = (v) => parseFloat(v) || 0;
      const t = $(id); if (t) { e.preventDefault(); lenis.scrollTo(t, { offset: -(px(getComputedStyle(D.documentElement).scrollPaddingTop) + px(getComputedStyle(t).scrollMarginTop)) }); history.replaceState(null, '', id); }
    });
  }

  /* ---------- the night desk (home-night.js): one fixed lantern-lit layer behind every page with body[data-sky="full"|"calm"] ----------
     Loaded as a module after first paint; window.HD.sky is its handle (burst, setDim, setLantern …), 'hd:sky' fires when it is up.
     The CSS layer (.sky: lantern glow, chart grid, a few still embers) shows before it loads, without JS and on reduced motion. */
  let skyH = null;
  function nightSky() {
    const mode = D.body.dataset.sky; if (!mode) return;
    if (!$('.sky')) { const el = D.createElement('div'); el.className = 'sky' + (mode === 'calm' ? ' sky--calm' : ''); el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<div class="sky__grid"></div><div class="sky__still"></div>'; D.body.prepend(el); }
    if (Q.get('sky') === '0') return;
    const go = () => import('./home-night.js').then((m) => {
      skyH = m.startSky({ mode, quality: quality() === 'high' ? 'high' : 'low' });
      window.HD.sky = skyH; D.dispatchEvent(new CustomEvent('hd:sky', { detail: skyH }));
    }).catch(() => { /* the CSS sky stays */ });
    if (D.readyState === 'complete') requestAnimationFrame(go); else addEventListener('load', () => requestAnimationFrame(go), { once: true });
  }
  // a puff of sparks where an ember button or the CA copy is pressed
  function goldClicks() {
    D.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('.btn--gold, .btn--ember, .ca-copy'); if (!b || !skyH) return;
      skyH.burst(e.clientX, e.clientY, 16);
    });
  }

  /* ---------- cursor: a small blue dot in a cream ring (slate.css .s-cur). Fine pointers only, off on touch and reduced motion.
     The ring grows over links and buttons and hides over text fields, where the native caret comes back. ---------- */
  function cursor() {
    if (REDUCE || !matchMedia('(hover: hover) and (pointer: fine)').matches || $('.s-cur')) return;
    const el = D.createElement('div'); el.className = 's-cur is-off'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<i></i><b></b>';
    D.body.append(el); D.documentElement.classList.add('has-cur');
    const dot = el.firstChild, ring = el.lastChild;
    let x = -99, y = -99, rx = -99, ry = -99, raf = 0;
    const step = () => {
      rx += (x - rx) * .22; ry += (y - ry) * .22;
      dot.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      ring.style.transform = `translate(${rx}px, ${ry}px) translate(-50%, -50%)`;
      raf = Math.abs(x - rx) + Math.abs(y - ry) > .3 ? requestAnimationFrame(step) : 0;
    };
    D.addEventListener('pointermove', (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') { el.classList.add('is-off'); return; }
      if (rx < -90) { rx = e.clientX; ry = e.clientY; }
      x = e.clientX; y = e.clientY;
      const t = e.target instanceof Element ? e.target : null;
      el.classList.toggle('is-off', !!(t && t.closest('input, textarea, select, [contenteditable="true"]')));
      el.classList.toggle('is-link', !!(t && t.closest('a[href], button:not([disabled]), [role="button"], summary, label, .tkt')));
      if (!raf) raf = requestAnimationFrame(step);
    }, { passive: true });
    D.documentElement.addEventListener('pointerleave', () => el.classList.add('is-off'));
    addEventListener('blur', () => el.classList.add('is-off'));
  }

  /* ---------- 3D: quality tier + lazy mount (modules by the 3D agent) ---------- */
  let qCache = null;
  function quality() {
    if (qCache) return qCache;
    const q = Q.get('q'); if (q === 'high' || q === 'low' || q === 'off') return (qCache = q);
    let tier = 'high';
    try {
      const c = D.createElement('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return (qCache = 'off');
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const r = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      if (/intel|mali|adreno|swiftshader|llvmpipe|powervr|apple gpu/i.test(r)) tier = 'low';
      const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    } catch (e) { return (qCache = 'off'); }
    if ((navigator.deviceMemory && navigator.deviceMemory <= 4) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)) tier = 'low';
    return (qCache = tier);
  }
  // 3D modules (3D agent): mount(el, {quality}) → handle {mode, setData, setScroll, pause, resume, destroy}.
  // The module picks its own tier ('auto'); ?q=high|low|off wins. q=off / no WebGL → its still image; our HTML/SVG placeholder stays until that image loads.
  function mount3d(el, url, extra, onReady) {
    if (!el) return;
    D.documentElement.dataset.q = quality();
    const go = () => import(url).then((m) => (m && m.mount ? m.mount(el, Object.assign({ quality: Q.get('q') || 'auto', reduced: REDUCE }, extra || {})) : null)).then((h) => {
      if (!h) return;
      el._h = h;
      const ready = () => { el.classList.add('is-3d'); if (onReady) onReady(h); };
      if (h.mode === 'still') {
        const img = $('.hd3d-still img', el);
        if (!img) return;
        if (img.complete && img.naturalWidth) ready();
        else { img.addEventListener('load', ready, { once: true }); img.addEventListener('error', () => { const pic = img.closest('picture'); if (pic) pic.remove(); }, { once: true }); }
      } else ready();
    }).catch(() => { /* module missing or WebGL failed: the placeholder stays */ });
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '400px 0px' });
    io.observe(el);
  }

  /* ---------- small charts (inline SVG) ---------- */
  function sparkPath(vals, w, h, pad = 2) {
    const v = (vals || []).map(Number).filter((x) => Number.isFinite(x)); if (v.length < 2) return '';
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
    return v.map((y, i) => `${i ? 'L' : 'M'}${(i / (v.length - 1) * w).toFixed(1)},${(pad + (1 - (y - lo) / span) * (h - pad * 2)).toFixed(1)}`).join('');
  }
  function spark(vals, o = {}) {
    const w = o.w || 120, h = o.h || 36, d = sparkPath(vals, w, h);
    if (!d) return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="M0,${h / 2}H${w}" stroke="currentColor" stroke-opacity=".25" stroke-dasharray="3 4" fill="none"/></svg>`;
    const last = vals[vals.length - 1], first = vals[0];
    const col = o.color || (last > first ? 'var(--spark-up, #3EE08F)' : last < first ? 'var(--spark-down, #FF5A4E)' : 'currentColor');
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="${col}" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
  }

  /* ---------- line chart (dark desk surface; pass series colours, e.g. #3EE08F agent, #A3A08A hold (dashed)) ----------
     series: [{name, short, color, dash, points:[{t, v}]}]; x is time when every point has t, else the index. */
  function lineChart(el, series, o = {}) {
    if (!el) return;
    series = series.filter((s) => s.points && s.points.length);
    const H = o.height || 240, PADL = 8, PADR = 78, PADT = 14, PADB = 26;
    const all = series.flatMap((s) => s.points.map((p) => +p.v)).filter(Number.isFinite);
    if (!all.length) { el.innerHTML = emptyHtml({ title: o.emptyTitle || 'No curve yet', text: o.emptyText || 'The curve appears after the first closed trade.' }); return; }
    if (o.ref != null) all.push(o.ref);
    let lo = Math.min(...all), hi = Math.max(...all); if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const padv = (hi - lo) * .08; lo -= padv; hi += padv;
    const timeMode = series.every((s) => s.points.every((p) => fmt.ts(p.t) != null));
    const T = (p, i) => (timeMode ? fmt.ts(p.t) : i);
    const xs = series.flatMap((s) => s.points.map(T));
    let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x1 - x0 < 1e-9) x1 = x0 + 1;
    const fv = o.fmtV || ((v) => v.toFixed(1));
    const draw = () => {
      const W = Math.max(260, el.clientWidth || 600), iw = W - PADL - PADR, ih = H - PADT - PADB;
      const X = (x) => PADL + (x - x0) / (x1 - x0) * iw, Y = (v) => PADT + (1 - (v - lo) / (hi - lo)) * ih;
      const grid = [0, .5, 1].map((f) => { const v = lo + (hi - lo) * (1 - f), y = PADT + f * ih; return `<line x1="${PADL}" x2="${W - PADR + 6}" y1="${y}" y2="${y}" stroke="rgba(248, 243, 198, .08)"/><text x="${W - PADR + 10}" y="${y + 4}" font-size="11" fill="rgba(248, 243, 198, .55)">${esc(fv(v))}</text>`; }).join('');
      const ref = o.ref != null ? `<line x1="${PADL}" x2="${W - PADR + 6}" y1="${Y(o.ref)}" y2="${Y(o.ref)}" stroke="rgba(248, 243, 198, .35)" stroke-dasharray="2 4"/>` : '';
      const xl = [x0, (x0 + x1) / 2, x1].map((x, k) => `<text x="${X(x)}" y="${H - 6}" font-size="11" fill="rgba(248, 243, 198, .55)" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}">${esc(timeMode ? fmt.day(x) : '#' + Math.round(x + 1))}</text>`).join('');
      const gid = 'lg' + Math.random().toString(36).slice(2, 7);
      const paths = series.map((s, si) => {
        const pts = s.points.map((p, i) => [X(T(p, i)), Y(+p.v)]);
        const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
        const base = Y(o.ref != null ? Math.max(lo, Math.min(hi, o.ref)) : lo);
        const area = si === 0 && o.area !== false && pts.length > 1 ? `<path d="${d}L${pts[pts.length - 1][0].toFixed(1)},${base}L${pts[0][0].toFixed(1)},${base}Z" fill="url(#${gid})"/>` : '';
        const last = pts[pts.length - 1];
        const lab = `<text x="${last[0] + 6}" y="${last[1] + (si ? 13 : -7)}" font-size="11.5" font-weight="600" fill="#F8F3C6">${esc(s.short || s.name)}</text>`;
        return area + `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>` + (pts.length === 1 ? `<circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${s.color}"/>` : '') + lab;
      }).join('');
      el.innerHTML = `<div class="lc"><svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(o.label || 'Chart')}"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${series[0].color}" stop-opacity=".2"/><stop offset="1" stop-color="${series[0].color}" stop-opacity="0"/></linearGradient></defs>${grid}${ref}${xl}${paths}<line class="lc__x" x1="0" x2="0" y1="${PADT}" y2="${PADT + ih}" stroke="rgba(248, 243, 198, .4)" visibility="hidden"/>${series.map((s) => `<circle class="lc__d" r="4.5" fill="${s.color}" stroke="#071010" stroke-width="2" visibility="hidden"/>`).join('')}<rect x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg><div class="lc__tip" hidden></div></div>`;
      const svg = $('svg', el), tip = $('.lc__tip', el), xline = $('.lc__x', el), dots = $$('.lc__d', el);
      const move = (e) => {
        const r = svg.getBoundingClientRect(); const px = (e.clientX - r.left) * (W / r.width);
        const xv = x0 + Math.max(0, Math.min(1, (px - PADL) / iw)) * (x1 - x0);
        let shownT = null;
        const rows = series.map((s, si) => {
          // last point at or before the cursor (a step curve: P&L only changes on a sell)
          let k = -1; s.points.forEach((p, i) => { if (T(p, i) <= xv) k = i; });
          if (k < 0) { dots[si].setAttribute('visibility', 'hidden'); return ''; }
          const p = s.points[k]; if (shownT == null || T(p, k) > shownT) shownT = T(p, k);
          dots[si].setAttribute('cx', X(T(p, k))); dots[si].setAttribute('cy', Y(+p.v)); dots[si].setAttribute('visibility', 'visible');
          return `<div><i style="background:${s.color}"></i>${esc(s.name)}<b>${esc(fv(+p.v))}</b></div>`;
        }).join('');
        if (!rows) { tip.hidden = true; return; }
        xline.setAttribute('x1', px); xline.setAttribute('x2', px); xline.setAttribute('visibility', 'visible');
        tip.innerHTML = `<small>${esc(timeMode ? fmt.time(xv) : '')}</small>${rows}`; tip.hidden = false;
        const left = px / W * r.width; tip.style.left = Math.min(r.width - 180, Math.max(0, left + 12)) + 'px';
      };
      svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
      svg.addEventListener('pointerleave', () => { tip.hidden = true; xline.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); });
    };
    draw();
    if (el._ro) el._ro.disconnect();
    let w = el.clientWidth; el._ro = new ResizeObserver(() => { if (Math.abs(el.clientWidth - w) > 8) { w = el.clientWidth; draw(); } }); el._ro.observe(el);
  }
  // single-series bars (cream surface), hover tooltip per bar
  function barChart(el, rows, o = {}) {
    if (!el) return;
    const H = o.height || 180, max = Math.max(1, ...rows.map((r) => r.v));
    el.innerHTML = `<div class="bc" style="height:${H}px">${rows.map((r) => `<div class="bc__col" tabindex="0" data-tip="${esc(r.label)}: ${esc(fmt.int(r.v))} ${esc(o.unit || '')}"><span class="bc__bar" style="height:${Math.max(r.v ? 3 : 0, r.v / max * 100)}%"></span></div>`).join('')}</div><div class="bc__x"><span>${esc(rows[0] ? rows[0].label : '')}</span><span>${esc(rows.length ? rows[rows.length - 1].label : '')}</span></div><div class="lc__tip" hidden></div>`;
    const tip = $('.lc__tip', el);
    $$('.bc__col', el).forEach((c) => {
      const show = () => { tip.textContent = c.dataset.tip; tip.hidden = false; tip.style.left = Math.min(el.clientWidth - 160, c.offsetLeft) + 'px'; tip.style.top = '0px'; };
      c.addEventListener('pointerenter', show); c.addEventListener('focus', show);
      c.addEventListener('pointerleave', () => { tip.hidden = true; }); c.addEventListener('blur', () => { tip.hidden = true; });
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    if (window.gsap && window.ScrollTrigger) window.gsap.registerPlugin(window.ScrollTrigger);
    wireNav(); wireSoon(); wireCA(); smooth(); reveals(); counters(); magnetic(); nightSky(); goldClicks(); cursor();
    $$('[data-year]').forEach((el) => { el.textContent = new Date().getUTCFullYear(); });
  }
  window.HD = window.BS = { fixtures, linkFor, pollCfg, lineChart, barChart, $, $$, esc, sleep, fmt, I, api, ApiError, load, skeleton, emptyHtml, errorHtml, armRetry, session, toast, copy, reveals, counters, magnetic, odo, setCount, mount3d, quality, spark, sparkPath, scoreHtml, scoreTone, verdictText, actHtml, avatar, artUrl, tx, addrUrl, tokenUrl, ponsUrl, EXP, CFG, Q, REDUCE, state, isExample: () => example, markExample };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
})();
