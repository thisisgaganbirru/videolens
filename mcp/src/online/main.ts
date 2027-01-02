import { createServer } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { ConfigError } from "../config.js";
import { createApp, MAX_BODY_BYTES } from "./app.js";
import { loadOnlineConfig, type OnlineConfig } from "./config.js";

const config = readConfig();
const handle = toNodeHandler({ fetch: createApp(config) }, { maxRequestBodySize: MAX_BODY_BYTES });
const server = createServer((req, res) => void handle(req, res));

function readConfig(): OnlineConfig {
  try {
    return loadOnlineConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.error(`videolens-mcp: ${err.message}`);
    process.exit(1);
  }
}

server.listen(config.port, () => console.log("videolens-mcp: online server ready"));

// A deploy: take no new requests, let the short ones finish.
process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
});
