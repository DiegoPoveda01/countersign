"use client";

import { useEffect, useRef, useState } from "react";
import { DEPOSITS, HYBRID_WITHDRAWAL, NATIVE_SAC, RPC_URL, START_LEDGER, VAULT_ID, short, txUrl } from "@/lib/evidence";
import { MAX_CUSTOMER_ID, depositAddress } from "@/lib/strkey";

// Per-customer balances rebuilt in the browser from the native asset
// contract's transfer events: deposits carry `to_muxed_id` (CAP-84).
// No backend, no database: JSON-RPC calls to a public testnet node.

type Row = { credited: bigint; lastTx: string };
type Book = { customers: Map<string, Row>; untagged: bigint; withdrawn: bigint; seen: Set<string> };
type Status = "loading" | "live" | "expired" | "busy" | "offline";

type JsonVal = { i128?: string; u64?: string; address?: string; symbol?: string; map?: { key: JsonVal; val: JsonVal }[] };
type RpcEvent = { id: string; ledger: number; txHash: string; topicJson: JsonVal[]; valueJson: JsonVal };
type RpcPage = { events: RpcEvent[]; cursor: string; latestLedger: number };

const VAULT_TOPIC = "AAAAEgAAAAGVkOjmyF/DPsLgWsR03KHqkXlkiOIAudniMdocr5H2Rw=="; // ScVal of VAULT_ID
const FILTERS = [
  { type: "contract", contractIds: [NATIVE_SAC], topics: [["*", "*", VAULT_TOPIC, "**"], ["*", VAULT_TOPIC, "*", "**"]] },
];

