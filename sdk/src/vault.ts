import { sha256 } from "@noble/hashes/sha2.js";
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  rpc,
  scValToNative,
  StrKey,
  type Transaction,
  xdr,
} from "@stellar/stellar-sdk";
import { entryAddress } from "./auth.ts";
import { depositAddress } from "./muxed.ts";
import type { HybridSignature, Signer } from "./signer.ts";
import { fromHex, toHex } from "./keys.ts";
import { toMovement, type Movement } from "./ledger.ts";

// Stroops offered to get into a ledger, on top of the resource fee. The network
// charges what the ledger needs, usually far less; the minimum (100) is left out
// whenever mainnet is busy.
const MAX_INCLUSION_FEE = "10000";
// How long a transaction stays valid.
const TX_SECONDS = 120;

export interface VaultOptions {
  contractId: string;
  rpcUrl?: string;
  networkPassphrase?: string;
}

export interface WithdrawParams {
  /** Destination G..., C... or M... address, exactly as it was approved. */
  to: string;
  /** Amount in the asset's smallest unit (stroops for XLM). */
  amount: bigint;
  /** Produces the hybrid signature over the authorization payload. */
  signer: Signer;
  /** Classical account that pays the network fee. It cannot move vault funds. */
  feePayer: Keypair;
  /** Stellar Asset Contract id. Defaults to native XLM. */
  asset?: string;
}

export type WithdrawResult =
  | { ok: true; hash: string; envelopeBytes: number; cpuInstructions: number }
  | { ok: false; reason: string; error?: VaultErrorName };

/** The contract's `VaultError` codes, by number. */
export const VAULT_ERRORS = {
  1: "NotInitialized",
  2: "Frozen",
  3: "DestinationNotAllowed",
  4: "OverDailyLimit",
  5: "NotPermitted",
  6: "NoRecovery",
  7: "RecoveryNotReady",
  8: "InvalidAmount",
  9: "RecoveryPending",
} as const;
export type VaultErrorName = (typeof VAULT_ERRORS)[keyof typeof VAULT_ERRORS];

/** A call waiting for signatures; JSON-safe, so it can travel between machines. */
export interface PreparedCall {
  network: string;
  vault: string;
  contract: string;
  method: string;
  /** Base64 ScVal XDR. */
  args: string[];
  feePayer: string;
  validUntil: number;
  /** Base64 SorobanAuthorizationEntry XDR, signature still empty. */
  entries: string[];
  /** Hex, one 32-byte payload per entry: what both keys sign. */
  payloads: string[];
}

/**
 * A guardian or recovery address that is a `countersign-role` contract: it
 * approves only when both its Ed25519 and its ML-DSA-65 key sign.
 */
export interface HybridRole {
  contract: string;
  signer: Signer;
  /** Classical account that pays the network fee. It has no say in the vault. */
  feePayer: Keypair;
}

export interface DeployParams extends Omit<VaultOptions, "contractId"> {
  wasmHash: Uint8Array;
  signers: { ed: Uint8Array; pq: Uint8Array };
  /**
   * May freeze the vault and veto pending changes; cannot move funds. Use a
   * `deployRole` contract: a plain G... account is only as safe as Ed25519.
   */
  guardian: string;
  /** May propose new keys, installed after `delay`. Same advice as `guardian`. */
  recovery: string;
  /** Seconds a policy loosening or a recovery waits. */
  delay: number;
  limits: Record<string, bigint>;
  /** G..., C... or M... addresses. An M... approves that muxed id alone. */
  allowed: string[];
  /** Pays fees and deploys. Gets no power over the vault. */
  feePayer: Keypair;
}

export interface AssetPolicy {
  /** Daily withdrawal limit in the asset's smallest unit. */
  limit: bigint;
  spentToday: bigint;
  /** A raise waiting for the delay; 0 if none. */
  pendingLimit: bigint;
  /** Unix time the raise applies; 0 if none. */
  pendingEta: number;
}

const TESTNET_RPC = "https://soroban-testnet.stellar.org";

