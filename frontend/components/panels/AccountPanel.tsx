"use client";

import { useRememberPlan } from "@/application/useLayoutHints";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, Check, Copy } from "lucide-react";
import { useAccount, useAccountDeletion } from "@/application/useAccount";
import { useAccountHold, useAccountRestore } from "@/application/accountHold";
import { useApiKeys } from "@/application/useApiKeys";
import { appNames, useConnectedApps, type ConnectedApp } from "@/application/useConnectedApps";
import {
  CODE_LENGTH,
  recoverSession,
  signOut,
  signOutAndForgetRuns,
  useAuthUser,
  useEmailCodeSignIn,
  useGoogleSignIn,
  useSignInPageFrame,
  useSignOutEverywhere,
} from "@/application/useAuthSession";
import AppBackLink from "@/components/AppBackLink";
import { BrandMark } from "@/components/AppNav";
import RouteLink from "@/components/RouteLink";
import { isPlainLeftClick } from "@/components/navClick";
import { goToMainTab, mainTabHref } from "@/application/useMainTab";
import { formatClockTime, formatDay, formatLongDay, formatPrice, formatTokens } from "@/components/format";
import { OWN_KEY_TOKEN_DAYS, type OwnKeyTokens } from "@/application/useOwnKeyTokens";
import type { ApiKeySummary, BillingDetails, Capability } from "@/domain/entities";
import type { FreeRunsBanner } from "@/application/useFreeRuns";
import { useBillingActions, type BillingAction, type CheckoutReturn } from "@/application/useBilling";
import { durationLabel, type MediaLimitsState } from "@/application/useMediaLimits";
import {
  ACCOUNT_FREE_RUNS_PER_DAY,
  PAID_EXTRA_RUNS_PER_MONTH,
  PAID_RUNS_PER_DAY,
} from "@/application/accountAllowance";

/* Hallmark · component: account panel · genre: editorial · theme: custom
 * (owner handoff, app/tokens.css) · layout (owner's pick, 2026-12-27,
 * "big names and plain text"): the title and email with Sign out at the
 * right, then a green plan card beside an index of three large names (Gemini
 * key, API keys, Connect your AI app) and the two account-ending controls as
 * plain text with what they do. One column under 60rem.
 * pre-emit critique: P4 H5 E4 S5 R5 V3
 * states: loading (capabilities or session not known yet) · unavailable ·
 *         signed out (2026-12-27: the full-screen sign-in page, no menu,
 *         footer or dock; reads pending, email, sending, code sent,
 *         verifying, field errors, resend countdown, Google waiting and
 *         error, run-in-progress guard, continue without an account,
 *         checkout notice) · signed in (account loading,
 *         rejected, failed + retry) · plan card (plan name, runs left, reset
 *         in local time, video length; each a static placeholder until its
 *         read lands; own Gemini key variant; count, plan or length
 *         unavailable; free where Plus is sold: what Plus adds, price, one
 *         action, yearly as a quiet link, a null price hides its control;
 *         paid: price, renews / ends, payment failed, extra runs, Manage
 *         billing; complimentary; both actions: opening, handed off to the
 *         browser, error; billing pending or failed over a held stand-in) ·
 *         API keys (closed, count once known, unseen-secret flag, account
 *         loading, loading, load error, empty, list, creating, one-time
 *         secret, copied, revoke confirm, revoking, revoked, action error) ·
 *         sign out everywhere (idle, run guard, working, failed and still
 *         signed in) · delete account (text link, confirming with typed
 *         email, run guard, deleting, failed: rejected / unavailable /
 *         unreachable / generic, not offered when the server keeps no
 *         accounts, deleted card) ·
 *         checkout return notice (confirming, paid, cancelled, unconfirmed,
 *         signed-out variant) · deletion hold (2026-11-14: held card with
 *         the date, restoring, restore failed, window closed, restored
 *         notice; deleted card with the restore-by date)
 *
 * Auth phases 2 and 3 (docs/frontend/auth-sign-in.md). Sign-in is optional
 * and the page says so: "Continue without an account" sits under the form.
 * Google (phase 4) sits above the emailed code.
 * Deletion is the very last item, a muted link that opens the form, and is
 * confirmed by typing the account's email.
 *
 * Two kinds of key appear here and the copy keeps them apart: a VideoLens
 * API key (ours, for other tools to submit runs as this account) and a
 * Gemini key (Google's, optional, the person's own). Neither is needed to
 * use the app.
 *
 * Components never touch the provider: the session, `/api/me` and
 * `/api/keys` all come through the three application hooks. */

type AccountPanelProps = {
  /** The deployment's `auth` capability row, from HomeScreen's one
   *  `/api/capabilities` read. Anything but `ok` means no sign-in form
   *  here; a leftover session can still sign out. */
  authCapability: Capability | null;
  /** That read has answered, success or failure. Until then the panel says
   *  "Loading" rather than "sign-in is not available", which it cannot know
   *  yet and which used to flash on every load. */
  capabilitiesSettled: boolean;
  /** True while a run is submitting, queued or processing on Analyze.
   *  Signing in or out changes who the server holds runs for, so the run on
   *  screen would stop answering (History keeps it: `recordGone`); the panel
   *  holds both actions until it settles. */
  runInProgress: boolean;
  /** The run allowance, from HomeScreen's one `useFreeRuns` read: the
   *  account's when the server counts it (`scope: "account"`, per UTC day),
   *  else this device's. Null when unknown, unlimited, or beside the point
   *  (a Gemini key is saved). */
  freeRuns: FreeRunsBanner | null;
  /** No key is saved and that read has not answered yet: the plan card
   *  keeps its lines and leaves the values blank. */
  freeRunsPending: boolean;
  /** The signed-in account's plan, from HomeScreen's one `useBilling` read.
   *  Null when billing is off, the server's `billing` capability is not
   *  `ok`, nobody is signed in, or the read failed: the plan card then has
   *  no price, offer or Manage billing. Its other lines do not need it. */
  billing: BillingDetails | null;
  /** The server sells a plan and its answer for this account is still on
   *  the way: the plan card holds the space for the offer meanwhile. */
  billingPending: boolean;
  /** A billing request failed; keep its reservation with an unavailable
   *  message, rather than treating the deployment as billing-disabled. */
  billingFailed: boolean;
  /** Complimentary Plus (2026-11-14), as the plan or the run count says:
   *  paid with nothing to buy or manage, so no offer and no Manage billing. */
  complimentary?: boolean;
  /** Set when this load came back from Stripe Checkout
   *  (`?billing=success|cancel`, already stripped from the address). */
  checkoutReturn: CheckoutReturn | null;
  /** The upload limits, from HomeScreen's one `useMediaLimits`: the length
   *  that applies to this person, the tiers the comparison quotes, and
   *  whether a Gemini key is saved. Lengths are never guessed: nothing is
   *  quoted until the read has answered. */
  limits: MediaLimitsState;
  /** "Tokens on your key" (2026-11-27): the last 7 days of this browser's
   *  own-key runs, from HomeScreen's one `useOwnKeyTokens`. Null hides the
   *  line: no key saved, or no own-key run in the window with counts. */
  ownKeyTokens?: OwnKeyTokens | null;
};

/* Shown whenever `runInProgress` holds a sign-in or sign-out control off
   (2026-11-21: only a submit on its way or a healthy run being followed). */
const RUN_GUARD =
  "A run is in progress on Analyze. Wait until it finishes: signing in or out now would stop this screen following it.";

