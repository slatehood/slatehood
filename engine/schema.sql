-- SLATEHOOD engine, D1 database "slatehood". Applied by slatehood-tools/engine_deploy.py (idempotent).
-- D1 Free: 100k rows written / 5M rows read a day (account-wide). Small tables, few indexes.

CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);

-- sessions: wallet sign-in. A session token is HMAC-signed (no row per session); sv = session version, logout bumps it.
-- plan = cached on-chain tier read (10 min).
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, created INTEGER, sv INTEGER NOT NULL DEFAULT 0, plan TEXT);
CREATE TABLE IF NOT EXISTS wallets (addr TEXT PRIMARY KEY, acct TEXT NOT NULL, linked INTEGER);
CREATE INDEX IF NOT EXISTS wallets_acct ON wallets (acct);

-- sign-in nonces: single use, 10 min
CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, address TEXT, purpose TEXT, acct TEXT, msg TEXT, issued INTEGER);

-- daily rows: quotas q|asks|<who>|<day>, AI neurons ai|<day>, TTS calls tts|<day>, counters c|<name>|<day>. Old days are deleted.
CREATE TABLE IF NOT EXISTS usage (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, day TEXT);
CREATE INDEX IF NOT EXISTS usage_day ON usage (day);

-- public totals: asks, xrays, voices, signins
CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);

-- Ask tool round trip: one free follow-up per tool request (single use, 15 min)
CREATE TABLE IF NOT EXISTS followups (id TEXT PRIMARY KEY, who TEXT, tool TEXT, issued INTEGER);

-- public agent profiles: receipts an agent chose to publish (re-verified on the way in), one row per agent
CREATE TABLE IF NOT EXISTS pub_receipts (sig TEXT PRIMARY KEY, agent TEXT NOT NULL, kind TEXT, at INTEGER, tx INTEGER NOT NULL DEFAULT 0, json TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS pub_receipts_agent ON pub_receipts (agent, at);
CREATE TABLE IF NOT EXISTS pub_agents (agent TEXT PRIMARY KEY, name TEXT, first INTEGER, last INTEGER, n INTEGER NOT NULL DEFAULT 0, txn INTEGER NOT NULL DEFAULT 0, published INTEGER);

-- site settings read by the site worker (k = "ca": the contract address set at launch by slatehood-tools/ca_now.sh)
CREATE TABLE IF NOT EXISTS site_kv (k TEXT PRIMARY KEY, v TEXT);

-- Agent on Telegram (phase 2; written by the SITE worker, same D1): link codes, chat links, alert log. Kept identical to
-- slatehood-tools/phase2/migrate.sql (the first-time migration); see that file for what each column means.
CREATE TABLE IF NOT EXISTS tg_codes (code TEXT PRIMARY KEY, acct TEXT NOT NULL, agent TEXT NOT NULL, akey TEXT NOT NULL, issued INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tg_codes_agent ON tg_codes (agent);
CREATE TABLE IF NOT EXISTS tg_links (agent TEXT PRIMARY KEY, chat TEXT NOT NULL UNIQUE, acct TEXT NOT NULL, akey TEXT NOT NULL, uname TEXT,
  alerts INTEGER NOT NULL DEFAULT 1, linked INTEGER NOT NULL, tier TEXT, tier_at INTEGER NOT NULL DEFAULT 0, bal REAL, note_day TEXT, last_at INTEGER);
CREATE INDEX IF NOT EXISTS tg_links_acct ON tg_links (acct);
CREATE TABLE IF NOT EXISTS tg_alerts (mid TEXT PRIMARY KEY, agent TEXT NOT NULL, kind TEXT NOT NULL, hash TEXT NOT NULL, title TEXT, status TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tg_alerts_agent ON tg_alerts (agent, at);
