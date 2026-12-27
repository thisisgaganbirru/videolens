"use client";

import { useState, type ReactNode } from "react";
import { PillTabs } from "@/components/ConnectSetup";

/* Hallmark · component: example chats (/mcp) · genre: editorial · theme: custom
 *
 * Written for the page, not real runs, and labelled "Example". Each uses only
 * tools the server has, by their real names, and names no real account. */

export function Chat({ ask, tools, children }: { ask: string; tools: string[]; children: ReactNode }) {
  return (
    <figure className="chat">
      <figcaption className="chat__label">Example</figcaption>
      <p className="chat__ask">{ask}</p>
      <ul className="chat__tools" aria-label="VideoLens tools used">
        {tools.map((tool) => (
          <li key={tool}>{tool}</li>
        ))}
      </ul>
      <div className="chat__reply">{children}</div>
    </figure>
  );
}

type Example = "recipe" | "carousel" | "account";

const EXAMPLES: { id: Example; label: string }[] = [
  { id: "carousel", label: "Study a carousel" },
  { id: "account", label: "Research an account" },
  { id: "recipe", label: "Save a tutorial" },
];

function example(id: Example): ReactNode {
  switch (id) {
    case "carousel":
      return (
        <Chat
          ask="Look at the slides in this carousel. Why does the first one stop people?"
          tools={["analyze_video", "get_run_media"]}
        >
          <div className="chat__slides" aria-hidden="true">
            <span>You are washing rice wrong</span>
            <span>Rinse until it runs clear</span>
            <span>Then rest it ten minutes</span>
          </div>
          <p>
            The first slide accuses you of a mistake in five words and shows no food, so the only way to find out is to
            swipe. Slides two and three each give one instruction, which makes the post worth saving.
          </p>
        </Chat>
      );
    case "account":
      return (
        <Chat
          ask="Take the last reels from this account and tell me what their best ones have in common."
          tools={["list_instagram_reels", "analyze_video", "analyze_video", "analyze_video"]}
        >
          <p>The three with the most views share a pattern:</p>
          <ul>
            <li>The finished result is on screen in the first two seconds.</li>
            <li>The caption asks a question, and the video answers it at the end.</li>
            <li>None of them mentions the product until the last line.</li>
          </ul>
        </Chat>
      );
    case "recipe":
      return (
        <Chat ask="Turn this video into a checklist I can follow at my desk." tools={["analyze_video"]}>
          <ul className="chat__checks">
            <li>Freeze the top row before you sort anything</li>
            <li>Turn the range into a table</li>
            <li>Add the formula shown on screen at 0:42</li>
            <li>Filter by month, then copy the totals</li>
          </ul>
        </Chat>
      );
  }
}

export default function ConnectExamples() {
  const [active, setActive] = useState<Example>("carousel");
  return (
    <PillTabs
      prefix="example"
      label="Examples"
      tabs={EXAMPLES}
      active={active}
      onChoose={setActive}
      render={example}
    />
  );
}
