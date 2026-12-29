/* Picking the link out of what someone pasted into the Analyze field
   (2026-12-27). Pure: no I/O, no React, no imports, so the form and a test
   script can both run it.

   People paste two things the old check refused:
   - a link without its scheme ("instagram.com/reel/abc",
     "www.youtube.com/watch?v=x"), which gets https:// in front;
   - a link inside other text, such as a share caption ("Watch this!
     https://youtu.be/abc."), which is picked out, with the punctuation the
     sentence put after it taken off.

   Only http and https come out of here. A token that starts with another
   scheme (javascript:, file:, ftp:, data:, ...) is never turned into a link,
   not even by putting https:// in front of the rest of it. The server checks
   every link again, including its SSRF guard; this only decides what to send
   and what to show in the field. */

export type MediaLinkResult =
  | { ok: true; url: string }
  /* `empty`: nothing typed. `scheme`: only links of another kind were found.
     `none`: no link at all. */
  | { ok: false; reason: "empty" | "scheme" | "none" };

/* A full http(s) link: from the scheme to the first character no link can
   contain unescaped. Straight and curly quotes and angle brackets end it, so
   `"https://x.com/a"` and `<https://x.com/a>` come out without them. */
const FULL_LINK = /https?:\/\/[^\s<>"`“”‘’«»]+/gi;

/* A token that names its own scheme ("javascript:", "ftp://"). Letters,
   digits, + and - only: a dot is not allowed, so "www.youtube.com:443/x" is a
   host with a port, not a scheme. */
const SCHEME = /^[a-z][a-z0-9+-]*:/i;

/* A host written without a scheme: labels of letters, digits and hyphens,
   joined by dots, ending in a letters-only label of two or more, with an
   optional port. */
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?$/i;

/* What a sentence or a wrapper can leave stuck to the end of a link. */
const TRAILING = new Set([".", ",", ";", ":", "!", "?", "'", '"', "’", "”", "»", "…", ")", "]", "}", ">"]);
/* ... and to the start of a bare one. */
const LEADING = new Set(["(", "[", "{", "<", "'", '"', "‘", "“", "«"]);
const CLOSES: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function count(text: string, char: string): number {
  let n = 0;
  for (const c of text) if (c === char) n += 1;
  return n;
}

/** The link with whatever a sentence left after it removed. A closing
 *  bracket stays when it closes one opened inside the link
 *  (`/wiki/Foo_(bar)`), and goes when it closes one from the text around it
 *  (`(see https://x.com/a)`). */
function trimEnd(link: string): string {
  let out = link;
  while (out.length > 0) {
    const last = out[out.length - 1];
    if (!TRAILING.has(last)) break;
    const opener = CLOSES[last];
    if (opener && count(out, opener) >= count(out, last)) break;
    out = out.slice(0, -1);
  }
  return out;
}

function trimStart(token: string): string {
  let out = token;
  while (out.length > 0 && LEADING.has(out[0])) out = out.slice(1);
  return out;
}

/** A parsed http(s) URL with a host, or null. */
function asHttpUrl(candidate: string): string | null {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    return candidate;
  } catch {
    return null;
  }
}

/** The first full http(s) link in the text. It has to start a word or follow
 *  punctuation: "xhttps://" or ".../https://" inside another token (a link of
 *  another scheme, say) does not count. */
function firstFullLink(text: string): string | null {
  for (const match of text.matchAll(FULL_LINK)) {
    const before = match.index > 0 ? text[match.index - 1] : "";
    if (/[a-z0-9/]/i.test(before)) continue;
    const url = asHttpUrl(trimEnd(match[0]));
    if (url) return url;
  }
  return null;
}

/** The first word that is a link without its scheme. It needs a path, query
 *  or fragment after the host, or a `www.` host: "hello.world" and "e.g." are
 *  words, "instagram.com/reel/abc" and "www.youtube.com" are links. A word
 *  that names another scheme, or has an @ before its host, is never one. */
function firstBareLink(text: string): { url: string | null; refusedScheme: boolean } {
  let refusedScheme = false;
  for (const word of text.split(/\s+/)) {
    const token = trimEnd(trimStart(word));
    if (!token) continue;
    if (SCHEME.test(token)) {
      /* "https://" on its own, or "http:/x", is a broken link, not one of
         another kind. */
      if (!/^https?:/i.test(token)) refusedScheme = true;
      continue;
    }
    const cut = token.search(/[/?#]/);
    const host = cut === -1 ? token : token.slice(0, cut);
    if (!HOST.test(host)) continue;
    if (cut === -1 && !/^www\./i.test(host)) continue;
    const url = asHttpUrl(`https://${token}`);
    if (url) return { url, refusedScheme };
  }
  return { url: null, refusedScheme };
}

/** The link to analyze in what was pasted: the first full http(s) link if
 *  there is one, else the first link written without its scheme (sent as
 *  https), else the reason there is none. */
export function parseMediaLink(input: string): MediaLinkResult {
  const text = input.trim();
  if (!text) return { ok: false, reason: "empty" };

  const full = firstFullLink(text);
  if (full) return { ok: true, url: full };

  const bare = firstBareLink(text);
  if (bare.url) return { ok: true, url: bare.url };

  return { ok: false, reason: bare.refusedScheme ? "scheme" : "none" };
}
