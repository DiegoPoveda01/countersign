"use client";

import { motion, useScroll, useSpring } from "motion/react";

const EASE = [0.16, 1, 0.3, 1] as const;
const VIEW = { once: true, margin: "0px 0px -12% 0px" } as const;

/** Fades and lifts its children the first time they enter the viewport. */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={VIEW}
      transition={{ duration: 1, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** A heading whose words rise out of their own line, one after another. */
export function Words({ text, className, as = "h2" }: { text: string; className?: string; as?: "h2" | "h3" }) {
  const Tag = as === "h2" ? motion.h2 : motion.h3;
  return (
    <Tag
      className={className}
      initial="hidden"
      whileInView="shown"
      viewport={VIEW}
      transition={{ staggerChildren: 0.045 }}
      aria-label={text}
    >
      {text.split(" ").map((w, i) => (
        <span key={i} aria-hidden="true" className="inline-block overflow-hidden pb-[0.1em] align-bottom">
          <motion.span
            className="inline-block"
            variants={{ hidden: { y: "110%" }, shown: { y: 0 } }}
            transition={{ duration: 0.9, ease: EASE }}
          >
            {w}
          </motion.span>
          {"\u00a0"}
        </span>
      ))}
    </Tag>
  );
}

/** Section label: amber index, mono name. */
export function Eyebrow({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <Reveal>
      <p className="mb-5 flex items-center gap-3 font-mono text-[12px] tracking-[0.08em] text-faint uppercase">
        <span className="text-amber">{n}</span>
        <span className="h-px w-8 bg-line-2" />
        {children}
      </p>
    </Reveal>
  );
}

/** Thin amber bar at the top of the window that tracks how far down the page you are. */
export function PageProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.4 });
  return (
    <motion.div
      aria-hidden="true"
      className="fixed inset-x-0 top-0 z-30 h-[2px] origin-left bg-amber"
      style={{ scaleX }}
    />
  );
}
