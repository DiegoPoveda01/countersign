// Testnet run of sdk/scripts/demo.ts (19 Dec 2026), copied from evidence/testnet.json.
// `npm run verify` in sdk/ re-checks every value against the network.
export const NETWORK = "testnet";
export const VAULT_ID = "CAINXI2O4W47IYIT77QJP66MVR2XW6RI4OM5E6TWUVDNXLWBSF5Y2QQ7";

export const txUrl = (hash: string) => `https://stellar.expert/explorer/${NETWORK}/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/${NETWORK}/contract/${id}`;
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-4)}`;

export const DEPOSITS = [
  { customer: 1001, amount: "5.0000000", hash: "3f6b46674bab00b125f056197dd586cff6d91d2979b0f68c262ac426c10d1c9a" },
  { customer: 1002, amount: "10.0000000", hash: "93968486c01eb5fd0faf6ee14cdd8fa76a78dbf79c0bbfaf394c210fdb2c5e62" },
  { customer: 1003, amount: "3.0000000", hash: "b58361214c1e94e574f2e32daef0c99b1f43132b344610711768c627c70d0eb2" },
];

export const HYBRID_WITHDRAWAL = {
  amount: "2.0000000",
  hash: "7feac8e7da69dea50313f23d7cfbb7f7a398273a2cdde0a7edaab1f8e7322eea",
};

// Policy set at deploy: 5 XLM a day, only the treasury, 24 h before any loosening applies.
export const POLICY = {
  dailyLimit: 50_000_000n,
  delayHours: 24,
  treasury: "GBENJM2HYQ2L7MZKQW3LNHX6EAMAHO3C33GMEHAJDSKYQMWKJ6I4R5AL",
  guardian: "GDT7TAYX7WWDSEC6B36OOG5O2OVAG2QMD5P5EELBSHFIA3QUYPXEL37I",
  recovery: "GDY4LYUDHD7RYAKPKBDCP5ICIKKGCK4HEQHX2P7UKPEVWKQMXERJF46T",
};

// What the policy walkthrough did on chain, in order.
export const ACTIONS = [
  { what: "Allow a new destination", result: "pending 24 h", tone: "amber", hash: "909ac7186e9fbaa2c1a6aff5556fb37b50f3814e2cda28572b7e7c922f5b64d6" },
  { what: "Guardian vetoes it", result: "removed", tone: "amber", hash: "a6665cc4330035bbad5b0da377206c14eb732dcc3bb6079a4b8b95abd6e22ece" },
  { what: "Guardian freezes the vault", result: "frozen", tone: "amber", hash: "e1aff43abe28e6c113d43cf4314c748e172463855136cf74619e6a049cf723fe" },
  { what: "Both keys unfreeze it", result: "open", tone: "green", hash: "e5eb8e27a7fa92d49f9bb6e13317482a410ff0fa2bac8414816e80a268e0c7b8" },
  { what: "Recovery address proposes new keys", result: "pending 24 h", tone: "amber", hash: "61b7704f0cdbe1e351480fa53d30fe6e7be1bf8716d8bae735a2897282779d5d" },
  { what: "Both keys cancel the recovery", result: "cancelled", tone: "green", hash: "15220fa030d8bcef9eae80cb45d14ab9306a2cb3fbc573281ffb80aefbfec702" },
] as const;

// Refused in simulation, so nothing reached the ledger. Names are the vault's errors.
export const REFUSALS = [
  { what: "Both keys, unapproved destination", amount: "1.0000000", error: "DestinationNotAllowed" },
  { what: "Both keys, over the daily limit", amount: "4.0000000", error: "OverDailyLimit" },
  { what: "Both keys, destination still pending", amount: "1.0000000", error: "DestinationNotAllowed" },
  { what: "Both keys, vault frozen", amount: "1.0000000", error: "Frozen" },
  { what: "Install recovered keys before the delay", amount: "", error: "RecoveryNotReady" },
];

export const SIZES = [
  { label: "Ed25519 signature", bytes: 64 },
  { label: "ML‑DSA‑65 public key", bytes: 1952 },
  { label: "ML‑DSA‑65 signature", bytes: 3309 },
  { label: "Signed transaction", bytes: 4688 },
];

// First ledger of the run above; the live panel reads events from here on.
export const START_LEDGER = 6327181;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NATIVE_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

// getLedgerEntries keys (base64 LedgerKey XDR) for the vault's state:
// its instance (config, frozen flag, signers, any pending recovery) and the
// native asset's limit and today's spending.
export const STATE_KEYS = {
  instance: "AAAABgAAAAEQ26NO5bn0YRP/4Jf7zKx1e3oo45nSenalRtuuwZF7jQAAABQAAAAB",
  limit: "AAAABgAAAAEQ26NO5bn0YRP/4Jf7zKx1e3oo45nSenalRtuuwZF7jQAAABAAAAABAAAAAgAAAA8AAAAFTGltaXQAAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQ==",
  spent: "AAAABgAAAAEQ26NO5bn0YRP/4Jf7zKx1e3oo45nSenalRtuuwZF7jQAAABAAAAABAAAAAgAAAA8AAAAFU3BlbnQAAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQ==",
};
