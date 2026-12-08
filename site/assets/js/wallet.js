/* SLATEHOOD — main wallet connection (window.BW): EIP-6963 discovery, connect (address only, no signature), restore after reload,
   logout (+ wallet_revokePermissions), switch/add Robinhood Chain (0x1237), account/chain/disconnect events.
   Never asks for a seed phrase or a private key. */
(() => {
  'use strict';
  const CFG = window.SLATEHOOD || {};
  const SKEY = 'slatehood:wallet';
  const site = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'slatehood.xyz' : location.host;
  const here = encodeURIComponent('https://' + site + '/app');
  const KNOWN = [
    { id: 'metamask', name: 'MetaMask', icon: '/assets/wallets/metamask.svg?v=28b6606ba3', rdns: ['io.metamask', 'io.metamask.flask'], flag: 'isMetaMask', install: 'https://metamask.io/download/', deep: 'https://metamask.app.link/dapp/' + site + '/app' },
    { id: 'rabby', name: 'Rabby', icon: '/assets/wallets/rabby.svg?v=42fc0a248f', rdns: ['io.rabby'], flag: 'isRabby', install: 'https://rabby.io/' },
    { id: 'coinbase', name: 'Coinbase Wallet', icon: '/assets/wallets/coinbase.svg?v=fc3e660968', rdns: ['com.coinbase.wallet'], flag: 'isCoinbaseWallet', install: 'https://www.coinbase.com/wallet/downloads', deep: 'https://go.cb-w.com/dapp?cb_url=' + here },
    { id: 'okx', name: 'OKX Wallet', icon: '/assets/wallets/okx.svg?v=c5bd33dee2', rdns: ['com.okex.wallet'], flag: 'isOkxWallet', install: 'https://www.okx.com/web3', deep: 'okx://wallet/dapp/url?dappUrl=' + here },
    { id: 'trust', name: 'Trust Wallet', icon: '/assets/wallets/trust.svg?v=3eebe435fc', rdns: ['com.trustwallet.app'], flag: 'isTrust', install: 'https://trustwallet.com/download', deep: 'https://link.trustwallet.com/open_url?coin_id=60&url=' + here },
  ];
  const OTHER_ICON = '/assets/wallets/wallet-connect.svg?v=eef5dee075';
  const CHAIN = 4663, CHAIN_HEX = '0x1237';
  const CHAINS = {
    '0x1237': { chainId: '0x1237', chainName: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: (CFG.rpc && CFG.rpc.length ? CFG.rpc : ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org']), blockExplorerUrls: [CFG.explorer || 'https://robinhoodchain.blockscout.com'] },
  };
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const found = new Map();
  addEventListener('eip6963:announceProvider', (e) => { const d = e.detail; if (d && d.info && d.provider) found.set(d.info.rdns || d.info.uuid, d); });
  const ask = () => dispatchEvent(new Event('eip6963:requestProvider'));
  ask();

  const W = window.BW = { addr: null, provider: null, wallet: null, chainId: null, listeners: [], mobile, CHAIN, CHAIN_HEX, KNOWN, CHAINS };
  const emit = (type) => W.listeners.forEach((f) => { try { f(type, W); } catch (e) { console.error(e); } });
  W.on = (f) => W.listeners.push(f);
  W.onChain = () => W.chainId != null && Number(W.chainId) === CHAIN;

  W.options = () => {
    ask();
    const out = [], used = new Set();
    for (const [rdns, d] of found) {
      const k = KNOWN.find((w) => w.rdns.includes(rdns));
      out.push({ key: rdns, name: d.info.name || (k && k.name) || 'Wallet', icon: d.info.icon || (k && k.icon) || OTHER_ICON, provider: d.provider, detected: true, known: k });
      if (k) used.add(k.id);
    }
    const legacy = window.ethereum;
    if (!found.size && legacy) {
      const k = KNOWN.find((w) => legacy[w.flag]);
      out.push({ key: 'injected', name: k ? k.name : 'Browser wallet', icon: k ? k.icon : OTHER_ICON, provider: legacy, detected: true, known: k });
      if (k) used.add(k.id);
    }
    for (const k of KNOWN) if (!used.has(k.id)) out.push({ key: k.id, name: k.name, icon: k.icon, provider: null, detected: false, known: k });
    if (!out.some((o) => o.detected)) out.push({ key: 'other', name: 'Other browser wallet', icon: OTHER_ICON, provider: null, detected: false, known: null });
    return out;
  };

  // switch to a chain (adds it when the wallet does not know it). Default: Robinhood Chain.
  W.switchTo = async (hex = CHAIN_HEX) => {
    const p = W.provider; if (!p) return false;
    if (W.chainId != null && Number(W.chainId) === Number(hex)) return true;
    try { await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] }); }
    catch (e) {
      if (e && e.code === 4001) return false;
      if (!CHAINS[hex]) return false;
      try { await p.request({ method: 'wallet_addEthereumChain', params: [CHAINS[hex]] }); } catch (e2) { return false; }
    }
    try { W.chainId = await p.request({ method: 'eth_chainId' }); } catch (e) { W.chainId = hex; }
    emit('chain');
    return Number(W.chainId) === Number(hex);
  };
  W.switchChain = () => W.switchTo(CHAIN_HEX);

  function bind(p) {
    if (!p || p._mhBound || !p.on) return; p._mhBound = true;
    p.on('accountsChanged', (a) => {
      if (W.provider !== p) return;
      if (!a || !a.length || !/^0x[0-9a-fA-F]{40}$/.test(String(a[0]))) { W.logout(true); return; }
      const n = a[0].toLowerCase(); if (n !== W.addr) { W.addr = n; save(); emit('account'); }
    });
    p.on('chainChanged', (c) => { if (W.provider !== p) return; W.chainId = c; emit('chain'); });
    p.on('disconnect', (err) => { if (W.provider !== p) return; if (err && err.code === 1013) return; W.logout(true); }); // 1013 = MetaMask reconnecting
  }
  function save() { try { localStorage.setItem(SKEY, JSON.stringify({ addr: W.addr, wallet: W.wallet && { key: W.wallet.key, name: W.wallet.name, icon: String(W.wallet.icon || '').slice(0, 20000) } })); } catch (e) {} }

  W.connect = async (opt) => {
    if (!opt.provider) throw Object.assign(new Error('This wallet is not installed in this browser.'), { code: 'NOWALLET' });
    const a = await opt.provider.request({ method: 'eth_requestAccounts' });
    if (!a || !a.length) throw new Error('No account was shared.');
    if (!/^0x[0-9a-fA-F]{40}$/.test(String(a[0]))) throw new Error('The wallet returned an invalid address.');
    W.provider = opt.provider; W.addr = a[0].toLowerCase(); W.wallet = { key: opt.key, name: opt.name, icon: opt.icon };
    try { W.chainId = await opt.provider.request({ method: 'eth_chainId' }); } catch (e) { W.chainId = null; }
    bind(opt.provider); save(); emit('login');
    return W.addr;
  };

  W.logout = async (silent) => {
    const p = W.provider;
    if (p && !silent) { try { await p.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }); } catch (e) {} }
    W.addr = null; W.provider = null; W.wallet = null; W.chainId = null;
    try { localStorage.removeItem(SKEY); } catch (e) {}
    emit('logout');
  };

  // after a reload: the address stays until logout; the provider is re-attached when the wallet still shares that address
  W.restore = async () => {
    let s = null; try { s = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) {}
    if (!s || !s.addr || !/^0x[0-9a-f]{40}$/.test(s.addr)) return false;
    W.addr = s.addr; W.wallet = s.wallet || null;
    ask(); await new Promise((r) => setTimeout(r, 450));
    const opts = W.options();
    const opt = opts.find((o) => o.detected && (!s.wallet || o.key === s.wallet.key)) || opts.find((o) => o.detected);
    if (opt) {
      try {
        const a = await opt.provider.request({ method: 'eth_accounts' });
        if (a && a.map((x) => x.toLowerCase()).includes(s.addr)) { W.provider = opt.provider; bind(opt.provider); W.chainId = await opt.provider.request({ method: 'eth_chainId' }).catch(() => null); }
      } catch (e) {}
    }
    emit('login');
    return true;
  };

  // personal_sign of plain text (hex-encoded UTF-8, as wallets expect)
  W.sign = async (message) => {
    if (!W.provider || !W.addr) throw new Error('Connect a wallet first.');
    const hex = '0x' + [...new TextEncoder().encode(message)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return W.provider.request({ method: 'personal_sign', params: [hex, W.addr] });
  };
  // personal_sign as a specific account of the attached wallet (linking a second wallet)
  W.signAs = async (message, address) => {
    if (!W.provider) throw new Error('Connect a wallet first.');
    const hex = '0x' + [...new TextEncoder().encode(message)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return W.provider.request({ method: 'personal_sign', params: [hex, address || W.addr] });
  };
  // a transaction from the main wallet (the wallet shows it and the user confirms it there)
  W.send = async (tx) => {
    if (!W.provider || !W.addr) throw new Error('Connect a wallet first.');
    const clean = { from: W.addr, to: tx.to, data: tx.data || '0x', value: tx.value != null ? '0x' + BigInt(tx.value).toString(16) : '0x0' };
    if (tx.gas) clean.gas = '0x' + BigInt(tx.gas).toString(16);
    return W.provider.request({ method: 'eth_sendTransaction', params: [clean] });
  };
  W.request = (method, params) => { if (!W.provider) throw new Error('Connect a wallet first.'); return W.provider.request({ method, params: params || [] }); };
})();
