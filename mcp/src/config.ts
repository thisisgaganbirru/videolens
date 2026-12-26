export interface Config {
  baseUrl: string;
  geminiApiKey: string;
  videolensApiKey: string | null;
}

export class ConfigError extends Error {}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Reads the server's settings from the environment. No message here may
 * contain a value: they end up in the MCP client's log.
 */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const geminiApiKey = env.GEMINI_API_KEY?.trim();
  if (!geminiApiKey) {
    throw new ConfigError(
      'GEMINI_API_KEY is required. Set it in this server\'s "env" block in your MCP client config ' +
        "(Claude Code, Cursor, etc.). Get a key from https://aistudio.google.com/apikey.",
    );
  }
  // fetch() quotes an invalid header value in its error, which would put the
  // key in tool output.
  if (!/^[\x21-\x7e]+$/.test(geminiApiKey)) {
    throw new ConfigError("GEMINI_API_KEY contains characters a key can't have.");
  }

  const videolensApiKey = env.VIDEOLENS_API_KEY?.trim() || null;
  if (videolensApiKey && !/^vl_live_[A-Za-z0-9_-]+$/.test(videolensApiKey)) {
    throw new ConfigError("VIDEOLENS_API_KEY doesn't look like a VideoLens key (they start with vl_live_).");
  }

  return { baseUrl: baseUrl(env.VIDEOLENS_API_BASE_URL), geminiApiKey, videolensApiKey };
}

function baseUrl(value: string | undefined): string {
  let url: URL;
  try {
    url = new URL(value?.trim() || "http://localhost:8000");
  } catch {
    throw new ConfigError("VIDEOLENS_API_BASE_URL is not a valid URL.");
  }
  // Both keys travel in headers, so never in clear text over a network.
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))) {
    throw new ConfigError("VIDEOLENS_API_BASE_URL must use https (http only for localhost).");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ConfigError("VIDEOLENS_API_BASE_URL must be a plain address, with no login, query or fragment.");
  }
  return url.href.replace(/\/+$/, "");
}
