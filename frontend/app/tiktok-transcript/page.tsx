import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import RouteLink from "@/components/RouteLink";
import PlatformPage, { Steps } from "@/components/PlatformPage";
import "../landing.css";
import "../platform.css";

/* `/tiktok-transcript`. This page's own subject: TikToks that put the useful
   part in text on the video. Sources: docs/frontend/platform-pages.md. */

const TITLE = "TikTok transcript generator with on-screen text";
const DESCRIPTION =
  "Paste a public TikTok link and get a timestamped transcript, the text shown on the video, a short summary and notes. Free runs every day, no account needed.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/tiktok-transcript" },
  ...socialCard({
    title: `${TITLE} · VideoLens AI`,
    description: DESCRIPTION,
    path: "/tiktok-transcript",
    image: "/og/tiktok-transcript.png",
    alt: "VideoLens AI. TikTok transcripts with on-screen text. Transcript, on-screen text, summary and notes.",
  }),
};

export default function TikTokPage() {
  return (
    <PlatformPage
      platform="tiktok"
      eyebrow="TikTok to text"
      title="A TikTok transcript that also reads the screen."
      lede="Paste a public TikTok link. You get what was said with timestamps, the text shown on the video, a short summary and notes."
      field={{ label: "Paste a TikTok link", closingLabel: "Paste your TikTok link", placeholder: "https://vm.tiktok.com/…" }}
      example={{
        title: "Flatbread from three things",
        takeaway: "Yogurt, flour and baking powder make a flatbread in one dry pan.",
        summary:
          "Mix 250 g yogurt, 250 g flour and 2 tsp baking powder until the dough stops sticking. Cook it for 2 minutes on each side.",
        notes: [
          "Ingredients: 250 g yogurt, 250 g flour, 2 tsp baking powder",
          "Mix until the dough no longer sticks to your hands",
          "Cook in a dry pan, 2 minutes each side",
        ],
        transcript: [
          { time: "0:01", text: "You only need three things for this." },
          { time: "0:09", text: "Mix until it stops sticking to your hands." },
          { time: "0:21", text: "Then into a dry pan." },
        ],
        onScreen: [
          { time: "0:02", text: "250 g yogurt · 250 g flour · 2 tsp baking powder" },
          { time: "0:22", text: "2 MIN EACH SIDE" },
        ],
        note: "Written for this page. The amounts are only shown on screen, never said, and they still reach the notes.",
      }}
      links={{
        title: "Which TikTok links work",
        items: [
          { ok: true, what: "Links to one video", detail: "The address from your browser, like tiktok.com/@name/video/…" },
          { ok: true, what: "Short share links", detail: "The ones the app copies, like vm.tiktok.com/… or tiktok.com/t/…" },
          { ok: false, what: "Photo posts", detail: "Swipeable photo posts aren’t supported yet. Use a link to a video." },
          { ok: false, what: "Private or removed videos", detail: "We can only open what anyone can see without logging in." },
          { ok: false, what: "Profiles, sounds and hashtags", detail: "One link is one video. Open the video first, then copy its link." },
        ],
      }}
      questions={[
        {
          q: "What if nobody talks in the video?",
          a: "It still works. The text on screen is read from the picture, and the summary and notes also use what the video shows.",
        },
        {
          q: "How long can the TikTok be?",
          a: (
            <>
              Up to 3 minutes. For videos up to 10 minutes, sign in and{" "}
              <RouteLink className="text-link" href="/app?view=api-key">
                add your own Gemini key
              </RouteLink>
              . Google’s prices and limits for that key then apply.
            </>
          ),
        },
        {
          q: "Can I turn a TikTok in another language into English notes?",
          a: "Yes. The title, summary and notes are always in English. The transcript and the text on screen stay in the language of the video, so you can check them against it.",
        },
        {
          q: "Does this download the TikTok for me?",
          a: "No. You get text, not the video file. Our server fetches the video to read it and deletes it when the run finishes.",
        },
        {
          q: "TikTok won’t let the link through. What now?",
          a: "Sites sometimes turn our server away for a while. Try again in a few minutes. If you have the video file, you can add it in Analyze instead, as MP4 or MOV.",
        },
      ]}
      bandTitle="Have a TikTok in mind?"
      notAffiliated="TikTok"
    >
      <section className="landing-block" aria-labelledby="tt-why-title">
        <h2 id="tt-why-title" className="landing-h2">
          When the good part is in the text
        </h2>
        <p className="pp-sub">A lot of TikToks say one thing and show another. Both end up in your notes.</p>
        <ul className="pp-cards">
          <li>
            <h3>Recipes</h3>
            <p>The voice says “add the flour”. The amount is a label on the video. You get both, with the time each one appears.</p>
          </li>
          <li>
            <h3>Videos with only music</h3>
            <p>There’s no speech to transcribe, but the captions on the video are read and used for the summary and notes.</p>
          </li>
          <li>
            <h3>Lists and tips</h3>
            <p>“Number four is my favorite” means little without the list. The items on screen are kept in the order they appear.</p>
          </li>
        </ul>
      </section>

      <Steps
        id="tt-copy-title"
        title="From the TikTok app to notes"
        steps={[
          { title: "Copy the link", text: "In TikTok, tap Share on the video, then Copy link." },
          { title: "Paste it here", text: "Text around the link is fine. We pick the link out of it." },
          { title: "Analyze", text: "Accept the terms and press Analyze link. Then copy the result or download it as a Markdown file." },
        ]}
      />
    </PlatformPage>
  );
}