export default function AccountPanel({
  authCapability,
  capabilitiesSettled,
  runInProgress,
  freeRuns,
  freeRunsPending,
  billing,
  billingPending,
  billingFailed,
  complimentary = false,
  checkoutReturn,
  limits,
  ownKeyTokens = null,
}: AccountPanelProps) {
  const auth = useAuthUser();
  /* Held here, above the signed-in view: deleting signs out, which unmounts
     that view, and the confirmation has to outlive it. */
  /* "signing-out" until the stored session is cleared: going back to the
     sign-in view earlier would mount the signed-in view on the old token. */
  const [deleted, setDeleted] = useState<false | "signing-out" | "done">(false);
  /* The 30-day hold (2026-11-14): the day it ends, for the deleted card. */
  const [purgeAt, setPurgeAt] = useState<string | null>(null);
  const markDeleted = useCallback((signedOut: Promise<void>, until: string | null) => {
    setPurgeAt(until);
    setDeleted("signing-out");
    void signedOut.then(() => setDeleted((d) => (d ? "done" : d)));
  }, []);
  /* The same gate as the tab in HomeScreen: a provider in this build *and*
     the server's word that it verifies tokens. A failed report counts as
     no, so nobody signs in to a server that would refuse the token (the API
     client would not send it anyway). */
  const available = auth.enabled && authCapability?.state === "ok";
  /* Not known yet: the capability report, or (where sign-in works) who is
     signed in. Only the title and one line show, so nothing that appears
     later moves anything already on screen. */
  const loading = auth.enabled && (!capabilitiesSettled || (available && !auth.ready));
  /* Signed out where sign-in works: the full-screen sign-in page (owner,
     2026-12-27), with no menu, footer or dock. While the reads are pending
     the pre-paint guess stands (null); the deleted card, a session that
     could not be confirmed and the unavailable card keep the ordinary page. */
  const signInPage = useSignInPageFrame(
    deleted ? false : loading ? null : available && !auth.unconfirmed && auth.ready && !auth.user
  );

  /* Who is signed in, for the head. Not over a deleted or held account (its
     card names the email and has its own Sign out), nor a session that could
     not be confirmed. A session left over from a server that did take sign-in
     keeps its Sign out here, at /app?view=account, even with the tab hidden. */
  const signedInUser = !deleted && !loading && auth.ready && !auth.unconfirmed ? auth.user : null;
  const hold = useAccountHold(signedInUser?.id ?? null);

  if (signInPage) {
    return <SignInPage pending={loading} runInProgress={runInProgress} checkoutReturn={checkoutReturn} />;
  }

  return (
    <div className="key-page acct-page acct-page--index">
      <AppBackLink />
      <header className="view-head acct-head">
        <h1 className="view-title">Account</h1>
        {signedInUser && !hold && <IdentityRow email={signedInUser.email} runInProgress={runInProgress} />}
      </header>

      {/* Always mounted so the change is announced; empty, it takes no space. */}
      <div role="status" className="acct-plan-notice-slot">
        {checkoutReturn && !deleted && (
          <p className="key-card acct-plan-notice" data-tone={checkoutReturn === "cancelled" ? "quiet" : undefined}>
            {checkoutNotice(checkoutReturn, auth.ready && auth.user !== null)}
          </p>
        )}
      </div>

      {deleted ? (
        <DeletedCard signingOut={deleted === "signing-out"} purgeAt={purgeAt} onBack={() => setDeleted(false)} />
      ) : loading ? (
        <p role="status" className="pending-note acct-gap">
          Loading…
        </p>
      ) : !available ? (
        <Unavailable />
      ) : auth.unconfirmed ? (
        <SessionUnconfirmed runInProgress={runInProgress} />
      ) : auth.user ? (
        <SignedIn
          userId={auth.user.id}
          email={auth.user.email}
          runInProgress={runInProgress}
          freeRuns={freeRuns}
          freeRunsPending={freeRunsPending}
          billing={billing}
          billingPending={billingPending}
          billingFailed={billingFailed}
          complimentary={complimentary}
          limits={limits}
          onDeleted={markDeleted}
          ownKeyTokens={ownKeyTokens}
        />
      ) : null}
      {!loading && (deleted || !available || !auth.user) && (
        <IndexLinks hasKey={limits.hasKey} />
      )}
    </div>
  );
}

function checkoutNotice(notice: CheckoutReturn, signedIn: boolean): string {
  if (notice === "cancelled") return "Checkout cancelled. Nothing was charged.";
  if (!signedIn) return "Checkout finished. Sign in with the email you paid with to see your plan.";
  if (notice === "paid") return "You’re on Plus.";
  if (notice === "confirming") return "Confirming payment…";
  return "We have not seen your payment yet. If you completed checkout, it will show here shortly.";
}

function Unavailable() {
  return (
    <section className="key-card" aria-labelledby="acct-off-title">
      <h2 id="acct-off-title" className="acct-card-title">
        Sign-in isn’t available right now
      </h2>
      <p className="key-help">
        Everything else works without an account: analyze, History, and your own key under Gemini key.
      </p>
    </section>
  );
}

/* A session is stored here that the provider could not recover just now
   (2026-11-20): it would not load, or its refresh failed on the network.
   Neither signed in nor signed out, so neither view is drawn. Retry asks the
   provider again; "Continue signed out" clears the stored session like any
   sign-out (the account's History rows stay, hidden, 2026-11-21), and the
   app goes on anonymous. */
