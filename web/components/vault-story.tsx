"use client";

import { useRef, useState } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from "motion/react";
import { HYBRID_WITHDRAWAL, short, txUrl } from "@/lib/evidence";

/*
  One sticky scene, driven by scroll progress p (0..1) through a tall section:
  0.00  hero, door closed
  0.14  attacker turns the ed25519 dial          -> rejected, door shudders
  0.42  custodian turns the ml-dsa-65 dial        -> lattice lights up
  0.60  bolts retract, wheel turns
  0.74  door swings open on its hinge, boxes show
*/

const C = 320; // centre of the 640x640 drawing
const STEEL = "#3A3C37";
const AMBER = "#FFB000";
const GREEN = "#3DD68C";
const RED = "#FF5A55";
const BOLT_ANGLES = [0, 45, 90, 135, 225, 270, 315]; // none at 180°, where the hinge is
const STEP_AT = [0, 0.14, 0.42, 0.6, 0.74];

const draw = (reduce: boolean | null, delay = 0) =>
  reduce
    ? {}
    : {
        initial: { pathLength: 0 },
        animate: { pathLength: 1 },
        transition: { duration: 1.4, delay, ease: [0.65, 0, 0.35, 1] as const },
      };

export function VaultStory() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const [step, setStep] = useState(0);
  useMotionValueEvent(p, "change", (v) => {
    const s = STEP_AT.findLastIndex((t) => v >= t);
    if (s !== step) setStep(s);
  });

  const edTurn = useTransform(p, [0.16, 0.32], [0, 250]);
  const edColor = useTransform(p, [0.16, 0.2, 0.58, 0.62], [STEEL, AMBER, AMBER, GREEN]);
  const mlTurn = useTransform(p, [0.44, 0.58], [0, -210]);
  const mlColor = useTransform(p, [0.44, 0.5, 0.58, 0.62], [STEEL, AMBER, AMBER, GREEN]);
  const lattice = useTransform(p, [0.44, 0.58], [0.18, 1]);
  const boltX = useTransform(p, [0.62, 0.7], [0, -30]);
  const wheel = useTransform(p, [0.62, 0.72], [0, 150]);
  const doorY = useTransform(p, [0.74, 0.92], [0, -76]);
  const shake = useTransform(p, [0.32, 0.335, 0.35, 0.365, 0.38], [0, -7, 6, -3, 0]);
  const reject = useTransform(p, [0.31, 0.33, 0.4, 0.42], [0, 1, 1, 0]);

  return (
    <section ref={ref} className="relative h-[460vh] border-b border-line">
      <div className="sticky top-0 flex h-svh items-center overflow-hidden">
        <div className="mx-auto grid w-full max-w-[1180px] items-center gap-6 px-6 pt-16 md:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:pt-0">
          <StepText step={step} />

          {/* the vault */}
          <div className="relative order-first mx-auto aspect-square w-full max-w-[min(560px,52svh)] lg:order-none lg:max-w-[560px]">
            <Interior open={p} />
            <motion.div
              className="absolute inset-0"
              style={{
                rotateY: doorY,
                x: reduce ? 0 : shake,
                transformOrigin: "9% 50%",
                transformPerspective: 1400,
              }}
            >
              <svg viewBox="0 0 640 640" className="h-full w-full" aria-hidden="true">
                {/* bolts sit behind the door ring and slide into the frame */}
                {BOLT_ANGLES.map((a) => (
                  <g key={a} transform={`rotate(${a} ${C} ${C})`}>
                    <motion.rect
                      x={C + 232}
                      y={C - 9}
                      width={40}
                      height={18}
                      rx={2}
                      fill="#262724"
                      stroke={STEEL}
                      style={{ x: boltX }}
                    />
                  </g>
                ))}

                <circle cx={C} cy={C} r={250} fill="#1B1C1A" />
                <motion.circle cx={C} cy={C} r={250} fill="none" stroke="#4A4C46" strokeWidth={1.5} {...draw(reduce)} />
                <motion.circle cx={C} cy={C} r={232} fill="none" stroke="#2E302C" {...draw(reduce, 0.15)} />
                <circle cx={C} cy={C} r={214} fill="#141514" />
                <motion.circle cx={C} cy={C} r={214} fill="none" stroke="#2A2C28" {...draw(reduce, 0.25)} />
                <motion.circle cx={C} cy={C} r={150} fill="none" stroke="#1F201E" strokeDasharray="2 6" {...draw(reduce, 0.35)} />

                {/* hinge knuckles on the door edge */}
                <rect x={62} y={226} width={16} height={44} rx={3} fill="#262724" stroke={STEEL} />
                <rect x={62} y={370} width={16} height={44} rx={3} fill="#262724" stroke={STEEL} />

                <Dial cx={232} cy={290} turn={edTurn} color={edColor} label="ed25519">
                  {Array.from({ length: 50 }, (_, i) => {
                    const a = (i / 50) * Math.PI * 2;
                    const r1 = i % 5 === 0 ? 40 : 45;
                    return (
                      <line
                        key={i}
                        x1={232 + Math.sin(a) * r1}
                        y1={290 - Math.cos(a) * r1}
                        x2={232 + Math.sin(a) * 50}
                        y2={290 - Math.cos(a) * 50}
                        stroke="#5A5C56"
                        strokeWidth={i % 5 === 0 ? 1.4 : 0.8}
                      />
                    );
                  })}
                  <circle cx={232} cy={290} r={14} fill="#1F201E" stroke="#4A4C46" />
                  <rect x={229.5} y={250} width={5} height={26} rx={2} fill="#4A4C46" />
                </Dial>

                <Dial cx={408} cy={290} turn={mlTurn} color={mlColor} label="ml‑dsa‑65">
                  <motion.g style={{ opacity: lattice }}>
                    {latticePoints(408, 290, 44).map(([x, y], i) => (
                      <circle key={i} cx={x} cy={y} r={2.1} fill={GREEN} />
                    ))}
                  </motion.g>
                  <circle cx={408} cy={290} r={9} fill="#1F201E" stroke="#4A4C46" />
                </Dial>

                {/* handwheel */}
                <motion.g style={{ rotate: wheel }}>
                  <circle cx={C} cy={450} r={56} fill="none" />
                  {[0, 120, 240].map((a) => {
                    const r = (a * Math.PI) / 180;
                    const x = C + Math.sin(r) * 46;
                    const y = 450 - Math.cos(r) * 46;
                    return (
                      <g key={a}>
                        <line x1={C} y1={450} x2={x} y2={y} stroke="#4A4C46" strokeWidth={6} strokeLinecap="round" />
                        <circle cx={x} cy={y} r={7} fill="#262724" stroke="#5A5C56" />
                      </g>
                    );
                  })}
                  <circle cx={C} cy={450} r={13} fill="#262724" stroke="#5A5C56" />
                </motion.g>

                {/* rejected stamp, only during the attack */}
                <motion.g style={{ opacity: reject }}>
                  <rect x={232} y={176} width={176} height={30} rx={4} fill="#1A0F0E" stroke={RED} />
                  <text x={C} y={196} textAnchor="middle" fill={RED} fontFamily="var(--font-geist-mono)" fontSize={13}>
                    rejected, nothing moved
                  </text>
                </motion.g>
              </svg>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Dial({
  cx,
  cy,
  turn,
  color,
  label,
  children,
}: {
  cx: number;
  cy: number;
  turn: MotionValue<number>;
  color: MotionValue<string>;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={60} fill="#181917" />
      <motion.circle cx={cx} cy={cy} r={60} fill="none" strokeWidth={1.6} style={{ stroke: color }} />
      {/* fixed index mark */}
      <motion.path d={`M${cx - 6} ${cy - 72} h12 l-6 9 Z`} style={{ fill: color }} />
      <motion.g style={{ rotate: turn }}>
        {/* invisible disc keeps the rotation centred on the dial */}
        <circle cx={cx} cy={cy} r={52} fill="none" />
        {children}
      </motion.g>
      <text x={cx} y={cy + 86} textAnchor="middle" fill="#7A7D78" fontFamily="var(--font-geist-mono)" fontSize={13}>
        {label}
      </text>
    </g>
  );
}

// a sheared integer lattice, clipped to a disc: the picture behind "lattice-based"
function latticePoints(cx: number, cy: number, r: number) {
  const pts: [number, number][] = [];
  for (let i = -6; i <= 6; i++)
    for (let j = -6; j <= 6; j++) {
      const x = i * 11 + j * 4;
      const y = j * 10;
      if (x * x + y * y <= r * r) pts.push([cx + x, cy + y]);
    }
  return pts;
}

// what is behind the door: the frame, and one deposit box per customer id
function Interior({ open }: { open: MotionValue<number> }) {
  const lit = useTransform(open, [0.84, 0.92], [0, 1]);
  const boxes = [];
  let id = 989; // puts 1001–1003 right of the hinge, where the open door does not cover them
  for (let row = 0; row < 7; row++)
    for (let col = 0; col < 5; col++) {
      boxes.push({ x: 110 + col * 88, y: 126 + row * 56, id: id++ });
    }
  return (
    <svg viewBox="0 0 640 640" className="absolute inset-0 h-full w-full" aria-hidden="true">
      <defs>
        <clipPath id="sr-opening">
          <circle cx={C} cy={C} r={258} />
        </clipPath>
      </defs>
      <g clipPath="url(#sr-opening)">
        <rect width={640} height={640} fill="#0C0D0C" />
        {boxes.map((b) => {
          const credited = b.id === 1001 || b.id === 1002;
          const fresh = b.id === 1003;
          return (
            <g key={b.id}>
              <rect x={b.x} y={b.y} width={80} height={46} rx={3} fill="#121312" stroke="#262824" />
              <line x1={b.x + 30} y1={b.y + 31} x2={b.x + 50} y2={b.y + 31} stroke="#33352F" strokeWidth={2} strokeLinecap="round" />
              <text x={b.x + 8} y={b.y + 17} fill="#4A4C46" fontFamily="var(--font-geist-mono)" fontSize={11}>
                {b.id}
              </text>
              {(credited || fresh) && (
                <motion.g style={{ opacity: lit }}>
                  <rect
                    x={b.x}
                    y={b.y}
                    width={80}
                    height={46}
                    rx={3}
                    fill="none"
                    stroke={fresh ? GREEN : AMBER}
                    strokeDasharray={fresh ? "4 3" : undefined}
                  />
                  <text x={b.x + 8} y={b.y + 17} fill={fresh ? GREEN : AMBER} fontFamily="var(--font-geist-mono)" fontSize={11}>
                    {b.id}
                  </text>
                  <text x={b.x + 72} y={b.y + 40} textAnchor="end" fill={fresh ? GREEN : AMBER} fontFamily="var(--font-geist-mono)" fontSize={10}>
                    {fresh ? "new" : b.id === 1001 ? "5 XLM" : "10 XLM"}
                  </text>
                </motion.g>
              )}
            </g>
          );
        })}
      </g>
      {/* frame plate with a round opening */}
      <path
        fillRule="evenodd"
        d={`M36 24h568a12 12 0 0 1 12 12v568a12 12 0 0 1-12 12H36a12 12 0 0 1-12-12V36a12 12 0 0 1 12-12Z M${C - 258} ${C}a258 258 0 1 0 516 0a258 258 0 1 0-516 0Z`}
        fill="#151615"
        stroke="#2A2C28"
      />
      <circle cx={C} cy={C} r={258} fill="none" stroke="#33352F" strokeWidth={2} />
      {[
        [48, 48],
        [592, 48],
        [48, 592],
        [592, 592],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={4} fill="#22231F" stroke="#3A3C37" />
      ))}
      {/* hinge pins on the frame */}
      <rect x={34} y={222} width={30} height={52} rx={4} fill="#1D1E1B" stroke={STEEL} />
      <rect x={34} y={366} width={30} height={52} rx={4} fill="#1D1E1B" stroke={STEEL} />
    </svg>
  );
}

