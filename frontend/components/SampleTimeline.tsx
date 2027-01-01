import type { CSSProperties } from "react";
import { SAMPLE_ANALYSIS } from "@/components/sampleAnalysis";

/* The sample card's timeline (owner, 2026-12-27): the video's length and
 * three marked moments, between the card's title and its tabs, outside the
 * tab panels so the card is the same height on every tab.
 *
 * A server component: LandingScreen renders it and hands it to the client
 * SampleResult as a prop, so the sample data is read at build time and none
 * of it ships in the page's JavaScript. Every time comes from
 * SAMPLE_ANALYSIS.transcript_segments (what /app's sample result shows), not
 * typed here: the length is the last segment's end, each moment a segment's
 * start. The labels say what that segment's line says.
 *
 * It is not a player: no button, no pointer, nothing focusable. The track is
 * hidden from screen readers; they read the length and the list. */

const MOMENTS: { segment: number; label: string }[] = [
  { segment: 1, label: "Rice first" }, // "Start the rice first, because it takes the longest."
  { segment: 2, label: "Chickpeas in" }, // "...the chickpeas go in the oven..."
  { segment: 3, label: "Vegetables in" }, // "...slide in a tray of broccoli and bell peppers."
];

function clock(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export default function SampleTimeline() {
  const segments = SAMPLE_ANALYSIS.transcript_segments ?? [];
  const length = segments.at(-1)?.end_seconds ?? 0;
  const moments = MOMENTS.flatMap(({ segment, label }) => {
    const start = segments[segment]?.start_seconds;
    return start === undefined || !length ? [] : [{ start, label }];
  });
  if (!length || moments.length === 0) return null;

  return (
    <div className="sample-timeline">
      <div className="sample-timeline__bar" aria-hidden="true">
        <span className="sample-timeline__track">
          {moments.map(({ start }) => (
            <span
              key={start}
              className="sample-timeline__mark"
              style={{ "--at": `${(start / length) * 100}%` } as CSSProperties}
            />
          ))}
        </span>
        <span className="sample-timeline__length">{clock(length)}</span>
      </div>
      <p className="sr-only">Video length {clock(length)}. Marked moments:</p>
      <ol className="sample-timeline__moments">
        {moments.map(({ start, label }) => (
          <li key={start}>
            <span className="sample-timeline__time">{clock(start)}</span>
            <span className="sample-timeline__label">{label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
