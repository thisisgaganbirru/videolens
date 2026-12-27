"use client";

import { useEffect } from "react";
import type { PaintedTheme, ThemeChoice } from "@/domain/ports";
import { nativeThemeMirror, systemBarsStyler } from "@/infrastructure/container";
import { SIGN_IN_PAGE_ATTRIBUTE } from "@/infrastructure/authSessionStamp";

/** The user's theme choice, as the caller (components/theme.ts) holds it.
 *  Passed in so this layer does not import presentation code. */
export type ThemePreferenceSource = {
  read(): ThemeChoice;
  subscribe(listener: (choice: ThemeChoice) => void): () => void;
  /** Repaint from the device if nothing is stored. */
  followDevice(): void;
  /** Take the native shell's OS night state as the device theme from now on
   *  (refinement 7, THM-01b-6), repainting if nothing is stored. */
  adoptDeviceTheme(theme: PaintedTheme): void;
};

function paintedTheme(root: HTMLElement): PaintedTheme {
  return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

/* The full-screen sign-in page (2026-12-27) is dark green in both themes
   below 60rem: light icons over it, whatever the theme. */
const SIGN_IN_GREEN = "(width < 60rem)";

/** What the bars sit over: the painted theme, or the sign-in page's green. */
function barTheme(root: HTMLElement): PaintedTheme {
  if (root.hasAttribute(SIGN_IN_PAGE_ATTRIBUTE) && window.matchMedia?.(SIGN_IN_GREEN).matches) return "dark";
  return paintedTheme(root);
}

/**
 * Keeps the native status bar and gesture bar icons legible over whatever is
 * behind them — the page on WebView 140+, the OS-themed window below that (the
 * adapter decides which; see infrastructure/systemBars.ts).
 *
 * Follows `<html data-theme>` rather than taking the theme as an argument: that
 * attribute is the single source of truth for the painted theme (stamped
 * pre-paint by the blocking script in `app/layout.tsx`, flipped by
 * `toggleTheme`), so observing it covers first launch, the toggle, and any
 * future writer without each one having to remember to call this.
 *
 * Also mirrors the theme CHOICE (System / Light / Dark) into the native shell
 * (refinement 5, THM-01b), so the next launch's launch screen, window and bars
 * start on the app's choice rather than the OS night mode: once on mount (picks
 * up a choice made before the mirror existed, and is a native no-op when it
 * already matches) and on every change. When the native night mode actually
 * changed, DEFAULT-styled bars are re-resolved against it, and a "system"
 * choice is repainted from the device once the WebView has caught up.
 *
 * Refinement 7, THM-01b-6: in the installed app the OS night state comes from
 * the native shell (getSystemNight on mount and on return to the foreground,
 * plus its "systemNightChanged" event), not the WebView's prefers-color-scheme,
 * which can stay stale after a forced night mode is lifted. It becomes the
 * device theme a "system" choice paints. In the browser the mirror answers
 * null and matchMedia stays in charge.
 *
 * Mount once per route. `ThemeToggle` does it, and every route renders exactly
 * one via `AppNav`.
 */
export function useSystemBarsTheme(preference: ThemePreferenceSource): void {
  const { read, subscribe, followDevice, adoptDeviceTheme } = preference;

  useEffect(() => {
    let active = true;
    const adopt = (dark: boolean | null) => {
      if (!active || dark === null) return;
      adoptDeviceTheme(dark ? "dark" : "light");
      /* WebView < 140: DEFAULT bars resolve from the activity's night mode,
         which under "system" just moved with the OS. Re-resolve even when
         data-theme did not change (the observer below would not fire). */
      if (systemBarsStyler.followsSystemTheme()) {
        void systemBarsStyler.matchTheme(barTheme(document.documentElement));
      }
    };
    const ask = () => void nativeThemeMirror.systemNight().then(adopt);
    const onVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    ask();
    const unsubscribe = nativeThemeMirror.onSystemNightChange(adopt);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [adoptDeviceTheme]);

  useEffect(() => {
    const mirror = (choice: ThemeChoice) => {
      void nativeThemeMirror.setPreference(choice).then((changed) => {
        if (!changed) return;
        if (systemBarsStyler.followsSystemTheme()) {
          void systemBarsStyler.matchTheme(barTheme(document.documentElement));
        }
        if (choice === "system") followDevice();
      });
    };
    mirror(read());
    return subscribe(mirror);
  }, [read, subscribe, followDevice]);

  useEffect(() => {
    const root = document.documentElement;
    let last: PaintedTheme | null = null;

    const sync = () => {
      const theme = barTheme(root);
      if (theme === last) return;
      last = theme;
      void systemBarsStyler.matchTheme(theme);
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", SIGN_IN_PAGE_ATTRIBUTE] });
    /* The sign-in page is green only below 60rem: a rotation or a resize
       across it changes what the bars sit over. */
    const narrow = window.matchMedia?.(SIGN_IN_GREEN);
    narrow?.addEventListener?.("change", sync);

    /* WebView < 140 (refinement 2, #2): the bars sit over the native window,
       so their style is resolved from the native night mode, natively, once
       per call (since refinement 5 that is the app's choice, falling back to
       the OS for "system"). Re-apply when that can have changed: an OS theme flip seen by the
       page, and coming back to the foreground (a flip while backgrounded). */
    if (!systemBarsStyler.followsSystemTheme()) {
      return () => {
        observer.disconnect();
        narrow?.removeEventListener?.("change", sync);
      };
    }
    const reapply = () => void systemBarsStyler.matchTheme(barTheme(root));
    const onVisible = () => {
      if (document.visibilityState === "visible") reapply();
    };
    const scheme = window.matchMedia?.("(prefers-color-scheme: dark)");
    scheme?.addEventListener?.("change", reapply);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      observer.disconnect();
      narrow?.removeEventListener?.("change", sync);
      scheme?.removeEventListener?.("change", reapply);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
}
