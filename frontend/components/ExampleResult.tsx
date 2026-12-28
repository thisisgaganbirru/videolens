"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useScrollEdges } from "@/application/useScrollEdges";

/* Hallmark · component: tabs (example result card) · genre: editorial · theme: custom (app/tokens.css)
 * states: default · hover · focus-visible · selected (the shared .tab-list/.tab/.panel)
 *
 * The example on the platform pages, laid out as a real result is: TL;DR,
 * Notes, Transcript and On-screen, each in its own tab, TL;DR first (owner,
 * 2026-12-27; it mixed speech and screen text in one list before, which no
 * result does). The landing's `SampleResult` is the same card with fixed
 * content; the two share every class in app/landing.css. */

export type Line = { time: string; text: string };

/* Command-line flags stay whole (2026-12-27). Browsers may break a line after
   a hyphen, so on a phone "git log --oneline" wrapped as "--" and "oneline".
   No CSS property turns that break off for one word, so each word with a
   double hyphen goes in a nowrap span; the words are short, so nothing
   scrolls sideways at 320. */
function Words({ text }: { text: string }) {
  if (!text.includes("--")) return <>{text}</>;
  return (
    <>
      {text.split(/(\S*--\S*)/).map((part, index) =>
        part.includes("--") ? (
          <span key={index} className="pp-nobreak">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

export type Example = {
  title: string;
  takeaway: string;
  summary: string;
  notes: string[];
  transcript: Line[];
  onScreen: Line[];
  /** One muted line under the card's panels. */
  note: string;
};

function Lines({ lines }: { lines: Line[] }) {
  return (
    <ol className="sample-lines">
      {lines.map((line) => (
        <li key={line.time}>
          <span className="sample-time">{line.time}</span>
          <span>
            <Words text={line.text} />
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function ExampleResult({ example }: { example: Example }) {
  const id = useId();
  const [active, setActive] = useState(0);
  const tabScroller = useScrollEdges(".tab-list");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const tabs: { label: string; panel: ReactNode }[] = [
    {
      label: "TL;DR",
      panel: (
        <>
          <div className="takeaway">
            <span className="takeaway-label">Key takeaway</span>
            <p className="takeaway-text">
              <Words text={example.takeaway} />
            </p>
          </div>
          <p className="sample-text">
            <Words text={example.summary} />
          </p>
        </>
      ),
    },
    {
      label: "Notes",
      panel: (
        <ul className="pp-notes">
          {example.notes.map((item) => (
            <li key={item}>
              <Words text={item} />
            </li>
          ))}
        </ul>
      ),
    },
    { label: "Transcript", panel: <Lines lines={example.transcript} /> },
    { label: "On-screen", panel: <Lines lines={example.onScreen} /> },
  ];

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number;
    if (event.key === "ArrowRight") next = (active + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (active - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <article className="sample-card" aria-labelledby={`${id}-title`}>
      <p className="sample-label">Example result</p>
      <h2 id={`${id}-title`} className="sample-title">
        {example.title}
      </h2>

      <div className="tab-scroller" ref={tabScroller} data-more-start="false" data-more-end="false">
        <div className="tab-list sample-tabs" role="tablist" aria-label="Example result" onKeyDown={onKeyDown}>
          {tabs.map((tab, index) => (
            <button
              key={tab.label}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${index}`}
              className="tab"
              aria-selected={active === index}
              aria-controls={`${id}-panel-${index}`}
              tabIndex={active === index ? 0 : -1}
              onClick={(event) => {
                setActive(index);
                event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="sample-panels">
        {tabs.map((tab, index) => (
          <div
            key={tab.label}
            role="tabpanel"
            id={`${id}-panel-${index}`}
            aria-labelledby={`${id}-tab-${index}`}
            className="panel sample-panel"
            data-active={active === index}
            hidden={active !== index}
          >
            {tab.panel}
          </div>
        ))}
      </div>
      <p className="pp-example-note">{example.note}</p>
    </article>
  );
}
