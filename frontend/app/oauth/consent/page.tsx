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
        <div className="legal-page">
          <ConnectApp />
        </div>
      </main>
      <SiteFooter />
      <RouteTabBar activeTab={null} />
    </div>
  );
}
