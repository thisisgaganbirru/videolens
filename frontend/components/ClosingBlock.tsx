import LinkStart from "@/components/LinkStart";

/* The closing block that ends the home page and the three platform pages
 * (owner, 2026-12-27): the question, centred, with a paste box right under
 * it, on a full-width tint band that runs down to the footer (`.landing-close`
 * in landing.css). It replaced the near-black `.landing-band` with one button.
 *
 * The box is the same LinkStart as the page's top box, with its own ids
 * (useId). Its label is read to screen readers only, because the heading right
 * above already asks for the link, and each page passes a label that differs
 * from its top box's so the two fields are told apart. The placeholder,
 * button words and empty-box behaviour match the page's top box. */

type ClosingBlockProps = {
  /** The heading's id, for the section's aria-labelledby. */
  id: string;
  title: string;
  /** Screen-reader label for the field; must differ from the top box's. */
  label: string;
  placeholder: string;
  buttonLabel?: string;
  emptyHint?: string;
};

export default function ClosingBlock({ id, title, label, placeholder, buttonLabel, emptyHint }: ClosingBlockProps) {
  return (
    <section className="landing-bleed landing-close" aria-labelledby={id}>
      <h2 id={id} className="landing-close__title">
        {title}
      </h2>
      <LinkStart
        className="landing-close__start"
        label={label}
        labelHidden
        placeholder={placeholder}
        buttonLabel={buttonLabel}
        next={null}
        emptyHint={emptyHint}
      />
    </section>
  );
}
