/* SLATEHOOD engine · base: constants, responses, rate limits, site config, Robinhood Chain reads, wallet sign-in sessions,
   plan tiers, daily quotas, public counters and the Workers AI budget. Bundled by build.py after noble.js and pure.js. */

const RPCS = ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://robinhood.daybreak-rpc.network'];
const ENGINE_ORIGIN = 'https://slatehood-engine.pages.dev';
const DAY = 86400;
const SESSION_SEC = 7 * DAY;
const LIMITS = {
  free: { asks: 15, watch: 3 },
  holder: { asks: 60, watch: 10 },
  pro: { asks: 200, watch: 25 },
};
const VISITOR = { asks: 15, watch: 3 };          // not signed in: the Free count, per connection (IP, hashed per day)
const AI_BIG = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const AI_SMALL = '@cf/meta/llama-3.1-8b-instruct-fast';
// neurons per million tokens (Workers AI price ÷ $0.011 per 1k neurons): keeps Slatehood inside the free 10k neurons a day
const NEURONS = { [AI_BIG]: [26668, 204805], [AI_SMALL]: [4119, 34868] };
const AI_DAY_BUDGET = 9000, AI_BIG_UNTIL = 6000, AI_SMALL_UNTIL = 8500;
// voices (calm, female): Deepgram Aura 2 "theia" ≈ 2.73 neurons per character, then Aura 1 "athena" ≈ 1.37.
// MeloTTS was deprecated by Cloudflare on 2026-11-20 (error 5028), so it is not in the chain; the browser's voice is the last fallback.
const TTS = [
  { model: '@cf/deepgram/aura-2-en', voice: 'theia', perChar: 2.73, until: 5000 },
  { model: '@cf/deepgram/aura-1', voice: 'athena', perChar: 1.37, until: AI_SMALL_UNTIL },
];
const ORIGINS = [/^https:\/\/(www\.)?slatehood\.xyz$/, /^https:\/\/([a-z0-9-]+\.)?slatehood\.pages\.dev$/, /^https:\/\/([a-z0-9-]+\.)?slatehood-engine\.pages\.dev$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const SITE_WORKERS = /^((www\.)?slatehood\.xyz|([a-z0-9-]+\.)?slatehood\.pages\.dev)$/;

const nowS = () => Math.floor(Date.now() / 1000);
const isoOf = (t) => (t ? new Date(t * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z') : null);
const utcDay = (t = nowS()) => new Date(t * 1000).toISOString().slice(0, 10);
const nextMidnight = (t = nowS()) => (Math.floor(t / DAY) + 1) * DAY;
const lowAddr = (a) => (typeof a === 'string' && ADDR_RE.test(a) ? a.toLowerCase() : null);
const jp = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

class HErr extends Error { constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra || {}; } }
const J = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'x-frame-options': 'DENY', ...headers },
});
const ERR = (status, code, message, extra = {}) => J({ error: { code, message, ...extra } }, status, extra.retryAfter ? { 'retry-after': String(extra.retryAfter) } : {});

// ---------------- rate limits (per isolate, in memory) ----------------
const buckets = new Map();
function limit(key, n, ms) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.reset) { b = { n: 0, reset: now + ms }; buckets.set(key, b); }
  if (++b.n > n) throw new HErr(429, 'rate_limited', 'Too many requests. Wait a moment and try again.', { retryAfter: Math.max(1, Math.ceil((b.reset - now) / 1000)) });
  if (buckets.size > 5000) for (const [k, v] of buckets) if (now > v.reset) buckets.delete(k);
}
// the site worker forwards the visitor IP in x-ow-ip; trusted only when Cloudflare's own cf-worker header names the site
function clientIp(request) {
  const fwd = request.headers.get('x-ow-ip');
  if (fwd && SITE_WORKERS.test(request.headers.get('cf-worker') || '')) return fwd.slice(0, 64);
  return request.headers.get('cf-connecting-ip') || 'local';
}

