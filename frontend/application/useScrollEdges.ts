"use client";

import { useCallback, useRef } from "react";

/* Which ends of a sideways scroller still have more to show (2026-12-27).
 *
 * The result tab row (ResultsView, and the landing's sample card) scrolls
 * sideways when its four tabs do not fit a narrow phone. CSS fades the edge
 * that has more, and the results view adds a chevron there; both read the
 * two attributes this writes onto the wrapper:
 *
 *   data-more-start="true" — scrolled away from the start
 *   data-more-end="true"   — more to the right
 *
 * Both are "false" at rest when everything fits, so nothing shows. The
 * values are written straight onto the element (no React state, so a
 * scroll does not re-render the view), on scroll and whenever the row's
 * size changes (text size, rotation, a font arriving).
 *
 * Returns a callback ref for the wrapper; `selector` finds the scroller
 * inside it. Was ResultsView's own `tabScroller` (refinement 11); moved here
 * so the sample card uses the same code. The row is always LTR, so
 * `scrollLeft` is never negative. */
export function useScrollEdges(selector: string) {
  const cleanup = useRef<(() => void) | null>(null);

  return useCallback(
    (wrap: HTMLElement | null) => {
      cleanup.current?.();
      cleanup.current = null;
      const scroller = wrap?.querySelector<HTMLElement>(selector);
      if (!wrap || !scroller) return;
      const update = () => {
        const max = scroller.scrollWidth - scroller.clientWidth;
        wrap.dataset.moreStart = String(scroller.scrollLeft > 1);
        wrap.dataset.moreEnd = String(max - scroller.scrollLeft > 1);
      };
      update();
      scroller.addEventListener("scroll", update, { passive: true });
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
      observer?.observe(scroller);
      for (const child of Array.from(scroller.children)) observer?.observe(child);
      cleanup.current = () => {
        scroller.removeEventListener("scroll", update);
        observer?.disconnect();
      };
    },
    [selector],
  );
}
