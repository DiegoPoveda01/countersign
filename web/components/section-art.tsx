"use client";

import { animate, motion, useInView, useScroll, useTransform } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { DEPOSITS, HYBRID_WITHDRAWAL, VAULT_ID, short } from "@/lib/evidence";

const EASE = [0.16, 1, 0.3, 1] as const;
const ACCENT = "#4D8EFF";
const GREEN = "#3DD68C";
const STEEL = "#383A3E";
const LINE = "#232529";
const FAINT = "#767A82";

function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const seen = useInView(ref, { once: true, margin: "0px 0px -15% 0px" });
  return [ref, seen] as const;
}

/* ---------- How it works: one small machine per step ---------- */

const tiny = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;
const VAULT = tiny(VAULT_ID);
const MUXED = tiny(DEPOSITS[2].address); // customer 1003

/** Step 1: the customer id slides into the vault address and a new address prints out. */
export function AddressArt() {
  const [ref, on] = useSeen<SVGSVGElement>();
  return (
    <svg ref={ref} viewBox="0 0 260 120" className="h-auto w-full" aria-hidden="true">
      <rect x="8" y="22" width="112" height="34" rx="6" fill="none" stroke={STEEL} />
      <text x="20" y="44" fill="#c6cad3" fontSize="12" fontFamily="var(--font-geist-mono)">{VAULT}</text>
      <motion.g
        initial={{ x: 0, opacity: 0 }}
        animate={on ? { x: [0, 0, 92], opacity: [0, 1, 1] } : {}}
        transition={{ duration: 1.6, times: [0, 0.3, 1], ease: EASE }}
      >
        <rect x="30" y="72" width="66" height="26" rx="13" fill="none" stroke={ACCENT} />
        <text x="42" y="89" fill={ACCENT} fontSize="12" fontFamily="var(--font-geist-mono)">id 1003</text>
      </motion.g>
      <motion.path
        d="M126 39 H150 M144 33 L150 39 L144 45"
        stroke={FAINT}
        fill="none"
        strokeWidth="1.5"
        initial={{ pathLength: 0 }}
        animate={on ? { pathLength: 1 } : {}}
        transition={{ duration: 0.6, delay: 1.3 }}
      />
      <text x="158" y="44" fontSize="12" fontFamily="var(--font-geist-mono)">
        {MUXED.split("").map((ch, i) => (
          <motion.tspan
            key={i}
            fill={GREEN}
            initial={{ opacity: 0 }}
            animate={on ? { opacity: 1 } : {}}
            transition={{ delay: 1.6 + i * 0.07 }}
          >
            {ch}
          </motion.tspan>
        ))}
      </text>
      <motion.text
        x="158"
        y="64"
        fill={FAINT}
        fontSize="10"
        fontFamily="var(--font-geist-mono)"
        initial={{ opacity: 0 }}
        animate={on ? { opacity: 1 } : {}}
        transition={{ delay: 2.3 }}
      >
        muxed, CAP-84
      </motion.text>
    </svg>
  );
}

