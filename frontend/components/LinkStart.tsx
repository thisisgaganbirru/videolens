"use client";

import { useRef, useState, type FormEvent } from "react";
import { parseMediaLink } from "@/domain/mediaLink";

/* Hallmark · component: link field with one button · genre: editorial · theme: custom (app/tokens.css)
 * states: default · focus-visible · error (the shared .field / .btn-primary / .error-note)
 *
 * The paste box on the public platform pages (2026-12-27). It hands the link
 * to Analyze the way a share does (`/app?url=…`, docs/frontend/share-intake.md):
 * the field there is filled in, nothing starts, and the terms box and
 * "Analyze link" are the visitor's own next step.
 *
 * `parseMediaLink` runs here first because the share reader takes only full
 * http(s) links and would silently drop "tiktok.com/@a/video/1". Then the
 * browser submits the form: a full page load, so the address is in place when
 * the share reader looks at it, and it works before React has loaded. */

const MESSAGES = {
  empty: "Paste a link first.",
  scheme: "Only web links (http or https) can be analyzed.",
  none: "That doesn’t look like a link. Paste the link to a public video.",
} as const;

export default function LinkStart({ label, placeholder }: { label: string; placeholder: string }) {
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
    <form className="pp-start" action="/app" method="get" onSubmit={onSubmit} noValidate>
      <label htmlFor="platform-url" className="pp-start__label">
        {label}
      </label>
      <div className="pp-start__row">
        <input
          ref={inputRef}
          id="platform-url"
          name="url"
          type="url"
          className="field"
          placeholder={placeholder}
          autoComplete="off"
          onChange={() => setError(null)}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? "platform-url-error" : "platform-url-next"}
        />
        <button type="submit" className="btn btn-primary pp-start__btn" data-landing-start>
          Get transcript
        </button>
      </div>
      {error ? (
        <p id="platform-url-error" role="alert" className="error-note">
          {error}
        </p>
      ) : (
        <p id="platform-url-next" className="pp-start__next">
          Opens in Analyze with your link filled in.
        </p>
      )}
    </form>
  );
}
