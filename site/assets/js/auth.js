/* SLATEHOOD — connect modal (wallet logos, EIP-6963 "Detected", Install links, phone deep links), wallet sign-in
   (one personal_sign of a server nonce → /api/auth/verify → session) and linking more wallets to the same account
   (each new wallet signs its own nonce → /api/wallets/link). Signing is free, sends no transaction and moves no funds. */
(() => {
  'use strict';
  const X = window.BX, W = window.BW, { $, esc, I } = X;
  const A = window.BA = { listeners: [] };
  const emit = (t) => A.listeners.forEach((f) => { try { f(t); } catch (e) { console.error(e); } });
  A.on = (f) => A.listeners.push(f);

  // a session counts for the wallet that signed it and for every wallet linked to that account
  const owns = (s, a) => !!(s && a && ((s.address && s.address.toLowerCase() === a) || (s.wallets || []).some((w) => String(w).toLowerCase() === a)));
  A.session = () => { const s = X.session.get(); return s && W.addr && owns(s, W.addr) ? s : null; };
  A.remember = (wallets) => { const s = X.session.get(); if (!s) return; s.wallets = [...new Set([...(s.wallets || []), ...wallets.map((w) => String(w).toLowerCase())])]; X.session.set(s); };
  W.on((t) => {
    const s = X.session.get();
    if (t === 'logout' || (t === 'account' && s && !A.linking && !owns(s, W.addr))) { if (s) { X.api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); } X.session.clear(); emit('session'); }
  });
  document.addEventListener('bx:session', () => emit('session'));

  /* ---------- connect ---------- */
  A.openConnect = (o = {}) => new Promise((resolve) => {
    const opts = W.options(), anyDetected = opts.some((x) => x.detected);
    let done = false;
    const m = X.modal('bx-connect', `
      <div class="bx-cn__head"><span class="bx-cn__mark"><img src="/assets/img/mark.svg?v=cdc00548b8" alt="" width="40" height="40"></span><div><h2>${esc(o.title || 'Connect wallet')}</h2><p class="bx-modal__p">${o.text || 'Pick your wallet. Connecting shares your address only.'}</p></div></div>
      <div class="bx-wl" data-wl></div>
      ${!anyDetected && W.mobile ? '<p class="bx-fine">On a phone, open Slatehood inside your wallet app: tap a wallet above.</p>' : ''}
      <p class="bx-fine">${I.lock}<span>Slatehood never asks for a seed phrase or a private key. Connecting is not a signature and sends nothing.</span></p>
      ${o.browse ? '<button class="bx-linkbtn bx-cn__skip" type="button" data-close>Look around first, connect later ' + I.arrow + '</button>' : ''}
      <p class="bx-err" data-err hidden></p>`, { onClose: () => { if (!done) resolve(false); } });
    const box = $('[data-wl]', m);
    opts.forEach((w) => {
      const el = document.createElement(w.detected ? 'button' : 'a');
      el.className = 'bx-wl__i' + (w.detected ? ' is-det' : '');
      if (w.detected) el.type = 'button';
      else if (W.mobile && w.known && w.known.deep) el.href = w.known.deep;
      else { el.href = w.known ? w.known.install : 'https://ethereum.org/en/wallets/find-wallet/'; el.target = '_blank'; el.rel = 'noopener'; }
      el.innerHTML = `<img src="${esc(w.icon)}" alt="" width="32" height="32"><b>${esc(w.name)}</b><small>${w.detected ? 'Detected' : W.mobile && w.known && w.known.deep ? 'Open app' : 'Install'}</small>`;
      if (w.detected) el.addEventListener('click', async () => {
        const err = $('[data-err]', m); err.hidden = true;
        el.classList.add('is-busy'); $('small', el).textContent = 'Check wallet…';
        try {
          await W.connect(w);
          done = true; X.close(m);
          const ok = await W.switchChain();
          X.toast(ok ? 'Connected on Robinhood Chain' : 'Connected. Switch to Robinhood Chain to swap.');
          resolve(true);
        } catch (e) {
          el.classList.remove('is-busy'); $('small', el).textContent = 'Detected';
          err.textContent = X.errText(e); err.hidden = false;
        }
      });
      box.appendChild(el);
    });
  });

  // one nonce → personal_sign → verify round; returns the server's answer
  async function signRound(m, { path, body, address, message }) {
    const err = $('[data-err]', m), btn = $('[data-sign]', m);
    err.hidden = true; btn.disabled = true; btn.innerHTML = '<span class="bx-spin"></span>Check your wallet';
    try {
      const signature = await W.signAs(message, address);
      btn.innerHTML = '<span class="bx-spin"></span>Checking';
      return await X.api(path, { method: 'POST', body: { ...body, address, signature } });
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Sign message';
      err.textContent = /signature/i.test(e.code || '') ? (e.message || 'The signature did not match the address.') : X.errText(e); err.hidden = false;
      throw e;
    }
  }

  /* ---------- sign in ---------- */
  A.signIn = (why) => new Promise((resolve, reject) => {
    if (!W.addr || !W.provider) { reject(new Error('Connect a wallet first.')); return; }
    let done = false;
    const m = X.modal('bx-signin', `
      <span class="bx-mic">${I.shield}</span>
      <h2>Sign in to Slatehood</h2>
      <p class="bx-modal__p">${esc(why || 'Signing in gives you your own daily count of questions with your agent.')} Sign this plain-text message once for <b class="mono">${esc(X.short(W.addr))}</b>. It costs nothing, sends no transaction and moves no funds.</p>
      <pre class="bx-sig" data-msg>Preparing the message…</pre>
      <p class="bx-err" data-err hidden></p>
      <div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-close>Cancel</button><button class="bx-btn bx-btn--ember" type="button" data-sign disabled>Sign message</button></div>`,
      { onClose: () => { if (!done) reject(Object.assign(new Error('Sign-in was closed.'), { code: 'CLOSED' })); } });
    let nonce = null, message = null;
    const btn = $('[data-sign]', m), pre = $('[data-msg]', m), err = $('[data-err]', m);
    const fetchNonce = () => X.api('/auth/nonce', { method: 'POST', body: { address: W.addr, purpose: 'signin' }, auth: false }).then((r) => { nonce = r.nonce; message = r.message; pre.textContent = message; btn.disabled = false; btn.focus(); })
      .catch((e) => { pre.textContent = '—'; err.textContent = e.message || 'Could not get a sign-in message.'; err.hidden = false; });
    fetchNonce();
    btn.addEventListener('click', async () => {
      if (!message) return;
      try {
        const r = await signRound(m, { path: '/auth/verify', body: { nonce }, address: W.addr, message });
        const s = { token: r.token, address: (r.address || W.addr).toLowerCase(), wallets: ((r.account && r.account.wallets) || r.wallets || []).map((w) => String(w.address || w).toLowerCase()), exp: r.expiresAt ? (typeof r.expiresAt === 'number' ? X.ms(r.expiresAt) : Date.parse(r.expiresAt)) || Date.now() + 7 * 864e5 : Date.now() + 7 * 864e5 };
        X.session.set(s);
        done = true; X.close(m); emit('session');
        X.toast('Signed in. The server checked your signature.');
        resolve(s);
      } catch (e) { if (/nonce/i.test(e.code || '')) fetchNonce(); }
    });
  });

  A.ensure = async (why) => {
    if (A.session()) return A.session();
    if (!W.addr || !W.provider) { const ok = await A.openConnect(); if (!ok) throw Object.assign(new Error('Connect a wallet to continue.'), { code: 'CLOSED' }); }
    if (A.session()) return A.session();
    return A.signIn(why);
  };
  A.signOut = async () => { try { await X.api('/auth/logout', { method: 'POST', body: {} }); } catch (e) {} X.session.clear(); emit('session'); };

  /* ---------- link another wallet ---------- */
  // The other wallet signs its own nonce. In MetaMask-like wallets the user picks the other account in the permission prompt.
  A.link = () => new Promise((resolve, reject) => {
    const s = A.session(); if (!s) { reject(new Error('Sign in first.')); return; }
    let done = false, target = null, nonce = null, message = null;
    A.linking = true;
    const m = X.modal('bx-link', `
      <span class="bx-mic">${I.chain}</span>
      <h2>Link another wallet</h2>
      <p class="bx-modal__p">Your $SLATEHOOD is summed across every linked wallet. The other wallet proves it is yours by signing a free message. Nothing is sent and no funds move.</p>
      <ol class="bx-num bx-link__steps"><li><b>Pick the other account</b> in your wallet when it asks (or switch accounts in the wallet, then press the button again).</li><li><b>Sign</b> the message with that account.</li></ol>
      <div class="bx-link__who" data-who hidden></div>
      <pre class="bx-sig" data-msg hidden></pre>
      <p class="bx-err" data-err hidden></p>
      <div class="bx-modal__act"><button class="bx-btn bx-btn--quiet" type="button" data-close>Cancel</button><button class="bx-btn bx-btn--quiet" type="button" data-pick>Choose account</button><button class="bx-btn bx-btn--ember" type="button" data-sign disabled>Sign message</button></div>`,
      { onClose: () => { A.linking = false; const ss = X.session.get(); if (ss && W.addr && !owns(ss, W.addr)) emit('session'); if (!done) reject(Object.assign(new Error('Closed.'), { code: 'CLOSED' })); } });
    const err = $('[data-err]', m), who = $('[data-who]', m), pre = $('[data-msg]', m), sign = $('[data-sign]', m);
    const fail = (t) => { err.textContent = t; err.hidden = false; };
    $('[data-pick]', m).addEventListener('click', async () => {
      err.hidden = true;
      try {
        const p = W.provider; if (!p) throw new Error('Your wallet is not attached in this tab. Reconnect first.');
        try { await p.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }); } catch (e) { if (e && e.code === 4001) throw e; }
        const accts = ((await p.request({ method: 'eth_accounts' })) || []).map((a) => a.toLowerCase());
        const linked = new Set([s.address, ...(s.wallets || [])]);
        target = accts.find((a) => !linked.has(a)) || null;
        if (!target) { fail('Your wallet shared only addresses that are already linked. Pick (or add) another account in the wallet, then press "Choose account" again.'); return; }
        who.hidden = false; who.innerHTML = `${I.wallet}<span>New wallet <b class="mono">${esc(target)}</b></span>`;
        const r = await X.api('/auth/nonce', { method: 'POST', body: { address: target, purpose: 'link' } });
        nonce = r.nonce; message = r.message; pre.textContent = message; pre.hidden = false; sign.disabled = false; sign.focus();
      } catch (e) { fail(X.errText(e)); }
    });
    sign.addEventListener('click', async () => {
      if (!message || !target) return;
      try {
        const r = await signRound(m, { path: '/wallets/link', body: { nonce }, address: target, message });
        A.remember([target, ...((r && r.wallets) || []).map((w) => w.address || w)]);
        done = true; X.close(m); emit('session'); X.toast('Wallet linked. Its $SLATEHOOD now counts for your plan.');
        resolve(r);
      } catch (e) { /* message shown in the modal */ }
    });
  });
})();
