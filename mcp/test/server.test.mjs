// Runs the built server over stdio against a stub API.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const GEMINI = "gemini-test-value";
const KEY = `vl_live_${"k".repeat(43)}`;
const REEL = {
  url: "https://www.instagram.com/reel/A/",
  video_url: "https://x.cdninstagram.com/signed-link",
  caption: "hi",
  posted_at: "2026-12-01T10:00:00Z",
  view_count: 9,
  like_count: null,
  comment_count: 1,
};

let api, base, home, requests, reply;

before(async () => {
  home = mkdtempSync(join(tmpdir(), "videolens-mcp-"));
  api = http.createServer((req, res) => {
    requests.push({ url: req.url, headers: req.headers });
    const { status = 200, headers = {}, body = {} } = reply(req);
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${api.address().port}`;
});

after(() => {
  api.close();
  rmSync(home, { recursive: true, force: true });
});

beforeEach(() => {
  requests = [];
  reply = () => ({ body: { username: "acme", items: [REEL], next_cursor: "N" } });
});

function start(env) {
  return spawn(process.execPath, [SERVER], {
    env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, VIDEOLENS_API_BASE_URL: base, ...env },
  });
}

async function callTool(name, args, env = { GEMINI_API_KEY: GEMINI, VIDEOLENS_API_KEY: KEY }) {
  const child = start(env);
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  try {
    send({
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
    });
    for await (const line of createInterface({ input: child.stdout })) {
      const message = JSON.parse(line);
      if (message.id === 1) {
        send({ method: "notifications/initialized" });
        send({ id: 2, method: "tools/call", params: { name, arguments: args } });
      }
      if (message.id === 2) return { isError: !!message.result.isError, text: message.result.content[0].text };
    }
    throw new Error("The server exited without answering.");
  } finally {
    child.kill();
  }
}

async function startupError(env) {
  const child = start(env);
  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 1);
  return stderr;
}

test("lists reels with the key in a header, five posts by default, without the signed video link", async () => {
  const result = await callTool("list_instagram_reels", { username: "@acme" });
  assert.equal(result.isError, false, result.text);
  const { video_url, ...reel } = REEL;
  assert.deepEqual(JSON.parse(result.text), { username: "acme", items: [reel], next_cursor: "N" });
  assert.equal(requests[0].url, "/api/instagram/accounts/%40acme/reels?posts=5");
  assert.equal(requests[0].headers["x-api-key"], KEY);
});

test("passes the page and cursor on, and keeps a hostile name inside its path segment", async () => {
  await callTool("list_instagram_reels", { username: "../../me?x=", posts: 10, cursor: "QWJj" });
  assert.equal(requests[0].url, "/api/instagram/accounts/..%2F..%2Fme%3Fx%3D/reels?posts=10&cursor=QWJj");
});

test("without a VideoLens key the lookup explains itself and sends nothing; runs still work", async () => {
  const env = { GEMINI_API_KEY: GEMINI, VIDEOLENS_API_KEY: "" };
  const result = await callTool("list_instagram_reels", { username: "acme" }, env);
  assert.equal(result.isError, true);
  assert.match(result.text, /VIDEOLENS_API_KEY/);
  assert.equal(requests.length, 0);

  reply = () => ({ body: { runs: [] } });
  assert.equal((await callTool("list_recent_runs", {}, env)).text, "[]");
  assert.equal(requests[0].headers["x-api-key"], undefined);
});

test("a refusal carries the API's reason and wait, never a key", async () => {
  reply = () => ({ status: 503, headers: { "retry-after": "60" }, body: { code: "instagram_busy" } });
  const result = await callTool("list_instagram_reels", { username: "acme" });
  assert.equal(result.isError, true);
  assert.match(result.text, /503.*instagram_busy.*60 seconds/);
  assert.ok(!result.text.includes(KEY) && !result.text.includes(GEMINI));
});

test("does not follow a redirect, which would hand over the keys", async () => {
  reply = (req) => (req.url === "/stolen" ? {} : { status: 307, headers: { location: "/stolen" } });
  const result = await callTool("list_instagram_reels", { username: "acme" });
  assert.equal(result.isError, true);
  assert.match(result.text, /redirected/);
  assert.equal(requests.length, 1);
});

test("bad settings stop the server without printing the value", async () => {
  for (const [name, value] of [
    ["VIDEOLENS_API_KEY", "secret-value"],
    ["VIDEOLENS_API_KEY", "vl_live_secret value"],
    ["GEMINI_API_KEY", "secret\nvalue"],
    ["VIDEOLENS_API_BASE_URL", "http://secret.example.com"],
    ["VIDEOLENS_API_BASE_URL", "https://user:secret@example.com"],
  ]) {
    const stderr = await startupError({ GEMINI_API_KEY: GEMINI, [name]: value });
    assert.match(stderr, new RegExp(name));
    assert.ok(!stderr.includes("secret"), stderr);
  }
});
