import type { Metadata } from "next";
import { socialCard } from "@/infrastructure/socialCard";
import ContactLink from "@/components/ContactLink";
import LegalShell, { LegalSection } from "@/components/LegalShell";
import RouteLink from "@/components/RouteLink";
import { CONTACT_EMAIL } from "@/components/contactAddress";

const DESCRIPTION =
  "How VideoLens AI handles your media, what the server keeps for an hour, what it saves to your account, and what stays only in your browser.";

export const metadata: Metadata = {
  title: "Privacy",
  description: DESCRIPTION,
  alternates: { canonical: "/privacy" },
  ...socialCard({
    title: "Privacy · VideoLens AI",
    description: DESCRIPTION,
    path: "/privacy",
    image: "/og/privacy.png",
    alt: "VideoLens AI privacy: what happens to your video. It is deleted when the run finishes, the result is kept for about an hour, and your History stays in your browser.",
  }),
};

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy" subtitle="Effective November 14, 2026" current="privacy">
      <LegalSection heading="Media processing">
        Uploaded or downloaded media is used only to perform the requested analysis. Media is temporarily processed by our backend and Gemini, then deleted after the run finishes or fails.
      </LegalSection>
      <LegalSection
        heading="Information retained"
        paragraphs={[
          <>Our server keeps a run, its status and its analysis result for about one hour after the run starts, long enough to deliver the result to you, and then deletes it. If you are signed in, the result is also saved to your account, as described under Runs saved to your account.</>,
          <>When an app or AI assistant that uses our API asks for pictures of the media (a few video frames, or the slides of a post), those are kept for the same hour.</>,
          <>We also process a random client identifier, created in your browser, that scopes which runs your browser can see, plus limited operational logs needed for security and reliability. To count free runs, this browser also keeps a random device token that our server issues; it is not linked to you, and the server uses it only to count that device’s free runs each day.</>,
        ]}
      />
      <LegalSection
        heading="Your History"
        paragraphs={[
          <>This browser’s History (the titles, summaries, thumbnails and full results of your recent runs) is stored only in this browser, using its on-device storage (IndexedDB), and is never sent back to us. It keeps your 20 most recent runs and drops the oldest first.</>,
          <>Runs you make while signed in belong to that account. When you sign out they stay stored in this browser, hidden from History, and they come back when the same account signs in here again. On a shared computer, remove them under History while you are signed in.</>,
          <>If you are not signed in, this is the only place your results are kept. You can remove runs from it yourself under History: one at a time, or, when you are signed in, this browser’s copies of the saved runs listed there, all at once.</>,
          <>Clearing this site’s data in your browser removes it. Your browser may also clear it on its own: Safari, for example, can remove it after seven days without a visit unless VideoLens is added to your Home Screen.</>,
        ]}
      />
      {/* 50 runs and 30 days: wording approved by the owner, 2026-12-27 (docs/frontend/saved-history.md). */}
      <LegalSection
        heading="Runs saved to your account"
        paragraphs={[
          <>When you are signed in, every run that finishes is also saved to your account on our server: its title, a short summary, the full result, a small thumbnail image and, for a link, its address and what its page says about it (such as its title and who posted it). The media itself is never saved; it is still deleted when the run finishes.</>,
          <>A free account keeps your 50 most recent saved runs; when a newer one is saved, the oldest is deleted. Plus keeps all of them. When a Plus plan ends, everything stays for 30 days, and after that only the 50 most recent are kept. If you subscribe again within those 30 days, they all stay.</>,
          <>You can delete saved runs yourself at any time under History, one at a time or all at once. They are also deleted when the deletion of your account completes.</>,
          <>Runs made while signed out are not saved to an account, and neither are runs a free account made before we started saving them. Those stay only in the browser that made them.</>,
        ]}
      />
      {/* Draft for the owner's legal review. Follows what the online MCP server
          and the API allow (docs/mcp-online.md, "What a connected app gets"). */}
      <LegalSection
        heading="AI apps you connect"
        paragraphs={[
          <>You can connect an AI app, such as Claude, to your VideoLens account. Nothing is shared until you press Connect. A connected app can analyze the links you ask it about and gets the full result: the transcript, on-screen text, summary and notes and, if it asks for them, pictures from the video or post. It can also look up reels from public Instagram business and creator accounts.</>,
          <>It can search and open every run saved to your account, including the ones you made on this website or in our app: the full result, the link it came from, and who posted it. It can’t delete them. Runs it makes are saved to your account like your other runs.</>,
          <>The app receives your email address. If you signed in with Google, it can also receive your name and the link to your profile picture.</>,
          <>It can’t see runs that are only in your browser, your Gemini key or your payment details, and it can’t change your plan, create API keys or delete your account.</>,
          <>What an app has received is handled under its own provider’s policy, and we can’t take it back. You can disconnect an app on the <RouteLink className="text-link" href="/mcp">MCP page</RouteLink>; it can take up to an hour to lose access. Removing VideoLens inside the app does not end the access here.</>,
        ]}
      />
      <LegalSection heading="API keys">
        You can create API keys under Account for your own scripts and tools. Whoever holds a key can start runs on your account, get the results and pictures of runs made with that key for about an hour, and look up Instagram reels. They can also see your plan and when it renews, how many runs you have left and how many are saved, but they can’t open your saved runs. A key works until you revoke it under Account.
      </LegalSection>
      <LegalSection heading="Your own Gemini key">
        Your key is stored in this browser or app only. When you start a run, it is sent with that request, held in memory only until the run calls Gemini, and then discarded. It is never written to our database or logs.
      </LegalSection>
      <LegalSection
        heading="Signing in"
        paragraphs={[
          <>Signing in is optional; everything above works without it. If you sign in, our sign-in provider (Supabase) keeps your email address so it can send you one-time codes, and our server keeps a small account record: an internal identifier, your email, a personal workspace and the date you joined. It also keeps a count of the free runs your account has used each day.</>,
          <>If you continue with Google, Google also shares your name and a link to your profile picture, and our sign-in provider keeps them with your sign-in. We don’t use them, and our own server doesn’t save them.</>,
          <>If you create API keys, the server keeps each key’s name, its first few characters, when it was created, last used and revoked, and a one-way fingerprint of the key, never the key itself.</>,
          <>Your session is stored in this browser and is removed when you sign out. Signing out does not remove the runs this browser recorded for your account: they stay stored here, hidden from History until you sign in here again, as described under Your History. Signing in does not move this browser’s History or your own Gemini key out of this browser.</>,
          <>You can delete your account yourself at any time under Account. It stops working immediately, your API keys with it, and is held for 30 days so that you can restore it by signing in again with the same email; during that time the same email cannot start a new account.</>,
          <>Deletion completes within 30 days: the account record, its workspace, your API keys, your saved runs, any runs the server still holds for you, and your sign-in at our provider are then removed. Copies of your email address, and of your name and picture link if you used Google, can remain for up to about 7 days in our provider’s daily database backups and sign-in logs, and our hosting provider keeps server logs for at least 7 days, until they expire.</>,
          <>Deleting your account signs this browser out and removes the runs this browser recorded for your account from its History. It does not touch your Gemini key or runs made signed out, which stay in this browser until you remove them.</>,
        ]}
      />
      {/* Draft for the owner's legal review (docs/frontend/billing.md). */}
      <LegalSection
        heading="Payments"
        paragraphs={[
          <>Plus is optional. Payments are processed by Stripe; we never see or store your card number. You enter your card on Stripe’s own checkout page, and Stripe keeps its payment records under its own privacy policy.</>,
          <>For a Plus account our server keeps your Stripe customer and subscription IDs, your plan status and renewal date, a count of your runs each day, and a count of your extra runs each month.</>,
          <>Deleting your account first cancels any subscription immediately, with no refund for the rest of the period, and removes these billing records from our server when the deletion completes; Stripe keeps its customer record of your payments, as it needs to for invoices and tax.</>,
        ]}
      />
      <LegalSection heading="Third-party services">
        Media analysis uses Google Gemini; payments for Plus use Stripe. Public-link processing may contact the website hosting the submitted URL. Those providers process data under their own policies.
      </LegalSection>
      <LegalSection heading="Contact">
        {CONTACT_EMAIL ? (
          <>
            For questions about this policy or your data, write to us at <ContactLink email={CONTACT_EMAIL} />.
          </>
        ) : (
          "Our contact address isn’t set up yet. It will appear here and on the Contact page as soon as it works."
        )}
      </LegalSection>
    </LegalShell>
  );
}
