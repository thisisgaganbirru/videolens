"use client";

import Link from "next/link";
import { useAppConnection, type AppConnectionState } from "@/application/useAppConnection";
import { recoverSession, signOut, useAuthUser } from "@/application/useAuthSession";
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

  if (state.step === "refused") return <Notice {...REFUSED[state.reason]} />;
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
        <header className="view-head">
          <h1 className="view-title">Sign in to connect</h1>
          <p className="legal-meta">An AI app wants to use your VideoLens account. Sign in first, then you decide.</p>
        </header>
        <div className="acct-page">
          <SignInCard runInProgress={false} />
        </div>
      </>
    );
  }
  if (state.step === "loading") return <Working text="Loading…" />;
  if (state.step === "leaving") return <Working text="Taking you back…" />;

  const claude = state.app === "claude";
  return (
    <>
      <header className="view-head">
        <h1 className="view-title">{claude ? "Connect Claude to VideoLens?" : "Connect an app on this computer?"}</h1>
        <p className="legal-meta">
          As <strong className="acct-strong">{user.email ?? "your account"}</strong>. Access goes to{" "}
          <strong className="acct-strong">{state.host}</strong>.
        </p>
      </header>
      <section className="key-card">
        <h2 className="acct-card-title">What it can do</h2>
        <ul className="connect-can">
          <li>Analyze videos you ask about. Each one uses a run from your daily limit, and never a paid extra run.</li>
          <li>See the results of videos it analyzed in the last hour.</li>
          <li>List the reels of public Instagram business and creator accounts.</li>
          <li>See your email address.</li>
        </ul>
        <p className="key-help">
          Through VideoLens it can&rsquo;t see your saved history, change your plan, make API keys or delete your account.
        </p>
        {!claude && (
          <p className="pending-note acct-guard">
            The app calls itself {state.appName ? <>&ldquo;{state.appName}&rdquo;</> : "an unnamed app"}, and VideoLens can&rsquo;t check that.
            Connect only if you started this yourself just now, for example from Claude Code.
          </p>
        )}
        {state.error && (
          <p role="alert" className="error-note key-error">
            {state.error}
          </p>
        )}
        <div className="key-actions">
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
          <p role="status" className="key-status-slot">
            {state.answering && <span className="key-status">One moment…</span>}
          </p>
        </div>
        <div className="acct-links">
          <button type="button" className="acct-link" onClick={() => void signOut()}>
            Use a different account
          </button>
        </div>
      </section>
    </>
  );
}

function Working({ text }: { text: string }) {
  return (
    <p role="status" className="legal-meta">
      {text}
    </p>
  );
}

function Notice({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <>
      <header className="view-head">
        <h1 className="view-title">{title}</h1>
        <p className="legal-meta">{text}</p>
      </header>
      <div className="key-actions">
        {children}
        <Link href="/app" className="btn btn-secondary btn-pill">
          Go to VideoLens
        </Link>
      </div>
    </>
  );
}
