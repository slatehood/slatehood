/* SLATEHOOD app — shared helpers for /app and /verify (window.BX): icons, number formats (all times UTC), storage that never throws,
   toast + copy, modals, load/empty/error states, the /api client (Bearer session) and token/market logos. */
(() => {
  'use strict';
  const D = document, CFG = window.SLATEHOOD || {};
  const $ = (s, r = D) => r.querySelector(s);
  const $$ = (s, r = D) => [...r.querySelectorAll(s)];
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ADDR = /^0x[0-9a-fA-F]{40}$/;
  const EXP = (CFG.explorer || 'https://robinhoodchain.blockscout.com').replace(/\/$/, '');
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- icons (stroke = currentColor) ---------- */
  const sv = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    agent: sv('<path d="M12 2.8c2.6 0 4.2 2.4 4.2 5.4 0 3.3-1.6 6-2.6 8.4l3.6 4.6c-2 .5-3.9-.4-5.2-1.8-1.3 1.4-3.2 2.3-5.2 1.8l3.6-4.6c-1-2.4-2.6-5.1-2.6-8.4 0-3 1.6-5.4 4.2-5.4z"/><path d="M8.2 9.4c-2.3.3-3.6 1.8-3.9 3.4 1.7-.6 3-1.2 4.3-1.9M15.8 9.4c2.3.3 3.6 1.8 3.9 3.4-1.7-.6-3-1.2-4.3-1.9"/><path d="M10 5.6c1.2-.8 2.8-.8 4 0"/>'),
    desk: sv('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/><path d="M4 10l6-6 6 8 4-4"/>'),
    board: sv('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'),
    chat: sv('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/>'),
    studio: sv('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
    swap: sv('<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>'),
    user: sv('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    bot: sv('<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V4M9 13h.01M15 13h.01M9.5 16.5h5"/><circle cx="12" cy="3.5" r="1"/>'),
    shield: sv('<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>'),
    chain: sv('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L11.5 6.8"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>'),
    candle: sv('<path d="M7 3v3M7 15v6M17 3v5M17 17v4"/><rect x="5" y="6" width="4" height="9" rx="1"/><rect x="15" y="8" width="4" height="9" rx="1"/>'),
    flame: sv('<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.4 1.3-3.8 2.5-5 .2 1.8 1 2.8 2.3 3.2C11 9 11.5 6 12 3z"/>'),
    copy: sv('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>'),
    check: sv('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 2.4),
    x: sv('<path d="M6 6l12 12M18 6L6 18"/>'),
    ext: sv('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    plus: sv('<path d="M12 5v14M5 12h14"/>'),
    minus: sv('<path d="M5 12h14"/>'),
    refresh: sv('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>'),
    lock: sv('<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'),
    alert: sv('<path d="M12 8v5M12 16.5v.5"/><path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'),
    info: sv('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
    clock: sv('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    retry: sv('<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>'),
    inbox: sv('<path d="M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 13h5l1 3h6l1-3h5"/>'),
    logout: sv('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/>'),
    down: sv('<path d="M6 9l6 6 6-6"/>'),
    back: sv('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
    arrowDown: sv('<path d="M12 5v14M6 13l6 6 6-6"/>'),
    arrow: sv('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    send: sv('<path d="M5 12h12M12 5l7 7-7 7"/>', 2.2),
    play: sv('<path d="M7 4l13 8-13 8z"/>'),
    stop: sv('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
    vol: sv('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
    mute: sv('<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
    spark: sv('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'),
    flask: sv('<path d="M9 3h6M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7 15h10"/>'),
    rocket: sv('<path d="M5 15c-1.5 1.3-2 4-2 6 2 0 4.7-.5 6-2M9 13l2 2"/><path d="M14 4c3-1 6-1 6-1s0 3-1 6l-6 6-4-4z"/><circle cx="15.5" cy="8.5" r="1.5"/>'),
    book: sv('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>'),
    wallet: sv('<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2M7 6l9-3 1 3"/>'),
    pulse: sv('<path d="M3 12h4l2-6 4 12 2-6h6"/>'),
    trophy: sv('<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'),
    search: sv('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'),
    sliders: sv('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
    trash: sv('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
    dice: sv('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M8 8h.01M16 16h.01M12 12h.01M16 8h.01M8 16h.01"/>', 2.6),
    hold: sv('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
  };

  /* ---------- numbers / units ---------- */
  const short = (a, n = 4) => (a ? a.slice(0, 2 + n) + '…' + a.slice(-n) : '');
  function units(raw, dec) { // bigint|string → decimal string (exact)
    let b; try { b = BigInt(raw || 0); } catch (e) { return '0'; }
    const neg = b < 0n; if (neg) b = -b;
    const s = b.toString().padStart(dec + 1, '0');
    const i = dec ? s.slice(0, -dec) : s, f = dec ? s.slice(-dec).replace(/0+$/, '') : '';
    return (neg ? '-' : '') + i + (f ? '.' + f : '');
  }
  function toUnits(str, dec) { // "1.5" → bigint, null if not a number
    str = String(str == null ? '' : str).trim().replace(/,/g, '');
    if (!/^\d*\.?\d*$/.test(str) || str === '' || str === '.') return null;
    const [i, f = ''] = str.split('.');
    if (f.length > dec && /[1-9]/.test(f.slice(dec))) return null;
    try { return BigInt((i || '0') + (f + '0'.repeat(dec)).slice(0, dec)); } catch (e) { return null; }
  }
  const fin = (v) => v != null && v !== '' && Number.isFinite(Number(v));
  const num = (v, max = 6) => {
    if (!fin(v)) return '–';
    v = Number(v); const a = Math.abs(v);
    if (a === 0) return '0';
    if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
    if (a >= 1000) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (a >= 1) return v.toLocaleString('en-US', { maximumFractionDigits: 4 });
    if (a < 1e-8) return '<0.00000001';
    return v.toLocaleString('en-US', { maximumSignificantDigits: 4, maximumFractionDigits: max + 4 });
  };
  const usd = (v, d) => {
    if (!fin(v)) return '–';
    v = Number(v); const a = Math.abs(v);
    if (d == null) d = a >= 1000 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4;
    if (a > 0 && a < 0.0001) return '<$0.0001';
    if (a >= 1e6) return (v < 0 ? '-' : '') + '$' + (a / 1e6).toFixed(2) + 'M';
    return (v < 0 ? '-' : '') + '$' + a.toLocaleString('en-US', { minimumFractionDigits: Math.min(2, d), maximumFractionDigits: d });
  };
  // price with sensible decimals (Lighter prices: BTC 90,000 · XRP 2.1 · HYPE 30)
  const price = (v) => { if (!fin(v)) return '–'; v = Number(v); const a = Math.abs(v); const d = a >= 1000 ? 2 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6; return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  // percent: value already in percent units (12.3 → "+12.3%")
  const pct = (v, d = 1, sign = true) => { if (!fin(v)) return '–'; v = Number(v); const s = Math.abs(v) < 0.05 && d <= 1 ? (0).toFixed(d) : Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : d); return (sign ? (v > 0.0499 ? '+' : v < -0.0499 ? '−' : '') : v < 0 ? '−' : '') + s + '%'; };
  const pp = (v, d = 1) => { if (!fin(v)) return '–'; v = Number(v); return (v > 0.0499 ? '+' : v < -0.0499 ? '−' : '') + Math.abs(v).toFixed(d) + ' pt'; };
  const tone = (v) => (!fin(v) ? 'flat' : Number(v) > 0.0499 ? 'up' : Number(v) < -0.0499 ? 'down' : 'flat');
  const pad = (n) => String(n).padStart(2, '0');
  const ms = (t) => (typeof t === 'number' && t < 2e10 ? t * 1000 : typeof t === 'string' && /^\d+$/.test(t) ? (Number(t) < 2e10 ? Number(t) * 1000 : Number(t)) : t);
  const utc = (t) => { const d = new Date(ms(t)); if (isNaN(d)) return '–'; return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`; };
  const day = (t) => { const d = new Date(ms(t)); if (isNaN(d)) return '–'; return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${d.getUTCDate()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  const hm = (t) => { const d = new Date(ms(t)); if (isNaN(d)) return '–'; return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`; };
  const ago = (t) => { const s = Math.max(1, Math.round((Date.now() - ms(t)) / 1000)); if (s < 60) return s + ' s ago'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' d ago'; };
  const until = (t) => { const s = Math.round((ms(t) - Date.now()) / 1000); if (s <= 0) return 'now'; if (s < 60) return 'in ' + s + ' s'; const m = Math.floor(s / 60), r = s % 60; return m < 60 ? `in ${m}:${pad(r)}` : `in ${Math.floor(m / 60)} h ${m % 60} min`; };
  const dur = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} h ${m} min` : m ? `${m} min` : `${s} s`; };
  const hours = (h) => { h = Number(h); if (!fin(h)) return '–'; return h >= 48 && h % 24 === 0 ? h / 24 + ' days' : h + ' h'; };
  const txUrl = (h) => `${EXP}/tx/${h}`;
  const addrUrl = (a) => `${EXP}/address/${a}`;
  const tokenUrl = (a) => `${EXP}/token/${a}`;

  /* ---------- storage that never throws ---------- */
  const store = {
    get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
    sget(k, d = null) { try { const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };

  /* ---------- toast + copy ---------- */
  let tt;
  function toast(t, kind) {
    let el = $('#bx-toast'); if (!el) { el = D.createElement('div'); el.id = 'bx-toast'; el.className = 'bx-toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); D.body.appendChild(el); }
    el.textContent = t; el.dataset.kind = kind || ''; el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 3400);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const t = D.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; D.body.appendChild(t); t.select();
      let ok = false; try { ok = D.execCommand('copy'); } catch (_) {} t.remove(); return ok;
    }
  }
  D.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const ok = await copy(b.dataset.copy);
    toast(ok ? (b.dataset.copyMsg || 'Copied') : 'Copy failed: select and copy it by hand');
    b.classList.add('is-copied'); setTimeout(() => b.classList.remove('is-copied'), 1200);
  });

  /* ---------- modals (Escape + focus return; bottom sheet on phones) ---------- */
  const stack = [];
  function modal(id, html, o = {}) {
    let m = D.getElementById(id);
    if (!m) {
      m = D.createElement('div'); m.id = id; m.className = 'bx-modal'; m.hidden = true; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
      D.body.appendChild(m);
      m.addEventListener('mousedown', (e) => { m._downOnBack = e.target === m; });
      m.addEventListener('click', (e) => { if ((e.target === m && m._downOnBack && !m.dataset.sticky) || e.target.closest('[data-close]')) close(m); });
    }
    m.dataset.sticky = o.sticky ? '1' : '';
    m.innerHTML = `<div class="bx-modal__box ${o.wide ? 'is-wide' : ''}">${o.noX ? '' : `<button class="bx-modal__x" type="button" data-close aria-label="Close">${I.x}</button>`}${html}</div>`;
    m._onClose = o.onClose || null;
    if (m.hidden) { m._ret = D.activeElement; m.hidden = false; stack.push(m); D.documentElement.classList.add('bx-lock'); }
    const f = $(o.focus || '[autofocus], .bx-modal__box button:not(.bx-modal__x), input', m); if (f) setTimeout(() => f.focus({ preventScroll: true }), 40);
    return m;
  }
  function close(m) {
    if (typeof m === 'string') m = D.getElementById(m);
    if (!m || m.hidden) return;
    m.hidden = true; const i = stack.indexOf(m); if (i >= 0) stack.splice(i, 1);
    if (!stack.length) D.documentElement.classList.remove('bx-lock');
    const cb = m._onClose; m._onClose = null; if (cb) cb();
    if (m._ret && m._ret.focus) try { m._ret.focus({ preventScroll: true }); } catch (e) {}
  }
  D.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) { const m = stack[stack.length - 1]; if (!m.dataset.sticky) close(m); } });
  function confirmBox({ title, text, ok = 'Continue', cancel = 'Cancel', danger = false, html = '' }) {
    return new Promise((res) => {
      let done = false;
      const m = modal('bx-confirm', `<h2>${esc(title)}</h2>${text ? `<p class="bx-modal__p">${text}</p>` : ''}${html}<div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-no>${esc(cancel)}</button><button class="bx-btn ${danger ? 'bx-btn--danger' : 'bx-btn--ember'}" type="button" data-yes>${esc(ok)}</button></div>`,
        { onClose: () => { if (!done) res(false); }, focus: '[data-no]' });
      $('[data-yes]', m).onclick = () => { done = true; close(m); res(true); };
      $('[data-no]', m).onclick = () => { done = true; close(m); res(false); };
    });
  }

  /* ---------- states ---------- */
  const skeleton = (rows = 3, h = 18) => `<div class="bx-sk" aria-hidden="true">${Array.from({ length: rows }, (_, i) => `<span style="height:${h}px;width:${94 - (i % 3) * 16}%"></span>`).join('')}</div>`;
  const empty = (o = {}) => `<div class="bx-state"><span class="bx-state__ic">${o.icon || (o.agent ? I.agent : I.inbox)}</span><b>${esc(o.title || 'Nothing here yet')}</b>${o.text ? `<p>${o.text}</p>` : ''}${o.action || ''}</div>`;
  function errorBox(err, again) {
    const rl = err && (err.status === 429 || err.code === 'rate_limited' || err.code === 'RATE' || err.code === 'RATE_LIMITED');
    const wait = Math.ceil((err && err.retryAfter) || (rl ? 30 : 0));
    const id = 'r' + Math.random().toString(36).slice(2, 8);
    const html = `<div class="bx-state bx-state--err" id="${id}"><span class="bx-state__ic">${rl ? I.clock : I.alert}</span><b>${rl ? 'Busy for a moment' : 'Could not load this'}</b><p>${esc((err && err.message) || 'Something went wrong.')}</p>${again ? `<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-retry ${wait ? 'disabled' : ''}>${I.retry}<span>${wait ? 'Try again in ' + wait + ' s' : 'Try again'}</span></button>` : ''}</div>`;
    if (again) setTimeout(() => {
      const box = D.getElementById(id); if (!box) return; const b = $('[data-retry]', box); if (!b) return;
      b.addEventListener('click', again, { once: true });
      if (wait) { let left = wait; const s = $('span', b); const t = setInterval(() => { left--; if (!D.body.contains(b)) return clearInterval(t); if (left <= 0) { clearInterval(t); b.disabled = false; s.textContent = 'Try again'; } else s.textContent = 'Try again in ' + left + ' s'; }, 1000); }
    }, 0);
    return html;
  }
  const errText = (e) => {
    const m = (e && (e.shortMessage || e.message || e.reason)) || String(e || 'Something went wrong');
    if (e && (e.code === 4001 || e.code === 'ACTION_REJECTED' || /user (rejected|denied)|rejected the request|denied (transaction|message)|cancel/i.test(m))) return 'You cancelled in your wallet. Nothing was signed or sent.';
    if (e && e.code === -32002) return 'Your wallet already has a request open. Open the wallet and finish or close it.';
    if (/insufficient funds/i.test(m)) return 'Not enough ETH to pay for gas and the amount.';
    return m.length > 240 ? m.slice(0, 240) + '…' : m;
  };

  /* ---------- API (/api, Bearer session) ---------- */
  class ApiError extends Error { constructor(status, code, message, retryAfter, extra) { super(message); this.status = status; this.code = code; this.retryAfter = retryAfter; this.extra = extra || {}; } }
  const SKEY = 'slatehood:session';
  const session = {
    get() { const s = store.get(SKEY); return s && s.token && (!s.exp || s.exp > Date.now()) ? s : null; },
    set(s) { store.set(SKEY, s); },
    clear() { store.del(SKEY); },
  };
  async function api(path, o = {}) {
    const method = (o.method || 'GET').toUpperCase(), headers = { accept: 'application/json' };
    if (o.body !== undefined) headers['content-type'] = 'application/json';
    const s = session.get(); if (s && o.auth !== false) headers.authorization = 'Bearer ' + s.token;
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), o.timeout || 25000);
    if (o.signal) o.signal.addEventListener('abort', () => ctl.abort());
    let r;
    try { r = await fetch('/api' + path, { method, headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined, signal: ctl.signal, cache: 'no-store' }); }
    catch (e) { clearTimeout(to); if (o.signal && o.signal.aborted) throw e; throw new ApiError(0, 'NETWORK', e && e.name === 'AbortError' ? 'The Slatehood server took too long to answer.' : 'Could not reach the Slatehood server. Check your connection.'); }
    clearTimeout(to);
    if (o.raw) { if (!r.ok) throw new ApiError(r.status, 'HTTP_' + r.status, 'The Slatehood server answered with an error (' + r.status + ').', Number(r.headers.get('retry-after')) || 0); return r; }
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok || (j && j.ok === false && j.error)) {
      const er = (j && (typeof j.error === 'object' ? j.error : { message: j.error, code: j.code })) || {};
      if (r.status === 401 && s) { session.clear(); D.dispatchEvent(new Event('bx:session')); }
      const ra = Number(er.retryAfter || r.headers.get('retry-after') || 0) || (r.status === 429 ? 30 : 0);
      const msg = er.message || (r.status === 404 ? 'The Slatehood engine has no answer for this yet.' : r.status >= 500 ? 'The Slatehood engine is not answering right now (' + r.status + ').' : 'The Slatehood server answered with an error (' + r.status + ').');
      throw new ApiError(r.status, er.code || 'HTTP_' + r.status, msg, ra, er);
    }
    if (r.headers.get('x-slatehood-example') === '1' && j && typeof j === 'object') j.__example = true;
    return j;
  }

  /* ---------- token logos (stock tokens + markets) ---------- */
  const STOCKS = (window.BS_STOCKS || []).map((s) => ({ ...s, a: s.a.toLowerCase() }));
  const BY_ADDR = new Map(STOCKS.map((s) => [s.a, s]));
  const BY_SYM = new Map(STOCKS.map((s) => [s.s, s]));
  const NATIVE = '0x0000000000000000000000000000000000000000';
  const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
  const ETH_T = { s: 'ETH', n: 'Ether', a: NATIVE, d: 18, native: true };
  const USDG_T = { s: 'USDG', n: 'Global Dollar', a: USDG, d: 6 };
  const TOKENS = [ETH_T, USDG_T, ...STOCKS];
  const tokenBy = (a) => { a = String(a || '').toLowerCase(); return a === NATIVE ? ETH_T : a === USDG ? USDG_T : BY_ADDR.get(a) || null; };
  const logo = (t, cls = '') => {
    if (!t) return `<span class="bx-tl ${cls}"><i>?</i></span>`;
    if (t.native) return `<span class="bx-tl bx-tl--eth ${cls}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2l6 10-6 3.6L6 12z" fill="currentColor" opacity=".9"/><path d="M12 16.8l6-3.6-6 8.8-6-8.8z" fill="currentColor" opacity=".6"/></svg></span>`;
    if (t.a === USDG) return `<span class="bx-tl bx-tl--usd ${cls}" aria-hidden="true"><b>$</b></span>`;
    return `<span class="bx-tl ${cls}"><img src="${esc(t.i)}" alt="" loading="lazy" decoding="async" data-ph="${esc(t.s.slice(0, 3))}"></span>`;
  };
  // Lighter perp markets: crypto get a coloured monogram, stocks the stock-token logo
  // real coin logos (assets/coins, from CoinGecko's public images) for the 8 crypto perps; monogram if one is missing
  const CRYPTO = ['BTC', 'ETH', 'SOL', 'HYPE', 'ZEC', 'XRP', 'LIT', 'NEAR'];
  const mkt = (sym, cls = '') => {
    sym = String(sym || '').toUpperCase();
    const st = BY_SYM.get(sym), src = st ? st.i : CRYPTO.includes(sym) ? '/assets/coins/' + sym + '.png?v=1' : null;
    if (src) return `<span class="bx-tl bx-mk ${cls}" title="${esc(sym)}"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" data-ph="${esc(sym.slice(0, 3))}"></span>`;
    return `<span class="bx-tl bx-mk ${cls}" title="${esc(sym)}"><i>${esc(sym.slice(0, 3))}</i></span>`;
  };
  const isCrypto = (sym) => CRYPTO.includes(String(sym || '').toUpperCase());
  D.addEventListener('error', (e) => { const im = e.target; if (!im || im.tagName !== 'IMG') return; if (im.hasAttribute('data-ph')) { const s = D.createElement('i'); s.textContent = im.getAttribute('data-ph'); im.replaceWith(s); } else if (im.hasAttribute('data-mascot')) { const b = im.closest('[data-agentpic]'); if (b) b.classList.add('is-none'); im.remove(); } }, true);

  /* ---------- tiny event bus ---------- */
  const bus = new EventTarget();
  const on = (t, f) => bus.addEventListener(t, (e) => f(e.detail));
  const emit = (t, d) => bus.dispatchEvent(new CustomEvent(t, { detail: d }));

  // count a number up (respects reduced motion)
  function countTo(el, to, fmt, ms = 700) {
    if (!el) return; to = Number(to);
    const from = Number(el.dataset.v || 0); el.dataset.v = to;
    if (REDUCE || !Number.isFinite(from) || !Number.isFinite(to) || from === to) { el.textContent = fmt(to); return; }
    const t0 = performance.now();
    const f = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(from + (to - from) * e); if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }

  window.BX = { $, $$, esc, sleep, ADDR, EXP, REDUCE, CFG, I, short, units, toUnits, fin, num, usd, price, pct, pp, tone, utc, day, hm, ago, until, dur, hours, ms, txUrl, addrUrl, tokenUrl,
    store, toast, copy, modal, close, confirmBox, skeleton, empty, errorBox, errText, ApiError, api, session,
    STOCKS, BY_ADDR, BY_SYM, NATIVE, USDG, ETH_T, USDG_T, TOKENS, tokenBy, logo, mkt, isCrypto, CRYPTO, on, emit, countTo };
})();
