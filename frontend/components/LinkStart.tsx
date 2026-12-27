"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { parseMediaLink } from "@/domain/mediaLink";

/* Hallmark · component: link field with one button · genre: editorial · theme: custom (app/tokens.css)
 * states: default · focus-visible · hint (empty) · error (the shared .field / .btn-primary / .error-note)
 *
 * The paste box on the public platform pages (2026-12-27) and, since the same
 * day, at the top of the home page's hero; a second one sits in the closing
 * block that ends those pages (ClosingBlock). It hands the link to Analyze the
 * way a share does (`/app?url=…`, docs/frontend/share-intake.md): the field
 * there is filled in, nothing starts, and the terms box and "Analyze link"
 * are the visitor's own next step.
 *
 * `parseMediaLink` runs here first because the share reader takes only full
 * http(s) links and would silently drop "tiktok.com/@a/video/1". Then the
 * browser submits the form: a full page load, so the address is in place when
 * the share reader looks at it, and it works before React has loaded.
 *
 * Ids come from `useId`, so two boxes on one page never share one. The
 * defaults are the platform pages' words; the home page passes its own.
 * `emptyHint`: an empty submit then shows a quiet hint in the next line's
 * place (no red, no alert), because pressing the button before pasting is
 * usually a question ("where do I get the link?"), not a mistake. */

const MESSAGES = {
  empty: "Paste a link first.",
  scheme: "Only web links (http or https) can be analyzed.",
  none: "That doesn’t look like a link. Paste the link to a public video.",
} as const;

type LinkStartProps = {
  label: string;
  placeholder: string;
  /** The button's words. */
  buttonLabel?: string;
  /** The muted line under the box; `null` for none (the slot stays, empty,
   *  for the hint). */
  next?: ReactNode | null;
  /** Said, without alarm, when the box is sent empty. */
  emptyHint?: string;
  /** Shown under the next line whatever the state (the home page's file link). */
  after?: ReactNode;
  /** Keep the label for screen readers only, where a heading right above
   *  already asks for the link (the home page's closing block). */
  labelHidden?: boolean;
  className?: string;
};

type Message = { kind: "error" | "hint"; text: string };

export default function LinkStart({
  label,
  placeholder,
  buttonLabel = "Get transcript",
  next = "Opens in Analyze with your link filled in.",
  emptyHint,
  after,
  labelHidden = false,
  className,
}: LinkStartProps) {
  const [message, setMessage] = useState<Message | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const fieldId = `${id}-url`;
  const messageId = `${id}-message`;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    const input = inputRef.current;
    if (!input) return;
    const link = parseMediaLink(input.value);
    if (!link.ok) {
      event.preventDefault();
      setMessage(
        link.reason === "empty" && emptyHint
          ? { kind: "hint", text: emptyHint }
          : { kind: "error", text: MESSAGES[link.reason] },
      );
      input.focus();
      return;
    }
    /* The browser submits the form with the link alone, not the text around it. */
    input.value = link.url;
  };

  const isError = message?.kind === "error";

  return (
    <form
      className={["link-start", className].filter(Boolean).join(" ")}
      action="/app"
      method="get"
      onSubmit={onSubmit}
      noValidate
    >
      <label htmlFor={fieldId} className={labelHidden ? "sr-only" : "link-start__label"}>
        {label}
      </label>
      <div className="link-start__row">
        <input
          ref={inputRef}
          id={fieldId}
          name="url"
          type="url"
          className="field"
          placeholder={placeholder}
          autoComplete="off"
          onChange={() => setMessage(null)}
          aria-invalid={isError ? "true" : undefined}
          aria-describedby={messageId}
        />
        <button type="submit" className="btn btn-primary link-start__btn">
          {buttonLabel}
        </button>
      </div>
      {/* One slot for the next line, the hint and the error, so the box below
          never moves by more than the message's own wrap. The hint is polite;
          an error is an alert. */}
      {isError ? (
        <p id={messageId} role="alert" className="error-note">
          {message.text}
        </p>
      ) : (
        <p
          id={messageId}
          className="link-start__next"
          data-hint={message ? "true" : undefined}
          aria-live="polite"
        >
          {message ? message.text : next}
        </p>
      )}
      {after}
    </form>
  );
}
