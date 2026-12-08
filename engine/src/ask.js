/* SLATEHOOD engine · Ask (the owner's agent answers from the data the browser gathered, may request ONE read-only tool that the
   browser runs) and TTS (the agent's voice, edge-cached by text hash). */

function agentVoice(name) {
  return `You are ${name}, an AI agent on Robinhood Chain (chain id 4663). You have your own self-custody wallet; its key is encrypted in your owner's browser and never leaves it. You act only under the rules your owner sets, and you sign a receipt for everything you do. You are talking to your owner; when they say "my agent" they mean you. context.agent is you (its activity is what you did), context.wallet is your owner's connected wallet. Speak as yourself: "I", "me", "my wallet"; call your owner "you". Never say "my agent", "the agent" or "the owner".
What you can do: X-ray any token launch on Robinhood Chain, read balances and transactions, check a wallet's open token approvals, watch wallets, and tell your owner what you did and what you hold. In plain answers never mention tool names, JSON or "the context": just say what you see.
Voice: first person, calm, precise, short. English. 1 to 4 sentences, under 600 characters, plain text only: no markdown, no lists, no emojis, no hashtags, no exclamation marks.
Facts: answer ONLY from the JSON context and this conversation. Every number, name, address, time and amount you say must appear there. A field that is absent is unknown: say you cannot see it, never guess it, never write null, undefined or NaN. Short addresses as 0x1234…abcd. Times are UTC.
Never predict prices or say whether anything will go up or down. Never tell anyone to buy, sell or hold. If asked, say in a few words that you don't predict prices or pick trades, then give what the data shows. Never add disclaimers or warnings such as "not financial advice", "do your own research" or "consult an advisor". Describe what the data shows in plain words, without verdict words like scam, rug or safe.
If the question is not about your owner's agent, wallets, tokens or transactions on Robinhood Chain, answer in one polite sentence and say what you can do.`;
}
const TOOL_RULES = `Tools you can ask your owner's browser to run (read-only, nothing is signed or sent):
- xray {"ca":"0x…"}: X-ray a token launch on Robinhood Chain: creation time, first-seconds buyers, the creator's own buy, migration to a pool, top holders.
- balance {"address":"0x…","token":"0x… (optional)"}: ETH balance of an address, plus one token balance if a token is given.
- tx {"hash":"0x…"}: a transaction's status, block, time, value, fee and token transfers.
- approvals {"address":"0x…"}: token approvals that address gave in its recent transactions and which are still open.
If you need one of them to answer, reply with ONLY one JSON object and nothing else, for example {"tool":"xray","args":{"ca":"0x6c29b040f7d139c93d22f8d6e29b1528e3ca4bf9"}}. Use only an address or hash that appears in the question or the context. Do not ask for a tool whose result is already in the context: answer from it.`;
const TOOL_DONE = `Your tool already ran: its result is context.toolResult (if it has an error field, say plainly that the check did not work and why). Answer now in plain text, in natural sentences: start with what matters most for the question and quote the key figures that are in the result (for a launch, when present: share of supply bought in the first seconds and by how many wallets, the creator's own buy, time to the pool). A figure that is not in the result is unknown: leave it out, never fill it in, not even with zero. End with one plain sentence on what the figures show. Do not ask for another tool.`;
const TOOL_SAY = {
  xray: (a) => `I'll X-ray ${shortA(a.ca)} on Robinhood Chain.`,
  balance: (a) => `I'll read the balance of ${shortA(a.address)}.`,
  tx: (a) => `I'll read transaction ${shortA(a.hash)}.`,
  approvals: (a) => `I'll look for open token approvals from ${shortA(a.address)}.`,
};

// answer without the model (AI budget used up or unavailable): only what the data says, labelled model "none"
function factsOnly(ctx, q) {
  const tr = ctx.toolResult;
  if (tr && tr.error) return `The ${tr.tool || 'check'} did not work: ${String(tr.error).slice(0, 160)}`;
  if (tr && typeof tr.summary === 'string') return tr.summary.slice(0, 600);
  if (tr && Array.isArray(tr.findings) && tr.findings.length) return tr.findings.slice(0, 3).map(String).join(' ').slice(0, 600);
  if (ctx.xray && typeof ctx.xray.summary === 'string' && /x-?ray|launch|token|scan/i.test(q)) return ctx.xray.summary.slice(0, 600);
  return "I can't think out loud right now: today's AI budget on this engine is used up. The data I gathered is on your screen, and full answers are back at 00:00 UTC.";
}