// ---------------- site config.js: CA + tier thresholds (cached 60 s) ----------------
let cfgMemo = { t: 0, v: null };
async function siteCfg(env) {
  if (cfgMemo.v && Date.now() - cfgMemo.t < 60000) return cfgMemo.v;
  const urls = String(env.CONFIG_URL || 'https://slatehood.pages.dev/config.js').split(',').map((s) => s.trim()).filter(Boolean);
  let v = null;
  for (const u of urls) {
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 5000);
      const r = await fetch(u, { headers: { accept: 'text/javascript' }, signal: ctl.signal, cf: { cacheTtl: 30 } });
      clearTimeout(timer);
      if (!r.ok) continue;
      const s = await r.text();
      if (!/window\.SLATEHOOD\s*=/.test(s)) continue;
      const str = (k) => { const m = s.match(new RegExp('\\b' + k + "\\s*:\\s*['\"`]([^'\"`]*)['\"`]")); return m ? m[1] : ''; };
      const numv = (k, d) => { const m = s.match(new RegExp('\\b' + k + '\\s*:\\s*([0-9_e.]+)')); const n = m ? Number(m[1].replace(/_/g, '')) : NaN; return isFinite(n) && n > 0 ? n : d; };
      v = { ca: lowAddr(str('contractAddress')) || '', holderMin: numv('holderMin', 1e6), proMin: numv('proMin', 5e6), src: u };
      break;
    } catch (e) {}
  }
  if (!v) v = cfgMemo.v || { ca: '', holderMin: 1e6, proMin: 5e6, src: null };
  if (env.CA_OVERRIDE) v = { ...v, ca: env.CA_OVERRIDE === 'none' ? '' : lowAddr(env.CA_OVERRIDE) || '' };
  cfgMemo = { t: Date.now(), v };
  return v;
}

// ---------------- Robinhood Chain RPC ----------------
async function rpcBatch(calls, o = {}) {
  for (const u of RPCS) {
    try {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), o.timeout || 8000);
      const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ctl.signal, body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c.method, params: c.params }))) });
      clearTimeout(timer);
      const j = await r.json();
      if (Array.isArray(j)) {
        const out = new Array(calls.length).fill(undefined);
        for (const x of j) if (x && x.id != null) out[x.id] = x.error ? undefined : x.result;
        if (o.partial ? out.some((x) => x !== undefined) : out.every((x) => x !== undefined)) return { out, rpc: u };
      }
    } catch (e) {}
  }
  throw new HErr(502, 'upstream', 'Robinhood Chain RPC did not answer. Try again in a minute.');
}
const pad32 = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const bigOf = (h) => { try { return h && h !== '0x' ? BigInt(h) : 0n; } catch (e) { return 0n; } };
function units(raw, dec) {
  const d = 10n ** BigInt(dec), whole = raw / d, frac = (raw % d).toString().padStart(dec, '0').slice(0, 6).replace(/0+$/, '');
  return Number(whole.toString() + (frac ? '.' + frac : ''));
}
// sums $SLATEHOOD balanceOf over the account's wallets → plan. Cached in accounts.plan for 10 min.
async function readPlan(env, wallets) {
  const cfg = await siteCfg(env);
  const base = { holderMin: cfg.holderMin, proMin: cfg.proMin, ca: cfg.ca, readAt: nowS(), refreshAfter: nowS() + 600 };
  if (!cfg.ca) return { ...base, tier: 'free', balance: 0, live: false, perWallet: wallets.map((a) => ({ address: a, balance: 0 })), note: 'The $SLATEHOOD contract is not deployed yet, so every account is on Free.' };
  const calls = wallets.map((a) => ({ method: 'eth_call', params: [{ to: cfg.ca, data: '0x70a08231' + pad32(a) }, 'latest'] }));
  calls.push({ method: 'eth_call', params: [{ to: cfg.ca, data: '0x313ce567' }, 'latest'] }, { method: 'eth_blockNumber', params: [] });
  const { out, rpc } = await rpcBatch(calls);
  const dec = Number(bigOf(out[wallets.length])) || 18, block = Number(bigOf(out[wallets.length + 1]));
  let sum = 0n;
  const perWallet = wallets.map((a, i) => { const raw = bigOf(out[i]); sum += raw; return { address: a, balance: units(raw, dec) }; });
  const bal = units(sum, dec);
  const tier = bal >= cfg.proMin ? 'pro' : bal >= cfg.holderMin ? 'holder' : 'free';
  return { ...base, tier, balance: bal, live: true, perWallet, block, rpc, decimals: dec, note: 'Your $SLATEHOOD balance summed over your linked wallets, read on Robinhood Chain with balanceOf.' };
}

