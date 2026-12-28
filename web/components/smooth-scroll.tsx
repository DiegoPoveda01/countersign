"use client";

import { useEffect } from "react";

/*
  Inertial wheel scrolling: the wheel moves a target and the page eases toward it,
  so every scroll-driven animation on the page glides instead of stepping.
  Native scrolling stays in charge for touch, keyboard, scrollbar and reduced motion.
*/
export function SmoothScroll() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (matchMedia("(pointer: coarse)").matches) return;

    let target = window.scrollY;
    let current = target;
    let raf = 0;
    const max = () => document.documentElement.scrollHeight - window.innerHeight;
    const clamp = (v: number) => Math.min(max(), Math.max(0, v));

    const step = () => {
      current += (target - current) * 0.085;
      if (Math.abs(target - current) < 0.4) current = target;
      window.scrollTo(0, current);
      raf = current === target ? 0 : requestAnimationFrame(step);
    };
    const glideTo = (y: number) => {
      if (!raf) current = window.scrollY;
      target = clamp(y);
      if (!raf) raf = requestAnimationFrame(step);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      glideTo((raf ? target : window.scrollY) + e.deltaY * unit);
    };

    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.("a[href^='#']");
      if (!a) return;
      const id = a.getAttribute("href")!.slice(1);
      const el = id ? document.getElementById(id) : document.body;
      if (!el) return;
      e.preventDefault();
      glideTo(el.getBoundingClientRect().top + window.scrollY - (id ? 64 : 0));
      // Cancelling the native jump also cancels its focus move, which the keyboard needs.
      el.tabIndex = -1;
      el.style.outline = "none";
      el.focus({ preventScroll: true });
      history.replaceState(null, "", id ? `#${id}` : location.pathname);
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("click", onClick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("wheel", onWheel);
      document.removeEventListener("click", onClick);
    };
  }, []);

  return null;
}
