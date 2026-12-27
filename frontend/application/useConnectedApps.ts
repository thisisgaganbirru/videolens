"use client";

import { useEffect, useState } from "react";
import type { AllowedApp } from "@/domain/ports";
import { authSession } from "@/infrastructure/container";

/* Which AI apps the signed-in account has allowed (`/oauth/consent`), for
   `/mcp` and the Account page. See docs/mcp-online.md, "Showing what is
   connected". Only what the sign-in service confirms counts: a VideoLens API
   key says nothing about an app being connected. */

export type ConnectedApp = AllowedApp;

/** An answer slower than this is dropped, so a page someone is already
 *  reading does not change under them. */
const ANSWER_WAIT_MS = 5000;

const NONE: ConnectedApp[] = [];

/** One entry per app. An app registers again each time it is added, so the
 *  same name can hold several approvals: the newest (listed first) stays. */
function byName(allowed: AllowedApp[]): ConnectedApp[] {
  const apps = new Map<string, ConnectedApp>();
  for (const { name, allowedAt } of allowed) {
    if (Number.isNaN(Date.parse(allowedAt))) continue;
    const said = name.trim().slice(0, 40) || "An app";
    /* Claude Code adds the server's name to its own. */
    const shown = /^claude code\b/i.test(said) ? "Claude Code" : said;
    if (!apps.has(shown)) apps.set(shown, { name: shown, allowedAt });
  }
  return [...apps.values()];
}

/** "Claude", "Claude and Cursor", "3 apps". */
export function appNames(apps: ConnectedApp[]): string {
  return apps.length > 2 ? `${apps.length} apps` : apps.map((app) => app.name).join(" and ");
}

/**
 * Empty while the answer is on its way, when it failed or came too late, and
 * for nobody signed in: the pages then read as they do with nothing
 * connected. Asked again when the person comes back to the tab, which is how
 * they return from connecting in the app.
 */
export function useConnectedApps(userId: string | null): ConnectedApp[] {
  const [answer, setAnswer] = useState<{ userId: string; apps: ConnectedApp[] } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let latest = 0;
    const ask = () => {
      const mine = ++latest;
      const asked = Date.now();
      authSession
        .allowedApps()
        .then((allowed) => {
          if (mine !== latest || Date.now() - asked > ANSWER_WAIT_MS) return;
          setAnswer({ userId, apps: byName(allowed) });
        })
        .catch(() => {
          /* Not known: whatever was last confirmed stays. */
        });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    ask();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      latest = -1;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);

  return answer && answer.userId === userId ? answer.apps : NONE;
}
