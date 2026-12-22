// Testnet run of sdk/scripts/demo.ts (22 Dec 2026), copied from evidence/testnet.json.
// `npm run verify` in sdk/ re-checks every value against the network.
export const NETWORK = "testnet";
export const VAULT_ID = "CADGHSXHVM5P6NCFPKVWS2UDKHTG3C2DUW2WXN2A4A5DM2EWH6RXTNX2";
// The vault WASM already uploaded to testnet; the sandbox deploys new vaults from it.
export const WASM_HASH = "1eaf66c0a8678c6b8fe37cc7181beddc56adf1754ea4a8ab0e52168f2be0db0a";

export const txUrl = (hash: string) => `https://stellar.expert/explorer/${NETWORK}/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/${NETWORK}/contract/${id}`;
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-4)}`;

export const DEPOSITS = [
  { customer: 1001, amount: "5.0000000", hash: "3a96a9e942f6413bca74078a94d5ef33f9f44de4d7166012d8942025872d7814" },
  { customer: 1002, amount: "10.0000000", hash: "dbc88f1d303c85fc99be6d16fd212af4c603cab89933679d07a5fdbaab10e6cc" },
  { customer: 1003, amount: "3.0000000", hash: "4becb320c32b76af29c9e7f223c3d93ef37a3ee708cfece2ecca1a18f74f5a1c" },
];

export const HYBRID_WITHDRAWAL = {
  amount: "2.0000000",
  hash: "1543adf9648c107682ecd16d6e14dc81acd2afcf80e593cd72c044f84b95f4bf",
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
  { what: "Allow a new destination", result: "pending 24 h", tone: "accent", hash: "72db2de7565b5c7882a02e99fbe230ae4d194de2bf388124bede40c090d2639f" },
  { what: "Guardian vetoes it", result: "removed", tone: "accent", hash: "b4c4084fd91efa6f228265cbfd00cdb31537817afb582e64fa6dc4b9accd50ff" },
  { what: "Guardian freezes the vault", result: "frozen", tone: "accent", hash: "3a050935431974c3d047360dd893853ec1a39614a235ec156b13f1449ad2e6d9" },
  { what: "Recovery address proposes new keys", result: "pending 24 h", tone: "accent", hash: "15611a28e6665ee9ed5f5885e1a5b557012a7dc879ad1ce733e400f98e29fc78" },
  { what: "Guardian vetoes the recovery", result: "cancelled", tone: "accent", hash: "7cf6b2036ecb797350776d8a721768322cee217f11640ed6b13c9a04c19d0588" },
  { what: "Both keys ask to unfreeze", result: "open after 24 h", tone: "green", hash: "6979f05eddfe4a8bf7bf3d2682c129726814283341edf7c316892423772302f9" },
] as const;

// Refused in simulation, so nothing reached the ledger. Names are the vault's errors.
export const REFUSALS = [
  { what: "Both keys, unapproved destination", amount: "1.0000000", error: "DestinationNotAllowed" },
  { what: "Both keys, over the daily limit", amount: "4.0000000", error: "OverDailyLimit" },
  { what: "Both keys, destination still pending", amount: "1.0000000", error: "DestinationNotAllowed" },
  { what: "Both keys, vault frozen", amount: "1.0000000", error: "Frozen" },
  { what: "Install recovered keys before the delay", amount: "", error: "RecoveryNotReady" },
  { what: "Both keys cancel the recovery while frozen", amount: "", error: "Frozen" },
  { what: "Both keys unfreeze while a recovery waits", amount: "", error: "RecoveryPending" },
];

export const SIZES = [
  { label: "Ed25519 signature", bytes: 64 },
  { label: "ML‑DSA‑65 public key", bytes: 1952 },
  { label: "ML‑DSA‑65 signature", bytes: 3309 },
  { label: "Signed transaction", bytes: 4688 },
];

// First ledger of the run above; the live panel reads events from here on.
export const START_LEDGER = 6390331;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NATIVE_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

// getLedgerEntries keys (base64 LedgerKey XDR) for the vault's state:
// its instance (config, frozen flag, signers, any pending recovery) and the
// native asset's limit and today's spending.
export const STATE_KEYS = {
  instance: "AAAABgAAAAEGY8rnqzr/NEV6q2lqg1HmbYtDpbVrt0DgOjZolj+jeQAAABQAAAAB",
  limit: "AAAABgAAAAEGY8rnqzr/NEV6q2lqg1HmbYtDpbVrt0DgOjZolj+jeQAAABAAAAABAAAAAgAAAA8AAAAFTGltaXQAAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQ==",
  spent: "AAAABgAAAAEGY8rnqzr/NEV6q2lqg1HmbYtDpbVrt0DgOjZolj+jeQAAABAAAAABAAAAAgAAAA8AAAAFU3BlbnQAAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQ==",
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
