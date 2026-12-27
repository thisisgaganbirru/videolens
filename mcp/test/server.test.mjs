// Runs the built server over stdio against a stub API.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../dist/index.js", import.meta.url));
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
  api = http.createServer(async (req, res) => {
    let sent = "";
    for await (const chunk of req) sent += chunk;
    requests.push({ url: req.url, headers: req.headers, sent });
    const { status = 200, headers = {}, body = {}, drop = false } = await reply(req);
    if (drop) return res.destroy();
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

async function callTool(name, args, env = { VIDEOLENS_API_KEY: KEY }) {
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
      if (message.id === 2) {
        const { content, isError } = message.result;
        return { isError: !!isError, text: content[0].text, content };
      }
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
  await callTool("list_instagram_reels", { username: "..?x=#&", posts: 10, cursor: "QWJj" });
  assert.equal(requests[0].url, "/api/instagram/accounts/..%3Fx%3D%23%26/reels?posts=10&cursor=QWJj");
});

test("takes the account from a pasted profile link", async () => {
  for (const link of [
    "https://www.instagram.com/acme.co/",
    "instagram.com/acme.co",
    " https://instagram.com/acme.co?igsh=abc== ",
    "https://m.instagram.com/acme.co/reels/",
  ]) {
    requests = [];
    const result = await callTool("list_instagram_reels", { username: link });
    assert.equal(result.isError, false, result.text);
    assert.equal(requests[0].url, "/api/instagram/accounts/acme.co/reels?posts=5", link);
  }
});

test("a post link or another site is refused in plain words, without a request", async () => {
  for (const text of [
    "https://www.instagram.com/reel/ABC/",
    "https://www.instagram.com/acme/reel/ABC/",
    "https://www.instagram.com/",
    "https://instagram.com.evil.test/acme",
    "../../me",
    "x".repeat(40),
  ]) {
    const result = await callTool("list_instagram_reels", { username: text });
    assert.equal(result.isError, true, text);
    assert.match(result.text, /isn't an Instagram account/);
  }
  assert.equal(requests.length, 0);
});

test("does not start without a VideoLens key, and says how to get one", async () => {
  for (const env of [{ GEMINI_API_KEY: "gemini-test-value" }, { VIDEOLENS_API_KEY: " " }]) {
    assert.match(await startupError(env), /VIDEOLENS_API_KEY is required.*Account/);
  }
});

test("every tool sends the VideoLens key, and never a Gemini key left in old settings", async () => {
  const calls = [
    ["analyze_video", { url: "https://example.com/v" }],
    ["get_run_media", { run_id: "r1" }],
    ["list_recent_runs", {}],
    ["list_instagram_reels", { username: "acme" }],
  ];
  for (const [name, args] of calls) {
    requests = [];
    reply = (req) =>
      name === "analyze_video" ? analysed(req) : { body: { runs: [], images: [], items: [], status: "complete" } };
    await callTool(name, args, { VIDEOLENS_API_KEY: KEY, GEMINI_API_KEY: "gemini-test-value" });
    assert.ok(requests.length > 0, name);
    for (const { headers } of requests) {
      assert.equal(headers["x-api-key"], KEY, name);
      assert.equal(headers["x-gemini-api-key"], undefined, name);
      assert.equal(headers["x-client-id"], undefined, name);
    }
  }
  assert.ok(!existsSync(join(home, ".videolens")));
});

test("out of runs for the day: the tool says so and starts nothing", async () => {
  const detail = "You have used today's free runs. Come back tomorrow.";
  reply = () => ({ status: 402, body: { detail, code: "free_runs_used", limit: 10, used: 10 } });
  const result = await callTool("analyze_video", { url: "https://example.com/v" });
  assert.deepEqual([result.isError, result.text, requests.length], [true, detail, 1]);
});

test("a refusal is the API's own sentence and wait, with no JSON and never a key", async () => {
  const refusal = async (answer) => {
    reply = () => answer;
    const result = await callTool("list_instagram_reels", { username: "acme" });
    assert.equal(result.isError, true);
    assert.ok(!result.text.includes(KEY) && !/[{}]/.test(result.text), result.text);
    return result.text;
  };
  assert.equal(
    await refusal({ status: 503, headers: { "retry-after": "60" }, body: { detail: "Busy.", code: "instagram_busy" } }),
    "Busy. Try again in 60 seconds.",
  );
  assert.equal(
    await refusal({ status: 422, body: { detail: [{ loc: ["query"] }] } }),
    "VideoLens couldn't look up the account (error 422).",
  );
  assert.match(await refusal({ status: 401, body: { detail: "Invalid API key." } }), /VIDEOLENS_API_KEY.*new one/);
});

test("does not follow a redirect, which would hand over the key", async () => {
  reply = (req) => (req.url === "/stolen" ? {} : { status: 307, headers: { location: "/stolen" } });
  const result = await callTool("list_instagram_reels", { username: "acme" });
  assert.equal(result.isError, true);
  assert.match(result.text, /redirected/);
  assert.equal(requests.length, 1);
});

const RESULT = { title: "T", summary: "S", transcript: "", screen_text: "", markdown: "# T" };
const analysed = (req) =>
  req.method === "POST"
    ? { body: { run_id: "r1", status: "queued" } }
    : { body: { run_id: "r1", status: "complete", result: RESULT } };

test("an analysis asks for pictures only when told to, and then returns the run id", async () => {
  reply = analysed;
  const plain = await callTool("analyze_video", { url: "https://example.com/v" });
  assert.deepEqual(JSON.parse(plain.text), RESULT);
  assert.doesNotMatch(requests[0].sent, /include_media/);

  requests = [];
  const withMedia = await callTool("analyze_video", { url: "https://example.com/v", include_media: true });
  assert.deepEqual(JSON.parse(withMedia.text), { run_id: "r1", ...RESULT });
  assert.match(requests[0].sent, /name="include_media"\r\n\r\ntrue/);
});

test("an analysis carries the length when the API gives one", async () => {
  let duration_seconds = 9.04;
  reply = (req) => {
    const answer = analysed(req);
    return req.method === "POST" ? answer : { body: { ...answer.body, duration_seconds } };
  };
  const video = await callTool("analyze_video", { url: "https://example.com/v" });
  assert.deepEqual(JSON.parse(video.text), { duration_seconds: 9.04, ...RESULT });

  duration_seconds = null;
  const images = await callTool("analyze_video", { url: "https://example.com/v" });
  assert.deepEqual(JSON.parse(images.text), RESULT);
});

const startKey = ({ sent }) => /name="idempotency_key"\r\n\r\n([\w-]{36})\r\n/.exec(sent)?.[1];
const starts = () => requests.filter(({ sent }) => sent).map(startKey);

/** One server process, several calls, each answered or cancelled. */
async function session(steps) {
  const child = start({ VIDEOLENS_API_KEY: KEY });
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const waiting = new Map();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message.result);
  });
  let id = 0;
  const request = (method, params) => {
    const own = ++id;
    send({ id: own, method, params });
    return { id: own, result: new Promise((resolve) => waiting.set(own, resolve)) };
  };
  try {
    const info = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } };
    await request("initialize", info).result;
    send({ method: "notifications/initialized" });
    await steps({
      analyze: (args) => request("tools/call", { name: "analyze_video", arguments: args }),
      cancel: (requestId) => send({ method: "notifications/cancelled", params: { requestId } }),
    });
  } finally {
    child.kill();
  }
}

