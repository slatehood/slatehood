/* SLATEHOOD — /verify: check an agent receipt or any personal_sign message, in this browser.
   Receipt = {v:1, agent, kind, data, at, sig}; the signed text is canonical JSON of everything but sig (keys sorted, no spaces),
   signed with EIP-191 by the agent's key. We recover the signer (lib/agent-key.js), show the content in plain words, and when the
   receipt names a transaction we read it from Robinhood Chain (public RPC) and compare who/what/how much.
   Opens /verify#r=<base64url> (or #<base64url>) straight away. Nothing pasted here is sent anywhere. Needs BX + SK. */
(() => {
  'use strict';
  const go = () => {
    const X = window.BX, SK = window.SK, root = document.querySelector('[data-verify]');
    if (!root) return;
    if (!X || !SK) { root.insertAdjacentHTML('beforeend', '<p class="bx-err">The checker did not load. Reload the page.</p>'); return; }
    const { $, $$, esc, I } = X;
    const TX = /^0x[0-9a-fA-F]{64}$/;
    const KIND = { create: 'Agent born', fund: 'Funds received', send: 'Sent from the agent', withdraw: 'Withdrawn to the owner', rules: 'Spend rules signed', xray: 'Launch X-ray signed', shield: 'Rug Shield refusal' };
    const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9';
    let seq = 0, mode = 'r', lastCode = '';

    // the skin (DESIGN-SLATE): the stage is a cobalt hero with the giant split title; the receipt goes in on the left, the verdict
    // comes out on the right under a "good take / no good" stamp; the four steps of the check sit on black under it.
    // Only markup + classes changed here; every check below is the same code.
    root.innerHTML = `<div class="kv__stage s-blue">
        <p class="s-hero__k kv__k"><span>(playback) · verify</span><span>eip-191 · checked in your browser</span></p>
        <h1 class="s-hero__t kv__t"><span>play</span><span>back</span></h1>
        <div class="kv__links" role="tablist" aria-label="What to check"><button type="button" role="tab" data-mode="r" class="k-chip is-on">agent receipt</button><button type="button" role="tab" data-mode="m" class="k-chip">signed message</button><a class="k-chip" href="#how">how the check works</a><a class="k-chip" href="/agents">public agents</a></div>
        <section class="kv__in" data-pane="r" aria-label="Receipt">
          <label class="k-vh" for="syv-r">receipt</label>
          <textarea class="kv__ta mono" id="syv-r" rows="6" spellcheck="false" autocomplete="off" placeholder="paste a receipt"></textarea>
          <div class="kv__row"><button class="tkt tkt--sm" type="button" data-go><span class="tkt__s">live</span><span class="tkt__b">verify</span><span class="tkt__s">pons</span></button><button class="k-chip" type="button" data-example>try an example</button><button class="k-chip" type="button" data-clear>clear</button></div>
          <p class="kv__fine">the receipt json, its code, or a slatehood.xyz/verify#r=… link. change any character after a check and it runs again and fails: the signature covers every character of the signed text.</p>
        </section>
        <section class="kv__in" data-pane="m" aria-label="Signed message" hidden>
          <label class="k-vh" for="syv-m">message, exactly as signed</label>
          <textarea class="kv__ta mono" id="syv-m" rows="4" spellcheck="false" autocomplete="off" placeholder="the message, exactly as signed (hex 0x… is also tried as raw bytes)"></textarea>
          <label class="k-vh" for="syv-s">signature</label><input class="kv__ip mono" id="syv-s" spellcheck="false" autocomplete="off" placeholder="signature 0x… (130 hex characters)">
          <label class="k-vh" for="syv-a">expected signer (optional)</label><input class="kv__ip mono" id="syv-a" spellcheck="false" autocomplete="off" placeholder="expected signer 0x… (optional)">
          <div class="kv__row"><button class="tkt tkt--sm" type="button" data-gom><span class="tkt__s">live</span><span class="tkt__b">verify signature</span><span class="tkt__s">pons</span></button><button class="k-chip" type="button" data-exm>try an example</button></div>
        </section>
        <div class="kv__out"><p class="kv__stamp" data-face aria-hidden="true"></p><section data-out aria-live="polite"></section></div>
        <div class="s-ratios" aria-hidden="true"><span>2.76:1</span><span>2.39:1</span><span>2:1</span><span>1.66:1</span><span>1.19:1</span><span>1.33:1</span><span>1:1</span></div>
      </div>
      <section class="kv-how" aria-labelledby="how-t">
        <div class="k-sec__h"><span class="k-sec__n">01</span><h2 class="k-sec__t" id="how-t">how the <em>check works</em></h2></div>
        <ol class="kv__how" id="how" aria-label="How the check works">
          <li><b>the receipt</b><span><code>{v, agent, kind, data, at}</code> plus <code>sig</code>. <code>agent</code> is the agent's address on Robinhood Chain.</span></li>
          <li><b>the signed text</b><span>Everything but <code>sig</code>, as canonical JSON: keys sorted, no spaces. The page shows it exactly.</span></li>
          <li><b>the signature</b><span>EIP-191 personal_sign of that text. Recovering it must give the <code>agent</code> address, or the receipt was changed.</span></li>
          <li><b>the chain</b><span>If <code>data.tx</code> names a transaction, it is read from Robinhood Chain and compared. Nothing you paste leaves this browser.</span></li>
        </ol>
      </section>`;

    const out = $('[data-out]', root), ta = $('#syv-r', root);
    const idle = () => { out.innerHTML = X.empty({ icon: I.shield, title: mode === 'r' ? 'paste a receipt to check it' : 'paste a message and its signature', text: mode === 'r' ? 'Open a receipt from your agent (slate log, the receipts list), paste one someone sent you, or try the example.' : 'Any EIP-191 personal_sign signature works: from a wallet, an agent, or a library.' }); };
    const face = (addr) => `<div class="sy-av syv-face"><canvas data-vf="${esc(addr)}" width="24" height="24" aria-hidden="true"></canvas></div>`;
    const paintFaces = () => $$('[data-vf]', out).forEach((c) => SK.drawFace(c, c.dataset.vf, { awake: true }));
    const addrLink = (a) => `<a class="mono" href="${X.addrUrl(a)}" target="_blank" rel="noopener">${esc(a)}</a>`;
    function val(k, v) {
      if (typeof v === 'string' && SK.isAddr(v)) return addrLink(SK.checksum(v));
      if (typeof v === 'string' && TX.test(v)) return `<a class="mono" href="${X.txUrl(v)}" target="_blank" rel="noopener">${esc(v)}</a>`;
      if (k === 'amount' || k === 'balance') return `<code>${esc(String(v))} ETH</code>`;
      if (Array.isArray(v) && v.every((x) => typeof x === 'string' && SK.isAddr(x))) return v.length ? v.map((x) => addrLink(SK.checksum(x))).join('<br>') : '<span class="sy-dimv">none</span>';
      if (v === '' || v == null) return '<span class="sy-dimv">none</span>';
      if (typeof v === 'object') return `<pre>${esc(JSON.stringify(v, null, 2))}</pre>`;
      if (typeof v === 'boolean') return v ? 'yes' : 'no';
      return esc(String(v));
    }
    const LABEL = { per: 'Per-action cap', daily: 'Daily cap', allowOn: 'Allow-list on', allow: 'Allowed', to: 'To', from: 'From', amount: 'Amount', tx: 'Transaction', nonce: 'Nonce', owner: 'Owner', name: 'Name', ca: 'Token', summary: 'Summary', balance: 'Balance after', seen: 'Seen by', symbol: 'Symbol', blocks: 'Blocks scanned', shield: 'Rug Shield' };

    /* ---------- Rug Shield: a refusal and the shield part of a rules receipt, in plain rows (labels from app-shield.js) ---------- */
    const SHD = () => (window.ohShield && Array.isArray(window.ohShield.DEFS) ? window.ohShield.DEFS : []);
    const shDef = (id) => SHD().find((x) => x.id === id) || { id, label: String(id), unit: '', kind: 'max' };
    function shNum(id, v) {
      if (v == null || v === '' || !Number.isFinite(Number(v))) return null;
      const F = window.ohShield && window.ohShield.fmt, u = shDef(id).unit;
      if (F && SHD().some((x) => x.id === id)) return F.value(id, Number(v));
      return esc(String(v)) + (u === '%' ? '%' : u ? ' ' + u : '');
    }
    const shLim = (id, v) => { const n = shNum(id, v); return n == null ? '–' : (shDef(id).kind === 'min' ? 'minimum ' : 'limit ') + n; };
    function shieldRows(d) {
      const out = [], done = new Set();
      const put = (k, label, html) => { done.add(k); if (html != null) out.push([label, html]); };
      put('text', 'Refused', d.text ? `<p class="sh-vtext">${esc(String(d.text))}</p>` : null);
      put('ca', 'Token', typeof d.ca === 'string' && SK.isAddr(d.ca) ? `${addrLink(SK.checksum(d.ca))} <a class="sy-dimv" href="/app#xray/${esc(d.ca)}">X-ray it</a>` : d.ca != null ? val('ca', d.ca) : null);
      put('symbol', 'Symbol', d.symbol ? esc('$' + String(d.symbol)) : null);
      if (Array.isArray(d.reasons)) put('reasons', 'Rules broken', `<ul class="sh-vlist">${d.reasons.map((x) => {
        x = x && typeof x === 'object' ? x : {}; const id = String(x.rule || '?'), m = shNum(id, x.value);
        return `<li class="is-bad"><b>${esc(shDef(id).label)}</b><span>${m == null ? 'could not be read' : 'measured ' + m} · your ${shLim(id, x.limit)}</span></li>`;
      }).join('') || '<li><span>none listed</span></li>'}</ul>`);
      const fo = (k) => { const i = SHD().findIndex((x) => x.id === k); return i < 0 ? 99 : i; };
      if (d.facts && typeof d.facts === 'object' && !Array.isArray(d.facts)) put('facts', 'Measured', `<ul class="sh-vlist">${Object.keys(d.facts).sort((a, b) => fo(a) - fo(b)).map((id) => { const m = shNum(id, d.facts[id]); return `<li${m == null ? ' class="is-off"' : ''}><b>${esc(shDef(id).label)}</b><span>${m == null ? 'not read' : m}</span></li>`; }).join('')}</ul>`);
      put('spend', 'Buy asked', d.spend ? esc(String(d.spend)) : null);
      put('source', 'Asked by', d.source ? esc({ swap: 'Swap', autopilot: 'Autopilot', watch: 'Watch', manual: 'By hand' }[d.source] || String(d.source)) : null);
      put('mode', 'Mode', d.mode ? esc(String(d.mode)) : null);
      put('unverified', 'If a fact cannot be read', d.unverified ? (d.unverified === 'allow' ? 'allow the buy' : 'refuse the buy') : null);
      put('action', 'Action', d.action ? esc(String(d.action)) + (d.verdict ? ' · ' + esc(String(d.verdict)) : '') : null); done.add('verdict');
      const rd = d.read && typeof d.read === 'object' && !Array.isArray(d.read) ? d.read : null;
      if (rd && Object.keys(rd).every((k) => ['blocks', 'holders', 'pons'].includes(k))) {
        const b = Array.isArray(rd.blocks) && rd.blocks.length === 2 && rd.blocks.every((x) => Number.isFinite(Number(x))) ? `blocks ${Number(rd.blocks[0]).toLocaleString('en-US')} to ${Number(rd.blocks[1]).toLocaleString('en-US')}` : '';
        const h = rd.holders ? 'holders from ' + ({ blockscout: 'the explorer (Blockscout)', chain: 'chain balances', replay: 'the scanned transfers' }[rd.holders] || String(rd.holders)) : '';
        put('read', 'Read from', esc([b, h, rd.pons ? 'the coin’s Pons record' : 'no Pons record'].filter(Boolean).join(' · ')));
      }
      for (const k of Object.keys(d)) if (!done.has(k)) out.push([LABEL[k] || k, val(k, d[k])]);
      return out;
    }
    function shieldRules(sh) {
      if (!sh || typeof sh !== 'object' || Array.isArray(sh)) return val('shield', sh);
      const ids = SHD().length ? SHD().map((x) => x.id) : Object.keys(sh).filter((k) => k !== 'unverified');
      const li = ids.filter((id) => sh[id] && typeof sh[id] === 'object').map((id) => {
        const r = sh[id], lim = shLim(id, r.max != null ? r.max : r.min);
        return `<li${r.on ? '' : ' class="is-off"'}><b>${esc(shDef(id).label)}</b><span>${r.on ? 'on · ' + lim : 'off'}</span></li>`;
      });
      li.push(`<li><b>Could not verify</b><span>${sh.unverified === 'allow' ? 'allow the buy' : 'refuse the buy'}</span></li>`);
      return `<ul class="sh-vlist">${li.join('')}</ul>`;
    }

    /* ---------- receipt ---------- */
    // any input, however hostile (60,000-deep nesting, huge data), ends in a verdict, never in an uncaught error
    async function check(input, o = {}) {
      try { await checkNow(input, o); }
      catch (e) { ++seq; lastCode = ''; out.innerHTML = bad('This receipt does not check out', e instanceof RangeError ? 'Its data is nested too deeply to read. A real receipt is a small JSON object.' : 'It could not be read: ' + String((e && e.message) || e).slice(0, 160)); }
    }
    async function checkNow(input, o = {}) {
      const my = ++seq;
      const v = SK.verifyReceipt(input);
      if (!v.receipt && !v.ok) { out.innerHTML = bad('Not a receipt', v.reason); return; }
      const r = v.receipt, d = v.body ? v.body.data : r && r.data;
      const head = v.ok
        ? `<div class="syv-verdict is-ok">${face(v.signer)}<div><span class="sy-lbl">${I.check} Valid signature</span><h2>Signed by agent <span class="mono">${esc(X.short(v.signer, 6))}</span></h2><p>The signer recovered from the signature is the agent this receipt names. Nothing in the signed text was changed.</p></div></div>`
        : `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>${v.code === 'WRONG_SIGNER' ? 'Signed, but not by this agent' : 'This receipt does not check out'}</h2><p>${esc(v.reason)}</p></div></div>`;
      const rows = [];
      if (r && typeof r === 'object') {
        if (r.kind) rows.push(['Kind', `${esc(KIND[r.kind] || r.kind)} <span class="sy-tag sy-tag--${esc(String(r.kind).replace(/[^a-z0-9_-]/g, ''))}">${esc(String(r.kind).toUpperCase())}</span>`]);
        if (r.at) rows.push(['Time', esc(X.utc(r.at)) + (isNaN(Date.parse(r.at)) ? '' : ` <span class="sy-dimv">· ${esc(X.ago(Date.parse(r.at)))}</span>`)]);
        if (SK.isAddr(r.agent)) rows.push(['Agent', addrLink(SK.checksum(r.agent))]);
        if (d && typeof d === 'object' && !Array.isArray(d) && r.kind === 'shield') rows.push(...shieldRows(d));
        else if (d && typeof d === 'object' && !Array.isArray(d)) for (const k of Object.keys(d)) rows.push([LABEL[k] || k, k === 'shield' && r.kind === 'rules' ? shieldRules(d[k]) : val(k, d[k])]);
        else if (d != null) rows.push(['Data', val('data', d)]);
      }
      const ex = o.example ? `<p class="syv-ex-banner"><b>Example</b><span>Signed just now in this page by a throwaway key. Real receipts come from your agent.</span></p>` : '';
      out.innerHTML = `${ex}${head}
        ${rows.length ? `<dl class="syv-dl">${rows.map(([k, x]) => `<div><dt>${esc(k)}</dt><dd>${x}</dd></div>`).join('')}</dl>` : ''}
        ${v.extra && v.extra.length ? `<p class="sy-warn">${I.alert}<span>Extra fields not covered by the signature (ignored): ${esc(v.extra.join(', '))}.</span></p>` : ''}
        <div data-txbox></div>
        ${v.text ? `<div class="syv-sec"><details><summary>Signed text (canonical JSON)</summary><pre>${esc(v.text)}</pre><div class="sy-row"><button class="bx-btn bx-btn--quiet bx-btn--xs" type="button" data-copy="${esc(v.text)}" data-copy-msg="Signed text copied">${I.copy}<span>Copy text</span></button></div></details>
          <details><summary>Signature</summary><pre>${esc(String(r.sig || ''))}</pre></details></div>
          <div class="sy-row">${v.ok ? `<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-share>${I.chain}<span>Copy link to this check</span></button>` : ''}<button class="bx-btn bx-btn--quiet bx-btn--sm" type="button" data-copy="${esc(JSON.stringify(r, null, 2))}" data-copy-msg="Receipt JSON copied">${I.copy}<span>Copy receipt</span></button></div>` : ''}`;
      paintFaces();
      lastCode = v.ok ? SK.packReceipt(r) : '';
      if (d && typeof d === 'object' && TX.test(String(d.tx || ''))) txCheck(my, r, d);
    }
    const bad = (t, why) => `<div class="syv-verdict is-bad"><span class="syv-mark">${I.x}</span><div><span class="sy-lbl">Not valid</span><h2>${esc(t)}</h2><p>${esc(why)}</p></div></div>`;

    async function txCheck(my, r, d) {
      const box = () => (my === seq ? $('[data-txbox]', out) : null);
      let b = box(); if (!b) return;
      b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span><ul class="syv-checks"><li class="wait"><i><span class="bx-spin"></span></i><span>Reading transaction ${esc(X.short(d.tx, 6))}…</span></li></ul></div>`;
      let tx, rc, blk = null;
      try {
        [tx, rc] = await Promise.all([SK.rpc('eth_getTransactionByHash', [d.tx]), SK.rpc('eth_getTransactionReceipt', [d.tx])]);
        if (rc && rc.blockNumber) blk = await SK.rpc('eth_getBlockByNumber', [rc.blockNumber, false]).catch(() => null);
      } catch (e) { b = box(); if (b) b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span>${X.errorBox({ message: 'Could not read the transaction: ' + SK.explain(e), code: e.code, retryAfter: e.retryAfter }, () => txCheck(++seq, r, d))}</div>`; return; }
      b = box(); if (!b) return;
      const li = (st, html) => `<li class="${st}"><i>${st === 'ok' ? I.check : st === 'bad' ? I.x : '…'}</i><span>${html}</span></li>`;
      const L = [];
      if (!tx) L.push(li('bad', `Not found on Robinhood Chain. It was never sent, it was dropped, or this node has not seen it yet. <a href="${X.txUrl(d.tx)}" target="_blank" rel="noopener">Open the explorer ${I.ext}</a>`));
      else {
        const when = blk && blk.timestamp ? ' · ' + X.utc(Number(SK.big(blk.timestamp))) : '';
        if (!rc) L.push(li('wait', 'Pending: sent, not in a block yet.'));
        else if (rc.status === '0x1') L.push(li('ok', `Succeeded in block <a class="mono" href="${X.EXP}/block/${Number(SK.big(rc.blockNumber))}" target="_blank" rel="noopener">${Number(SK.big(rc.blockNumber)).toLocaleString('en-US')}</a>${esc(when)}`));
        else L.push(li('bad', `Failed on-chain (reverted) in block ${Number(SK.big(rc.blockNumber)).toLocaleString('en-US')}${esc(when)}. Only gas was spent.`));
        const amt = d.amount != null ? SK.parseEth(String(d.amount)) : null, value = SK.big(tx.value);
        const eq = (a, b2) => SK.isAddr(a) && SK.isAddr(b2) && SK.sameAddr(a, b2);
        if (r.kind === 'send' || r.kind === 'withdraw') {
          L.push(li(eq(tx.from, r.agent) ? 'ok' : 'bad', eq(tx.from, r.agent) ? 'Sent by the agent itself.' : `Sent by ${esc(X.short(tx.from, 6))}, not by the agent this receipt names.`));
          if (SK.isAddr(d.to)) L.push(li(eq(tx.to, d.to) ? 'ok' : 'bad', eq(tx.to, d.to) ? 'Paid the recipient named in the receipt.' : `Paid ${esc(X.short(tx.to || '', 6))}, not the recipient in the receipt.`));
        } else if (r.kind === 'fund') {
          L.push(li(eq(tx.to, r.agent) ? 'ok' : 'bad', eq(tx.to, r.agent) ? 'Paid to the agent.' : `Paid to ${esc(X.short(tx.to || '', 6))}, not to the agent.`));
          if (SK.isAddr(d.from)) L.push(li(eq(tx.from, d.from) ? 'ok' : 'bad', eq(tx.from, d.from) ? 'Sent from the wallet named in the receipt.' : `Sent from ${esc(X.short(tx.from, 6))}, not the wallet in the receipt.`));
        }
        if (amt != null) L.push(li(value === amt ? 'ok' : 'bad', value === amt ? `Moved exactly ${esc(SK.fmtEth(value))} ETH, as the receipt says.` : `Moved ${esc(SK.fmtEth(value))} ETH; the receipt says ${esc(String(d.amount))} ETH.`));
      }
      b.innerHTML = `<div class="syv-sec"><span class="sy-lbl">On Robinhood Chain</span><ul class="syv-checks">${L.join('')}</ul></div>`;
      const vd = $('.syv-verdict.is-ok', out);
      if (vd && L.some((x) => x.startsWith('<li class="bad"'))) { // the signature is real, the claim about the chain is not
        vd.classList.replace('is-ok', 'is-warn');
        $('.sy-lbl', vd).innerHTML = `${I.alert} Signature valid · chain disagrees`;
        $('p', vd).textContent = 'The agent really signed this, but what it says does not match the transaction on Robinhood Chain. See the checks below.';
      }
    }

    /* ---------- plain message ---------- */
    function checkMsg() {
      const m = $('#syv-m', root).value, s = $('#syv-s', root).value.trim(), want = $('#syv-a', root).value.trim();
      ++seq;
      if (!s) { out.innerHTML = bad('No signature', 'Paste the signature (0x + 130 hex characters).'); return; }
      if (want && !SK.isAddr(want)) { out.innerHTML = bad('Expected signer is not an address', 'Use 0x followed by 40 hex characters, or leave it empty.'); return; }
      const tries = [['text', m]]; if (/^0x([0-9a-fA-F]{2})+$/.test(m.trim())) tries.push(['hex bytes', { raw: m.trim() }]);
      let got = [], err = null;
      for (const [how, msg] of tries) { try { got.push([how, SK.recoverMessage(msg, s)]); } catch (e) { err = e; } }
      if (!got.length) { out.innerHTML = bad('The signature does not recover', err ? err.message : 'Unknown error.'); return; }
      const hit = want ? got.find(([, a]) => SK.sameAddr(a, want)) : null;
      if (want && !hit) { out.innerHTML = bad('Not signed by that address', `The signature is valid math, but it recovers to ${got.map(([h, a]) => a + ' (as ' + h + ')').join(' or ')}, not ${SK.checksum(want)}. The message is different from what was signed, or another key signed it.`); return; }
      const [how, addr] = hit || got[0];
      out.innerHTML = `<div class="syv-verdict is-ok">${face(addr)}<div><span class="sy-lbl">${I.check} ${want ? 'Matches' : 'Recovered'}</span><h2>Signed by <span class="mono">${esc(X.short(addr, 6))}</span></h2><p>${want ? 'The signer is the address you expected.' : 'This is the address that signed the message. Add the expected signer above to compare.'}${tries.length > 1 ? ` The message was read as ${esc(how)}.` : ''}</p></div></div>
        <dl class="syv-dl"><div><dt>Signer</dt><dd>${addrLink(addr)}</dd></div><div><dt>Message</dt><dd><pre>${esc(m.length > 2000 ? m.slice(0, 2000) + '…' : m)}</pre></dd></div><div><dt>Bytes</dt><dd class="mono">${esc(String(how === 'text' ? new TextEncoder().encode(m).length : (m.trim().length - 2) / 2))}</dd></div></dl>`;
      paintFaces();
    }

    /* ---------- wiring ---------- */
    const setMode = (m) => { mode = m; $$('[data-mode]', root).forEach((b) => b.classList.toggle('is-on', b.dataset.mode === m)); $$('[data-pane]', root).forEach((p) => { p.hidden = p.dataset.pane !== m; }); idle(); };
    root.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.mode) setMode(b.dataset.mode);
      else if ('go' in b.dataset) { if (!ta.value.trim()) { out.innerHTML = bad('Nothing to check', 'Paste a receipt first.'); return; } check(ta.value); }
      else if ('clear' in b.dataset) { ta.value = ''; idle(); if (location.hash) history.replaceState(null, '', location.pathname); }
      else if ('example' in b.dataset) {
        const k = SK.newKey(), r = SK.makeReceipt(k, 'xray', { ca: LTNS, symbol: 'LTNS', summary: 'EXAMPLE: about 241M of 1B left the launch curve in the first 2 s; first pool transfer at +187 s.' });
        ta.value = JSON.stringify(r, null, 2); check(r, { example: true });
      }
      else if ('share' in b.dataset) { if (!lastCode) return; const u = location.origin + '/verify#r=' + lastCode; const ok = await X.copy(u); X.toast(ok ? 'Link copied: anyone can re-check this receipt.' : 'Copy failed.'); }
      else if ('gom' in b.dataset) checkMsg();
      else if ('exm' in b.dataset) {
        const k = SK.newKey(), msg = 'EXAMPLE · I am the agent ' + SK.address(k) + ' and I signed this at ' + new Date().toISOString();
        $('#syv-m', root).value = msg; $('#syv-s', root).value = SK.signMessage(k, msg); $('#syv-a', root).value = SK.address(k); checkMsg();
      }
    });
    let t = null;
    ta.addEventListener('input', () => { clearTimeout(t); if (!out.querySelector('.syv-verdict')) return; t = setTimeout(() => { if (ta.value.trim()) check(ta.value); else idle(); }, 350); });

    // a receipt in the hash: #r=<code> or #<code>
    const fromHash = () => {
      const h = location.hash.replace(/^#/, ''), code = (h.match(/(?:^|&)r=([A-Za-z0-9_-]+)/) || [])[1] || (/^[A-Za-z0-9_-]{40,}$/.test(h) ? h : '');
      if (!code) return false;
      if (mode !== 'r') setMode('r');
      let r = null; try { r = SK.readReceipt(code); } catch (e) {}
      ta.value = r ? JSON.stringify(r, null, 2) : code; check(r || code); return true;
    };
    addEventListener('hashchange', fromHash);
    if (!fromHash()) idle();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
