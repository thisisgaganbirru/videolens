import type { Metadata } from "next";
import ConnectApp from "@/components/ConnectApp";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";

/* Where the sign-in service sends a person whose AI app asked to use their
 * account (docs/mcp-online.md). Reached only that way, so it is not linked,
 * listed or indexed. Same frame as the other standalone routes. */

export const metadata: Metadata = {
  title: "Connect an app",
  description: "Let an AI app use your VideoLens account.",
  robots: { index: false, follow: false },
};

export default function ConsentPage() {
  return (
    <div className="shell" data-view="legal">
      <RouteNav activeTab={null} />
      <main className="view-scroll" data-view="legal" aria-label="Connect an app">
        {/* Its own column (2026-12-27): a short approve or decline card, not a
            text page, so not .legal-page's full width or its Back-link top
            padding. Centred on the nav at 43.5rem, like Gemini key. */}
        <div className="consent-page">
          <ConnectApp />
        </div>
      </main>
      <SiteFooter />
      <RouteTabBar activeTab={null} />
    </div>
  );
}
