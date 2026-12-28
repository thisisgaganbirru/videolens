import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import LegalShell, { LegalSection } from "@/components/LegalShell";

const DESCRIPTION =
  "The terms for using VideoLens AI: what you may submit, prohibited use, your own Gemini key, the Plus plan, generated results and availability.";

export const metadata: Metadata = {
  title: "Terms",
  description: DESCRIPTION,
  alternates: { canonical: "/terms" },
  ...socialCard({
    title: "Terms · VideoLens AI",
    description: DESCRIPTION,
    path: "/terms",
    image: "/og/terms.png",
    alt: "The terms for using VideoLens AI.",
  }),
};

export default function TermsPage() {
  return (
    <LegalShell title="Terms" subtitle="Effective November 14, 2026" current="terms">
      <LegalSection heading="Permission to process">
        You may submit only media you own or are authorized to process. You are responsible for complying with copyright, privacy, contractual, and platform requirements.
      </LegalSection>
      <LegalSection heading="Prohibited use">
        Do not use the service to bypass access controls, process unlawful material, invade privacy, or overload the service. Private or login-only links are not guaranteed to work. We may limit, suspend or block access, including accounts and devices, that break these terms or put the service or other users at risk.
      </LegalSection>
      <LegalSection heading="Your own Gemini key">
        If you add your own Google Gemini API key, it is stored only in your browser and sent with your requests so we can run your analysis. We do not store it. You are responsible for keeping it safe, for all usage and charges on your Google account, and for complying with Google’s terms.
      </LegalSection>
      {/* Draft for the owner's legal review (docs/frontend/billing.md). */}
      <LegalSection
        heading="Plus"
        paragraphs={[
          <>Plus is a subscription, billed monthly or yearly, that renews automatically at the end of each period until you cancel. You can cancel at any time under Account, in Manage billing; you keep Plus until the end of the period you have paid for, and it does not renew after that.</>,
          <>The plan includes a set number of runs each day (UTC). Runs beyond that daily allowance are billed per run, at the price shown at checkout, on your next invoice, up to a fixed number of extra runs each calendar month; past that limit, extra runs stop until the next month, and the included runs still come back each day. Runs made in the app with your own Gemini key do not count toward the allowance. Runs made with a VideoLens API key, such as from an AI app, always count toward it and are never billed as extra runs.</>,
          <>Except where the law requires otherwise, we do not refund partial periods. If we change the price, we will tell you before your next renewal, and the new price applies from that renewal on.</>,
          <>Deleting your account cancels your subscription immediately; restoring the account within 30 days brings it back on the free plan, not on Plus.</>,
          <>On Plus every run is saved to your account until you delete it or the deletion of your account completes. A free account keeps its 50 most recent runs. When Plus ends, all your saved runs stay for 30 days; after that only the 50 most recent are kept. Payments are handled by Stripe.</>,
        ]}
      />
      <LegalSection heading="Generated results">
        Transcripts and analyses may contain errors. Review important output before relying on or publishing it.
      </LegalSection>
      <LegalSection heading="Availability">
        The service is provided without a guarantee of uninterrupted availability. Limits may be applied to protect capacity, cost, and other users.
      </LegalSection>
    </LegalShell>
  );
}
