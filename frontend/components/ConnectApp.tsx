"use client";

import Link from "next/link";
import { AtSign, Clapperboard, FileText, Plug, SquareTerminal, UserRoundSearch } from "lucide-react";
import type { ConnectingApp } from "@/application/appConnection";
import { useAppConnection, type AppConnectionState } from "@/application/useAppConnection";
import { recoverSession, signOut, useAuthUser } from "@/application/useAuthSession";
import { BrandMark } from "@/components/AppNav";
import { AppIcon } from "@/components/ConnectIcons";
import { SignInCard } from "@/components/panels/AccountPanel";

/* Hallmark · component: connect an app · genre: editorial · theme: tokens.css
 * states: loading · sign-in off · session not recovered · signed out ·
 *         asking (Claude / an app on this computer) · answering · answer
 *         failed · leaving · refused (no request, unknown app, expired,
 *         unreachable) */

type Refusal = Extract<AppConnectionState, { step: "refused" }>["reason"];

const REFUSED: Record<Refusal, { title: string; text: string }> = {
  "no-request": {
    title: "Nothing to connect",
    text: "This page opens from an AI app, such as Claude, when you add VideoLens there.",
  },
  "unknown-app": {
    title: "This app can't be connected",
    text: "VideoLens connects only to Claude for now. Nothing was shared.",
  },
  expired: {
    title: "This request has expired",
    text: "Go back to the app and connect VideoLens again.",
  },
  unreachable: {
    title: "Can't reach the sign-in service",
    text: "Check your connection, then reload this page.",
  },
};

export default function ConnectApp() {
  const { enabled, ready, user, unconfirmed } = useAuthUser();
  const { state, answer } = useAppConnection(user?.id ?? null);

  if (state.step === "refused") return <Notice {...REFUSED[state.reason]} leave={state.reason !== "expired"} />;
  if (!enabled) return <Notice title="Sign-in isn't available right now" text="Try again later." />;
  if (!ready) return <Working text="Loading…" />;
  if (unconfirmed) {
    return (
      <Notice {...REFUSED.unreachable} text="Your sign-in on this device couldn't be checked.">
        <button type="button" className="btn btn-primary btn-pill" onClick={() => void recoverSession()}>
          Try again
        </button>
      </Notice>
    );
  }
  if (!user) {
    return (
      <>
        <Marks app="unchecked" />
        <Heading title="Sign in to connect" text="An AI app wants to use your VideoLens account. Sign in or create one, then you decide." />
        <div className="acct-page">
          <SignInCard runInProgress={false} plain />
        </div>
      </>
    );
  }
  if (state.step === "loading") return <Working text="Loading…" />;
  if (state.step === "leaving") return <Working text="Taking you back…" />;

  const claude = state.app === "claude";
  return (
    <section className="consent-card">
      <Marks app={state.app} />
      <Heading title={claude ? "Connect Claude to VideoLens?" : "Connect an app on this computer?"} />
      <div className="consent-account">
        <span className="consent-email">{user.email ?? "Your account"}</span>
        <button type="button" className="acct-link" aria-label="Switch account" onClick={() => void signOut()}>
          Switch
        </button>
      </div>
      <h2 className="sr-only">What it can do</h2>
      <ul className="consent-can">
        <li>
          <Clapperboard aria-hidden="true" />
          <span>
            Analyze videos you ask about
            <small>Uses your daily runs, never a paid extra run</small>
          </span>
        </li>
        <li>
          <FileText aria-hidden="true" />
          <span>
            Search and read your saved History
            <small>All your saved runs, not only the ones it made</small>
          </span>
        </li>
        <li>
          <UserRoundSearch aria-hidden="true" />
          <span>List reels from public Instagram business and creator accounts</span>
        </li>
        <li>
          <AtSign aria-hidden="true" />
          <span>
            See your email address
            <small>And your name and profile picture, if you signed in with Google</small>
          </span>
        </li>
      </ul>
      <p className="consent-cannot">
        It can&rsquo;t delete your saved runs, change your plan, make API keys or delete your account.
      </p>
      {!claude && (
        <p className="consent-warning">
          The app calls itself {state.appName ? <>&ldquo;{state.appName}&rdquo;</> : "an unnamed app"}, and VideoLens can&rsquo;t check that.
          Connect only if you started this yourself just now, for example from Claude Code.
        </p>
      )}
      {state.error && (
        <p role="alert" className="error-note consent-error">
          {state.error}
        </p>
      )}
      <div className="consent-actions">
        <button
          type="button"
          className="btn btn-primary btn-pill"
          aria-disabled={state.answering || undefined}
          onClick={() => void answer(true)}
        >
          Connect
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-pill"
          aria-disabled={state.answering || undefined}
          onClick={() => void answer(false)}
        >
          Cancel
        </button>
      </div>
      <p role="status" className="consent-goes">
        {state.answering ? (
          "One moment…"
        ) : (
          <>
            Access goes to <strong>{state.host}</strong>
          </>
        )}
      </p>
    </section>
  );
}

/** Both sides of the connection. The request can only be checked once someone
 *  is signed in, so until then ("unchecked") the asking side is a plain plug:
 *  nothing here should vouch for who is asking. With no `app`, only VideoLens. */
function Marks({ app }: { app?: ConnectingApp | "unchecked" }) {
  return (
    <div className="consent-marks" aria-hidden="true">
      {app && (
        <>
          <span className="consent-mark" data-mark={app}>
            {app === "claude" ? <AppIcon app="claude-desktop" /> : app === "unchecked" ? <Plug /> : <SquareTerminal />}
          </span>
          <svg className="consent-arrow" viewBox="0 0 64 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
            <path d="M1 6h58" strokeDasharray="0.5 5" />
            <path d="m57 1.5 5 4.5-5 4.5" strokeLinejoin="round" />
          </svg>
        </>
      )}
      <span className="consent-mark" data-mark="videolens">
        <BrandMark />
      </span>
    </div>
  );
}

function Heading({ title, text }: { title: string; text?: string }) {
  return (
    <header className="consent-head">
      <h1 className="consent-title">{title}</h1>
      {text && <p className="consent-text">{text}</p>}
    </header>
  );
}

function Working({ text }: { text: string }) {
  return (
    <>
      <Marks />
      <p role="status" className="consent-text consent-head">
        {text}
      </p>
    </>
  );
}

/** `leave` offers the website. Off when the way on is back in the app. */
function Notice({ title, text, leave = true, children }: { title: string; text: string; leave?: boolean; children?: React.ReactNode }) {
  return (
    <section className="consent-card">
      <Marks />
      <Heading title={title} text={text} />
      {(leave || children) && (
        <div className="consent-actions">
          {children}
          {leave && (
            <Link href="/app" className="btn btn-secondary btn-pill">
              Go to VideoLens
            </Link>
          )}
        </div>
      )}
    </section>
  );
}
