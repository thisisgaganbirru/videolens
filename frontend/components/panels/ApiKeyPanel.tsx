"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowUpRight, CircleAlert, Eye, EyeOff } from "lucide-react";
import { useGeminiApiKey } from "@/application/useGeminiApiKey";
import { isNoticeable } from "@/application/useCapabilities";
import { CapabilityCallout } from "@/components/CapabilityNotice";
import AppBackLink from "@/components/AppBackLink";
import RouteLink from "@/components/RouteLink";
import { formatTokens } from "@/components/format";
import { isPlainLeftClick } from "@/components/navClick";
import { goToMainTab, mainTabHref, type MainTab } from "@/application/useMainTab";
import { OWN_KEY_TOKEN_DAYS, type OwnKeyTokens } from "@/application/useOwnKeyTokens";
import type { Capability } from "@/domain/entities";

/* Hallmark · theme: editorial · page: Gemini key
 * states: no key · empty save · not saved · saved · rename · replace ·
 *         remove (asks first) · removed · refused by Google · budget notice
 *
 * One row per question, hairlines between, like Releases (owner, 2026-12-27,
 * design H; it replaced the form card beside a tinted guide). The first row is
 * the key: the form to add one, or the saved key with Rename, Replace and
 * Remove, each of which opens in place. One key at a time, on purpose.
 *
 * The page never claims a saved key works. Nothing checks it until a run uses
 * it; when Google refuses it there, the store remembers and this page says so.
 *
 * `budgetCapability` is the deployment's `daily_budget` row, passed down from
 * `HomeScreen` (one /api/capabilities fetch per app load). It is surfaced here
 * and nowhere else because this page is the *answer* to it: an exhausted
 * shared budget does not stop a bring-your-own-key run. It renders the
 * backend's own sentence with no lead, as everywhere else. */

const AI_STUDIO_URL = "https://aistudio.google.com/apikey";
const DEFAULT_NAME = "My key";
const NAME_MAX = 40;
const NOT_SAVED = "This browser didn’t save it. Allow site data for VideoLens, then try again.";

/* 2026-11-20: a `type="password"` field makes browsers and password managers
   offer to save the key as a site password. Where the engine can mask a text
   field (`-webkit-text-security`: Chromium, WebKit, the Android WebView) the
   hidden key is a masked text field instead, which none of them treat as a
   password. Elsewhere it stays a password field, still masked, with the
   managers' own opt-out attributes. Read after hydration (false on the
   server), so the prerendered field is the password field. */
const noSubscribe = () => () => {};
const canMaskText = () => {
  try {
    return typeof CSS !== "undefined" && CSS.supports("-webkit-text-security", "disc");
  } catch {
    return false;
  }
};
const serverCannotMask = () => false;

/* 1Password, LastPass, Bitwarden, Dashlane: not a login field. */
const NOT_A_LOGIN = {
  autoComplete: "off",
  "data-1p-ignore": "",
  "data-lpignore": "true",
  "data-bwignore": "",
  "data-form-type": "other",
} as const;

function openTab(tab: MainTab) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    goToMainTab(tab);
  };
}

type Mode = "view" | "rename" | "replace" | "remove";
type Notice = "saved" | "replaced" | "removed";