function SessionUnconfirmed({ runInProgress }: { runInProgress: boolean }) {
  const [busy, setBusy] = useState<null | "retrying" | "leaving">(null);

  const retry = () => {
    if (busy) return;
    setBusy("retrying");
    void recoverSession().finally(() => setBusy(null));
  };
  const leave = () => {
    if (busy || runInProgress) return;
    setBusy("leaving");
    void signOut().finally(() => setBusy(null));
  };

  return (
    <section className="key-card" aria-labelledby="acct-unconfirmed-title">
      <h2 id="acct-unconfirmed-title" className="acct-card-title">
        We can’t confirm your sign-in right now
      </h2>
      <p className="key-help">
        This device still holds your sign-in, but the sign-in service could not be reached to confirm
        it. Check your connection and try again, or continue signed out. Your account’s runs stay in
        this browser, hidden from History until you sign in here again.
      </p>
      <div className="key-actions">
        <button type="button" className="btn btn-primary btn-pill" onClick={retry} aria-disabled={busy !== null || undefined}>
          {busy === "retrying" ? "Trying again…" : "Retry"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-pill"
          onClick={leave}
          aria-disabled={busy !== null || runInProgress || undefined}
        >
          {busy === "leaving" ? "Signing out…" : "Continue signed out"}
        </button>
      </div>
      {runInProgress && <p className="pending-note acct-guard">{RUN_GUARD}</p>}
    </section>
  );
}

/* ---------------------------------------------------------------- signed out */

/* The full-screen sign-in page (owner, 2026-12-27; docs/frontend/auth-sign-in.md,
   "Sign-in page"). No menu, footer or dock: `<html data-sign-in-page>` takes
   them away (useSignInPageFrame). The logo is the way home, "Continue without
   an account" the way on to Analyze.
   - From 60rem: the form on the left, starting at the logo's edge, and a
     wall of pictures with two result tiles on the right, the window's full
     height. Follows the theme.
   - Below 60rem: the form only, on a dark green page in both themes (the
     ordinary tokens re-pointed in CSS), no card. No wall, so no pictures are
     fetched: they are CSS backgrounds that only apply from 60rem.
   `pending`: the capability report or the session is not known yet, on a
   load the pre-paint stamp guessed signed out. The heading shows; the form
   keeps its place, unseen and inert, so nothing moves when it arrives. If
   the wait passes half a second, quiet shapes stand where the
   Google button, the email field and the email button will be (CSS only,
   globals.css "SIGN-IN PAGE"). */
function SignInPage({
  pending,
  runInProgress,
  checkoutReturn,
}: {
  pending: boolean;
  runInProgress: boolean;
  checkoutReturn: CheckoutReturn | null;
}) {
  return (
    <div className="acct-page acct-auth">
      <div className="acct-auth-main">
        <div className="acct-auth-top">
          {/* The nav's two copies (AppNav): a link home in a browser tab, the
              plain wordmark in the installed app, which has no landing page.
              Signed out, home is the landing page. */}
          <Link href="/" prefetch={false} className="brand brand--link">
            <BrandMark />
            videolens
          </Link>
          <span className="brand brand--static">
            <BrandMark />
            videolens
          </span>
        </div>
        <div className="acct-auth-body">
          {/* Always mounted so the change is announced; empty, it takes no
              space. Signed out, only "Checkout finished. Sign in…" or
              "Checkout cancelled…" can show. */}
          <div role="status" className="acct-plan-notice-slot">
            {checkoutReturn && <p className="acct-auth-notice">{checkoutNotice(checkoutReturn, false)}</p>}
          </div>
          <SignInCard runInProgress={runInProgress} page pending={pending} />
          {pending && (
            <p role="status" className="sr-only">
              Loading…
            </p>
          )}
          <p className="acct-continue-row">
            <Link
              href={mainTabHref("analyze")}
              prefetch={false}
              className="acct-link acct-continue"
              onClick={(event) => {
                if (!isPlainLeftClick(event)) return;
                event.preventDefault();
                goToMainTab("analyze");
              }}
            >
              Continue without an account
            </Link>
          </p>
        </div>
      </div>
      <SignInWall />
    </div>
  );
}

/* The wall (from 60rem): three columns, each a picture and a tile, a short
   one and a tall one, staggered. What VideoLens makes from a video sits
   beside it: the plant video's notes, the kettlebell video's transcript.
   Decorative: hidden from assistive technology, and its words are not the
   page's. The pictures are AI-generated for this page (public/sign-in). */
const WALL_NOTES = ["Go one pot size up.", "Loosen the roots before you plant.", "Water it well, then leave it for a week."];
const WALL_TRANSCRIPT: [string, string][] = [
  ["0:03", "Feet a little wider than your hips."],
  ["0:11", "Push your hips back, not down."],
  ["0:24", "Let your legs do the lifting."],
];

function WallPhoto({ photo, caption, short = false }: { photo: string; caption: string; short?: boolean }) {
  return (
    <div className="acct-wall-tile acct-wall-photo" data-photo={photo} data-short={short || undefined}>
      <span className="acct-wall-caption">{caption}</span>
    </div>
  );
}

function SignInWall() {
  return (
    <div className="acct-auth-wall" aria-hidden="true">
      <div className="acct-wall-col">
        <WallPhoto photo="travel" caption="An evening in the old town" short />
        <WallPhoto photo="study" caption="How I take better notes" />
      </div>
      <div className="acct-wall-col">
        <WallPhoto photo="plants" caption="Repotting a pothos" />
        <div className="acct-wall-tile acct-wall-note" data-short>
          <span className="acct-wall-note-title">Notes</span>
          {WALL_NOTES.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </div>
      <div className="acct-wall-col">
        <div className="acct-wall-tile acct-wall-note" data-tone="green" data-short>
          <span className="acct-wall-note-title">Transcript</span>
          {WALL_TRANSCRIPT.map(([time, line]) => (
            <p key={time}>
              <span className="acct-wall-time">{time}</span>
              {line}
            </p>
          ))}
        </div>
        <WallPhoto photo="fitness" caption="Kettlebell basics" />
      </div>
    </div>
  );
}

/** Also on `/oauth/consent`, for a person who is not signed in there yet. */
/** `plain` leaves out the title and intro, for a page that has its own.
 *  `page` (2026-12-27) is the full-screen sign-in page's version: no card,
 *  and the page's one h1 is drawn here, because only this component knows
 *  the step ("Check your email" once a code is sent). `pending` keeps the
 *  form's place, unseen and inert, while the page's reads are on the way. */
export function SignInCard({
  runInProgress,
  plain = false,
  page = false,
  pending = false,
}: {
  runInProgress: boolean;
  plain?: boolean;
  page?: boolean;
  pending?: boolean;
}) {
  const flow = useEmailCodeSignIn();
  const emailId = useId();
  const emailHelpId = useId();
  const emailErrorId = useId();
  const codeId = useId();
  const codeHelpId = useId();
  const codeErrorId = useId();
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  const codeStep = flow.phase === "code-sent" || flow.phase === "verifying" || (flow.phase === "sending" && flow.sentTo);
  const emailError = flow.error?.field === "email" ? flow.error.message : null;
  const codeError = flow.error?.field === "code" ? flow.error.message : null;

  /* Focus follows the step: the code field when a code goes out, the field
     with the problem when one is refused. */
  useEffect(() => {
    if (flow.phase === "code-sent" && !codeError) codeRef.current?.focus();
  }, [flow.phase, flow.sentTo, codeError]);
  useEffect(() => {
    if (emailError) emailRef.current?.focus();
  }, [emailError]);
  useEffect(() => {
    if (codeError) codeRef.current?.focus();
  }, [codeError]);

  const sendCode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void flow.send();
  };

  const verify = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (runInProgress) return;
    void flow.verify();
  };

  if (!codeStep) {
    const sending = flow.phase === "sending";
    const form = (
      <form
        className={page ? "acct-sign-in" : "key-card acct-sign-in"}
        onSubmit={sendCode}
        noValidate
        aria-label="Sign in or create an account"
        inert={pending || undefined}
        data-pending={pending || undefined}
      >
        {!plain && !page && (
          <>
            <h2 className="acct-card-title">Get {ACCOUNT_FREE_RUNS_PER_DAY} free runs a day</h2>
            <p className="key-help acct-form-intro">
              Sign in or create an account. No password needed.
            </p>
          </>
        )}
        {/* Owner's reference layout (2026-11-22): one full-width column of
            equal-height controls: Google, "or", email, Continue with email,
            then the terms note. */}
        <div className="acct-sign-in-stack">
          <GoogleSignIn runInProgress={runInProgress} />
          <div className="divider acct-or" aria-hidden="true">
            or
          </div>
          <label htmlFor={emailId} className="sr-only">
            Email
          </label>
          <input
            ref={emailRef}
            id={emailId}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="field acct-field"
            value={flow.email}
            readOnly={sending}
            onChange={(event) => flow.setEmail(event.target.value)}
            placeholder="Enter your email"
            aria-invalid={emailError ? true : undefined}
            aria-describedby={emailError ? `${emailErrorId} ${emailHelpId}` : emailHelpId}
          />
          {emailError && (
            <p id={emailErrorId} role="alert" className="error-note key-error">
              {emailError}
            </p>
          )}
          {/* The reference has no help line under the field; what it said
              stays available to a screen reader as the field's description. */}
          <p id={emailHelpId} className="sr-only">
            We’ll email you a 6-digit code. New here? Entering it creates your account.
          </p>
          <button
            type="submit"
            className="btn btn-primary btn-pill acct-send-code"
            aria-disabled={sending || undefined}
          >
            {sending ? "Sending…" : "Continue with email"}
          </button>
          <p role="status" className="sr-only">
            {sending ? "Sending your code…" : ""}
          </p>
          {/* Client-side links (2026-12-27), like the Account rows: a
              full load reloaded the whole site. What is typed here is lost
              either way on leaving; Back brings /oauth/consent back with its
              `authorization_id`, as before. */}
          <p className="acct-consent">
            By continuing, you agree to VideoLens’s{" "}
            <Link className="text-link" href="/terms" prefetch={false}>
              Terms
            </Link>{" "}
            and acknowledge the{" "}
            <Link className="text-link" href="/privacy" prefetch={false}>
              Privacy Policy
            </Link>
            .
          </p>
        </div>
      </form>
    );
    if (!page) return form;
    return (
      <>
        <h1 className="acct-auth-title">Sign in or create an account</h1>
        <p className="acct-auth-sub">Get {ACCOUNT_FREE_RUNS_PER_DAY} free runs a day. No password needed.</p>
        {form}
      </>
    );
  }

  const verifying = flow.phase === "verifying";
  const resending = flow.phase === "sending";
  const intro = (
    <>
      Enter the 6-digit code sent to <strong className="acct-strong">{flow.sentTo}</strong>.
      It expires in 10 minutes.
    </>
  );
  const form = (
    <form
      className={page ? "acct-sign-in acct-auth-code" : "key-card acct-sign-in"}
      onSubmit={verify}
      noValidate
      aria-label="Enter your code"
    >
      {!page && (
        <>
          <h2 className="acct-card-title">Check your email</h2>
          <p id={codeHelpId} className="key-help acct-form-intro">
            {intro}
          </p>
        </>
      )}
      {/* On the page the heading and intro say what the field is for; the
          label stays for a screen reader, as the email field's does. */}
      <label htmlFor={codeId} className={page ? "sr-only" : "key-label"}>
        Code from the email
      </label>
      <input
        ref={codeRef}
        id={codeId}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={CODE_LENGTH}
        spellCheck={false}
        className="field acct-field acct-code"
        value={flow.code}
        readOnly={verifying || resending}
        onChange={(event) => flow.setCode(event.target.value)}
        onPaste={(event) => {
          /* `maxLength` cuts a paste at six characters *before* onChange sees
             it, so "Code: 123456" would arrive as "Code: ". Reduce the paste
             to its digits first, then take six. */
          event.preventDefault();
          flow.setCode(event.clipboardData.getData("text"));
        }}
        /* No placeholder (2026-12-27): grey digits read as a code already
           filled in. The intro (its description) says "6-digit code". */
        aria-invalid={codeError ? true : undefined}
        aria-describedby={codeError ? `${codeErrorId} ${codeHelpId}` : codeHelpId}
      />
      {codeError && (
        <p id={codeErrorId} role="alert" className="error-note key-error">
          {codeError}
        </p>
      )}
      {runInProgress && <p className="pending-note acct-guard">{RUN_GUARD}</p>}
      <div className="key-actions">
        <button
          type="submit"
          className="btn btn-primary btn-pill"
          aria-disabled={verifying || resending || runInProgress || undefined}
        >
          {verifying ? "Verifying…" : "Verify"}
        </button>
        <p role="status" className="key-status-slot">
          {resending && <span className="key-status">Sending a new code…</span>}
          {verifying && <span className="key-status">Checking your code…</span>}
        </p>
      </div>
      <div className="acct-links">
        {flow.resendIn > 0 ? (
          <span className="acct-quiet">Send a new code in {flow.resendIn}s</span>
        ) : (
          <button type="button" className="acct-link" onClick={flow.resend} aria-disabled={resending || verifying || undefined}>
            Send a new code
          </button>
        )}
        <button type="button" className="acct-link" onClick={flow.changeEmail} aria-disabled={resending || verifying || undefined}>
          Use a different email
        </button>
      </div>
    </form>
  );
  if (!page) return form;
  return (
    <>
      <h1 className="acct-auth-title">Check your email</h1>
      <p id={codeHelpId} className="acct-auth-sub">
        {intro}
      </p>
      {form}
    </>
  );
}

/* Google's own "G" (the four-colour mark from Google's sign-in branding
   kit), unmodified: its colours are the brand's, not the palette's, so they
   are the one set of literal colours here and do not follow the theme.
   Google's guidelines put it on a neutral button with an approved label
   ("Continue with Google"); the button is the page's ordinary outlined one. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" className="acct-google-mark">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/* "Continue with Google" (auth phase 4), above the email form. The run guard
   holds it like Verify: finishing a sign-in mid-run would stop Analyze
   following the run. Guarded with aria-disabled, never `disabled`. */