export class Vault {
  readonly contractId: string;
  readonly server: rpc.Server;
  readonly networkPassphrase: string;

  private constructor(opts: VaultOptions) {
    this.contractId = opts.contractId;
    this.server = new rpc.Server(opts.rpcUrl ?? TESTNET_RPC);
    this.networkPassphrase = opts.networkPassphrase ?? Networks.TESTNET;
  }

  /** Testnet by default. */
  static connect(opts: VaultOptions): Vault {
    return new Vault(opts);
  }

  /** Uploads a contract's WASM; returns its SHA-256 hash, which `deploy` and `deployRole` take. */
  static async upload(wasm: Uint8Array, feePayer: Keypair, opts: Omit<VaultOptions, "contractId"> = {}): Promise<Uint8Array> {
    const v = new Vault({ ...opts, contractId: "" });
    await v.sendAs(feePayer, Operation.uploadContractWasm({ wasm }));
    return sha256(wasm);
  }

  /**
   * Deploys a vault. The starting `limits` (asset contract id -> daily limit in
   * the asset's smallest unit) and `allowed` destinations apply immediately;
   * later loosening waits `delay` seconds.
   */
  static async deploy(p: DeployParams): Promise<{ vault: Vault; hash: string }> {
    const v = new Vault({ ...p, contractId: "" });
    const entry = (k: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val });
    // ScMap keys must be sorted: delay < guardian < recovery.
    const config = xdr.ScVal.scvMap([
      entry("delay", nativeToScVal(p.delay, { type: "u64" })),
      entry("guardian", new Address(p.guardian).toScVal()),
      entry("recovery", new Address(p.recovery).toScVal()),
    ]);
    const limits = xdr.ScVal.scvMap(
      Object.entries(p.limits)
        .map(([asset, amount]) => ({ key: new Address(asset).toScVal(), amount }))
        .sort((a, b) => compareBytes(a.key.toXDR(), b.key.toXDR()))
        .map(({ key, amount }) => new xdr.ScMapEntry({ key, val: nativeToScVal(amount, { type: "i128" }) })),
    );
    const allowed = xdr.ScVal.scvVec(p.allowed.map((a) => new Address(a).toScVal()));
    const op = Operation.createCustomContract({
      address: new Address(p.feePayer.publicKey()),
      wasmHash: p.wasmHash,
      salt: Keypair.random().rawPublicKey(),
      constructorArgs: [signersScVal(p.signers), config, limits, allowed],
    });
    const { hash, retval } = await v.sendAs(p.feePayer, op);
    const contractId = Address.fromScVal(retval!).toString();
    return { vault: new Vault({ ...p, contractId }), hash };
  }

  /** Deploys a `countersign-role` account, to use as a vault's guardian or recovery address. */
  static async deployRole(
    p: { wasmHash: Uint8Array; signers: { ed: Uint8Array; pq: Uint8Array }; feePayer: Keypair } & Omit<VaultOptions, "contractId">,
  ): Promise<{ contract: string; hash: string }> {
    const op = Operation.createCustomContract({
      address: new Address(p.feePayer.publicKey()),
      wasmHash: p.wasmHash,
      salt: Keypair.random().rawPublicKey(),
      constructorArgs: [signersScVal(p.signers)],
    });
    const { hash, retval } = await new Vault({ ...p, contractId: "" }).sendAs(p.feePayer, op);
    return { contract: Address.fromScVal(retval!).toString(), hash };
  }

  get nativeAsset(): string {
    return Asset.native().contractId(this.networkPassphrase);
  }

  depositAddress(customerId: bigint): string {
    return depositAddress(this.contractId, customerId);
  }

  /** Total vault balance of an asset (all customers together). */
  async balance(asset = this.nativeAsset): Promise<bigint> {
    return this.read(asset, "balance", [new Address(this.contractId).toScVal()]) as Promise<bigint>;
  }

  /** The Ed25519 and ML-DSA-65 public keys stored in the contract. */
  async signers(): Promise<{ ed: Uint8Array; pq: Uint8Array }> {
    return this.read(this.contractId, "signers", []) as Promise<{ ed: Uint8Array; pq: Uint8Array }>;
  }

  /**
   * Every transfer into or out of the vault for an asset, oldest first, read
   * from the asset contract's events. Pass the vault's deployment ledger as
   * `startLedger` to scan less. Public RPC nodes keep about seven days of
   * events; older ones need an archive RPC or your own indexer.
   */
  async movements(asset = this.nativeAsset, startLedger?: number): Promise<Movement[]> {
    const latest = (await this.server.getLatestLedger()).sequence;
    if (startLedger && startLedger > latest) throw new Error(`ledger ${startLedger} does not exist yet: the latest is ${latest}`);
    const vault = new Address(this.contractId).toScVal().toXDR("base64");
    const filters: rpc.Server.GetEventsRequest["filters"] = [
      { type: "contract", contractIds: [asset], topics: [["*", "*", vault, "**"], ["*", vault, "*", "**"]] },
    ];
    // Ask for short ledger ranges, a few at a time: public RPC refuses a
    // request that has to scan a long range of a busy asset contract.
    const ranges: number[] = [];
    for (let from = startLedger ?? Math.max(1, latest - EVENT_WINDOW); from <= latest; from += SCAN_SPAN) ranges.push(from);
    const found: rpc.Api.EventResponse[][] = [];
    for (let i = 0; i < ranges.length; i += SCAN_PARALLEL) {
      found.push(...(await Promise.all(ranges.slice(i, i + SCAN_PARALLEL).map((from) => this.eventsIn(from, from + SCAN_SPAN, filters)))));
    }
    const out: Movement[] = [];
    for (const e of found.flat()) {
      const m = toMovement(this.contractId, {
        topic: e.topic.map((t) => scValToNative(t)),
        value: scValToNative(e.value),
        txHash: e.txHash,
        ledger: e.ledger,
      });
      if (m) out.push(m);
    }
    return out;
  }

  private async eventsIn(
    startLedger: number,
    endLedger: number,
    filters: rpc.Server.GetEventsRequest["filters"],
  ): Promise<rpc.Api.EventResponse[]> {
    const out: rpc.Api.EventResponse[] = [];
    let page = await retryBusy(() => this.server.getEvents({ startLedger, endLedger, filters, limit: 200 }));
    for (;;) {
      // A cursor cannot be combined with an end ledger, so later pages may run past it.
      const inRange = page.events.filter((e) => e.ledger < endLedger);
      out.push(...inRange);
      if (page.events.length < 200 || inRange.length < page.events.length) return out;
      const { cursor } = page;
      page = await retryBusy(() => this.server.getEvents({ cursor, filters, limit: 200 }));
    }
  }

  /** Pays `amount` from a classical account into a customer's deposit address. Returns the tx hash. */
  async deposit(p: { customerId: bigint; amount: bigint; from: Keypair; asset?: string }): Promise<string> {
    const args = [
      new Address(p.from.publicKey()).toScVal(),
      new Address(this.depositAddress(p.customerId)).toScVal(),
      nativeToScVal(p.amount, { type: "i128" }),
    ];
    return (await this.sendAs(p.from, new Contract(p.asset ?? this.nativeAsset).call("transfer", ...args))).hash;
  }

  /**
   * Moves funds out of the vault. The asset contract asks the vault to
   * authorize the transfer; the vault's `__check_auth` accepts only when both
   * signatures verify and the transfer fits the policy (approved destination,
   * daily limit, not frozen). A rejection found in
   * simulation is returned, not thrown.
   */
  async withdraw(p: WithdrawParams): Promise<WithdrawResult> {
    const args = [
      new Address(this.contractId).toScVal(),
      new Address(p.to).toScVal(),
      nativeToScVal(p.amount, { type: "i128" }),
    ];
    return this.invoke({ contract: p.asset ?? this.nativeAsset, method: "transfer", args, signer: p.signer, feePayer: p.feePayer });
  }

  /** `prepare` for a withdrawal: the Ed25519 and ML-DSA-65 halves can then be signed apart. */
  prepareWithdrawal(p: { to: string; amount: bigint; feePayer: string; asset?: string; validFor?: number }) {
    const args = [
      new Address(this.contractId).toScVal(),
      new Address(p.to).toScVal(),
      nativeToScVal(p.amount, { type: "i128" }),
    ];
    return this.prepare({ contract: p.asset ?? this.nativeAsset, method: "transfer", args, feePayer: p.feePayer, validFor: p.validFor });
  }

  // ---- Policy changes: the vault authorizes these itself, so both keys sign.

  /** Lowering applies now; raising applies after the vault's delay. Refused while frozen. */
  setLimit(asset: string, amount: bigint, signer: Signer, feePayer: Keypair) {
    return this.self("set_limit", [new Address(asset).toScVal(), nativeToScVal(amount, { type: "i128" })], signer, feePayer);
  }
  /** The destination can receive funds once the vault's delay has passed. An M... approves that muxed id alone. */
  allow(destination: string, signer: Signer, feePayer: Keypair) {
    return this.self("allow", [new Address(destination).toScVal()], signer, feePayer);
  }
  disallow(destination: string, signer: Signer, feePayer: Keypair) {
    return this.self("disallow", [new Address(destination).toScVal()], signer, feePayer);
  }
  unfreeze(signer: Signer, feePayer: Keypair) {
    return this.self("unfreeze", [], signer, feePayer);
  }
  cancelRecovery(signer: Signer, feePayer: Keypair) {
    return this.self("cancel_recovery", [], signer, feePayer);
  }
  rotate(next: { ed: Uint8Array; pq: Uint8Array }, signer: Signer, feePayer: Keypair) {
    return this.self("rotate", [bytes(next.ed), bytes(next.pq)], signer, feePayer);
  }
  /** Replaces the guardian at once. Signed by the vault's keys and the recovery address together. */
  replaceGuardian(guardian: string, signer: Signer, recovery: HybridRole) {
    return this.invoke({
      contract: this.contractId,
      method: "replace_guardian",
      args: [new Address(guardian).toScVal()],
      signer,
      signers: { [recovery.contract]: recovery.signer },
      feePayer: recovery.feePayer,
    });
  }
  /** Replaces the recovery address at once and drops its proposal. Signed by the vault's keys and the guardian together. */
  replaceRecovery(recovery: string, signer: Signer, guardian: HybridRole) {
    return this.invoke({
      contract: this.contractId,
      method: "replace_recovery",
      args: [new Address(recovery).toScVal()],
      signer,
      signers: { [guardian.contract]: guardian.signer },
      feePayer: guardian.feePayer,
    });
  }

  // ---- Guardian and recovery: a hybrid role contract, or a classical account
  // signing as the tx source.

  /** Stops all withdrawals. Signed by the guardian. */
  freeze(guardian: Keypair | HybridRole) {
    return this.callAs(guardian, "freeze", []);
  }
  /**
   * Cancels a pending change. Signed by the guardian. `target` is the destination,
   * the asset contract (its limit raise) or the recovery address (its recovery).
   */
  veto(target: string, guardian: Keypair | HybridRole) {
    return this.callAs(guardian, "veto", [new Address(target).toScVal()]);
  }
  /** Proposes a new key pair, installed after the delay unless the current keys cancel it. */
  startRecovery(next: { ed: Uint8Array; pq: Uint8Array }, recovery: Keypair | HybridRole) {
    return this.callAs(recovery, "start_recovery", [signersScVal(next)]);
  }
  /** Anyone can install a recovery once its delay has passed. */
  finishRecovery(feePayer: Keypair) {
    return this.callAs(feePayer, "finish_recovery", []);
  }

  // ---- Policy reads.

  async policy(asset = this.nativeAsset): Promise<AssetPolicy> {
    const p = (await this.read(this.contractId, "policy", [new Address(asset).toScVal()])) as Record<string, bigint>;
    return { limit: p.limit, spentToday: p.spent_today, pendingLimit: p.pending_limit, pendingEta: Number(p.pending_eta) };
  }
  async config(): Promise<{ guardian: string; recovery: string; delay: number }> {
    const c = (await this.read(this.contractId, "config", [])) as { guardian: string; recovery: string; delay: bigint };
    return { ...c, delay: Number(c.delay) };
  }
  async frozen(): Promise<boolean> {
    return (await this.read(this.contractId, "frozen", [])) as boolean;
  }
  /** Unix time at which a requested unfreeze applies, or null if none is pending. */
  async unfreezeAt(): Promise<number | null> {
    const t = await this.read(this.contractId, "unfreeze_at", []);
    return t == null ? null : Number(t);
  }
  /** Unix time from which `destination` may receive funds, or null if it is not approved. */
  async allowedFrom(destination: string): Promise<number | null> {
    const t = await this.read(this.contractId, "allowed_from", [new Address(destination).toScVal()]);
    return t == null ? null : Number(t);
  }
  async recovery(): Promise<{ ed: Uint8Array; pqSha256: string; eta: number } | null> {
    const r = (await this.read(this.contractId, "recovery", [])) as
      | { signers: { ed: Uint8Array; pq: Uint8Array }; eta: bigint }
      | undefined;
    if (!r) return null;
    const pqSha256 = toHex(sha256(r.signers.pq));
    return { ed: r.signers.ed, pqSha256, eta: Number(r.eta) };
  }

  private self(method: string, args: xdr.ScVal[], signer: Signer, feePayer: Keypair) {
    return this.invoke({ contract: this.contractId, method, args, signer, feePayer });
  }

  /**
   * Calls any contract function whose authorization the vault must give,
   * signing every authorization entry with `signer`, or with the one given for
   * its address in `signers`.
   */
  async invoke(p: {
    contract: string;
    method: string;
    args: xdr.ScVal[];
    signer: Signer;
    signers?: Record<string, Signer>;
    feePayer: Keypair;
  }): Promise<WithdrawResult> {
    const req = await this.prepare({ ...p, feePayer: p.feePayer.publicKey() });
    if ("ok" in req) return req;
    const signatures = req.payloads.map((h, i) => {
      const by = entryAddress(xdr.SorobanAuthorizationEntry.fromXDR(req.entries[i], "base64"));
      return ((by && p.signers?.[by]) || p.signer)(fromHex(h));
    });
    return this.submitPrepared(req, signatures, p.feePayer);
  }

  /**
   * First half of a call the vault must authorize: records the authorization
   * entries and returns the payloads to sign. The result is plain JSON, so the
   * Ed25519 and ML-DSA-65 halves can be signed on different machines.
   */
  async prepare(p: {
    contract: string;
    method: string;
    args: xdr.ScVal[];
    /** Public key of the account that will pay the fee and send the transaction. */
    feePayer: string;
    /** Ledgers the signatures stay valid for (about 5 s each). Default 720, one hour. */
    validFor?: number;
  }): Promise<PreparedCall | Extract<WithdrawResult, { ok: false }>> {
    const call = { contract: p.contract, method: p.method, args: p.args.map((a) => a.toXDR("base64")) };
    const recorded = await this.server.simulateTransaction(await this.build(call, p.feePayer));
    if (rpc.Api.isSimulationError(recorded)) return this.failure(recorded.error, recorded.events) as Extract<WithdrawResult, { ok: false }>;

    const validUntil = (await this.server.getLatestLedger()).sequence + (p.validFor ?? 720);
    const payloads: string[] = [];
    const entries = await Promise.all(
      (recorded.result?.auth ?? []).map((entry, i) =>
        authorizeEntry(entry, async (_preimage, payload) => {
          payloads[i] = toHex(payload);
          return { signatureScVal: xdr.ScVal.scvVoid() };
        }, validUntil, this.networkPassphrase),
      ),
    );
    return {
      network: this.networkPassphrase,
      vault: this.contractId,
      ...call,
      feePayer: p.feePayer,
      validUntil,
      entries: entries.map((e) => e.toXDR("base64")),
      payloads,
    };
  }

  /**
   * Second half: attaches one hybrid signature per payload, simulates (this
   * runs `__check_auth` and the policy) and submits.
   */
  async submitPrepared(req: PreparedCall, signatures: HybridSignature[], feePayer: Keypair): Promise<WithdrawResult> {
    if (feePayer.publicKey() !== req.feePayer) throw new Error(`prepared for fee payer ${req.feePayer}`);
    if (signatures.length !== req.entries.length) throw new Error("one signature per payload is needed");
    const auth = await Promise.all(
      req.entries.map((e, i) =>
        authorizeEntry(xdr.SorobanAuthorizationEntry.fromXDR(e, "base64"), async (_preimage, payload) => {
          if (toHex(payload) !== req.payloads[i]) throw new Error("payload changed since prepare");
          return { signatureScVal: hybridScVal(signatures[i]) };
        }, req.validUntil, this.networkPassphrase),
      ),
    );
    const unsigned = await this.build(req, feePayer.publicKey(), auth);
    const sim = await this.server.simulateTransaction(unsigned);
    if (rpc.Api.isSimulationError(sim)) return this.failure(sim.error, sim.events);

    const tx = rpc.assembleTransaction(unsigned, sim).build();
    tx.sign(feePayer);
    const hash = await this.submit(tx);
    return {
      ok: true,
      hash,
      envelopeBytes: tx.toEnvelope().toXDR().length,
      cpuInstructions: Number(sim.transactionData.build().resources.instructions),
    };
  }

  private async build(
    call: { contract: string; method: string; args: string[] },
    feePayer: string,
    auth?: xdr.SorobanAuthorizationEntry[],
  ) {
    const source = await this.server.getAccount(feePayer);
    const args = call.args.map((a) => xdr.ScVal.fromXDR(a, "base64"));
    return new TransactionBuilder(source, { fee: MAX_INCLUSION_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(Operation.invokeContractFunction({ contract: call.contract, function: call.method, args, auth }))
      .setTimeout(TX_SECONDS)
      .build();
  }

  /** Calls a vault function as a role contract, or as a classical account that is also the tx source. */
  private async callAs(account: Keypair | HybridRole, method: string, args: xdr.ScVal[]): Promise<WithdrawResult> {
    if ("contract" in account) {
      return this.invoke({ contract: this.contractId, method, args, signer: account.signer, feePayer: account.feePayer });
    }
    try {
      const r = await this.sendAs(account, new Contract(this.contractId).call(method, ...args));
      return { ok: true, hash: r.hash, envelopeBytes: r.envelopeBytes, cpuInstructions: r.cpuInstructions };
    } catch (e) {
      if (e instanceof SimulationFailed) return this.failure(e.message, e.events);
      throw e;
    }
  }

  /** Simulates, signs as `account` (the tx source) and submits one operation. */
  private async sendAs(account: Keypair, op: xdr.Operation) {
    const source = await this.server.getAccount(account.publicKey());
    const tx = new TransactionBuilder(source, { fee: MAX_INCLUSION_FEE, networkPassphrase: this.networkPassphrase })
      .addOperation(op)
      .setTimeout(TX_SECONDS)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new SimulationFailed(sim.error, sim.events);
    const ready = rpc.assembleTransaction(tx, sim).build();
    ready.sign(account);
    return {
      hash: await this.submit(ready),
      retval: sim.result?.retval,
      envelopeBytes: ready.toEnvelope().toXDR().length,
      cpuInstructions: Number(sim.transactionData.build().resources.instructions),
    };
  }

  /** Sends a signed transaction and waits for it to be final. */
  async submit(tx: Transaction): Promise<string> {
    const sent = await this.server.sendTransaction(tx).catch((e: Error) => {
      // The node may have taken it before the connection dropped.
      throw new Error(`transaction ${toHex(tx.hash())} may have been sent: look it up before sending another (${e.message})`);
    });
    if (sent.status === "ERROR") throw new Error(`rejected by RPC: ${sent.errorResult?.toXDR("base64")}`);
    if (sent.status === "TRY_AGAIN_LATER") throw new Error("the network is busy and did not take the transaction: try again");
    // One look a second until the transaction can no longer be included, so NOT_FOUND means it never will be.
    // A look that fails says nothing about the transaction, which may still land: keep looking.
    let status = "unknown";
    for (let i = 0; i < TX_SECONDS + 10 && status !== "SUCCESS" && status !== "FAILED"; i++) {
      if (i) await new Promise((r) => setTimeout(r, 1000));
      status = await this.server.getTransaction(sent.hash).then((t) => t.status, () => "unknown");
    }
    if (status === "unknown")
      throw new Error(`transaction ${sent.hash} was sent but could not be confirmed: look it up before sending another`);
    if (status !== "SUCCESS") throw new Error(`transaction ${sent.hash} ended ${status}`);
    return sent.hash;
  }

  /**
   * A refusal, named after the vault's error code when the vault raised it.
   * RPC puts the error in the simulation's diagnostic events. Token contracts
   * use the same small numbers for other errors, so theirs stay unnamed.
   */
  private failure(reason: string, events: xdr.DiagnosticEvent[] = []): WithdrawResult {
    const vaultId = toHex(new Address(this.contractId).toBuffer());
    for (const { event } of events) {
      if (!event.contractId || toHex(event.contractId.toXDR()) !== vaultId) continue;
      const wire = JSON.stringify(event.toXdrObject(), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
      const code = Number(/"contractCode":(\d+)/.exec(wire)?.[1]);
      if (code in VAULT_ERRORS) return { ok: false, reason, error: VAULT_ERRORS[code as keyof typeof VAULT_ERRORS] };
    }
    return { ok: false, reason };
  }

  private async read(contract: string, method: string, args: xdr.ScVal[]): Promise<unknown> {
    const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(new Contract(contract).call(method, ...args))
      .setTimeout(30)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    return scValToNative(sim.result!.retval);
  }
}

class SimulationFailed extends Error {
  events: xdr.DiagnosticEvent[];
  constructor(message: string, events: xdr.DiagnosticEvent[] = []) {
    super(message);
    this.events = events;
  }
}

const bytes = (b: Uint8Array) => nativeToScVal(b);

/** Encodes a key pair as the contract's `Signers` struct. */
export function signersScVal(s: { ed: Uint8Array; pq: Uint8Array }): xdr.ScVal {
  return nativeToScVal(
    { ed: s.ed, pq: s.pq },
    { type: { ed: ["symbol", null], pq: ["symbol", null] } },
  );
}

/** Encodes the signature as the contract's `HybridSig` struct (a symbol-keyed map). */
function hybridScVal(sig: { ed: Uint8Array; pq: Uint8Array }): xdr.ScVal {
  return nativeToScVal(
    { ed: sig.ed, pq: sig.pq },
    { type: { ed: ["symbol", null], pq: ["symbol", null] } },
  );
}

// Public RPC answers -32001 or HTTP 429 when a client scans too fast; wait and try again.
async function retryBusy<T>(call: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (e) {
      // The SDK rejects with the raw JSON-RPC error object, not an Error.
      const message = (e as { message?: string }).message ?? "";
      if (i >= attempts || !/processing limit|status code 429/.test(message)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

// A little under the seven days of events public testnet RPC keeps.
const EVENT_WINDOW = 120_000;
// Ledgers per getEvents request (about 2.8 hours).
const SCAN_SPAN = 2_000;
const SCAN_PARALLEL = 6;

// Read-only simulation needs a source account but never loads or checks it.
const NULL_ACCOUNT = StrKey.encodeEd25519PublicKey(new Uint8Array(32));

/** Byte order of two XDR encodings, as ScMap keys must be sorted. */
function compareBytes(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}
