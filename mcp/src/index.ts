#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { VideoLensClient } from "./client.js";
import { type Config, ConfigError, loadConfig } from "./config.js";
import { createServer } from "./tools.js";

const config = readConfig();
const client = new VideoLensClient({
  baseUrl: config.baseUrl,
  headers: () => ({ "X-Api-Key": config.videolensApiKey }),
  refusedMessage:
    "VideoLens didn't accept the API key in VIDEOLENS_API_KEY. Create a new one in the VideoLens web app's " +
    "account settings, put it in this server's \"env\" block, then restart the server.",
});

function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(`videolens-mcp: ${err.message}`);
    process.exit(1);
  }
}

serveStdio(() => createServer({ client, waitSeconds: config.waitSeconds }));