function GoogleSignIn({ runInProgress }: { runInProgress: boolean }) {
  const google = useGoogleSignIn();
  const errorId = useId();
  const held = google.starting || runInProgress;
  return (
    <div className="acct-google-row">
      <button
        type="button"
        className="btn btn-secondary btn-pill acct-google"
        onClick={() => {
          if (held) return;
          void google.start();
        }}
        aria-disabled={held || undefined}
        aria-describedby={google.error ? errorId : undefined}
      >
        <GoogleMark />
        <span>{google.starting ? "Opening Google…" : "Continue with Google"}</span>
      </button>
      <p role="status" className="key-status-slot acct-google-status">
        {google.waiting && <span className="key-status">Finish signing in on Google’s page.</span>}
      </p>
      {google.error && (
        <p id={errorId} role="alert" className="error-note key-error">
          {google.error}
        </p>
      )}
      {runInProgress && <p className="pending-note acct-guard">{RUN_GUARD}</p>}
    </div>
  );
}

/* ----------------------------------------------------------------- signed in */

function SignedIn({
  userId,
  email,
  runInProgress,
  freeRuns,
  freeRunsPending,
  billing,
  billingPending,
  billingFailed,
  complimentary: complimentaryRead,
  limits,
  onDeleted,
  ownKeyTokens,
}: {
  userId: string;
  email: string | null;
  runInProgress: boolean;
  freeRuns: FreeRunsBanner | null;
  freeRunsPending: boolean;
  billing: BillingDetails | null;
  billingPending: boolean;
  billingFailed: boolean;
  complimentary: boolean;
  limits: MediaLimitsState;
  onDeleted: (signedOut: Promise<void>, purgeAt: string | null) => void;
  ownKeyTokens: OwnKeyTokens | null;
}) {
  const { account, problem, loading, reload } = useAccount(userId);
  const { apps: connectedApps } = useConnectedApps(userId);
  /* The deletion hold (2026-11-14): `/api/me` says so, or any other read for
     this person was answered 410 first (the API client hears them all). */
  const hold = useAccountHold(userId);
  const restore = useAccountRestore(userId);
  const held =
    problem?.kind === "held" ? { purgeAt: problem.purgeAt ?? hold?.purgeAt ?? null } : hold;

  /* `/api/me` saying paid is remembered for the next visit's stand-in too
     (HomeScreen remembers the plan and count reads), so a paid account
     whose plan read fails still gets the paid stand-in next time. */
  useRememberPlan(
    account?.entitlement?.plan === "paid" ? "paid" : null,
    false,
    account?.entitlement?.complimentary === true
  );

  if (held && restore.state.phase !== "restored") {
    return (
      <>
        <HeldAccount
          email={account?.email ?? email}
          purgeAt={held.purgeAt}
          state={restore.state}
          runInProgress={runInProgress}
          onRestore={() => void restore.restore()}
        />
        <IndexLinks hasKey={limits.hasKey} />
      </>
    );
  }

  if (problem?.kind === "unavailable") {
    return (
      <>
        <Unavailable />
        <IndexLinks hasKey={limits.hasKey} />
      </>
    );
  }

  return (
    <>
      {/* Said, not drawn: a line that came and went here pushed the page. */}
      <p role="status" className="sr-only">
        {loading ? "Loading your account…" : ""}
      </p>

      {/* After a restore: said once, in the plan notice's voice. */}
      {restore.state.phase === "restored" && (
        <p role="status" className="key-card acct-plan-notice acct-restored">
          Your account is back, on the free plan. Your saved runs are intact.
        </p>
      )}

      {problem?.kind === "rejected" && (
        <div role="alert" className="error-inline acct-gap">
          <p>This server did not accept your sign-in. Sign out, then sign in again.</p>
        </div>
      )}

      {/* The server could not reach the sign-in keys (503 with Retry-After):
          temporary, and no reason to sign out, so nothing here offers it. */}
      {problem?.kind === "unconfirmed" && (
        <div role="status" className="key-card acct-gap">
          <p className="key-help">
            We can’t confirm your sign-in right now. The sign-in service is briefly unavailable; you are
            still signed in. Try again in a moment.
          </p>
          <div className="key-actions">
            <button type="button" className="btn btn-secondary btn-pill" onClick={reload}>
              Try again
            </button>
          </div>
        </div>
      )}

      {problem?.kind === "failed" && (
        <div role="alert" className="error-inline acct-gap">
          <p>{problem.message}</p>
          <button type="button" className="btn btn-secondary" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      <div className="acct-columns">
        <PlanCard
          freeRuns={freeRuns}
          freeRunsPending={freeRunsPending}
          billing={billing}
          billingPending={billingPending}
          billingFailed={billingFailed}
          entitledPaid={account?.entitlement?.plan === "paid"}
          /* Any read saying complimentary makes it Plus with nothing to buy
             or manage, whatever billing's `enabled` says. */
          complimentary={complimentaryRead || account?.entitlement?.complimentary === true}
          limits={limits}
          ownKeyTokens={ownKeyTokens}
        />

        <div className="acct-side">
          <IndexLinks hasKey={limits.hasKey} connectedApps={connectedApps}>
            {/* Drawn while `/api/me` is still loading too (it is closed and
                fetches nothing until opened), so it does not arrive late. */}
            {(account || loading) && (
              <ApiKeyManager
                key={userId}
                enabled={account ? account.accounts_enabled && account.workspace !== null : null}
              />
            )}
          </IndexLinks>

          {/* Last on the page, on purpose: the two controls that end something. */}
          <section className="acct-end" aria-labelledby="acct-end-title">
            <h2 id="acct-end-title" className="sr-only">
              Security and account removal
            </h2>
            <SignOutEverywhere runInProgress={runInProgress} />
            {account && (
              <DeleteAccountSection
                email={account.email ?? email}
                enabled={account.accounts_enabled}
                runInProgress={runInProgress}
                onDeleted={onDeleted}
              />
            )}
          </section>
        </div>
      </div>
    </>
  );
}

/* Who is signed in, under the title, and the way out at the right. */
function IdentityRow({ email, runInProgress }: { email: string | null; runInProgress: boolean }) {
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = () => {
    if (signingOut || runInProgress) return;
    setSigningOut(true);
    void signOut().finally(() => setSigningOut(false));
  };

  return (
    <>
      <p className="acct-email">
        <span className="sr-only">Signed in as </span>
        {email ?? "your account"}
      </p>
      <button
        type="button"
        className="btn btn-secondary btn-pill acct-signout"
        onClick={handleSignOut}
        aria-disabled={signingOut || runInProgress || undefined}
      >
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
      {runInProgress && <p className="pending-note acct-guard">{RUN_GUARD}</p>}
    </>
  );
}

/* ----------------------------------------------------------------- plan card */

/* The green card: the plan, the runs left, when they reset, the video length
   that applies, and the one thing to do about the plan (upgrade, or manage
   the subscription). Drawn for every signed-in account, with billing or
   without (a free account on a server that sells nothing still has a plan
   and a count).

   Four reads feed it (session, run count, limits, plan) and none of them may
   move the page: every line is there from the start and holds a placeholder
   until its read has answered.

   The reset is the server's `resets_at` (UTC midnight) in the reader's own
   time zone, so it says "7:00 PM" in New York and "5:30 AM" in Mumbai. It
   never says "midnight" or "tomorrow": neither is true for most readers. */
function PlanCard({
  freeRuns,
  freeRunsPending,
  billing,
  billingPending,
  billingFailed,
  entitledPaid,
  complimentary,
  limits,
  ownKeyTokens,
}: {
  freeRuns: FreeRunsBanner | null;
  freeRunsPending: boolean;
  billing: BillingDetails | null;
  billingPending: boolean;
  billingFailed: boolean;
  /** The session's own entitlement (`/api/me`) says the plan is paid. */
  entitledPaid: boolean;
  /** Complimentary Plus: paid, nothing to pay. */
  complimentary: boolean;
  limits: MediaLimitsState;
  /** What this browser's own-key runs used, shown in place of the runs left. */
  ownKeyTokens: OwnKeyTokens | null;
}) {
  const actions = useBillingActions();
  const paid = complimentary || billing?.plan === "paid" || freeRuns?.plan === "paid" || entitledPaid;
  /* Either read can name the plan; with both settled and silent (billing
     off, or a saved key so no count is read) the account is a free one.
     A failed plan read with no count is not silence: the plan is not known,
     and a paid account must not be told it is a free one. */
  const planKnown = paid || freeRuns !== null || billing !== null || (!freeRunsPending && !billingPending);
  const planFailed = planKnown && billingFailed && freeRuns === null && billing === null && !paid;

  /* The run count's own read first; the plan's count stands in when that
     one failed. The plan read carries no reset instant. */
  const usage = freeRuns
    ? {
        remaining: freeRuns.remaining,
        limit: freeRuns.limit,
        monthly: freeRuns.period === "month",
        resetsAt: freeRuns.resetsAt,
        device: freeRuns.scope === "device",
      }
    : billing
      ? {
          remaining: Math.max(0, billing.runs.limit - billing.runs.used),
          limit: billing.runs.limit,
          monthly: billing.runs.period === "month",
          resetsAt: "",
          device: false,
        }
      : null;
  const ownKey = limits.hasKey;
  const waiting = !ownKey && usage === null && (freeRunsPending || billingPending);

  const resetWhen = usage
    ? usage.monthly
      ? usage.resetsAt && !Number.isNaN(Date.parse(usage.resetsAt))
        ? formatDay(usage.resetsAt)
        : null
      : formatClockTime(usage.resetsAt)
    : null;
  const resetLine = ownKey
    ? "No daily limit with your Gemini key"
    : resetWhen
      ? `${usage?.device ? "This browser · " : ""}Resets ${usage?.monthly ? "on" : "at"} ${resetWhen}`
      : "Reset time unavailable";

  /* The length follows the plan, so it waits for the plan as well as for
     the limits: a paid account must not read "3 minutes" for a moment. Paid
     without the paid tier's length (a failed read fell back to the free
     tier) says so rather than quote the free length. */
  const onPaidTier =
    paid &&
    limits.extended &&
    limits.paidMinutes !== null &&
    limits.limits.maxDurationSeconds >= limits.paidMinutes * 60;
  const length = `Videos up to ${durationLabel(limits.limits.maxDurationSeconds)}`;
  const lengthLine =
    !limits.settled || !planKnown
      ? null
      : onPaidTier
        ? `${length}, no Gemini key needed`
        : paid || planFailed
          ? "Video length unavailable"
          : limits.extended
            ? `${length} with your own Gemini key`
            : limits.byokMinutes
              ? `${length}, or ${limits.byokMinutes} with your own Gemini key`
              : length;

  const subscription = paid && !complimentary && billing?.plan === "paid" && !billingFailed ? billing : null;
  const paymentFailed = subscription?.status === "past_due" || subscription?.status === "unpaid";

  /* The offer, or the space held for it. */
  const offerSpace = !paid && (billing !== null || billingPending || billingFailed);

  return (
    <section
      className="acct-plan"
      aria-label="Plan and usage"
      data-offer={offerSpace || undefined}
      /* Nothing under the usage: the token counts have room to be large. */
      data-roomy={(ownKey && !paid && !offerSpace) || undefined}
    >
      <div className="acct-plan-head">
        <h2 className="acct-plan-name">
          {planFailed ? "Plan unavailable" : planKnown ? paid ? "Plus" : "Free account" : <PlaceholderLine />}
        </h2>
        {subscription && (
          <button
            type="button"
            className="btn btn-pill acct-plan-btn"
            data-quiet={!paymentFailed || undefined}
            onClick={() => void actions.run("portal")}
            aria-disabled={actions.busy !== null || undefined}
          >
            {actions.busy === "portal" ? "Opening…" : "Manage billing"}
          </button>
        )}
      </div>
      <p className="acct-plan-sub" data-pending={!planKnown || undefined}>
        {!planKnown ? (
          <PlaceholderLine />
        ) : complimentary ? (
          "Complimentary. Nothing to pay."
        ) : subscription ? (
          subscriptionLine(subscription)
        ) : paid ? null : (
          (lengthLine ?? <PlaceholderLine />)
        )}
      </p>
      {paymentFailed && (
        <p className="acct-plan-warning">Payment failed. Update your card in Manage billing.</p>
      )}

      <div className="acct-plan-usage" aria-busy={waiting || undefined}>
        {ownKey ? (
          <OwnKeyUsage tokens={ownKeyTokens} />
        ) : !usage && !waiting ? (
          <p className="acct-plan-count acct-plan-count--words">Runs unavailable</p>
        ) : (
          <>
            <p className="acct-plan-count">
              {usage ? (
                <>
                  <span className="acct-plan-number">{usage.remaining}</span>{" "}
                  <span className="acct-plan-of">
                    of {usage.limit} runs <br />
                    left {usage.monthly ? "this month" : "today"}
                  </span>
                </>
              ) : (
                <>
                  <span className="sr-only">Loading runs</span>
                  <PlaceholderLine />
                </>
              )}
            </p>
            <span className="acct-plan-bar" aria-hidden="true">
              <span style={{ width: usage ? `${usageShare(usage.remaining, usage.limit)}%` : 0 }} />
            </span>
          </>
        )}
        <p className="acct-plan-reset">{waiting ? <PlaceholderLine /> : resetLine}</p>
      </div>

      {paid && (
        <div className="acct-plan-more">
          <p>{lengthLine ?? <PlaceholderLine />}</p>
          {subscription && <ExtraRunsLine billing={subscription} />}
        </div>
      )}

      {complimentary || subscription ? null : billing && !billingFailed && !paid ? (
        <PlusOffer billing={billing} limits={limits} actions={actions} />
      ) : billingPending || billingFailed ? (
        /* The space the offer (or a subscription's lines) will take, laid
           out unseen. Until a read has named the plan both are in the markup
           and the pre-paint `data-plan-paid` stamp (the last plan read here)
           picks one in CSS. */
        <div className="acct-plan-hold" data-plan-unnamed={!planKnown || undefined}>
          <div className="acct-ghost" aria-hidden="true" inert>
            {!paid && (
              <div className="acct-ghost-plan" data-plan="free">
                <PlusOffer
                  billing={billing ?? GHOST_FREE_BILLING}
                  /* Unseen: any length gives the line its size. */
                  limits={{ ...limits, paidMinutes: limits.paidMinutes ?? 10 }}
                  actions={actions}
                />
              </div>
            )}
            {paid ? (
              <ExtraRunsLine billing={GHOST_PAID_BILLING} />
            ) : planKnown ? null : (
              <div className="acct-ghost-plan acct-plan-more" data-plan="paid">
                <p>Videos up to {limits.paidMinutes ?? 10} minutes, no Gemini key needed</p>
                <div className="acct-ghost-extra">
                  <ExtraRunsLine billing={GHOST_PAID_BILLING} />
                </div>
              </div>
            )}
          </div>
          <p role="status" className={billingFailed ? "acct-plan-hold-note" : "sr-only"}>
            {billingFailed ? "Billing unavailable." : "Loading billing"}
          </p>
        </div>
      ) : null}

      {actions.error && (
        <p role="alert" className="acct-plan-warning">
          {actions.error}
        </p>
      )}
      <p role="status" className="acct-plan-status">
        {actions.handedOff && "Opened in your browser. Come back here when you’re done."}
      </p>
    </section>
  );
}

/* With an own key there is no count of runs left, so the card shows what the
   key used (owner, 2026-12-27): the last 7 days of this browser's own-key
   runs that History still keeps, as tokens in and out, never a cost. Both
   states are the same height, so nothing moves when the total is read. */
function OwnKeyUsage({ tokens }: { tokens: OwnKeyTokens | null }) {
  return (
    <>
      <div className="acct-plan-tokens">
        {tokens ? (
          <>
            {/* The word once, over both numbers (owner, 2026-12-27). Read
                aloud, each number keeps it. */}
            <p className="acct-tokens-label" aria-hidden="true">
              Tokens
            </p>
            <div className="acct-tokens-counts">
              <p>
                <span className="acct-plan-number">{formatTokens(tokens.input)}</span>{" "}
                <span className="acct-plan-of">
                  <ArrowDown aria-hidden="true" />
                  <span className="sr-only">tokens </span>in
                </span>
              </p>
              <p>
                <span className="acct-plan-number">{formatTokens(tokens.output)}</span>{" "}
                <span className="acct-plan-of">
                  <ArrowUp aria-hidden="true" />
                  <span className="sr-only">tokens </span>out
                </span>
              </p>
            </div>
          </>
        ) : (
          <p className="acct-plan-count--words">On your own Gemini key</p>
        )}
      </div>
      <p className="acct-plan-window">
        {tokens ? `Last ${OWN_KEY_TOKEN_DAYS} days in this browser` : "Tokens show here after your next run"}
      </p>
    </>
  );
}

function usageShare(remaining: number, limit: number): number {
  return limit > 0 ? Math.min(100, Math.max(0, (remaining / limit) * 100)) : 0;
}

/* "$12 a month. Renews January 27, 2027." Only what `GET /api/billing`
   returned; an unknown price says how it is billed. */
function subscriptionLine(billing: BillingDetails): string {
  const price = billing.interval ? billing.prices[billing.interval] : null;
  const end = billing.currentPeriodEnd ? formatLongDay(billing.currentPeriodEnd) : null;
  return [
    billing.interval
      ? price
        ? `${formatPrice(price)} a ${billing.interval}.`
        : `Billed ${billing.interval === "year" ? "yearly" : "monthly"}.`
      : null,
    end ? `${billing.cancelAtPeriodEnd ? "Ends" : "Renews"} ${end}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
}

function PlaceholderLine() {
  return <span className="acct-placeholder" aria-hidden="true" />;
}

/* Stand-ins that size the space held while the plan is read (PlanCard).
   Never seen and never announced. */
const GHOST_FREE_BILLING: BillingDetails = {
  enabled: true,
  stripe: true,
  complimentary: false,
  plan: "free",
  status: null,
  interval: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  runs: { limit: ACCOUNT_FREE_RUNS_PER_DAY, used: 0, period: "day" },
  extraRuns: null,
  prices: { month: { amount: 1200, currency: "usd" }, year: null, extraRun: { amount: 15, currency: "usd" } },
};
const GHOST_PAID_BILLING: BillingDetails = {
  ...GHOST_FREE_BILLING,
  plan: "paid",
  status: "active",
  interval: "month",
  currentPeriodEnd: "2026-12-13T00:00:00Z",
  runs: { limit: PAID_RUNS_PER_DAY, used: 0, period: "day" },
  extraRuns: { used: 0, limit: PAID_EXTRA_RUNS_PER_MONTH, period: "month", resetsAt: null },
};

function extraRunTerms(included: number, extraRun: string | null): string {
  return extraRun
    ? `Past the ${included}, extra runs are ${extraRun} each, up to ${PAID_EXTRA_RUNS_PER_MONTH} a month.`
    : `Past the ${included}, extra runs are billed per run, up to ${PAID_EXTRA_RUNS_PER_MONTH} a month.`;
}

/* A subscription's extra runs: the server's own count and cap (no cap means
   the count alone, never an invented number), then what one costs. */
function ExtraRunsLine({ billing }: { billing: BillingDetails }) {
  const { extraRuns } = billing;
  const price = billing.prices.extraRun ? formatPrice(billing.prices.extraRun) : null;
  return (
    <>
      {extraRuns && (
        <p>
          {extraRuns.limit === null ? extraRuns.used : `${extraRuns.used} of ${extraRuns.limit}`} extra runs used
          this month
        </p>
      )}
      <p className="acct-plan-terms">{extraRunTerms(billing.runs.limit, price)}</p>
    </>
  );
}

/* A free account where the server sells the plan: what Plus adds, one
   action, the price beside it, and the extra-run terms under them.

   The numbers are the server's (`GET /api/limits`); a length it has not
   reported is not quoted. Never "unlimited": the extra runs are priced and
   capped, and both are stated. */
function PlusOffer({
  billing,
  limits,
  actions,
}: {
  billing: BillingDetails;
  limits: MediaLimitsState;
  actions: ReturnType<typeof useBillingActions>;
}) {
  const month = billing.prices.month ? formatPrice(billing.prices.month) : null;
  const year = billing.prices.year ? formatPrice(billing.prices.year) : null;
  const extraRun = billing.prices.extraRun ? formatPrice(billing.prices.extraRun) : null;
  const busy = actions.busy !== null;
  const primary: BillingAction = month ? "month" : "year";

  return (
    <div className="acct-plan-more">
      <p className="acct-plan-pitch">
        Plus: {limits.paidRunsPerDay} runs a day,{" "}
        {limits.paidMinutes !== null && <>videos up to {limits.paidMinutes} minutes with no Gemini key, </>}
        and every run saved, not just your last 50
      </p>
      {(month || year) && (
        <div className="acct-plan-actions">
          <button
            type="button"
            className="btn btn-pill acct-plan-btn"
            onClick={() => void actions.run(primary)}
            aria-disabled={busy || undefined}
          >
            {actions.busy === primary ? "Opening…" : "Upgrade to Plus"}
          </button>
          <span>{month ? `${month} a month` : `${year} a year`}</span>
          {month && year && (
            <button
              type="button"
              className="acct-link acct-yearly"
              onClick={() => void actions.run("year")}
              aria-disabled={busy || undefined}
            >
              {actions.busy === "year" ? "Opening…" : `Or pay ${year} a year`}
            </button>
          )}
        </div>
      )}
      <p className="acct-plan-terms">
        {extraRunTerms(limits.paidRunsPerDay, extraRun)} Billed through Stripe. Cancel anytime.
      </p>
    </div>
  );
}

/* Ends every session, this device's last. Asks first, in the same card
   Delete account opens (owner, 2026-12-27); nothing to type, since signing in
   again undoes it, and no red for the same reason. The copy says what it
   cannot do: tokens are checked by signature only, so another device stays in
   until its access token expires, and API keys are a separate credential. */
function SignOutEverywhere({ runInProgress }: { runInProgress: boolean }) {
  const { phase, error, run, reset } = useSignOutEverywhere();
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const helpId = useId();
  const errorId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const closedByCancel = useRef(false);
  const working = phase === "working";

  /* Focus lands on the question, not on the button that answers it, and the
     whole card comes into view: it opens at the bottom of the page. */
  useEffect(() => {
    if (open) {
      titleRef.current?.focus({ preventScroll: true });
      cardRef.current?.scrollIntoView({ block: "nearest" });
    } else if (closedByCancel.current) toggleRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  if (!open) {
    return (
      <div className="acct-end-item">
        <button
          ref={toggleRef}
          type="button"
          className="acct-link acct-end-control"
          aria-expanded={false}
          aria-describedby={helpId}
          onClick={() => setOpen(true)}
        >
          Sign out everywhere
        </button>
        <p id={helpId} className="key-help acct-end-help">
          Signs you out on every device. Others may stay signed in for up to an hour. API keys keep working
          until you revoke them.
        </p>
      </div>
    );
  }

  const cancel = () => {
    if (working) return;
    closedByCancel.current = true;
    setOpen(false);
    reset();
  };

  const confirm = () => {
    if (working || runInProgress) return;
    void run();
  };

  return (
    <section ref={cardRef} className="key-card acct-delete" aria-labelledby={titleId}>
      <h3 ref={titleRef} id={titleId} tabIndex={-1} className="acct-card-title acct-focus-title" aria-describedby={helpId}>
        Sign out everywhere?
      </h3>
      <p id={helpId} className="key-help">
        This signs you out here and on every other device, though the others can take up to an hour. API
        keys keep working until you revoke them.
      </p>
      {error && (
        <div ref={errorRef} id={errorId} role="alert" tabIndex={-1} className="error-inline acct-gap-sm">
          <p>{error}</p>
        </div>
      )}
      {runInProgress && <p className="pending-note acct-guard">{RUN_GUARD}</p>}
      <div className="key-actions">
        <button
          type="button"
          className="btn btn-primary btn-pill"
          onClick={confirm}
          aria-disabled={working || runInProgress || undefined}
          aria-describedby={error ? errorId : undefined}
        >
          {working ? "Signing out…" : "Sign out everywhere"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-pill key-remove"
          onClick={cancel}
          aria-disabled={working || undefined}
        >
          Cancel
        </button>
        <p role="status" className="key-status-slot">
          {working && <span className="key-status">Signing out on every device…</span>}
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ API keys */

type ApiKeysState = ReturnType<typeof useApiKeys>;

/* `enabled` is null while `/api/me` is still loading: the row is drawn
   anyway (collapsed, it asks for nothing), and opening it then says so. */
function ApiKeyManager({ enabled }: { enabled: boolean | null }) {
  /* The keys are fetched on the first opening only (`visited`), never on
     mount. The hook lives here, above the body, so the row can show a count
     once that fetch has answered and can flag a one-time secret that is
     still unseen when the row is collapsed. Collapsing keeps everything:
     the body stays mounted. */
  const [visited, setVisited] = useState(false);
  const [open, setOpen] = useState(false);
  const api = useApiKeys(enabled === true && visited);
  const active = api.keys?.filter((key) => key.active && !key.revoked_at).length ?? 0;
  const meta =
    api.justCreated && !open
      ? { text: "New key to copy", fresh: true }
      : api.keys && active > 0
        ? { text: active === 1 ? "1 key" : `${active} keys`, fresh: false }
        : null;

  return (
    <details
      className="acct-disclosure"
      onToggle={(event) => {
        const isOpen = event.currentTarget.open;
        setOpen(isOpen);
        if (isOpen) setVisited(true);
      }}
    >
      <summary className="acct-index-row">
        <h2 className="acct-index-name">API keys</h2>
        <span className="acct-index-meta" data-fresh={meta?.fresh || undefined}>
          {meta?.text ?? "For scripts and tools"}
          <ArrowRight aria-hidden="true" />
        </span>
      </summary>
      {visited &&
        (enabled === null ? (
          <div className="acct-details-body">
            <p role="status" className="pending-note acct-help-flush">
              Loading your account…
            </p>
          </div>
        ) : (
          <ApiKeysSection enabled={enabled} api={api} />
        ))}
    </details>
  );
}

/* The index: large names, a few words each, one tap to go. The states
   without an account (deleted, held, sign-in unavailable) show the two links
   alone; signed in, the API keys row (`children`) sits between them. */
function IndexLinks({
  hasKey,
  connectedApps = [],
  children,
}: {
  hasKey: boolean;
  /** Apps this account has allowed; empty also when that isn't known. */
  connectedApps?: ConnectedApp[];
  children?: ReactNode;
}) {
  return (
    <div className="acct-index">
      <Link
        href={mainTabHref("api-key")}
        prefetch={false}
        className="acct-index-row"
        onClick={(event) => {
          if (!isPlainLeftClick(event)) return;
          event.preventDefault();
          goToMainTab("api-key", { push: true });
        }}
      >
        <h2 className="acct-index-name">Gemini key</h2>
        <span className="acct-index-meta">
          {hasKey ? "Saved in this browser" : "Optional"}
          <ArrowRight aria-hidden="true" />
        </span>
      </Link>
      {children}
      <RouteLink href="/mcp" className="acct-index-row">
        <h2 className="acct-index-name">Connect your AI app</h2>
        <span className="acct-index-meta">
          {connectedApps.length > 0 ? `${appNames(connectedApps)} connected` : "Claude and others"}
          <ArrowRight aria-hidden="true" />
        </span>
      </RouteLink>
    </div>
  );
}

function ApiKeysSection({ enabled, api }: { enabled: boolean; api: ApiKeysState }) {
  const { keys, loadError, actionError, busy, create, revoke, reload, justCreated, dismissSecret } = api;
  const [name, setName] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const nameId = useId();
  const helpId = useId();

  if (!enabled) {
    return (
      <div className="acct-details-body">
        <p className="key-help acct-help-flush">
          This server does not keep accounts, so it cannot issue VideoLens API keys.
        </p>
      </div>
    );
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void create(name).then((made) => {
      if (made) setName("");
    });
  };

  const active = keys?.filter((key) => key.active && !key.revoked_at) ?? [];
  const revoked = keys?.filter((key) => !key.active || key.revoked_at) ?? [];

  return (
    <section className="acct-details-body" aria-label="Manage VideoLens API keys">
      <p className="key-help acct-help-top">
        A VideoLens API key lets a script or an agent call the VideoLens API as you. Send it in an{" "}
        <code className="acct-inline-code">X-Api-Key</code> header. Keep it secret.
      </p>

      {justCreated && (
        <SecretReveal secret={justCreated.secret} name={justCreated.name} onDismiss={dismissSecret} />
      )}

      <form className="acct-create" onSubmit={submit} noValidate>
        <label htmlFor={nameId} className="key-label">
          New key name
        </label>
        <div className="key-row">
          <input
            id={nameId}
            className="field acct-field"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Claude Code"
            maxLength={80}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={helpId}
          />
          <button type="submit" className="btn btn-primary btn-pill acct-create-btn" aria-disabled={busy !== null || undefined}>
            {busy === "create" ? "Creating…" : "Create key"}
          </button>
        </div>
        <p id={helpId} className="key-help">
          The name is only for you. Up to 10 active keys.
        </p>
      </form>

      {actionError && (
        <p role="alert" className="error-note acct-gap-sm">
          {actionError.message}
        </p>
      )}

      {loadError ? (
        <div role="alert" className="error-inline acct-gap-sm">
          <p>{loadError.message}</p>
          <button type="button" className="btn btn-secondary" onClick={reload}>
            Try again
          </button>
        </div>
      ) : keys === null ? (
        <p role="status" className="pending-note acct-gap-sm">
          Loading keys…
        </p>
      ) : keys.length === 0 ? (
        <p className="pending-note acct-empty">No VideoLens API keys yet. Create one above to get started.</p>
      ) : (
        <ul className="acct-key-list" aria-label="Your VideoLens API keys">
          {[...active, ...revoked].map((apiKey) => (
            <KeyRow
              key={apiKey.key_id}
              apiKey={apiKey}
              confirming={confirming === apiKey.key_id}
              revoking={busy === apiKey.key_id}
              onAsk={() => setConfirming(apiKey.key_id)}
              onCancel={() => setConfirming(null)}
              onConfirm={() =>
                void revoke(apiKey.key_id).then((done) => {
                  if (done) setConfirming(null);
                })
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function SecretReveal({ secret, name, onDismiss }: { secret: string; name: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const valueRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!copied) return;
    const handle = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(handle);
  }, [copied]);

  const copy = () => {
    const done = () => {
      setCopyFailed(false);
      setCopied(true);
    };
    const fail = () => {
      /* No clipboard here (an insecure origin, a refusing WebView): select
         the text so a long-press or Ctrl+C still gets it. */
      setCopyFailed(true);
      const node = valueRef.current;
      const selection = window.getSelection();
      if (node && selection) {
        const range = document.createRange();
        range.selectNodeContents(node);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(secret).then(done, fail);
    else fail();
  };

  return (
    /* Only the sentence is announced (2026-11-20). The whole card used to be
       the live region, so a screen reader read the secret aloud the moment
       it appeared; the value is there to read or copy on purpose. */
    <div className="acct-secret">
      <p className="acct-secret-lede" role="status">
        <strong className="acct-strong">{name}</strong> is ready. Copy it now: this is the only time it is
        shown. The server keeps only a fingerprint of it.
      </p>
      <code ref={valueRef} className="acct-secret-value">
        {secret}
      </code>
      {copyFailed && <p className="pending-note">Copying is blocked here. The key is selected; copy it by hand.</p>}
      <div className="key-actions acct-secret-actions">
        <button
          type="button"
          className="btn btn-secondary btn-pill"
          onClick={copy}
          data-state={copied ? "copied" : undefined}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? "Copied" : "Copy key"}
        </button>
        <button type="button" className="btn btn-secondary btn-pill key-remove" onClick={onDismiss}>
          Done
        </button>
      </div>
    </div>
  );
}

function KeyRow({
  apiKey,
  confirming,
  revoking,
  onAsk,
  onCancel,
  onConfirm,
}: {
  apiKey: ApiKeySummary;
  confirming: boolean;
  revoking: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const revoked = !apiKey.active || apiKey.revoked_at !== null;
  return (
    <li className="acct-key" data-revoked={revoked ? "true" : undefined}>
      <div className="acct-key-text">
        <span className="acct-key-name">{apiKey.name}</span>
        <span className="acct-key-meta">
          <code className="acct-inline-code">{apiKey.prefix}…</code>
          <span> · Created {formatDay(apiKey.created_at)}</span>
          {apiKey.last_used_at && <span> · Last used {formatDay(apiKey.last_used_at)}</span>}
        </span>
      </div>
      {revoked ? (
        <span className="chip acct-chip">Revoked</span>
      ) : confirming ? (
        <div className="acct-confirm" role="group" aria-label={`Revoke ${apiKey.name}?`}>
          <span className="acct-confirm-q">Revoke? Anything using it stops working.</span>
          <button type="button" className="btn btn-pill acct-danger" onClick={onConfirm} aria-disabled={revoking || undefined}>
            {revoking ? "Revoking…" : "Revoke"}
          </button>
          <button type="button" className="btn btn-secondary btn-pill key-remove" onClick={onCancel}>
            Keep
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-secondary btn-pill key-remove acct-revoke" onClick={onAsk}>
          Revoke
        </button>
      )}
    </li>
  );
}

/* ------------------------------------------------------------ delete account */

const RUN_GUARD_DELETE =
  "A run is in progress on Analyze. Wait until it finishes: deleting your account now would stop this screen following it.";

function DeleteAccountSection({
  email,
  enabled,
  runInProgress,
  onDeleted,
}: {
  email: string | null;
  enabled: boolean;
  runInProgress: boolean;
  onDeleted: (signedOut: Promise<void>, purgeAt: string | null) => void;
}) {
  const { state, remove, reset } = useAccountDeletion(onDeleted);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const regionId = useId();
  const confirmId = useId();
  const confirmHelpId = useId();
  const closedHelpId = useId();
  const errorId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const closedByCancel = useRef(false);

  /* The phrase to type is the account's email; with no email on record
     (not expected from an emailed-code sign-in) the word "delete" stands in. */
  const phrase = email ?? "delete";
  const matches = typed.trim().toLowerCase() === phrase.trim().toLowerCase();
  const deleting = state.phase === "deleting";
  const failed = state.phase === "failed" ? state : null;

  /* Focus follows the step: into the field on opening, back to the control
     that opened it on cancel, onto the message when the server refuses. */
  useEffect(() => {
    if (open) confirmRef.current?.focus();
    else if (closedByCancel.current) toggleRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (failed) errorRef.current?.focus();
  }, [failed]);

  if (!enabled) {
    return (
      <p className="key-help acct-end-item">
        This server does not keep accounts, so it cannot delete one. Ask us if you want your sign-in
        removed.
      </p>
    );
  }

  const cancel = () => {
    if (deleting) return;
    closedByCancel.current = true;
    setOpen(false);
    setTyped("");
    reset();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!matches || deleting || runInProgress) return;
    void remove();
  };

  /* Closed, a text link and what it does: the page's last item. Open, the
     confirmation card takes its place. */
  if (!open) {
    return (
      <div className="acct-end-item">
        <button
          ref={toggleRef}
          type="button"
          className="acct-link acct-end-control"
          aria-expanded={false}
          aria-describedby={closedHelpId}
          onClick={() => setOpen(true)}
        >
          Delete account
        </button>
        <p id={closedHelpId} className="key-help acct-end-help">
          Signs you out now and deletes your account after 30 days. Sign in before then to get it back.
        </p>
      </div>
    );
  }

  return (
    <section className="key-card acct-delete" aria-labelledby="acct-del-title">
      <h3 id="acct-del-title" className="acct-card-title">
        Delete account
      </h3>
      <p className="key-help">
        Your account stops working now and is kept for 30 days, in case you change your mind. After
        that it is removed for good. Its runs also leave this browser’s History.
      </p>

      <form
        id={regionId}
        className="acct-delete-body"
        onSubmit={submit}
        noValidate
        aria-label="Confirm account deletion"
      >
        <div className="acct-delete-lists">
          <div>
            <h4 className="acct-delete-head">Stops now, removed after 30 days</h4>
            <ul className="acct-delete-list">
              <li>Your account and its workspace</li>
              <li>Every run saved to your account</li>
              <li>Every API key, so anything still using one stops working</li>
              <li>Your Plus plan, if you have one: the subscription is cancelled now</li>
            </ul>
            <p className="key-help acct-delete-note">
              To restore it, sign in again with the same email within 30 days. It comes back on the
              free plan, with its saved runs. Until then that email cannot start a new account.
            </p>
          </div>
          <div>
            <h4 className="acct-delete-head">Kept, in this browser</h4>
            <ul className="acct-delete-list">
              <li>Runs you made signed out, in History</li>
              <li>Your own Gemini key</li>
            </ul>
            <p className="key-help acct-delete-note">
              Deleting your account signs this browser out and removes your account’s runs from its History. Runs made signed out and your Gemini key stay.
              You can remove them under History and Gemini key.
            </p>
          </div>
        </div>

        <label htmlFor={confirmId} className="key-label acct-delete-label">
          {email ? "Type your email to confirm" : "Type delete to confirm"}
        </label>
        <p id={confirmHelpId} className="key-help acct-help-top">
          It is <strong className="acct-strong">{phrase}</strong>. Capitals do not matter.
        </p>
        <input
          ref={confirmRef}
          id={confirmId}
          type={email ? "email" : "text"}
          inputMode={email ? "email" : "text"}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="field acct-field"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          aria-describedby={failed ? `${errorId} ${confirmHelpId}` : confirmHelpId}
        />

        {failed && (
          <div ref={errorRef} id={errorId} role="alert" tabIndex={-1} className="error-inline acct-gap-sm">
            <p>{failed.message}</p>
          </div>
        )}
        {runInProgress && <p className="pending-note acct-guard">{RUN_GUARD_DELETE}</p>}

        <div className="key-actions">
          <button
            type="submit"
            className="btn btn-pill acct-danger"
            aria-disabled={!matches || deleting || runInProgress || undefined}
          >
            {deleting ? "Deleting…" : "Delete my account"}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-pill key-remove"
            onClick={cancel}
            aria-disabled={deleting || undefined}
          >
            Cancel
          </button>
          <p role="status" className="key-status-slot">
            {deleting && <span className="key-status">Deleting your account…</span>}
          </p>
        </div>
      </form>
    </section>
  );
}

function DeletedCard({
  signingOut,
  purgeAt,
  onBack,
}: {
  signingOut: boolean;
  /** The day the 30-day hold ends; null from an older server that removed
   *  the account at once. */
  purgeAt: string | null;
  onBack: () => void;
}) {
  const until = purgeAt && !Number.isNaN(new Date(purgeAt).getTime()) ? formatLongDay(purgeAt) : null;
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  return (
    <section className="key-card" aria-labelledby="acct-gone-title">
      <h2 id="acct-gone-title" ref={titleRef} tabIndex={-1} className="acct-card-title acct-focus-title">
        Your account was deleted
      </h2>
      {until ? (
        <p className="key-help">
          It stopped working now, your API keys with it, and you are signed out on this device. Sign in
          again with the same email before {until} to restore it. After that it is removed for good. Your
          own Gemini key and the runs you made signed out are still here in this browser.
        </p>
      ) : (
        <p className="key-help">
          Your API keys no longer work and you are signed out on this device. Your own Gemini key and the
          runs you made signed out are still here in this browser.
        </p>
      )}
      <div className="key-actions">
        <button
          type="button"
          className="btn btn-secondary btn-pill key-remove"
          onClick={() => {
            if (!signingOut) onBack();
          }}
          aria-disabled={signingOut || undefined}
        >
          Back to sign in
        </button>
      </div>
      <p role="status" className="key-status-slot">
        {signingOut ? "Finishing sign-out on this device…" : ""}
      </p>
    </section>
  );
}

/* ------------------------------------------------------------ deletion hold */

/* Signed in to an account that was deleted less than 30 days ago (410
   `account_pending_deletion`, 2026-11-14). The one thing to decide is
   whether to bring it back, so that is the page's one filled action; Sign
   out is the way to leave it be (and use the app without an account, which
   keeps working). `closed`: the 30 days have passed (410
   `restore_window_closed`), so only Sign out is left. */
function HeldAccount({
  email,
  purgeAt,
  state,
  runInProgress,
  onRestore,
}: {
  email: string | null;
  purgeAt: string | null;
  state: ReturnType<typeof useAccountRestore>["state"];
  runInProgress: boolean;
  onRestore: () => void;
}) {
  const [signingOut, setSigningOut] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const until = purgeAt && !Number.isNaN(new Date(purgeAt).getTime()) ? formatLongDay(purgeAt) : null;
  const restoring = state.phase === "restoring";
  const closed = state.phase === "closed";

  useEffect(() => {
    if (closed) titleRef.current?.focus();
  }, [closed]);

  const leave = () => {
    if (signingOut || restoring || runInProgress) return;
    setSigningOut(true);
    /* 2026-11-21: a plain sign-out only hides the account's runs here. Past
       the restore window nobody can sign in to see them again, so this
       sign-out removes them, as deleting from this browser does. */
    void (closed ? signOutAndForgetRuns() : signOut()).finally(() => setSigningOut(false));
  };

  const heldText = (
    <>
      <p className="key-help">
        {email ? (
          <>
            <strong className="acct-strong">{email}</strong> was deleted.{" "}
          </>
        ) : (
          "This account was deleted. "
        )}
        {until
          ? `It is kept until ${until}, then removed for good, with every run saved to it.`
          : "It is kept for 30 days after it was deleted, then removed for good, with every run saved to it."}
      </p>
      <p className="key-help acct-held-more">
        Restore it to keep using it. It comes back on the free plan, with its saved runs.
      </p>
    </>
  );

  const content = (
    <>
      <h2 id="acct-held-title" ref={titleRef} tabIndex={-1} className="acct-card-title acct-focus-title">
        {closed ? "This account can no longer be restored" : "This account is scheduled for deletion"}
      </h2>
      {closed ? (
        <p className="key-help">
          The 30 days to restore it have passed, so it is being removed for good. Sign out to keep using
          VideoLens without an account. Signing out also removes its runs from this browser’s History.
          Once it is gone, signing in with the same email starts a new one.
        </p>
      ) : (
        heldText
      )}
      {state.phase === "failed" && (
        <div role="alert" className="error-inline acct-gap-sm">
          <p>{state.message}</p>
        </div>
      )}
      {runInProgress && <p className="pending-note acct-guard">{RUN_GUARD}</p>}
      <div className="key-actions">
        {!closed && (
          <button
            type="button"
            className="btn btn-primary btn-pill"
            onClick={() => {
              if (!restoring && !signingOut) onRestore();
            }}
            aria-disabled={restoring || signingOut || undefined}
          >
            {restoring ? "Restoring…" : "Restore account"}
          </button>
        )}
        <button
          type="button"
          className={closed ? "btn btn-primary btn-pill" : "btn btn-secondary btn-pill key-remove"}
          onClick={leave}
          aria-disabled={signingOut || restoring || runInProgress || undefined}
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
        <p role="status" className="key-status-slot">
          {restoring ? <span className="key-status">Restoring your account…</span> : null}
        </p>
      </div>
    </>
  );

  return (
    <section className="key-card acct-held" aria-labelledby="acct-held-title">
      {closed ? (
        /* Closed (2026-11-14): the card keeps the height it had while the
           restore was under way. The held words (and the "Restoring" line)
           stay laid out underneath, unseen and inert, in the same grid cell,
           so the shorter closed text does not pull up what follows when the
           restore answer lands. */
        <div className="acct-held-layers">
          <div className="acct-held-layer">{content}</div>
          <div className="acct-held-layer acct-ghost" aria-hidden="true" inert>
            <h2 className="acct-card-title">This account is scheduled for deletion</h2>
            {heldText}
            <div className="key-actions">
              <button type="button" className="btn btn-primary btn-pill" tabIndex={-1}>
                Restore account
              </button>
              <button type="button" className="btn btn-secondary btn-pill key-remove" tabIndex={-1}>
                Sign out
              </button>
              {/* As it was when the answer came: the restore was under way. */}
              <p className="key-status-slot">
                <span className="key-status">Restoring your account…</span>
              </p>
            </div>
          </div>
        </div>
      ) : (
        content
      )}
    </section>
  );
}
