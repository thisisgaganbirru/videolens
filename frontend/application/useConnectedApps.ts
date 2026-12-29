"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AllowedApp } from "@/domain/ports";
import { authSession } from "@/infrastructure/container";

/* Which AI apps the signed-in account has allowed (`/oauth/consent`), for
   `/mcp` and the Account page. See docs/mcp-online.md, "Showing what is
   connected". Only what the sign-in service confirms counts: a VideoLens API
   key says nothing about an app being connected. */

/** `ids`: every approval behind the one line shown. */
export type ConnectedApp = { name: string; allowedAt: string; ids: string[] };

/** An answer slower than this is dropped, so a page someone is already
 *  reading does not change under them. */
const ANSWER_WAIT_MS = 5000;

const NONE: ConnectedApp[] = [];

/** One entry per app. An app registers again each time it is added, so the
 *  same name can hold several approvals: the newest (listed first) stays. */
function byName(allowed: AllowedApp[]): ConnectedApp[] {
  const apps = new Map<string, ConnectedApp>();
  for (const { id, name, allowedAt } of allowed) {
    if (!id || Number.isNaN(Date.parse(allowedAt))) continue;
    const said = name.trim().slice(0, 40) || "An app";
    /* Claude Code adds the server's name to its own. */
    const shown = /^claude code\b/i.test(said) ? "Claude Code" : said;
    const known = apps.get(shown);
    if (known) known.ids.push(id);
    else apps.set(shown, { name: shown, allowedAt, ids: [id] });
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
 *
 * `disconnect` takes back every approval under that name and resolves to
 * whether all of them went; if not, the app stays listed.
 */
export function useConnectedApps(userId: string | null) {
  const [answer, setAnswer] = useState<{ userId: string; apps: ConnectedApp[] } | null>(null);
  /** The newest question asked; an answer to an older one is dropped. */
  const latest = useRef(0);

  useEffect(() => {
    if (!userId) return;
    const ask = () => {
      const mine = ++latest.current;
      const asked = Date.now();
      authSession
        .allowedApps()
        .then((allowed) => {
          if (mine !== latest.current || Date.now() - asked > ANSWER_WAIT_MS) return;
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
      latest.current += 1;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);

  const disconnect = useCallback(async (app: ConnectedApp): Promise<boolean> => {
    try {
      for (const id of app.ids) await authSession.disallowApp(id);
    } catch {
      return false;
    }
    /* A list asked for before this would still name the app. */
    latest.current += 1;
    setAnswer((now) => now && { ...now, apps: now.apps.filter(({ name }) => name !== app.name) });
    return true;
  }, []);

  return { apps: answer && answer.userId === userId ? answer.apps : NONE, disconnect };
}
