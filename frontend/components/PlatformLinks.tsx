import Link from "next/link";
import { ArrowRight } from "lucide-react";

/* The three platform pages as link cards (2026-12-27). Shared by the
 * platform pages' "Also works with" and the home page's "Works with", in a
 * module of its own so the home page does not import PlatformPage (and with
 * it the example card's client code). Styles: `.landing-links` and
 * `.landing-link` in app/landing.css. */

export type Platform = "tiktok" | "instagram" | "youtube";

export const PLATFORM_PAGES: { platform: Platform; href: string; title: string; text: string }[] = [
  {
    platform: "tiktok",
    href: "/tiktok-transcript",
    title: "TikTok transcript",
    text: "What was said, plus the captions and labels on the video.",
  },
  {
    platform: "instagram",
    href: "/instagram-reel-transcript",
    title: "Instagram Reel transcript",
    text: "Reels, and carousels read slide by slide.",
  },
  {
    platform: "youtube",
    href: "/youtube-shorts-transcript",
    title: "YouTube Shorts transcript",
    text: "Shorts and other short videos, with or without captions.",
  },
];

/** One link card: a bold name, a line under it, an arrow. The whole card is
 *  the link, so its name is the link text. Without `text` it is the short
 *  card (home "Works with", 2026-12-27): the name alone, centred on the arrow. */
export function MoreLink({ href, title, text }: { href: string; title: string; text?: string }) {
  return (
    <li>
      <Link href={href} className={text ? "landing-link" : "landing-link landing-link--short"}>
        <span>
          <b>{title}</b>
          {text ? <span>{text}</span> : null}
        </span>
        <ArrowRight aria-hidden="true" />
      </Link>
    </li>
  );
}
