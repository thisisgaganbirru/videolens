import type { Metadata } from "next";
import ConnectApp from "@/components/ConnectApp";
import "./consent.css";

/* Where the sign-in service sends a person whose AI app asked to use their
 * account (docs/mcp-online.md). Reached only that way, so it is not linked,
 * listed or indexed. No top bar, tab bar or site footer: it opens as a pop-up
 * for one decision, and a menu there only offers ways to lose the request. */

export const metadata: Metadata = {
  title: "Connect an app",
  description: "Let an AI app use your VideoLens account.",
  robots: { index: false, follow: false },
};

export default function ConsentPage() {
  return (
    <div className="shell">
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
