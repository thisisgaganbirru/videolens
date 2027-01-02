#!/usr/bin/env node
/**
 * Renders the link-preview images in public/og/ (1200x630 PNG, one per public
 * page) and the site-level fallback public/og.png.
 *
 *   npm run dev            # or `next build`: the fonts come from .next/
 *   node scripts/render-og.mjs                  # every image
 *   node scripts/render-og.mjs og/mcp.png       # only the ones named
 *
 * Not part of any build: the images are checked in, and this is run by hand
 * when their words change (the product name, a page's headline). The copy for
 * every card is in BOARDS below; keep it true to the page it previews.
 *
 * How: each board is an HTML page in the site's own look (paper, ink, the one
 * green; Newsreader headline, Hanken Grotesk UI), using the self-hosted font
 * files next/font wrote under .next/static/media, so no network is needed.
 * A headless Chrome screenshots it at 1200x630, scale factor 1, and sharp
 * (installed with Next, pinned in package.json overrides) quantises it to 255 colours without dithering,
 * which keeps each file around 30 KB. It uses Playwright's cached
 * chrome-headless-shell (`npx playwright install chromium-headless-shell`)
 * or any Chrome/Chromium named by CHROME_PATH (run headless).
 *
 * docs/frontend/seo-and-discovery.md, "Link-preview images".
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(frontendDir, "public");

/* The product name in one place, so a rename is one edit here plus a run. */
const NAME = "VideoLens AI";

const DEFAULT_CHIPS = ["TL;DR", "Notes", "Transcript", "On-screen"];

/** One card per public page. `out` is relative to public/. */
const BOARDS = [
  {
    out: "og.png",
    eyebrow: "Notes from short video",
    title: "Turn any short video into clean notes.",
    lede: "Paste a link or add a file. A transcript, the text on screen, a short summary and notes you can keep. Free to start, no account.",
    chips: DEFAULT_CHIPS,
  },
  {
    out: "og/home.png",
    eyebrow: "Notes from short video",
    title: "Turn any short video into a transcript and clean notes.",
    lede: "Paste a TikTok, Instagram or YouTube link, or add a file.",
    chips: DEFAULT_CHIPS,
  },
  {
    out: "og/app.png",
    eyebrow: "Analyze a video",
    title: "Paste a link. Get the notes.",
    lede: "A YouTube, TikTok or Instagram link, or an MP3, MP4 or MOV file. Free runs every day, no account needed.",
    chips: DEFAULT_CHIPS,
  },
  {
    out: "og/mcp.png",
    eyebrow: "MCP server",
    title: "Let your AI watch the video",
    lede: "Connect VideoLens to Claude, Cursor or Codex. Paste a link and ask: it answers from what was said and what was on screen.",
    chips: ["Claude Code", "Claude Desktop", "Cursor", "Codex"],
  },
  {
    out: "og/tiktok-transcript.png",
    eyebrow: "TikTok to text",
    title: "TikTok transcripts with on-screen text.",
    lede: "Paste a public TikTok link. You get what was said, the text shown on the video, a short summary and notes.",
    chips: DEFAULT_CHIPS,
  },
  {
    out: "og/instagram-reel-transcript.png",
    eyebrow: "Instagram to text",
    title: "Instagram Reels, as text and notes.",
    lede: "Public Reels, and carousels read slide by slide. No Instagram login needed.",
    chips: DEFAULT_CHIPS,
  },
  {
    out: "og/youtube-shorts-transcript.png",
    eyebrow: "YouTube to text",
    title: "YouTube Shorts, as a transcript and notes.",
    lede: "What was said and what was on screen, whether the video has captions or not.",
    chips: DEFAULT_CHIPS,
  },
  {
    /* No price on this card: it would outlive a price change. */
    out: "og/pricing.png",
    eyebrow: "Pricing",
    title: "Free to start. Plus when you need more.",
    lede: "Free runs every day. Plus adds more runs, longer videos, and keeps every result.",
    chips: ["Free", "Plus"],
  },
  {
    out: "og/privacy.png",
    eyebrow: "Privacy",
    title: "What happens to your video.",
    lede: "Your video is deleted when the run finishes. The server keeps the result for about an hour. Your History stays in your browser.",
    chips: [],
  },
  {
    out: "og/terms.png",
    eyebrow: "Terms",
    title: `The terms for using ${NAME}.`,
    lede: "What you may submit, your own Gemini key, the Plus plan, and what the results are.",
    chips: [],
  },
  {
    /* No email address on this card: none exists yet, and the page says so. */
    out: "og/contact.png",
    eyebrow: "Contact",
    title: "Questions, problems, feedback.",
    lede: "What to include when something goes wrong, and what you can do yourself under Account and History.",
    chips: [],
  },
];