const STEPS = [
  {
    rail: null,
    title: null,
    body: null,
    status: null,
  },
  {
    rail: "Stolen key",
    title: "Someone has the Ed25519 key.",
    body: "Every Ed25519 signature on the ledger is public. Assume a quantum computer has recovered the custodian’s key from one of them. The attacker turns the first dial.",
    status: <span className="text-red">rejected: Error(Auth, InvalidAction). Nothing moved.</span>,
  },
  {
    rail: "Second key",
    title: "The second dial is lattice math.",
    body: "ML‑DSA‑65 (FIPS 204) has no known quantum attack. Protocol 30 verifies it on chain, and the vault asks for it on every withdrawal.",
    status: <span className="text-green">ed25519 ok, ml_dsa_65 ok (3,309 B signature)</span>,
  },
  {
    rail: "Bolts",
    title: "The bolts answer to the contract.",
    body: "The vault’s __check_auth releases funds only when both signatures cover the same payload. One valid signature on its own is not enough.",
    status: (
      <a href={txUrl(HYBRID_WITHDRAWAL.hash)} target="_blank" rel="noreferrer" className="text-green underline decoration-line-2 underline-offset-4">
        released {HYBRID_WITHDRAWAL.amount} XLM, tx {short(HYBRID_WITHDRAWAL.hash)}
      </a>
    ),
  },
  {
    rail: "Inside",
    title: "Inside, a box for every customer.",
    body: "CAP‑84 folds a customer id into the vault’s address, so ten thousand customers need one contract, not ten thousand accounts. The transfer event says whose box to fill.",
    status: <span className="text-amber">to_muxed_id=1001, 5 XLM credited</span>,
  },
];