/** Step 2: a deposit drops into the customer's box and the box lights up. */
export function DepositArt() {
  const [ref, on] = useSeen<SVGSVGElement>();
  const boxes = [1000, 1001, 1002, 1003];
  return (
    <svg ref={ref} viewBox="0 0 260 120" className="h-auto w-full" aria-hidden="true">
      {boxes.map((id, i) => {
        const hit = id === 1001;
        return (
          <g key={id}>
            <motion.rect
              x={14 + i * 60}
              y="58"
              width="52"
              height="46"
              rx="4"
              fill="none"
              initial={{ stroke: STEEL }}
              animate={on && hit ? { stroke: ACCENT } : {}}
              transition={{ delay: 1.05, duration: 0.3 }}
            />
            <circle cx={22 + i * 60} cy="66" r="2" fill={hit ? ACCENT : STEEL} opacity={hit ? 0.9 : 1} />
            <text x={20 + i * 60} y="98" fill={FAINT} fontSize="10" fontFamily="var(--font-geist-mono)">
              {id}
            </text>
          </g>
        );
      })}
      <motion.g
        initial={{ y: -40, opacity: 0 }}
        animate={on ? { y: [-40, 0, 0], opacity: [0, 1, 0] } : {}}
        transition={{ duration: 1.3, times: [0, 0.75, 1], ease: "easeIn" }}
      >
        <circle cx="100" cy="40" r="11" fill="none" stroke={ACCENT} strokeWidth="1.5" />
        <text x="100" y="44" textAnchor="middle" fill={ACCENT} fontSize="11" fontFamily="var(--font-geist-mono)">
          5
        </text>
      </motion.g>
      <motion.text
        x="112"
        y="84"
        fill={ACCENT}
        fontSize="11"
        fontFamily="var(--font-geist-mono)"
        initial={{ opacity: 0, y: 6 }}
        animate={on ? { opacity: 1, y: 0 } : {}}
        transition={{ delay: 1.2, duration: 0.5 }}
      >
        +5
      </motion.text>
      <motion.text
        x="14"
        y="24"
        fill={FAINT}
        fontSize="10"
        fontFamily="var(--font-geist-mono)"
        initial={{ opacity: 0 }}
        animate={on ? { opacity: 1 } : {}}
        transition={{ delay: 1.4 }}
      >
        transfer, to_muxed_id=1001
      </motion.text>
    </svg>
  );
}

function MiniDial({ cx, on, delay, label }: { cx: number; on: boolean; delay: number; label: string }) {
  return (
    <g>
      <motion.circle
        cx={cx}
        cy="52"
        r="26"
        fill="none"
        strokeWidth="1.5"
        initial={{ stroke: STEEL }}
        animate={on ? { stroke: GREEN } : {}}
        transition={{ delay: delay + 0.8, duration: 0.3 }}
      />
      <motion.g
        style={{ originX: `${cx}px`, originY: "52px" }}
        initial={{ rotate: 0 }}
        animate={on ? { rotate: 230 } : {}}
        transition={{ delay, duration: 1, ease: EASE }}
      >
        <line x1={cx} y1="52" x2={cx} y2="32" stroke="#c6cad3" strokeWidth="2" strokeLinecap="round" />
      </motion.g>
      <circle cx={cx} cy="52" r="3" fill="#c6cad3" />
      <text x={cx} y="98" textAnchor="middle" fill={FAINT} fontSize="10" fontFamily="var(--font-geist-mono)">
        {label}
      </text>
    </g>
  );
}

/** Step 3: both dials turn, both go green, the bolt slides back. */
export function ReleaseArt() {
  const [ref, on] = useSeen<SVGSVGElement>();
  return (
    <svg ref={ref} viewBox="0 0 260 120" className="h-auto w-full" aria-hidden="true">
      <MiniDial cx={48} on={on} delay={0.2} label="ed25519" />
      <MiniDial cx={132} on={on} delay={0.7} label="ml-dsa-65" />
      <rect x="186" y="40" width="62" height="24" rx="3" fill="none" stroke={LINE} />
      <motion.rect
        x="190"
        y="44"
        width="40"
        height="16"
        rx="2"
        initial={{ x: 0, fill: STEEL }}
        animate={on ? { x: -22, fill: GREEN } : {}}
        transition={{ delay: 1.7, duration: 0.6, ease: EASE }}
      />
      <motion.text
        x="186"
        y="98"
        fill={GREEN}
        fontSize="10"
        fontFamily="var(--font-geist-mono)"
        initial={{ opacity: 0 }}
        animate={on ? { opacity: 1 } : {}}
        transition={{ delay: 2.1 }}
      >
        released
      </motion.text>
    </svg>
  );
}

/* ---------- The price of the second key ---------- */

