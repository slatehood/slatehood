/* =========================================================
   SLATEHOOD: the ONE file with token + link data. Every page reads window.SLATEHOOD
   and re-reads this file every ~15 s, so a new CA or link shows up without a reload.
   Empty ('') = "ca · soon" in the home hero, and an empty link is hidden. launch.py edits this file at launch.
   Only TRUE data. No roadmap, no launch time.
   ========================================================= */
window.SLATEHOOD = {
  name: 'Slatehood',
  ticker: 'SLATEHOOD',
  website: 'https://slatehood.xyz',
  redirectToDomain: true,    // *.pages.dev visitors go to slatehood.xyz (only once slatehood.xyz answers)
  chain: 'Robinhood Chain',
  chainId: 4663,
  launchpad: 'Pons',

  // Contract address (CA): written by launch.py AFTER the token exists. Shown ONLY in the home hero.
  contractAddress: '',

  // Launch time: shown only from launchAtFrom. UTC only.
  launchAt: 'Launch today · 18:00 UTC',       // never a launch time on the site: empty = the hero says "ca · soon"
  launchAtFrom: '2026-12-11T16:00:00Z',
  caWatchFrom: '2026-12-11T17:50:00Z',    // optional ISO time (UTC): from here for 90 min, pages re-check this file every 3 s until the CA is set

  supply: '1,000,000,000',   // the fixed supply of every Pons coin

  // Disclosure (binding project rule): EVERY wallet owned by the dev or team, including launch whitelist wallets.
  // Shown on /token. launch.py refuses to publish a CA while this list is empty.
  //   { address: '0x…', role: 'Creator' | 'Whitelist' | 'Team', rule: 'when it may sell, in plain words' }
  devWallets: [],

  // Holder pass (balance of $SLATEHOOD on Robinhood Chain, read on-chain at the moment of use)
  holderMin: 1000000,  // Holder
  proMin: 5000000,     // Pro

  // Burns: tokens a dev wallet sent to the dead/zero address, each one listed on /token with its transaction. None promised.
  burn: '0x000000000000000000000000000000000000dEaD',
  burns: [],

  links: {
    x: 'https://x.com/slatehood_xyz',   // 10 Dec: new X (old @Slatehoodxyz was suspended 9 Dec)
    telegram: 'https://t.me/slatehood',   // https://t.me/<channel> (empty = hidden); 11 Dec: channel re-made (id 6010903913)
    chat: 'https://t.me/slatehoodchat',   // Telegram community group (empty = hidden)
    github: 'https://github.com/slatehood/slatehood',     // public source code, https://github.com/<org>/<repo> (empty = hidden)
    pons: '',       // empty = automatic: https://ponsfamily.com/launchpad/<CA> once the CA exists
  },

  // Robinhood Chain (public). publicnode first: the official host is DNS-blocked by some ISPs.
  rpc: ['https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org', 'https://robinhood.daybreak-rpc.network', 'https://rpc.mainnet.chain.robinhood.com'],
  explorer: 'https://robinhoodchain.blockscout.com',
};
