import type { Metadata } from "next";
import { SITE_NAME } from "./siteOrigin";

/* The link-preview card (Open Graph and Twitter) for one page (2026-12-27).
 *
 * Next replaces a nested metadata object rather than merging it: a page that
 * sets `openGraph` loses the layout's `siteName`, `type` and image, and one
 * that sets only a title keeps the layout's `og:url`, so every page claimed
 * to be the home page. Every public page therefore builds both objects here,
 * whole, with its own title, description, address and image.
 *
 * `og:title` does not get the `%s · VideoLens AI` title template, so `title`
 * is passed in full. `path` is optional: the 404 page leaves it out, because
 * a not-found document is not at any one address.
 *
 * The images are static 1200x630 PNGs in `public/og/` (the static export
 * cannot serve a runtime image route). How they are made, and how to remake
 * them when the product name changes: docs/frontend/seo-and-discovery.md,
 * "Link-preview images". */

export const SOCIAL_IMAGE_WIDTH = 1200;
export const SOCIAL_IMAGE_HEIGHT = 630;

export type SocialCard = {
  title: string;
  description: string;
  /** Site-relative address, resolved against `metadataBase`. Omit for 404. */
  path?: string;
  /** Site-relative image path under public/. */
  image: string;
  /** What the image says, for people who cannot see it. */
  alt: string;
};

export function socialCard({ title, description, path, image, alt }: SocialCard): Pick<
  Metadata,
  "openGraph" | "twitter"
> {
  return {
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title,
      description,
      ...(path ? { url: path } : {}),
      images: [{ url: image, width: SOCIAL_IMAGE_WIDTH, height: SOCIAL_IMAGE_HEIGHT, alt }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: image, alt }],
    },
  };
}
