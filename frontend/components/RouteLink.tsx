"use client";

import type { AnchorHTMLAttributes, MouseEvent } from "react";
import Link from "next/link";
import { isPlainLeftClick } from "@/components/navClick";
import { noteInAppNavigation } from "@/application/backNavigation";

/* A link to another page of the site: the footer, the More sheet's page
 * rows, and the text links to Privacy, Terms, Contact or an app tab.
 *
 * `next/link` by default, so going from one page to another keeps the page
 * loaded (no full reload, 2026-12-27). `prefetch={false}`: these links are on
 * every page and rarely used, so they are fetched on click, not in advance.
 *
 * `plain` gives an ordinary `<a>` instead. Only /offline sets it, through
 * `SiteFooter` and `BottomTabBar`: that page is served by the service worker
 * with the network down, so it must not depend on the client router.
 *
 * A plain left-click also tells `backNavigation` that the page it opens was
 * reached from inside the app, for the Back link on Privacy and Terms.
 */
type RouteLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  /** A document load (plain `<a>`) instead of a client-side navigation. */
  plain?: boolean;
};

export default function RouteLink({ href, plain = false, onClick, ...rest }: RouteLinkProps) {
  if (plain) return <a href={href} onClick={onClick} {...rest} />;

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented && isPlainLeftClick(event)) noteInAppNavigation(href);
  };

  return <Link href={href} prefetch={false} onClick={handleClick} {...rest} />;
}