test("a start whose connection drops is sent again with the same key", async () => {
  let drops = 1;
  reply = (req) => (req.method === "POST" && drops-- > 0 ? { drop: true } : analysed(req));
  const result = await callTool("analyze_video", { url: "https://example.com/v" });
  assert.deepEqual(JSON.parse(result.text), RESULT);
  const [first, second, ...rest] = starts();
  assert.ok(first);
  assert.deepEqual([second, rest], [first, []]);
});

test("a start still being accepted is asked for again", async () => {
  let busy = 1;
  const detail = "This analysis is already being started. Try again in a moment.";
  reply = (req) => (req.method === "POST" && busy-- > 0 ? { status: 409, body: { detail } } : analysed(req));
  assert.equal((await callTool("analyze_video", { url: "https://example.com/v" })).isError, false);
  assert.equal(new Set(starts()).size, 1);
});

test("a second analysis after an answer is a new run, also after a failed one", async () => {
  await session(async ({ analyze }) => {
    reply = analysed;
    await analyze({ url: "https://example.com/v" }).result;
    reply = (req) => (req.method === "POST" ? analysed(req) : { body: { run_id: "r1", status: "failed", error: "No." } });
    await analyze({ url: "https://example.com/v" }).result;
    reply = analysed;
    await analyze({ url: "https://example.com/v" }).result;
  });
  assert.equal(starts().length, 3);
  assert.equal(new Set(starts()).size, 3);
});

test("calling again after a lost or cancelled answer picks up the same run", async () => {
  await session(async ({ analyze, cancel }) => {
    // The status check fails, so the assistant only sees an error.
    reply = (req) => (req.method === "POST" ? analysed(req) : { status: 503, body: { detail: "Busy." } });
    const { isError } = await analyze({ url: "https://example.com/v" }).result;
    assert.equal(isError, true);

    // The client stops waiting while the run is still being checked.
    let polled;
    const polling = new Promise((resolve) => (polled = resolve));
    let answer;
    const held = new Promise((resolve) => (answer = resolve));
    reply = (req) => {
      if (req.method === "POST") return analysed(req);
      polled();
      return held.then(() => analysed(req));
    };
    const { id } = analyze({ url: "https://example.com/v" });
    await polling;
    cancel(id);
    await new Promise((resolve) => setTimeout(resolve, 200));
    answer();
    await new Promise((resolve) => setTimeout(resolve, 200));

    reply = analysed;
    await analyze({ url: "https://example.com/v", include_media: true }).result;
    await analyze({ url: "https://example.com/v" }).result;
  });
  const [first, second, other, third] = starts();
  assert.deepEqual([second, third], [first, first]);
  assert.notEqual(other, first);
});

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.from("MOVIE-BODY")]);

