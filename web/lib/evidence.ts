// Testnet run of sdk/scripts/demo.ts (19 Dec 2026), copied from evidence/testnet.json.
// `npm run verify` in sdk/ re-checks every value against the network.
export const NETWORK = "testnet";
export const VAULT_ID = "CAINXI2O4W47IYIT77QJP66MVR2XW6RI4OM5E6TWUVDNXLWBSF5Y2QQ7";
// The vault WASM already uploaded to testnet; the sandbox deploys new vaults from it.
export const WASM_HASH = "e3795bbc1b5f416d9446603bb060392f0c420605371be728eac4cd24053e2abd";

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
  { what: "Allow a new destination", result: "pending 24 h", tone: "accent", hash: "909ac7186e9fbaa2c1a6aff5556fb37b50f3814e2cda28572b7e7c922f5b64d6" },
  { what: "Guardian vetoes it", result: "removed", tone: "accent", hash: "a6665cc4330035bbad5b0da377206c14eb732dcc3bb6079a4b8b95abd6e22ece" },
  { what: "Guardian freezes the vault", result: "frozen", tone: "accent", hash: "e1aff43abe28e6c113d43cf4314c748e172463855136cf74619e6a049cf723fe" },
  { what: "Both keys unfreeze it", result: "open", tone: "green", hash: "e5eb8e27a7fa92d49f9bb6e13317482a410ff0fa2bac8414816e80a268e0c7b8" },
  { what: "Recovery address proposes new keys", result: "pending 24 h", tone: "accent", hash: "61b7704f0cdbe1e351480fa53d30fe6e7be1bf8716d8bae735a2897282779d5d" },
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

// Mainnet run of sdk/scripts/mainnet.ts (19 Dec 2026), copied from evidence/mainnet.json.
// Small amounts; the treasury is the fee payer's own account.
export const MAINNET = {
  vault: "CCB4KVYOACUU37PA45X2XJNMSPCNC44WDITSHYJZ6JAC3MSW6EA7TKTN",
  rows: [
    { what: "Deploy, 2 XLM a day, treasury only", result: "live", tone: "accent", hash: "b86223c43e26d516e9abf82651b31476d917aaa2545d0f781f2709c42557c530" },
    { what: "Deposit, customer 1001", amount: "1", result: "credited by to_muxed_id", tone: "accent", hash: "5c5e69b1048c9be802e73da726577eaa78f1b6df16e929b9cf6d60848a512156" },
    { what: "Deposit, customer 1002", amount: "0.5", result: "credited by to_muxed_id", tone: "accent", hash: "4ae455dd13f2b604a30baa42e4e2c7ca9666f25a8adf3a0fde81fc37d27f00b0" },
    { what: "Deposit, customer 1003", amount: "1", result: "credited by to_muxed_id", tone: "accent", hash: "44e80e813f07c221fab6eb009dd90e9f72a80dc2afeced7f27090cdcb7cd5794" },
    { what: "Withdrawal, Ed25519 only", amount: "0.5", result: "rejected, InvalidAction", tone: "red" },
    { what: "Withdrawal, both keys", amount: "0.5", result: "released", tone: "green", hash: "34e022e05fef2ff2fbd940b805b1eb6384b3630b77d79d5b067855cb23527990" },
    { what: "Withdrawal, both keys", amount: "0.9", result: "released", tone: "green", hash: "59f2ede926e3550a8f81ab3c27d21720d15810eda334d320d59cb27a11690ce3" },
    { what: "Both keys, existing account not on the list", amount: "0.5", result: "rejected, DestinationNotAllowed", tone: "red" },
    { what: "Both keys, 1 XLM more the same day", amount: "1", result: "rejected, OverDailyLimit", tone: "red" },
  ],
  // Fees actually charged, in XLM.
  costs: { upload: "17.79", deploy: "0.46", withdrawal: "0.035" },
} as const;
export const mainnetTx = (hash: string) => `https://stellar.expert/explorer/public/tx/${hash}`;
export const mainnetContract = (id: string) => `https://stellar.expert/explorer/public/contract/${id}`;
