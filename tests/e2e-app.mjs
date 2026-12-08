// Slatehood end-to-end QA as a first-time visitor, in the headless GPU Chrome on port 9392 (start one with --headless=new --remote-debugging-port=9392).
// Runs in its own browser context (separate storage, disposed at the end = localStorage cleaned), with a MOCK wallet:
// EIP-1193 provider announced via EIP-6963 (+ window.ethereum) for a fresh random test key made in Node. personal_sign is signed
// in Node (Runtime binding), eth_sendTransaction is always rejected (4001), read calls go to publicnode. Nothing is ever broadcast.
// Test-only fakes (inside the headless tab only): eth_getBalance for chosen addresses (to reach the Fund / Withdraw review steps
// with no real funds), navigator.clipboard.writeText (records the copied text).
// usage: node tests/e2e-app.mjs [--base=http://127.0.0.1:8930] [--only=connect,agent,xray,launches,radar,watch,ask,account,swap,verify,tail,mobile,static]
//        [--live=https://slatehood.pages.dev] (static pages + a light app pass on the live preview) [--shots] [--voice] (one extra voiced Ask)
// env:   BASE=https://slatehood.xyz (same as --base) · CDP_PORT=9390 (headless Chrome port, default 9392) · E2E_OUT=dir
// Key safety: every request (URL, headers, body) and WebSocket frame of every tab is recorded through CDP; at the end no agent key,
// passphrase or key bytes may appear in any of them, and storage may hold the key only sealed (PBKDF2 rounds + AES-256-GCM re-checked in Node).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '../site');
const ARG = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const BASE = (ARG.base || process.env.BASE || 'http://127.0.0.1:8930').replace(/\/$/, '');
const LIVE = ARG.live ? (ARG.live === '1' ? 'https://slatehood.pages.dev' : ARG.live).replace(/\/$/, '') : null;
const ONLY = ARG.only ? new Set(ARG.only.split(',')) : null;
const want = (k) => !ONLY || ONLY.has(k);
const CDP = 'http://127.0.0.1:' + (ARG.cdp || process.env.CDP_PORT || 9392);
const RPC = 'https://robinhood-rpc.publicnode.com';
const OUT = process.env.E2E_OUT || path.join(process.env.TMPDIR || '/tmp', 'slatehood-e2e');
fs.mkdirSync(OUT, { recursive: true });
const DL = path.join(OUT, 'dl'); fs.rmSync(DL, { recursive: true, force: true }); fs.mkdirSync(DL, { recursive: true });

// ---------- SK in Node (the same files the browser loads) ----------
globalThis.window = globalThis;
for (const f of ['vendor/noble.js', 'assets/js/lib/agent-key.js']) vm.runInThisContext(fs.readFileSync(path.join(WEB, f), 'utf8'), { filename: f });
const SK = globalThis.SK;
const KEY = SK.newKey(), ADDR = SK.address(KEY).toLowerCase();       // the mock wallet (fresh, holds nothing)
const OTHER = SK.address(SK.newKey());                                // a random non-listed recipient
const EMPTY = SK.address(SK.newKey()).toLowerCase();                  // an empty address for Watch
const ALLOWED = SK.checksum('0x8366a39cc670b4001a1121b8f6a443a643e40951'); // Pons pool (allow-listed recipient)
const LTNS = '0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9', USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168', POOL = '0x8366a39cc670b4001a1121b8f6a443a643e40951';
const PASS = 'violet tundra copper lantern 47';
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(BASE);
// the production response headers (_headers "/*" block): added to local documents so the local preview runs under the real CSP
const HDRS = (() => { try { const t = fs.readFileSync(path.join(WEB, '_headers'), 'utf8'); const blk = t.split(/\n(?=\S)/).find((b) => b.startsWith('/*')) || ''; return blk.split('\n').slice(1).map((l) => l.trim()).filter((l) => l && l.includes(':')).map((l) => { const i = l.indexOf(':'); return { name: l.slice(0, i).trim(), value: l.slice(i + 1).trim() }; }); } catch (e) { return []; } })();
// every request (url, headers, body) and WebSocket frame of every tab, for the key-safety scan at the end
const NETLOG = [], SECRETS = new Map();
function addKeySecret(label, hex) { const h = String(hex || '').replace(/^0x/i, '').toLowerCase(); if (!/^[0-9a-f]{64}$/.test(h)) return; const b = Buffer.from(h, 'hex'); SECRETS.set(label + ' (hex)', h); SECRETS.set(label + ' (base64)', b.toString('base64').replace(/=+$/, '')); SECRETS.set(label + ' (base64url)', b.toString('base64url')); }
function addPassSecret(label, p) { SECRETS.set(label, p); SECRETS.set(label + ' (url)', encodeURIComponent(p)); SECRETS.set(label + ' (form)', p.replace(/ /g, '+')); SECRETS.set(label + ' (base64)', Buffer.from(p).toString('base64').replace(/=+$/, '')); }
function findSecrets(blob) { const low = String(blob || '').toLowerCase(); return [...SECRETS].filter(([, v]) => low.includes(v.toLowerCase())).map(([k]) => k); }
const VIEM = process.env.VIEM_DIR || path.resolve(HERE, '../node_modules/viem/_esm');
const VA = fs.existsSync(VIEM) ? await import(pathToFileURL(path.join(VIEM, 'accounts/index.js')).href).catch(() => null) : null;
// opens a sealed box in Node (own WebCrypto code, not the site's): proves PBKDF2-SHA256 + AES-256-GCM with the stored round count
async function openBox(box, pass, iter = box.iter, bits = 256) {
  const te = new TextEncoder(), S = webcrypto.subtle;
  const base = await S.importKey('raw', te.encode(String(pass).normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  const k = await S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: Buffer.from(box.salt, 'base64'), iterations: iter }, base, { name: 'AES-GCM', length: bits }, false, ['decrypt']);
  return new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: Buffer.from(box.iv, 'base64'), additionalData: te.encode('slatehood-key:v1:' + box.addr.toLowerCase()) }, k, Buffer.from(box.ct, 'base64')));
}
const fails = async (p) => { try { await p; return false; } catch (e) { return true; } };

// ---------- results ----------
const RES = [], ERRS = [];
function ok(flow, step, cond, ev) { RES.push({ flow, step, ok: !!cond, ev: String(ev ?? '') }); console.log((cond ? '  PASS ' : '  FAIL ') + flow + ' · ' + step + (ev != null && ev !== '' ? ' · ' + String(ev).slice(0, 220) : '')); return !!cond; }
async function flow(name, fn) { console.log('\n== ' + name); const t = Date.now(); try { await fn(); } catch (e) { ok(name, 'unexpected stop', false, e && e.message); } console.log('   (' + ((Date.now() - t) / 1000).toFixed(1) + ' s)'); }

// ---------- CDP over the browser websocket (flat sessions) ----------
const ver = await (await fetch(CDP + '/json/version')).json().catch(() => null);
if (!ver) { console.error('Headless Chrome is not running at ' + CDP + '. Start it: slatehood-tools/shot_chrome.sh (port 9392) or set CDP_PORT'); process.exit(2); }
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
let mid = 0; const pend = new Map(), subs = new Set();
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); if (d.error) p.j(new Error(d.error.message)); else p.r(d.result); return; }
  subs.forEach((f) => { try { f(d); } catch (e) { console.error(e); } });
});
const send = (method, params = {}, sessionId) => new Promise((r, j) => { const id = ++mid; pend.set(id, { r, j }); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });

const downloads = [];
subs.add((d) => { if (!d.sessionId && d.method === 'Browser.downloadProgress' && d.params.state === 'completed') downloads.push(d.params.guid); });

// ---------- the mock wallet (injected before any page script) ----------
const mockSrc = (cfg) => `(() => {
  if (window.__mock) return;
  const CFG = ${JSON.stringify(cfg)};
  let sv = {}; try { sv = JSON.parse(sessionStorage.getItem('__mock') || '{}'); } catch (e) {}
  const st = window.__mock = { addr: sv.addr || CFG.addr, chain: sv.chain || CFG.chain, connected: sv.connected != null ? sv.connected : !!CFG.connected, log: [], sent: 0, lastTx: null, clip: null, fakeBal: sv.fakeBal || {}, rejectConnect: false, pend: new Map(), n: 0, L: {} };
  const persist = () => { try { sessionStorage.setItem('__mock', JSON.stringify({ addr: st.addr, chain: st.chain, connected: st.connected, fakeBal: st.fakeBal })); } catch (e) {} };
  const emit = (ev, v) => (st.L[ev] || []).slice().forEach((f) => { try { f(v); } catch (e) {} });
  const err = (code, message) => Object.assign(new Error(message), { code });
  async function fwd(method, params) {
    const r = await fetch(CFG.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const j = await r.json(); if (j.error) throw err(j.error.code, j.error.message); return j.result;
  }
  const provider = {
    isMockWallet: true,
    async request({ method, params = [] } = {}) {
      st.log.push(method);
      switch (method) {
        case 'eth_requestAccounts': await new Promise((r) => setTimeout(r, 120)); if (st.rejectConnect) throw err(4001, 'User rejected the request.'); st.connected = true; persist(); return [st.addr];
        case 'eth_accounts': return st.connected ? [st.addr] : [];
        case 'eth_chainId': return st.chain;
        case 'net_version': return String(parseInt(st.chain, 16));
        case 'wallet_switchEthereumChain': { const c = params[0] && params[0].chainId; if (st.chain !== c) { st.chain = c; persist(); emit('chainChanged', c); } return null; }
        case 'wallet_addEthereumChain': return null;
        case 'wallet_revokePermissions': st.connected = false; persist(); return null;
        case 'wallet_requestPermissions': return [{ parentCapability: 'eth_accounts' }];
        case 'personal_sign': {
          const [hex, a] = params;
          if (typeof window.__mockSignReq !== 'function') throw err(4001, 'Mock signer missing');
          const id = ++st.n;
          return new Promise((res, rej) => { st.pend.set(id, { res, rej }); window.__mockSignReq(JSON.stringify({ id, hex, a })); });
        }
        case 'eth_sendTransaction': st.sent++; st.lastTx = params[0]; await new Promise((r) => setTimeout(r, 150)); throw err(4001, 'User rejected the request.');
        case 'eth_sign': case 'eth_signTypedData_v4': throw err(4001, 'User rejected the request.');
        default: return fwd(method, params);
      }
    },
    on(ev, f) { (st.L[ev] = st.L[ev] || []).push(f); return provider; },
    removeListener(ev, f) { st.L[ev] = (st.L[ev] || []).filter((x) => x !== f); return provider; },
  };
  window.__mockSignRes = (id, sig, e) => { const p = st.pend.get(id); if (!p) return; st.pend.delete(id); if (e) p.rej(err(4001, e)); else p.res(sig); };
  st.provider = provider;
  st.setChain = (c) => { st.chain = c; persist(); emit('chainChanged', c); };
  st.setAccount = (a) => { st.addr = a.toLowerCase(); persist(); emit('accountsChanged', [st.addr]); };
  st.setFake = (a, wei) => { if (wei == null) delete st.fakeBal[a.toLowerCase()]; else st.fakeBal[a.toLowerCase()] = '0x' + BigInt(wei).toString(16); persist(); };
  const icon = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#7CC8FF"/><path d="M8 16h16" stroke="#05070D" stroke-width="3"/></svg>');
  const info = Object.freeze({ uuid: '6f0b6c1e-0000-4000-8000-00000000e2e0', name: 'E2E Mock Wallet', icon, rdns: 'dev.slatehood.e2emock' });
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
  window.ethereum = provider;
  // test-only: fake eth_getBalance answers for chosen addresses (single JSON-RPC calls), so flows reach their review steps
  const of = window.fetch;
  window.fetch = function (input, init) {
    try {
      const fb = st.fakeBal, b = init && typeof init.body === 'string' ? init.body : null;
      if (b && Object.keys(fb).length && b.indexOf('eth_getBalance') >= 0) {
        const j = JSON.parse(b);
        if (!Array.isArray(j) && j.method === 'eth_getBalance' && fb[String(j.params[0]).toLowerCase()]) {
          return Promise.resolve(new Response(JSON.stringify({ jsonrpc: '2.0', id: j.id, result: fb[String(j.params[0]).toLowerCase()] }), { status: 200, headers: { 'content-type': 'application/json' } }));
        }
      }
    } catch (e) {}
    return of.apply(this, arguments);
  };
  try { if (navigator.clipboard) navigator.clipboard.writeText = async (t) => { st.clip = String(t); }; } catch (e) {}
})();`;

