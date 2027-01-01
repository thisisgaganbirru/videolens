import { useSyncExternalStore } from "react";

/* The year in the footer's copyright line. The pages are prerendered, so a
   plain `new Date()` would disagree with the HTML once the year turns after a
   build. The build's year (inlined by next.config.mjs, the same value on both
   sides) is what hydration sees; the reader's own year replaces it right
   after, and only if it is later, so a wrong clock never shows an old year. */
const BUILD_YEAR = Number(process.env.NEXT_PUBLIC_BUILD_YEAR);

const subscribe = () => () => {};
const buildYear = () => BUILD_YEAR;
const currentYear = () => Math.max(BUILD_YEAR, new Date().getFullYear());

export function useCopyrightYear(): number {
  return useSyncExternalStore(subscribe, currentYear, buildYear);
}
