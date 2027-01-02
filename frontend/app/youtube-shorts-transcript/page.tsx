import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import RouteLink from "@/components/RouteLink";
import PlatformPage from "@/components/PlatformPage";
import "../landing.css";
import "../platform.css";

/* `/youtube-shorts-transcript`. This page's own subject: what this adds to the
   transcript YouTube already has, and code or slides shown on screen. Sources:
   docs/frontend/platform-pages.md. */

const TITLE = "YouTube Shorts transcript and notes";
const DESCRIPTION =
  "Get a transcript of a YouTube Short, plus the code, labels and text on screen, a summary and notes. Works without captions. Free runs every day, no account needed.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/youtube-shorts-transcript" },
  ...socialCard({
    title: `${TITLE} · VideoLens AI`,
    description: DESCRIPTION,
    path: "/youtube-shorts-transcript",
    image: "/og/youtube-shorts-transcript.png",
    alt: "VideoLens AI. YouTube Shorts, as a transcript and notes. What was said and what was on screen, captions or not.",
  }),
};

export default function YouTubePage() {
  return (
    <PlatformPage
      platform="youtube"
      eyebrow="YouTube to text"
      title="YouTube Shorts, as a transcript and notes."
      lede="Paste a link to a Short or another short YouTube video. You get what was said and what was on screen, whether it has captions or not."
      field={{ label: "Paste a YouTube link", closingLabel: "Paste your YouTube link", placeholder: "https://youtube.com/shorts/…" }}
      example={{
        title: "Undo your last Git commit",
        takeaway: "You can take back your last Git commit without losing your changes.",
        summary:
          "Run git reset --soft HEAD~1 and your work stays as it was, ready to commit again. Only do it before you push.",
        notes: [
          "Check the last commit with git log --oneline",
          "Undo it with git reset --soft HEAD~1; your changes stay",
          "Only before pushing",
        ],
        transcript: [
          { time: "0:03", text: "Committed too early? You can take it back." },
          { time: "0:11", text: "Run this, and your changes stay where they are." },
          { time: "0:22", text: "Only do it before you push." },
        ],
        onScreen: [
          { time: "0:04", text: "git log --oneline" },
          { time: "0:12", text: "git reset --soft HEAD~1" },
        ],
        note: "Written for this page. The speaker only says “run this”. The command comes from the screen.",
      }}
      links={{
        title: "Which YouTube links work",
        items: [
          { ok: true, what: "Shorts", detail: "Links like youtube.com/shorts/…" },
          { ok: true, what: "Regular videos", detail: "youtube.com/watch and youtu.be links, if the video fits the length limit." },
          { ok: false, what: "Private and members-only videos", detail: "The video has to open for anyone who has the link, without signing in." },
          { ok: false, what: "Playlists and channels", detail: "Paste a link to one video at a time." },
        ],
      }}
      questions={[
        {
          q: "Do I need captions on the video?",
          a: "No. The transcript comes from listening to the video. Only if the video itself can’t be opened do we fall back to its captions, and the result then says so.",
        },
        {
          q: "Can I use it for a longer YouTube video?",
          a: (
            <>
              Up to 3 minutes for everyone. If you sign in and{" "}
              <RouteLink className="text-link" href="/app?view=api-key">
                add your own Gemini key
              </RouteLink>
              , up to 10 minutes, at Google’s prices and limits for that key. An hour-long talk won’t work.
            </>
          ),
        },
        {
          q: "Who opens the video?",
          a: "Google’s Gemini, which does the analysis, normally opens a public YouTube link by itself, so our server doesn’t have to download the video. If that fails, our server tries to fetch it and deletes it when the run finishes.",
        },
        {
          q: "How exact are the timestamps?",
          a: "They are to the second and made by AI, so expect some to be slightly off. Use them to find the spot, and check the video before you quote it.",
        },
        {
          q: "Is the code on screen copied correctly?",
          a: "Usually, when it’s readable in the video. Small or fast text can be misread, so check a command before you run it.",
        },
      ]}
      bandTitle="Have a Short in mind?"
      notAffiliated="YouTube or Google"
    >
      <section className="landing-block" aria-labelledby="yt-diff-title">
        <h2 id="yt-diff-title" className="landing-h2">
          YouTube has transcripts. Why use this?
        </h2>
        <p className="pp-sub">
          If you only need the words of a captioned video, YouTube’s own transcript is quick and free. This is for the
          rest.
        </p>
        <div className="pp-table-wrap">
          <table className="pp-table">
            <thead>
              <tr>
                <td />
                <th scope="col">YouTube’s transcript</th>
                <th scope="col">VideoLens</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">What it’s made from</th>
                <td>The video’s captions</td>
                <td>The sound and the picture</td>
              </tr>
              <tr>
                <th scope="row">Text on screen</th>
                <td>Not included</td>
                <td>Listed with the time it appears</td>
              </tr>
              <tr>
                <th scope="row">Summary and notes</th>
                <td>Not part of the transcript</td>
                <td>Both, in English</td>
              </tr>
              <tr>
                <th scope="row">Length</th>
                <td>Long videos too</td>
                <td>Short videos only</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="landing-block landing-wyg" aria-labelledby="yt-use-title">
        <h2 id="yt-use-title" className="landing-h2">
          Made for Shorts that teach something
        </h2>
        <dl className="pp-qa">
          <div>
            <dt>Code and commands</dt>
            <dd>Read from the screen into your notes, so you don’t have to pause and retype.</dd>
          </div>
          <div>
            <dt>Charts and slides</dt>
            <dd>The labels and figures shown are used in the notes, next to what the speaker says about them.</dd>
          </div>
          <div>
            <dt>Language practice</dt>
            <dd>The transcript stays in the video’s language, with English notes to check yourself against.</dd>
          </div>
        </dl>
      </section>
    </PlatformPage>
  );
}
