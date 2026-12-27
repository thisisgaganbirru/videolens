"use client";

import { useState, type ReactNode } from "react";
import { Shot, type Photo } from "@/components/ConnectHeroArt";
import { PillTabs } from "@/components/ConnectSetup";

/* Hallmark · component: example chats (/mcp) · genre: editorial · theme: custom
 *
 * The chat on one side, what the AI was looking at on the other. Written for
 * the page, not real runs, and labelled "Example". Each uses only tools the
 * server has, by their real names, and names no real account. */

function Chat({
  ask,
  tools,
  board,
  children,
}: {
  ask: string;
  tools: string[];
  board: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className="chat">
      <div className="chat__talk">
        <figcaption className="chat__label">Example</figcaption>
        <p className="chat__ask">{ask}</p>
        <ul className="chat__tools" aria-label="VideoLens tools used">
          {tools.map((tool) => (
            <li key={tool}>{tool}</li>
          ))}
        </ul>
        <div className="chat__reply">{children}</div>
      </div>
      <div className="chat__board">{board}</div>
    </figure>
  );
}

type Example = "recipe" | "carousel" | "account";

const EXAMPLES: { id: Example; label: string }[] = [
  { id: "carousel", label: "Study a carousel" },
  { id: "account", label: "Research an account" },
  { id: "recipe", label: "Save a recipe" },
];

const REELS: { photo: Photo; views: string }[] = [
  { photo: "pizza", views: "412K" },
  { photo: "fruit", views: "388K" },
  { photo: "salmon-herbs", views: "290K" },
];

function example(id: Example): ReactNode {
  switch (id) {
    case "carousel":
      return (
        <Chat
          ask="Look at the slides in this carousel. Why does the first one stop people?"
          tools={["analyze_video", "get_run_media"]}
          board={
            <div className="board-row">
              <Shot photo="pasta" words="You are cooking pasta wrong" corner="1" />
              <Shot photo="spaghetti" words="Salt the water first" corner="2" />
              <Shot photo="salmon-herbs" words="Finish it in the pan" corner="3" />
            </div>
          }
        >
          <p>
            It accuses you of a mistake in five words and does not say which one, so the only way to find out is to
            swipe.
          </p>
          <p>Slides two and three each give one instruction. That is what makes the post worth saving.</p>
        </Chat>
      );
    case "account":
      return (
        <Chat
          ask="Look at this account’s last reels and tell me what their best ones have in common."
          tools={["list_instagram_reels", "analyze_video ×3"]}
          board={
            <div className="board-row">
              {REELS.map(({ photo, views }) => (
                <Shot key={photo} photo={photo} corner={`${views} views`} />
              ))}
            </div>
          }
        >
          <p>The three with the most views share a pattern:</p>
          <ul>
            <li>The finished dish is on screen in the first two seconds.</li>
            <li>The caption asks a question, and the video answers it at the end.</li>
            <li>The product is not mentioned until the last line.</li>
          </ul>
        </Chat>
      );
    case "recipe":
      return (
        <Chat
          ask="Turn this video into a checklist I can cook from."
          tools={["analyze_video"]}
          board={
            <div className="board-row board-row--one">
              <Shot photo="pancakes" words="Rest the batter 10 min" corner="0:42" />
            </div>
          }
        >
          <ul className="chat__checks">
            <li>Whisk the flour, eggs and milk until just mixed</li>
            <li>Rest the batter ten minutes (only shown on screen, at 0:42)</li>
            <li>Cook on medium until bubbles stay open, then flip</li>
            <li>Add the berries off the heat</li>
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