// ---------- pages ----------
class Page {
  constructor(name, sid, tid) { this.name = name; this.sid = sid; this.tid = tid; this.errors = []; this.warns = []; this.loads = 0; this.net = []; this.signs = 0;
    this.off = (d) => this.on(d); subs.add(this.off); }
  on(d) {
    if (d.sessionId !== this.sid) return;
    const p = d.params || {};
    if (d.method === 'Runtime.exceptionThrown') this.errors.push('exception: ' + ((p.exceptionDetails.exception && p.exceptionDetails.exception.description) || p.exceptionDetails.text).split('\n')[0] + ' @' + (p.exceptionDetails.url || ''));
    else if (d.method === 'Runtime.consoleAPICalled' && p.type === 'error') this.errors.push('console.error: ' + p.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    else if (d.method === 'Runtime.consoleAPICalled' && p.type === 'warning') this.warns.push(p.args.map((a) => a.value ?? a.description).join(' ').slice(0, 200));
    else if (d.method === 'Log.entryAdded' && p.entry.level === 'error') this.errors.push('log: ' + p.entry.text.slice(0, 240) + ' ' + (p.entry.url || ''));
    else if (d.method === 'Page.loadEventFired') this.loads++;
    else if (d.method === 'Network.responseReceived' && /\/api\//.test(p.response.url)) this.net.push({ url: p.response.url, status: p.response.status, mime: p.response.mimeType, at: Date.now() });
    else if (d.method === 'Runtime.bindingCalled' && p.name === '__mockSignReq') this.sign(p);
    if (d.method === 'Network.requestWillBeSent') {
      const q = p.request; NETLOG.push({ page: this.name, kind: 'req', url: q.url, method: q.method, headers: q.headers, body: q.postData || '' });
      if (q.hasPostData && !q.postData) send('Network.getRequestPostData', { requestId: p.requestId }, this.sid).then((r) => NETLOG.push({ page: this.name, kind: 'body', url: q.url, body: r.postData })).catch(() => {});
    } else if (d.method === 'Network.requestWillBeSentExtraInfo') NETLOG.push({ page: this.name, kind: 'hdr', url: '', headers: p.headers });
    else if (d.method === 'Network.webSocketCreated') NETLOG.push({ page: this.name, kind: 'wsopen', url: p.url });
    else if (d.method === 'Network.webSocketFrameSent') NETLOG.push({ page: this.name, kind: 'ws', url: '', body: p.response && p.response.payloadData });
    else if (d.method === 'Fetch.requestPaused') this.addHeaders(p);
  }
  async addHeaders(p) { // local preview only: serve documents with the production headers (CSP, frame-ancestors, …)
    try {
      const own = p.request.url.startsWith(BASE) ? HDRS : [];
      const h = (p.responseHeaders || []).filter((x) => !own.some((o) => o.name.toLowerCase() === x.name.toLowerCase())).concat(own);
      await send('Fetch.continueResponse', { requestId: p.requestId, responseHeaders: h }, this.sid);
    } catch (e) { send('Fetch.continueRequest', { requestId: p.requestId }, this.sid).catch(() => {}); }
  }
  // the whole DOM text + every field value (to look for key material that should be gone)
  dom() { return this.ev(`document.documentElement.outerHTML + ' ' + [...document.querySelectorAll('input, textarea')].map((i) => i.value).join(' ')`); }
  async sign(p) {
    let q; try { q = JSON.parse(p.payload); } catch (e) { return; }
    let expr;
    try {
      const cur = await this.ev('window.__mock.addr');
      if (String(q.a).toLowerCase() !== cur || cur !== ADDR) throw new Error('mock can only sign as its own key');
      const sig = SK.signMessage(KEY, { raw: q.hex }); this.signs++;
      expr = `window.__mockSignRes(${q.id}, ${JSON.stringify(sig)})`;
    } catch (e) { expr = `window.__mockSignRes(${q.id}, null, ${JSON.stringify(e.message)})`; }
    send('Runtime.evaluate', { expression: expr, contextId: p.executionContextId }, this.sid).catch(() => {});
  }
  async ev(expression, gesture = true) {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: gesture }, this.sid);
    if (r.exceptionDetails) throw new Error('eval failed: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).split('\n')[0] + ' :: ' + expression.slice(0, 120));
    return r.result.value;
  }
  async wait(expr, ms = 15000, label) {
    const t0 = Date.now(); let last;
    while (Date.now() - t0 < ms) { try { last = await this.ev(expr); if (last) return last; } catch (e) { last = e.message; } await sleep(250); }
    throw new Error('timeout ' + (ms / 1000) + ' s: ' + (label || expr.slice(0, 140)) + (last && typeof last === 'string' ? ' (' + last.slice(0, 120) + ')' : ''));
  }
  async goto(url, settle = 600) {
    const n = this.loads; await send('Page.navigate', { url }, this.sid);
    const t0 = Date.now(); while (this.loads === n && Date.now() - t0 < 30000) await sleep(100);
    await sleep(settle);
  }
  async reload(settle = 900) { const n = this.loads; await send('Page.reload', {}, this.sid); const t0 = Date.now(); while (this.loads === n && Date.now() - t0 < 30000) await sleep(100); await sleep(settle); }
  hash(h) { return this.ev(`location.hash = ${JSON.stringify(h)}; true`); }
  vis(sel) { return this.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); return !e.closest('[hidden]') && (r.width > 0 || r.height > 0); })()`); }
  async click(sel, ms = 10000) {
    await this.wait(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || e.disabled) return false; const r = e.getBoundingClientRect(); return !e.closest('[hidden]') && (r.width > 0 || r.height > 0); })()`, ms, 'clickable ' + sel);
    return this.ev(`document.querySelector(${JSON.stringify(sel)}).click(), true`);
  }
  async type(sel, val) {
    await this.wait(`!!document.querySelector(${JSON.stringify(sel)})`, 8000, 'field ' + sel);
    return this.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); const P = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(P, 'value').set.call(e, ${JSON.stringify(val)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  }
  text(sel) { return this.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? e.innerText.replace(/\\s+/g, ' ').trim() : null; })()`); }
  toast() { return this.text('#bx-toast'); }
  overflow() { return this.ev('Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth'); }
  async shot(name) { if (!ARG.shots) return; const r = await send('Page.captureScreenshot', { format: 'png' }, this.sid); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64')); }
  async viewport(w, h, mobile) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: !!mobile }, this.sid); }
  async close() {
    subs.delete(this.off);
    const known = (e) => /status of 404.*\/nope-404$/.test(e) || (/^http:\/\/127\.0\.0\.1/.test(BASE) && /status of 404.*127\.0\.0\.1:\d+\/api\/pons\/stats/.test(e));
    const all = [...new Set(this.errors)];
    ERRS.push({ page: this.name, errors: all.filter((e) => !known(e)), expected: all.filter(known), warns: [...new Set(this.warns)] });
    await send('Target.closeTarget', { targetId: this.tid }).catch(() => {});
  }
}
async function openPage(ctx, name, { w = 1440, h = 900, mobile = false, mock = true, ua } = {}) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId: ctx, newWindow: true }); // own window: stays visible (no timer throttling)
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const p = new Page(name, sessionId, targetId);
  await send('Runtime.enable', {}, sessionId); await send('Log.enable', {}, sessionId); await send('Page.enable', {}, sessionId);
  await send('Network.enable', {}, sessionId);
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('securitypolicyviolation', (e) => console.error('CSP violation: ' + e.violatedDirective + ' blocked ' + (e.blockedURI || '-') + ' @' + (e.sourceFile || '') + ':' + (e.lineNumber || 0)), true);` }, sessionId);
  if (LOCAL && HDRS.length) await send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Response' }] }, sessionId);
  await p.viewport(w, h, mobile);
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, sessionId);
  if (ua) await send('Emulation.setUserAgentOverride', { userAgent: ua }, sessionId);
  if (mock) {
    await send('Runtime.addBinding', { name: '__mockSignReq' }, sessionId);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: mockSrc({ addr: ADDR, chain: '0x1237', rpc: RPC, connected: false }) }, sessionId);
  }
  return p;
}
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

// ---------- Node-side chain reads (for picking a funded address) ----------
async function nrpc(method, params) { const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result; }
async function fundedEoa() {
  let n = Number(BigInt(await nrpc('eth_blockNumber', [])));
  for (let k = 0; k < 6; k++, n -= 3) {
    const b = await nrpc('eth_getBlockByNumber', ['0x' + n.toString(16), true]);
    for (const tx of (b && b.transactions) || []) {
      const a = tx.from.toLowerCase();
      if ((await nrpc('eth_getCode', [a, 'latest'])) !== '0x') continue;
      if (BigInt(await nrpc('eth_getBalance', [a, 'latest'])) > 10n ** 16n) return a;
    }
  }
  return null;
}

// storage holds the key only sealed: every localStorage / sessionStorage / IndexedDB / Cache / cookie value is read and searched
async function storageAudit(pg, when) {
  const st = await pg.ev(`(async () => {
    const ls = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    const ss = {}; for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); ss[k] = sessionStorage.getItem(k); }
    const idb = {}; try { for (const d of await indexedDB.databases()) { idb[d.name] = await new Promise((res) => { const q = indexedDB.open(d.name); q.onerror = () => res('open failed'); q.onsuccess = () => { const db = q.result, out = {}; const names = [...db.objectStoreNames]; if (!names.length) { db.close(); return res(out); } const tx = db.transaction(names, 'readonly'); let n = names.length; names.forEach((s) => { const g = tx.objectStore(s).getAll(); g.onsuccess = () => { out[s] = g.result; if (!--n) { db.close(); res(out); } }; g.onerror = () => { out[s] = 'read failed'; if (!--n) { db.close(); res(out); } }; }); }; }); } } catch (e) {}
    let cs = []; try { cs = await caches.keys(); } catch (e) {}
    return { ls, ss, idb, cs, cookie: document.cookie };
  })()`);
  const hits = findSecrets(JSON.stringify(st));
  const rec = JSON.parse(st.ls['slatehood:agent'] || 'null'), box = rec && rec.box;
  ok('K keys', `storage ${when}: no key, key bytes or passphrase anywhere`, !hits.length, hits.length ? 'found: ' + hits.join(', ') : `localStorage ${Object.keys(st.ls).length} keys · sessionStorage ${Object.keys(st.ss).length} · IndexedDB ${Object.keys(st.idb).length} · caches ${st.cs.length} · cookies ${st.cookie ? 'yes' : 'none'}`);
  if (!box) { ok('K keys', `storage ${when}: sealed box present`, false, 'no slatehood:agent record'); return; }
  const shape = box.v === 1 && box.kdf === 'PBKDF2-SHA256' && box.cipher === 'AES-256-GCM' && box.iter === 600000 && Buffer.from(box.salt, 'base64').length === 16 && Buffer.from(box.iv, 'base64').length === 12 && Buffer.from(box.ct, 'base64').length === 48;
  let opened = null; try { opened = await openBox(box, PASS); } catch (e) {}
  const addr = opened ? SK.address(SK.hex(opened)) : null;
  if (opened) addKeySecret('agent key (sealed box opened in Node)', SK.hex(opened));
  const [lessRounds, aes128, wrong] = await Promise.all([fails(openBox(box, PASS, box.iter - 1)), fails(openBox(box, PASS, box.iter, 128)), fails(openBox(box, PASS + ' '))]);
  ok('K keys', `sealed box = PBKDF2-SHA256 600,000 rounds + AES-256-GCM (opened in Node)`, shape && addr && SK.sameAddr(addr, box.addr) && lessRounds && aes128 && wrong,
    `iter ${box.iter} · salt 16 B · iv 12 B · ct 48 B (32 key + 16 tag) · opens to ${addr ? short(addr) : 'NOTHING'} · 599,999 rounds ${lessRounds ? 'fails' : 'OPENS'} · AES-128 ${aes128 ? 'fails' : 'OPENS'} · wrong passphrase ${wrong ? 'fails' : 'OPENS'}`);
}

// =====================================================================================================================
const { browserContextId: CTX } = await send('Target.createBrowserContext', { disposeOnDetach: true });
await send('Browser.setDownloadBehavior', { behavior: 'allowAndName', browserContextId: CTX, downloadPath: DL, eventsEnabled: true });
console.log('mock wallet', ADDR, '· base', BASE, '· out', OUT);
const S = { agent: null, ready: false };
let P = null;

