/**
 * Per-customer accounting from chain events, with no database.
 *
 * A deposit to a muxed address (CAP-84) is a normal `transfer` event from the
 * asset contract: `to` is the vault and the value carries `to_muxed_id`, the
 * customer. Withdrawals are transfers out of the vault; the contract does not
 * tag them with a customer, so they are reported at vault level.
 *
 * When the other side is the asset's issuer, the asset contract emits `mint`
 * or `burn` instead, and `clawback` when the issuer takes funds back.
 */

export interface Movement {
  kind: "deposit" | "withdrawal";
  /** Customer for deposits to a muxed address; null for untagged deposits and withdrawals. */
  customerId: bigint | null;
  amount: bigint;
  /** Sender for deposits, recipient for withdrawals. */
  counterparty: string;
  txHash: string;
  ledger: number;
}

/** An asset contract event already decoded to native values (topics and value). */
export interface TransferEvent {
  topic: unknown[];
  value: unknown;
  txHash: string;
  ledger: number;
}

/** Reads one event from the vault's point of view, or null if it does not touch the vault. */
export function toMovement(vaultId: string, e: TransferEvent): Movement | null {
  const name = e.topic[0];
  // The last topic is the asset, "CODE:ISSUER".
  const issuer = String(e.topic.at(-1)).split(":")[1];
  let from: unknown, to: unknown;
  if (name === "transfer") [, from, to] = e.topic;
  else if (name === "mint") [from, to] = [issuer, e.topic[1]];
  else if (name === "burn" || name === "clawback") [from, to] = [e.topic[1], issuer];
  else return null;
  const tagged = typeof e.value === "object" && e.value !== null && "amount" in e.value;
  const amount = BigInt(tagged ? (e.value as { amount: bigint }).amount : (e.value as bigint));
  const muxed = tagged ? (e.value as { to_muxed_id?: bigint }).to_muxed_id : undefined;
  const base = { amount, txHash: e.txHash, ledger: e.ledger };
  if (to === vaultId && from !== vaultId) {
    return { ...base, kind: "deposit", customerId: muxed === undefined ? null : BigInt(muxed), counterparty: String(from) };
  }
  if (from === vaultId && to !== vaultId) {
    return { ...base, kind: "withdrawal", customerId: null, counterparty: String(to) };
  }
  return null;
}

export interface Tally {
  /** Deposited per customer id. */
  customers: Map<bigint, bigint>;
  /** Deposits that reached the vault's plain address, without a customer id. */
  untagged: bigint;
  withdrawn: bigint;
  /** Deposits minus withdrawals: what the vault should hold from these movements. */
  net: bigint;
}

export function tally(movements: Movement[]): Tally {
  const customers = new Map<bigint, bigint>();
  let untagged = 0n;
  let withdrawn = 0n;
  for (const m of movements) {
    if (m.kind === "withdrawal") withdrawn += m.amount;
    else if (m.customerId === null) untagged += m.amount;
    else customers.set(m.customerId, (customers.get(m.customerId) ?? 0n) + m.amount);
  }
  const deposited = [...customers.values()].reduce((a, b) => a + b, untagged);
  return { customers, untagged, withdrawn, net: deposited - withdrawn };
}
