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
  type xdr,
} from "@stellar/stellar-sdk";
import { depositAddress } from "./muxed.ts";
import type { Signer } from "./signer.ts";
import { toMovement, type Movement } from "./ledger.ts";

export interface VaultOptions {
  contractId: string;
  rpcUrl?: string;
  networkPassphrase?: string;
}

export interface WithdrawParams {
  /** Destination G... or C... address. */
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
  | { ok: false; reason: string };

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
    const vault = new Address(this.contractId).toScVal().toXDR("base64");
    const filters: rpc.Server.GetEventsRequest["filters"] = [
      { type: "contract", contractIds: [asset], topics: [["*", "*", vault, "**"], ["*", vault, "*", "**"]] },
    ];
    const out: Movement[] = [];
    let page = await retryBusy(() =>
      this.server.getEvents({ startLedger: startLedger ?? Math.max(1, latest - EVENT_WINDOW), filters, limit: 200 }),
    );
    for (;;) {
      for (const e of page.events) {
        const m = toMovement(this.contractId, {
          topic: e.topic.map((t) => scValToNative(t)),
          value: scValToNative(e.value),
          txHash: e.txHash,
          ledger: e.ledger,
        });
        if (m) out.push(m);
      }
      // Each request scans a bounded range of ledgers; the cursor says where it stopped.
      const scannedTo = Number(BigInt(page.cursor.split("-")[0]) >> 32n);
      if (page.events.length < 200 && scannedTo >= page.latestLedger) return out;
      const cursor = page.cursor;
      page = await retryBusy(() => this.server.getEvents({ cursor, filters, limit: 200 }));
    }
  }

  /**
   * Moves funds out of the vault. The asset contract asks the vault to
   * authorize the transfer; the vault's `__check_auth` accepts only when both
   * signatures verify. A rejected authorization is returned, not thrown.
   */
  async withdraw(p: WithdrawParams): Promise<WithdrawResult> {
    const asset = p.asset ?? this.nativeAsset;
    const args = [
      new Address(this.contractId).toScVal(),
      new Address(p.to).toScVal(),
      nativeToScVal(p.amount, { type: "i128" }),
    ];
    const build = async (auth?: xdr.SorobanAuthorizationEntry[]) => {
      const source = await this.server.getAccount(p.feePayer.publicKey());
      return new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: this.networkPassphrase })
        .addOperation(Operation.invokeContractFunction({ contract: asset, function: "transfer", args, auth }))
        .setTimeout(120)
        .build();
    };

    // 1. Record which authorizations the transfer needs.
    const recorded = await this.server.simulateTransaction(await build());
    if (rpc.Api.isSimulationError(recorded)) return { ok: false, reason: recorded.error };

    // 2. Sign each one with both keys.
    const validUntil = (await this.server.getLatestLedger()).sequence + 100;
    const auth = await Promise.all(
      (recorded.result?.auth ?? []).map((entry) =>
        authorizeEntry(entry, async (_preimage, payload) => ({
          signatureScVal: hybridScVal(p.signer(payload)),
        }), validUntil, this.networkPassphrase),
      ),
    );

    // 3. Simulate again with real signatures: this runs __check_auth.
    const unsigned = await build(auth);
    const sim = await this.server.simulateTransaction(unsigned);
    if (rpc.Api.isSimulationError(sim)) return { ok: false, reason: sim.error };

    const tx = rpc.assembleTransaction(unsigned, sim).build();
    tx.sign(p.feePayer);
    const hash = await this.submit(tx);
    return {
      ok: true,
      hash,
      envelopeBytes: tx.toEnvelope().toXDR().length,
      cpuInstructions: Number(sim.transactionData.build().resources.instructions),
    };
  }

  /** Sends a signed transaction and waits for it to be final. */
  async submit(tx: Transaction): Promise<string> {
    const sent = await this.server.sendTransaction(tx);
    if (sent.status === "ERROR") throw new Error(`rejected by RPC: ${sent.errorResult?.toXDR("base64")}`);
    const done = await this.server.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== "SUCCESS") throw new Error(`transaction ${sent.hash} ended ${done.status}`);
    return sent.hash;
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

/** Encodes the signature as the contract's `HybridSig` struct (a symbol-keyed map). */
function hybridScVal(sig: { ed: Uint8Array; pq: Uint8Array }): xdr.ScVal {
  return nativeToScVal(
    { ed: Buffer.from(sig.ed), pq: Buffer.from(sig.pq) },
    { type: { ed: ["symbol", null], pq: ["symbol", null] } },
  );
}

// Public RPC answers -32001 when a client scans too fast; wait and try again.
async function retryBusy<T>(call: () => Promise<T>, attempts = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (e) {
      // The SDK rejects with the raw JSON-RPC error object, not an Error.
      const message = (e as { message?: string }).message ?? "";
      if (i >= attempts || !/processing limit/.test(message)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

// A little under the seven days of events public testnet RPC keeps.
const EVENT_WINDOW = 120_000;

// Read-only simulation needs a source account but never loads or checks it.
const NULL_ACCOUNT = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));