// ---------------- auth: personal_sign + HMAC session ----------------
function recoverSigner(msg, sig) {
  const N = globalThis.QHNoble;
  const bytes = new TextEncoder().encode(msg);
  const prefix = new TextEncoder().encode('\x19Ethereum Signed Message:\n' + bytes.length);
  const hash = N.keccak_256(N.concatBytes(prefix, bytes));
  const s = String(sig).replace(/^0x/, '');
  if (!/^[0-9a-fA-F]{130}$/.test(s)) throw new HErr(400, 'bad_signature', 'The signature must be 65 bytes of hex.');
  let v = parseInt(s.slice(128, 130), 16); if (v >= 27) v -= 27;
  if (v !== 0 && v !== 1) throw new HErr(400, 'bad_signature', 'The signature recovery byte is not valid.');
  const pub = N.secp256k1.Signature.fromCompact(s.slice(0, 128)).addRecoveryBit(v).recoverPublicKey(hash).toRawBytes(false);
  return '0x' + N.bytesToHex(N.keccak_256(pub.slice(1)).slice(-20));
}
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ub64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function hmacKey(env) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) throw new HErr(503, 'auth_not_configured', 'Sign-in is not configured on the engine yet.');
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function issueToken(env, acct, addr, sv) {
  const now = nowS(), body = b64u(new TextEncoder().encode(JSON.stringify({ a: acct, w: addr, v: sv, iat: now, exp: now + SESSION_SEC })));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(env), new TextEncoder().encode('sy1.' + body)));
  return { token: 'sy1.' + body + '.' + b64u(mac), exp: now + SESSION_SEC };
}
// → { acct, addr, exp } or throws 401. optional=true returns null when no token is sent.
async function session(env, request, optional) {
  const h = request.headers.get('authorization') || '';
  if (!h && optional) return null;
  const m = h.match(/^Bearer\s+(sy1\.[A-Za-z0-9_-]{10,600}\.[A-Za-z0-9_-]{20,80})$/);
  if (!m) throw new HErr(401, 'unauthorized', 'Sign in with your wallet first.');
  const [, body, mac] = m[1].split('.');
  let ok = false;
  try { ok = await crypto.subtle.verify('HMAC', await hmacKey(env), ub64u(mac), new TextEncoder().encode('sy1.' + body)); } catch (e) { if (e instanceof HErr) throw e; }
  if (!ok) throw new HErr(401, 'unauthorized', 'This session is not valid. Sign in again.');
  const p = jp(new TextDecoder().decode(ub64u(body)), null);
  if (!p || !p.a || !lowAddr(p.w) || !(p.exp > nowS())) throw new HErr(401, 'session_expired', 'Your session has expired. Sign in again.');
  const row = await env.DB.prepare('SELECT sv FROM accounts WHERE id = ?').bind(p.a).first();
  if (!row || row.sv !== p.v) throw new HErr(401, 'session_expired', 'You signed out. Sign in again.');
  return { acct: p.a, addr: p.w, exp: p.exp };
}
async function walletsOf(env, acct) {
  return ((await env.DB.prepare('SELECT addr, linked FROM wallets WHERE acct = ? ORDER BY linked').bind(acct).all()).results || []);
}
// plan of an account (cached 10 min in accounts.plan; force = read now)
async function planOf(env, acct, force) {
  const row = await env.DB.prepare('SELECT plan FROM accounts WHERE id = ?').bind(acct).first();
  const cached = row && jp(row.plan, null);
  const cfg = await siteCfg(env);
  if (!force && cached && cached.refreshAfter > nowS() && cached.ca === cfg.ca && cached.holderMin === cfg.holderMin && cached.proMin === cfg.proMin) return cached;
  const ws = (await walletsOf(env, acct)).map((w) => w.addr);
  let p;
  try { p = await readPlan(env, ws); }
  catch (e) { if (cached) return { ...cached, stale: true }; throw e; }
  await env.DB.prepare('UPDATE accounts SET plan = ? WHERE id = ?').bind(JSON.stringify(p), acct).run();
  return p;
}

