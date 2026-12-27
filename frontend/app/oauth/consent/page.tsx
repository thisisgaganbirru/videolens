import type { Metadata } from "next";
import { BrandMark } from "@/components/AppNav";
import ConnectApp from "@/components/ConnectApp";
import "./consent.css";

/* Where the sign-in service sends a person whose AI app asked to use their
 * account (docs/mcp-online.md). Reached only that way, so it is not linked,
 * listed or indexed. No menu, tab bar or site footer: it is one decision, and
 * a menu there only offers ways to lose the request. A phone gets a bar with
 * the name and a full page; a wide window gets a card (consent.css). */

export const metadata: Metadata = {
  title: "Connect an app",
  description: "Let an AI app use your VideoLens account.",
  robots: { index: false, follow: false },
};

export default function ConsentPage() {
  return (
    <div className="shell">
      <header className="consent-bar">
        <span className="brand">
          <BrandMark />
          videolens
        </span>
      </header>
      <div className="consent">
        <main className="consent-body" aria-label="Connect an app">
          <ConnectApp />
        </main>
        {/* New tabs, so reading either one doesn't lose the request. */}
        <footer className="consent-foot">
          <a href="/privacy" target="_blank" rel="noopener">
            Privacy
          </a>
          <a href="/terms" target="_blank" rel="noopener">
            Terms
          </a>
        </footer>
      </div>
    </div>
  );
}
