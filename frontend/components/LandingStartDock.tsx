"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/* Hallmark · component: sticky call to action · genre: editorial · theme: custom (app/tokens.css)
 * states: hidden · shown · hover · focus-visible · active (the shared .btn-primary)
 *
 * The phone's "Start analyzing" on the landing page (2026-12-27). Once the
 * hero's button has scrolled away, the same button waits at the bottom of the
 * screen; it hides again while the hero's or the closing band's button is in
 * view, so there are never two. CSS decides where it can exist at all
 * (phones in a browser tab; never the installed shell, never desktop) and
 * how it is pinned; see "the phone's Start analyzing" in app/landing.css.
 *
 * The two in-page buttons carry `data-landing-start`. Which box scrolls
 * depends on the width (`.viewport` below 32rem, the landing band from
 * 32rem), so the observer's root is whichever one does, and its margins take
 * off what the sticky nav and footer cover of it: a button under the nav
 * cannot be seen, so it does not count. The footer's overlap is also handed
 * to CSS as --dock-clear, so the button ends above the footer. Both are
 * re-measured when the window resizes.
 *
 * Prerendered hidden (`data-shown="false"`), so nothing appears before the
 * observer's first answer. State is only set in the observer's callback. */
export default function LandingStartDock() {
  const [shown, setShown] = useState(false);
  const dockRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dock = dockRef.current;
    const main = dock?.closest<HTMLElement>("main.view-scroll");
    const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-landing-start]"));
    if (!dock || !main || targets.length === 0 || typeof IntersectionObserver === "undefined") return;

    const inView = new Map<Element, boolean>();
    let observer: IntersectionObserver | null = null;

    const connect = () => {
      observer?.disconnect();
      const scrolls = getComputedStyle(main).overflowY !== "visible";
      const root = scrolls ? main : main.closest<HTMLElement>(".viewport");
      const rootBox = (root ?? document.documentElement).getBoundingClientRect();
      const nav = document.querySelector<HTMLElement>(".nav-wrap");
      const foot = document.querySelector<HTMLElement>(".page-end");
      const navBox = nav?.getBoundingClientRect();
      const footBox = foot?.getBoundingClientRect();
      /* Only what is actually drawn over the root counts: from 32rem the nav
         and footer sit outside the scrolling band and cover none of it. */
      const top = navBox && navBox.height > 0 ? Math.max(0, Math.round(navBox.bottom - rootBox.top)) : 0;
      const bottom =
        footBox && footBox.height > 0 ? Math.max(0, Math.round(rootBox.bottom - footBox.top)) : 0;
      dock.style.setProperty("--dock-clear", `${bottom}px`);

      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) inView.set(entry.target, entry.isIntersecting);
          setShown(targets.every((target) => inView.get(target) === false));
        },
        { root, rootMargin: `-${top}px 0px -${bottom}px 0px` },
      );
      for (const target of targets) observer.observe(target);
    };

    connect();
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(connect);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  return (
    <div ref={dockRef} className="landing-dock" data-shown={shown ? "true" : "false"}>
      <Link href="/app" className="btn btn-primary btn-pill landing-dock__btn">
        Start analyzing
      </Link>
    </div>
  );
}
