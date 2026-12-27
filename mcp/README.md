# videolens-mcp

MCP server exposing VideoLens AI's video analysis to terminal AI agents —
Claude Code, Cursor, Codex, Antigravity, or any MCP-speaking client.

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
  `analyze_video` to analyse it. Needs `VIDEOLENS_API_KEY`.
- **`list_recent_runs()`**: runs from the last hour, newest first. With
  `VIDEOLENS_API_KEY` set, the runs made with that key; without it, the runs
  made from this machine (`~/.videolens/client_id`).

## Configuration

Every tool call requires your own Gemini API key — this server does not use
VideoLens's shared quota. Get one from
[Google AI Studio](https://aistudio.google.com/apikey), then add this server
to your agent's MCP config with the key in its `env` block (never as a tool
argument — it's read once from the process environment, same as any other
MCP server's credential):

```json
{
  "mcpServers": {
    "videolens": {
      "command": "node",
      "args": ["/absolute/path/to/videolens/mcp/dist/index.js"],
      "env": {
        "GEMINI_API_KEY": "your-gemini-api-key",
        "VIDEOLENS_API_KEY": "your-videolens-api-key",
        "VIDEOLENS_API_BASE_URL": "https://your-videolens-backend.example.com"
      }
    }
  }
}
```

`VIDEOLENS_API_KEY` is optional and only `list_instagram_reels` requires it.
Create one in the VideoLens web app: sign in, open Account, then API keys. A
key belongs to one deployment, so a key from production does not work against
dev. Never put either key in a file that git tracks.

`VIDEOLENS_API_BASE_URL` must be https unless it is on localhost, because the
keys travel in request headers. It defaults to `http://localhost:8000` (a local
`backend/` dev server) if omitted — point it at a deployed backend
(see `DEPLOYMENT.md`) to use a hosted instance instead.

This repo's own root `.mcp.json` auto-registers the local build (`node
mcp/dist/index.js`) for anyone working in this repo — you still need to
set `GEMINI_API_KEY` (and `VIDEOLENS_API_KEY`, if you use it) in your own
environment, since neither value is ever committed here.

## Design notes

- No `.env` file anywhere in this server — the Gemini key lives only in
  `process.env`, injected by the calling MCP client. See the credential
  handling note in `CONTRIBUTING.md`/`CLAUDE.md` if you're touching this.
- Without `VIDEOLENS_API_KEY`, the local client ID is all it takes to read this
  machine's runs from the last hour, so `~/.videolens` is readable by your own
  account only.
- `file_path` takes real MP3, MP4 and MOV files up to 500 MB. Anything else is
  refused before it leaves your computer.
- BYOK is mandatory (not optional) specifically for agent traffic — see
  `mem/20260813-mcp-server-design.md` for why the shared-quota fallback
  used by the web app's BYOK panel was deliberately not carried over here.
