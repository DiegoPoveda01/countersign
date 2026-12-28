"use client";

import { useRef, useState } from "react";
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import { HYBRID_WITHDRAWAL, short, txUrl } from "@/lib/evidence";

/*
  One sticky scene, driven by scroll progress p (0..1) through a tall section:
  0.00  hero; the first scroll already turns the ed25519 dial and draws the blueprint
  0.06  attacker turns the ed25519 dial          -> rejected, door shudders
  0.32  custodian turns the ml-dsa-65 dial        -> lattice lights up
  0.52  bolts retract, wheel turns
  0.61  the seal breaks: light leaks round the rim and the door lifts out of the frame
  0.66  the door swings open on its hinge (spring-damped, so it feels heavy), boxes light up one by one
*/

// Rounded: Node and the browser differ in the last digit, and React reports that as a mismatch.
const sin = (a: number) => Number(Math.sin(a).toFixed(6));
const cos = (a: number) => Number(Math.cos(a).toFixed(6));

const C = 320; // centre of the 640x640 drawing
const STEEL = "#565A62";
const ACCENT = "#4D8EFF";
const GREEN = "#3DD68C";
const RED = "#FF5A55";
const BOLT_ANGLES = [0, 45, 90, 135, 225, 270, 315]; // none at 180°, where the hinge is
const STEP_AT = [0, 0.06, 0.32, 0.52, 0.66];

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

  const edTurn = useTransform(p, [0.005, 0.2], [0, 250]);
  const edColor = useTransform(p, [0.005, 0.03, 0.5, 0.54], [STEEL, ACCENT, ACCENT, GREEN]);
  const mlTurn = useTransform(p, [0.34, 0.48], [0, -210]);
  const mlColor = useTransform(p, [0.34, 0.4, 0.48, 0.52], [STEEL, ACCENT, ACCENT, GREEN]);
  const lattice = useTransform(p, [0.34, 0.48], [0.18, 1]);
  const boltX = useTransform(p, [0.53, 0.61], [0, -30]);
  const wheel = useTransform(p, [0.53, 0.63], [0, 150]);
  // slow to start, fast through the middle, a last push to the stop
  const doorRaw = useTransform(p, [0.66, 0.7, 0.84, 0.88], [0, -5, -60, -68]);
  const doorY = useSpring(doorRaw, { stiffness: 90, damping: 16, mass: 1.4 });
  const doorZ = useTransform(p, [0.6, 0.645], [0, 22]);
  const faceShade = useTransform(doorY, [0, -68], [0, 0.45]);
  const shake = useTransform(
    p,
    [0.2, 0.215, 0.23, 0.245, 0.26, 0.615, 0.625, 0.635, 0.645],
    [0, -7, 6, -3, 0, 0, -2, 1.5, 0],
  );
  const reject = useTransform(p, [0.19, 0.21, 0.3, 0.32], [0, 1, 1, 0]);

  return (
    <section ref={ref} className="relative h-[420vh] border-b border-line">
      <div className="sticky top-0 flex h-svh items-center overflow-hidden">
        <div className="mx-auto grid w-full max-w-[1180px] items-center gap-3 sm:gap-6 px-6 pt-16 md:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:pt-0">
          <StepText step={step} />
          <Progress p={p} />

          {/* the vault */}
          <div
            className="relative order-first mx-auto aspect-square w-full max-w-[min(560px,34svh)] lg:order-none lg:max-w-[560px]"
            style={{ perspective: 1400 }}
          >
            <Blueprint p={p} reduce={reduce} />
            <Interior open={p} />
            <motion.div
              className="absolute inset-0"
              style={{
                rotateY: reduce ? doorRaw : doorY,
                z: reduce ? 0 : doorZ,
                x: reduce ? 0 : shake,
                transformOrigin: "9% 50%",
                transformStyle: "preserve-3d",
              }}
            >
              {/* the door's thickness: stacked slabs behind the face, seen edge-on as it swings */}
              {Array.from({ length: 9 }, (_, i) => (
                <div
                  key={i}
                  className="absolute inset-[10.9375%] rounded-full"
                  style={{
                    transform: `translateZ(${-(i + 1) * 3.5}px)`,
                    background: i === 8 ? "#0D0F13" : `rgb(${38 - i * 2},${39 - i * 2},${36 - i * 2})`,
                    boxShadow: "inset 0 0 0 1px #565A62",
                  }}
                />
              ))}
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
                      fill="#2F333A"
                      stroke={STEEL}
                      style={{ x: boltX }}
                    />
                  </g>
                ))}

                <circle cx={C} cy={C} r={250} fill="#22252B" />
                <motion.circle cx={C} cy={C} r={250} fill="none" stroke="#70757E" strokeWidth={1.5} {...draw(reduce)} />
                <motion.circle cx={C} cy={C} r={232} fill="none" stroke="#43474E" {...draw(reduce, 0.15)} />
                <circle cx={C} cy={C} r={214} fill="#191C22" />
                <motion.circle cx={C} cy={C} r={214} fill="none" stroke="#3A3E45" {...draw(reduce, 0.25)} />
                <motion.circle cx={C} cy={C} r={150} fill="none" stroke="#292D34" strokeDasharray="2 6" {...draw(reduce, 0.35)} />

                {/* hinge knuckles on the door edge */}
                <rect x={62} y={226} width={16} height={44} rx={3} fill="#2F333A" stroke={STEEL} />
                <rect x={62} y={370} width={16} height={44} rx={3} fill="#2F333A" stroke={STEEL} />

                <Dial cx={232} cy={290} turn={edTurn} color={edColor} label="ed25519">
                  {Array.from({ length: 50 }, (_, i) => {
                    const a = (i / 50) * Math.PI * 2;
                    const r1 = i % 5 === 0 ? 40 : 45;
                    return (
                      <line
                        key={i}
                        x1={232 + sin(a) * r1}
                        y1={290 - cos(a) * r1}
                        x2={232 + sin(a) * 50}
                        y2={290 - cos(a) * 50}
                        stroke="#868B95"
                        strokeWidth={i % 5 === 0 ? 1.4 : 0.8}
                      />
                    );
                  })}
                  <circle cx={232} cy={290} r={14} fill="#292D34" stroke="#70757E" />
                  <rect x={229.5} y={250} width={5} height={26} rx={2} fill="#70757E" />
                </Dial>

                <Dial cx={408} cy={290} turn={mlTurn} color={mlColor} label="ml‑dsa‑65">
                  <motion.g style={{ opacity: lattice }}>
                    {latticePoints(408, 290, 44).map(([x, y], i) => (
                      <circle key={i} cx={x} cy={y} r={2.1} fill={GREEN} />
                    ))}
                  </motion.g>
                  <circle cx={408} cy={290} r={9} fill="#292D34" stroke="#70757E" />
                </Dial>

                {/* handwheel */}
                <motion.g style={{ rotate: wheel }}>
                  <circle cx={C} cy={450} r={56} fill="none" />
                  {[0, 120, 240].map((a) => {
                    const r = (a * Math.PI) / 180;
                    const x = C + sin(r) * 46;
                    const y = 450 - cos(r) * 46;
                    return (
                      <g key={a}>
                        <line x1={C} y1={450} x2={x} y2={y} stroke="#70757E" strokeWidth={6} strokeLinecap="round" />
                        <circle cx={x} cy={y} r={7} fill="#2F333A" stroke="#868B95" />
                      </g>
                    );
                  })}
                  <circle cx={C} cy={450} r={13} fill="#2F333A" stroke="#868B95" />
                </motion.g>

                {/* rejected stamp, only during the attack */}
                <motion.g style={{ opacity: reject }}>
                  <rect x={196} y={124} width={248} height={36} rx={4} fill="#101216" stroke={RED} />
                  <text x={C} y={147} textAnchor="middle" fill={RED} fontFamily="var(--font-geist-mono)" fontSize={13}>
                    rejected, nothing moved
                  </text>
                </motion.g>
              </svg>
              {/* the face darkens as it turns away from the light */}
              <motion.div
                className="pointer-events-none absolute inset-[10.9375%] rounded-full bg-black"
                style={{ opacity: faceShade, transform: "translateZ(0.5px)" }}
              />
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
      <circle cx={cx} cy={cy} r={60} fill="#1E2127" />
      <motion.circle cx={cx} cy={cy} r={60} fill="none" strokeWidth={1.6} style={{ stroke: color }} />
      {/* fixed index mark */}
      <motion.path d={`M${cx - 6} ${cy - 72} h12 l-6 9 Z`} style={{ fill: color }} />
      <motion.g style={{ rotate: turn }}>
        {/* invisible disc keeps the rotation centred on the dial */}
        <circle cx={cx} cy={cy} r={52} fill="none" />
        {children}
      </motion.g>
      <text x={cx} y={cy + 86} textAnchor="middle" fill="#C6CAD3" fontFamily="var(--font-geist-mono)" fontSize={16}>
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
const LIGHT_AT: Record<number, number> = { 1001: 0.8, 1002: 0.84, 1003: 0.88 };

