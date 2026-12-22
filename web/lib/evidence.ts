// Testnet values come straight from evidence/testnet.json, written by
// sdk/scripts/demo.ts. `npm run verify` in sdk/ re-checks them on the network.
import run from "../../evidence/testnet.json";

const xlm = (stroops: string) => (Number(stroops) / 1e7).toFixed(7);
const action = (name: string) => {
  const found = run.actions.find((a) => a.name === name);
  if (!found) throw new Error(`evidence/testnet.json has no action "${name}"`);
  return found.hash;
};

export const NETWORK = "testnet";
export const VAULT_ID = run.vault;
// The vault WASM already uploaded to testnet; the sandbox deploys new vaults from it.
export const WASM_HASH = run.wasmHash;
// The account used as guardian and as recovery address: it needs both signatures too.
export const ROLE_WASM_HASH = run.roleWasmHash;

export const txUrl = (hash: string) => `https://stellar.expert/explorer/${NETWORK}/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/${NETWORK}/contract/${id}`;
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-4)}`;

export const DEPOSITS = run.deposits.map((d) => ({
  customer: Number(d.customerId),
  address: d.address,
  amount: xlm(d.amount),
  hash: d.hash,
}));

export const HYBRID_WITHDRAWAL = { amount: xlm(run.withdrawal.amount), hash: run.withdrawal.hash };

// Policy set at deploy: 5 XLM a day, only the treasury, 24 h before any loosening applies.
export const POLICY = {
  dailyLimit: BigInt(run.policy.dailyLimit),
  delayHours: run.policy.delaySeconds / 3600,
  treasury: run.policy.treasury,
  guardian: run.policy.guardian,
  recovery: run.policy.recovery,
};

// What the policy walkthrough did on chain, in order.
export const ACTIONS = [
  { what: "Allow a new destination", result: "pending 24 h", tone: "accent", hash: action("allow outsider (pending 24 h)") },
  { what: "Guardian vetoes it", result: "removed", tone: "accent", hash: action("guardian veto") },
  { what: "Guardian freezes the vault", result: "frozen", tone: "accent", hash: action("guardian freeze") },
  { what: "Recovery address proposes new keys", result: "pending 24 h", tone: "accent", hash: action("start recovery (pending 24 h)") },
  { what: "Guardian vetoes the recovery", result: "cancelled", tone: "accent", hash: action("guardian vetoes the recovery") },
  { what: "Both keys ask to unfreeze", result: "open after 24 h", tone: "green", hash: action("unfreeze (pending 24 h)") },
  { what: "Keys and recovery address replace the guardian", result: "replaced", tone: "accent", hash: action("replace the guardian") },
  { what: "Keys and new guardian replace the recovery address", result: "replaced", tone: "accent", hash: action("replace the recovery address") },
] as const;

// Refused in simulation, so nothing reached the ledger. Names are the vault's errors;
// InvalidAction is the network's, for a signature that does not verify.
export const REFUSALS = [
  { what: "Both keys, unapproved destination", amount: "1.0000000", error: "DestinationNotAllowed" },
  { what: "Both keys, another customer's id at the treasury", amount: "1.0000000", error: "DestinationNotAllowed" },
  { what: "Both keys, over the daily limit", amount: "4.0000000", error: "OverDailyLimit" },
  { what: "Both keys, destination still pending", amount: "1.0000000", error: "DestinationNotAllowed" },
  { what: "Both keys, vault frozen", amount: "1.0000000", error: "Frozen" },
  { what: "Both keys add a destination while frozen", amount: "", error: "Frozen" },
  { what: "Recovery address with Ed25519 alone", amount: "", error: "InvalidAction" },
  { what: "Install recovered keys before the delay", amount: "", error: "RecoveryNotReady" },
  { what: "Both keys cancel the recovery while frozen", amount: "", error: "Frozen" },
  { what: "Both keys unfreeze while a recovery waits", amount: "", error: "RecoveryPending" },
];

export const SIZES = [
  { label: "Ed25519 signature", bytes: 64 },
  { label: "ML‑DSA‑65 public key", bytes: 1952 },
  { label: "ML‑DSA‑65 signature", bytes: 3309 },
  { label: "Signed transaction", bytes: 4692 },
];

// First ledger of the run above; the live panel reads events from here on.
export const START_LEDGER = run.deployLedger;
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NATIVE_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

// getLedgerEntries keys (base64 LedgerKey XDR) for the vault's state:
// its instance (config, frozen flag, signers, any pending recovery) and the
// native asset's limit and today's spending.
export const STATE_KEYS = run.web.stateKeys;
// The vault address as an event topic (base64 ScVal XDR).
export const VAULT_TOPIC = run.web.vaultTopic;

// Mainnet runs of 19 and 22 Dec 2026, copied from evidence/mainnet.json.
// Small amounts; the treasury is the fee payer's own account.
export const MAINNET = {
  vault: "CCB4KVYOACUU37PA45X2XJNMSPCNC44WDITSHYJZ6JAC3MSW6EA7TKTN",
  rows: [
    { what: "Deploy, 2 XLM a day, treasury only", result: "live", tone: "accent", hash: "b86223c43e26d516e9abf82651b31476d917aaa2545d0f781f2709c42557c530" },
    { what: "Deposit, customer 1001", amount: "1 XLM", result: "credited by to_muxed_id", tone: "accent", hash: "5c5e69b1048c9be802e73da726577eaa78f1b6df16e929b9cf6d60848a512156" },
    { what: "Deposit, customer 1002", amount: "0.5 XLM", result: "credited by to_muxed_id", tone: "accent", hash: "4ae455dd13f2b604a30baa42e4e2c7ca9666f25a8adf3a0fde81fc37d27f00b0" },
    { what: "Deposit, customer 1003", amount: "1 XLM", result: "credited by to_muxed_id", tone: "accent", hash: "44e80e813f07c221fab6eb009dd90e9f72a80dc2afeced7f27090cdcb7cd5794" },
    { what: "Withdrawal, Ed25519 only", amount: "0.5 XLM", result: "rejected, InvalidAction", tone: "red" },
    { what: "Withdrawal, both keys", amount: "0.5 XLM", result: "released", tone: "green", hash: "34e022e05fef2ff2fbd940b805b1eb6384b3630b77d79d5b067855cb23527990" },
    { what: "Withdrawal, both keys", amount: "0.9 XLM", result: "released", tone: "green", hash: "59f2ede926e3550a8f81ab3c27d21720d15810eda334d320d59cb27a11690ce3" },
    { what: "Both keys, existing account not on the list", amount: "0.5 XLM", result: "rejected, DestinationNotAllowed", tone: "red" },
    { what: "Both keys, 1 XLM more the same day", amount: "1 XLM", result: "rejected, OverDailyLimit", tone: "red" },
    { what: "Both keys set a USDC limit of 1 a day", result: "pending 24 h", tone: "accent", hash: "989f6431918448bf6cd83b5db6f717d2c9c525520276d4c1640dddc4e651da45" },
    { what: "Deposit, customer 1001", amount: "1 USDC", result: "credited by to_muxed_id", tone: "accent", hash: "af7c0eb36dc9f921bcb3513dfe5e0914ed957b493b76447f3352970f9e333016" },
    { what: "Both keys, while that limit was pending", amount: "0.5 USDC", result: "rejected, OverDailyLimit", tone: "red" },
  ],
  // Fees actually charged, in XLM.
  costs: { upload: "17.79", deploy: "0.46", withdrawal: "0.002 to 0.035" },
} as const;
export const mainnetTx = (hash: string) => `https://stellar.expert/explorer/public/tx/${hash}`;
export const mainnetContract = (id: string) => `https://stellar.expert/explorer/public/contract/${id}`;
