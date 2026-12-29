// Runs the built online server against a stub sign-in service and a stub API.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import http from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { signAssertion } from "../dist/online/assertion.js";

const SERVER = fileURLToPath(new URL("../dist/online/main.js", import.meta.url));
const SECRET = "s".repeat(40);
const ANA = { sub: "ana", email: "ana@x.test" };
const BEN = { sub: "ben", email: "ben@x.test" };
const RESULT = { title: "T", summary: "S", transcript: "", screen_text: "", markdown: "" };

let keys, strangerKeys, jwks, auth, api, server, env, resource, requests, reply;

const listen = async (handler) => {
  const listener = http.createServer(handler);
  await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
  return { listener, base: `http://127.0.0.1:${listener.address().port}` };
};

before(async () => {
  keys = await generateKeyPair("ES256");
  strangerKeys = await generateKeyPair("ES256");
  jwks = { keys: [{ ...(await exportJWK(keys.publicKey)), kid: "k1", alg: "ES256" }] };
  auth = await listen((req, res) => {
    res.writeHead(req.url === "/auth/v1/.well-known/jwks.json" ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(jwks));
  });
  api = await listen(async (req, res) => {
    let sent = "";
    for await (const chunk of req) sent += chunk;
    requests.push({ url: req.url, method: req.method, headers: req.headers, sent, caller: caller(req) });
    const { status = 200, body = {} } = await reply(req, sent);
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  const { listener, base } = await listen(() => {});
  const port = new URL(base).port;
  await new Promise((resolve) => listener.close(resolve));
  resource = `http://127.0.0.1:${port}/mcp`;
  env = {
    PATH: process.env.PATH,
    PORT: port,
    MCP_PUBLIC_URL: resource,
    AUTH_ISSUER: `${auth.base}/auth/v1`,
    VIDEOLENS_API_BASE_URL: api.base,
    MCP_SERVICE_SECRET: SECRET,
    VIDEOLENS_POLL_TIMEOUT_SECONDS: "1",
  };
  server = spawn(process.execPath, [SERVER], { env, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((resolve) => server.stdout.once("data", resolve));
});

after(() => {
  server.kill("SIGKILL");
  for (const { listener } of [auth, api]) {
    listener.closeAllConnections();
    listener.close();
  }
});

beforeEach(() => {
  requests = [];
  reply = () => ({ body: { runs: [] } });
});

/** Who the server told the API it was calling for, after checking its signature. */
function caller(req) {
  const [signed, signature] = (req.headers.authorization ?? "").replace("Bearer ", "").split(".");
  assert.equal(signature, createHmac("sha256", SECRET).update(signed).digest("base64url"));
  return JSON.parse(Buffer.from(signed.replace("vl_mcp_", ""), "base64url")).sub;
}

async function token(claims = {}, { key = keys.privateKey, alg = "ES256", exp = "5m" } = {}) {
  const payload = { role: "authenticated", client_id: "claude", iss: env.AUTH_ISSUER, aud: resource, ...ANA, ...claims };
  for (const [name, value] of Object.entries(payload)) if (value === undefined) delete payload[name];
  return new SignJWT(payload).setProtectedHeader({ alg, kid: "k1" }).setIssuedAt().setExpirationTime(exp).sign(key);
}

function post(message, bearer, { headers = {}, signal } = {}) {
  return fetch(resource, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(bearer && { authorization: `Bearer ${bearer}` }),
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...message }),
  });
}

async function answer(response) {
  assert.equal(response.status, 200);
  const text = await response.text();
  const line = text.split("\n").find((l) => l.startsWith("data: {"));
  return JSON.parse(line ? line.slice(6) : text).result;
}

const call = async (name, args, bearer, options) =>
  answer(await post({ method: "tools/call", params: { name, arguments: args } }, bearer, options));

test("tells an assistant without a token where to sign in", async () => {
  const response = await post({ method: "tools/list" });
  assert.equal(response.status, 401);
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(response.headers.get("www-authenticate"))[1];
  assert.equal(metadataUrl, resource.replace("/mcp", "/.well-known/oauth-protected-resource/mcp"));
  for (const url of [metadataUrl, metadataUrl.replace(/\/mcp$/, "")]) {
    const metadata = await (await fetch(url)).json();
    assert.equal(metadata.resource, resource);
    assert.deepEqual(metadata.authorization_servers, [env.AUTH_ISSUER]);
  }
});

test("refuses every token that was not issued for this server", async () => {
  const good = await token();
  assert.equal((await post({ method: "tools/list" }, good)).status, 200);
  const [head, body, signature] = good.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url")), sub: "ben" }));
  const bad = {
    "a website session": await token({ aud: "authenticated", client_id: undefined }),
    "a connected app's token for something else": await token({ aud: "authenticated" }),
    "the right audience but no connected app": await token({ client_id: undefined }),
    "another project": await token({ iss: "https://other.supabase.co/auth/v1" }),
    "another signing key": await token({}, { key: strangerKeys.privateKey }),
    "a shared-secret signature": await token({}, { key: new TextEncoder().encode(SECRET), alg: "HS256" }),
    expired: await token({}, { exp: "-1m" }),
    "an anonymous sign-in": await token({ is_anonymous: true }),
    "a service role": await token({ role: "service_role" }),
    "no subject": await token({ sub: undefined }),
    "a changed subject": `${head}.${forged.toString("base64url")}.${signature}`,
    "a VideoLens API key": `vl_live_${"k".repeat(43)}`,
    "this server's own statement to the API": signAssertion({ subject: "ana" }, SECRET),
    unsigned: `${Buffer.from('{"alg":"none"}').toString("base64url")}.${body}.`,
  };
  for (const [name, bearer] of Object.entries(bad)) {
    assert.equal((await post({ method: "tools/list" }, bearer)).status, 401, name);
  }
  assert.equal((await fetch(`${resource}?access_token=${good}`, { method: "POST" })).status, 401, "in the address");
  assert.equal(requests.length, 0);
});

test("each request reaches the API as its own person, and their token never does", async () => {
  reply = async (req) => {
    const who = caller(req);
    await new Promise((resolve) => setTimeout(resolve, who === "ana" ? 60 : 5));
    return { body: { runs: [{ run_id: who }] } };
  };
  const tokens = { ana: await token(ANA), ben: await token(BEN) };
  await Promise.all(
    Array.from({ length: 30 }, async (_, i) => {
      const who = i % 2 ? "ana" : "ben";
      const { content } = await call("list_recent_runs", {}, tokens[who]);
      assert.deepEqual(JSON.parse(content[0].text), [{ run_id: who }]);
    }),
  );
  assert.equal(requests.length, 30);
  for (const { headers } of requests) {
    assert.ok(!Object.values(headers).some((value) => value.includes(tokens.ana) || value.includes(tokens.ben)));
  }
});

test("offers no local files and never reads the server's own", async () => {
  const { tools } = await answer(await post({ method: "tools/list" }, await token()));
  assert.deepEqual(tools.map(({ name }) => name).sort(), [
    "analyze_video",
    "get_run_media",
    "get_saved_run",
    "list_instagram_reels",
    "list_recent_runs",
    "search_saved_runs",
  ]);
  assert.doesNotMatch(JSON.stringify(tools), /file_path/);
  for (const file_path of [SERVER, "/etc/passwd"]) {
    const result = await call("analyze_video", { file_path }, await token());
    assert.equal(result.isError, true);
    assert.equal(result.content[0].text, "Provide a url.");
  }
  assert.equal(requests.length, 0);
});

test("a run longer than Claude waits is picked up again, by its own person only", async () => {
  let status = "processing";
  reply = (req) =>
    req.method === "POST"
      ? { status: 202, body: { run_id: "r1", status: "queued" } }
      : { body: { run_id: "r1", status, ...(status === "complete" && { result: RESULT }) } };
  const keyOf = ({ sent }) => /name="idempotency_key"\r\n\r\n([^\r]+)/.exec(sent)[1];
  const starts = () => requests.filter(({ method }) => method === "POST");
  const url = "https://www.youtube.com/watch?v=x";

  const waiting = await call("analyze_video", { url }, await token(ANA));
  assert.ok(!waiting.isError);
  assert.match(waiting.content[0].text, /Still being analyzed/);

  status = "complete";
  assert.match((await call("analyze_video", { url }, await token(BEN))).content[0].text, /"title": "T"/);
  assert.match((await call("analyze_video", { url }, await token(ANA))).content[0].text, /"title": "T"/);
  await call("analyze_video", { url }, await token(ANA));

  const [first, ben, second, fresh] = starts().map(keyOf);
  assert.equal(second, first);
  assert.notEqual(ben, first);
  assert.notEqual(fresh, first);
});

test("a dropped connection stops the waiting and keeps the run", async () => {
  reply = (req) =>
    req.method === "POST" ? { status: 202, body: { run_id: "r2", status: "queued" } } : { body: { status: "complete", result: RESULT } };
  const url = "https://example.com/dropped.mp4";
  const original = reply;
  const controller = new AbortController();
  reply = async (req) => {
    if (req.method === "GET") {
      controller.abort();
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return original(req);
  };
  await assert.rejects(call("analyze_video", { url }, await token(), { signal: controller.signal }));
  await new Promise((resolve) => setTimeout(resolve, 400));
  reply = original;
  await call("analyze_video", { url }, await token());
  const sent = requests.filter(({ method }) => method === "POST").map(({ sent }) => /idempotency_key"\r\n\r\n([^\r]+)/.exec(sent)[1]);
  assert.equal(sent.length, 2);
  assert.equal(sent[0], sent[1]);
});

test("searches and opens the person's saved history, without the posters", async () => {
  const saved = {
    run_id: "r/1",
    title: "Pasta",
    summary_snippet: "Boil it",
    completeness: "full",
    created_at: "2026-12-01T00:00:00Z",
    source: { source_kind: "link", platform: "tiktok", source_url: "https://x.test/v", uploader: "u", duration_seconds: 9 },
    thumbnail: "data:image/jpeg;base64,AAAA",
  };
  const shown = {
    run_id: "r/1",
    title: "Pasta",
    summary_snippet: "Boil it",
    created_at: "2026-12-01T00:00:00Z",
    platform: "tiktok",
    source_url: "https://x.test/v",
    uploader: "u",
    duration_seconds: 9,
  };
  reply = (req) => ({
    body: req.url.startsWith("/api/history?") ? { items: [saved], next_cursor: "n" } : { ...saved, result: RESULT },
  });
  const page = await call("search_saved_runs", { query: "pasta & rice", source: "tiktok", cursor: "c=" }, await token(BEN));
  assert.deepEqual(JSON.parse(page.content[0].text), { items: [shown], next_cursor: "n" });
  const run = await call("get_saved_run", { run_id: "r/1" }, await token(BEN));
  assert.deepEqual(JSON.parse(run.content[0].text), { ...shown, result: RESULT });
  await call("search_saved_runs", {}, await token(BEN));
  assert.deepEqual(
    requests.map(({ method, url, caller }) => [method, url, caller]),
    [
      ["GET", "/api/history?source=tiktok&q=pasta+%26+rice&cursor=c%3D", "ben"],
      ["GET", "/api/history/r%2F1", "ben"],
      ["GET", "/api/history?source=all", "ben"],
    ],
  );
  reply = () => ({ status: 404, body: { detail: "That saved run was not found." } });
  const missing = await call("get_saved_run", { run_id: "x" }, await token(BEN));
  assert.deepEqual([missing.isError, missing.content[0].text], [true, "That saved run was not found."]);
});

test("passes on the app's own message when the runs are used up", async () => {
  reply = () => ({ status: 402, body: { detail: "You have used today's free runs. Come back tomorrow." } });
  const result = await call("analyze_video", { url: "https://example.com/a.mp4" }, await token());
  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, "You have used today's free runs. Come back tomorrow.");
});

test("a refusal by the API says to connect again and names no setting", async () => {
  reply = () => ({ status: 401, body: { detail: "Invalid access token." } });
  const result = await call("list_recent_runs", {}, await token());
  assert.match(result.content[0].text, /connect it again/);
  assert.doesNotMatch(result.content[0].text, /API_KEY|SECRET/);
});

test("refuses other websites, other addresses and oversized requests", async () => {
  const bearer = await token();
  assert.equal((await post({ method: "tools/list" }, bearer, { headers: { origin: "https://evil.test" } })).status, 403);
  assert.equal((await post({ method: "tools/list" }, bearer, { headers: { origin: "https://claude.ai" } })).status, 200);
  assert.equal((await post({ method: "x".repeat(70_000) }, bearer)).status, 413);
  assert.equal((await fetch(resource.replace("/mcp", "/other"))).status, 404);
  assert.equal((await fetch(resource.replace("/mcp", "/health"))).status, 200);
  const status = await new Promise((resolve, reject) => {
    http
      .request(resource, { method: "POST", headers: { host: "evil.test" } }, (res) => resolve(res.statusCode))
      .on("error", reject)
      .end();
  });
  assert.equal(status, 403);
});

test("its statement to the API is in the format the API checks", () => {
  // The same vector is in backend/tests/infrastructure/auth/test_mcp_assertions.py.
  assert.equal(
    signAssertion({ subject: "user-123", email: "a@b.test" }, SECRET, 1_799_999_940_000),
    "vl_mcp_eyJzdWIiOiJ1c2VyLTEyMyIsImVtYWlsIjoiYUBiLnRlc3QiLCJleHAiOjE4MDAwMDAwMDB9" +
      ".6wwvK8b0UwEXMlZaB89pSoPEXWjg7mVN6Aq4PkvqQt4",
  );
});

test("does not start with a missing or unsafe setting, and never prints it", async () => {
  for (const [name, value] of [
    ["MCP_SERVICE_SECRET", "too-short-to-use"],
    ["MCP_SERVICE_SECRET", ""],
    ["MCP_PUBLIC_URL", "http://mcp.example.com/mcp"],
    ["MCP_PUBLIC_URL", "https://mcp.example.com"],
    ["AUTH_ISSUER", ""],
    ["VIDEOLENS_API_BASE_URL", "http://api.example.com"],
  ]) {
    const child = spawn(process.execPath, [SERVER], { env: { ...env, PORT: "0", [name]: value } });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    assert.equal(await new Promise((resolve) => child.on("close", resolve)), 1, `${name}=${value}`);
    assert.match(stderr, new RegExp(name));
    if (value) assert.ok(!stderr.includes(value));
  }
});
