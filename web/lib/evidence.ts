// Testnet run of sdk/scripts/demo.ts (19 Dec 2026), copied from evidence/testnet.json.
// `npm run verify` in sdk/ re-checks every value against the network.
export const NETWORK = "testnet";
export const VAULT_ID = "CDPEQVEPBT34CU2MHQWZ4JL2ZCALAL4BAUFNTST4GJSGXNXB27RWPPD6";

export const txUrl = (hash: string) => `https://stellar.expert/explorer/${NETWORK}/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/${NETWORK}/contract/${id}`;
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-4)}`;

export const DEPOSITS = [
  { customer: 1001, amount: "5.0000000", hash: "2f5737d3f299d9be9af80fed9724d28bd252dad60b92d09a43c2158b9bd7e4c1" },
  { customer: 1002, amount: "10.0000000", hash: "950f1e004211cfb2bd3c8b9bd27155209659985ac663af682ce2d0be1d06864b" },
  { customer: 1003, amount: "3.0000000", hash: "1afbc4111505a71b578e25887cc9e07ddf7bc48af8dec090cd3b13dc0db03c12" },
];

export const HYBRID_WITHDRAWAL = {
  amount: "2.0000000",
  hash: "2b4b205f6e0c4b61ec7523fae2ff078acc51b841781b41e92f621d0a76320a32",
};

export const SIZES = [
  { label: "Ed25519 signature", bytes: 64 },
  { label: "ML‑DSA‑65 public key", bytes: 1952 },
  { label: "ML‑DSA‑65 signature", bytes: 3309 },
  { label: "Signed transaction", bytes: 4348 },
];

// First ledger of the run above; the live panel reads events from here on.
export const START_LEDGER = 6326130;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NATIVE_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
