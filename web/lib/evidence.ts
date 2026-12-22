// Testnet run of sdk/scripts/demo.ts (22 Dec 2026), copied from evidence/testnet.json.
// `npm run verify` in sdk/ re-checks every value against the network.
export const NETWORK = "testnet";
export const VAULT_ID = "CCKZB2HGZBP4GPWC4BNMI5G4UHVJC6LERDRABOOZ4IY5UHFPSH3EP63K";
// The vault WASM already uploaded to testnet; the sandbox deploys new vaults from it.
export const WASM_HASH = "ef5f7c800c21533fb3ae866f2b7f2f51821c2d0bb08df1546f1e1eb3b6d77b48";

export const txUrl = (hash: string) => `https://stellar.expert/explorer/${NETWORK}/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/${NETWORK}/contract/${id}`;
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-4)}`;

export const DEPOSITS = [
  { customer: 1001, amount: "5.0000000", hash: "a9c57981bbe5a7c879fc99e82372509af11763e764e23c7c607664a0bc858782" },
  { customer: 1002, amount: "10.0000000", hash: "74cd0486e666c2f72c95331b14c12c7f0e5b96b70806795136e14c8cea49cfe2" },
  { customer: 1003, amount: "3.0000000", hash: "cb0eded0930662d6ec26168ab4e571885bf2e88406762f150cc938f190dd4d79" },
];

export const HYBRID_WITHDRAWAL = {
  amount: "2.0000000",
  hash: "83087db1f7b7429e8bfbec95e16ecc584c08d20c20870efd636dc6f9c3bd9eb7",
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
  { what: "Allow a new destination", result: "pending 24 h", tone: "accent", hash: "64a82bbeda35265455b3b40cca8715ac8f9641fe9002782fb7085dfebb14e762" },
  { what: "Guardian vetoes it", result: "removed", tone: "accent", hash: "6e9013be596fbe1a597e64dcda24ace96a9079c892cf19ef880859d6e5983505" },
  { what: "Guardian freezes the vault", result: "frozen", tone: "accent", hash: "ce756eeeaf031bcf0e776e1f82f4178111acae37b97043ca766ec10313960b63" },
  { what: "Recovery address proposes new keys", result: "pending 24 h", tone: "accent", hash: "d97be58565715ba4522769c8f725c77684a45530cb84f17247d1b0c2e17e611d" },
  { what: "Guardian vetoes the recovery", result: "cancelled", tone: "accent", hash: "e127c749d538c03a9707d0ba4b10ae7473796bf2e4c2b00dee94685cadb74620" },
  { what: "Both keys ask to unfreeze", result: "open after 24 h", tone: "green", hash: "a1028669e9b6d348779f525d12c9cb16769203b64666b2066ac1972a47de5af4" },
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
export const START_LEDGER = 6390178;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NATIVE_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

// getLedgerEntries keys (base64 LedgerKey XDR) for the vault's state:
// its instance (config, frozen flag, signers, any pending recovery) and the
// native asset's limit and today's spending.
export const STATE_KEYS = {
  instance: "AAAABgAAAAGVkOjmyF/DPsLgWsR03KHqkXlkiOIAudniMdocr5H2RwAAABQAAAAB",
  limit: "AAAABgAAAAGVkOjmyF/DPsLgWsR03KHqkXlkiOIAudniMdocr5H2RwAAABAAAAABAAAAAgAAAA8AAAAFTGltaXQAAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQ==",
  spent: "AAAABgAAAAGVkOjmyF/DPsLgWsR03KHqkXlkiOIAudniMdocr5H2RwAAABAAAAABAAAAAgAAAA8AAAAFU3BlbnQAAAAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQ==",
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
