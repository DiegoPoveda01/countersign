"use client";

import { useEffect, useRef, useState } from "react";
import {
  Keypair,
  Vault,
  ed25519OnlySigner,
  fromHex,
  generateKeys,
  hybridSigner,
  publicKeys,
  type VaultKeys,
  type WithdrawResult,
} from "countersign-vault-sdk";
import { WASM_HASH, contractUrl, short, txUrl } from "@/lib/evidence";

// A vault of your own on testnet, made in this tab. The keys are generated
// here and never leave it; the accounts are funded by friendbot.

const XLM = 10_000_000n;

type Line = { label: string; state: "run" | "ok" | "no" | "error"; detail?: string; hash?: string };
type Ctx = { vault: Vault; keys: VaultKeys; payer: Keypair; treasury: string; outsider: string };
type Outcome = { result: WithdrawResult; before?: { label: string; hash: string } };

const ATTACKS: { label: string; run: (c: Ctx) => Promise<Outcome> }[] = [
  {
    label: "Steal only the Ed25519 key, withdraw 10 XLM",
    run: async (c) => ({ result: await c.vault.withdraw({ to: c.treasury, amount: 10n * XLM, signer: ed25519OnlySigner(c.keys), feePayer: c.payer }) }),
  },
  {
    label: "Steal both keys, send 10 XLM to your own account",
    run: async (c) => ({ result: await c.vault.withdraw({ to: c.outsider, amount: 10n * XLM, signer: hybridSigner(c.keys), feePayer: c.payer }) }),
  },
  {
    label: "Steal both keys, take 120 XLM in one go",
    run: async (c) => ({ result: await c.vault.withdraw({ to: c.treasury, amount: 120n * XLM, signer: hybridSigner(c.keys), feePayer: c.payer }) }),
  },
  {
    label: "Withdraw 10 XLM as the custodian, to the treasury",
    run: async (c) => ({ result: await c.vault.withdraw({ to: c.treasury, amount: 10n * XLM, signer: hybridSigner(c.keys), feePayer: c.payer }) }),
  },
  {
    label: "Guardian freezes the vault, then steal both keys again",
    run: async (c) => {
      const freeze = await c.vault.freeze(c.payer);
      if (!freeze.ok) return { result: freeze };
      const result = await c.vault.withdraw({ to: c.treasury, amount: 10n * XLM, signer: hybridSigner(c.keys), feePayer: c.payer });
      return { result, before: { label: "Guardian froze the vault", hash: freeze.hash } };
    },
  },
];

const LAST = ATTACKS.length - 1; // the freeze

