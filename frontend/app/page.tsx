import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import LandingScreen from "@/components/LandingScreen";
import "./landing.css";

/* `/` — the landing page (Phase 5c). The tool is at `/app` (app/app/page.tsx).

   The redirect that sends the installed app, old `/?view=…` links and
   share-target launches on to `/app` (and, in the Capacitor export, `/app`
   itself on to `/app.html`) runs from the root layout's <head>, before this
   page is parsed; see application/landingRedirect.ts for the rules and for
   why it no longer lives in this file. A plain browser visit to `/` falls
   through it and gets the page below. */

/* `absolute`: the home page is the one place the bare site name is the
   title, not "Something · VideoLens AI". The title is the hero's headline;
   the description says what the hero and "What you get" say (2026-12-27). */
const TITLE = "VideoLens AI · Turn any short video into a transcript and clean notes";
const DESCRIPTION =
  "Paste a TikTok, Instagram or YouTube link, or add a file. You get a transcript, the text on screen, a short summary and notes you can keep. Free runs every day, no account needed.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  ...socialCard({
    title: TITLE,
    description: DESCRIPTION,
    path: "/",
    image: "/og/home.png",
    alt: "VideoLens AI. Turn any short video into a transcript and clean notes. A transcript, the text on screen, a short summary and notes.",
  }),
};

export default function Page() {
  return (
    <LandingScreen />
  );
}
