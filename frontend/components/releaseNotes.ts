/* One plain line per version for the Releases page: what changed, for the
 * person using the app. `/api/releases` carries no release text, and GitHub's
 * own notes are pull request titles, so the lines are written here by hand.
 *
 * Every version bump in package.json adds its line here, in the same pull
 * request. A version without one still shows (see VersionLogPanel). */
export const RELEASE_NOTES: Readonly<Record<string, string>> = {
  "2.5.0": "Notes link to the tools, courses and articles a video names.",
  "2.4.0": "Instagram carousel posts: the text from every slide, with its picture.",
  "2.3.1": "Sign-in works again in the Android app.",
  "2.3.0": "You can sign in with Google.",
  "2.2.0": "A new look for the website and the Android app.",
  "2.1.2": "Upkeep behind the scenes.",
  "2.1.1": "A run tries again by itself when Gemini is busy.",
};
