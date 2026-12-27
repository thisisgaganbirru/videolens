import type { SourceMetadata, VideoAnalysis } from "@/domain/entities";

/** Built-in sample analysis for `/app`'s "See a sample result" preview.
 *  Matches the landing page's SampleResult card so the transition from `/` to
 *  `/app` feels cohesive, works offline, and never spends a free run. */
export const SAMPLE_ANALYSIS: VideoAnalysis = {
  title: "A week of lunches, cooked in one hour",
  summary:
    "One Sunday session of cooking covers a week of lunches.\n\n" +
    "Cook one grain, one protein and two vegetables at the same time, then box them up and keep the sauces separate so nothing goes soggy by Thursday.",
  markdown: [
    "### Core method",
    "",
    "> Cook components, not meals.",
    "",
    "- **One grain:** start a pot of rice first because it takes the longest (~35 min).",
    "- **One protein:** roast spiced chickpeas on a single sheet pan while the rice cooks.",
    "- **Two vegetables:** roast broccoli and bell peppers on a second tray during the last 20 minutes.",
    "",
    "### Storage & assembly",
    "",
    "- Let everything cool for 10 minutes before sealing containers so steam doesn't soften the vegetables.",
    "- Keep dressing and sauces in small separate jars and pour right before eating.",
    "- Swap the sauce mid-week (tahini-lemon Mon–Wed, chili-garlic Thu–Fri) so the same base tastes different.",
  ].join("\n"),
  transcript:
    "Here is how I cook a whole week of lunches in about an hour. Start the rice first, because it takes the longest. While it cooks, the chickpeas go in the oven with olive oil, cumin and salt. With twenty minutes left, slide in a tray of broccoli and bell peppers. Let everything cool before boxing it up, and always keep the sauces separate until you eat.",
  transcript_segments: [
    {
      start_seconds: 0,
      end_seconds: 7,
      text: "Here is how I cook a whole week of lunches in about an hour.",
    },
    {
      start_seconds: 7,
      end_seconds: 15,
      text: "Start the rice first, because it takes the longest.",
    },
    {
      start_seconds: 15,
      end_seconds: 26,
      text: "While it cooks, the chickpeas go in the oven with olive oil, cumin and salt.",
    },
    {
      start_seconds: 26,
      end_seconds: 38,
      text: "With twenty minutes left, slide in a tray of broccoli and bell peppers.",
    },
    {
      start_seconds: 38,
      end_seconds: 52,
      text: "Let everything cool before boxing it up, and always keep the sauces separate until you eat.",
    },
  ],
  screen_text:
    "SUNDAY PREP · 60 MIN\nRice · chickpeas · broccoli · peppers\n400°F / 200°C · 20 MIN\nKeep sauces separate",
  screen_text_segments: [
    {
      start_seconds: 3,
      end_seconds: 9,
      text: "SUNDAY PREP · 60 MIN",
    },
    {
      start_seconds: 21,
      end_seconds: 30,
      text: "Rice · chickpeas · broccoli · peppers",
    },
    {
      start_seconds: 31,
      end_seconds: 39,
      text: "400°F / 200°C · 20 MIN",
    },
    {
      start_seconds: 44,
      end_seconds: 51,
      text: "Keep sauces separate",
    },
  ],
};

export const SAMPLE_SOURCE_METADATA: SourceMetadata = {
  platform: "youtube",
  source_url: "",
  title: "Sunday Lunch Prep in 60 Minutes (Sample)",
  uploader: "Sample kitchen",
  description:
    "Built-in sample preview so you can explore TL;DR, Notes, Transcript, On-screen text, Copy, Share, and Download without using a run.",
};
