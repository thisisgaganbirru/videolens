# videolens-mcp

MCP server exposing VideoLens AI's video analysis to terminal AI agents —
Claude Code, Cursor, Codex, Antigravity, or any MCP-speaking client.

The same server can also run online, for Claude's custom connectors, with
sign-in instead of a key and links only, no local files. Only there can the
agent search and open the saved History (`search_saved_runs`,
`get_saved_run`): see `docs/mcp-online.md`. The rest of this page is about the local version.

Not yet published to npm. Until it is, build and run it locally
(Node 22 or newer):

```bash
cd mcp
npm install
npm run build
```

## Tools

- **`analyze_video(file_path?, url?, include_media?)`** — upload a local file or submit a
  public media URL, blocks until the analysis finishes, returns
  `{ title, summary, transcript, screen_text, markdown }`, plus
  `duration_seconds` when the length is known. Exactly one of
  `file_path` or `url` is required. With `include_media` true it also keeps
  the video's frames or the carousel's slides for an hour and adds `run_id`.
- **`get_run_media(run_id)`**: those pictures, as images the agent can look
  at: up to six frames with their times, or every slide in order. Only for a
  run made with `include_media`.
- **`list_instagram_reels(username, posts?, cursor?)`**: recent reels of a
  public Instagram business or creator account, with captions and view, like
  and comment counts but not their lengths. `posts` (1 to 50, default 5) is how many of the latest
  posts to look through; photos are skipped. Pass a reel's `url` to
  `analyze_video` to analyse it.
- **`list_recent_runs()`**: the runs made with this API key in the last hour,
  newest first.

## Configuration

You need a VideoLens account; a free one is enough. In the web app, sign in,
open Account, then API keys, and create one. Add this server to your agent's
MCP config with the key in its `env` block (never as a tool argument: it is
read once from the process environment):

```json
{
  "mcpServers": {
    "videolens": {
      "command": "node",
      "args": ["/absolute/path/to/videolens/mcp/dist/index.js"],
      "env": {
        "VIDEOLENS_API_KEY": "your-videolens-api-key",
        "VIDEOLENS_API_BASE_URL": "https://your-videolens-backend.example.com"
      }
    }
  }
}
```

Each `analyze_video` call takes one of your account's daily runs, the same ones
the app uses. When they are used up the tool says so until the next day (UTC);
it never starts a paid extra run. If a call fails or times out before the
analysis finishes, calling again with the same input picks up the same run. No Gemini key is needed.

A key belongs to one deployment, so a key from production does not work against
dev. Never put it in a file that git tracks. If it leaks, revoke it under
Account.

`VIDEOLENS_API_BASE_URL` must be https unless it is on localhost, because the
key travels in a request header. It defaults to `http://localhost:8000` (a local
`backend/` dev server) if omitted — point it at a deployed backend
(see `DEPLOYMENT.md`) to use a hosted instance instead.

This repo's own root `.mcp.json` auto-registers the local build (`node
mcp/dist/index.js`) for anyone working in this repo — you still need to
set `VIDEOLENS_API_KEY` in your own environment, since its value is never
committed here. A local backend issues keys only with sign-in set up
(`docs/backend/auth.md`).

## Design notes

- No `.env` file anywhere in this server — the key lives only in
  `process.env`, injected by the calling MCP client. See the credential
  handling note in `CONTRIBUTING.md`/`CLAUDE.md` if you're touching this.
- `file_path` takes real MP3, MP4 and MOV files up to 500 MB. Anything else is
  refused before it leaves your computer.
