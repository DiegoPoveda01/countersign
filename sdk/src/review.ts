import { Address, authorizeEntry, scValToNative, xdr } from "@stellar/stellar-sdk";
import { entryAddress } from "./auth.ts";
import { fromHex, toHex } from "./keys.ts";
import type { PreparedCall } from "./vault.ts";

/** What a prepared call does, read from the entries the signatures cover. */
export interface CallReview {
  vault: string;
  contract: string;
  method: string;
  /** Decoded arguments; addresses as strkeys. */
  args: unknown[];
  /** Set when the call is a token transfer. */
  transfer?: { from: string; to: string; amount: bigint };
  validUntil: number;
  /** Recomputed here, not copied from the request. */
  payloads: Uint8Array[];
}

/**
 * Decodes a prepared call before signing it. A request file can be edited on
 * its way to a custodian, so nothing it claims is trusted: the payloads are
 * recomputed from the authorization entries, and it throws if they or the
 * readable fields say something else. Show the result to whoever signs, and
 * sign `payloads` from here.
 */
export async function reviewPrepared(req: PreparedCall): Promise<CallReview> {
  if (req.entries.length === 0) throw new Error("nothing to sign: the request has no authorization entries");
  if (req.entries.length !== req.payloads.length) throw new Error("the request needs one payload per authorization entry");
  const payloads: Uint8Array[] = [];
  for (const [i, encoded] of req.entries.entries()) {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(encoded, "base64");
    if (entryAddress(entry) !== req.vault)
      throw new Error(`entry ${i + 1} is not an authorization by vault ${req.vault}`);

    const { function: fn, subInvocations } = entry.rootInvocation;
    if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn") throw new Error(`entry ${i + 1} is not a contract call`);
    if (subInvocations.length > 0) throw new Error(`entry ${i + 1} also authorizes other calls`);
    const { contractAddress, functionName, args } = fn.contractFn;
    if (
      Address.fromScAddress(contractAddress).toString() !== req.contract ||
      functionName.toString() !== req.method ||
      args.length !== req.args.length ||
      args.some((a, j) => a.toXDR("base64") !== req.args[j])
    )
      throw new Error(`entry ${i + 1} authorizes a different call than the one the request describes`);

    await authorizeEntry(entry, async (_preimage, payload) => {
      if (toHex(payload) !== req.payloads[i]) throw new Error(`payload ${i + 1} does not match its authorization entry`);
      payloads.push(fromHex(req.payloads[i]));
      return { signatureScVal: xdr.ScVal.scvVoid() };
    }, req.validUntil, req.network);
  }

  const args = req.args.map((a) => xdr.ScVal.fromXDR(a, "base64"));
  const review: CallReview = {
    vault: req.vault,
    contract: req.contract,
    method: req.method,
    args: args.map((a) => scValToNative(a) as unknown),
    validUntil: req.validUntil,
    payloads,
  };
  if (req.method === "transfer" && args.length === 3) {
    review.transfer = {
      from: Address.fromScVal(args[0]).toString(),
      to: Address.fromScVal(args[1]).toString(),
      amount: BigInt(scValToNative(args[2]) as bigint),
    };
  }
  return review;
}