try {
  P = await openPage(CTX, 'app desktop 1440');

  // ---------------- 1. connect ----------------
  if (want('connect') || want('agent') || want('xray') || want('ask') || want('swap') || want('account') || want('watch') || want('tail')) await flow('1 connect', async () => {
    const F = '1 connect';
    await P.goto(BASE + '/app');
    await P.wait(`!!document.querySelector('#bx-connect:not([hidden])')`, 8000, 'first-visit connect modal');
    await P.wait(`[...document.querySelectorAll('#bx-connect .bx-wl__i img')].every((i) => i.complete)`, 4000, 'wallet logos loaded').catch(() => {});
    const wl = await P.ev(`[...document.querySelectorAll('#bx-connect .bx-wl__i')].map((b) => ({ n: b.querySelector('b').textContent, s: b.querySelector('small').textContent, img: b.querySelector('img').complete && b.querySelector('img').naturalWidth > 0 }))`);
    ok(F, 'modal shows wallet logos', wl.length >= 6 && wl.every((x) => x.img), wl.map((x) => `${x.n}:${x.s}${x.img ? '' : '(no img)'}`).join(', '));
    ok(F, 'mock detected via EIP-6963', wl.some((x) => x.n === 'E2E Mock Wallet' && x.s === 'Detected'), 'E2E Mock Wallet · Detected');
    ok(F, 'no seed/key wording asks', /never asks for a seed phrase/i.test(await P.text('#bx-connect')), 'fine print present');
    await P.ev('window.__mock.rejectConnect = true');
    await P.click('#bx-connect .bx-wl__i.is-det');
    const rej = await P.wait(`(() => { const e = document.querySelector('#bx-connect [data-err]'); return e && !e.hidden && e.textContent; })()`, 8000, 'reject message');
    ok(F, 'rejecting in the wallet is explained', /cancelled/i.test(rej), rej);
    await P.ev('window.__mock.rejectConnect = false');
    await P.click('#bx-connect .bx-wl__i.is-det');
    await P.wait(`!document.querySelector('[data-acct]').hidden`, 8000, 'account chip');
    const hdr = await P.ev(`({ short: document.querySelector('[data-short]').textContent, logout: (() => { const b = document.querySelector('[data-logout]'); return !!b && b.getBoundingClientRect().width > 0; })(), connect: document.querySelector('[data-connect]').hidden })`);
    ok(F, 'header shows address + Logout', hdr.logout && hdr.connect && hdr.short.toLowerCase() === (ADDR.slice(0, 6) + '…' + ADDR.slice(-4)), `${hdr.short} · Logout visible · toast "${await P.toast()}"`);
    const calls = await P.ev('window.__mock.log.join(",")');
    ok(F, 'connect = eth_requestAccounts only (no signature)', /eth_requestAccounts/.test(calls) && !/personal_sign/.test(calls), calls);
    await P.reload();
    await P.wait(`!document.querySelector('[data-acct]').hidden && document.querySelector('[data-acct-sub]').textContent === 'Connected'`, 8000, 'session after reload');
    ok(F, 'reload keeps the session', true, `chip "${await P.text('[data-acct]')}"`);
    await P.ev(`window.__mock.setChain('0x1')`);
    await P.wait(`!document.querySelector('[data-wrongnet]').hidden`, 5000, 'wrong-network banner');
    ok(F, 'wrong chain → banner + Switch', await P.vis('[data-wrongnet] [data-switch]'), await P.text('[data-wrongnet]'));
    await P.click('[data-switch]');
    await P.wait(`document.querySelector('[data-wrongnet]').hidden`, 5000, 'banner gone after switch');
    ok(F, 'Switch network fixes it', (await P.ev('window.__mock.chain')) === '0x1237', 'chain 0x1237');
    // account switch (PRD 13): header follows
    const alt = SK.address(SK.newKey()).toLowerCase();
    await P.ev(`window.__mock.setAccount(${JSON.stringify(alt)})`);
    await P.wait(`document.querySelector('[data-short]').textContent.toLowerCase() === ${JSON.stringify(alt.slice(0, 6) + '…' + alt.slice(-4))}`, 5000, 'chip follows accountsChanged');
    await P.ev(`window.__mock.setAccount(${JSON.stringify(ADDR)})`);
    await P.wait(`document.querySelector('[data-short]').textContent.toLowerCase() === ${JSON.stringify(ADDR.slice(0, 6) + '…' + ADDR.slice(-4))}`, 5000, 'chip back');
    ok(F, 'accountsChanged updates the header', true, 'switched to ' + short(alt) + ' and back');
    // logout → connect state, then the Pass view without a wallet
    await P.click('[data-logout]');
    await P.wait(`document.querySelector('[data-acct]').hidden && !document.querySelector('[data-connect]').hidden`, 5000, 'logged out');
    const lo = await P.ev(`({ ls: localStorage.getItem('slatehood:wallet'), revoke: window.__mock.log.includes('wallet_revokePermissions') })`);
    ok(F, 'Logout → back to connect state (+ revokePermissions)', lo.ls === null && lo.revoke, `toast "${await P.toast()}"`);
    await P.hash('#account');
    await P.wait(`/Connect a wallet to see your pass/.test(document.querySelector('#v-account').innerText)`, 5000, 'pass connect prompt');
    ok('7 account', 'no wallet → connect prompt', await P.vis('#v-account [data-connect]'), (await P.text('#v-account .acc-card')).slice(0, 90));
    await P.click('#v-account [data-connect]');
    await P.click('#bx-connect .bx-wl__i.is-det');
    await P.wait(`!document.querySelector('[data-acct]').hidden`, 8000, 'reconnected');
    ok(F, 'reconnect from a view button', true, 'connected again');
    await P.shot('d-connected');
  });

  // ---------------- 2. agent (create … export, receipt check) ----------------
  if (want('agent') || want('xray') || want('tail')) await flow('2 agent', async () => {
    const F = '2 agent';
    await P.hash('#agent');
    await P.click('#v-agent [data-create]');
    await P.type('#sy-name', 'E2E Vesper');
    await P.click('#sy-create [data-next]');
    await P.type('#sy-p1', PASS); await P.type('#sy-p2', PASS + 'x');
    await P.ev(`document.querySelectorAll('#sy-create [data-ack]').forEach((c) => c.click()), true`);
    const mm = await P.ev(`({ dis: document.querySelector('#sy-create [data-seal]').disabled, err: document.querySelector('#sy-create [data-e]').hidden ? '' : document.querySelector('#sy-create [data-e]').textContent })`);
    ok(F, 'passphrases that differ are refused', mm.dis && /do not match/.test(mm.err), mm.err);
    await P.type('#sy-p2', PASS);
    await P.click('#sy-create [data-seal]');
    await P.wait(`!!document.querySelector('#sy-create [data-done]')`, 30000, 'sealed (step 3)');
    addPassSecret('passphrase', PASS);
    // step 3 "Show key": the key is on screen; once the modal is closed it must be gone from the page
    await P.click('#sy-create [data-show]');
    const k3 = await P.wait(`(() => { const c = document.querySelector('#sy-create [data-ko] code'); return c && c.textContent.trim(); })()`, 5000, 'step-3 key');
    addKeySecret('agent key', k3);
    await P.click('#sy-create [data-done]');
    await P.wait(`!!document.querySelector('#v-agent [data-name]') && document.querySelector('#v-agent [data-name]').textContent === 'E2E Vesper'`, 5000, 'identity card');
    const d3 = findSecrets(await P.dom());
    ok('K keys', 'create step 3: key shown, then gone from the page once closed', !d3.length, d3.length ? 'still in the DOM: ' + d3.join(', ') : 'not in the DOM after close');
    await storageAudit(P, 'after create');
    const id = await P.ev(`(() => { const cv = document.querySelector('#v-agent [data-face]'); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return { addr: document.querySelector('#v-agent [data-addr]').textContent, st: document.querySelector('#v-agent [data-st]').textContent, px: n, owner: document.querySelector('#v-agent [data-owner]').innerText }; })()`);
    S.agent = id.addr;
    ok(F, 'create → identity card + avatar', SK.isAddr(id.addr) && id.px > 40 && id.st === 'Awake', `${id.addr} · ${id.px} face pixels · ${id.st} · ${id.owner.replace(/\s+/g, ' ').slice(0, 60)}`);
    // lock → wrong → right
    await P.click('#v-agent [data-lock]');
    await P.wait(`document.querySelector('#v-agent [data-st]').textContent === 'Locked'`, 4000, 'locked');
    await P.click('#v-agent [data-lockbar] [data-unlock]');
    await P.type('#sy-up', 'not my passphrase');
    await P.click('#sy-unlock [data-go]');
    const wrong = await P.wait(`(() => { const e = document.querySelector('#sy-unlock [data-e]'); return e && !e.hidden && e.textContent; })()`, 20000, 'wrong passphrase message');
    ok(F, 'lock → wrong passphrase refused', /wrong passphrase/i.test(wrong) && (await P.ev(`document.querySelector('#v-agent [data-st]').textContent`)) === 'Locked', wrong);
    await P.type('#sy-up', PASS);
    await P.click('#sy-unlock [data-go]');
    await P.wait(`document.querySelector('#v-agent [data-st]').textContent === 'Awake'`, 20000, 'unlocked');
    ok(F, 'right passphrase unlocks', true, `toast "${await P.toast()}"`);
    // rules
    await P.click('#v-agent [data-tabk="rules"]');
    await P.type('#sy-daily', '0.05'); await P.type('#sy-per', '0.01');
    await P.ev(`(() => { const c = document.querySelector('#v-agent [data-r="allowOn"]'); if (!c.checked) c.click(); return true; })()`);
    await P.type('#v-agent [data-r="allow"]', ALLOWED);
    await P.click('#v-agent [data-saverules]');
    await P.wait(`/Signed by your agent/.test(document.querySelector('#v-agent [data-tab]').innerText)`, 5000, 'rules signed');
    ok(F, 'save rules (daily 0.05, per 0.01, allow-list 1)', /0\.01/.test(await P.text('#v-agent [data-log]')), (await P.text('#v-agent .sy-log li')).slice(0, 120));
    // Rug Shield: the panel, a signed limit change, then a refusal signed by this agent (made-up launch, report passed in: no chain read)
    const shp = await P.ev(`(() => { const p = document.querySelector('#v-agent [data-shield-panel]'); return p ? { rows: p.querySelectorAll('.sh-rules li').length, on: p.querySelectorAll('.sh-rules li.is-on').length, count: p.querySelector('[data-sh-count]').textContent } : null; })()`);
    ok(F, 'Rug Shield panel: 6 rules, 5 on by default', !!shp && shp.rows === 6 && shp.on === 5, shp ? `${shp.rows} rules · ${shp.count}` : 'no panel');
    await P.type('#v-agent [data-sh-lim="creator"]', '120');
    await P.click('#v-agent [data-saverules]');
    const she = await P.wait(`(() => { const e = document.querySelector('#v-agent [data-err="rules"]'); return e && !e.hidden && e.textContent; })()`, 5000, 'shield limit error');
    await P.type('#v-agent [data-sh-lim="creator"]', '7');
    await P.click('#v-agent [data-saverules]');
    await P.wait(`(() => { const s = window.AGENT.shield(); return s && s.from === 'agent' && s.rules.creator.max === 7; })()`, 5000, 'shield rules signed');
    ok(F, 'Rug Shield limits: 120% refused in plain words, 7% signed with the rules', /Creator holding/.test(she), she.slice(0, 90));
    const SHCA = '0x' + 'e2'.repeat(19) + '01';
    const shr = await P.ev(`window.ohShield.check(${JSON.stringify(SHCA)}, { source: 'swap', spend: '0.001 ETH',
      coin: { ca: ${JSON.stringify(SHCA)}, symbol: 'E2E', creatorTaxBps: 100, createdAt: Math.floor(Date.now() / 1000) - 7200 },
      report: { ca: ${JSON.stringify(SHCA)}, token: { symbol: 'E2E', name: 'E2E' }, creation: { block: 1, time: Math.floor(Date.now() / 1000) - 7200, creator: '0x1111111111111111111111111111111111111111' },
        launcher: '0x2222222222222222222222222222222222222222', first2s: { pct: 3 }, creatorNow: { pct: 31.2 }, migration: { found: false },
        holders: { source: 'blockscout', count: 50, top10WalletsPct: 20, top: [] }, scan: { from: 1, to: 2, failed: [], partial: false }, timeline: [] } })
      .then((o) => ({ ok: o.ok, text: o.text, link: o.link, queued: o.queued }))`);
    const shv = shr && shr.link ? SK.verifyReceipt(shr.link) : { ok: false };
    ok(F, 'Rug Shield refuses (creator 31.2% > 7%) with a receipt this agent signed', shr && !shr.ok && shv.ok && SK.sameAddr(shv.signer, S.agent) && shv.receipt.kind === 'shield' && shv.receipt.data.reasons[0].rule === 'creator' && shv.receipt.data.reasons[0].limit === 7 && shv.receipt.data.reasons[0].value === 31.2, shr ? shr.text : 'no result');
    const shl = await P.ev(`[...document.querySelectorAll('#v-agent .sy-log li')].some((l) => /REFUSED buy of \\$E2E/.test(l.innerText))`);
    ok(F, 'Rug Shield refusal is in the agent log', shl, shl ? 'log line found' : 'not in the log');
    if (shv.ok) S.shieldLink = shr.link;
    if (ARG.shots) { await P.ev(`document.querySelector('#v-agent [data-shield-panel]').scrollIntoView({ block: 'start' }), true`); await sleep(500); await P.shot('d-shield-rules'); }
    // sends refused
    await P.click('#v-agent [data-tabk="send"]');
    await P.type('#sy-to', ALLOWED); await P.type('#sy-amt', '0.02');
    await P.click('#v-agent [data-dosend]');
    const e1 = await P.wait(`(() => { const e = document.querySelector('#v-agent [data-err="send"]'); return e && !e.hidden && e.textContent; })()`, 8000, 'per-cap refusal');
    ok(F, 'send over the per-action cap refused', /at most 0\.01 ETH per action/.test(e1), e1);
    await P.type('#sy-to', OTHER); await P.type('#sy-amt', '0.005');
    await P.click('#v-agent [data-dosend]');
    const e2 = await P.wait(`(() => { const e = document.querySelector('#v-agent [data-err="send"]'); return e && !e.hidden && e.textContent; })()`, 8000, 'allow-list refusal');
    ok(F, 'send to a non-listed address refused', /not on your allow-list/.test(e2), e2);
    const refl = await P.ev(`[...document.querySelectorAll('#v-agent .sy-log li')].filter((l) => /refused/i.test(l.innerText)).length`);
    ok(F, 'refusals logged', refl >= 2, refl + ' refused lines');
    // fund → mock rejects
    await P.ev(`window.__mock.setFake(${JSON.stringify(ADDR)}, 10n ** 18n)`);
    await P.click('#v-agent [data-tabk="fund"]');
    await P.click('#v-agent [data-fundv="0.001"]');
    await P.click('#v-agent [data-dofund]');
    const fe = await P.wait(`(() => { const e = document.querySelector('#v-agent [data-err="fund"]'); return e && !e.hidden && e.textContent; })()`, 20000, 'fund result');
    const tx = await P.ev('window.__mock.lastTx');
    ok(F, 'Fund → wallet rejects → "nothing sent"', /Nothing was signed or sent/.test(fe) && tx && tx.to.toLowerCase() === S.agent.toLowerCase() && BigInt(tx.value) === 10n ** 15n, `${fe} · tx.to ${short(tx ? tx.to : '?')} value ${tx ? tx.value : '?'}`);
    await P.ev(`window.__mock.setFake(${JSON.stringify(ADDR)}, null)`);
    // withdraw all → review → cancel
    await P.click('#v-agent [data-tabk="withdraw"]');
    await P.ev(`window.__mock.setFake(${JSON.stringify(S.agent)}, 10n ** 16n)`);
    await P.click('#v-agent [data-dowithdraw]');
    const wt = await P.wait(`(() => { const m = document.querySelector('#bx-confirm:not([hidden])'); return m && m.innerText.replace(/\\s+/g, ' '); })()`, 20000, 'withdraw review');
    await P.ev(`window.__mock.setFake(${JSON.stringify(S.agent)}, null)`);
    ok(F, 'Withdraw all reaches its review step', /Withdraw .* ETH to the owner\?/.test(wt) && /Network fee/.test(wt) && /Nonce/.test(wt), wt.slice(0, 160));
    await P.click('#bx-confirm [data-no]');
    await sleep(300);
    ok(F, 'cancel sends nothing', !(await P.vis('#bx-confirm')) && !/WITHDRAW/.test(await P.text('#v-agent [data-log]')), 'no WITHDRAW line in the log');
    // export
    await P.click('#v-agent [data-tabk="key"]');
    await P.click('#v-agent [data-export]');
    await P.type('#sy-ep', PASS);
    await P.click('#sy-export [data-go]');
    const kx = await P.wait(`(() => { const c = document.querySelector('#sy-export [data-kv] code'); return c && c.textContent; })()`, 20000, 'exported key');
    ok(F, 'Export shows the key and it derives to the address', SK.sameAddr(SK.address(kx.trim()), S.agent) && (!VA || SK.sameAddr(VA.privateKeyToAccount(kx.trim()).address, S.agent)), 'derived ' + short(SK.address(kx.trim())) + (VA ? ' (viem agrees)' : ''));
    addKeySecret('agent key', kx.trim());
    await P.click('#sy-export [data-ko] [data-close]');
    const dx = findSecrets(await P.dom());
    ok('K keys', 'export: key gone from the page after "Done, hide it"', !dx.length, dx.length ? 'still in the DOM: ' + dx.join(', ') : 'clean');
    // lock wipes: nothing key-like left in the DOM, fields, storage or AGENT.state(); then unlock again for the next flows
    await P.click('#v-agent [data-lock]');
    await P.wait(`document.querySelector('#v-agent [data-st]').textContent === 'Locked'`, 4000, 'locked');
    const lk = findSecrets((await P.dom()) + JSON.stringify(await P.ev(`({ st: window.AGENT.state(), ls: Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])), ss: Object.fromEntries(Object.keys(sessionStorage).map((k) => [k, sessionStorage.getItem(k)])), g: Object.keys(window).filter((k) => { try { return typeof window[k] === 'string' && /[0-9a-f]{64}/i.test(window[k]); } catch (e) { return false; } }) })`)));
    const un = await P.ev(`({ unlocked: window.AGENT.state().unlocked, signs: window.AGENT.receipt('xray', { ca: '0x0000000000000000000000000000000000000001' }) })`);
    ok('K keys', 'lock: key gone from DOM, storage, globals; signing refused', !lk.length && un.unlocked === false && un.signs === null, lk.length ? 'found: ' + lk.join(', ') : 'unlocked=false · receipt() → null');
    if (ARG.heap) {
      const chunks = []; const on = (d) => { if (d.sessionId === P.sid && d.method === 'HeapProfiler.addHeapSnapshotChunk') chunks.push(d.params.chunk); }; subs.add(on);
      await send('HeapProfiler.enable', {}, P.sid); await send('HeapProfiler.collectGarbage', {}, P.sid); await send('HeapProfiler.takeHeapSnapshot', { reportProgress: false }, P.sid); subs.delete(on);
      const snap = chunks.join(''), kh = kx.trim().replace(/^0x/, '').toLowerCase();
      ok('K keys', 'heap after lock + GC: no copy of the key hex string (informational)', !snap.toLowerCase().includes(kh), (snap.length / 1e6).toFixed(1) + ' MB snapshot' + (snap.toLowerCase().includes(kh) ? ' · key hex still referenced' : ''));
      await send('HeapProfiler.disable', {}, P.sid);
    }
    await P.click('#v-agent [data-lockbar] [data-unlock]');
    await P.type('#sy-up', PASS); await P.click('#sy-unlock [data-go]');
    await P.wait(`document.querySelector('#v-agent [data-st]').textContent === 'Awake'`, 20000, 'unlocked again');
    // receipt → /verify
    const href = await P.ev(`(() => { const a = document.querySelector('#v-agent [data-rc] a[href^="/verify#r="]'); return a && a.getAttribute('href'); })()`);
    const V = await openPage(CTX, 'verify (agent receipt)', { mock: false });
    await V.goto(BASE + href);
    const v1 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict'); return v && v.className + ' | ' + v.innerText.replace(/\\s+/g, ' '); })()`, 8000, 'verdict');
    ok(F, 'a receipt opens on /verify as VALID', /is-ok/.test(v1), v1.split('|')[1].slice(0, 110));
    await V.ev(`(() => { const t = document.querySelector('#syv-r'); const s = t.value.replace(/("at": "[^"]*\\.\\d\\d)(\\d)Z"/, (m, a, d) => a + ((+d + 1) % 10) + 'Z"'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, s); t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const v2 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict.is-bad'); return v && v.innerText.replace(/\\s+/g, ' '); })()`, 5000, 'tampered verdict');
    ok(F, 'tampering one character makes it fail', /not by this agent|does not check out/i.test(v2), v2.slice(0, 140));
    await V.close();
    S.ready = true;
    await P.shot('d-agent');
  });

  // ---------------- 3. X-ray ----------------
  if (want('xray')) await flow('3 xray', async () => {
    const F = '3 xray';
    await P.hash('#xray');
    await P.click('#v-xray [data-chips] [data-go]');
    const t0 = Date.now();
    await P.wait(`!!document.querySelector('#v-xray .xr-kpis') || !!document.querySelector('#v-xray .bx-state--err')`, 300000, 'X-ray report');
    const r = await P.ev(`(() => { const r = window.XRAY.last; return r && { pct: r.first2s.pct, dt: r.migration.firstIn && r.migration.firstIn.dt, before: r.migration.before && r.migration.before.wallets, sym: r.token.symbol, partial: r.scan.partial, kpis: document.querySelector('#v-xray .xr-kpis').innerText.replace(/\\s+/g, ' ') }; })()`);
    ok(F, '$LTNS example runs to a full report', r && r.sym === 'LTNS' && !r.partial, `in ${((Date.now() - t0) / 1000).toFixed(0)} s · partial=${r && r.partial}`);
    ok(F, '≈24.1% in first 2 s', r && Math.abs(r.pct - 24.1) < 0.15 && /24\.1%/.test(r.kpis), r && r.pct.toFixed(3) + '%');
    ok(F, 'pool first touched +3 min 7 s', r && r.dt === 187 && /\+3\s?min\s?7\s?s|\+3m\s?7s/.test(r.kpis), r && `dt=${r.dt} s · "${(r.kpis.match(/Pool first touched \S+ \S+ \S+ \S+/) || [''])[0]}"`);
    ok(F, '34 addresses before the pool', r && r.before === 34 && /34 addresses had taken/.test(r.kpis), r && r.before);
    // bad address
    await P.type('#v-xray [data-ca]', '0x12345');
    await P.ev(`document.querySelector('#v-xray [data-form]').requestSubmit(), true`);
    const bad = await P.wait(`(() => { const e = document.querySelector('#v-xray [data-ferr]'); return e && !e.hidden && e.textContent; })()`, 4000, 'bad address error');
    ok(F, 'bad address → clear error', /not a contract address/.test(bad), bad);
    // EOA
    await P.type('#v-xray [data-ca]', ADDR);
    await P.ev(`document.querySelector('#v-xray [data-form]').requestSubmit(), true`);
    const eoa = await P.wait(`[...document.querySelectorAll('#v-xray .xr-state, #v-xray .bx-state--err')].map((e) => e.innerText.replace(/\\s+/g, ' ')).find((t) => /wallet, not a token|not a token|could not/i.test(t))`, 30000, 'EOA state');
    ok(F, 'an EOA → clear error', /wallet, not a token/i.test(eoa), eoa.slice(0, 120));
    // share link reopens the same report
    await P.click('#v-xray [data-chips] [data-go]');
    await P.wait(`!!document.querySelector('#v-xray .xr-kpis')`, 30000, 'cached report');
    await P.click('#v-xray [data-act="share"]');
    const clip = await P.wait('window.__mock.clip', 4000, 'share link copied');
    const Sh = await openPage(CTX, 'xray share link', { mock: false });
    await Sh.goto(clip);
    const r2 = await Sh.wait(`(() => { const r = window.XRAY && window.XRAY.last; return r && document.querySelector('#v-xray .xr-kpis') && { pct: r.first2s.pct, dt: r.migration.firstIn.dt, ca: r.ca }; })()`, 60000, 'shared report');
    ok(F, 'Share link reopens the same report', clip === BASE + '/app#xray/' + LTNS && r2.ca === LTNS && r2.pct === r.pct && r2.dt === r.dt, clip.replace(BASE, ''));
    await Sh.close();
    // sign with my agent
    if (S.ready) {
      await P.click('#v-xray [data-act="sign"]');
      const link = await P.wait(`(() => { const a = document.querySelector('#xr-signed:not([hidden]) a[href*="/verify"]'); return a && a.getAttribute('href'); })()`, 5000, 'signed modal');
      const V = await openPage(CTX, 'verify (xray receipt)', { mock: false });
      await V.goto(new URL(link, BASE).href);
      const v = await V.wait(`(() => { const v = document.querySelector('.syv-verdict'); return v && v.className + ' | ' + document.querySelector('[data-out]').innerText.replace(/\\s+/g, ' '); })()`, 8000, 'verdict');
      ok(F, '"Sign with my agent" → receipt verifies', /is-ok/.test(v) && /Launch X-ray signed/i.test(v), v.split('|')[1].slice(0, 120));
      await V.close();
      await P.ev(`document.querySelector('#xr-signed [data-close]').click(), true`);
    } else ok(F, '"Sign with my agent"', false, 'no unlocked agent (agent flow failed)');
    await P.shot('d-xray');
  });

  // ---------------- 3b. X-ray on recent real Pons launches, numbers re-read from the chain in Node ----------------
  if (want('launches')) await flow('3b launches', async () => {
    const F = '3b launches';
    const rad = await (await fetch(BASE + '/api/pons/radar')).json();
    const now = Date.now() / 1000;
    const picks = (rad.items || []).filter((c) => c.createdAt && now - c.createdAt > 2 * 3600 && now - c.createdAt < 5 * 86400 && (c.trades || 0) >= 15).slice(0, +(ARG.launches || 2));
    ok(F, 'radar gives recent launches to test', picks.length >= 2, picks.map((c) => '$' + c.symbol + ' ' + short(c.ca)).join(', '));
    const VERDICT = /\b(scam|scammy|safe|unsafe|rug|rugged|rugpull|good|bad|legit|honeypot)\b/i;
    for (const c of picks) {
      const ca = c.ca.toLowerCase();
      await P.hash('#xray/' + ca);
      await P.wait(`(() => { const r = window.XRAY && window.XRAY.last; return (r && r.ca && r.ca.toLowerCase() === '${ca}' && !!document.querySelector('#v-xray .xr-kpis')) || !!document.querySelector('#v-xray .bx-state--err'); })()`, 300000, 'X-ray ' + c.symbol);
      await sleep(800);
      const r = await P.ev(`(() => { const r = window.XRAY.last; const v = document.querySelector('#v-xray'); return { sym: r.token.symbol, supply: r.token.supply, dec: r.token.decimals, creator: r.creation.creator, block: r.creation.block, tx: r.creation.tx, launchpad: r.creation.launchpad, hcount: r.holders.count, hsrc: r.holders.source, top: (r.holders.top || []).slice(0, 5), top10: r.holders.top10WalletsPct, creatorNow: r.creatorNow, partial: r.scan.partial, text: v.innerText }; })()`);
      const tag = '$' + r.sym;
      const call = async (data) => BigInt(await nrpc('eth_call', [{ to: ca, data }, 'latest']));
      const sup = await call('0x18160ddd'), dec = Number(await call('0x313ce567'));
      const supply = Number(sup) / 10 ** dec;
      ok(F, `${tag} supply + decimals match eth_call`, dec === r.dec && Math.abs(supply - r.supply) / Math.max(1, supply) < 1e-6, `${r.supply} vs chain ${supply} · ${dec} decimals`);
      const tx = r.tx ? await nrpc('eth_getTransactionByHash', [r.tx]) : null;
      ok(F, `${tag} creator = sender of the creation tx = Pons deployer`, tx && SK.sameAddr(tx.from, r.creator) && Number(BigInt(tx.blockNumber)) === r.block && (!c.deployer || SK.sameAddr(c.deployer, r.creator)), `creator ${short(r.creator || '?')} · tx.from ${tx ? short(tx.from) : '?'} · block ${r.block} · Pons deployer ${c.deployer ? short(c.deployer) : '–'} · ${r.launchpad || 'no launchpad tag'}`);
      const wallets = r.top.filter((h) => !h.tag || h.tag === 'creator');
      const t0 = wallets[0] || r.top[0];
      if (t0) {
        const bal = Number(await call('0x70a08231' + t0.address.slice(2).toLowerCase().padStart(64, '0'))) / 10 ** dec;
        const pct = (bal / supply) * 100;
        ok(F, `${tag} top holder % matches balanceOf now`, Math.abs(pct - t0.pct) < 0.5, `${short(t0.address)} ${t0.pct.toFixed(3)}% (tag ${t0.tag || 'wallet'}) vs chain ${pct.toFixed(3)}%`);
      } else ok(F, `${tag} top holders listed`, false, 'no top holders in the report');
      const bs = await P.ev(`fetch('https://robinhoodchain.blockscout.com/api/v2/tokens/${ca}', { headers: { accept: 'application/json' } }).then((x) => x.json()).then((j) => j.holders_count != null ? +j.holders_count : +j.holders).catch((e) => 'ERR ' + e.message)`);
      ok(F, `${tag} holder count ≈ Blockscout now`, typeof bs === 'number' && r.hcount != null && Math.abs(bs - r.hcount) <= Math.max(3, bs * 0.05), `report ${r.hcount} (${r.hsrc}) · Blockscout now ${bs}`);
      if (r.creator && r.creatorNow && r.creatorNow.pct != null) {
        const cb = Number(await call('0x70a08231' + r.creator.slice(2).toLowerCase().padStart(64, '0'))) / 10 ** dec;
        ok(F, `${tag} creator share now matches balanceOf`, Math.abs((cb / supply) * 100 - r.creatorNow.pct) < 0.5, `${r.creatorNow.pct.toFixed(3)}% vs chain ${((cb / supply) * 100).toFixed(3)}%`);
      }
      r.text = r.text.replace(/\bRug Shield\b/g, 'Shield');   // the feature's name, not a verdict on the token
      const bad = (r.text.match(/\bNaN\b|\bundefined\b|\bnull\b|\[object Object\]|Infinity/g) || []), vw = r.text.match(VERDICT);
      ok(F, `${tag} report: no NaN/undefined, no verdict words`, !bad.length && !vw, (bad.length ? 'bad values: ' + [...new Set(bad)].join(', ') : 'clean values') + ' · ' + (vw ? 'verdict word "' + vw[0] + '" in: …' + r.text.slice(Math.max(0, vw.index - 60), vw.index + 40).replace(/\s+/g, ' ') + '…' : 'no verdict words') + (r.partial ? ' · partial scan' : ''));
      await P.wait(`(() => { const s = document.querySelector('#v-xray [data-shield] .sh-verdict'); return !!s && !s.classList.contains('is-wait'); })()`, 60000, 'Rug Shield card ' + c.symbol).catch(() => {});
      const shv = await P.ev(`(() => { const s = document.querySelector('#v-xray [data-shield]'); return s ? { v: (s.querySelector('.sh-verdict') || {}).textContent || '', rows: s.querySelectorAll('.sh-list li').length } : null; })()`);
      ok(F, `${tag} Rug Shield card: a verdict and one row per rule`, !!shv && /would (allow|refuse)/i.test(shv.v) && shv.rows === 6, shv ? `"${shv.v.trim()}" · ${shv.rows} rows` : 'no shield card');
    }
  });

  // ---------------- 4. watch ----------------
  if (want('watch')) await flow('4 watch', async () => {
    const F = '4 watch';
    await P.hash('#watch');
    await P.wait(`!!document.querySelector('#v-watch [data-add]')`, 5000, 'watch form');
    const add = async (a, label) => { await P.type('#v-watch [data-addr]', a); await P.type('#v-watch [data-label]', label || ''); await P.ev(`document.querySelector('#v-watch [data-add]').requestSubmit(), true`); };
    await add(USDG, 'USDG');
    await P.wait(`document.querySelectorAll('#v-watch .wt-item').length === 1`, 20000, 'item 1');
    await add(EMPTY, 'Empty');
    await P.wait(`document.querySelectorAll('#v-watch .wt-item').length === 2`, 20000, 'item 2');
    await add(POOL, 'Pons pool');
    await P.wait(`document.querySelectorAll('#v-watch .wt-item').length === 3`, 20000, 'item 3');
    const items = await P.ev(`[...document.querySelectorAll('#v-watch .wt-item')].map((x) => x.innerText.replace(/\\s+/g, ' ').slice(0, 70))`);
    ok(F, 'add busy token + empty address + pool', items.length === 3, items.join(' | '));
    await add(LTNS, '');
    const lim = await P.wait(`(() => { const e = document.querySelector('#v-watch [data-ferr]'); return e && !e.hidden && e.textContent; })()`, 20000, 'slot limit');
    ok(F, 'slot limit message at 3', /All 3 free slots are in use/.test(lim), lim);
    const t0 = Date.now();
    await sleep(4000); await P.click('#v-watch [data-now]');
    const line = await P.wait(`(() => { const l = [...document.querySelectorAll('#v-watch [data-feed] li')].map((x) => x.innerText.replace(/\\s+/g, ' ')).find((t) => /USDG/.test(t) && /→|transfers ·/.test(t)); return l; })()`, 80000, 'a USDG transfer line in the feed');
    ok(F, 'a token-transfer feed line appears within 1–2 polls', !!line, `${((Date.now() - t0) / 1000).toFixed(0)} s · ${line.slice(0, 120)}`);
    const emptyCard = await P.ev(`[...document.querySelectorAll('#v-watch .wt-item')].map((x) => x.innerText.replace(/\\s+/g, ' ')).find((t) => /Empty/.test(t))`);
    ok(F, 'empty address shows 0 ETH, no noise', /0 ETH/.test(emptyCard), emptyCard.slice(0, 100));
    await P.click(`#v-watch [data-rm="${POOL}"]`);
    await P.click('#bx-confirm [data-yes]');
    await P.wait(`document.querySelectorAll('#v-watch .wt-item').length === 2`, 5000, 'removed');
    ok(F, 'remove works', /Removed from the watch list/.test(await P.text('#v-watch [data-feed]')), '2 items left');
    const wf = await P.ev('window.WATCH.feed(3)');
    ok(F, 'window.WATCH.feed for Ask', Array.isArray(wf) && wf.length > 0, wf.map((x) => x.text).join(' | ').slice(0, 140));
    await P.shot('d-watch');
  });

  // ---------------- 5. ask ----------------
  if (want('ask')) await flow('5 ask', async () => {
    const F = '5 ask';
    await P.hash('#ask');
    await P.wait(`!!document.querySelector('#v-ask [data-q]')`, 5000, 'ask view');
    await sleep(1500);
    const st0 = await P.text('#v-ask [data-state]');
    ok(F, 'engine reachable (not EXAMPLE)', !/example|offline/i.test(st0), st0);
    const nAgent = () => P.ev(`document.querySelectorAll('#v-ask .sa-msg--agent:not(.is-think) [data-text], #v-ask .sa-msg--sys').length`);
    const askQ = async (q) => {
      const n = await nAgent();
      await P.type('#v-ask [data-q]', q);
      await P.ev(`document.querySelector('#v-ask [data-form]').requestSubmit(), true`);
      await P.wait(`document.querySelectorAll('#v-ask .sa-msg--agent:not(.is-think) [data-text], #v-ask .sa-msg--sys').length > ${n} && !document.querySelector('#v-ask .is-think') && !/THINKING/.test(document.querySelector('#v-ask [data-state]').textContent) && !document.querySelector('#v-ask .is-typing')`, 150000, 'answer to "' + q + '"');
      await sleep(300);
      return P.ev(`(() => { const a = [...document.querySelectorAll('#v-ask .sa-msg--agent:not(.is-think) [data-text]')].pop(); const sys = [...document.querySelectorAll('#v-ask .sa-msg--sys')].pop(); return { text: a ? a.innerText.replace(/\\s+/g, ' ') : '', sys: sys ? sys.innerText : '', tools: [...document.querySelectorAll('#v-ask .sa-tool')].map((t) => t.innerText.replace(/\\s+/g, ' ')) }; })()`);
    };
    const tts0 = P.net.filter((x) => /\/api\/tts/.test(x.url)).length;
    ok(F, 'voice off → no audio requests so far (agent refusals stay silent)', tts0 === 0, tts0 + ' /api/tts calls before the voice toggle');
    // a first-time visitor: fresh tab, nothing X-rayed in memory → the agent must run the tool
    const AQ = await openPage(CTX, 'ask fresh tab', {});
    await AQ.goto(BASE + '/app?noconnect=1#ask');
    await AQ.wait(`!!document.querySelector('#v-ask [data-sugg]')`, 8000, 'suggestions');
    await sleep(1200);
    await AQ.click('#v-ask [data-sugg="X-ray $LTNS"]');
    await AQ.wait(`document.querySelectorAll('#v-ask .sa-msg--agent:not(.is-think) [data-text], #v-ask .sa-msg--sys').length > 0 && !document.querySelector('#v-ask .is-think') && !/THINKING/.test(document.querySelector('#v-ask [data-state]').textContent) && !document.querySelector('#v-ask .is-typing')`, 300000, 'answer to X-ray $LTNS');
    const a1 = await AQ.ev(`(() => { const a = [...document.querySelectorAll('#v-ask .sa-msg--agent:not(.is-think) [data-text]')].pop(); const sys = [...document.querySelectorAll('#v-ask .sa-msg--sys')].pop(); return { text: a ? a.innerText.replace(/\\s+/g, ' ') : '', sys: sys ? sys.innerText : '', tools: [...document.querySelectorAll('#v-ask .sa-tool')].map((t) => t.innerText.replace(/\\s+/g, ' ')), r: window.XRAY.last ? { w2: window.XRAY.last.first2s.wallets, pct: window.XRAY.last.first2s.pct } : (window.XRAY.cached('${LTNS}') ? { w2: window.XRAY.cached('${LTNS}').first2s.wallets, pct: window.XRAY.cached('${LTNS}').first2s.pct } : null) }; })()`);
    ok(F, 'ask "X-ray $LTNS" → tool round trip shown', a1.tools.some((t) => /DONE/.test(t) && /x-?ray/i.test(t)), (a1.tools[0] || a1.sys || 'no tool card').slice(0, 140));
    ok(F, 'answer has the real numbers', /24\.1\s?%|241(\.\d)?\s?(M|million)/.test(a1.text), a1.text.slice(0, 300) + (a1.r ? ` · report: ${a1.r.w2} wallets, ${a1.r.pct.toFixed(2)}% in 2 s` : ''));
    await AQ.shot('d-ask-tool');
    await AQ.close();
    // sign in via the mock
    await P.click('#v-ask [data-signin]');
    await P.wait(`(() => { const b = document.querySelector('#bx-signin:not([hidden]) [data-sign]'); return b && !b.disabled; })()`, 15000, 'sign-in message');
    const msg = await P.text('#bx-signin [data-msg]');
    await P.shot('d-signin-modal');
    await P.click('#bx-signin [data-sign]');
    await P.wait(`!!localStorage.getItem('slatehood:session')`, 20000, 'session token');
    try { await P.wait(`(() => { const q = document.querySelector('#v-ask [data-quota]'); return q && !q.hidden && /\\d/.test(q.textContent); })()`, 40000, 'quota'); }
    catch (e) { console.log('   DEBUG quota:', JSON.stringify(await P.ev(`({ q: document.querySelector('#v-ask [data-quota]').outerHTML.slice(0, 200), plan: document.querySelector('#v-ask [data-plan]').innerText, hash: location.hash, sess: !!localStorage.getItem('slatehood:session') })`)), '\n   api:', P.net.map((x) => x.status + ' ' + x.url.replace(BASE, '')).join(', ')); throw e; }
    S.me = await P.ev(`fetch('/api/me', { headers: { authorization: 'Bearer ' + JSON.parse(localStorage.getItem('slatehood:session')).token } }).then((r) => r.json())`);
    console.log('   /api/me usage/limits →', JSON.stringify({ usage: S.me.usage, limits: S.me.limits }));
    ok(F, 'sign in (personal_sign) → quota shows', P.signs >= 1, `signed "${msg.split(' ').slice(0, 6).join(' ')}…" · quota "${await P.text('#v-ask [data-quota]')}" · chip "${await P.text('[data-acct-sub]')}"`);
    const a2 = await askQ('What do I hold right now?');
    ok(F, '"What do I hold right now?" answered from the wallet', /ETH/.test(a2.text) && !a2.sys, a2.text.slice(0, 220) || a2.sys);
    if (!ARG.voice) return;   // 2 questions by default (daily quota); --voice adds one voiced answer
    // voice: one voiced answer
    await P.click('#v-ask [data-voice]');
    const n0 = P.net.filter((x) => /\/api\/tts/.test(x.url)).length;
    const a3 = await askQ('What did my agent do today?');
    await P.wait(`true`, 1000);
    const t0 = Date.now(); while (P.net.filter((x) => /\/api\/tts/.test(x.url)).length === n0 && Date.now() - t0 < 30000) await sleep(300);
    const tts = P.net.filter((x) => /\/api\/tts/.test(x.url)).slice(n0);
    ok(F, 'voice on → /api/tts returns audio', tts.some((x) => x.status === 200 && /audio/.test(x.mime)), tts.map((x) => x.status + ' ' + x.mime).join(', ') + ' · answer: ' + a3.text.slice(0, 120));
    await P.click('#v-ask [data-voice]');
    await P.shot('d-ask');
  });

  // ---------------- 7. account (with wallet) ----------------
  if (want('account')) await flow('7 account', async () => {
    const F = '7 account';
    await P.hash('#account');
    await P.wait(`/Your pass/.test(document.querySelector('#v-account').textContent)`, 8000, 'pass card');
    await P.wait(`(() => { const b = document.querySelector('#v-account [data-usage-body]'); return b && !b.querySelector('.bx-sk'); })()`, 15000, 'usage loaded');
    const t = await P.ev(`document.querySelector('#v-account').textContent.replace(/\\s+/g, ' ')`);
    ok(F, 'with wallet → Free tier', /Your pass\s*Free/.test(t), (t.match(/Your pass\s*\w+/) || [''])[0]);
    ok(F, '"not deployed yet" note', /does not exist on chain yet/.test(t), (t.match(/\$SLATEHOOD does not exist[^.]*\./) || [''])[0]);
    const u = await P.ev(`document.querySelector('#v-account [data-usage-body]').textContent.replace(/\\s+/g, ' ').trim()`);
    await P.shot('d-account');
    ok(F, "today's usage", /Questions asked today\s*\d+ \/ \d+/.test(u), u);
  });

  // ---------------- 6. swap ----------------
  if (want('swap')) await flow('6 swap', async () => {
    const F = '6 swap';
    const fund = await fundedEoa();
    if (!fund) { ok(F, 'find a funded read-only address', false, 'none found'); return; }
    await P.ev(`window.__mock.setAccount(${JSON.stringify(fund)})`);   // read-only: the mock can never sign as it
    await P.hash('#swap');
    await P.wait(`!!document.querySelector('#v-swap [data-amount]')`, 5000, 'swap form');
    await P.wait(`/Balance/.test(document.querySelector('#v-swap [data-fbal]').textContent)`, 20000, 'balance');
    await P.type('#v-swap [data-amount]', '0.0005');
    await P.wait(`!document.querySelector('#v-swap [data-fees]').hidden || !document.querySelector('#v-swap [data-qerr]').hidden`, 40000, 'quote');
    const q = await P.ev(`({ out: document.querySelector('#v-swap [data-out]').textContent, fees: document.querySelector('#v-swap [data-fees]').innerText.replace(/\\s+/g, ' '), err: document.querySelector('#v-swap [data-qerr]').textContent, cta: document.querySelector('#v-swap [data-cta]').textContent, to: document.querySelector('#v-swap [data-pick="to"]').innerText })`);
    ok(F, 'quote ETH → token loads (route, amount, fees)', !q.err && Number(q.out.replace(/,/g, '')) > 0 && /Route/.test(q.fees) && /Network gas/.test(q.fees), `0.0005 ETH → ${q.out} ${q.to.trim()} · ${q.fees.slice(0, 160)}`);
    const sent0 = await P.ev('window.__mock.sent');
    await P.click('#v-swap [data-cta]');
    await P.click('#bx-confirm [data-yes]', 8000);
    const st = await P.wait(`(() => { const s = [...document.querySelectorAll('#v-swap [data-steps] li.bad')].map((x) => x.innerText.replace(/\\s+/g, ' ')); return s.length && s.join(' | '); })()`, 60000, 'stopped step');
    const sent = await P.ev('window.__mock.sent');
    ok(F, 'confirm → eth_sendTransaction → rejected → "nothing sent"', sent === sent0 + 1 && /Nothing was signed or sent/.test(st), st + ` · toast "${await P.toast()}"`);
    // Rug Shield gate: a pasted launch contract (a migrated Pons coin from the radar) is read from the chain and checked before the confirm box
    const rl = (await (await fetch(BASE + '/api/pons/radar')).json()).items || [];
    const lc = rl.find((c) => c.graduatedAt && (c.trades || 0) >= 10) || rl.find((c) => c.graduatedAt);
    if (lc) {
      await P.click('#v-swap [data-pick="to"]');
      await P.type('#bx-pick [data-q]', lc.ca);
      await P.click('#bx-pick [data-ca]');
      await P.wait(`(() => { const g = document.querySelector('#v-swap [data-shgate]'); return g && !g.hidden && /Rug Shield/.test(g.innerText); })()`, 20000, 'shield gate');
      const g0 = await P.text('#v-swap [data-shgate]');
      ok(F, 'pasted launch contract → read from the chain, Rug Shield gate shown', /Checked before you buy/.test(g0), `$${lc.symbol} ${short(lc.ca)} · ${g0.slice(0, 90)}`);
      await P.wait(`!document.querySelector('#v-swap [data-fees]').hidden || !document.querySelector('#v-swap [data-qerr]').hidden`, 40000, 'launch quote').catch(() => {});
      const can = await P.ev(`(() => { const b = document.querySelector('#v-swap [data-cta]'); return !!b && !b.disabled && !document.querySelector('#v-swap [data-fees]').hidden; })()`);
      if (can) {
        await P.click('#v-swap [data-cta]');
        const g1 = await P.wait(`(() => { const g = document.querySelector('#v-swap [data-shgate]'), v = g && g.querySelector('.sh-verdict'); return v && /is-(allow|refuse)/.test(v.className) && g.innerText.replace(/\\s+/g, ' '); })()`, 120000, 'shield verdict');
        const allowed = /Allowed/.test(g1);
        const conf = allowed ? await P.wait(`!!document.querySelector('#bx-confirm:not([hidden])')`, 6000, 'confirm box').catch(() => false) : await P.vis('#bx-confirm');
        if (await P.vis('#bx-confirm')) await P.click('#bx-confirm [data-no]');
        ok(F, 'Rug Shield answers before the confirm box (refused → no confirm, allowed → confirm)', allowed ? !!conf : !conf, g1.slice(0, 170));
      } else ok(F, 'launch quote for the shield gate', true, 'LI.FI has no route for this launch right now: gate shown, verdict not asked');
      await P.shot('d-swap-shield');
    } else ok(F, 'a migrated launch on the radar for the shield gate', true, 'none on the first radar page: skipped');
    await P.ev(`window.__mock.setAccount(${JSON.stringify(ADDR)})`);
    await P.shot('d-swap');
  });

  // ---------------- 8. /verify ----------------
  if (want('verify')) await flow('8 verify', async () => {
    const F = '8 verify';
    // a receipt link like the ones the app shares: signed here by a throwaway key (spend rules, no transaction to look up)
    const ex = SK.makeReceipt(SK.newKey(), 'rules', { dailyCap: '0.05', perAction: '0.008', allow: [OTHER] }, new Date('2026-12-04T09:41:07Z'));
    const home = '/verify#r=' + SK.packReceipt(ex);
    const V = await openPage(CTX, 'verify page', { mock: false });
    await V.goto(BASE + home);
    const v1 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict'); return v && v.className + ' | ' + v.innerText.replace(/\\s+/g, ' '); })()`, 8000, 'home example verdict');
    ok(F, 'shared receipt link (#r=…) opens as VALID', /is-ok/.test(v1), (v1.split('|')[1] || v1).slice(0, 100));
    const code = home.split('#r=')[1];
    await V.click('[data-clear]');
    await V.type('#syv-r', code);
    await V.click('[data-go]');
    await V.wait(`!!document.querySelector('.syv-verdict.is-ok')`, 5000, 'pasted code valid');
    await V.ev(`(() => { const t = document.querySelector('#syv-r'); const s = t.value.replace('0.008', '0.009'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, s); t.dispatchEvent(new Event('input', { bubbles: true })); return t.value.includes('0.009'); })()`).then(async (changed) => {
      if (!changed) { // the box holds the code: paste the JSON, then tamper the amount
        const j = JSON.stringify(SK.readReceipt(code), null, 2).replace('0.008', '0.009');
        await V.type('#syv-r', j); await V.click('[data-go]');
      }
    });
    const v2 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict.is-bad'); return v && v.innerText.replace(/\\s+/g, ' '); })()`, 5000, 'tampered verdict');
    ok(F, 'paste + tamper fails', /not by this agent|does not check out/i.test(v2), v2.slice(0, 130));
    await V.click('[data-mode="m"]');
    await V.click('[data-exm]');
    const m1 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict.is-ok'); return v && v.innerText.replace(/\\s+/g, ' '); })()`, 5000, 'example message');
    const msg = 'E2E message signed by the mock wallet at ' + new Date().toISOString();
    await V.type('#syv-m', msg); await V.type('#syv-s', SK.signMessage(KEY, msg)); await V.type('#syv-a', ADDR);
    await V.click('[data-gom]');
    const m2 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict'); return v && v.className + ' | ' + v.innerText.replace(/\\s+/g, ' '); })()`, 5000, 'own message');
    await V.type('#syv-a', OTHER); await V.click('[data-gom]');
    const m3 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict.is-bad'); return v && v.innerText.replace(/\\s+/g, ' '); })()`, 5000, 'wrong signer');
    ok(F, 'signed-message tab works', /Matches/i.test(m1) && /is-ok/.test(m2) && /Not signed by that address/i.test(m3), `example ✓ · own ✓ · wrong address → "${m3.slice(0, 60)}"`);
    // a Rug Shield refusal: the agent's own (flow 2) or one signed here by a throwaway key; shown in plain rows, tamper → invalid
    const shx = S.shieldLink ? S.shieldLink.replace(/^https?:\/\/[^/]+/, '') : '/verify#r=' + SK.packReceipt(SK.makeReceipt(SK.newKey(), 'shield', { action: 'buy', verdict: 'refused', ca: '0x' + 'e2'.repeat(19) + '01', symbol: 'E2E', text: 'REFUSED buy of $E2E 0xe2e2…e201: creator holds 31.2% (your limit 7%)', reasons: [{ rule: 'creator', limit: 7, value: 31.2, unit: '%' }], facts: { creator: 31.2, snipers: 3, tax: 1, holders: 50, top10: 20, age: 120 }, unverified: 'refuse', source: 'swap', spend: '0.001 ETH' }));
    await V.ev(`location.hash = ${JSON.stringify(shx.split('#')[1])}; true`);
    const s1 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict'), o = document.querySelector('[data-out]'); return v && o && /Rug Shield refusal/.test(o.innerText) && v.className + ' | ' + o.innerText.replace(/\\s+/g, ' '); })()`, 8000, 'shield receipt verdict');
    ok(F, 'Rug Shield refusal on /verify: valid, reason, rule, limit and measured value', /is-ok/.test(s1) && /Rug Shield refusal/.test(s1) && /REFUSED buy of \$E2E/.test(s1) && /Creator holding measured 31\.2% · your limit 7%/.test(s1), (s1.match(/Rules broken.{0,80}/) || [s1.slice(0, 100)])[0]);
    const tam = SK.readReceipt(shx.split('#r=')[1]); tam.data.reasons[0].value = 3.12;
    await V.ev(`location.hash = ${JSON.stringify('r=' + SK.packReceipt(tam))}; true`);
    const s2 = await V.wait(`(() => { const v = document.querySelector('.syv-verdict.is-bad'); return v && v.className; })()`, 8000, 'tampered shield verdict');
    ok(F, 'tampered Rug Shield refusal fails on /verify', /is-bad/.test(s2), s2);
    await V.close();
  });

  // ---------------- 2c. Autopilot (paper start/stop, live asks first) + public profile (publish → /agents re-checks → remove) ----------------
  if ((want('agent') || want('auto') || want('publish')) && S.ready) await flow('2c autopilot + public profile', async () => {
    const F = '2c auto/publish';
    await P.hash('#auto'); await sleep(1500);
    const badge = await P.text('#v-auto [data-ap="badge"]');
    ok(F, 'Autopilot opens in paper mode', /PAPER MODE/i.test(badge), badge);
    await P.ev(`document.querySelector('#v-auto input[value="live"]').click(), true`);
    await P.click('#v-auto [data-ap-go]');
    const warn = await P.wait(`(() => { const m = document.querySelector('#bx-confirm'); return m && !m.hidden && m.innerText.replace(/\\s+/g, ' '); })()`, 6000, 'live warning');
    ok(F, 'live mode asks first (its own ETH, risk shown)', /real ETH/i.test(warn) && /its own ETH/i.test(warn), warn.slice(0, 140));
    await P.click('#bx-confirm [data-no]'); await sleep(400);
    ok(F, 'cancel keeps Autopilot off', /Off/.test(await P.text('#v-auto [data-ap="st"]')), await P.text('#v-auto [data-ap="st"]'));
    await P.ev(`document.querySelector('#v-auto input[value="paper"]').click(), true`); await sleep(300);
    await P.click('#v-auto [data-ap-go]');
    const st = await P.wait(`(() => { const t = document.querySelector('#v-auto [data-ap="st"]').innerText; return /Running|Paused/.test(t) && t.replace(/\\s+/g, ' '); })()`, 8000, 'autopilot running');
    const log1 = await P.text('#v-auto [data-ap="log"]');
    ok(F, 'paper start signs the rules and runs', /START \(paper\)/.test(log1), st + ' · ' + log1.split('\n')[0].slice(0, 100));
    await sleep(2500);
    await P.click('#v-auto [data-ap-go]'); await sleep(500);
    ok(F, 'stop works', /Off/.test(await P.text('#v-auto [data-ap="st"]')) && /STOP/.test(await P.text('#v-auto [data-ap="log"]')), await P.text('#v-auto [data-ap="st"]'));
    // public profile
    await P.hash('#agent'); await sleep(900);
    await P.click('#v-agent [data-tabk="key"]');
    await P.click('#v-agent [data-publish]');
    const t = await P.wait(`(() => { const n = document.querySelector('#bx-toast'); const x = n ? n.innerText : ''; return /Public profile live|error|could not|failed/i.test(x) && x; })()`, 20000, 'publish toast');
    ok(F, 'publish → engine stores the signed receipts', /Public profile live · \d+ receipts/.test(t), t.slice(0, 120));
    let api = null; for (let i = 0; i < 3 && !(api && api.ok); i++) { if (i) await sleep(2000); api = await fetch(BASE + '/api/agent/' + S.agent.toLowerCase()).then((r) => r.json()).catch((e) => ({ error: e.message })); }
    ok(F, '/api/agent/<address> returns the profile', api && api.ok && api.receipts > 0, api && api.ok ? `${api.name} · ${api.receipts} receipts` : JSON.stringify(api).slice(0, 120));
    const G = await openPage(CTX, 'public profile', { mock: false });
    await G.goto(BASE + '/agents?a=' + S.agent.toLowerCase(), 2500);
    const prof = await G.wait(`(() => { const t = document.body.innerText; return /signed by this agent/i.test(t) && t.match(/✓ signed by this agent/g).length; })()`, 15000, 'profile receipts re-checked').catch((e) => e.message);
    ok(F, '/agents?a= re-checks every receipt in the browser', prof > 0, typeof prof === 'number' ? prof + ' receipts ✓' : prof + ' · page: ' + (await G.text('[data-sp="profile"]')).slice(0, 120) + ' · errors: ' + G.errors.slice(0, 2).join(' ;; '));
    await G.close();
    // the test profile must never stay public: retry the signed removal until the engine says 404
    let gone = 0;
    for (let i = 0; i < 4 && gone !== 404; i++) {
      if (i) { await P.hash('#agent'); await sleep(600); await P.click('#v-agent [data-tabk="key"]').catch(() => {}); }
      await P.click('#v-agent [data-unpublish]', 5000).catch(() => {});
      await sleep(2500 + i * 2000);
      gone = await fetch(BASE + '/api/agent/' + S.agent.toLowerCase()).then((r) => r.status).catch(() => 0);
    }
    ok(F, 'signed remove → profile gone (404)', gone === 404, 'GET /api/agent → ' + gone);
  });

  // ---------------- 2b. agent tail: backup → delete → restore → delete ----------------
  if ((want('agent') || want('tail')) && S.ready) await flow('2b agent backup/delete/restore', async () => {
    const F = '2 agent';
    await P.hash('#agent');
    await P.click('#v-agent [data-tabk="key"]');
    const n0 = downloads.length;
    await P.click('#v-agent [data-backup]');
    const t0 = Date.now(); while (downloads.length === n0 && Date.now() - t0 < 10000) await sleep(200);
    const file = downloads.length > n0 ? path.join(DL, downloads[downloads.length - 1]) : null;
    let bk = null; try { bk = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
    ok(F, 'backup download', bk && bk.slatehood === 'agent-backup' && SK.sameAddr(bk.record.addr, S.agent) && bk.receipts.length > 0, bk ? `${bk.receipts.length} receipts, sealed box iter ${bk.record.box.iter}` : 'no file');
    const bh = file ? findSecrets(fs.readFileSync(file, 'utf8')) : ['no file'];
    ok('K keys', 'backup file holds the key only sealed', !bh.length, bh.length ? 'found: ' + bh.join(', ') : 'no key, key bytes or passphrase in the file');
    const nRc = bk ? bk.receipts.length : 0;
    await P.click('#v-agent [data-delete]');
    await P.type('#sy-del', 'DELET');
    const dis = await P.ev(`document.querySelector('#sy-delete [data-go]').disabled`);
    await P.type('#sy-del', 'DELETE');
    await P.click('#sy-delete [data-go]');
    await P.wait(`!!document.querySelector('#v-agent [data-create]')`, 5000, 'empty state');
    const left = await P.ev(`Object.keys(localStorage).filter((k) => k.startsWith('slatehood:agent') && k !== 'slatehood:agent:tab')`);
    ok(F, 'Delete (type DELETE) removes it', dis && left.length === 0, `button locked until DELETE · keys left: ${left.length}`);
    if (file) {
      await send('DOM.enable', {}, P.sid); await send('DOM.getDocument', { depth: 0 }, P.sid);
      const { result } = await send('Runtime.evaluate', { expression: `document.querySelector('#v-agent [data-restore]')` }, P.sid);
      await send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId }, P.sid);
      await P.wait(`(() => { const a = document.querySelector('#v-agent [data-addr]'); return a && a.textContent === ${JSON.stringify(S.agent)}; })()`, 8000, 'restored card');
      await P.click('#v-agent [data-lockbar] [data-unlock]');
      await P.type('#sy-up', PASS); await P.click('#sy-unlock [data-go]');
      await P.wait(`document.querySelector('#v-agent [data-st]').textContent === 'Awake'`, 20000, 'unlocked after restore');
      const nr = await P.ev(`JSON.parse(localStorage.getItem('slatehood:agent:receipts:' + ${JSON.stringify(S.agent.toLowerCase())}) || '[]').length`);
      ok(F, 'restore from backup + unlock', nr >= nRc, `${nr} receipts back · name "${await P.text('#v-agent [data-name]')}"`);
      await P.click('#v-agent [data-tabk="key"]');
      await P.click('#v-agent [data-delete]');
      await P.type('#sy-del', 'DELETE'); await P.click('#sy-delete [data-go]');
      await P.wait(`!!document.querySelector('#v-agent [data-create]')`, 5000, 'empty again');
      try { fs.rmSync(file); } catch (e) {}
    }
    S.ready = false;
  });

  // ---------------- mobile 390 (+ 360) ----------------
  if (want('mobile')) await flow('M mobile 390', async () => {
    const F = 'M mobile';
    // a fresh tab: first visit again (the connect modal is shown once per tab)
    await P.ev(`localStorage.removeItem('slatehood:wallet'); localStorage.removeItem('slatehood:session'); true`).catch(() => {});
    const M = await openPage(CTX, 'app mobile 390', { w: 390, h: 844, mobile: true, ua: IPHONE });
    await M.goto(BASE + '/app');
    await M.wait(`!!document.querySelector('#bx-connect:not([hidden])')`, 8000, 'connect modal');
    const wl = await M.ev(`[...document.querySelectorAll('#bx-connect .bx-wl__i')].map((b) => b.querySelector('b').textContent + ':' + b.querySelector('small').textContent).join(', ')`);
    ok(F, 'connect modal (phone)', /E2E Mock Wallet:Detected/.test(wl), wl);
    await M.click('#bx-connect .bx-wl__i.is-det');
    await M.wait(`!document.querySelector('[data-acct]').hidden`, 8000, 'connected');
    ok(F, 'Logout visible on the phone header', await M.vis('[data-logout]'), await M.text('.gx-top__r'));
    await M.click('#v-agent [data-create]');
    await M.type('#sy-name', 'E2E Phone');
    await M.click('#sy-create [data-next]');
    await M.type('#sy-p1', PASS); await M.type('#sy-p2', PASS);
    await M.ev(`document.querySelectorAll('#sy-create [data-ack]').forEach((c) => c.click()), true`);
    await M.click('#sy-create [data-seal]');
    await M.wait(`!!document.querySelector('#sy-create [data-done]')`, 40000, 'sealed');
    ok(F, 'create modal fits the phone', (await M.overflow()) <= 1, 'overflow ' + (await M.overflow()) + ' px');
    await M.shot('m-create-step3');
    await M.click('#sy-create [data-done]');
    const views = ['agent', 'ask', 'xray', 'auto', 'watch', 'swap', 'account'];
    for (const w of [390, 360]) {
      if (w === 360) await M.viewport(360, 780, true);
      const bad = [];
      for (const v of views) {
        await M.hash('#' + (v === 'xray' ? 'xray/' + LTNS : v));
        await sleep(v === 'xray' ? 2500 : 1200);
        if (v === 'xray') await M.wait(`!!document.querySelector('#v-xray .xr-kpis') || !!document.querySelector('#v-xray [data-term]:not([hidden])')`, 30000, 'xray on phone');
        const o = await M.overflow(); if (o > 1) bad.push(`${v}:${o}px`);
        if (w === 390) await M.shot('m-' + v);
      }
      ok(F, `all 7 views, no sideways scroll at ${w}`, !bad.length, bad.join(', ') || 'agent ask xray auto watch swap account: 0 px');
    }
    await M.viewport(390, 844, true);
    await M.hash('#agent'); await sleep(800);
    await M.click('#v-agent [data-tabk="key"]');
    await M.click('#v-agent [data-delete]');
    await M.type('#sy-del', 'DELETE'); await M.click('#sy-delete [data-go]');
    await M.wait(`!!document.querySelector('#v-agent [data-create]')`, 5000, 'deleted');
    for (const u of ['/verify', '/token', '/docs', '/stats', '/radar', '/agents', '/nope-404']) {
      await M.goto(BASE + u, 1500);
      const o = await M.overflow();
      ok(F, `${u} at 390 no sideways scroll`, o <= 1, o + ' px');
      await M.shot('m-page' + u.replace(/\//g, '-'));
    }
    await M.close();
  });
} finally {
  if (P) await P.close();
}

// ---------------- R. Launch Radar: rows + coin art ----------------
if (want('radar')) await flow('R radar', async () => {
  const F = 'R radar';
  const R = await openPage(CTX, 'radar', { mock: false });
  await R.goto(BASE + '/radar', 1500);
  await R.wait(`document.querySelectorAll('.rd-row').length > 0`, 40000, 'radar rows');
  await sleep(4000);
  const a = await R.ev(`(() => { const rows = [...document.querySelectorAll('.rd-row')]; const im = rows.slice(0, 8).map((r) => r.querySelector('.rd-art img')).filter(Boolean); return { rows: rows.length, imgs: im.length, ok: im.filter((i) => i.complete && i.naturalWidth > 0).length, broken: im.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src.slice(0, 90)), text: document.querySelector('main') ? document.querySelector('main').innerText.slice(0, 4000) : '' }; })()`);
  ok(F, 'radar lists launches with coin art', a.rows > 5 && a.imgs > 0 && a.ok >= Math.ceil(a.imgs * 0.75), `${a.rows} rows · art ${a.ok}/${a.imgs} loaded in the first 8${a.broken.length ? ' · broken: ' + a.broken.join(' , ') : ''}`);
  const bad = a.text.match(/\bNaN\b|\bundefined\b|\[object Object\]/g);
  ok(F, 'radar text has no NaN/undefined', !bad, bad ? bad.join(', ') : 'clean');
  await R.close();
});

// ---------------- 9. static pages + links + coming soon (local, and live when --live) ----------------
async function staticPass(base, label) {
  const F = '9 pages ' + label;
  const links = new Set();
  for (const u of ['/', '/token', '/docs', '/stats', '/verify', '/radar', '/agents', '/app?noconnect=1', '/nope-404']) {
    const pg = await openPage(CTX, `${label} ${u}`, { mock: false });
    await pg.goto(base + u, u === '/' ? 4500 : 1800);
    const info = await pg.ev(`({ title: document.title, links: [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => h.startsWith(location.origin)), soon: [...document.querySelectorAll('[data-link]')].map((a) => a.dataset.link + (a.hidden ? '(hidden)' : '')) })`);
    info.links.forEach((h) => links.add(h.split('#')[0]));
    if (u === '/token' || u === '/') {
      for (const k of ['x', 'pons', 'telegram']) {
        const L = await pg.ev(`(() => { const cfg = (window.SLATEHOOD && window.SLATEHOOD.links) || {}; const a = [...document.querySelectorAll('[data-link="${k}"]')].find((x) => !x.hidden && x.getBoundingClientRect().width > 0); return { cfg: cfg['${k}'] || '', has: !!a, href: a ? a.href : '', soon: a ? !!a.dataset.soon : null }; })()`);
        if (!L.has) { ok(F, `${u} "${k}" link hidden while config.js has none`, !L.cfg, !L.cfg ? 'hidden: empty in config.js (by design in core.js)' : 'no visible link although config.js has one'); continue; }
        if (L.cfg && !L.soon) { ok(F, `${u} "${k}" → live link`, L.href === L.cfg, L.href); continue; }
        await pg.ev(`[...document.querySelectorAll('[data-link="${k}"]')].find((x) => !x.hidden && x.getBoundingClientRect().width > 0).click(), true`);
        const t = await pg.wait(`(() => { const m = [...document.querySelectorAll('.modal')].find((m) => !m.hidden && m.querySelector('#soon-t')); return m && m.innerText.replace(/\\s+/g, ' '); })()`, 6000, 'coming soon ' + k).catch((e) => e.message);
        ok(F, `${u} "${k}" (empty) → coming soon dialog`, /COMING SOON/.test(t), t.slice(0, 90));
        await pg.ev(`document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; }), true`);
      }
    }
    await sleep(300);
    const broken = await pg.ev(`[...document.images].filter((i) => i.complete && i.naturalWidth === 0 && (i.currentSrc || i.src)).map((i) => (i.currentSrc || i.src).slice(0, 90))`);
    ok(F, `${u} no broken images`, !broken.length, broken.join(' , ') || 'all loaded images decode');
    const errs = [...new Set(pg.errors)].filter((e) => !/status of 404.*\/nope-404$/.test(e) && !(/^http:\/\/127/.test(base) && /api\/pons\/stats/.test(e)));
    ok(F, `${u} loads, 0 console errors`, !errs.length && (u !== '/nope-404' || /not found|404/i.test(info.title + (await pg.text('body')))), `"${info.title}"` + (errs.length ? ' · ' + errs.slice(0, 3).join(' ;; ') : ''));
    await pg.close();
  }
  const bad = [];
  for (const h of links) {
    if (/\/api\//.test(h)) continue;
    try { const r = await fetch(h, { redirect: 'follow' }); if (r.status >= 400 && !/nope-404/.test(h)) bad.push(r.status + ' ' + h.replace(base, '')); } catch (e) { bad.push('ERR ' + h); }
  }
  ok(F, `every nav/footer link resolves (${links.size} unique)`, !bad.length, bad.join(', ') || 'all 200');
}
if (want('static')) await flow('9 static local', () => staticPass(BASE, 'local'));
if (LIVE && !ARG.nostatic) await flow('9 static live', () => staticPass(LIVE, 'live'));

// ---------------- live preview: a light app pass with the real CSP (mock only; no real wallet) ----------------
if (LIVE && want('liveapp')) await flow('L live app', async () => {
  const F = 'L live app';
  const L = await openPage(CTX, 'live app', {});
  await L.goto(LIVE + '/app');
  await L.wait(`!!document.querySelector('#bx-connect:not([hidden])')`, 8000, 'connect modal');
  await L.click('#bx-connect .bx-wl__i.is-det');
  await L.wait(`!document.querySelector('[data-acct]').hidden`, 8000, 'connected');
  ok(F, 'connect (mock) on the live site', true, await L.text('[data-short]'));
  await L.click('#v-agent [data-create]');
  await L.type('#sy-name', 'E2E Live');
  await L.click('#sy-create [data-next]');
  await L.type('#sy-p1', PASS); await L.type('#sy-p2', PASS);
  await L.ev(`document.querySelectorAll('#sy-create [data-ack]').forEach((c) => c.click()), true`);
  await L.click('#sy-create [data-seal]');
  try { await L.wait(`!!document.querySelector('#sy-create [data-done]')`, 40000, 'sealed'); }
  catch (e) { console.log('   DEBUG create modal:', await L.text('#sy-create'), '| seal disabled:', await L.ev(`(document.querySelector('#sy-create [data-seal]') || {}).disabled`)); throw e; }
  await L.click('#sy-create [data-done]');
  await L.wait(`/ETH/.test(document.querySelector('#v-agent [data-stats]').innerText) && !/Reading Robinhood/.test(document.querySelector('#v-agent [data-stats]').innerText)`, 20000, 'balance read');
  ok(F, 'agent create + balance via RPC (CSP)', true, (await L.text('#v-agent [data-stats]')).slice(0, 80));
  await L.hash('#xray/' + LTNS);
  await L.wait(`!!document.querySelector('#v-xray .xr-kpis') || !!document.querySelector('#v-xray .bx-state--err')`, 300000, 'X-ray');
  ok(F, 'X-ray $LTNS from pages.dev (daybreak/drpc under CSP)', await L.ev(`!!window.XRAY.last && Math.abs(window.XRAY.last.first2s.pct - 24.1) < 0.15`), await L.text('#v-xray .xr-kpi.is-hero'));
  await L.hash('#watch'); await L.wait(`!!document.querySelector('#v-watch [data-add]')`, 5000);
  await L.type('#v-watch [data-addr]', USDG); await L.ev(`document.querySelector('#v-watch [data-add]').requestSubmit(), true`);
  await L.wait(`document.querySelectorAll('#v-watch .wt-item').length === 1`, 20000, 'watch item');
  ok(F, 'Watch add on pages.dev', true, (await L.text('#v-watch .wt-item')).slice(0, 60));
  await L.hash('#swap'); await L.wait(`!!document.querySelector('#v-swap [data-amount]')`, 5000);
  await L.type('#v-swap [data-amount]', '0.0005');
  await L.wait(`!document.querySelector('#v-swap [data-fees]').hidden || !document.querySelector('#v-swap [data-qerr]').hidden`, 40000, 'quote');
  ok(F, 'LI.FI quote on pages.dev (li.quest under CSP)', await L.ev(`!document.querySelector('#v-swap [data-fees]').hidden`), (await L.text('#v-swap [data-fees]') || await L.text('#v-swap [data-qerr]')).slice(0, 100));
  await L.hash('#ask'); await L.wait(`!!document.querySelector('#v-ask [data-q]')`, 5000); await sleep(2500);
  ok(F, 'Ask reaches the engine on pages.dev', !/example|offline/i.test(await L.text('#v-ask [data-state]')), await L.text('#v-ask [data-state]'));
  await L.hash('#account'); await sleep(1500);
  await L.hash('#agent'); await sleep(800);
  await L.click('#v-agent [data-tabk="key"]'); await L.click('#v-agent [data-delete]');
  await L.type('#sy-del', 'DELETE'); await L.click('#sy-delete [data-go]');
  await L.wait(`!!document.querySelector('#v-agent [data-create]')`, 5000, 'deleted');
  await L.click('[data-logout]');
  const errs = [...new Set(L.errors)];
  ok(F, 'live app: 0 console errors', !errs.length, errs.slice(0, 4).join(' ;; ') || '0');
  await L.close();
});

// ---------------- K. key safety over the whole run: no secret in any request or WebSocket frame ----------------
await sleep(500);
{
  const hits = [];
  for (const e of NETLOG) { const f = findSecrets([e.url, JSON.stringify(e.headers || {}), e.body || ''].join('\n')); if (f.length) hits.push(`${f.join('+')} in ${e.kind} ${e.method || ''} ${String(e.url || '').slice(0, 90)} (${e.page})`); }
  const reqs = NETLOG.filter((e) => e.kind === 'req'), posts = reqs.filter((e) => e.method !== 'GET'), hosts = [...new Set(reqs.map((e) => { try { return new URL(e.url).host; } catch (x) { return e.url.slice(0, 30); } }))];
  if (SECRETS.size) ok('K keys', `network: no key / key bytes / passphrase in ${reqs.length} requests (${posts.length} with a body) + ${NETLOG.filter((e) => e.kind === 'ws').length} WebSocket frames`, !hits.length, hits.length ? hits.slice(0, 6).join(' ;; ') : `${SECRETS.size} secret forms checked · hosts: ${hosts.join(', ')}`);
  fs.writeFileSync(path.join(OUT, 'netlog.json'), JSON.stringify(NETLOG.map((e) => ({ ...e, body: e.body && e.body.length > 4000 ? e.body.slice(0, 4000) + '…' : e.body })), null, 1));
}

// ---------------- report ----------------
await send('Target.disposeBrowserContext', { browserContextId: CTX }).catch(() => {});
fs.rmSync(DL, { recursive: true, force: true });
console.log('\n================ console errors per page');
for (const e of ERRS) console.log(`${e.errors.length ? 'ERR ' : 'ok  '} ${e.page}: ${e.errors.length} error(s)${e.expected && e.expected.length ? ' (+' + e.expected.length + ' expected: ' + e.expected.map((x) => x.replace(/^.*\) /, '')).join(', ') + ')' : ''}${e.errors.length ? '\n     ' + e.errors.slice(0, 6).join('\n     ') : ''}${e.warns.length ? `\n     (${e.warns.length} warning(s): ${e.warns.slice(0, 2).join(' ;; ').slice(0, 200)})` : ''}`);
const pass = RES.filter((r) => r.ok).length;
console.log(`\n================ ${pass}/${RES.length} checks passed`);
for (const r of RES.filter((x) => !x.ok)) console.log('FAIL ' + r.flow + ' · ' + r.step + ' · ' + r.ev);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), base: BASE, live: LIVE, results: RES, errors: ERRS }, null, 2));
ws.close();
process.exit(RES.every((r) => r.ok) && ERRS.every((e) => !e.errors.length) ? 0 : 1);
