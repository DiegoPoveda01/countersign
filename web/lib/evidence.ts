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

// Mainnet run of 24 Dec 2026, copied from evidence/mainnet.json.
// Small amounts; the treasury is the fee payer's own account.
export const MAINNET = {
  vault: "CDLQ7G44CU7D63L6HH3RZFYWDAYFYOAUBZBIZBMCPMBZGKSV34MDFVXY",
  // The first mainnet vault (evidence/mainnet-v1.json): a limit asked for on
  // 22 Dec, and the withdrawal it allowed once the 24 h delay ended.
  v1: {
    vault: "CCB4KVYOACUU37PA45X2XJNMSPCNC44WDITSHYJZ6JAC3MSW6EA7TKTN",
    asked: "989f6431918448bf6cd83b5db6f717d2c9c525520276d4c1640dddc4e651da45",
    released: "22ce58f92445aea844d403af186ccd7b2b4fe23d711c6bf843357ff8980c3347",
  },
  rows: [
    { what: "Deploy, 2 XLM and 1 USDC a day, treasury only", result: "live", tone: "accent", hash: "01e79f9c711d05118e614c8e3e3c3446e46116981d60d60434effe59f751b9ef" },
    { what: "Deposit, customer 1001", amount: "1 XLM", result: "credited by to_muxed_id", tone: "accent", hash: "4bd741228a47995d9aacb219df4b1e1ef326741165f029e5d6ebeb3a4caa0eb9" },
    { what: "Deposit, customer 1002", amount: "0.5 XLM", result: "credited by to_muxed_id", tone: "accent", hash: "8231392fb5cbaeb581733d87343fa1fa52f5410be96c4e16f486b06c176dc2f8" },
    { what: "Deposit, customer 1003", amount: "1 XLM", result: "credited by to_muxed_id", tone: "accent", hash: "a56e65a64e927fa47f17bc2599b3b726e365d1786fda1b779ca8860d43c0b6f9" },
    { what: "Withdrawal, Ed25519 only", amount: "0.5 XLM", result: "rejected, InvalidAction", tone: "red" },
    { what: "Withdrawal, both keys", amount: "0.5 XLM", result: "released", tone: "green", hash: "564ec6e05d60a8f0cbb94910327cfcee5107eb28bff8d0c2f7f5fd6c2574f6b2" },
    { what: "Both keys, existing account not on the list", result: "rejected, DestinationNotAllowed", tone: "red" },
    { what: "Both keys, over the daily limit", result: "rejected, OverDailyLimit", tone: "red" },
    { what: "Deposit, customer 1001", amount: "0.5 USDC", result: "credited by to_muxed_id", tone: "accent", hash: "4f6e0290cce9904016ff6dbdde9405c9c08adf1579521599808fc8f5d684418d" },
    { what: "Withdrawal, both keys", amount: "0.25 USDC", result: "released", tone: "green", hash: "62997448ebf7b7275793b57a669089ef860f6b8c89a9b9fed247fb5ff460cfc3" },
    { what: "Guardian freezes the vault", result: "frozen", tone: "accent", hash: "e0ee47fc62d92db19bbdcb50302555f0b3a45ab99bef7d80ec30224d87d9876d" },
    { what: "Both keys, vault frozen", result: "rejected, Frozen", tone: "red" },
    { what: "Both keys ask to unfreeze", result: "open 24 h later", tone: "accent", hash: "ba1b23c6f8c46ade6f407556497bf991ce79a4d977eaf2562d19466d8cca3ab0" },
  ],
  // Fees actually charged, in XLM: both WASMs; the vault with its guardian and
  // recovery accounts; a withdrawal (0.002 is from the first vault).
  costs: { upload: "25.04", deploy: "1.22", withdrawal: "0.002 to 0.035" },
} as const;
export const mainnetTx = (hash: string) => `https://stellar.expert/explorer/public/tx/${hash}`;
export const mainnetContract = (id: string) => `https://stellar.expert/explorer/public/contract/${id}`;
