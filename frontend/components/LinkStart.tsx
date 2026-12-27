"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { parseMediaLink } from "@/domain/mediaLink";

/* Hallmark · component: link field with one button · genre: editorial · theme: custom (app/tokens.css)
 * states: default · focus-visible · error (the shared .field / .btn-primary / .error-note)
 *
 * The paste box on the public platform pages (2026-12-27), at the top and
 * again in the closing block that ends them (ClosingBlock). The home page had
 * it for a round too; it has two buttons now. It hands the link to Analyze the
 * way a share does (`/app?url=…`, docs/frontend/share-intake.md): the field
 * there is filled in, nothing starts, and the terms box and "Analyze link"
 * are the visitor's own next step.
 *
 * `parseMediaLink` runs here first because the share reader takes only full
 * http(s) links and would silently drop "tiktok.com/@a/video/1". Then the
 * browser submits the form: a full page load, so the address is in place when
 * the share reader looks at it, and it works before React has loaded.
 *
 * Ids come from `useId`, so two boxes on one page never share one. */

const MESSAGES = {
  empty: "Paste a link first.",
  scheme: "Only web links (http or https) can be analyzed.",
  none: "That doesn’t look like a link. Paste the link to a public video.",
} as const;

type LinkStartProps = {
  label: string;
  placeholder: string;
  /** The muted line under the box; `null` for none (the slot stays, empty,
   *  for an error). */
  next?: ReactNode | null;
  /** Keep the label for screen readers only, where a heading right above
   *  already asks for the link (the closing block). */
  labelHidden?: boolean;
  className?: string;
};


export default function LinkStart({
  label,
  placeholder,
  next = "Opens in Analyze with your link filled in.",
  labelHidden = false,
  className,
}: LinkStartProps) {
  const [error, setError] = useState<string | null>(null);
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
      setError(MESSAGES[link.reason]);
      input.focus();
      return;
    }
    /* The browser submits the form with the link alone, not the text around it. */
    input.value = link.url;
  };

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
          onChange={() => setError(null)}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={messageId}
        />
        <button type="submit" className="btn btn-primary link-start__btn">
          Get transcript
        </button>
      </div>
      {/* One slot for the next line and the error, so the box below never
          moves by more than the message's own wrap. */}
      {error ? (
        <p id={messageId} role="alert" className="error-note">
          {error}
        </p>
      ) : (
        <p id={messageId} className="link-start__next">
          {next}
        </p>
      )}
    </form>
  );
}
