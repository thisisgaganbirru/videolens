/* Hallmark · component: hero examples (/mcp) · genre: editorial · theme: custom
 *
 * One prompt and its result on each side of the headline. The reel and the
 * slides are drawn here, so nobody's real video stands in for an example. */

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
        <svg viewBox="0 0 180 280" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
          <rect width="180" height="280" fill="#EADFCB" />
          <rect y="172" width="180" height="108" fill="#C9A67A" />
          <circle cx="142" cy="46" r="22" fill="#F6F4EE" />
          <g stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" opacity=".8" fill="none">
            <path d="M68 92c-8-10 8-16 0-28M92 88c-8-10 8-16 0-28M116 92c-8-10 8-16 0-28" />
          </g>
          <ellipse cx="92" cy="134" rx="56" ry="20" fill="#FFFFFF" />
          <circle cx="68" cy="126" r="10" fill="#1A7F37" />
          <circle cx="84" cy="121" r="8" fill="#3FB950" />
          <circle cx="112" cy="125" r="11" fill="#D9793B" />
          <path d="M34 134h116c0 38-24 60-58 60s-58-22-58-60Z" fill="#2F5D8A" />
          <path d="M40 150h104" stroke="#D8DEE9" strokeWidth="4" />
        </svg>
        <p className="hero-reel__caption">Week 2 is where it gets easy</p>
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
        <span>You are washing rice wrong</span>
        <span>Rinse until it runs clear</span>
        <span>+5</span>
      </div>
      <figcaption className="hero-found">It says you made a mistake</figcaption>
    </figure>
  );
}
