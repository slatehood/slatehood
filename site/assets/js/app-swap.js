/* SLATEHOOD app — Swap (#swap, window.BSW): real swaps from YOUR wallet on Robinhood Chain through LI.FI: ETH, USDG and the 96
   Robinhood stock tokens. Quote (rate, minimum received, LI.FI fee, gas, route) → exact-amount approval when needed → your
   wallet signs → receipt with what actually arrived. Slatehood adds no fee and never holds funds. This is the one real-money part
   of the app; the desk is paper. */
(() => {
  'use strict';
  const X = window.BX, C = window.BC, W = window.BW, A = window.BA, APP = window.BAPP = window.BAPP || { views: {} }, { $, $$, esc, I } = X;
  const CH = 4663, GAS_RESERVE = 50000000000000n; // keep ≈0.00005 ETH for gas when "Max" is ETH
  const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const S = { from: X.ETH_T, to: X.BY_SYM.get('NVDA') || X.STOCKS[0], amount: '', slip: X.store.get('slatehood:slip', 0.005), quote: null, qAt: 0, qErr: null, qBusy: false, seq: 0, busy: false, bal: null, balAt: 0, balErr: null };
  const SW = window.BSW = { S };
  let el = null;

  async function readBal(force) {
    if (!W.addr) { S.bal = null; return; }
    if (!force && S.bal && S.bal.addr === W.addr && Date.now() - S.balAt < 30000) return;
    const addr = W.addr;
    const extra = [S.from, S.to].filter((t) => t && t.custom).map((t) => t.a);
    try { const b = await C.balances([addr], extra.length ? X.TOKENS.filter((t) => !t.native).map((t) => t.a).concat(extra) : undefined); if (addr !== W.addr || !b[addr]) return; S.bal = { addr, ...b[addr] }; S.balAt = Date.now(); S.balErr = null; } catch (e) { S.balErr = e; }
  }
  const balOf = (t) => { if (!S.bal || S.bal.addr !== W.addr) return null; return t.native ? S.bal.eth : S.bal.t[t.a] || 0n; };

  /* ---------- quote ---------- */
  let qTimer = null, qCtl = null;
  function schedule(ms = 650) { clearTimeout(qTimer); qTimer = setTimeout(getQuote, ms); }
  async function getQuote() {
    const raw = X.toUnits(S.amount, S.from.d);
    S.quote = null; S.qErr = null;
    if (!raw || raw === 0n) { S.qBusy = false; paint(); return; }
    if (S.from.a === S.to.a) { S.qErr = 'Pick two different tokens.'; paint(); return; }
    const my = ++S.seq; if (qCtl) qCtl.abort(); qCtl = new AbortController();
    S.qBusy = true; paint();
    const who = W.addr || '0x000000000000000000000000000000000000dEaD';
    try {
      const q = await C.lifi.quote({ fromChain: CH, toChain: CH, fromToken: S.from.a, toToken: S.to.a, fromAmount: raw.toString(), fromAddress: who, toAddress: who, slippage: S.slip, order: 'CHEAPEST' }, { signal: qCtl.signal });
      if (my !== S.seq) return;
      S.quote = q; S.qAt = Date.now(); S.qFor = who.toLowerCase();
    } catch (e) { if (my !== S.seq || (e && e.name === 'AbortError' && qCtl.signal.aborted)) return; S.qErr = C.lifiError(e); }
    finally { if (my === S.seq) { S.qBusy = false; paint(); } }
  }
  const sumUsd = (arr) => (arr || []).reduce((s, f) => s + (Number(f.amountUSD) || 0), 0);
  function feeRows(q) {
    const e = q.estimate || {}, rows = [];
    const lifiFee = (e.feeCosts || []).filter((f) => /lifi|li\.fi/i.test(f.name || '')), otherFee = (e.feeCosts || []).filter((f) => !/lifi|li\.fi/i.test(f.name || ''));
    const toT = q.action.toToken, out = Number(X.units(e.toAmount, toT.decimals)), min = Number(X.units(e.toAmountMin, toT.decimals)), inA = Number(X.units(q.action.fromAmount, q.action.fromToken.decimals));
    rows.push(['Rate', `1 ${esc(q.action.fromToken.symbol)} ≈ ${X.num(out / inA)} ${esc(toT.symbol)}`]);
    rows.push(['You get at least', `${X.num(min)} ${esc(toT.symbol)} <small>(${(S.slip * 100).toFixed(1)}% slippage)</small>`]);
    if (lifiFee.length) rows.push(['LI.FI fee', `${X.usd(sumUsd(lifiFee))} <small>(${(Number(lifiFee[0].percentage || 0) * 100).toFixed(2)}%)</small>`]);
    if (otherFee.length) rows.push(['Other route fees', X.usd(sumUsd(otherFee))]);
    rows.push(['Network gas', `≈ ${X.usd(sumUsd(e.gasCosts))} <small>in ETH</small>`]);
    rows.push(['Slatehood fee', '0%']);
    const fu = Number(e.fromAmountUSD), tu = Number(e.toAmountUSD);
    if (fu > 0 && tu > 0) rows.push(['Value in → out', `${X.usd(fu)} → ${X.usd(tu)} <small>(${(((tu - fu) / fu) * 100).toFixed(2)}%)</small>`]);
    rows.push(['Route', esc((q.includedSteps || []).filter((s) => s.type !== 'protocol').map((s) => (s.toolDetails && s.toolDetails.name) || s.tool).join(' → ') || (q.toolDetails && q.toolDetails.name) || q.tool) + ' via LI.FI']);
    return rows;
  }

  /* ---------- Rug Shield: buying a token that is not on the list (a launch) is checked against the agent's rules first ---------- */
  const isLaunch = (t) => !!(t && !t.native && !X.tokenBy(t.a));
  async function shieldCheck(to, amountRaw, from) {
    const SHD = window.ohShield;
    if (!SHD) return { ok: false, reasons: [{ rule: 'shield', text: 'Rug Shield did not load: reload the page' }], text: 'Rug Shield did not load' };
    try { return await SHD.check(to.a, { source: 'swap', symbol: to.s, spend: (amountRaw ? X.units(amountRaw, from.d) : '?') + ' ' + from.s }); }
    catch (e) { return { ok: false, reasons: [{ rule: 'shield', text: 'could not verify: ' + String((e && e.message) || e).slice(0, 100) }], text: 'could not verify' }; }
  }
  SW.shieldCheck = shieldCheck;
  // a token outside the list, read from the chain (symbol, name, decimals) → { a, s, n, d, custom } | { error }
  async function readToken(a) {
    a = String(a || '').toLowerCase();
    const known = X.tokenBy(a); if (known) return known;
    const dec = (h) => (window.XRAY && window.XRAY.net ? window.XRAY.net.decStr(h) : '');
    const c = (data) => ({ method: 'eth_call', params: [{ to: a, data }, 'latest'] });
    try {
      const r = await C.rpcBatch([{ method: 'eth_getCode', params: [a, 'latest'] }, c('0x95d89b41'), c('0x06fdde03'), c('0x313ce567')]);
      if (!r[0] || r[0].error) return { error: 'The chain nodes did not answer. Try again in a moment.' };
      if (!r[0].result || r[0].result === '0x') return { error: 'This address is a wallet, not a token contract.' };
      const d = r[3] && r[3].result && r[3].result.length >= 66 ? Number(C.big(r[3].result.slice(0, 66))) : NaN;
      if (!(d >= 0 && d <= 36)) return { error: 'This contract does not answer like an ERC-20 token.' };
      const s = (dec(r[1] && r[1].result) || '?').slice(0, 16);
      return { a, s, n: (dec(r[2] && r[2].result) || 'Token ' + X.short(a, 4)).slice(0, 40), d, custom: true };
    } catch (e) { return { error: 'Could not read this token: ' + X.errText(e) }; }
  }

  /* ---------- execute: your wallet signs ---------- */
  function receivedFrom(rc, token, who) {
    if (!rc || !rc.logs || token.native) return null;
    const topic = '0x' + C.wAddr(who); let sum = 0n;
    for (const l of rc.logs) if (String(l.address).toLowerCase() === token.a && l.topics && l.topics[0] === TRANSFER && String(l.topics[2]).toLowerCase() === topic) sum += C.big(l.data);
    return sum;
  }
  SW.execute = async ({ from, to, amountRaw, slip = S.slip, onStep = () => {}, quote = null }) => {
    const who = W.addr; if (!who || !W.provider) throw new Error('Connect your wallet first.');
    const steps = [
      ...(isLaunch(to) ? [{ k: 'shield', t: 'Rug Shield', d: 'Your agent checks this launch against your rules' }] : []),
      { k: 'quote', t: 'Fresh price', d: 'Re-checking the route for your address' },
      { k: 'approve', t: from.native ? 'No approval needed' : 'Allow ' + from.s, d: from.native ? 'ETH is spent directly' : 'Only if the allowance is too low, for this exact amount' },
      { k: 'sign', t: 'Confirm in your wallet', d: 'Your wallet shows the swap' },
      { k: 'chain', t: 'On-chain', d: 'Waiting for the block' },
    ];
    const out = { steps, links: [] };
    const step = (k, st, d) => { const s = steps.find((x) => x.k === k); if (st) s.st = st; if (d != null) s.d = d; onStep(out); };
    if (isLaunch(to)) {
      step('shield', 'run');
      const sh = await shieldCheck(to, amountRaw, from); out.shield = sh;
      if (!sh.ok) { step('shield', 'bad', sh.reasons.map((r) => r.text).join('; ')); throw Object.assign(new Error('Refused by Rug Shield: ' + sh.reasons.map((r) => r.text).join('; ')), { shield: sh }); }
      step('shield', 'ok', sh.off ? 'All shield rules are off' : `Within your ${sh.passed.length + sh.skipped.length} shield rule${sh.passed.length + sh.skipped.length === 1 ? '' : 's'}`);
    }
    step('quote', 'run');
    if (!(await W.switchChain())) throw new Error('Switch your wallet to Robinhood Chain first.');
    let q = quote;
    if (!q || Date.now() - (q._at || 0) > 30000 || String(q.action.fromAddress || '').toLowerCase() !== who.toLowerCase() || q.action.fromAmount !== amountRaw.toString()) {
      try { q = await C.lifi.quote({ fromChain: CH, toChain: CH, fromToken: from.a, toToken: to.a, fromAmount: amountRaw.toString(), fromAddress: who, toAddress: who, slippage: slip, order: 'CHEAPEST' }); }
      catch (e) { throw new Error('Could not refresh the price: ' + C.lifiError(e)); }
    }
    const e = q.estimate; out.quote = q;
    step('quote', 'ok', `${X.num(Number(X.units(e.toAmount, q.action.toToken.decimals)))} ${q.action.toToken.symbol} expected · at least ${X.num(Number(X.units(e.toAmountMin, q.action.toToken.decimals)))}`);
    if (!from.native) {
      step('approve', 'run');
      const spender = e.approvalAddress || q.transactionRequest.to;
      const al = C.big(await C.rpc('eth_call', [{ to: from.a, data: C.ERC.allowance(who, spender) }, 'latest']));
      if (al < amountRaw) {
        step('approve', null, 'Confirm the allowance in your wallet (exact amount, never unlimited)');
        const h = await W.send({ to: from.a, data: C.ERC.approve(spender, amountRaw), value: 0 });
        out.links.push({ t: 'Allowance tx', h }); step('approve', null, 'Waiting for the allowance block');
        const rc = await C.receipt(h); if (rc.status !== '0x1') throw new Error('The allowance transaction failed on-chain.');
        step('approve', 'ok', 'Allowed exactly ' + X.num(Number(X.units(amountRaw, from.d))) + ' ' + from.s);
      } else step('approve', 'ok', 'Allowance already enough');
    } else step('approve', 'ok');
    step('sign', 'run');
    const tr = q.transactionRequest;
    const hash = await W.send({ to: tr.to, data: tr.data, value: C.big(tr.value || '0x0'), gas: tr.gasLimit ? C.big(tr.gasLimit) : undefined });
    out.hash = hash; out.links.push({ t: 'Swap tx', h: hash });
    step('sign', 'ok', 'Sent from your wallet');
    step('chain', 'run');
    const rc = await C.receipt(hash, 240000);
    if (rc.status !== '0x1') throw new Error('The swap reverted on-chain (the price moved past your slippage?). Only gas was spent.');
    const got = receivedFrom(rc, to, who); out.received = got;
    step('chain', 'ok', got != null ? `Received ${X.num(Number(X.units(got, to.d)))} ${to.s}` : `Done · about ${X.num(Number(X.units(e.toAmount, to.d)))} ${to.s}`);
    return out;
  };

  /* ================= UI ================= */
  function build() {
    el.innerHTML = `<div class="bx-hero bx-hero--slim"><div class="bx-hero__t"><span class="bx-kicker">${I.swap}Swap · Robinhood Chain</span><h1 class="bx-h1">Swap stock tokens from your wallet.</h1><p class="bx-lead">ETH, USDG and 96 Robinhood stock tokens, routed by LI.FI. <b>This part is real money:</b> your wallet signs every step, Slatehood adds no fee and never holds funds.</p></div></div>
      <div class="bx-swapwrap" data-sw>
      <section class="bx-card bx-swap">
        <div class="bx-card-h"><h2 class="bx-h3">${I.swap}Swap</h2><button class="bx-chip" type="button" data-slip-btn>Slippage <b data-slip>${(S.slip * 100).toFixed(1)}%</b></button></div>
        <div class="bx-box">
          <div class="bx-box__top"><span>You pay</span><span class="bx-sub" data-fbal></span></div>
          <div class="bx-box__row"><input class="bx-amtin" inputmode="decimal" placeholder="0" autocomplete="off" aria-label="Amount to pay" data-amount><button class="bx-tokbtn" type="button" data-pick="from"></button></div>
          <div class="bx-box__bot"><span class="bx-sub" data-fusd></span><span class="bx-row bx-row--tight"><button class="bx-mini" type="button" data-pct="25">25%</button><button class="bx-mini" type="button" data-pct="50">50%</button><button class="bx-mini" type="button" data-pct="100">Max</button></span></div>
        </div>
        <button class="bx-flip" type="button" data-flip aria-label="Swap direction">${I.arrowDown}</button>
        <div class="bx-box">
          <div class="bx-box__top"><span>You get (estimate)</span><span class="bx-sub" data-tbal></span></div>
          <div class="bx-box__row"><output class="bx-amtin bx-amtout" data-out>0</output><button class="bx-tokbtn" type="button" data-pick="to"></button></div>
          <div class="bx-box__bot"><span class="bx-sub" data-tusd></span></div>
        </div>
        <dl class="bx-fees" data-fees hidden></dl>
        <p class="bx-err" data-qerr hidden></p>
        <div class="sh-gate" data-shgate hidden aria-live="polite"></div>
        <button class="bx-btn bx-btn--ember bx-btn--lg bx-btn--block" type="button" data-cta>Enter an amount</button>
        <p class="bx-fine" data-note></p>
      </section>
      <aside class="bx-swapside">
        <section class="bx-card" data-track hidden><div class="bx-card-h"><h3>This swap</h3><span class="bx-sub" data-track-t></span></div><ol class="bx-steps" data-steps></ol><div class="bx-links" data-links></div></section>
        <section class="bx-card" data-holdings></section>
        <section class="bx-card bx-explain"><h3>How it works</h3>
          <ol class="bx-num"><li><b>LI.FI prices the route</b> over the Robinhood Chain pools that hold the liquidity. You see the rate, the minimum you get and every fee first.</li><li><b>Approval, only if needed,</b> for the exact amount you swap, never unlimited.</li><li><b>Your wallet signs.</b> Slatehood never touches your funds; it only builds the request.</li><li><b>Receipt.</b> We read what actually arrived from the chain and link the transaction.</li></ol>
          <p class="bx-fine">${I.info}<span>Stock tokens are Robinhood's tokens on Robinhood Chain. Prices move; the slippage setting cancels the swap (only gas is spent) if the price moves more than you allow.</span></p></section>
      </aside></div>`;
    $('[data-amount]', el).addEventListener('input', (e) => { let v = e.target.value.replace(',', '.').replace(/[^\d.]/g, ''); const k = v.indexOf('.'); if (k >= 0) v = v.slice(0, k + 1) + v.slice(k + 1).replace(/\./g, ''); e.target.value = v; S.amount = v; S.quote = null; paint(); schedule(); });
    $$('[data-pct]', el).forEach((b) => b.addEventListener('click', () => {
      const bal = balOf(S.from); if (bal == null) return;
      let v = (bal * BigInt(b.dataset.pct)) / 100n;
      if (S.from.native && b.dataset.pct === '100') v = v > GAS_RESERVE ? v - GAS_RESERVE : 0n;
      S.amount = X.units(v, S.from.d); $('[data-amount]', el).value = S.amount; S.quote = null; paint(); schedule(100);
    }));
    $('[data-flip]', el).addEventListener('click', () => { const t = S.from; S.from = S.to; S.to = t; S.amount = ''; $('[data-amount]', el).value = ''; S.quote = null; S.qErr = null; paint(); });
    $$('[data-pick]', el).forEach((b) => b.addEventListener('click', () => picker(b.dataset.pick)));
    $('[data-slip-btn]', el).addEventListener('click', slipBox);
    $('[data-cta]', el).addEventListener('click', onCta);
  }
  const tokLogo = (t) => (t && t.custom ? `<span class="bx-tl bx-tl--x" aria-hidden="true"><i>${esc(String(t.s).slice(0, 3))}</i></span>` : X.logo(t));
  const tokBtn = (t) => `${tokLogo(t)}<b>${esc(t.s)}</b>${I.down}`;
  function paintGate(sh, busy) {
    const g = el && $('[data-shgate]', el); if (!g) return;
    if (!isLaunch(S.to)) { g.hidden = true; g.innerHTML = ''; return; }
    g.hidden = false; g.classList.toggle('is-refuse', !!(sh && !sh.ok));
    if (busy || !sh) { g.innerHTML = `<div class="sh-gate__h"><b>${I.shield}Rug Shield</b><span class="sh-verdict is-wait">${busy ? 'Reading the launch…' : 'Checked before you buy'}</span></div><p>$${esc(S.to.s)} is not on the stock-token list, so your agent reads it like X-ray does and checks it against your Rug Shield rules before your wallet is asked to confirm.</p>`; return; }
    const who = sh.from === 'agent' ? 'your signed rules' : sh.from === 'unsigned' ? 'the default rules (your stored rules are not signed)' : 'the default rules';
    if (sh.ok) { g.innerHTML = `<div class="sh-gate__h"><b>${I.shield}Rug Shield</b><span class="sh-verdict is-allow">${I.check}Allowed</span></div><p>${sh.off ? 'All shield rules are off.' : `$${esc(sh.symbol)} is within ${who}: ${sh.passed.length} rule${sh.passed.length === 1 ? '' : 's'} checked${sh.skipped.length ? `, ${sh.skipped.length} could not be read (allowed by your setting)` : ''}.`} <a href="/app#xray/${esc(S.to.a)}">Full X-ray</a></p>`; return; }
    const rc = sh.link ? `<a href="${esc(sh.link)}" target="_blank" rel="noopener">Refusal receipt signed by your agent ${I.ext}</a>` : sh.queued ? 'The refusal receipt is signed when you unlock your agent.' : 'No agent in this browser, so no receipt was signed. <a href="#agent">Make your agent</a> to set your own limits.';
    g.innerHTML = `<div class="sh-gate__h"><b>${I.shield}Rug Shield</b><span class="sh-verdict is-refuse">${I.x}Refused</span></div>
      <p>Your agent refused this buy of $${esc(sh.symbol)}, checked against ${who}:</p><ul>${sh.reasons.map((r) => `<li>${esc(r.text)}</li>`).join('')}</ul>
      <p>${rc} · <a href="#agent/rules">Edit shield rules</a> · <a href="/app#xray/${esc(S.to.a)}">Full X-ray</a></p>`;
  }
  function paint() {
    if (!el || !$('[data-sw]', el)) return;
    $('[data-pick="from"]', el).innerHTML = tokBtn(S.from); $('[data-pick="to"]', el).innerHTML = tokBtn(S.to);
    const fb = balOf(S.from), tb = balOf(S.to);
    $('[data-fbal]', el).innerHTML = fb == null ? '' : `Balance <b>${X.num(Number(X.units(fb, S.from.d)))}</b>`;
    $('[data-tbal]', el).innerHTML = tb == null ? '' : `Balance <b>${X.num(Number(X.units(tb, S.to.d)))}</b>`;
    const raw = X.toUnits(S.amount, S.from.d), q = S.quote, pFrom = C.priceOf(S.from.a);
    $('[data-fusd]', el).textContent = raw && pFrom ? '≈ ' + X.usd(Number(X.units(raw, S.from.d)) * pFrom) : '';
    const out = $('[data-out]', el); out.classList.toggle('is-load', S.qBusy);
    out.textContent = q ? X.num(Number(X.units(q.estimate.toAmount, q.action.toToken.decimals))) : S.qBusy ? '…' : '0';
    $('[data-tusd]', el).textContent = q && Number(q.estimate.toAmountUSD) ? '≈ ' + X.usd(Number(q.estimate.toAmountUSD)) + ' · quote ' + X.hm(S.qAt) : '';
    const fees = $('[data-fees]', el);
    if (q) { fees.innerHTML = feeRows(q).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join(''); fees.hidden = false; } else fees.hidden = true;
    const qe = $('[data-qerr]', el); qe.hidden = !S.qErr; qe.textContent = S.qErr || '';
    const cta = $('[data-cta]', el); let txt = 'Review swap', dis = false;
    if (S.busy) { txt = 'Swapping…'; dis = true; }
    else if (!W.addr) txt = 'Connect wallet';
    else if (!W.provider) txt = 'Reconnect your wallet';
    else if (!raw) { txt = 'Enter an amount'; dis = true; }
    else if (fb != null && raw > fb) { txt = 'Not enough ' + S.from.s; dis = true; }
    else if (S.qBusy) { txt = 'Finding the best price…'; dis = true; }
    else if (!q) txt = S.qErr ? 'Try again' : 'Get price';
    else {
      const ethBal = balOf(X.ETH_T), gasWei = (q.estimate.gasCosts || []).reduce((s, g) => s + BigInt(g.amount || 0), 0n) * 2n + (S.from.native ? 0n : 3000000000000n);
      if (ethBal != null && ethBal < gasWei + (S.from.native ? raw : 0n)) { txt = S.from.native ? 'Not enough ETH for amount + gas' : 'Needs a little ETH for gas'; dis = true; }
      else if (W.chainId != null && !W.onChain()) txt = 'Switch to Robinhood Chain';
    }
    cta.textContent = txt; cta.disabled = dis;
    $('[data-note]', el).innerHTML = `${I.lock}<span>Your wallet signs every step. Approvals are for the exact amount. Slatehood adds no fee.</span>`;
    paintHoldings();
  }
  function paintHoldings() {
    const box = $('[data-holdings]', el); if (!box) return;
    if (!W.addr) { box.innerHTML = `<div class="bx-card-h"><h3>${I.wallet}Your wallet</h3></div>` + X.empty({ icon: I.wallet, title: 'Not connected', text: 'Connect to see your ETH and stock-token balances here.', action: '<button class="bx-btn bx-btn--ember bx-btn--sm" type="button" data-connect>Connect wallet</button>' }); return; }
    if (!S.bal) { box.innerHTML = `<div class="bx-card-h"><h3>${I.wallet}Your wallet</h3></div>` + (S.balErr ? X.errorBox(S.balErr, () => { readBal(true).then(paint); }) : X.skeleton(3, 18)); return; }
    const toks = Object.entries(S.bal.t).map(([a, v]) => ({ t: X.tokenBy(a), v })).filter((x) => x.t);
    box.innerHTML = `<div class="bx-card-h"><h3>${I.wallet}Your wallet</h3><a class="bx-sub mono" href="${X.addrUrl(W.addr)}" target="_blank" rel="noopener">${esc(X.short(W.addr))} ${I.ext}</a></div>
      <ul class="bx-hold"><li>${X.logo(X.ETH_T)}<span class="bx-hold__s">ETH</span><span class="bx-hold__a">${X.num(Number(X.units(S.bal.eth, 18)))}</span><span class="bx-hold__u">${C.priceOf(X.NATIVE) ? X.usd(Number(X.units(S.bal.eth, 18)) * C.priceOf(X.NATIVE)) : ''}</span></li>
      ${toks.map((x) => `<li>${X.logo(x.t)}<span class="bx-hold__s">${esc(x.t.s)}</span><span class="bx-hold__a">${X.num(Number(X.units(x.v, x.t.d)))}</span><span class="bx-hold__u">${C.priceOf(x.t.a) ? X.usd(Number(X.units(x.v, x.t.d)) * C.priceOf(x.t.a)) : ''}</span></li>`).join('')}</ul>
      ${!toks.length ? '<p class="bx-sub">No stock tokens or USDG in this wallet yet.</p>' : ''}${S.bal.eth === 0n ? '<p class="bx-warnline">' + I.alert + '<span>This wallet has no ETH on Robinhood Chain for gas. Bridge or send a little ETH to it first.</span></p>' : ''}`;
  }
  async function onCta() {
    if (!W.addr || !W.provider) { await A.openConnect(); return; }
    if (W.chainId != null && !W.onChain()) { await W.switchChain(); paint(); return; }
    if (!S.quote) { getQuote(); return; }
    const q = S.quote, raw = X.toUnits(S.amount, S.from.d);
    let shOk = '';
    if (isLaunch(S.to)) { // Rug Shield first: a refused launch never reaches the confirm box
      const cta = $('[data-cta]', el); cta.disabled = true; cta.textContent = 'Rug Shield is reading the launch…'; paintGate(null, true);
      const sh = await shieldCheck(S.to, raw, S.from);
      paintGate(sh); paint();
      if (!sh.ok) { X.toast('Refused by Rug Shield: ' + sh.reasons[0].text, 'warn'); return; }
      shOk = `<p class="bx-okline">${I.shield}<span>Rug Shield: $${esc(sh.symbol)} is within your shield rules.</span></p>`;
    }
    const ok = await X.confirmBox({ title: `Swap ${X.num(Number(S.amount))} ${S.from.s} for ${S.to.s}?`, html: `<dl class="bx-fees">${feeRows(q).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>${shOk}<p class="bx-fine">${I.wallet}<span>Your wallet will show the transaction${S.from.native ? '' : ' (and first an allowance for this exact amount, if needed)'}. Real money: check it there before you confirm.</span></p>`, ok: 'Swap now' });
    if (!ok) return;
    S.busy = true; paint();
    const track = $('[data-track]', el); track.hidden = false; $('[data-track-t]', el).textContent = `${S.amount} ${S.from.s} → ${S.to.s}`;
    const draw = (o) => {
      $('[data-steps]', el).innerHTML = o.steps.map((s) => `<li class="${s.st || ''}"><i>${s.st === 'ok' ? I.check : s.st === 'bad' ? '!' : s.st === 'run' ? '<span class="bx-spin"></span>' : ''}</i><span><b>${esc(s.t)}</b><small>${esc(s.d || '')}</small></span></li>`).join('');
      $('[data-links]', el).innerHTML = (o.links || []).map((l) => `<a href="${X.txUrl(l.h)}" target="_blank" rel="noopener">${esc(l.t)} ${I.ext}</a>`).join('');
    };
    let last = null;
    try {
      q._at = S.qAt;
      await SW.execute({ from: S.from, to: S.to, amountRaw: raw, quote: S.qFor === (W.addr || '').toLowerCase() ? q : null, onStep: (o) => { last = o; draw(o); } });
      X.toast('Swap done: ' + S.to.s + ' landed in your wallet');
      S.amount = ''; $('[data-amount]', el).value = ''; S.quote = null;
    } catch (e) {
      if (e && e.shield) paintGate(e.shield);
      if (last) { const s = last.steps.find((x) => x.st === 'run'); if (s) { s.st = 'bad'; s.d = X.errText(e); } draw(last); }
      else $('[data-steps]', el).innerHTML = `<li class="bad"><i>!</i><span><b>Stopped</b><small>${esc(X.errText(e))}</small></span></li>`;
      X.toast('Swap stopped: ' + X.errText(e).slice(0, 90), 'warn');
    } finally { S.busy = false; await readBal(true); paint(); }
  }
  function picker(side) {
    const other = side === 'from' ? S.to : S.from;
    const m = X.modal('bx-pick', `<h2>Pick a token</h2><input class="bx-in" type="search" placeholder="Search 96 stocks, ETH, USDG, or paste a token contract" autocomplete="off" spellcheck="false" data-q autofocus><div class="bx-picklist" data-list></div>`, { wide: true, focus: '[data-q]' });
    const list = $('[data-list]', m);
    const draw = (q) => {
      q = (q || '').trim().toLowerCase();
      const all = X.TOKENS.filter((t) => !q || t.s.toLowerCase().includes(q) || t.n.toLowerCase().includes(q) || t.a === q);
      const held = all.map((t) => ({ t, b: balOf(t) })).sort((a, b) => (b.b && b.b > 0n ? 1 : 0) - (a.b && a.b > 0n ? 1 : 0));
      // a pasted contract that is not on the list (e.g. a Pons launch): read it from the chain; buying it goes through Rug Shield
      const paste = X.ADDR.test(q) && !all.length ? `<button type="button" class="bx-pick" data-ca="${esc(q)}">${I.search}<span><b>Use this token contract</b><small class="mono">${esc(X.short(q, 6))} · read from Robinhood Chain · buys are checked by Rug Shield</small></span><em></em></button>` : '';
      list.innerHTML = paste + (held.length ? held.map(({ t, b }) => `<button type="button" class="bx-pick ${t.a === other.a ? 'is-dis' : ''}" data-a="${t.a}" ${t.a === other.a ? 'disabled' : ''}>${X.logo(t)}<span><b>${esc(t.s)}</b><small>${esc(t.n)}</small></span><em>${b && b > 0n ? X.num(Number(X.units(b, t.d))) : C.priceOf(t.a) ? X.usd(C.priceOf(t.a)) : ''}</em></button>`).join('') : paste ? '' : X.empty({ title: 'No token matches', text: 'The 96 Robinhood stock tokens LI.FI can route, plus ETH and USDG, are listed. Paste a token contract to use any other token.' }));
    };
    draw('');
    $('[data-q]', m).addEventListener('input', (e) => draw(e.target.value));
    list.addEventListener('click', async (e) => {
      const c = e.target.closest('[data-ca]');
      if (c) {
        c.disabled = true; $('small', c).textContent = 'Reading the token…';
        const t = await readToken(c.dataset.ca);
        if (!t || t.error) { c.disabled = false; $('small', c).textContent = (t && t.error) || 'Could not read this token. Try again.'; return; }
        if (t.a === other.a) { $('small', c).textContent = 'That token is already on the other side.'; return; }
        X.close(m);
        if (side === 'from') { S.from = t; S.amount = ''; $('[data-amount]', el).value = ''; } else S.to = t;
        S.quote = null; paint(); paintGate(null); schedule(100); return;
      }
      const b = e.target.closest('[data-a]'); if (!b) return;
      const t = X.tokenBy(b.dataset.a); X.close(m);
      if (side === 'from') { S.from = t; S.amount = ''; $('[data-amount]', el).value = ''; } else S.to = t;
      S.quote = null; paint(); paintGate(null); schedule(100);
    });
  }
  function slipBox() {
    const m = X.modal('bx-slip', `<h2>Slippage tolerance</h2><p class="bx-modal__p">If the price moves more than this between the quote and the block, the swap cancels itself and only gas is spent.</p>
      <div class="bx-seg" data-s>${[0.003, 0.005, 0.01, 0.03].map((v) => `<button type="button" data-v="${v}" class="${Math.abs(S.slip - v) < 1e-9 ? 'is-on' : ''}">${(v * 100).toFixed(1)}%</button>`).join('')}</div>
      <p class="bx-fine">0.5% suits most stock tokens. Thin pools may need 1%. Above 3% is risky.</p>`);
    $('[data-s]', m).addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; S.slip = Number(b.dataset.v); X.store.set('slatehood:slip', S.slip); $('[data-slip]', el).textContent = (S.slip * 100).toFixed(1) + '%'; X.close(m); S.quote = null; paint(); schedule(50); });
  }

  APP.views.swap = {
    render(root) { el = root; build(); paint(); C.prices().then(paint); if (W.addr) readBal().then(paint); },
  };
  W.on(() => { S.bal = null; if (el && !el.hidden) { paint(); if (W.addr) readBal(true).then(paint); } });
})();
