/* SLATEHOOD app — Launch X-ray (#xray[/<ca>]): paste a token contract and the agent reads its launch straight from Robinhood Chain
   (window.XRAY, lib/xray.js): a live terminal scan log, then the report: key numbers, a first-minutes buy timeline, holders now,
   the addresses that matter (all with explorer links), the same facts in plain words, Share and "Sign with my agent".
   Read-only: no wallet needed, nothing is signed except the optional agent receipt. */
(() => {
  'use strict';
  const X = window.BX, APP = window.BAPP = window.BAPP || { views: {} }, { $, $$, esc, I } = X;
  const XR = () => window.XRAY;
  const RECENT = 'slatehood:xray:recent', SVGNS = 'http://www.w3.org/2000/svg';
  const RANGES = [[60, '1 min'], [600, '10 min'], [3600, '1 h']];
  const cs = (a) => (a && window.BC && window.BC.checksum ? (() => { try { return window.BC.checksum(a); } catch (e) { return a; } })() : a || '');
  const ic = {
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
    sign: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16M6 16l9.5-9.5a2.1 2.1 0 0 1 3 3L9 19H6z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    deeper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v13M6 11l6 6 6-6M5 20h14"/></svg>',
  };
  let el = null, ctl = null, cur = null, running = null, ro = null, tick = null, t0 = 0;
  let range = X.store.get('slatehood:xray:range', 600);

  const F = () => XR().fmt;
  const tk = (v) => F().tokens(v), pc = (v) => F().pct(v), du = (s) => F().dur(s), cm = (n) => F().commas(n);
  const plus = (s) => '+' + du(s);
  const aLink = (a, label) => a ? `<a class="mono" href="${X.addrUrl(a)}" target="_blank" rel="noopener noreferrer" title="${esc(cs(a))}">${esc(label || X.short(cs(a)))}</a>` : '–';
  const txLink = (h, label) => h ? `<a class="mono" href="${X.txUrl(h)}" target="_blank" rel="noopener noreferrer">${esc(label || X.short(h, 6))}</a>` : '–';
  const copyBtn = (a) => `<button class="xr-ib" type="button" data-copy="${esc(cs(a))}" aria-label="Copy address">${I.copy}</button>`;
  const extBtn = (url, what) => `<a class="xr-ib" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="Open ${esc(what)} in the explorer">${I.ext}</a>`;

  /* ---------- recents ---------- */
  const recents = () => (X.store.get(RECENT, []) || []).filter((r) => r && X.ADDR.test(r.ca)).slice(0, 6);
  function remember(r) { const list = recents().filter((x) => x.ca !== r.ca); list.unshift({ ca: r.ca, sym: r.token.symbol, at: Date.now() }); X.store.set(RECENT, list.slice(0, 6)); }

  /* ---------- shell ---------- */
  function build() {
    el.innerHTML = `<div class="xr">
      <header class="xr-hero">
        <div class="xr-hero__t">
          <span class="xr-kick"><i></i>Launch X-ray · Robinhood Chain</span>
          <h1 class="xr-h1">X-ray any token launch.</h1>
          <p class="xr-lead">Paste a token contract. Your agent reads its first hour straight from the chain: who took tokens in the first seconds, what the creator bought, when a pool appeared and who holds it now. Read-only, no wallet needed.</p>
        </div>
        <form class="xr-form" data-form novalidate>
          <label class="xr-field"><span class="xr-field__p">CA</span><input data-ca placeholder="0x… token contract on Robinhood Chain" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Token contract address"><button class="xr-field__paste" type="button" data-paste>Paste</button></label>
          <button class="bx-btn bx-btn--ember xr-go" type="submit">${ic.scan}<span>X-ray</span></button>
        </form>
        <p class="xr-ferr" data-ferr role="alert" hidden></p>
        <div class="xr-chips" data-chips></div>
      </header>
      <section class="xr-panel xr-term" data-term hidden aria-label="Scan log">
        <div class="xr-term__bar"><span class="xr-pulse" data-pulse></span><b data-tt>Scanning</b><span class="xr-term__ca mono" data-tca></span><span class="xr-term__sp"></span><span class="xr-term__time mono" data-tel>00:00.0</span><button class="xr-btn-s" type="button" data-stop>${I.stop}<span>Stop</span></button></div>
        <div class="xr-prog" aria-hidden="true"><i data-pbar></i></div>
        <div class="xr-strip" data-strip aria-hidden="true"></div>
        <p class="xr-sr" role="status" data-status></p>
        <ol class="xr-log mono" data-log></ol>
      </section>
      <div class="xr-out" data-out></div>
    </div>`;
    const inp = $('[data-ca]', el);
    $('[data-form]', el).addEventListener('submit', (e) => { e.preventDefault(); submit(inp.value); });
    inp.addEventListener('input', () => { $('[data-ferr]', el).hidden = true; inp.closest('.xr-field').classList.remove('is-bad'); });
    inp.addEventListener('paste', () => setTimeout(() => { const v = inp.value.trim(); if (XR().isAddress(v)) submit(v); }, 0));
    $('[data-paste]', el).addEventListener('click', async () => {
      try { const t = (await navigator.clipboard.readText()).trim(); inp.value = t; if (XR().isAddress(t)) submit(t); else inp.focus(); }
      catch (e) { inp.focus(); X.toast('Your browser blocked reading the clipboard. Paste with Ctrl/Cmd + V.'); }
    });
    $('[data-stop]', el).addEventListener('click', () => { if (ctl) ctl.abort(); });
    el.addEventListener('click', onClick);
    paintChips();
    el.dataset.built = '1';
  }
  function paintChips() {
    const ex = XR().EXAMPLE, rs = recents().filter((r) => r.ca !== ex.ca);
    $('[data-chips]', el).innerHTML = `<button class="xr-chip is-ex" type="button" data-go="${ex.ca}"><b>Example</b>$${esc(ex.symbol)}</button>` +
      (rs.length ? `<span class="xr-chips__l">Recent</span>` + rs.map((r) => `<button class="xr-chip" type="button" data-go="${esc(r.ca)}">$${esc(String(r.sym).slice(0, 14))}<i class="mono">${esc(X.short(r.ca, 3))}</i></button>`).join('') : '');
  }
  function submit(v) {
    v = String(v || '').trim();
    if (!XR().isAddress(v)) {
      const e = $('[data-ferr]', el); e.hidden = false;
      e.textContent = v ? 'That is not a contract address. It should be 0x followed by 40 letters and numbers.' : 'Paste a token contract address first.';
      $('[data-ca]', el).closest('.xr-field').classList.add('is-bad'); $('[data-ca]', el).focus(); return;
    }
    const ca = v.toLowerCase();
    if (parseArg() === ca) start(ca, { fresh: !!(cur && cur.ca === ca) });
    else APP.go ? APP.go('xray', ca) : (location.hash = '#xray/' + ca);
  }
  const parseArg = () => { const m = decodeURIComponent(location.hash).match(/^#\/?xray\/(0x[0-9a-fA-F]{40})/); return m ? m[1].toLowerCase() : null; };

  /* ---------- actions ---------- */
  async function onClick(e) {
    const go = e.target.closest('[data-go]'); if (go) { e.preventDefault(); $('[data-ca]', el).value = go.dataset.go; submit(go.dataset.go); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act, r = cur && cur.report;
    if (act === 'retry') start(b.dataset.ca || (cur && cur.ca), { fresh: true });
    else if (act === 'rescan' && r) start(r.ca, { fresh: true, blocks: r.blocksAsked });
    else if (act === 'deeper' && r) start(r.ca, { blocks: (r.blocksAsked || XR().DEF_BLOCKS) + XR().DEF_BLOCKS });
    else if (act === 'share' && r) share(r);
    else if (act === 'sign' && r) sign(r, b);
    else if (act === 'watch') watch(b.dataset.addr, b.dataset.label, b.dataset.kind);
    else if (act === 'range') { range = Number(b.dataset.r) || 600; X.store.set('slatehood:xray:range', range); $$('[data-act="range"]', el).forEach((x) => x.classList.toggle('is-on', Number(x.dataset.r) === range)); drawTimeline(); }
    else if (act === 'log') { const t = $('[data-term]', el); t.classList.toggle('is-folded'); b.setAttribute('aria-expanded', String(!t.classList.contains('is-folded'))); }
  }
  async function share(r) {
    const url = location.origin + '/app#xray/' + r.ca;
    const text = `X-ray of $${r.token.symbol} on Robinhood Chain: ${pc(r.first2s.pct)} of supply left the curve in the first 2 s.`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'X-ray · $' + r.token.symbol, text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    const ok = await X.copy(url); X.toast(ok ? 'Link copied: ' + url.replace(/^https?:\/\//, '') : 'Copy failed. The link is ' + url);
  }
  const b64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  async function sign(r, btn) {
    const S = window.AGENT; if (!S || typeof S.receipt !== 'function') return;
    btn.disabled = true;
    try {
      const rc = await S.receipt('xray', { ca: r.ca, symbol: r.token.symbol, blocks: [r.scan.from, r.scan.to], summary: r.summary.slice(0, 3000) });
      if (!rc) { X.toast('Unlock your agent first (Agent tab), then sign again.'); return; }
      const json = typeof rc === 'string' ? rc : JSON.stringify(rc);
      let link = null; if (typeof S.link === 'function') try { link = S.link(rc); } catch (e) {}
      link = link || (rc && (rc.verifyUrl || rc.url || rc.link)) || '/verify#r=' + b64u(json);
      const st = typeof S.state === 'function' ? (() => { try { return S.state(); } catch (e) { return null; } })() : null;
      X.modal('xr-signed', `<h2>Signed by your agent</h2><p class="bx-modal__p">${st && st.address ? `<b>${esc(st.name || 'Your agent')}</b> <span class="mono">${esc(X.short(cs(st.address)))}</span> signed` : 'Your agent signed'} this X-ray of <b>$${esc(r.token.symbol)}</b>. Anyone can check the signature on /verify.</p>
        <pre class="xr-rc mono">${esc(json.length > 1400 ? json.slice(0, 1400) + '…' : json)}</pre>
        <div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-copy="${esc(json)}" data-copy-msg="Receipt copied">${I.copy}<span>Copy receipt</span></button><a class="bx-btn bx-btn--ember" href="${esc(link)}" target="_blank" rel="noopener">${I.shield}<span>Open in /verify</span></a></div>`, { wide: true });
    } catch (e) { X.toast(X.errText(e), 'warn'); }
    finally { btn.disabled = false; }
  }
  function watch(addr, label, kind) {
    if (window.BWATCH && typeof window.BWATCH.add === 'function') {
      window.BWATCH.add(addr, label, kind).then((res) => { if (res && res.ok) X.toast(`Watching ${label || X.short(addr)}. Open Watch to see the live feed.`); else X.toast((res && res.why) || 'Could not add it to Watch.', 'warn'); });
    } else if (APP.go) APP.go('watch', addr);
  }

  /* ---------- scan ---------- */
  function setTerm(on) { const t = $('[data-term]', el); t.hidden = !on; t.classList.remove('is-folded', 'is-done', 'is-err'); }
  function logLine(line, tag, tone) {
    const ol = $('[data-log]', el); if (!ol) return;
    const li = document.createElement('li'); if (tone) li.dataset.tone = tone;
    const t = (Date.now() - t0) / 1000, tm = document.createElement('time'); tm.textContent = t.toFixed(2) + 's';
    const tg = document.createElement('span'); tg.className = 'xr-tag'; tg.textContent = tag;
    const tx = document.createElement('span'); tx.textContent = line;
    li.append(tm, tg, tx); ol.appendChild(li);
    while (ol.children.length > 220) ol.firstChild.remove();
    ol.scrollTop = ol.scrollHeight;
  }
  function strip(n) { const s = $('[data-strip]', el); s.innerHTML = Array.from({ length: n }, (_, i) => `<i data-w="${i + 1}"></i>`).join(''); s.dataset.max = '1'; }
  function stripCell(i, count, err) {
    const s = $('[data-strip]', el), c = s && s.children[i - 1]; if (!c) return;
    const mx = Math.max(Number(s.dataset.max) || 1, count || 0); s.dataset.max = mx;
    c.classList.add(err ? 'is-err' : 'is-on'); c.dataset.c = count || 0;
    [...s.children].forEach((x) => { if (x.classList.contains('is-on')) x.style.setProperty('--v', (0.18 + 0.82 * Math.sqrt((Number(x.dataset.c) || 0) / mx)).toFixed(3)); });
  }
  async function start(ca, o = {}) {
    if (!XR()) { $('[data-out]', el).innerHTML = X.errorBox(new Error('The X-ray engine did not load. Reload the page.'), () => location.reload()); return; }
    if (ctl) ctl.abort();
    const my = (ctl = new AbortController());
    $('[data-ca]', el).value = ca; $('[data-ferr]', el).hidden = true;
    const hit = !o.fresh && XR().cached(ca, o.blocks || XR().DEF_BLOCKS);
    if (hit) { setTerm(false); show(hit); return; }
    running = ca; t0 = Date.now();
    setTerm(true);
    const term = $('[data-term]', el);
    $('[data-log]', el).innerHTML = ''; $('[data-tt]', el).textContent = 'Scanning'; $('[data-tca]', el).textContent = X.short(cs(ca), 6);
    $('[data-pbar]', el).style.transform = 'scaleX(0.02)'; $('[data-stop]', el).hidden = false; $('[data-strip]', el).innerHTML = '';
    if (!cur || cur.ca !== ca) $('[data-out]', el).innerHTML = '';
    else $('[data-out]', el).classList.add('is-stale');
    clearInterval(tick); tick = setInterval(() => { const tl = $('[data-tel]', el); if (!tl) return; const s = (Date.now() - t0) / 1000; tl.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + (s % 60).toFixed(1).padStart(4, '0'); }, 200);
    let phase = '';
    const onProgress = (p) => {
      if (my !== ctl) return;
      if (p.phase === 'scan' && p.n && !$('[data-strip]', el).children.length) strip(p.n);
      if (p.phase === 'scan' && p.i) stripCell(p.i, p.count, p.tone === 'err');
      $('[data-pbar]', el).style.transform = `scaleX(${Math.max(0.02, Math.min(1, p.pct || 0)).toFixed(3)})`;
      logLine(p.line, p.phase, p.tone);
      if (p.phase !== phase) { phase = p.phase; const st = $('[data-status]', el); if (st) st.textContent = { check: 'Reading the contract', creation: 'Finding the creation block', scan: 'Reading transfers', holders: 'Reading balances now', done: 'Report ready' }[phase] || ''; }
    };
    try {
      const r = await XR().run(ca, { onProgress, signal: my.signal, fresh: !!o.fresh, blocks: o.blocks });
      if (my !== ctl) return;
      term.classList.add('is-done', 'is-folded'); $('[data-tt]', el).textContent = 'Scan complete'; $('[data-stop]', el).hidden = true;
      show(r);
    } catch (e) {
      if (my !== ctl) return;
      $('[data-stop]', el).hidden = true;
      if (e && e.code === 'ABORTED') { term.classList.add('is-err'); $('[data-tt]', el).textContent = 'Stopped'; logLine('scan stopped by you · nothing was saved', 'stop', 'warn'); $('[data-out]', el).classList.remove('is-stale'); if (!cur || cur.ca !== ca) $('[data-out]', el).innerHTML = stateCard(I.stop, 'Scan stopped', 'You stopped the scan. Run it again any time: blocks already read in this tab are reused.', `<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-act="retry" data-ca="${ca}">${I.retry}<span>Run again</span></button>`); return; }
      term.classList.add('is-err'); $('[data-tt]', el).textContent = 'Scan failed'; logLine(String((e && e.message) || e), 'error', 'err');
      paintError(ca, e);
    } finally { if (my === ctl) { running = null; clearInterval(tick); } }
  }
  const stateCard = (icon, title, text, act) => `<section class="xr-panel xr-state"><span class="xr-state__ic">${icon}</span><b>${esc(title)}</b><p>${text}</p>${act ? `<div class="xr-state__act">${act}</div>` : ''}</section>`;
  function paintError(ca, e) {
    const out = $('[data-out]', el); out.classList.remove('is-stale'); cur = null;
    const exp = `<a class="bx-btn bx-btn--quiet bx-btn--sm" href="${X.addrUrl(ca)}" target="_blank" rel="noopener noreferrer">${I.ext}<span>Open in explorer</span></a>`;
    if (e.code === 'EOA') out.innerHTML = stateCard(I.wallet, 'This is a wallet, not a token', esc(e.message), `<button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-act="watch" data-addr="${ca}" data-kind="wallet">${ic.eye}<span>Watch this wallet</span></button>${exp}`);
    else if (e.code === 'NOT_TOKEN') out.innerHTML = stateCard(I.alert, 'Not a token contract', esc(e.message), exp);
    else if (e.code === 'BAD_ADDRESS') { const f = $('[data-ferr]', el); f.hidden = false; f.textContent = e.message; out.innerHTML = ''; $('[data-term]', el).hidden = true; }
    else out.innerHTML = X.errorBox(e, () => start(ca, { fresh: true }));
  }

  /* ---------- report ---------- */
  function show(r) {
    cur = { ca: r.ca, report: r }; remember(r); paintChips();
    const out = $('[data-out]', el); out.classList.remove('is-stale');
    out.innerHTML = report(r);
    drawTimeline();
    if (ro) ro.disconnect();
    const box = $('[data-tl]', el);
    if (box && 'ResizeObserver' in window) { let w = box.clientWidth, raf = 0; ro = new ResizeObserver(() => { if (Math.abs(box.clientWidth - w) < 8) return; w = box.clientWidth; cancelAnimationFrame(raf); raf = requestAnimationFrame(drawTimeline); }); ro.observe(box); }
    XR().last = r; X.emit('xray', r); // other views (Ask) read window.XRAY.last or listen with BX.on('xray', fn)
    paintShield(r);
  }
  /* ---------- Rug Shield: what your agent would do with a buy of this launch (no receipt: nothing is bought here) ---------- */
  const shieldHead = (kind, txt) => `<div class="xr-sec-h"><h3>${I.shield}Your shield</h3><span class="sh-verdict is-${kind}">${kind === 'refuse' ? I.x : kind === 'allow' ? I.check : ''}${esc(txt)}</span></div>`;
  async function paintShield(r) {
    const SH = window.ohShield, box = el && $('[data-shield]', el); if (!SH || !box) return;
    let m = null; try { m = await SH.measure(r.ca, { report: r }); } catch (e) {}
    if (!cur || cur.ca !== r.ca || !el.contains(box)) return;
    const info = SH.rulesInfo(), R = info.rules, ev = SH.evaluate(R, m ? m.facts : {}, m ? m.why : {}), F = SH.fmt;
    const st = (id) => ev.reasons.find((x) => x.rule === id) || ev.passed.find((x) => x.rule === id) || ev.skipped.find((x) => x.rule === id);
    const rows = SH.DEFS.map((d) => {
      const rr = R[d.id], s = st(d.id), lim = F.limit(d.id, rr[d.kind]), v = m && m.facts ? m.facts[d.id] : null;
      if (!rr.on) return `<li class="is-off"><b>${esc(d.label)}</b><span>${v != null ? esc(F.value(d.id, v)) + ' · ' : ''}rule off</span><em>off</em></li>`;
      if (s && s.unverified) return `<li class="is-unk${ev.reasons.includes(s) ? ' is-bad' : ''}"><b>${esc(d.label)}</b><span>${esc(s.text.replace(/^could not verify [^:]*: /, 'could not verify: '))} · limit ${esc(lim)}</span><em>${ev.reasons.includes(s) ? 'could not verify' : 'skipped'}</em></li>`;
      const bad = ev.reasons.includes(s);
      return `<li class="${bad ? 'is-bad' : 'is-ok'}"><b>${esc(d.label)}</b><span>${esc(F.value(d.id, s ? s.value : v))} · limit ${esc(lim)}</span><em>${bad ? 'breaks your rule' : 'within'}</em></li>`;
    }).join('');
    const has = !!(window.AGENT && window.AGENT.state && window.AGENT.state().address);
    const kind = !ev.on ? 'off' : ev.ok ? 'allow' : 'refuse', label = !ev.on ? 'Shield off' : ev.ok ? 'Would allow' : 'Would refuse';
    const fails = ev.reasons.length ? ` It would refuse: ${esc(ev.reasons.map((x) => x.text).join('; '))}.` : '';
    box.innerHTML = `${shieldHead(kind, label)}
      <p class="sh-xr__lead">If your agent were asked to buy <b>$${esc(r.token.symbol)}</b> now, checked against ${info.from === 'agent' ? 'your signed shield rules' : has ? 'the default rules (save your rules to sign your own)' : 'the default rules (no agent in this browser)'}.${fails} Rug Shield refuses launches that break the rules you set; it does not judge the token.</p>
      <ul class="sh-list">${rows}</ul>
      ${m && m.notes && m.notes.length ? m.notes.map((n) => `<p class="sh-xr__note">${I.info}<span>${esc(n)}</span></p>`).join('') : ''}
      <div class="sh-xr__act"><a class="bx-btn bx-btn--quiet bx-btn--sm" href="#agent/rules">${I.sliders}<span>${has ? 'Edit shield rules' : 'Make your agent'}</span></a><a class="xr-linkbtn" href="/docs#shield">How Rug Shield reads a launch</a></div>`;
  }
  function kpi(lab, big, sub, why, hero) {
    return `<div class="xr-kpi${hero ? ' is-hero' : ''}"><small>${esc(lab)}</small><b>${big}</b><span>${sub}</span><p>${why}</p></div>`;
  }
  function report(r) {
    const sym = '$' + esc(r.token.symbol), g = r.migration, L = r.launcher, lname = L ? (L.kind === 'wallet' ? 'mint wallet' : 'launch curve') : 'launch curve';
    const canSign = !!(window.AGENT && typeof window.AGENT.receipt === 'function');
    const ago = r.cached ? `Cached · read ${X.ago(r.at)}` : `Read in ${(r.took / 1000).toFixed(1)} s`;
    const head = `<section class="xr-panel xr-head">
      <div class="xr-head__id"><span class="xr-avatar mono" aria-hidden="true">${esc(String(r.token.symbol).slice(0, 2).toUpperCase())}</span><div><h2 class="xr-h2">${esc(r.token.name)} <span>${sym}</span></h2>
        <div class="xr-head__ca"><span class="mono">${esc(X.short(cs(r.ca), 6))}</span>${copyBtn(r.ca)}${extBtn(X.tokenUrl(r.ca), 'token')}${r.creation.launchpad ? `<span class="xr-pill">${esc(r.creation.launchpad)} launch</span>` : ''}<span class="xr-pill">${esc(ago)}</span></div></div></div>
      <div class="xr-head__act">
        <button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-act="share">${ic.share}<span>Share</span></button>
        ${canSign ? `<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-act="sign">${ic.sign}<span>Sign with my agent</span></button>` : ''}
        <button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-act="watch" data-addr="${r.ca}" data-label="$${esc(r.token.symbol)}" data-kind="token">${ic.eye}<span>Watch</span></button>
      </div>
      <dl class="xr-facts">
        <div><dt>Created</dt><dd class="mono">${esc(r.creation.iso)}</dd></div>
        <div><dt>Block</dt><dd class="mono">${cm(r.creation.block)}${r.creation.tx ? ' · ' + txLink(r.creation.tx, 'tx') : ''}</dd></div>
        <div><dt>Supply</dt><dd class="mono">${tk(r.token.supply)}</dd></div>
        <div><dt>Scanned</dt><dd class="mono">${cm(r.scan.blocks)} blocks · ${du(r.scan.seconds).replace(/ /g, '\u00a0')}</dd></div>
        <div><dt>Transfers read</dt><dd class="mono">${cm(r.scan.transfers)}</dd></div>
      </dl>
      ${r.scan.partial ? `<p class="xr-warn">${I.alert}<span>${r.scan.failed.length} of ${r.scan.windows} block windows could not be read, so some counts may be low. <button class="xr-linkbtn" type="button" data-act="rescan">Scan again</button></span></p>` : ''}
      ${r.scan.reachedLatest ? `<p class="xr-note">${I.info}<span>This token is younger than the scan window: the numbers cover everything up to the latest block.</span></p>` : ''}
    </section>`;
    const a2 = r.first2s, a60 = r.first60s;
    const k1 = L ? kpi('First 2 seconds', pc(a2.pct), `${tk(a2.tokens)} tokens to ${a2.wallets} address${a2.wallets === 1 ? '' : 'es'}${a2.buyers !== a2.wallets ? ` · ${a2.buyers} after routers` : ''}`, `Share of supply that left the ${lname} within 2 s of the creation block (block timestamps, 1 s steps).`, true) : kpi('First mint', '–', 'No mint in the scanned blocks', 'Without a first mint there is no launch curve to follow.', true);
    const k2 = kpi('First minute', pc(a60.pct), `${tk(a60.tokens)} to ${a60.wallets} address${a60.wallets === 1 ? '' : 'es'} · ${a60.sells} sell${a60.sells === 1 ? '' : 's'} back`, 'Same measure over the first 60 seconds.');
    const cb = r.creatorBuy;
    const k3 = kpi('Creator’s own buy', cb ? pc(cb.pct) : '–', cb ? `${tk(cb.tokens)} in the creation block${r.creatorNow ? ' · holds ' + (r.creatorNow.pct >= 0.001 ? pc(r.creatorNow.pct) : r.creatorNow.tokens > 0 ? 'dust' : '0%') + ' now' : ''}` : 'Creator not found', 'What the wallet that sent the creation transaction took in that same block.');
    const k4 = g.found && g.firstIn ? kpi('Pool first touched', plus(g.firstIn.dt), g.before ? `${g.before.wallets} addresses had taken ${tk(g.before.tokens)} (${pc(g.before.pct)}) before it` : '', 'First transfer of this token into the pool contract (the address that later sends the most).')
      : kpi('Pool', 'None yet', `in the scanned ${du(r.scan.seconds)}`, 'No pool contract showed up: all trading went through the ' + lname + '.');
    const kpis = `<section class="xr-kpis">${k1}${k2}${k3}${k4}</section>`;
    const fh = r.firstHour;
    const mini = `<section class="xr-minis">
      <div><small>${fh.complete ? 'First hour' : 'Scanned time'}</small><b class="mono">${fh.transfers} buys · ${fh.sells} sells</b><span>${fh.wallets} addresses · net ${fh.netPct >= 0 ? pc(fh.netPct) : '−' + pc(-fh.netPct)} out of the ${lname}</span></div>
      <div><small>Liquidity move</small><b class="mono">${g.liquidity && g.liquidity.pct >= 1 ? tk(g.liquidity.tokens) + ' · ' + plus(g.liquidity.dt) : '–'}</b><span>${g.liquidity && g.liquidity.pct >= 1 ? 'largest single transfer into the pool' : 'no large move into a pool'}</span></div>
      <div><small>Top 10 holders now</small><b class="mono">${pc(r.holders.top10WalletsPct)}</b><span>curve, pool and burns left out</span></div>
      <div><small>Same-block buys</small><b class="mono">${r.sameBlock.transfers}</b><span>${r.sameBlock.transfers ? pc(r.sameBlock.pct) + ' left the ' + lname + ' in the creation block' : 'nothing else in the creation block'}</span></div>
    </section>`;
    const words = `<section class="xr-panel xr-words"><div class="xr-sec-h"><h3>${I.spark}In plain words</h3><span class="xr-sub">Built from the numbers below. No verdicts: read them and decide.</span></div>
      <ul class="xr-lines">${r.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="xr-words__act"><button class="xr-linkbtn" type="button" data-copy="${esc(r.summary)}" data-copy-msg="Summary copied">${I.copy}<span>Copy text</span></button>${canSign ? `<button class="xr-linkbtn" type="button" data-act="sign">${ic.sign}<span>Sign with my agent</span></button>` : ''}</div></section>`;
    const tl = `<section class="xr-panel xr-tlcard"><div class="xr-sec-h"><h3>${I.pulse}First minutes</h3>
        <div class="bx-seg bx-seg--sm xr-seg" role="group" aria-label="Time range">${RANGES.map(([v, l]) => `<button type="button" data-act="range" data-r="${v}" class="${v === range ? 'is-on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="xr-legend"><span><i class="k-ln"></i>Net bought, % of supply</span><span><i class="k-dot up"></i>Buy</span><span><i class="k-dot down"></i>Sell</span><span class="xr-sub">dot size = amount · from the ${lname}${g.found ? ' and the pool' : ''}</span></div>
      <div class="xr-tl" data-tl tabindex="0" role="img" aria-label="Buy timeline for the first minutes after creation. Use the left and right arrow keys to step through trades."></div>
      ${firstSeconds(r)}</section>`;
    const shield = window.ohShield ? `<section class="xr-panel sh-xr" data-shield aria-live="polite">${shieldHead('wait', 'Checking')}<p class="sh-xr__lead">Checking this launch against your Rug Shield rules…</p></section>` : '';
    return head + shield + kpis + mini + words + tl + `<div class="xr-two">${holders(r)}${addresses(r)}</div>` + numbers(r) + density(r) + how(r) +
      `<div class="xr-foot"><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-act="deeper">${ic.deeper}<span>Scan deeper (+${cm(XR().DEF_BLOCKS)} blocks)</span></button><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-act="rescan">${I.refresh}<span>Rescan</span></button><button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-act="log" aria-expanded="false">${I.book}<span>Scan log</span></button></div>`;
  }
  function firstSeconds(r) {
    const ev = r.timeline.filter((e) => e.t < 2);
    if (!ev.length) return `<p class="xr-sub xr-fs__none">No trades in the first 2 seconds.</p>`;
    const rows = ev.slice(0, 24).map((e) => `<tr><td class="mono">+${e.t} s</td><td class="mono xr-c-b">${cm(e.b)}<small> · +${e.b - r.creation.block}</small></td><td><span class="xr-side ${e.k}">${e.k === 'buy' ? 'Buy' : 'Sell'}</span></td><td>${aLink(e.a)}${e.a === r.creation.creator ? '<span class="xr-pill xr-pill--hot">creator</span>' : ''}</td><td class="mono r">${tk(e.v)}</td><td class="mono r xr-c-p">${pc(e.p)}</td><td>${txLink(e.x, 'tx')}</td></tr>`).join('');
    return `<details class="xr-fs" open><summary><b>Block by block: the first 2 seconds</b><span class="xr-sub">${ev.length} trade${ev.length === 1 ? '' : 's'} · the table view of the chart's left edge</span></summary>
      <div class="bx-tablewrap"><table class="bx-table xr-table"><thead><tr><th>Time</th><th class="xr-c-b">Block</th><th>Side</th><th>Wallet</th><th class="r">Tokens</th><th class="r xr-c-p">Supply</th><th>Tx</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${ev.length > 24 ? `<p class="xr-sub">and ${ev.length - 24} more in the same 2 seconds.</p>` : ''}</details>`;
  }
  const TAGS = { curve: 'curve', pool: 'pool', creator: 'creator', burn: 'burn', migrator: 'migrator', migration: 'from migration' };
  function holders(r) {
    const h = r.holders, top = h.top, mx = Math.max(0.0001, ...top.map((x) => x.pct));
    const infra = (t) => ['curve', 'pool', 'burn', 'migrator'].includes(t);
    const rows = top.map((x, i) => `<li class="${infra(x.tag) ? 'is-infra' : ''}" tabindex="0" title="${esc(cs(x.address))} · ${esc(tk(x.tokens))} tokens · ${esc(pc(x.pct))}">
      <span class="xr-hb__n mono">${i + 1}</span><span class="xr-hb__a">${aLink(x.address)}${x.tag ? `<span class="xr-pill${x.tag === 'creator' ? ' xr-pill--hot' : ''}">${esc(TAGS[x.tag] || x.tag)}</span>` : ''}${x.contract && !x.tag ? '<span class="xr-pill">contract</span>' : ''}</span>
      <span class="xr-hb__bar"><i style="width:${Math.max(1.5, (x.pct / mx) * 100).toFixed(1)}%"></i></span><span class="xr-hb__v mono">${pc(x.pct)}<small>${tk(x.tokens)}</small></span></li>`).join('');
    // one whole: top-10 wallets · curve/pool/migration · everyone else
    let inf = 0; top.forEach((x) => { if (infra(x.tag)) inf += x.pct; });
    const w = Math.min(100, h.top10WalletsPct), f = Math.min(100 - w, inf), rest = Math.max(0, 100 - w - f);
    const seg = h.source === 'replay' ? '' : `<div class="xr-seg1" role="img" aria-label="Supply now: top 10 holders ${pc(w)}, curve, pool and burns ${pc(f)}, everyone else ${pc(rest)}"><i class="s-w" style="flex:${w.toFixed(2)}"></i><i class="s-f" style="flex:${f.toFixed(2)}"></i><i class="s-r" style="flex:${rest.toFixed(2)}"></i></div>
      <div class="xr-legend xr-legend--sm"><span><i class="k-sq s-w"></i>Top 10 holders ${pc(w)}</span><span><i class="k-sq s-f"></i>Curve, pool, burns ${pc(f)}</span><span><i class="k-sq s-r"></i>Everyone else ${pc(rest)}</span></div>`;
    return `<section class="xr-panel xr-holders"><div class="xr-sec-h"><h3>${I.hold}Holders now</h3><span class="xr-pill">${h.source === 'blockscout' ? 'Blockscout' : h.source === 'chain' ? 'chain' : 'scan end'}</span></div>
      ${seg}
      <ol class="xr-hb">${rows || '<li class="xr-sub">No holders found.</li>'}</ol>
      <p class="xr-fine">${I.info}<span>${esc(h.note)}${h.count ? ' ' + cm(h.count) + ' holders in total.' : ''} Grey bars are the curve, the pool and burn addresses, not wallets.</span></p></section>`;
  }
  function addresses(r) {
    const g = r.migration, L = r.launcher, rows = [];
    const row = (lab, a, why, o = {}) => rows.push(`<li><div class="xr-ad__h"><small>${esc(lab)}</small>${o.pill ? `<span class="xr-pill">${esc(o.pill)}</span>` : ''}</div>
      <div class="xr-ad__a">${o.tx ? txLink(a, X.short(a, 8)) : aLink(a, X.short(cs(a), 6))}${o.tx ? '' : copyBtn(a)}${extBtn(o.tx ? X.txUrl(a) : X.addrUrl(a), lab)}${o.watch ? `<button class="xr-ib" type="button" data-act="watch" data-addr="${a}" data-label="${esc(o.watch)}" data-kind="wallet" aria-label="Watch ${esc(lab)}">${ic.eye}</button>` : ''}</div><p>${why}</p></li>`);
    row('Token contract', r.ca, `${esc(r.token.name)} · ${r.token.decimals} decimals · ${tk(r.token.supply)} supply now.`);
    if (r.creation.creator) row('Creator', r.creation.creator, `Sent the creation transaction.${r.creatorMoves && r.creatorMoves.burned > 0 ? ' Sent ' + tk(r.creatorMoves.burned) + ' to the zero address in the scanned blocks.' : ''}`, { watch: 'Creator of $' + r.token.symbol });
    if (r.creation.via) row(r.creation.launchpad ? 'Launchpad' : 'Factory', r.creation.via, 'The contract the creation transaction called.', { pill: r.creation.launchpad || '' });
    if (L) row(L.kind === 'wallet' ? 'Mint wallet' : 'Launch curve', L.address, `Received the first mint: ${tk(L.minted)} (${pc(L.pct)} of supply). Buys and sells before the pool go through it.`);
    if (g.found) row('Pool contract', g.pool, `Sent this token ${cm(g.poolSends)} times in the scan, more than any other address after the curve.${g.firstIn ? ' First received it at ' + plus(g.firstIn.dt) + '.' : ''}`);
    if (g.handoff) row('Migrator', g.handoff.to, `Took ${tk(g.handoff.tokens)} (${pc(g.handoff.pct)}) from the curve at ${plus(g.handoff.dt)} and moved liquidity to the pool.`);
    if (r.creation.tx) row('Creation transaction', r.creation.tx, `Block ${cm(r.creation.block)} · ${esc(r.creation.iso)}.`, { tx: true });
    return `<section class="xr-panel xr-addrs"><div class="xr-sec-h"><h3>${I.chain}Addresses that matter</h3></div><ul class="xr-ad">${rows.join('')}</ul></section>`;
  }
  function numbers(r) {
    const g = r.migration, rows = [], L = r.launcher, lname = L && L.kind === 'wallet' ? 'mint wallet' : 'curve';
    const add = (k, v, why) => rows.push(`<div><dt>${esc(k)}</dt><dd class="mono">${v}</dd><p>${why}</p></div>`);
    const win = (lab, a, why) => add(lab, `${pc(a.pct)} · ${tk(a.tokens)} · ${a.transfers} tx · ${a.wallets} addr`, why + (a.buyers !== a.wallets ? ` After following router hops in the same transaction: ${a.buyers} wallets.` : ''));
    if (L) {
      win('First 2 seconds', r.first2s, `Tokens out of the ${lname} with a block time under 2 s after creation.`);
      win('First 60 seconds', r.first60s, `Same, first minute. ${r.first60s.sells} sells (${tk(r.first60s.sold)}) went back.`);
      win(r.firstHour.complete ? 'First hour' : 'Scanned time', r.firstHour, `${r.firstHour.sells} sells sent ${tk(r.firstHour.sold)} back; net ${tk(r.firstHour.net)} (${pc(r.firstHour.netPct)}) left the ${lname}.${r.firstHour.complete ? '' : ' The scan is shorter than an hour.'}`);
      add('Same-block buys', `${r.sameBlock.transfers} tx · ${pc(r.sameBlock.pct)}`, `Everything that left the ${lname} inside the creation block, the creator's buy included.`);
    }
    if (r.creatorBuy) add('Creator’s buy', `${tk(r.creatorBuy.tokens)} · ${pc(r.creatorBuy.pct)}`, 'Taken by the creator wallet in the creation block.');
    if (r.creatorNow) add('Creator now', `${r.creatorNow.pct >= 0.001 ? tk(r.creatorNow.tokens) + ' · ' + pc(r.creatorNow.pct) : r.creatorNow.tokens > 0 ? 'dust' : '0'}`, `Balance read from the chain now.${r.creatorMoves ? ` In the scan it received ${tk(r.creatorMoves.received)} and sent ${tk(r.creatorMoves.sent)}${r.creatorMoves.toLauncher > 0 ? ` (${tk(r.creatorMoves.toLauncher)} back to the ${lname})` : ''}.` : ''}`);
    if (g.found && g.firstIn) {
      add('Pool first touched', `${plus(g.firstIn.dt)} · block ${cm(g.firstIn.block)}`, `First transfer into ${X.short(cs(g.pool))}: ${tk(g.firstIn.tokens)} from ${X.short(cs(g.firstIn.from))} (${txLink(g.firstIn.tx, 'tx')}).`);
      if (g.before) add('Before the pool', `${g.before.transfers} tx · ${g.before.wallets} addr · ${tk(g.before.tokens)}`, `Taken from the ${lname} before that first pool transfer (${pc(g.before.pct)} gross, ${tk(Math.max(0, g.before.net))} net of ${g.before.sells} sells).`);
      if (g.handoff) add('Curve hand-off', `${tk(g.handoff.tokens)} · ${plus(g.handoff.dt)}`, `From the ${lname} to the migrator ${X.short(cs(g.handoff.to))} (${txLink(g.handoff.tx, 'tx')}). Left out of buy counts.`);
      if (g.liquidity) add('Liquidity move', `${tk(g.liquidity.tokens)} · ${plus(g.liquidity.dt)}`, `Largest single transfer into the pool (${pc(g.liquidity.pct)}, ${txLink(g.liquidity.tx, 'tx')}).${g.liquidity.pct >= 5 ? ' Its transaction is left out of buy counts.' : ''}`);
    }
    add('Top 10 holders', `${pc(r.holders.top10WalletsPct)}${r.holders.topWallet ? ' · biggest ' + pc(r.holders.topWallet.pct) : ''}`, 'Biggest holders now, curve, pool and burn addresses left out.');
    return `<section class="xr-panel xr-nums"><div class="xr-sec-h"><h3>${I.sliders}Every number</h3><span class="xr-sub">Each one with what it measures</span></div><dl class="xr-dl">${rows.join('')}</dl></section>`;
  }
  function density(r) {
    const pw = r.scan.perWindow || []; if (pw.length < 2) return '';
    const mx = Math.max(1, ...pw.map((v) => v || 0));
    return `<section class="xr-panel xr-dens"><div class="xr-sec-h"><h3>${I.candle}Transfers per ${cm(XR().WIN)}-block window</h3><span class="xr-sub">≈ ${du(r.scan.seconds / pw.length)} each · ${cm(r.scan.transfers)} in total</span></div>
      <div class="xr-dens__b">${pw.map((v, i) => `<i class="${v == null ? 'is-err' : ''}" style="--h:${v == null ? 1 : Math.max(0.03, v / mx).toFixed(3)}" tabindex="0" title="Window ${i + 1}: blocks ${cm(r.scan.from + i * XR().WIN)}–${cm(Math.min(r.scan.to, r.scan.from + (i + 1) * XR().WIN - 1))} · ${v == null ? 'not read' : cm(v) + ' transfers'}"><b>${v == null ? '!' : v}</b></i>`).join('')}</div></section>`;
  }
  function how(r) {
    return `<details class="xr-panel xr-how"><summary><b>How this was read</b><span class="xr-sub">Sources, limits, definitions</span></summary><ul>
      <li>Everything comes from Robinhood Chain over public JSON-RPC: transfers from <span class="mono">eth_getLogs</span> in ${cm(XR().WIN)}-block windows, the creation block by searching past blocks for the contract's code, balances now with <span class="mono">balanceOf</span>${r.holders.source === 'blockscout' ? ' and the holder list from Blockscout' : ''}.</li>
      <li>Times are block timestamps, which move in 1-second steps; blocks come about every 0.1 s.</li>
      <li>"Addresses" are the unique addresses that received tokens straight from the ${r.launcher && r.launcher.kind === 'wallet' ? 'mint wallet' : 'curve'}. A router counts once; "after routers" follows same-transaction hops to the wallet that kept the tokens.</li>
      <li>The pool is the contract, other than the curve, that sent this token most often and held at least 1% of it. Pons uses one pool contract for many tokens.</li>
      <li>${esc(r.holders.note)}</li>
      <li>The report is kept in this browser for 10 minutes. Scan deeper adds ${cm(XR().DEF_BLOCKS)} blocks (≈ 1 hour) and reuses what was read.</li></ul></details>`;
  }

  /* ---------- timeline chart (SVG, no library) ---------- */
  function drawTimeline() {
    const box = el && $('[data-tl]', el), r = cur && cur.report; if (!box || !r) return;
    const W = Math.max(280, box.clientWidth), narrow = W < 560, H = narrow ? 250 : 300;
    const m = { l: narrow ? 36 : 46, r: 12, t: 44, b: 64 };
    const T = range, pw = W - m.l - m.r, ph = H - m.t - m.b;
    const ev = r.timeline.filter((e) => e.t <= T);
    // net bought (% of supply), stepping at each second
    const by = new Map(); for (const e of ev) { let s = by.get(e.t); if (!s) by.set(e.t, (s = { t: e.t, buys: 0, sells: 0, bv: 0, sv: 0, bp: 0, sp: 0, list: [] })); if (e.k === 'buy') { s.buys++; s.bv += e.v; s.bp += e.p; } else { s.sells++; s.sv += e.v; s.sp += e.p; } s.list.push(e); }
    const secs = [...by.values()].sort((a, b) => a.t - b.t);
    let net = 0; const pts = [[0, 0]]; for (const s of secs) { net += s.bp - s.sp; s.net = net; pts.push([s.t, net]); }
    const end = Math.min(T, r.scan.seconds || T); pts.push([end, net]);
    const ymax0 = Math.max(5, ...pts.map((p) => p[1])), ymin0 = Math.min(0, ...pts.map((p) => p[1]));
    const step = niceStep((ymax0 - ymin0) / 4), ymax = Math.ceil(ymax0 / step) * step, ymin = Math.floor(ymin0 / step) * step;
    const x = (t) => m.l + (Math.min(t, T) / T) * pw, y = (v) => m.t + ph - ((v - ymin) / (ymax - ymin || 1)) * ph;
    const laneY = H - m.b + 26;
    const parts = [];
    for (let v = ymin; v <= ymax + 1e-9; v += step) parts.push(`<line class="gr" x1="${m.l}" x2="${W - m.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="ax" x="${m.l - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${+v.toFixed(2)}%</text>`);
    const maxL = Math.max(3, Math.floor(pw / 62)), xt = [5, 10, 15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800].find((st) => T / st + 1 <= maxL) || T / 2;
    for (let t = 0; t <= T; t += xt) parts.push(`<text class="ax" x="${x(t).toFixed(1)}" y="${H - 8}" text-anchor="${t === 0 ? 'start' : t === T ? 'end' : 'middle'}">${t === 0 ? '0' : t < 60 ? t + ' s' : t % 60 === 0 ? t / 60 + ' min' : du(t)}</text>`);
    parts.push(`<line class="lane" x1="${m.l}" x2="${W - m.r}" y1="${laneY}" y2="${laneY}"/>`);
    // markers (staggered labels so they never overlap)
    const g = r.migration, mk = [[2, '2 s'], [60, '1 min']];
    if (g.found && g.firstIn) mk.push([g.firstIn.dt, 'Pool first touched']);
    if (g.found && g.liquidity && g.liquidity.pct >= 5) mk.push([g.liquidity.dt, 'Liquidity to pool']);
    const placed = [];
    mk.filter(([t]) => t <= T && t > 0 && (x(t) - m.l >= 12 || T === 60)).sort((a, b) => a[0] - b[0]).forEach(([t, lab]) => {
      const px = x(t), wlab = lab.length * 6.4 + 10; let row = 0;
      while (placed.some((p) => p.row === row && Math.abs(p.x - px) < (p.w + wlab) / 2 + 4) && row < 2) row++;
      placed.push({ x: px, w: wlab, row });
      const anchor = px + wlab / 2 > W - m.r ? 'end' : px - wlab / 2 < m.l ? 'start' : 'middle';
      parts.push(`<line class="mk" x1="${px.toFixed(1)}" x2="${px.toFixed(1)}" y1="${m.t - 4 - row * 13}" y2="${laneY + 14}"/><text class="mkl" x="${(anchor === 'end' ? px - 3 : anchor === 'start' ? px + 3 : px).toFixed(1)}" y="${m.t - 8 - row * 13}" text-anchor="${anchor}">${esc(lab)}</text>`);
    });
    // area + step line
    let d = '', prev = null;
    for (const [t, v] of pts) { const px = x(t).toFixed(1), py = y(v).toFixed(1); d += prev ? `H${px}V${py}` : `M${px},${py}`; prev = [px, py]; }
    parts.push(`<path class="ar" d="${d}H${x(end).toFixed(1)}V${y(Math.max(ymin, 0)).toFixed(1)}H${m.l}Z"/><path class="ln" d="${d}"/>`);
    // trade dots in the lane (buys above, sells below; biggest drawn last)
    const dots = ev.slice().sort((a, b) => a.p - b.p).map((e) => { const rr = Math.min(9, 2.6 + Math.sqrt(e.p) * 2.4); return `<circle class="dt ${e.k}" cx="${x(e.t).toFixed(1)}" cy="${(e.k === 'buy' ? laneY - rr - 1 : laneY + rr + 1).toFixed(1)}" r="${rr.toFixed(1)}"/>`; });
    parts.push(dots.join(''));
    // last value label at the line end
    parts.push(`<circle class="endd" cx="${x(end).toFixed(1)}" cy="${y(net).toFixed(1)}" r="4"/><text class="endl" x="${(x(end) - 8).toFixed(1)}" y="${(y(net) - 10).toFixed(1)}" text-anchor="end">${esc(pc(net))} net</text>`);
    parts.push(`<line class="cx" data-cx x1="0" x2="0" y1="${m.t}" y2="${laneY + 12}" visibility="hidden"/>`);
    box.innerHTML = `<svg class="xr-ch" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="${SVGNS}" aria-hidden="true">${parts.join('')}</svg><div class="xr-tip" data-tip hidden></div>` +
      (ev.length ? '' : `<p class="xr-tl__empty">No trades from the curve or the pool in this range.</p>`);
    // hover + keyboard
    const svg = $('svg', box), tip = $('[data-tip]', box), cx = $('[data-cx]', box);
    let ki = -1;
    const showAt = (s, px) => {
      if (!s) { tip.hidden = true; cx.setAttribute('visibility', 'hidden'); return; }
      cx.setAttribute('x1', px); cx.setAttribute('x2', px); cx.setAttribute('visibility', 'visible');
      tip.textContent = '';
      const h = document.createElement('b'); h.textContent = `+${du(s.t)} · net ${pc(s.net)}`; tip.appendChild(h);
      const sub = document.createElement('span'); sub.className = 'xr-tip__s'; sub.textContent = [s.buys ? `${s.buys} buy${s.buys === 1 ? '' : 's'} ${tk(s.bv)} (${pc(s.bp)})` : '', s.sells ? `${s.sells} sell${s.sells === 1 ? '' : 's'} ${tk(s.sv)}` : ''].filter(Boolean).join(' · '); tip.appendChild(sub);
      s.list.slice().sort((a, b) => b.v - a.v).slice(0, 4).forEach((e) => { const row = document.createElement('span'); row.className = 'xr-tip__r ' + e.k; row.textContent = `${e.k === 'buy' ? 'Buy ' : 'Sell'} ${tk(e.v)} · ${X.short(cs(e.a))}${e.via === 'pool' ? ' · pool' : ''}`; tip.appendChild(row); });
      if (s.list.length > 4) { const mo = document.createElement('span'); mo.className = 'xr-tip__s'; mo.textContent = `and ${s.list.length - 4} more in this second`; tip.appendChild(mo); }
      tip.hidden = false;
      const bw = box.clientWidth, tw = tip.offsetWidth, left = Math.max(4, Math.min(bw - tw - 4, px + 14 > bw - tw - 4 ? px - tw - 14 : px + 14));
      tip.style.left = left + 'px'; tip.style.top = (narrow ? 4 : 8) + 'px';
    };
    const nearest = (px) => { let best = null, bd = 1e9; for (const s of secs) { const dd = Math.abs(x(s.t) - px); if (dd < bd) { bd = dd; best = s; } } return bd <= 16 ? best : null; };
    svg.addEventListener('pointermove', (e) => { const rc = svg.getBoundingClientRect(), px = ((e.clientX - rc.left) / rc.width) * W; const s = nearest(px); ki = s ? secs.indexOf(s) : -1; showAt(s, s ? x(s.t) : px); });
    svg.addEventListener('pointerleave', () => showAt(null));
    box.onkeydown = (e) => { if (!secs.length || !/^Arrow(Left|Right)$/.test(e.key)) return; e.preventDefault(); ki = Math.max(0, Math.min(secs.length - 1, ki + (e.key === 'ArrowRight' ? 1 : -1))); showAt(secs[ki], x(secs[ki].t)); };
    box.onblur = () => showAt(null);
  }
  function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6)))), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }

  /* ---------- intro (before the first scan) ---------- */
  function intro() {
    $('[data-out]', el).innerHTML = `<section class="xr-intro">
      <div class="xr-panel"><span class="xr-intro__n mono">01</span><b>The first seconds</b><p>How much of the supply left the launch curve in the first 2 seconds and the first minute, to how many addresses, and what the creator took in the creation block.</p></div>
      <div class="xr-panel"><span class="xr-intro__n mono">02</span><b>The pool</b><p>When the token first touched a pool, how much was bought before that, and when the liquidity moved.</p></div>
      <div class="xr-panel"><span class="xr-intro__n mono">03</span><b>Holders now</b><p>The biggest holders today and the creator's share now, with every address linked to the explorer.</p></div>
    </section>`;
  }

  APP.views.xray = {
    render(root, arg) {
      el = root; if (!el.dataset.built || !$('.xr', el)) build();
      const ca = arg && XR() && XR().isAddress(arg) ? arg.toLowerCase() : null;
      if (arg && !ca) { $('[data-ca]', el).value = arg; submit(arg); return; }
      if (ca) { if (running === ca) return; if (cur && cur.ca === ca) { show(cur.report); return; } start(ca); return; }
      if (cur) show(cur.report); else intro();
    },
    leave() { if (ctl) ctl.abort(); ctl = null; running = null; clearInterval(tick); if (ro) { ro.disconnect(); ro = null; } },
  };
})();
