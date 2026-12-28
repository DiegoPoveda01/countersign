"use client";

import { useEffect, useState } from "react";
import { POLICY, RPC_URL, STATE_KEYS } from "@/lib/evidence";

// The vault's policy as the contract stores it right now, read in the browser
// with one getLedgerEntries call to a public testnet node.

type JsonVal = {
  i128?: string;
  u64?: string;
  bool?: boolean;
  address?: string;
  symbol?: string;
  vec?: JsonVal[];
  map?: { key: JsonVal; val: JsonVal }[];
};
type Entry = { keyJson: { contract_data: { key: JsonVal | string } }; dataJson: { contract_data: { val: JsonVal & { contract_instance?: { storage?: { key: JsonVal; val: JsonVal }[] } } } } };

type State = {
  limit: bigint;
  pendingLimit: bigint;
  pendingEta: number;
  spentToday: bigint;
  frozen: boolean;
  unfreezeEta: number | null;
  recoveryEta: number | null;
  guardian: string;
  recovery: string;
  delayHours: number;
};
type Status = "loading" | "live" | "offline";

const field = (v: JsonVal | undefined, k: string) => v?.map?.find((m) => m.key.symbol === k)?.val;

function read(entries: Entry[]): State {
  const byKey = (name: string) =>
    entries.find((e) => {
      const k = e.keyJson.contract_data.key;
      return typeof k === "object" && k.vec?.[0]?.symbol === name;
    })?.dataJson.contract_data.val;
  const storage =
    entries.find((e) => e.keyJson.contract_data.key === "ledger_key_contract_instance")?.dataJson.contract_data.val
      .contract_instance?.storage ?? [];
  const instance = (name: string) => storage.find((s) => s.key.vec?.[0]?.symbol === name)?.val;

  const limit = byKey("Limit");
  const spent = byKey("Spent");
  const config = instance("Config");
  const pendingEta = Number(field(limit, "eta")?.u64 ?? 0);
  const today = Math.floor(Date.now() / 86_400_000);
  const recoveryEta = field(instance("Recovery"), "eta")?.u64;
  const unfreezeEta = instance("Unfreeze")?.u64;
  const unfrozen = unfreezeEta !== undefined && Number(unfreezeEta) * 1000 <= Date.now();
  return {
    limit: BigInt(field(limit, "amount")?.i128 ?? 0),
    pendingLimit: BigInt(field(limit, "pending")?.i128 ?? 0),
    pendingEta,
    spentToday: Number(field(spent, "day")?.u64 ?? -1) === today ? BigInt(field(spent, "amount")?.i128 ?? 0) : 0n,
    frozen: (instance("Frozen")?.bool ?? false) && !unfrozen,
    unfreezeEta: unfreezeEta === undefined || unfrozen ? null : Number(unfreezeEta),
    recoveryEta: recoveryEta === undefined ? null : Number(recoveryEta),
    guardian: field(config, "guardian")?.address ?? POLICY.guardian,
    recovery: field(config, "recovery")?.address ?? POLICY.recovery,
    delayHours: Number(field(config, "delay")?.u64 ?? POLICY.delayHours * 3600) / 3600,
  };
}

const recorded: State = {
  limit: POLICY.dailyLimit,
  pendingLimit: 0n,
  pendingEta: 0,
  spentToday: 0n,
  frozen: false,
  unfreezeEta: null,
  recoveryEta: null,
  guardian: POLICY.guardian,
  recovery: POLICY.recovery,
  delayHours: POLICY.delayHours,
};

const xlm = (stroops: bigint) => `${(Number(stroops) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7 })} XLM`;
const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const when = (eta: number) => new Date(eta * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

export function LivePolicy() {
  const [state, setState] = useState<State>(recorded);
  const [status, setStatus] = useState<Status>("loading");

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch(RPC_URL, {
          method: "POST",
          signal: AbortSignal.timeout(14_000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "getLedgerEntries",
            params: { keys: Object.values(STATE_KEYS), xdrFormat: "json" },
          }),
        });
        const body = await res.json();
        if (body.error) throw new Error(body.error.message);
        if (stop) return;
        setState(read(body.result.entries));
        setStatus("live");
      } catch {
        if (!stop) setStatus("offline");
      }
    };
    load();
    const t = setInterval(load, 15_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  const used = state.limit > 0n ? Number((state.spentToday * 100n) / state.limit) : 0;
  const rows: [string, React.ReactNode, string?][] = [
    [
      "Spent today",
      <span key="s" className="inline-flex items-center gap-3">
        <span className="inline-block h-[3px] w-24 bg-line-2">
          <span className="block h-full bg-accent" style={{ width: `${Math.min(used, 100)}%` }} />
        </span>
        {xlm(state.spentToday)} of {xlm(state.limit)}
      </span>,
      "resets at 00:00 UTC",
    ],
    [
      "Raised limit",
      state.pendingEta > 0 ? `${xlm(state.pendingLimit)} from ${when(state.pendingEta)}` : "none pending",
      `a raise waits ${state.delayHours} h, a cut is immediate`,
    ],
    ["Destinations", `treasury ${shortAddr(POLICY.treasury)}`, `a new one waits ${state.delayHours} h`],
    [
      "Vault",
      <span key="f" className={state.frozen ? "text-red" : "text-green"}>
        {!state.frozen ? "open" : state.unfreezeEta ? `frozen until ${when(state.unfreezeEta)}` : "frozen by the guardian"}
      </span>,
      `both keys unfreeze after ${state.delayHours} h; a new freeze cancels it`,
    ],
    ["Guardian", shortAddr(state.guardian), "can freeze and veto, cannot move funds"],
    [
      "Recovery",
      state.recoveryEta === null ? "no new keys proposed" : <span key="r" className="text-accent">new keys from {when(state.recoveryEta)}</span>,
      `${shortAddr(state.recovery)} proposes; the keys cancel unless frozen, the guardian can veto`,
    ],
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-line-2 bg-panel font-mono text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-2 px-5 py-3.5">
        <span className="text-soft">policy, read from the contract&apos;s storage</span>
        {status === "live" ? (
          <span className="inline-flex items-center gap-2 text-xs text-green">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-green opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-1.5 rounded-full bg-green" />
            </span>
            live
          </span>
        ) : (
          <span className="text-xs text-faint">{status === "loading" ? "reading…" : "node not answering, showing the last known policy"}</span>
        )}
      </div>
      <dl>
        {rows.map(([k, v, note]) => (
          <div key={k} className="grid gap-1 border-b border-line px-5 py-3 last:border-b-0 sm:grid-cols-[140px_1fr]">
            <dt className="text-faint">{k}</dt>
            <dd className="text-soft">
              {v}
              {note && <span className="mt-0.5 block text-xs text-faint">{note}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
