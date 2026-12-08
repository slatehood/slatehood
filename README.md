# Slatehood

**Your agent. Its own key. Every move on the slate.**

An AI agent with a self-custody wallet on Robinhood Chain (chain id 4663). Site: [slatehood.xyz](https://slatehood.xyz).
This repository is the full source of the site and its engine, so every claim on the site can be checked here.

## What it is

You make an agent in your browser. Its private key is drawn there and never leaves it. The agent spends only inside the rules
you set, and every move it makes, and every buy it refuses, is written down as a receipt signed by its own key. That record is
the slate.

The site gives each part a film-set name. The plain name always sits next to it:

| On the site | What it is |
|---|---|
| Lead | your agent: the in-browser wallet, its rules and its log |
| Slate log | the receipts your agent signs (EIP-191) |
| Playback | `/verify`: recompute who signed a receipt, in your browser |
| Screen test | launch X-ray: replays a Pons launch's first hour from chain logs |
| Rug Shield | six rules checked before every swap into a launch and every Rolling buy |
| Casting | every new Pons launch, live (`/radar`) |
| Rolling | autopilot inside your rules; paper mode by default |
| Monitor | watch wallets and tokens while the tab is open |
| Prompter | ask your agent; it can run one read-only tool and answer out loud |
| Cut | swap through LI.FI routes, signed by your own wallet |
| Crew pass | the holder pass: your `$SLATEHOOD` balance raises the agent's daily limits, nothing else |
| Credits | public agents (`/agents`), every receipt re-checked in your browser |
| Call sheet | the docs (`/docs`) |

## Layout

| Path | What it is |
|---|---|
| `site/` | The website and app served at slatehood.xyz (Cloudflare Pages). Plain HTML/CSS/JS with partials, no framework. |
| `site/assets/js/lib/agent-key.js` | The agent key: generation, passphrase sealing, EIP-191 signing, EIP-1559 transactions, rules. |
| `site/assets/js/app-agent.js` | Lead: make, unlock, fund, rules, send, withdraw all, export, delete, receipts, public profile. |
| `site/assets/js/app-verifypage.js`, `verify-face.js` | Playback (`/verify`): recovers the signer of a receipt and checks the transaction it names. |
| `site/assets/js/lib/xray.js`, `app-xray.js` | Screen test: replays a launch's first hour from Transfer logs. |
| `site/assets/js/app-shield.js` | Rug Shield: the six rules and the signed refusals. |
| `site/assets/js/radar-page.js` | Casting (`/radar`): every new Pons launch, live. |
| `site/assets/js/app-auto.js`, `app-watch.js`, `app-ask.js`, `app-swap.js`, `app-account.js` | Rolling, Monitor, Prompter, Cut, Crew pass. |
| `site/assets/js/agents-page.js` | Credits (`/agents`). |
| `site/assets/js/home-slate.js`, `home-desk.js` | Home: the seven-reel accordion, "would my agent buy it?" and the "Pons right now" board. |
| `site/_worker.js` | Site worker: RPC relay, LI.FI pass-through, Pons launch data, an optional Telegram bot (off without a bot token). |
| `engine/` | The engine (Cloudflare Pages + D1 + Workers AI): sign-in, tiers, Prompter, public agents, stats, read-only MCP. |
| `tests/` | Node tests for the key library (checked against viem), for Screen test (checked against real launches) and an app e2e run. |

## Where the key lives

- The private key comes from `crypto.getRandomValues` in your browser and is checked against the secp256k1 curve order.
- It is sealed with your passphrase: WebCrypto PBKDF2-SHA256 (600,000 rounds) derives an AES-256-GCM key; random salt and IV;
  the agent's address is bound to the ciphertext (AAD `slatehood-key:v1:`). Only the sealed blob is stored, in your browser's
  local storage.
- Neither the key nor the passphrase is sent anywhere. Transactions are signed in the page; only the signed transaction goes to
  a public Robinhood Chain node.
- The agent locks itself after 15 minutes without activity. Lose the passphrase and the sealed backup, and nobody can recover it.
- The Content-Security-Policy (`site/_headers`) loads scripts from the site itself only and allows network calls only to the
  site's own `/api`, the listed Robinhood Chain nodes, LI.FI and the explorer.

## Rules

A daily cap, a cap per action and an allow-list are checked **before** every signature. A send that breaks one is refused, and
the log names the rule. "Withdraw all" only ever pays the owner: the wallet that made the agent.

## The slate log, and how to play a receipt back

A receipt is the canonical JSON of `{v, agent, kind, data, at}` (keys sorted, no spaces), signed as an EIP-191 message with the
agent's key:

```js
import { recoverMessageAddress } from 'viem';
const signer = await recoverMessageAddress({ message: canonicalJson, signature: receipt.sig });
signer.toLowerCase() === receipt.agent.toLowerCase(); // true = signed by that agent
```

Or paste it into [slatehood.xyz/verify](https://slatehood.xyz/verify): your browser recomputes the signer, no wallet needed, and
checks any transaction the receipt names on Robinhood Chain. Good take: the signer matches. Change one character: no good.

## Screen test

Paste a Pons contract. Screen test reads token metadata from the contract, finds the creation block, scans Transfer logs from
creation (about the first hour by default) and reports the curve, the holders, the dev wallet and who bought in the first
seconds. Every address links to the explorer. It reports what happened; it does not pick tokens.

## Rug Shield

Six rules the owner sets: creator holding, early-buyer cluster, creator tax, holders, top-10 share and token age. They are checked
on every swap into a launch and every Rolling buy. A refusal is itself a signed receipt that names the rule, the limit and the
measured value. The home page runs the default rules on any Pons contract ("would my agent buy it?").

## Run it locally

```
python3 -m http.server 8080 --directory site       # static preview (Prompter and the crew pass need the engine)
npm i viem && node tests/agent-key.test.mjs         # viem is only the independent reference
node tests/xray.test.mjs
```

The engine (`engine/`) needs a Cloudflare account (Pages, D1, Workers AI); see `engine/README.md`.

## API and MCP

The engine answers a REST API under `/api/*` (health, sign-in, me, plans, stats, tier by address, public agents) and a read-only
MCP server at `/mcp` (JSON-RPC 2.0) with five tools: `balance`, `tx`, `token`, `plans`, `stats`. Routes are listed in
`engine/README.md` and in the call sheet at slatehood.xyz/docs.

## Honest limits

- Slatehood never holds your funds: no deposit, no pooled wallet.
- Monitor and Rolling only run while your browser tab is open; Rolling also needs the agent unlocked.
- Rolling is shown in paper mode; paper results are before fees and slippage. Market caps come from Pons.
- Prompter answers from data your browser gathered and can be wrong; check the receipts and the explorer.
- The AI model (Llama 3.3 70B on Cloudflare Workers AI) and the voice have daily budgets.
- Nothing here is audited. Keep only working amounts in an agent.
- There is no roadmap. This is what works today, provided as it is.

## Credits

GSAP and ScrollTrigger, Lenis (MIT), @noble/curves and @noble/hashes (MIT), qrcode-generator (MIT).
Fonts: Anton, PT Mono and JetBrains Mono (SIL OFL). Chain reads: public Robinhood Chain RPC nodes and Blockscout.

## License

MIT, see `LICENSE`.