// ---------------- quotas (D1, per UTC day) ----------------
async function visitorKey(env, request) {
  const h = await sha256hex(clientIp(request) + '|' + utcDay() + '|' + (env.SESSION_SECRET || 'agent'));
  return 'v:' + h.slice(0, 16);
}
// who is asking: { s, key, plan, limits }
async function whoFor(env, request) {
  const s = await session(env, request, true);
  if (s) { const p = await planOf(env, s.acct).catch(() => ({ tier: 'free' })); return { s, key: 'a:' + s.acct, plan: p.tier, limits: LIMITS[p.tier] || LIMITS.free }; }
  return { s: null, key: await visitorKey(env, request), plan: 'visitor', limits: VISITOR };
}
const PLAN_NAME = { free: 'Free', holder: 'Holder', pro: 'Pro', visitor: 'Free (not signed in)' };
async function quotaMsg(env, who, lim) {
  if (who.plan === 'visitor') return `That is today's ${lim} questions for this connection. Sign in with your wallet for your own count, or come back after 00:00 UTC.`;
  const cfg = await siteCfg(env).catch(() => ({ ca: '' }));
  const more = cfg.ca && who.plan !== 'pro' ? ` Holding $SLATEHOOD raises it to ${who.plan === 'free' ? LIMITS.holder.asks + ' (Holder) or ' + LIMITS.pro.asks + ' (Pro)' : LIMITS.pro.asks + ' (Pro)'}.` : '';
  return `That is today's ${lim} questions on ${PLAN_NAME[who.plan] || who.plan}. The count resets at 00:00 UTC.${more}`;
}
async function useQuota(env, who, kind) {
  const lim = who.limits[kind] || 0, day = utcDay();
  const k = `q|${kind}|${who.key}|${day}`;
  const r = await env.DB.prepare('INSERT INTO usage (k, n, day) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind(k, day).first();
  const used = r ? r.n : 1;
  const quota = { plan: who.plan, used: Math.min(used, lim), limit: lim, left: Math.max(0, lim - used), resetsAt: nextMidnight() };
  if (used > lim) throw new HErr(429, 'quota', await quotaMsg(env, who, lim), { limit: lim, used: lim, plan: who.plan, resetsAt: quota.resetsAt, retryAfter: nextMidnight() - nowS(), signIn: who.plan === 'visitor' });
  return quota;
}
async function quotaNow(env, who, kind) {
  const lim = who.limits[kind] || 0;
  const r = await env.DB.prepare('SELECT n FROM usage WHERE k = ?').bind(`q|${kind}|${who.key}|${utcDay()}`).first();
  const used = Math.min(lim, r ? r.n : 0);
  return { plan: who.plan, used, limit: lim, left: Math.max(0, lim - used), resetsAt: nextMidnight() };
}

// ---------------- public counters (asks answered, X-rays explained, voices played) ----------------
const COUNTERS = ['asks', 'xrays', 'voices', 'signins'];
function bump(env, ctx, names) {
  const day = utcDay(), list = names.filter((n) => COUNTERS.includes(n));
  if (!list.length) return;
  const st = [];
  for (const n of list) {
    st.push(env.DB.prepare('INSERT INTO counters (k, n) VALUES (?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1').bind(n));
    st.push(env.DB.prepare('INSERT INTO usage (k, n, day) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1').bind(`c|${n}|${day}`, day));
  }
  const p = env.DB.batch(st).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(p); else return p;
}

// ---------------- Workers AI (budgeted) ----------------
const aiState = { downUntil: 0 };
async function aiSpent(env) { const r = await env.DB.prepare('SELECT n FROM usage WHERE k = ?').bind('ai|' + utcDay()).first(); return r ? r.n : 0; }
async function aiAdd(env, n) { const day = utcDay(); await env.DB.prepare('INSERT INTO usage (k, n, day) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET n = n + excluded.n').bind('ai|' + day, Math.max(1, Math.round(n)), day).run().catch(() => {}); }
const aiOutOfAllocation = (e) => /4006|daily free allocation|neurons|exceeded/i.test(String((e && e.message) || e));
// runs a chat model; prefers the 70B while the day's budget allows. → { text, model } or null
async function aiChat(env, messages, o = {}) {
  if (!env.AI || Date.now() < aiState.downUntil) return null;
  const spent = await aiSpent(env);
  if (spent >= AI_SMALL_UNTIL) return null;
  const models = o.small || env.AI_FORCE_SMALL === '1' || spent >= AI_BIG_UNTIL ? [AI_SMALL] : [AI_BIG, AI_SMALL];   // AI_FORCE_SMALL: test switch for the fallback
  for (const model of models) {
    try {
      const r = await env.AI.run(model, { messages, max_tokens: o.maxTokens || 260, temperature: o.temperature == null ? 0.3 : o.temperature });
      const text = r && (typeof r.response === 'string' ? r.response : r.response != null ? JSON.stringify(r.response) : '');
      const u = (r && r.usage) || {}, [pi, po] = NEURONS[model];
      await aiAdd(env, ((u.prompt_tokens || 1500) * pi + (u.completion_tokens || 200) * po) / 1e6);
      if (text && text.trim()) return { text: text.trim(), model };
    } catch (e) {
      if (aiOutOfAllocation(e)) { aiState.downUntil = Date.now() + 10 * 60000; return null; }
    }
  }
  return null;
}