function StepText({ step }: { step: number }) {
  return (
    <div className="relative grid min-h-[300px] lg:min-h-[420px]">
      {/* step 0: the hero */}
      <div
        className={`col-start-1 row-start-1 self-center transition-opacity duration-300 ${step === 0 ? "opacity-100" : "pointer-events-none opacity-0"}`}
        aria-hidden={step !== 0}
      >
        <h1 className="text-[clamp(38px,min(5.6vw,8.6svh),76px)] leading-[0.98] font-semibold tracking-[-0.045em]">
          Custody that survives the quantum computer.
        </h1>
        <p className="mt-6 max-w-[540px] text-[17px] leading-relaxed text-muted lg:text-[19px]">
          One Soroban vault holds every customer’s coins. Each customer gets their own deposit address, and nothing leaves
          without two signatures: Ed25519, and ML‑DSA‑65, which a quantum computer can’t forge.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href="#evidence" className="inline-flex min-h-11 items-center rounded-lg bg-amber px-5 font-medium text-ink">
            Check it on the ledger
          </a>
          <a href="#how" className="inline-flex min-h-11 items-center rounded-lg border border-line-2 px-5 font-medium">
            How it works
          </a>
        </div>
        <p className="mt-10 font-mono text-[13px] text-faint">Scroll to try the door.</p>
      </div>

      {STEPS.slice(1).map((s, i) => {
        const n = i + 1;
        return (
          <div
            key={n}
            className={`col-start-1 row-start-1 self-center transition-opacity duration-300 ${step === n ? "opacity-100" : "pointer-events-none opacity-0"}`}
            aria-hidden={step !== n}
          >
            <ol className="flex flex-wrap gap-x-5 gap-y-2 font-mono text-[12px]">
              {STEPS.slice(1).map((r, j) => (
                <li key={r.rail} className={j + 1 === n ? "text-text" : j + 1 < n ? "text-muted" : "text-faint/60"}>
                  {j + 1}. {r.rail}
                </li>
              ))}
            </ol>
            <h2 className="mt-6 text-[clamp(32px,3.8vw,48px)] leading-[1.04] font-semibold tracking-[-0.035em]">{s.title}</h2>
            <p className="mt-4 max-w-[520px] text-[17px] leading-relaxed text-muted">{s.body}</p>
            <p className="mt-6 font-mono text-[13px]">{s.status}</p>
          </div>
        );
      })}
    </div>
  );
}
