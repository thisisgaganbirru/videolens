import Link from "next/link";
import LinkStart from "@/components/LinkStart";

/* The closing block that ends the home page and the three platform pages
 * (owner, 2026-12-27): the question, centred, on a full-width tint band that
 * runs down to the footer (`.landing-close` in landing.css), with what the
 * page's top offers right under it.
 *
 * - `start`: one centred button (the home page, whose hero has two buttons).
 * - `field`: a paste box, the same LinkStart as the page's top box with its
 *   own ids (useId). Its label is read to screen readers only, because the
 *   heading right above already asks for the link, and each page passes a
 *   label that differs from its top box's so the two fields are told apart.
 *   The placeholder matches the top box's. */

type ClosingBlockProps = {
  /** The heading's id, for the section's aria-labelledby. */
  id: string;
  title: string;
} & (
  | { start: { href: string; label: string }; field?: never }
  | {
      /** `label`: screen-reader label for the field; must differ from the top box's. */
      field: { label: string; placeholder: string };
      start?: never;
    }
);

export default function ClosingBlock({ id, title, start, field }: ClosingBlockProps) {
  return (
    <section className={`landing-bleed landing-close${start ? " landing-close--button" : ""}`} aria-labelledby={id}>
      <h2 id={id} className="landing-close__title">
        {title}
      </h2>
      {start ? (
        <Link href={start.href} className="btn btn-primary btn-pill landing-btn landing-close__btn">
          {start.label}
        </Link>
      ) : (
        <LinkStart
          className="landing-close__start"
          label={field.label}
          labelHidden
          placeholder={field.placeholder}
          next={null}
        />
      )}
    </section>
  );
}
