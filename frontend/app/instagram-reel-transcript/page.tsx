import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import RouteLink from "@/components/RouteLink";
import PlatformPage from "@/components/PlatformPage";
import "../landing.css";
import "../platform.css";

/* `/instagram-reel-transcript`. This page's own subject: carousels read slide
   by slide, and saved reels that become notes. Sources:
   docs/frontend/platform-pages.md. */

const TITLE = "Instagram Reel transcript, carousels included";
const DESCRIPTION =
  "Turn a public Instagram Reel or carousel into text: a transcript, the words on screen or on each slide, a summary and notes. No Instagram login needed.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/instagram-reel-transcript" },
  ...socialCard({
    title: `${TITLE} · VideoLens AI`,
    description: DESCRIPTION,
    path: "/instagram-reel-transcript",
    image: "/og/instagram-reel-transcript.png",
    alt: "VideoLens AI. Instagram Reels, as text and notes. Reels, and carousels read slide by slide.",
  }),
};

export default function InstagramPage() {
  return (
    <PlatformPage
      platform="instagram"
      eyebrow="Instagram to text"
      title="Turn an Instagram Reel into a transcript and notes."
      lede="Paste a link to a public Reel or carousel. You get the speech, the words on screen, a short summary and notes you can search later."
      field={{ label: "Paste an Instagram link", closingLabel: "Paste your Instagram link", placeholder: "https://www.instagram.com/reel/…" }}
      example={{
        title: "Two desk stretches for a stiff neck",
        takeaway: "Two short stretches at your desk can ease a stiff neck.",
        summary:
          "Start with a side bend, 30 seconds on each side. Then do 10 chin tucks, the speaker’s favorite of the two.",
        notes: [
          "Side bend: ear to shoulder, 30 seconds each side, keep breathing",
          "Chin tuck: 10 reps, the speaker’s favorite",
        ],
        transcript: [
          { time: "0:02", text: "If your neck hurts by lunch, try these." },
          { time: "0:08", text: "Drop your ear to your shoulder and breathe." },
          { time: "0:24", text: "This one is my favorite." },
        ],
        onScreen: [
          { time: "0:03", text: "2 DESK STRETCHES" },
          { time: "0:09", text: "1. Side bend · 30 sec each side" },
          { time: "0:25", text: "2. Chin tuck · 10 reps" },
        ],
        note: "Written for this page. “This one is my favorite” only makes sense with the text on screen.",
      }}
      links={{
        title: "Which Instagram links work",
        items: [
          { ok: true, what: "Reels", detail: "Links like instagram.com/reel/…" },
          { ok: true, what: "Posts and carousels", detail: "Links like instagram.com/p/…, with videos, photos or both. A single photo works too." },
          { ok: false, what: "Private accounts", detail: "Even if you follow them. We never ask for your Instagram login, so we see only public posts." },
          { ok: false, what: "Stories", detail: "Instagram shows them only to people who are logged in." },
          { ok: false, what: "Profile links", detail: "Open one Reel or post and copy its link from the share menu." },
        ],
      }}
      questions={[
        {
          q: "Do I have to connect my Instagram account?",
          a: "No. There is nothing to connect and no Instagram password to type. A link to a public post is enough.",
        },
        {
          q: "It says the site blocked the download. Is my link wrong?",
          a: "Usually not. Instagram sometimes refuses our server for a while, even for a public Reel. Wait a few minutes and try again, or add the video file in Analyze if you have it.",
        },
        {
          q: "How long can a Reel or carousel be?",
          a: (
            <>
              A Reel can be up to 3 minutes. In a carousel the lengths of all its videos are added together, and photos
              don’t count. If you sign in and{" "}
              <RouteLink className="text-link" href="/app?view=api-key">
                add your own Gemini key
              </RouteLink>
              , the limit is 10 minutes. Google’s prices and limits for that key then apply.
            </>
          ),
        },
        {
          q: "Does it use the caption under the post?",
          a: "Only as background, for example to spell a name correctly. The transcript and on-screen text come from the video or the slides themselves.",
        },
        {
          q: "Can I get notes from a Reel in Hindi or Spanish?",
          a: "Yes. The summary and notes are written in English, and the transcript stays in the language spoken in the Reel.",
        },
      ]}
      bandTitle="Have a Reel you saved?"
      notAffiliated="Instagram or Meta"
    >
      <section className="landing-block pp-split" aria-labelledby="ig-slides-title">
        <div>
          <h2 id="ig-slides-title" className="landing-h2">
            Carousels, slide by slide
          </h2>
          <p className="pp-sub">
            A carousel is often a small article cut into pictures. Paste its link and every slide is read, photo or
            video, up to Instagram’s limit of 20.
          </p>
          <p className="pp-sub">
            The text stays with its slide, small print included. When you download the result, pictures of the slides
            come with the notes.
          </p>
        </div>
        <figure className="pp-slides">
          <ol>
            <li>
              <span className="pp-slide" aria-hidden="true">
                <b>Packing light</b>
                <i>One bag, ten days</i>
              </span>
              <span className="pp-slide-text">
                <b>Slide 1</b>
                Packing light. One bag, ten days
              </span>
            </li>
            <li>
              <span className="pp-slide" aria-hidden="true">
                <b>Wear</b>
                <i>Boots, jacket</i>
              </span>
              <span className="pp-slide-text">
                <b>Slide 2</b>
                Wear: boots, jacket
              </span>
            </li>
            <li>
              <span className="pp-slide" aria-hidden="true">
                <b>Pack</b>
                <i>4 tops, 2 bottoms</i>
              </span>
              <span className="pp-slide-text">
                <b>Slide 3</b>
                Pack: 4 tops, 2 bottoms
              </span>
            </li>
          </ol>
          <figcaption>Example, written for this page.</figcaption>
        </figure>
      </section>

      <section className="landing-block landing-wyg" aria-labelledby="ig-saved-title">
        <h2 id="ig-saved-title" className="landing-h2">
          For the folder of Reels you never reopen
        </h2>
        <dl className="pp-qa">
          <div>
            <dt>Find it again</dt>
            <dd>Your History keeps recent results in this browser, and you can search inside a transcript.</dd>
          </div>
          <div>
            <dt>Skip the rewatch</dt>
            <dd>The key takeaway comes first. The notes carry the steps, names and numbers.</dd>
          </div>
          <div>
            <dt>Take it with you</dt>
            <dd>Copy the notes, share them, or download them as Markdown for your notes app.</dd>
          </div>
        </dl>
      </section>
    </PlatformPage>
  );
}