function localFile(name, bytes) {
  const path = join(home, name);
  writeFileSync(path, bytes);
  return path;
}

test("uploads real audio and video files whole", async () => {
  reply = analysed;
  for (const [name, bytes] of [
    ["clip.MP4", MP4],
    ["clip.mov", MP4],
    ["tagged.mp3", Buffer.from("ID3 MOVIE-BODY")],
    ["bare.mp3", Buffer.concat([Buffer.from([0, 0, 0xff, 0xfb]), Buffer.from("MOVIE-BODY")])],
  ]) {
    requests = [];
    const result = await callTool("analyze_video", { file_path: localFile(name, bytes) });
    assert.equal(result.isError, false, `${name}: ${result.text}`);
    assert.ok(requests[0].sent.includes(`filename="${name}"`), name);
    assert.ok(requests[0].sent.includes(bytes.toString("utf8")), name);
  }
});

test("refuses any other file and sends nothing", async () => {
  const secret = localFile("id_rsa", "PRIVATE");
  const link = join(home, "linked.mp4");
  if (process.platform !== "win32") symlinkSync(secret, link); // needs admin rights there
  mkdirSync(join(home, "folder.mp4"));
  for (const path of [
    secret,
    link,
    join(home, "folder.mp4"),
    join(home, "missing.mp4"),
    localFile("renamed.mp4", "PRIVATE KEY TEXT"),
    localFile("renamed.mp3", "PRIVATE KEY TEXT"),
    localFile("utf16.mp3", Buffer.from([0xff, 0xfe, 0x50, 0x00])),
    localFile("empty.mp3", ""),
  ]) {
    const result = await callTool("analyze_video", { file_path: path });
    assert.equal(result.isError, true, path);
    assert.doesNotMatch(result.text, /PRIVATE/);
  }
  assert.equal(requests.length, 0);
});

test("returns frames as images, each after its time", async () => {
  const image = "data:image/jpeg;base64,/9j/AA==";
  reply = () => ({
    body: { run_id: "r1", status: "complete", kind: "frames", images: [{ index: 1, kind: "video", at_seconds: 4.8, image }] },
  });
  const result = await callTool("get_run_media", { run_id: "../r1" });
  assert.equal(requests[0].url, "/api/runs/..%2Fr1/media");
  assert.deepEqual(result.content, [
    { type: "text", text: "Frame 1, at 4.8 s" },
    { type: "image", data: "/9j/AA==", mimeType: "image/jpeg" },
  ]);
});

test("numbers slides and says which one has no picture", async () => {
  const image = "data:image/jpeg;base64,/9j/AA==";
  reply = () => ({
    body: {
      run_id: "r1",
      status: "complete",
      kind: "slides",
      images: [
        { index: 1, kind: "image", at_seconds: null, image: null },
        { index: 2, kind: "video", at_seconds: null, image },
      ],
    },
  });
  const { content } = await callTool("get_run_media", { run_id: "r1" });
  assert.deepEqual(
    content.map((part) => part.text ?? part.type),
    ["Slide 1: no picture available", "Slide 2 (a frame of its video)", "image"],
  );
});

test("explains a run without pictures", async () => {
  for (const [status, reason] of [
    ["processing", /not finished/],
    ["failed", /failed/],
    ["complete", /include_media/],
  ]) {
    reply = () => ({ body: { run_id: "r1", status, kind: null, images: [] } });
    const result = await callTool("get_run_media", { run_id: "r1" });
    assert.equal(result.isError, true);
    assert.match(result.text, reason);
  }
});

test("bad settings stop the server without printing the value", async () => {
  for (const [name, value] of [
    ["VIDEOLENS_API_KEY", "secret-value"],
    ["VIDEOLENS_API_KEY", "vl_live_secret value"],
    ["VIDEOLENS_API_KEY", "vl_live_secret\nvalue"],
    ["VIDEOLENS_API_BASE_URL", "http://secret.example.com"],
    ["VIDEOLENS_API_BASE_URL", "https://user:secret@example.com"],
  ]) {
    const stderr = await startupError({ VIDEOLENS_API_KEY: KEY, [name]: value });
    assert.match(stderr, new RegExp(name));
    assert.ok(!stderr.includes("secret"), stderr);
  }
});
