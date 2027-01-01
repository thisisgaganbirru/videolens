import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import ContactLink from "@/components/ContactLink";
import LegalShell, { LegalSection } from "@/components/LegalShell";
import RouteLink from "@/components/RouteLink";
import { CONTACT_EMAIL } from "@/components/contactAddress";

const DESCRIPTION = "How to get in touch about VideoLens AI: questions, problems, feedback and privacy requests.";

export const metadata: Metadata = {
  title: "Contact",
  description: DESCRIPTION,
  alternates: { canonical: "/contact" },
  /* Its own card, so a shared /contact link does not preview as the home
     page (2026-12-27). Neither the card nor its alt names an email address:
     there is none yet. */
  ...socialCard({
    title: "Contact · VideoLens AI",
    description: DESCRIPTION,
    path: "/contact",
    image: "/og/contact.png",
    alt: "Contact VideoLens AI. Questions, problems, feedback.",
  }),
};

export default function ContactPage() {
  return (
    <LegalShell title="Contact" subtitle="Questions, problems, feedback or privacy requests." current="contact">
      <LegalSection heading="Email">
        {CONTACT_EMAIL ? (
          <>
            Write to us at <ContactLink email={CONTACT_EMAIL} />.
          </>
        ) : (
          "Our email address is coming soon. It isn’t set up yet, so we can’t receive messages for now. It will appear here as soon as it works."
        )}
      </LegalSection>
      <LegalSection heading="Reporting a problem">
        It helps to include the link you tried or the type of file, what you expected, the message you saw, and the device and browser you were using. Never send us your Gemini key, an API key or a sign-in code.
      </LegalSection>
      <LegalSection heading="Your account and data">
        You can do most things without writing to us. Under{" "}
        <RouteLink className="text-link" href="/app?view=account">
          Account
        </RouteLink>{" "}
        you can manage your plan or delete your account, and under{" "}
        <RouteLink className="text-link" href="/app?view=history">
          History
        </RouteLink>{" "}
        you can remove your runs. The{" "}
        <RouteLink className="text-link" href="/privacy">
          Privacy page
        </RouteLink>{" "}
        explains what we keep and for how long.
      </LegalSection>
    </LegalShell>
  );
}
