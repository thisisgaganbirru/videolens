import type { CSSProperties } from "react";
import { Mic, MonitorPlay } from "lucide-react";
import { SAMPLE_ANALYSIS } from "@/components/sampleAnalysis";

/* "It reads the screen as well as the sound" on the home page (owner,
 * 2026-12-27): what was said beside what was on screen, from the same sample
 * the hero's card shows.
 *
 * Deliberately not a result: no tabs, no card, no title bar. The real result
 * keeps on-screen text in its own On-screen tab, and the owner objected to an
 * example that mixed the two, so this is two plain columns on the page with
 * one line saying where each lives in a result.
 *
 * A server component, like SampleTimeline: every line and time is read from
 * SAMPLE_ANALYSIS (`transcript_segments`, `screen_text_segments`) at render,
 * nothing typed here and nothing shipped to the client. The note's claim was
 * checked against the same data: "400°F / 200°C" (screen, 0:31) appears in no
 * transcript segment. */

const SAID_LINES = 4;

function clock(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

export default function SaidAndShown() {
  const said = (SAMPLE_ANALYSIS.transcript_segments ?? []).slice(0, SAID_LINES);
  const shown = SAMPLE_ANALYSIS.screen_text_segments ?? [];
  if (said.length === 0 || shown.length === 0) return null;

  return (
    <section
      id="screen"
      className="landing-section landing-bleed landing-said"
      aria-labelledby="landing-said-title"
    >
      <h2 id="landing-said-title" className="landing-h2">
        It reads the screen as well as the sound.
      </h2>
      <p className="landing-sub">The sample video from above.</p>

      {/* One grid row per line of the longer list, so the rows line up
          across the two columns on wider screens (landing.css). */}
      <div
        className="landing-said__grid"
        style={{ "--said-rows": Math.max(said.length, shown.length) } as CSSProperties}
      >
        <div className="landing-said__col">
          <h3 className="landing-said__head">
            <Mic aria-hidden="true" />
            What was said
          </h3>
          <ol className="landing-said__lines" data-kind="said">
            {said.map((line) => (
              <li key={line.start_seconds}>
                <span className="landing-said__time">{clock(line.start_seconds)}</span>
                <span>“{line.text}”</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="landing-said__col">
          <h3 className="landing-said__head">
            <MonitorPlay aria-hidden="true" />
            What was on screen
          </h3>
          <ol className="landing-said__lines" data-kind="shown">
            {shown.map((line) => (
              <li key={line.start_seconds}>
                <span className="landing-said__time">{clock(line.start_seconds)}</span>
                <span>{line.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <p className="landing-said__note">
        The oven temperature is never said. It is only on screen. In a result, each has its own tab: Transcript
        and On-screen.
      </p>
    </section>
  );
}