async function rpcCall<T>(method: string, params?: object): Promise<T> {
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

async function getEvents(startLedger: number, endLedger: number): Promise<RpcPage> {
  const params = { startLedger, endLedger, filters: FILTERS, pagination: { limit: 200 }, xdrFormat: "json" };
  return rpcCall<RpcPage>("getEvents", params);
}

// Public RPC refuses one request over a long range of the busy native asset
// contract, so read short ranges, a few at a time.
const SPAN = 2_000;
const PARALLEL = 6;

async function eventsIn(from: number, to: number): Promise<RpcPage> {
  const all: RpcEvent[] = [];
  for (let start = from; ; ) {
    const page = await getEvents(start, to);
    all.push(...page.events);
    if (page.events.length < 200) return { ...page, events: all };
    start = page.events[page.events.length - 1].ledger; // duplicates are skipped by id
  }
}

function apply(book: Book, e: RpcEvent) {
  if (book.seen.has(e.id)) return;
  book.seen.add(e.id);
  const [name, from, to] = e.topicJson;
  if (name?.symbol !== "transfer") return;
  const field = (k: string) => e.valueJson.map?.find((m) => m.key.symbol === k)?.val;
  const amount = BigInt(e.valueJson.i128 ?? field("amount")?.i128 ?? "0");
  const customer = field("to_muxed_id")?.u64;
  if (to?.address === VAULT_ID && from?.address !== VAULT_ID) {
    if (customer === undefined) book.untagged += amount;
    else {
      const row = book.customers.get(customer) ?? { credited: 0n, lastTx: e.txHash };
      book.customers.set(customer, { credited: row.credited + amount, lastTx: e.txHash });
    }
  } else if (from?.address === VAULT_ID && to?.address !== VAULT_ID) {
    book.withdrawn += amount;
  }
}

// The recorded run, shown until (or instead of) the live read.
function recordedBook(): Book {
  const customers = new Map<string, Row>();
  for (const d of DEPOSITS) customers.set(String(d.customer), { credited: BigInt(d.amount.replace(".", "")), lastTx: d.hash });
  return { customers, untagged: 0n, withdrawn: BigInt(HYBRID_WITHDRAWAL.amount.replace(".", "")), seen: new Set() };
}

const xlm = (stroops: bigint) => {
  const neg = stroops < 0n;
  const s = (neg ? -stroops : stroops).toString().padStart(8, "0");
  return `${neg ? "−" : ""}${Number(s.slice(0, -7)).toLocaleString("en-US")}.${s.slice(-7)}`;
};

export function LiveLedger() {
  const [book, setBook] = useState<Book>(recordedBook);
  const [status, setStatus] = useState<Status>("loading");
  const [ledger, setLedger] = useState<number | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const next = useRef(START_LEDGER); // first ledger not read yet
  const live = useRef<Book>({ customers: new Map(), untagged: 0n, withdrawn: 0n, seen: new Set() });

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const before = new Set(live.current.customers.keys());
        const counts = new Map([...live.current.customers].map(([k, r]) => [k, r.credited]));
        const latest = (await rpcCall<{ sequence: number }>("getLatestLedger")).sequence;
        while (next.current <= latest) {
          const starts: number[] = [];
          for (let i = 0; i < PARALLEL && next.current + i * SPAN <= latest; i++) starts.push(next.current + i * SPAN);
          const pages = await Promise.all(starts.map((from) => eventsIn(from, Math.min(from + SPAN, latest + 1))));
          if (stop) return;
          pages.forEach((p) => p.events.forEach((e) => apply(live.current, e)));
          next.current = Math.min(starts[starts.length - 1] + SPAN, latest + 1);
          setLedger(Math.min(next.current, latest));
        }
        if (stop) return;
        if (before.size) {
          const changed = [...live.current.customers].find(([k, r]) => !before.has(k) || counts.get(k) !== r.credited);
          if (changed) setFresh(changed[0]);
        }
        setBook({ ...live.current, customers: new Map(live.current.customers) });
        setStatus("live");
      } catch (e) {
        if (stop) return;
        if (/startLedger/i.test((e as Error).message)) {
          setStatus("expired");
          return; // events left the public node's window: keep the recorded run
        }
        const busy = /processing limit/i.test((e as Error).message);
        setStatus((s) => (s === "live" ? s : busy ? "busy" : "offline"));
      }
      timer = setTimeout(poll, 12_000);
    };
    poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);

  const rows = [...book.customers].sort((a, b) => (BigInt(a[0]) < BigInt(b[0]) ? -1 : 1));
  const deposited = rows.reduce((sum, [, r]) => sum + r.credited, book.untagged);
  const max = rows.reduce((m, [, r]) => (r.credited > m ? r.credited : m), 1n);

  return (
    <div className="overflow-hidden rounded-xl border border-line-2 bg-panel font-mono text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-2 px-5 py-3.5">
        <span className="text-soft">customer balances, rebuilt from chain events</span>
        <StatusChip status={status} ledger={ledger} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse">
          <thead>
            <tr className="text-left text-xs text-faint">
              {["Customer", "Deposit address", "Credited (XLM)", "Last deposit"].map((h, i) => (
                <th key={h} className={`border-b border-line px-5 py-2.5 font-medium ${i === 2 ? "text-right" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-soft">
            {rows.map(([id, r]) => (
              <tr key={id} className={`transition-colors duration-1000 ${fresh === id ? "bg-accent/10" : ""}`}>
                <td className="border-b border-line px-5 py-3 text-text">{id}</td>
                <td className="border-b border-line px-5 py-3 text-faint">{shortAddr(depositAddress(VAULT_ID, BigInt(id)))}</td>
                <td className="border-b border-line px-5 py-3 text-right">
                  <span className="mr-3 inline-block h-[3px] w-16 bg-line-2 align-middle">
                    <span className="block h-full bg-accent" style={{ width: `${Number((r.credited * 100n) / max)}%` }} />
                  </span>
                  {xlm(r.credited)}
                </td>
                <td className="border-b border-line px-5 py-3">
                  <a href={txUrl(r.lastTx)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4 hover:text-accent">
                    {short(r.lastTx)}
                  </a>
                </td>
              </tr>
            ))}
            {book.untagged > 0n && (
              <tr>
                <td className="border-b border-line px-5 py-3 text-faint" colSpan={2}>Sent to the plain vault address, no customer id</td>
                <td className="border-b border-line px-5 py-3 text-right">{xlm(book.untagged)}</td>
                <td className="border-b border-line" />
              </tr>
            )}
            <tr>
              <td className="border-b border-line px-5 py-3 text-faint" colSpan={2}>Withdrawn with both signatures</td>
              <td className="border-b border-line px-5 py-3 text-right">{xlm(-book.withdrawn)}</td>
              <td className="border-b border-line" />
            </tr>
            <tr className="text-text">
              <td className="px-5 py-3" colSpan={2}>Vault holds</td>
              <td className="px-5 py-3 text-right">{xlm(deposited - book.withdrawn)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <TryIt />
    </div>
  );
}

function StatusChip({ status, ledger }: { status: Status; ledger: number | null }) {
  if (status === "live")
    return (
      <span className="inline-flex items-center gap-2 text-xs text-green">
        <span className="relative flex size-1.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-green opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex size-1.5 rounded-full bg-green" />
        </span>
        live, ledger {ledger?.toLocaleString("en-US")}
      </span>
    );
  const text = {
    loading: "reading testnet…",
    expired: "recorded run: public RPC keeps 7 days of events",
    busy: "recorded run: public RPC busy, retrying",
    offline: "recorded run: testnet RPC unreachable",
  }[status];
  return <span className="text-xs text-faint">{text}</span>;
}

function TryIt() {
  const [raw, setRaw] = useState("2026");
  const [copied, setCopied] = useState(false);
  const valid = /^\d{1,20}$/.test(raw) && BigInt(raw) <= MAX_CUSTOMER_ID;
  const address = valid ? depositAddress(VAULT_ID, BigInt(raw)) : "";
  const command = `stellar contract invoke --id native --source me --network testnet -- transfer --from me --to ${address} --amount 10000000`;

  return (
    <div className="border-t border-line-2 px-5 py-5">
      <label className="flex flex-wrap items-center gap-3 text-xs text-faint">
        Try it. Customer id
        <input
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value.trim());
            setCopied(false);
          }}
          inputMode="numeric"
          aria-invalid={!valid}
          className="w-44 rounded-md border border-line-2 bg-ink px-2.5 py-1.5 text-[13px] text-text outline-none focus:border-accent"
        />
        {!valid && <span className="text-red">a whole number up to 2^64 − 1</span>}
      </label>
      {valid && (
        <>
          <p className="mt-3 text-xs break-all text-soft">{address}</p>
          <div className="mt-3 flex items-start gap-3 rounded-lg border border-line bg-ink px-3.5 py-3">
            <code className="flex-1 text-xs leading-relaxed break-all text-faint">{command}</code>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(command).then(() => setCopied(true))}
              className="min-h-8 shrink-0 rounded-md border border-line-2 px-2.5 text-xs text-soft hover:border-accent hover:text-accent"
            >
              {copied ? "copied" : "copy"}
            </button>
          </div>
          <p className="mt-2.5 text-xs text-faint">Send 1 testnet XLM to this address and a new row appears above within seconds.</p>
        </>
      )}
    </div>
  );
}

const shortAddr = (a: string) => `${a.slice(0, 8)}…${a.slice(-4)}`;