function Interior({ open }: { open: MotionValue<number> }) {
  const seam = useTransform(open, [0.6, 0.64, 0.7, 0.82], [0, 1, 0.9, 0]);
  const glow = useTransform(open, [0.64, 0.8], [0, 1]);
  const shadow = useTransform(open, [0.64, 0.72, 0.9], [0, 0.85, 0.45]);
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
        <radialGradient id="sr-glow" cx="62%" cy="45%" r="60%">
          <stop offset="0" stopColor="#4D8EFF" stopOpacity="0.16" />
          <stop offset="0.55" stopColor="#4D8EFF" stopOpacity="0.04" />
          <stop offset="1" stopColor="#4D8EFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sr-shadow" x1="0" x2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.9" />
          <stop offset="0.45" stopColor="#000" stopOpacity="0.35" />
          <stop offset="0.7" stopColor="#000" stopOpacity="0" />
        </linearGradient>
        <filter id="sr-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <g clipPath="url(#sr-opening)">
        <rect width={640} height={640} fill="#0A0C10" />
        {/* warm light inside, spilling out as the door opens */}
        <motion.rect width={640} height={640} fill="url(#sr-glow)" style={{ opacity: glow }} />
        {boxes.map((b) => {
          const credited = b.id === 1001 || b.id === 1002;
          const fresh = b.id === 1003;
          return (
            <g key={b.id}>
              <rect x={b.x} y={b.y} width={80} height={46} rx={3} fill="#101216" stroke="#2F333A" />
              <line x1={b.x + 30} y1={b.y + 31} x2={b.x + 50} y2={b.y + 31} stroke="#454951" strokeWidth={2} strokeLinecap="round" />
              <text x={b.x + 8} y={b.y + 17} fill="#70757E" fontFamily="var(--font-geist-mono)" fontSize={11}>
                {b.id}
              </text>
              {(credited || fresh) && (
                <BoxLight open={open} at={LIGHT_AT[b.id]}>
                  <rect
                    x={b.x}
                    y={b.y}
                    width={80}
                    height={46}
                    rx={3}
                    fill="none"
                    stroke={fresh ? GREEN : ACCENT}
                    strokeDasharray={fresh ? "4 3" : undefined}
                  />
                  <text x={b.x + 8} y={b.y + 17} fill={fresh ? GREEN : ACCENT} fontFamily="var(--font-geist-mono)" fontSize={11}>
                    {b.id}
                  </text>
                  <text x={b.x + 72} y={b.y + 40} textAnchor="end" fill={fresh ? GREEN : ACCENT} fontFamily="var(--font-geist-mono)" fontSize={10}>
                    {fresh ? "new" : b.id === 1001 ? "5 XLM" : "10 XLM"}
                  </text>
                </BoxLight>
              )}
            </g>
          );
        })}
        {/* the open door's shadow falls across the boxes near the hinge */}
        <motion.rect width={640} height={640} fill="url(#sr-shadow)" style={{ opacity: shadow }} />
      </g>
      {/* light leaking through the seam when the seal breaks */}
      <motion.circle cx={C} cy={C} r={252} fill="none" stroke="#9CC0FF" strokeWidth={7} filter="url(#sr-blur)" style={{ opacity: seam }} />
      <motion.circle cx={C} cy={C} r={251} fill="none" stroke="#CFE0FF" strokeWidth={1.5} style={{ opacity: seam }} />
      {/* frame plate with a round opening */}
      <path
        fillRule="evenodd"
        d={`M36 24h568a12 12 0 0 1 12 12v568a12 12 0 0 1-12 12H36a12 12 0 0 1-12-12V36a12 12 0 0 1 12-12Z M${C - 258} ${C}a258 258 0 1 0 516 0a258 258 0 1 0-516 0Z`}
        fill="#131519"
        stroke="#3A3E45"
      />
      <circle cx={C} cy={C} r={258} fill="none" stroke="#454951" strokeWidth={2} />
      {[
        [48, 48],
        [592, 48],
        [48, 592],
        [592, 592],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={4} fill="#1F2125" stroke="#565A62" />
      ))}
      {/* hinge pins on the frame */}
      <rect x={34} y={222} width={30} height={52} rx={4} fill="#1B1D21" stroke={STEEL} />
      <rect x={34} y={366} width={30} height={52} rx={4} fill="#1B1D21" stroke={STEEL} />
    </svg>
  );
}

