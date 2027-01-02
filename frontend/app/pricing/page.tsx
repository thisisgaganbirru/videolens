import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { socialCard } from "@/infrastructure/socialCard";
import PricingPlans from "@/components/PricingPlans";
import RouteLink from "@/components/RouteLink";
import RouteNav from "@/components/RouteNav";
import RouteTabBar from "@/components/RouteTabBar";
import SiteFooter from "@/components/SiteFooter";
import { ACCOUNT_FREE_RUNS_PER_DAY, FREE_SAVED_RUNS } from "@/application/accountAllowance";
import "./pricing.css";

/* Hallmark · theme: editorial (tokens.css) · macrostructure: two plans, then questions
 *
 * `/pricing`: what is free, what Plus costs and adds. The plans are
 * `PricingPlans` (client: the server's numbers, and the button for whoever is
 * reading). Where each claim comes from: docs/frontend/pricing-page.md. */

const DESCRIPTION =
  "What VideoLens AI costs: free runs every day, and the Plus plan with more runs, longer videos and every result saved.";

export const metadata: Metadata = {
  title: "Pricing",
  description: DESCRIPTION,
  alternates: { canonical: "/pricing" },
  ...socialCard({
    title: "Pricing · VideoLens AI",
    description: DESCRIPTION,
    path: "/pricing",
    image: "/og/pricing.png",
    alt: "VideoLens AI pricing. Free to start. Plus when you need more.",
  }),
};

const link = (href: string, text: string) => (
  <RouteLink className="text-link" href={href}>
    {text}
  </RouteLink>
);

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    // docs/backend/free-runs.md (UTC day; refunded when a link run is
    // turned away before analysis, not on every failure).
    q: "What counts as a run?",
    a: "One video, audio file or carousel you analyze. If a link can’t be downloaded or the video is too long, the run isn’t counted. The daily number starts again at midnight UTC.",
  },
  {
    // docs/backend/byok.md, GET /api/limits (signed_in_byok), /terms.
    q: "Can I use my own Gemini key instead?",
    a: (
      <>
        Yes, on either plan. Runs in the app on {link("/app?view=api-key", "your own key")} don’t count toward the daily
        number, and Google’s prices and limits for that key apply. Signed in, your key also lets you send longer videos
        without Plus.
      </>
    ),
  },
  {
    // docs/backend/billing.md: billed on success only; API-key runs never become extra runs; the monthly cap.
    q: "Can extra runs surprise me on the bill?",
    a: "Only runs you start past the daily number are billed, each one after it finishes, and they stop at a fixed number a month. Runs started by a connected AI app never become extra runs.",
  },
  {
    // /terms "Plus", docs/backend/saved-history.md.
    q: "What happens if I cancel?",
    a: (
      <>
        You keep Plus until the end of the period you paid for. Your saved runs all stay for 30 more days, then your
        account keeps the newest {FREE_SAVED_RUNS}. The details are in {link("/terms", "Terms")}.
      </>
    ),
  },
];

export default function PricingPage() {
  return (
    <div className="shell" data-view="pricing">
      <RouteNav
        activeTab={null}
        signedOutLabel={`Get ${ACCOUNT_FREE_RUNS_PER_DAY} free runs`}
        signedOutShortLabel="Sign up free"
      />

      <main className="view-scroll" data-view="pricing" aria-labelledby="pricing-title">
        <div className="pricing">
          <h1 id="pricing-title" className="pricing__title">
            {/* Breaks between the sentences, not inside one. */}
            <span>Free to start.</span> <span>Plus when you need more.</span>
          </h1>
          <PricingPlans />
          <section className="pricing__questions" aria-labelledby="pricing-faq-title">
            <h2 id="pricing-faq-title" className="pricing__h2">
              Questions
            </h2>
            <div className="faq-list">
              {QUESTIONS.map(({ q, a }) => (
                <details key={q}>
                  <summary>
                    {q}
                    <ChevronDown aria-hidden="true" />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>
      </main>

      <SiteFooter current="pricing" />
      <RouteTabBar activeTab={null} />
    </div>
  );
}