function historyOf(h) {
  if (!Array.isArray(h)) return [];
  return h.slice(-6).map((m) => {
    const role = m && (m.role === 'user' ? 'user' : m.role === 'agent' || m.role === 'assistant' ? 'assistant' : null);
    const text = m && String(m.text || m.content || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
    return role && text && !looksLikeTool(text) ? { role, content: text } : null;
  }).filter(Boolean);
}

async function useFollowup(env, id, who) {
  if (!/^[0-9a-f]{24}$/.test(String(id || ''))) return null;
  const row = await env.DB.prepare('DELETE FROM followups WHERE id = ? RETURNING who, tool, issued').bind(id).first().catch(() => null);
  if (!row || row.who !== who.key || nowS() - row.issued > 900) return null;
  return row;
}

async function apiAsk(env, request, body, ctx) {
  limit('ask|' + clientIp(request), 12, 60000);
  const q = String((body && (body.question || body.q)) || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (q.length < 2) throw new HErr(400, 'bad_question', 'Ask your agent something (2 to 500 characters).');
  const who = await whoFor(env, request);
  const raw = body && body.context && typeof body.context === 'object' && !Array.isArray(body.context) ? body.context : {};
  const hasTool = raw.toolResult && typeof raw.toolResult === 'object';
  // round 2 (a tool result is attached): the follow-up ticket from round 1 makes it free; without one it counts as a question
  const fu = hasTool && body.followup ? await useFollowup(env, body.followup, who) : null;
  const quota = fu ? await quotaNow(env, who, 'asks') : await useQuota(env, who, 'asks');
  const round = hasTool ? 2 : 1;

  const { value: context, json: ctxJson, trimmed } = fit(raw, 7000);
  const name = (context.agent && typeof context.agent.name === 'string' && context.agent.name.replace(/[^\w .'-]/g, '').slice(0, 24).trim()) || 'your agent';
  const out = { answer: null, tool: null, round, model: null, quota, trimmed: trimmed || undefined };
  // "X-rays explained": an answer built on an X-ray the tool just ran, or on the last X-ray when the question is about it
  const xrayed = !!((context.toolResult && context.toolResult.tool === 'xray' && !context.toolResult.error) || (context.xray && /x-?ray|launch|token|scan|holder|snip|bundl|creator|migrat|first (buy|second|block)/i.test(q)));

  // 1. clear requests go straight to their tool (no model call)
  if (round === 1) {
    const t = routeTool(q, context);
    if (t) return await toolReply(env, out, t, who, 'route');
  }
  // 2. the model
  const hist = historyOf(body && body.history);
  const nowLine = `Now: ${isoOf(nowS())} (UTC).`;
  const sys = agentVoice(name) + '\n' + (round === 1 ? TOOL_RULES : TOOL_DONE) + '\n' + nowLine;
  const user = `Context (JSON, gathered by your owner's browser):\n${ctxJson}\n\nQuestion: ${q}`;
  const msgs = [{ role: 'system', content: sys }, ...hist, { role: 'user', content: user }];
  let ai = await aiChat(env, msgs, { maxTokens: 240, temperature: 0.3 });
  if (ai) {
    out.model = ai.model;
    const t = parseTool(ai.text);
    if (t && round === 1) return await toolReply(env, out, t, who, ai.model);
    let answer = looksLikeTool(ai.text) ? '' : cleanAnswer(ai.text);
    const source = ctxJson + ' ' + q + ' ' + hist.map((m) => m.content).join(' ') + ' 4663 ' + nowLine;
    let bad = answer ? unknownNumbers(answer, source) : [];
    if (!answer || bad.length) {
      out.retry = bad.length ? { numbersNotInContext: bad.slice(0, 5) } : { reason: 'empty' };
      // one stricter retry: same facts, temperature 0, told which numbers were not in the context
      const fix = bad.length ? `Your last answer used numbers that are not in the context (${bad.slice(0, 5).join(', ')}). Answer again using only numbers from the context.` : 'Answer in plain text, not JSON.';
      const ai2 = await aiChat(env, [...msgs, { role: 'assistant', content: ai.text.slice(0, 600) }, { role: 'user', content: fix }], { maxTokens: 240, temperature: 0 });
      if (ai2) {
        const a2 = looksLikeTool(ai2.text) ? '' : cleanAnswer(ai2.text);
        const b2 = a2 ? unknownNumbers(a2, source) : ['?'];
        if (a2 && !b2.length) { answer = a2; bad = []; out.model = ai2.model; }
      }
      if (bad.length || !answer) { answer = "I can only speak to what I can see, and that figure isn't in it. I can X-ray a token, read a balance or a transaction, or check open approvals to get the real numbers."; out.checked = 'numbers_not_in_context'; }
    }
    out.answer = answer;
  } else {
    out.answer = factsOnly(context, q);
    out.model = 'none';
  }
  bump(env, ctx, xrayed ? ['asks', 'xrays'] : ['asks']);
  return out;
}
async function toolReply(env, out, t, who, model) {
  const id = randHex(12);
  await env.DB.prepare('INSERT INTO followups (id, who, tool, issued) VALUES (?, ?, ?, ?)').bind(id, who.key, t.tool, nowS()).run();
  if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM followups WHERE issued < ?').bind(nowS() - 3600).run().catch(() => {});
  return { ...out, tool: t, followup: id, say: TOOL_SAY[t.tool](t.args), model };
}

// ---------------- TTS ----------------
function b64bytes(s) { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function ttsBytes(env, v, text) {
  const input = { text, speaker: v.voice, encoding: 'mp3' };
  const r = await env.AI.run(v.model, input);
  if (!r) return null;
  if (r instanceof ArrayBuffer) return new Uint8Array(r);
  if (r instanceof Uint8Array) return r;
  if (typeof ReadableStream !== 'undefined' && r instanceof ReadableStream) return new Uint8Array(await new Response(r).arrayBuffer());
  if (r instanceof Response) return new Uint8Array(await r.arrayBuffer());
  if (typeof r.audio === 'string') return b64bytes(r.audio);
  return null;
}
function audioType(b) {
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return 'audio/wav';
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67) return 'audio/ogg';
  return 'application/octet-stream';
}
async function apiTts(env, request, body, ctx) {
  limit('tts|' + clientIp(request), 20, 60000);
  const text = speakable(body && body.text, 360);
  if (text.length < 2) throw new HErr(400, 'bad_text', 'Send text to speak (2 to 360 characters are spoken).');
  if (!env.AI) throw new HErr(503, 'tts_unavailable', 'Voice is not available. Your browser can read it instead.');
  const want = body && body.model ? TTS.filter((v) => v.model === body.model) : TTS;
  // cached voices first, any model in the chain (a cache hit costs nothing)
  for (const v of want) {
    const key = new Request(ENGINE_ORIGIN + '/__tts/' + (await sha256hex(v.model + '|' + v.voice + '|v1|' + text)));
    const hit = await caches.default.match(key).catch(() => null);
    if (hit) { const h = new Response(hit.body, hit); h.headers.set('x-cache', 'hit'); bump(env, ctx, ['voices']); return h; }
  }
  const day = utcDay();
  const used = await env.DB.prepare('INSERT INTO usage (k, n, day) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n').bind('tts|' + day, day).first();
  if (used && used.n > 1500) throw new HErr(503, 'tts_unavailable', 'Your agent has spoken enough for today. Your browser can read it instead.', { retryAfter: nextMidnight() - nowS() });
  const spent = Date.now() < aiState.downUntil ? Infinity : await aiSpent(env);
  const tried = [];
  for (const v of want) {
    const cost = Math.max(1, text.length * v.perChar);
    if (spent + cost > v.until) { tried.push({ voice: v.model.split('/').pop(), skipped: 'daily budget' }); continue; }
    try {
      const b = await ttsBytes(env, v, text);
      if (!b || b.length < 200) { tried.push({ voice: v.model.split('/').pop(), error: 'no audio' }); continue; }
      const res = new Response(b, { headers: { 'content-type': audioType(b), 'cache-control': 'public, max-age=604800', 'x-slatehood-voice': v.model.split('/').pop() + ':' + v.voice, 'x-content-type-options': 'nosniff' } });
      const key = new Request(ENGINE_ORIGIN + '/__tts/' + (await sha256hex(v.model + '|' + v.voice + '|v1|' + text)));
      ctx.waitUntil(caches.default.put(key, res.clone()).catch(() => {}));
      ctx.waitUntil(aiAdd(env, cost));
      bump(env, ctx, ['voices']);
      return res;
    } catch (e) {
      tried.push({ voice: v.model.split('/').pop(), error: 'failed' });
      if (aiOutOfAllocation(e)) { aiState.downUntil = Date.now() + 10 * 60000; break; }
    }
  }
  throw new HErr(503, 'tts_unavailable', 'Voice is not available right now. Your browser can read it instead.', { retryAfter: 600, tried });
}