async function fund(address: string) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${address}`);
  if (!res.ok) throw new Error(`friendbot answered ${res.status}; try again in a minute`);
}

// The vault's errors, in plain words.
const WHY: Record<string, string> = {
  DestinationNotAllowed: "that address is not on the approved list",
  OverDailyLimit: "that is over the daily limit",
  Frozen: "the vault is frozen",
};

function refusal(r: Extract<WithdrawResult, { ok: false }>) {
  if (r.error) return `${WHY[r.error] ?? "refused by the vault"} (${r.error})`;
  if (/InvalidAction/.test(r.reason)) return "the ML-DSA-65 signature is missing (Error(Auth, InvalidAction))";
  return r.reason.split("\n")[0].slice(0, 120);
}

const message = (e: unknown) => String((e as { message?: string })?.message ?? e).slice(0, 160);

export default function Sandbox() {
  const [lines, setLines] = useState<Line[]>([]);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState<number[]>([]);

  const push = (l: Line) => setLines((ls) => [...ls, l]);
  const settle = (l: Partial<Line>) => setLines((ls) => [...ls.slice(0, -1), { ...ls[ls.length - 1], ...l }]);

  async function step<T>(label: string, work: () => Promise<T>, done: (v: T) => Partial<Line> = () => ({})) {
    push({ label, state: "run" });
    try {
      const v = await work();
      settle({ state: "ok", ...done(v) });
      return v;
    } catch (e) {
      settle({ state: "error", detail: message(e) });
      throw e;
    }
  }

  async function setup() {
    setBusy(true);
    setLines([]);
    setCtx(null);
    setUsed([]);
    try {
      const keys = await step("Ed25519 and ML-DSA-65 keys made in this tab", async () => generateKeys());
      const pub = publicKeys(keys);
      const payer = Keypair.random();
      const treasury = Keypair.random().publicKey();
      const outsider = Keypair.random().publicKey();
      await step("Fee payer, treasury and thief accounts funded by friendbot", () => Promise.all([payer.publicKey(), treasury, outsider].map(fund)));
      const { vault } = await step(
        "Your vault: 100 XLM a day, only to the treasury",
        () =>
          Vault.deploy({
            wasmHash: fromHex(WASM_HASH),
            signers: pub,
            guardian: payer.publicKey(),
            recovery: Keypair.random().publicKey(), // no step here uses it
            delay: 86_400,
            limits: { [Vault.connect({ contractId: "" }).nativeAsset]: 100n * XLM },
            allowed: [treasury],
            feePayer: payer,
          }),
        (r) => ({ hash: r.hash }),
      );
      await step("150 XLM deposited for customer 1", () => vault.deposit({ customerId: 1n, amount: 150n * XLM, from: payer }), (hash) => ({ hash }));
      setCtx({ vault, keys, payer, treasury, outsider });
    } catch {
      // The failed step already shows why.
    } finally {
      setBusy(false);
    }
  }

  // The launcher's button is the go-ahead; the ref keeps React's double mount from making two.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void setup();
  });

  async function attack(i: number) {
    if (!ctx) return;
    setBusy(true);
    setUsed((u) => [...u, i]);
    push({ label: ATTACKS[i].label, state: "run" });
    try {
      const { result, before } = await ATTACKS[i].run(ctx);
      if (before) settle({ label: before.label, state: "ok", hash: before.hash });
      if (before) push({ label: "Withdraw 10 XLM with both keys", state: "run" });
      settle(result.ok ? { state: "ok", detail: "released", hash: result.hash } : { state: "no", detail: refusal(result) });
    } catch (e) {
      settle({ state: "error", detail: message(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-line-2 bg-panel/80 p-5 font-mono text-[13px]">
      <ol className="space-y-2.5" aria-live="polite">
        {lines.map((l, i) => (
          <li key={i} className="grid grid-cols-[1.25rem_1fr] gap-2">
            <span className={l.state === "ok" || l.state === "no" ? "text-green" : l.state === "run" ? "text-accent" : "text-red"}>
              {l.state === "ok" || l.state === "no" ? "✓" : l.state === "run" ? "…" : "✕"}
            </span>
            <span className="text-soft">
              {l.label}
              {l.detail && <span className={l.state === "error" ? "text-red" : "text-green"}> · {l.state === "no" ? `Blocked: ${l.detail}` : l.detail}</span>}
              {l.hash && (
                <>
                  {" · "}
                  <a href={txUrl(l.hash)} target="_blank" rel="noreferrer" className="text-faint underline decoration-line-2 underline-offset-4">
                    {short(l.hash)}
                  </a>
                </>
              )}
            </span>
          </li>
        ))}
      </ol>

      {!ctx && !busy && lines.some((l) => l.state === "error") && (
        <button type="button" onClick={setup} className="mt-4 rounded-lg border border-line-2 px-4 py-2 text-soft">
          Try again
        </button>
      )}

      {ctx && (
        <>
          <p className="mt-5 break-all text-xs text-faint">
            Vault{" "}
            <a href={contractUrl(ctx.vault.contractId)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4">
              {ctx.vault.contractId}
            </a>
          </p>
          <div className="mt-5 grid gap-2">
            {ATTACKS.map((a, i) => (
              <button
                key={a.label}
                type="button"
                onClick={() => attack(i)}
                disabled={busy || used.includes(i) || (i === LAST && used.length < LAST)}
                className="rounded-lg border border-line-2 px-4 py-2.5 text-left text-soft transition-colors hover:border-accent disabled:opacity-40 disabled:hover:border-line-2"
              >
                {a.label}
              </button>
            ))}
          </div>
          {used.length < ATTACKS.length ? (
            <p className="mt-4 text-xs text-faint">The freeze unlocks after the other four: a frozen vault refuses everything. Reloading the page loses these keys.</p>
          ) : (
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <p className="text-soft">You had both keys. Only the treasury was ever paid.</p>
              <button type="button" onClick={setup} disabled={busy} className="rounded-lg border border-line-2 px-4 py-2 text-soft hover:border-accent">
                Start over with a new vault
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
