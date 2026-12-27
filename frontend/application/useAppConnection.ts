"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { connectingApp, type ConnectingApp } from "@/application/appConnection";
import { AuthFlowError } from "@/domain/errors";
import { authSession } from "@/infrastructure/container";

/* The `/oauth/consent` page: an app (Claude) asked to use the person's
   account, and the sign-in service sent them here to answer. */

const ID_PARAM = "authorization_id";
/** What the service issues; it goes into a request path, so nothing else. */
const ID_SHAPE = /^[A-Za-z0-9_-]{8,128}$/;

/** Google sign-in leaves this page and returns to the Account view. */
const RESUME_KEY = "videolens-connect-resume";
const RESUME_MAX_MS = 10 * 60 * 1000;

export type AppConnectionState =
  | { step: "loading" }
  | { step: "ask"; app: ConnectingApp; appName: string | null; host: string; answering: boolean; error: string | null }
  | { step: "leaving" }
  | { step: "refused"; reason: "no-request" | "unknown-app" | "expired" | "unreachable" };

function requestId(): string | null {
  const id = new URLSearchParams(window.location.search).get(ID_PARAM);
  return id && ID_SHAPE.test(id) ? id : null;
}

function refusedBy(err: unknown): AppConnectionState {
  const unreachable = err instanceof AuthFlowError && (err.reason === "unreachable" || err.reason === "rate_limited");
  return { step: "refused", reason: unreachable ? "unreachable" : "expired" };
}

/** `userId`: who is signed in; nothing is asked of the service before. */
export function useAppConnection(userId: string | null) {
  const [state, setState] = useState<AppConnectionState>({ step: "loading" });
  const answered = useRef(false);

  const leave = useCallback((returnTo: string) => {
    if (!connectingApp(returnTo)) return setState({ step: "refused", reason: "unknown-app" });
    setState({ step: "leaving" });
    window.location.assign(returnTo);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const id = requestId();
      if (!id) return setState({ step: "refused", reason: "no-request" });
      if (!userId) return remember(id);
      forget();
      setState({ step: "loading" });
      try {
        const request = await authSession.connectionRequest(id);
        if (cancelled) return;
        const app = connectingApp(request.returnTo);
        if (!app) setState({ step: "refused", reason: "unknown-app" });
        else if (request.agreed) leave(request.returnTo);
        else {
          setState({
            step: "ask",
            app,
            appName: request.appName?.slice(0, 60) ?? null,
            host: new URL(request.returnTo).hostname,
            answering: false,
            error: null,
          });
        };
      } catch (err) {
        if (!cancelled) setState(refusedBy(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, leave]);

  const answer = useCallback(
    async (allow: boolean) => {
      const id = requestId();
      if (!id || state.step !== "ask" || answered.current) return;
      answered.current = true;
      setState({ ...state, answering: true, error: null });
      try {
        leave(await authSession.answerConnection(id, allow));
      } catch (err) {
        answered.current = false;
        const refused = refusedBy(err);
        setState(
          refused.step === "refused" && refused.reason === "unreachable"
            ? { ...state, answering: false, error: "Can't reach the sign-in service. Check your connection and try again." }
            : refused
        );
      }
    },
    [leave, state]
  );

  return { state, answer };
}

function remember(id: string): void {
  try {
    window.sessionStorage.setItem(RESUME_KEY, JSON.stringify({ id, at: Date.now() }));
  } catch {
    /* no storage: they land on Account and start again from the app */
  }
}

function forget(): void {
  try {
    window.sessionStorage.removeItem(RESUME_KEY);
  } catch {
    /* no storage, nothing kept */
  }
}

/** Back to the page Google sign-in was started from, if it was this one. */
export function resumeConnection(): boolean {
  try {
    const raw = window.sessionStorage.getItem(RESUME_KEY);
    window.sessionStorage.removeItem(RESUME_KEY);
    const { id, at } = JSON.parse(raw ?? "{}") as { id?: unknown; at?: unknown };
    if (typeof id !== "string" || !ID_SHAPE.test(id)) return false;
    if (typeof at !== "number" || Date.now() - at > RESUME_MAX_MS) return false;
    window.location.replace(`/oauth/consent?${ID_PARAM}=${encodeURIComponent(id)}`);
    return true;
  } catch {
    return false;
  }
}