function die(message) {
  console.error(`render-og: ${message}`);
  process.exit(1);
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache =
    process.platform === "win32"
      ? path.join(os.homedir(), "AppData", "Local", "ms-playwright")
      : process.platform === "darwin"
        ? path.join(os.homedir(), "Library", "Caches", "ms-playwright")
        : path.join(os.homedir(), ".cache", "ms-playwright");
  if (!existsSync(cache)) return null;
  /* The headless shell, newest first: it takes a screenshot and exits,
     where a full Chrome on Windows can hang after writing it. */
  const dirs = readdirSync(cache)
    .filter((d) => /^chromium_headless_shell-\d+$/.test(d))
    .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
  for (const dir of dirs) {
    for (const rel of [
      ["chrome-headless-shell-win64", "chrome-headless-shell.exe"],
      ["chrome-headless-shell-linux64", "chrome-headless-shell"],
      ["chrome-headless-shell-mac-arm64", "chrome-headless-shell"],
      ["chrome-headless-shell-mac-x64", "chrome-headless-shell"],
    ]) {
      const candidate = path.join(cache, dir, ...rel);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/* The @font-face rules next/font wrote, with their url()s pointed at the
   files on disk. Dev keeps the CSS in static/chunks, a build in static/css. */
function fontFaces() {
  const staticDir = path.join(frontendDir, ".next", "static");
  if (!existsSync(staticDir)) die("no .next/static: run `npm run dev` (open a page) or `next build` first");
  const faces = new Set();
  for (const sub of ["css", "chunks"]) {
    const dir = path.join(staticDir, sub);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
      const css = readFileSync(path.join(dir, file), "utf8");
      for (const rule of css.match(/@font-face\s*{[^}]*}/g) ?? []) {
        if (!/font-family:\s*['"]?(Hanken Grotesk|Newsreader)/.test(rule)) continue;
        faces.add(
          rule.replace(/url\(\.\.\/media\/([^)]+)\)/g, (_, name) => {
            const file = path.join(staticDir, "media", name);
            return `url("${pathToFileURL(file).href}")`;
          }),
        );
      }
    }
  }
  if (faces.size === 0) die("no Hanken Grotesk / Newsreader @font-face found under .next/static");
  return [...faces].join("\n");
}

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function boardHtml(board, faces) {
  const chips = board.chips
    .map((chip, i) => `<li class="chip${i === 0 ? " chip--on" : ""}">${escape(chip)}</li>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${faces}
html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:#F6F4EE;color:#15161A}
body{position:relative;font-family:"Hanken Grotesk",sans-serif;-webkit-font-smoothing:antialiased}
.ring,.disc,.dot{position:absolute;border-radius:50%;box-sizing:border-box}
.ring{left:900px;top:-115px;width:410px;height:410px;border:2px solid #E2DED3}
.disc{left:1020px;top:40px;width:200px;height:200px;background:#15161A}
.dot{left:1083px;top:103px;width:74px;height:74px;background:#3FB950}
.card{position:absolute;left:72px;top:60px;right:72px;bottom:60px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:16px;font-size:28px;font-weight:600;letter-spacing:-0.01em}
.brand svg{width:38px;height:38px}
.eyebrow{margin:38px 0 0;font-size:18px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#1A7F37}
h1{margin:12px 0 0;max-width:840px;font-family:"Newsreader",serif;font-weight:400;font-size:86px;line-height:1.04;letter-spacing:-0.02em;text-wrap:balance}
.lede{margin:30px 0 0;max-width:720px;font-size:25px;line-height:1.45;color:#5E5F68;text-wrap:pretty}
ul{display:flex;gap:12px;margin:32px 0 0;padding:0;list-style:none}
.chip{padding:8px 20px;border-radius:999px;background:#EDEAE0;font-size:21px;font-weight:500}
.chip--on{background:#DAFBE1;color:#116329}
</style></head><body>
<div class="ring"></div><div class="disc"></div><div class="dot"></div>
<div class="card">
<div class="brand"><svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="11.25" fill="none" stroke="#15161A" stroke-width="2.25"/><circle cx="13" cy="13" r="5" fill="#1A7F37"/></svg>${escape(NAME)}</div>
<p class="eyebrow">${escape(board.eyebrow)}</p>
<h1>${escape(board.title)}</h1>
<p class="lede">${escape(board.lede)}</p>
${chips ? `<ul>${chips}</ul>` : ""}
</div></body></html>`;
}

const only = process.argv.slice(2);
const boards = only.length ? BOARDS.filter((b) => only.includes(b.out)) : BOARDS;
if (boards.length === 0) die(`no board named ${only.join(", ")}; see BOARDS`);

const chrome = findChrome();
if (!chrome || !existsSync(chrome)) die("no Chrome/Chromium found: set CHROME_PATH");
const faces = fontFaces();
const work = mkdtempSync(path.join(os.tmpdir(), "videolens-og-"));

try {
  for (const board of boards) {
    const html = path.join(work, "board.html");
    const raw = path.join(work, "raw.png");
    writeFileSync(html, boardHtml(board, faces));
    execFileSync(
      chrome,
      [
        ...(process.env.CHROME_PATH ? ["--headless=new"] : []),
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--window-size=1200,630",
        "--virtual-time-budget=3000",
        `--user-data-dir=${path.join(work, "profile")}`,
        `--screenshot=${raw}`,
        pathToFileURL(html).href,
      ],
      { stdio: "ignore", timeout: 60_000 },
    );
    const out = path.join(publicDir, board.out);
    mkdirSync(path.dirname(out), { recursive: true });
    await sharp(raw)
      .extract({ left: 0, top: 0, width: 1200, height: 630 })
      .png({ palette: true, colors: 255, dither: 0, compressionLevel: 9 })
      .toFile(out);
    const meta = await sharp(out).metadata();
    if (meta.width !== 1200 || meta.height !== 630) die(`${board.out} is ${meta.width}x${meta.height}`);
    console.log(`render-og: ${board.out} 1200x630`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