export default function ApiKeyPanel({
  budgetCapability,
  signInForMinutes = null,
  signInPending = false,
  signInStandInMinutes = 10,
  ownKeyTokens = null,
}: {
  budgetCapability?: Capability | null;
  /** Minutes a signed-in person on their own key may send, offered only
   *  where sign-in works and nobody is signed in, and only when the server
   *  reports a larger tier (HomeScreen decides). Null hides the line. */
  signInForMinutes?: number | null;
  /** Whether the sign-in line applies is not known yet (session, the
   *  capabilities report or `/api/limits` still on its way). Its space is
   *  then held so nothing below it drops when it lands. */
  signInPending?: boolean;
  /** Minutes the held line is sized with; never seen. */
  signInStandInMinutes?: number;
  /** Gemini tokens this browser's own-key runs used lately, read in
   *  HomeScreen. Null when there is nothing to show. */
  ownKeyTokens?: OwnKeyTokens | null;
}) {
  const { stored, name, refused, save, rename, remove } = useGeminiApiKey();
  /* What is open belongs to the key it was opened for: one saved or removed
     in another tab closes it. */
  const [open, setOpen] = useState<{ mode: Mode; key: string }>({ mode: "view", key: "" });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [renamed, setRenamed] = useState(false);
  const noticeRef = useRef<HTMLHeadingElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<"notice" | Mode | null>(null);

  const hasKey = stored !== "";
  const mode: Mode = hasKey && open.key === stored ? open.mode : "view";
  const shownName = name || DEFAULT_NAME;
  const shownNotice = notice && (notice === "removed") === !hasKey ? notice : null;

  /* The control that was just used is gone, so focus goes to what replaced
     it: the notice, or the button that opened a form now closed. */
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === "notice") noticeRef.current?.focus();
    else if (target) actionsRef.current?.querySelector<HTMLElement>(`[data-opens="${target}"]`)?.focus();
  });

  const openMode = (next: Mode) => {
    setNotice(null);
    setRenamed(false);
    setOpen({ mode: next, key: stored });
  };
  const close = () => {
    focusNext.current = mode;
    setOpen({ mode: "view", key: "" });
  };
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") close();
  };

  const saveKey = (key: string, newName?: string) => {
    const replacing = hasKey;
    if (!save(key, newName)) return false;
    focusNext.current = "notice";
    setOpen({ mode: "view", key: "" });
    setNotice(replacing ? "replaced" : "saved");
    return true;
  };
  const saveName = (next: string) => {
    if (!rename(next)) return false;
    close();
    setRenamed(true);
    return true;
  };
  const removeKey = () => {
    remove();
    focusNext.current = "notice";
    setNotice("removed");
  };

  const budgetNotice =
    budgetCapability && isNoticeable(budgetCapability.state) ? budgetCapability : null;

  let lede = "Optional. VideoLens works without one.";
  if (hasKey) lede = "Your runs use your own key.";
  if (hasKey && refused)
    lede = "Your last video didn’t run. Paste a new key, or remove this one to use your daily runs.";

  /* Same rule as the nav's Account tab: only where sign-in works and nobody
     is signed in. While that is not known yet the same words hold their
     place, unseen and not read. */
  let signIn: ReactNode = null;
  if (signInForMinutes) {
    signIn = (
      <span>
        Signed in, videos can be up to {signInForMinutes} minutes.{" "}
        <a className="text-link" href={mainTabHref("account")} onClick={openTab("account")}>
          Sign in
        </a>
      </span>
    );
  } else if (signInPending) {
    signIn = (
      <span className="byok-signin-ghost" aria-hidden="true" inert>
        Signed in, videos can be up to {signInStandInMinutes} minutes. Sign in
      </span>
    );
  }

  const changes = (
    <Row title="What changes">
      <p className="byok-text">
        {hasKey
          ? "Runs on this key don’t count toward your daily runs."
          : "Your runs stop counting toward the daily limit."}{" "}
        {signIn}
      </p>
    </Row>
  );
  const safety = (
    <Row title="Keep it safe">
      {/* Damage limit, not a promise: the key stays readable to anything
          running in this page. Google caps spending per project, not per
          key, and only where the project is the person's own. */}
      <p className="byok-text">
        Make one just for VideoLens, and set a monthly spend cap on its project in Google AI Studio.
      </p>
    </Row>
  );

  let keyRow: ReactNode;
  let needsSteps = !hasKey;
  let saveLabel = "Save key";
  if (!hasKey) {
    keyRow = <KeyForm key="new" withName submitLabel={saveLabel} onSave={saveKey} />;
  } else if (mode === "rename") {
    keyRow = <NameForm name={shownName} keyEnd={endOf(stored)} onSave={saveName} onCancel={close} onKeyDown={closeOnEscape} />;
  } else {
    const replacing = mode === "replace";
    const asksToReplace = replacing || (refused && mode === "view");
    needsSteps = asksToReplace;
    if (replacing) saveLabel = "Save new key";
    keyRow = (
      <>
        <div className="byok-key">
          <div className="byok-key-id">
            <span className="byok-key-name">{shownName}</span>
            <span className="byok-key-end">
              <span aria-hidden="true">••••••••{endOf(stored)}</span>
              {endOf(stored) && <span className="sr-only">Key ending in {endOf(stored)}</span>}
            </span>
            <span className="byok-pill" data-tone={refused ? "refused" : undefined}>
              {refused ? "Not accepted" : "Saved in this browser"}
            </span>
          </div>
          {mode === "view" && (
            <div className="byok-buttons" ref={actionsRef}>
              <button type="button" className="btn btn-secondary btn-pill byok-quiet" data-opens="rename" onClick={() => openMode("rename")}>
                Rename
              </button>
              {!refused && (
                <button type="button" className="btn btn-secondary btn-pill byok-quiet" data-opens="replace" onClick={() => openMode("replace")}>
                  Replace
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-pill byok-remove" data-opens="remove" onClick={() => openMode("remove")}>
                Remove
              </button>
            </div>
          )}
        </div>
        {/* Every own-key run still in this browser's History, so it can
            include an earlier key: hence "in this browser", not "on this key". */}
        {mode === "view" && ownKeyTokens && (
          <p className="byok-tokens">
            <span>
              {formatTokens(ownKeyTokens.input)} tokens in · {formatTokens(ownKeyTokens.output)} tokens out.
            </span>{" "}
            <span>Last {OWN_KEY_TOKEN_DAYS} days in this browser.</span>
          </p>
        )}
        {asksToReplace && (
          <div className="byok-under" onKeyDown={replacing ? closeOnEscape : undefined}>
            <KeyForm
              key={replacing ? "replace" : "refused"}
              label="New key"
              submitLabel={saveLabel}
              onSave={saveKey}
              onCancel={replacing ? close : undefined}
              focusOnOpen={replacing}
              problem={
                refused
                  ? "Gemini didn’t accept your API key. Check that it’s correct, or create a new one in Google AI Studio."
                  : undefined
              }
              note={replacing && !refused ? "The old key stays until you save the new one." : undefined}
            />
          </div>
        )}
        {mode === "remove" && (
          <RemoveQuestion name={shownName} onKeep={close} onRemove={removeKey} onKeyDown={closeOnEscape} />
        )}
      </>
    );
  }

  return (
    <div className="key-page byok-page">
      <AppBackLink everywhere />
      <header className="view-head">
        <h1 className="view-title">Gemini key</h1>
        <p className="view-lede">{lede}</p>
      </header>

      {budgetNotice && (
        <div className="cap-panel-note key-notice">
          <CapabilityCallout capability={budgetNotice} />
        </div>
      )}

      {/* Said by moving focus to its heading; the small "Name saved" line has
          its own live region because focus goes back to Rename there. */}
      {shownNotice === "removed" ? (
        <section className="byok-notice" aria-labelledby="byok-notice-title">
          <div>
            <h2 id="byok-notice-title" ref={noticeRef} tabIndex={-1} aria-describedby="byok-notice-text">
              Key removed
            </h2>
            <p id="byok-notice-text">
              It’s gone from this browser. To switch it off for good, delete it in Google AI Studio too.
            </p>
          </div>
          <StudioLink />
        </section>
      ) : shownNotice ? (
        <section className="byok-notice" data-tone="saved" aria-labelledby="byok-notice-title">
          <div>
            <h2 id="byok-notice-title" ref={noticeRef} tabIndex={-1} aria-describedby="byok-notice-text">
              {shownNotice === "replaced" ? "Your new key is saved" : "Your key is saved"}
            </h2>
            <p id="byok-notice-text">
              It’s in this browser only. Google checks it when you analyze your next video.
            </p>
          </div>
          <a className="btn btn-pill byok-notice-go" href={mainTabHref("analyze")} onClick={openTab("analyze")}>
            Analyze a video
          </a>
        </section>
      ) : null}
      <p role="status" className="sr-only">
        {renamed ? "Name saved" : ""}
      </p>

      <div className="byok-rows">
        <Row title="Your key" first>
          {keyRow}
        </Row>
        {needsSteps && (
          <Row title="Get one">
            <div className="byok-get">
              <ol className="byok-steps">
                <li>Open Google AI Studio and sign in with your Google account.</li>
                <li>Choose Get API key, then Create API key.</li>
                <li>Copy the key, paste it above and press {saveLabel}.</li>
              </ol>
              <StudioLink />
            </div>
          </Row>
        )}
        {hasKey
          ? !needsSteps && (
              <>
                {changes}
                {safety}
              </>
            )
          : shownNotice !== "removed" && (
              <>
                {safety}
                {changes}
              </>
            )}
      </div>
    </div>
  );
}

/** The last four characters, to tell two keys apart. None of a string too
 *  short to be a key. */
function endOf(key: string): string {
  return key.length >= 20 ? key.slice(-4) : "";
}

function Row({ title, first = false, children }: { title: string; first?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section className="byok-row" data-first={first || undefined} aria-labelledby={id}>
      <h2 id={id} className="byok-row-title">
        {title}
      </h2>
      <div className="byok-row-body">{children}</div>
    </section>
  );
}

function StudioLink() {
  return (
    <a href={AI_STUDIO_URL} target="_blank" rel="noopener noreferrer" className="byok-studio">
      Open Google AI Studio
      <ArrowUpRight aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function Problem({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="error-note byok-problem">
      <CircleAlert aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/* Paste a key and save it: the first one (with an optional name), a
   replacement, or the one after Google refused the last. */
function KeyForm({
  label = "Gemini key",
  withName = false,
  submitLabel,
  onSave,
  onCancel,
  focusOnOpen = false,
  problem,
  note,
}: {
  label?: string;
  withName?: boolean;
  submitLabel: string;
  /** False when the browser refused to store it. */
  onSave: (key: string, name?: string) => boolean;
  onCancel?: () => void;
  focusOnOpen?: boolean;
  /** What is wrong with the key already stored, shown until one is typed. */
  problem?: string;
  note?: string;
}) {
  const maskAsText = useSyncExternalStore(noSubscribe, canMaskText, serverCannotMask);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const nameId = useId();
  const helpId = useId();
  const errorId = useId();
  useFocusOnOpen(fieldRef, focusOnOpen);

  const shownError = error ?? (key ? null : (problem ?? null));

  /* Saving an empty field is a no-op, not a silent Remove: Remove is its own
     button. The button stays enabled, says what is missing, and puts the
     cursor where it is needed. */
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!key.trim()) setError("Paste your key first, then save it.");
    else if (onSave(key, withName ? name : undefined)) return;
    else setError(NOT_SAVED);
    fieldRef.current?.focus();
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className="byok-fields">
        {withName && (
          <div className="byok-name">
            <label htmlFor={nameId} className="key-label">
              Name <span className="byok-optional">(optional)</span>
            </label>
            <input
              id={nameId}
              type="text"
              value={name}
              maxLength={NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              placeholder={DEFAULT_NAME}
              {...NOT_A_LOGIN}
              className="field byok-input"
            />
          </div>
        )}
        <div className="byok-paste">
          <label htmlFor={fieldId} className="key-label">
            {label}
          </label>
          <div className="byok-paste-box">
            <input
              ref={fieldRef}
              id={fieldId}
              type={revealed || maskAsText ? "text" : "password"}
              data-masked={!revealed && maskAsText ? "" : undefined}
              value={key}
              onChange={(event) => {
                setError(null);
                setKey(event.target.value);
              }}
              placeholder="Paste your key"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              {...NOT_A_LOGIN}
              className="field key-field byok-input"
              aria-describedby={shownError ? `${errorId} ${helpId}` : helpId}
              aria-invalid={shownError ? true : undefined}
            />
            <button
              type="button"
              className="byok-reveal"
              aria-pressed={revealed}
              aria-controls={fieldId}
              aria-label={revealed ? "Hide key" : "Show key"}
              onClick={() => setRevealed((shown) => !shown)}
            >
              {revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div className="byok-submit">
          <button type="submit" className="btn btn-primary">
            {submitLabel}
          </button>
          {onCancel && (
            <button type="button" className="btn btn-secondary byok-quiet" onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      </div>
      {shownError && <Problem id={errorId}>{shownError}</Problem>}
      {note && <p className="byok-note">{note}</p>}
      {/* The transport and consent statement is the point of this page, not
          filler: it is what makes pasting a key here a reasonable thing to
          do. Owner-approved wording (2026-11-13); the key travels only with
          POST /api/runs (runsGateway, since 2026-11-01). Saving is the
          agreement: no checkbox, by the owner's choice. */}
      <p id={helpId} className="key-help">
        Your key is saved only on this device. VideoLens passes it to Google for your own runs
        and never stores it. You’re responsible for your key and any usage on your Google
        account. By saving a key you agree to the{" "}
        <RouteLink className="text-link" href="/terms">
          Terms
        </RouteLink>{" "}
        and{" "}
        <RouteLink className="text-link" href="/privacy">
          Privacy Policy
        </RouteLink>
        .
      </p>
    </form>
  );
}

function NameForm({
  name,
  keyEnd,
  onSave,
  onCancel,
  onKeyDown,
}: {
  name: string;
  keyEnd: string;
  onSave: (name: string) => boolean;
  onCancel: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}) {
  const [value, setValue] = useState(name);
  const [failed, setFailed] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const helpId = useId();
  const errorId = useId();
  useFocusOnOpen(fieldRef, true);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailed(!onSave(value));
  };

  return (
    <form onSubmit={handleSubmit} onKeyDown={onKeyDown} noValidate>
      <div className="byok-fields">
        <div className="byok-rename">
          <label htmlFor={fieldId} className="key-label">
            Name
          </label>
          <input
            ref={fieldRef}
            id={fieldId}
            type="text"
            value={value}
            maxLength={NAME_MAX}
            onChange={(event) => setValue(event.target.value)}
            placeholder={DEFAULT_NAME}
            {...NOT_A_LOGIN}
            className="field byok-input"
            aria-describedby={failed ? `${errorId} ${helpId}` : helpId}
          />
        </div>
        <div className="byok-submit">
          <button type="submit" className="btn btn-primary">
            Save name
          </button>
          <button type="button" className="btn btn-secondary byok-quiet" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
      {failed && <Problem id={errorId}>{NOT_SAVED}</Problem>}
      <p id={helpId} className="key-help">
        {keyEnd && `Key ending ${keyEnd}. `}The name is only for you and stays in this browser.
      </p>
    </form>
  );
}

function RemoveQuestion({
  name,
  onKeep,
  onRemove,
  onKeyDown,
}: {
  name: string;
  onKeep: () => void;
  onRemove: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}) {
  const keepRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();
  useFocusOnOpen(keepRef, true);
  return (
    <div className="byok-ask" role="group" aria-labelledby={titleId} aria-describedby={textId} onKeyDown={onKeyDown}>
      <div>
        <h3 id={titleId}>Remove “{name}” from this browser?</h3>
        <p id={textId}>
          You go back to your normal daily runs. At Google, the key keeps working until you delete it.
        </p>
      </div>
      <div className="byok-buttons">
        <button ref={keepRef} type="button" className="btn btn-secondary btn-pill byok-quiet" aria-describedby={`${titleId} ${textId}`} onClick={onKeep}>
          Keep it
        </button>
        <button type="button" className="btn btn-pill byok-remove-now" onClick={onRemove}>
          Remove key
        </button>
      </div>
    </div>
  );
}

function useFocusOnOpen(ref: RefObject<HTMLElement | null>, wanted: boolean) {
  useEffect(() => {
    if (wanted) ref.current?.focus();
  }, [ref, wanted]);
}
