/* Which apps may be given access to a VideoLens account, by the address the
   answer goes back to. Any app can register itself with the sign-in service
   under any name, "Claude" included, so the name proves nothing; where the
   access is delivered does. Everything else is refused on `/oauth/consent`.
   See docs/mcp-online.md, "Who can be connected". */

export type ConnectingApp = "claude" | "this-computer";

/** Fixed, from https://claude.com/docs/connectors/building/authentication. */
const CLAUDE_RETURN = "https://claude.ai/api/mcp/auth_callback";

export function connectingApp(returnTo: string): ConnectingApp | null {
  let url: URL;
  try {
    url = new URL(returnTo);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  if (url.origin + url.pathname === CLAUDE_RETURN) return "claude";
  /* Claude Code listens on this computer, on a port that changes. */
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  return url.protocol === "http:" && local && url.pathname === "/callback" ? "this-computer" : null;
}
