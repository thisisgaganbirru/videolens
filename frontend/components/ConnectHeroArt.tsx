import Image from "next/image";

/* Hallmark · component: example pictures (/mcp) · genre: editorial · theme: custom
 *
 * The made-up reels and slides the MCP page uses. The photos are free stock
 * from Pixabay, self-hosted in public/mcp/ (sources: docs/frontend/connect-page.md);
 * the words on them are ours. No real account's post is shown. */

export type Photo = "salmon-plate" | "pasta" | "spaghetti" | "pizza" | "salmon-herbs" | "fruit" | "pancakes";

/** A photo with optional words on it. Decorative: the text beside it says the same. */
export function Shot({ photo, words, corner }: { photo: Photo; words?: string; corner?: string }) {
  return (
    <span className="shot" aria-hidden="true">
      <Image src={`/mcp/${photo}.webp`} alt="" width={480} height={640} unoptimized />
      {corner && <span className="shot__corner">{corner}</span>}
      {words && <span className="shot__words">{words}</span>}
    </span>
  );
}

function Arrow() {
  return (
    <svg className="hero-art__arrow" viewBox="0 0 28 36" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M20 2C8 8 6 18 13 32M5 25l8 8 7-9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HeroReel() {
  return (
    <figure className="hero-art hero-art--left" aria-label="Example: asking about a reel">
      <p className="hero-art__ask">What is this reel really selling?</p>
      <Arrow />
      <div className="hero-reel">
        <Shot photo="salmon-plate" words="Week 2 is where it gets easy" corner="0:41" />
      </div>
      <figcaption className="hero-found">A meal-prep course</figcaption>
    </figure>
  );
}

export function HeroCarousel() {
  return (
    <figure className="hero-art hero-art--right" aria-label="Example: asking about a carousel">
      <p className="hero-art__ask">Why does this first slide stop people?</p>
      <Arrow />
      <div className="hero-slides">
        <Shot photo="pasta" words="You are cooking pasta wrong" />
        <Shot photo="spaghetti" />
        <Shot photo="salmon-herbs" corner="+5" />
      </div>
      <figcaption className="hero-found">It says you made a mistake</figcaption>
    </figure>
  );
}