function BoxLight({ open, at, children }: { open: MotionValue<number>; at: number; children: React.ReactNode }) {
  const o = useTransform(open, [at, at + 0.03], [0, 1]);
  const y = useTransform(open, [at, at + 0.03], [4, 0]);
  return <motion.g style={{ opacity: o, y }}>{children}</motion.g>;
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
    body: "The custodian’s public key is on the ledger. Assume a quantum computer has recovered the Ed25519 private key from it. The attacker turns the first dial.",
    status: <span className="text-red">rejected: Error(Auth, InvalidAction). Nothing moved.</span>,
  },
  {
    rail: "Second key",
    title: "The second dial is lattice math.",
    body: "ML‑DSA‑65 (FIPS 204) has no known practical attack, quantum or classical. Protocol 30 verifies it on chain, and the vault asks for it on every withdrawal.",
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
    status: <span className="text-accent">to_muxed_id=1001, 5 XLM credited</span>,
  },
];

function StepText({ step }: { step: number }) {
  return (
    <div className="relative grid min-h-[300px] lg:min-h-[420px]">
      {/* step 0: the hero. One text leaves before the next arrives, so they never overlap. */}
      <div
        className={`col-start-1 row-start-1 self-center transition-opacity duration-150 ${step === 0 ? "delay-150" : "opacity-0"}`}
        inert={step !== 0}
      >
        <h1 className="text-[clamp(38px,min(5.6vw,8.6svh),76px)] leading-[0.98] font-semibold tracking-[-0.045em]">
          <span className="block">Steal both keys.</span> You still <br className="hidden lg:block" />can’t rob it.
        </h1>
        <p className="mt-4 max-w-[540px] text-[15px] leading-relaxed text-muted sm:mt-6 sm:text-[17px] lg:text-[19px]">
          A quantum‑safe vault for exchanges and custodians on Stellar. Every withdrawal needs an Ed25519 and an
          ML‑DSA‑65 signature. Even with both, coins only go to approved addresses, up to a daily limit, and a new
          address waits 24 hours for the guardian’s veto.
        </p>
        <div className="mt-6 flex flex-wrap gap-3 sm:mt-8">
          <a href="#sandbox" className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-medium text-ink">
            Try to rob one
          </a>
          <a href="#evidence" className="inline-flex min-h-11 items-center rounded-lg border border-line-2 px-5 font-medium">
            Check it on the ledger
          </a>
        </div>
        <p className="mt-10 hidden font-mono text-[13px] text-faint sm:block">Scroll to try the door.</p>
      </div>

      {STEPS.slice(1).map((s, i) => {
        const n = i + 1;
        return (
          <div
            key={n}
            className={`col-start-1 row-start-1 self-center transition-opacity duration-150 ${step === n ? "delay-150" : "opacity-0"}`}
            inert={step !== n}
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

/*
  Engineering-drawing background, centred on the vault and drawn by scroll
  (stroke-dashoffset via pathLength), so the very first scroll visibly does something.
*/
const RINGS = [
  { r: 300, from: 0, to: 0.12, dash: undefined },
  { r: 345, from: 0.02, to: 0.22, dash: "2 7" },
  { r: 430, from: 0.06, to: 0.34, dash: undefined },
  { r: 560, from: 0.12, to: 0.5, dash: "1 9" },
  { r: 720, from: 0.2, to: 0.7, dash: undefined },
];

function Blueprint({ p, reduce }: { p: MotionValue<number>; reduce: boolean | null }) {
  return (
    <svg
      viewBox="-640 -640 1920 1920"
      className="pointer-events-none absolute top-[-100%] left-[-100%] h-[300%] w-[300%] [mask-image:radial-gradient(circle_at_center,black_24%,transparent_42%)]"
      aria-hidden="true"
    >
      {RINGS.map((ring) => (
        <Ring key={ring.r} p={p} reduce={reduce} {...ring} />
      ))}
      <ScrollLine p={p} reduce={reduce} d={`M${C - 900} ${C}H${C + 900}`} from={0} to={0.18} />
      <ScrollLine p={p} reduce={reduce} d={`M${C} ${C - 900}V${C + 900}`} from={0.01} to={0.2} />
      <ScrollLine p={p} reduce={reduce} d={`M${C - 636} ${C - 636}L${C + 636} ${C + 636}`} from={0.1} to={0.4} />
      <ScrollLine p={p} reduce={reduce} d={`M${C - 636} ${C + 636}L${C + 636} ${C - 636}`} from={0.14} to={0.44} />
      {/* ticks on the 345 ring */}
      {Array.from({ length: 72 }, (_, i) => {
        const a = (i / 72) * Math.PI * 2;
        const r1 = i % 6 === 0 ? 352 : 348;
        return (
          <Tick
            key={i}
            p={p}
            at={0.02 + (i / 72) * 0.25}
            x1={C + cos(a) * 345}
            y1={C + sin(a) * 345}
            x2={C + cos(a) * (r1 + 8)}
            y2={C + sin(a) * (r1 + 8)}
          />
        );
      })}
      {/* dimension callouts */}
      <Label p={p} at={0.04} x={C + 304} y={C - 10} text="R 300" />
      <Label p={p} at={0.12} x={C + 434} y={C - 10} text="R 430" />
      <Label p={p} at={0.3} x={C + 564} y={C - 10} text="R 560" />
      <Label p={p} at={0.08} x={C + 10} y={C - 734} text="ed25519, 64 B" />
      <Label p={p} at={0.36} x={C + 10} y={C + 744} text="ml‑dsa‑65, 3,309 B" />
      <Label p={p} at={0.6} x={C - 712} y={C - 10} text="hinge" />
    </svg>
  );
}

function Ring({
  p,
  reduce,
  r,
  from,
  to,
  dash,
}: {
  p: MotionValue<number>;
  reduce: boolean | null;
  r: number;
  from: number;
  to: number;
  dash?: string;
}) {
  const len = useTransform(p, [from, to], [0, 1]);
  return (
    <motion.circle
      cx={C}
      cy={C}
      r={r}
      fill="none"
      stroke="#2F333A"
      strokeDasharray={dash}
      transform={`rotate(-90 ${C} ${C})`}
      style={dash || reduce ? { opacity: reduce ? 1 : len } : { pathLength: len }}
    />
  );
}

function ScrollLine({ p, reduce, d, from, to }: { p: MotionValue<number>; reduce: boolean | null; d: string; from: number; to: number }) {
  const len = useTransform(p, [from, to], [0, 1]);
  return <motion.path d={d} fill="none" stroke="#1C1E22" style={reduce ? undefined : { pathLength: len }} />;
}

function Tick({ p, at, ...line }: { p: MotionValue<number>; at: number; x1: number; y1: number; x2: number; y2: number }) {
  const o = useTransform(p, [at, at + 0.01], [0, 1]);
  return <motion.line {...line} stroke="#454951" style={{ opacity: o }} />;
}

function Label({ p, at, x, y, text }: { p: MotionValue<number>; at: number; x: number; y: number; text: string }) {
  const o = useTransform(p, [at, at + 0.03], [0, 1]);
  return (
    <motion.text x={x} y={y} fill="#70757E" fontFamily="var(--font-geist-mono)" fontSize={16} style={{ opacity: o }}>
      {text}
    </motion.text>
  );
}

// thin rail on the right edge: how far through the story you are, with a mark per step
function Progress({ p }: { p: MotionValue<number> }) {
  const fill = useTransform(p, [0, 0.9], [0, 1]);
  return (
    <div className="pointer-events-none absolute top-1/2 right-4 hidden h-[42svh] -translate-y-1/2 md:block lg:right-6" aria-hidden="true">
      <div className="relative h-full w-px bg-line-2">
        <motion.div className="absolute inset-0 origin-top bg-accent" style={{ scaleY: fill }} />
        {STEP_AT.slice(1).map((t) => (
          <span
            key={t}
            className="absolute left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full border border-steel bg-ink"
            style={{ top: `${(t / 0.9) * 100}%` }}
          />
        ))}
      </div>
    </div>
  );
}
