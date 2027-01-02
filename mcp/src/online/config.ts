import { apiBaseUrl, checkedUrl, ConfigError } from "../config.js";

export interface OnlineConfig {
  port: number;
  /** This server's address as people enter it in Claude. Tokens must be issued for exactly this. */
  resource: URL;
  /** The sign-in service (Supabase Auth): whose tokens are accepted. */
  issuer: string;
  apiBaseUrl: string;
  /** Shared with the VideoLens API only. */
  serviceSecret: string;
  waitSeconds: number;
}

/** No message here may contain a value: they end up in the host's log. */
export function loadOnlineConfig(env: NodeJS.ProcessEnv): OnlineConfig {
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new ConfigError(`${name} is required.`);
    return value;
  };

  const resource = checkedUrl("MCP_PUBLIC_URL", required("MCP_PUBLIC_URL"));
  if (resource.pathname !== "/mcp") throw new ConfigError("MCP_PUBLIC_URL must end in /mcp.");
  const serviceSecret = required("MCP_SERVICE_SECRET");
  if (serviceSecret.length < 32) throw new ConfigError("MCP_SERVICE_SECRET must be at least 32 characters.");

  return {
    port: Number(env.PORT || 8080),
    resource,
    issuer: checkedUrl("AUTH_ISSUER", required("AUTH_ISSUER")).href.replace(/\/+$/, ""),
    apiBaseUrl: apiBaseUrl(required("VIDEOLENS_API_BASE_URL")),
    serviceSecret,
    // Claude gives up on a tool call after 240 seconds.
    waitSeconds: Number(env.VIDEOLENS_POLL_TIMEOUT_SECONDS || 180),
  };
}