function CountUp({ to, on, delay }: { to: number; on: boolean; delay: number }) {
  const [n, setN] = useState(to); // the real value in the static HTML; it counts up once seen
  useEffect(() => {
    if (!on) return;
    const c = animate(0, to, { duration: 1.4, delay, ease: EASE, onUpdate: (v) => setN(Math.round(v)) });
    return () => c.stop();
  }, [on, to, delay]);
  return <>{n.toLocaleString("en-US")}</>;
}

export function SizeBars({ sizes }: { sizes: { label: string; bytes: number }[] }) {
  const [ref, on] = useSeen<HTMLDListElement>();
  const max = Math.max(...sizes.map((s) => s.bytes));
  const colors = [ACCENT, "#2F6B4E", GREEN, "#46494F"];
  return (
    <dl ref={ref} className="font-mono text-[13px] text-soft">
      {sizes.map((s, i) => (
        <div
          key={s.label}
          className="grid grid-cols-[150px_1fr_64px] items-center gap-3.5 border-b border-line py-3 last:border-0 sm:grid-cols-[190px_1fr_70px]"
        >
          <dt className="text-muted">{s.label}</dt>
          <span className="relative block h-2.5">
            <motion.span
              className="absolute inset-y-0 left-0 block min-w-[3px] origin-left rounded-sm"
              style={{ width: `${(s.bytes / max) * 100}%`, background: colors[i] }}
              initial={{ scaleX: 0 }}
              animate={on ? { scaleX: 1 } : {}}
              transition={{ duration: 1.4, delay: 0.15 * i, ease: EASE }}
            />
          </span>
          <dd className="text-right tabular-nums">
            <CountUp to={s.bytes} on={on} delay={0.15 * i} /> B
          </dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------- Integrate: the testnet run, replayed ---------- */

type Line = { t: string; c?: string };
const REPLAY: Line[] = [
  { t: "withdraw 2 XLM, signed with ed25519", c: "text-soft" },
  { t: "  __check_auth  ed25519 ok, ml_dsa_65 missing", c: "text-faint" },
  { t: "  rejected      Error(Auth, InvalidAction), nothing moved", c: "text-red" },
  { t: "withdraw 2 XLM, signed with ed25519 + ml-dsa-65", c: "text-soft" },
  { t: "  __check_auth  ed25519 ok, ml_dsa_65 ok (3,309 B)", c: "text-faint" },
  { t: `  released      2 XLM, tx ${short(HYBRID_WITHDRAWAL.hash)}`, c: "text-green" },
];

export function Replay() {
  const [ref, on] = useSeen<HTMLDivElement>();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setShown((n) => (n >= REPLAY.length ? n : n + 1)), 520);
    return () => clearInterval(id);
  }, [on]);
  return (
    <div ref={ref} className="overflow-hidden rounded-xl border border-line-2 bg-panel/80 backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-line-2 px-5 py-3 font-mono text-[12px]">
        <span className="text-soft">testnet run, replayed</span>
        <span className="flex items-center gap-2 text-faint">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
          vault {VAULT}
        </span>
      </div>
      <pre className="min-h-[188px] overflow-x-auto px-5 py-4 font-mono text-[12.5px] leading-[1.9]">
        {REPLAY.slice(0, shown).map((l, i) => (
          <motion.div key={i} className={l.c} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
            {l.t.startsWith(" ") ? l.t : `$ ${l.t}`}
          </motion.div>
        ))}
        <span className="inline-block h-[14px] w-[7px] translate-y-[2px] animate-[blink_1s_steps(1)_infinite] bg-soft" />
      </pre>
    </div>
  );
}

/* ---------- Evidence: a seal that turns as you read ---------- */

export function Seal() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const rotate = useTransform(scrollYProgress, [0, 1], [-90, 200]);
  const text = "VERIFIED ON STELLAR TESTNET, PROTOCOL 30, CAP-87, ";
  return (
    <div ref={ref} className="relative h-[150px] w-[150px] shrink-0">
      <motion.svg viewBox="0 0 200 200" className="absolute inset-0" style={{ rotate }} aria-hidden="true">
        <defs>
          <path id="seal-path" d="M100 100 m-78 0 a78 78 0 1 1 156 0 a78 78 0 1 1 -156 0" />
        </defs>
        <circle cx="100" cy="100" r="94" fill="none" stroke={LINE} />
        <circle cx="100" cy="100" r="62" fill="none" stroke={LINE} />
        {Array.from({ length: 60 }, (_, i) => (
          <line
            key={i}
            x1="100"
            y1="6"
            x2="100"
            y2={i % 5 ? 10 : 14}
            stroke={i % 5 ? STEEL : FAINT}
            transform={`rotate(${i * 6} 100 100)`}
          />
        ))}
        <text fill={FAINT} fontSize="11.5" letterSpacing="2.2" fontFamily="var(--font-geist-mono)">
          <textPath href="#seal-path">{text}</textPath>
        </text>
      </motion.svg>
      <svg viewBox="0 0 200 200" className="absolute inset-0" aria-hidden="true">
        <circle cx="100" cy="100" r="34" fill="none" stroke={ACCENT} strokeWidth="2" />
        <circle cx="88" cy="96" r="8" fill="none" stroke={ACCENT} strokeWidth="1.6" />
        <circle cx="112" cy="96" r="8" fill={ACCENT} />
        <path d="M90 116h20" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

/** Evidence row that slides in after the one above it. */
export function RowIn({ i, children }: { i: number; children: React.ReactNode }) {
  return (
    <motion.tr
      initial={{ opacity: 0, x: -12 }}
      whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true, margin: "0px 0px -10% 0px" }}
      transition={{ duration: 0.7, delay: i * 0.12, ease: EASE }}
    >
      {children}
    </motion.tr>
  );
}

/* ---------- Closing: the door locks as you reach the end ---------- */

export function LockingDoor() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ["start end", "end end"] });
  const draw = useTransform(p, [0, 0.55], [0, 1]);
  const bolt = useTransform(p, [0.5, 0.85], [26, 0]);
  const wheel = useTransform(p, [0.45, 0.9], [-160, 0]);
  const lit = useTransform(p, [0.84, 0.9], [0, 1]);
  const R = 130;
  return (
    <div ref={ref} className="relative mx-auto aspect-[320/350] w-full max-w-[380px]">
      <svg viewBox="-160 -160 320 350" className="h-full w-full" aria-hidden="true">
        {[R + 22, R, R - 16, 70].map((r, i) => (
          <motion.circle
            key={r}
            r={r}
            fill="none"
            stroke={i === 1 ? STEEL : LINE}
            strokeWidth={i === 1 ? 2 : 1}
            style={{ pathLength: draw, rotate: -90 }}
          />
        ))}
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 45})`}>
            <motion.rect x={R - 30} y="-6" width="34" height="12" rx="2" fill={STEEL} style={{ x: bolt }} />
          </g>
        ))}
        <motion.g style={{ rotate: wheel }}>
          <circle r="44" fill="none" stroke="#c6cad3" strokeWidth="2" />
          {[0, 60, 120].map((a) => (
            <line key={a} x1="-44" x2="44" stroke="#c6cad3" strokeWidth="2" transform={`rotate(${a})`} />
          ))}
          <circle r="7" fill="#c6cad3" />
        </motion.g>
        <motion.circle r={R} fill="none" stroke={GREEN} strokeWidth="2" style={{ opacity: lit }} />
        <motion.text
          y={R + 50}
          textAnchor="middle"
          fill={GREEN}
          fontSize="11"
          fontFamily="var(--font-geist-mono)"
          style={{ opacity: lit }}
        >
          locked, two keys to open
        </motion.text>
      </svg>
    </div>
  );
}
