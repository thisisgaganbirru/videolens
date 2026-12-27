/* Pre-paint session stamp (2026-11-14). The one other file that knows where
   the identity provider keeps its session: `authSession.ts` uses
   `providerStorageKey` for the same key, so the two cannot drift.

   The prerendered /app cannot know whether someone is signed in, and the
   provider only loads after hydration. `data-session` on <html> lets CSS act
   on "a session is stored here" before then (today: the Gemini key page's
   held sign-in line, which a signed-in visit never shows). Only presence is
   read; the token never leaves storage. A stored session may turn out to be
   expired, so this is a hint, never a statement of who is signed in.

   Since 2026-12-27 it also routes: it runs before the landing redirect
   (app/layout.tsx), which sends a browser visit to `/` on to `/app` when the
   attribute is there (application/landingRedirect.ts). An expired session
   only costs that hop; `/app` never sends anyone back to `/`. */

export const SESSION_ATTRIBUTE = "data-session";

/** Set when Google sign-in starts here, cleared when its answer is read
 *  (`authSession.ts` owns its life; it lives here so the pre-paint stamp
 *  below can read the same key). */
export const GOOGLE_PENDING_KEY = "videolens-google-signin-pending";

/** supabase-js's own default storage key for a project URL. */
export function providerStorageKey(url: string): string {
  let ref = "default";
  try {
    ref = new URL(url).hostname.split(".")[0] || ref;
  } catch {
    /* an invalid URL fails at load, where it is reported */
  }
  return `sb-${ref}-auth-token`;
}

/* Read as two literal `process.env.NEXT_PUBLIC_*` expressions so Next inlines
   them; with sign-in unconfigured the script is empty and stamps nothing. */
const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const key = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();

export const SESSION_INIT_SCRIPT =
  url && key
    ? `(function(){try{if(localStorage.getItem(${JSON.stringify(
        providerStorageKey(url)
      )}))document.documentElement.setAttribute(${JSON.stringify(SESSION_ATTRIBUTE)},"");}catch(e){}})();`
    : "";

/* The full-screen sign-in page (2026-12-27, owner): signed out on
   `/app?view=account` the page has no menu, footer or dock. The prerendered
   /app is Analyze with its chrome, and who is signed in is known only after
   hydration, so `data-sign-in-page` on <html> lets CSS take the chrome away
   (and the prerendered Analyze with it, and paint the page's own background)
   from the first frame. It is stamped on the tool's document with
   `view=account` when sign-in is configured and no session is stored here,
   except on a Google return that this browser started (`code` with the
   pending marker): that one is about to be signed in, and the green page
   would flash at them. A Google refusal (`error=`) is stamped: it is shown
   on the sign-in page.

   After that the Account panel owns the attribute (`useSignInPageFrame`):
   kept while its own reads are pending, then set or removed by what they
   say, and removed when the panel goes. A hint, like `data-session`: a
   server with sign-in off takes the page back to the ordinary panel. */
export const SIGN_IN_PAGE_ATTRIBUTE = "data-sign-in-page";

export const SIGN_IN_PAGE_INIT_SCRIPT =
  url && key
    ? `(function(){try{var l=window.location,p=l.pathname,q=new URLSearchParams(l.search);
if((p==="/app"||p==="/app/"||p==="/app.html")&&q.get("view")==="account"&&!localStorage.getItem(${JSON.stringify(
        providerStorageKey(url)
      )})&&!(q.has("code")&&localStorage.getItem(${JSON.stringify(GOOGLE_PENDING_KEY)})))document.documentElement.setAttribute(${JSON.stringify(
        SIGN_IN_PAGE_ATTRIBUTE
      )},"");}catch(e){}})();`
    : "";

/** Whether the stamp is on <html> now (the Account panel's first render). */
export function signInPageStamped(): boolean {
  return typeof document !== "undefined" && document.documentElement.hasAttribute(SIGN_IN_PAGE_ATTRIBUTE);
}

/** Sets or removes the stamp. */
export function stampSignInPage(on: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.toggleAttribute(SIGN_IN_PAGE_ATTRIBUTE, on);
}
