export interface Config {
  baseUrl: string;
  videolensApiKey: string;
  waitSeconds: number;
}

export class ConfigError extends Error {}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Reads the server's settings from the environment. No message here may
 * contain a value: they end up in the MCP client's log.
 */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const videolensApiKey = env.VIDEOLENS_API_KEY?.trim();
  if (!videolensApiKey) {
    throw new ConfigError(
      "VIDEOLENS_API_KEY is required. Sign in to VideoLens, create an API key under Account, and set it in this " +
        'server\'s "env" block in your MCP client config (Claude Code, Cursor, etc.).',
    );
  }
  // Also keeps out characters fetch() would quote, key included, in an error
  // the model sees.
  if (!/^vl_live_[A-Za-z0-9_-]+$/.test(videolensApiKey)) {
    throw new ConfigError("VIDEOLENS_API_KEY doesn't look like a VideoLens key (they start with vl_live_).");
  }

  return {
    baseUrl: apiBaseUrl(env.VIDEOLENS_API_BASE_URL || "http://localhost:8000"),
    videolensApiKey,
    // Matches the backend's WORKER_JOB_TIMEOUT_SECONDS default: no point
    // waiting longer than the worker itself would before giving up on a job.
    waitSeconds: Number(env.VIDEOLENS_POLL_TIMEOUT_SECONDS ?? 600),
  };
}

export function apiBaseUrl(value: string): string {
  return checkedUrl("VIDEOLENS_API_BASE_URL", value).href.replace(/\/+$/, "");
}

/** An https address (http only for localhost) with nothing but a host and path. */
export function checkedUrl(name: string, value: string): URL {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ConfigError(`${name} is not a valid URL.`);
  }
  // Credentials travel to these addresses, so never in clear text over a network.
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))) {
    throw new ConfigError(`${name} must use https (http only for localhost).`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ConfigError(`${name} must be a plain address, with no login, query or fragment.`);
  }
  return url;
}
