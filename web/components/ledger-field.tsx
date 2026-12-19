"use client";

import { useEffect, useRef } from "react";

/*
  Page background: columns of ledger hashes that drift with the scroll.
  Every five seconds (Stellar's ledger close time) one hash is "closed" and glows,
  mostly blue, sometimes green. Kept dim and masked away from the reading column.
*/
const HEX = "0123456789abcdef";
const COL_W = 104;
const ROW_H = 26;
const CLOSE_MS = 5000;
const GLOW_MS = 3200;

const hash = () => Array.from({ length: 8 }, () => HEX[(Math.random() * 16) | 0]).join("");

export function LedgerField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

    let W = 0;
    let H = 0;
    let cols = 0;
    let rows = 0;
    let cells: string[] = [];
    let glows: { k: number; t: number; rgb: string }[] = [];
    let lastClose = -CLOSE_MS;
    let lastDraw = 0;
    let raf = 0;
    const font = getComputedStyle(document.body).getPropertyValue("--font-geist-mono") || "monospace";

    const resize = () => {
      const d = window.devicePixelRatio || 1;
      W = window.innerWidth;
      H = window.innerHeight;
      c.width = W * d;
      c.height = H * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      cols = Math.ceil(W / COL_W) + 1;
      rows = Math.ceil(H / ROW_H) + 2;
      cells = Array.from({ length: cols * rows }, hash);
      glows = [];
    };

    const draw = (t: number) => {
      // columns drift at different speeds, which gives the field depth
      ctx.clearRect(0, 0, W, H);
      ctx.font = `11px ${font}`;
      ctx.textBaseline = "middle";
      const y0 = window.scrollY;
      for (let i = 0; i < cols; i++) {
        const speed = 0.08 + (i % 3) * 0.05;
        const off = (y0 * speed) % ROW_H;
        const shift = Math.floor((y0 * speed) / ROW_H);
        for (let j = 0; j < rows; j++) {
          const k = i * rows + ((((j + shift) % rows) + rows) % rows);
          const x = i * COL_W + 12;
          const y = j * ROW_H - off;
          let alpha = 0.075;
          let rgb = "198,202,211";
          for (const g of glows) {
            if (g.k !== k) continue;
            const age = (t - g.t) / GLOW_MS;
            alpha = Math.max(alpha, 0.75 * (1 - age));
            rgb = g.rgb;
          }
          ctx.fillStyle = `rgba(${rgb},${alpha})`;
          ctx.fillText(cells[k], x, y);
        }
      }
    };

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || t - lastDraw < 33) return;
      lastDraw = t;
      if (t - lastClose > CLOSE_MS) {
        lastClose = t;
        const k = (Math.random() * cells.length) | 0;
        cells[k] = hash();
        glows.push({ k, t, rgb: Math.random() < 0.8 ? "77,142,255" : "61,214,140" });
      }
      glows = glows.filter((g) => t - g.t < GLOW_MS);
      // a few hashes change every frame so the field never sits still
      for (let n = 0; n < 2; n++) cells[(Math.random() * cells.length) | 0] = hash();
      draw(t);
    };

    resize();
    window.addEventListener("resize", resize);
    if (reduced) {
      draw(0);
      const onScroll = () => draw(0);
      window.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        window.removeEventListener("resize", resize);
        window.removeEventListener("scroll", onScroll);
      };
    }
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full [mask-image:radial-gradient(ellipse_70%_80%_at_50%_50%,transparent_35%,black_95%)]"
    />
  );
}
