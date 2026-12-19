// Testnet runs from the feasibility spike (13 Dec 2026). `npm run verify` will re-check these.
export const NETWORK = "testnet";
export const VAULT_ID = "CD6O5OHMI6TDHXXAKP2RPHXRYH73KY4QWK52UI4NIPPT64H2IF2Y25GU";

export const txUrl = (hash: string) => `https://stellar.expert/explorer/${NETWORK}/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/${NETWORK}/contract/${id}`;
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-4)}`;

export const DEPOSITS = [
  { customer: 1001, amount: "5.0000000", hash: "292c825ca7792c20105599bf11008d2360e1dbddc085dcc0809ff8782ca47dd6" },
  { customer: 1002, amount: "10.0000000", hash: "6a62d31de895422f59cbfe49bd65b75c25d6de65323726b1b46eb20b97510abd" },
];

export const HYBRID_WITHDRAWAL = {
  amount: "2.0000000",
  hash: "da322e9180eede1b77e13bee8e728c79ad571ef547ce505f95e1e993c9464bae",
};

export const SIZES = [
  { label: "Ed25519 signature", bytes: 64 },
  { label: "ML‑DSA‑65 public key", bytes: 1952 },
  { label: "ML‑DSA‑65 signature", bytes: 3309 },
  { label: "Signed transaction", bytes: 4348 },
];
