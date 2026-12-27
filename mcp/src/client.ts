import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Config } from "./config.js";

export interface RunCreateResponse {
  run_id: string;
  status: "queued" | "processing" | "complete" | "failed";
}

export interface VideoAnalysis {
  title: string;
  summary: string;
  transcript: string;
  screen_text: string;
  markdown: string;
}

export interface RunStatusResponse {
  run_id: string;
  status: "queued" | "processing" | "complete" | "failed";
  stage?: string | null;
  result?: VideoAnalysis | null;
  duration_seconds?: number | null;
  error?: string | null;
}

export interface RunMediaImage {
  index: number;
  kind: "image" | "video";
  at_seconds: number | null;
  /** A JPEG data URL, or null when that picture could not be made. */
  image: string | null;
}

export interface RunMediaResponse {
  run_id: string;
  status: "queued" | "processing" | "complete" | "failed";
  kind: "frames" | "slides" | null;
  images: RunMediaImage[];
}

export interface RunSummary {
  run_id: string;
  status: "queued" | "processing" | "complete" | "failed";
  title?: string | null;
  created_at: string;
}

export interface InstagramReel {
  url: string;
  caption: string | null;
  posted_at: string | null;
  view_count: number | null;
  like_count: number | null;
  comment_count: number | null;
}

export interface InstagramReelPage {
  username: string;
  items: InstagramReel[];
  next_cursor: string | null;
}

export class VideoLensApiError extends Error {}

export class VideoLensClient {
  constructor(
    private readonly config: Config,
    private readonly clientId: string,
  ) {}

  async createRun(input: { filePath?: string; url?: string; includeMedia?: boolean }): Promise<RunCreateResponse> {
    const form = new FormData();
    form.set("accept_terms", "true");
    if (input.includeMedia) form.set("include_media", "true");

    if (input.filePath) {
      const bytes = await readFile(input.filePath);
      form.set("file", new Blob([bytes]), basename(input.filePath));
    } else if (input.url) {
      form.set("url", input.url);
    } else {
      throw new VideoLensApiError("Either file_path or url is required.");
    }

    return this.request<RunCreateResponse>("create run", "/api/runs", { method: "POST", body: form });
  }

  async getRun(runId: string): Promise<RunStatusResponse> {
    return this.request<RunStatusResponse>(`fetch run ${runId}`, `/api/runs/${encodeURIComponent(runId)}`);
  }

  async getRunMedia(runId: string): Promise<RunMediaResponse> {
    return this.request<RunMediaResponse>(
      `fetch the pictures of run ${runId}`,
      `/api/runs/${encodeURIComponent(runId)}/media`,
    );
  }

  async listRuns(): Promise<RunSummary[]> {
    return (await this.request<{ runs: RunSummary[] }>("list runs", "/api/runs")).runs;
  }

  async listAccountReels(input: { username: string; posts: number; cursor?: string }): Promise<InstagramReelPage> {
    if (!this.config.videolensApiKey) {
      throw new VideoLensApiError(
        "Looking up an Instagram account needs a VideoLens API key. Create one in the VideoLens web app's account " +
          "settings and set it as VIDEOLENS_API_KEY in this server's \"env\" block, then restart the server.",
      );
    }
    const query = new URLSearchParams({ posts: String(input.posts) });
    if (input.cursor) query.set("cursor", input.cursor);
    const page = await this.request<InstagramReelPage>(
      "look up the account",
      `/api/instagram/accounts/${encodeURIComponent(input.username)}/reels?${query}`,
    );
    return {
      username: page.username,
      // Picked field by field: the API's `video_url` is a signed, temporary
      // link that has no business in a conversation.
      items: page.items.map((reel) => ({
        url: reel.url,
        caption: reel.caption,
        posted_at: reel.posted_at,
        view_count: reel.view_count,
        like_count: reel.like_count,
        comment_count: reel.comment_count,
      })),
      next_cursor: page.next_cursor,
    };
  }

  private async request<T>(action: string, path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      "X-Client-ID": this.clientId,
      "X-Gemini-Api-Key": this.config.geminiApiKey,
    };
    if (this.config.videolensApiKey) headers["X-Api-Key"] = this.config.videolensApiKey;

    // Redirects are refused: fetch would repeat both key headers to wherever
    // the redirect points.
    const response = await fetch(`${this.config.baseUrl}${path}`, { ...init, headers, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      throw new VideoLensApiError(
        `Failed to ${action}: the server redirected. Set VIDEOLENS_API_BASE_URL to the API's final address.`,
      );
    }
    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after");
      const wait = retryAfter && /^\d+$/.test(retryAfter) ? ` Try again in ${retryAfter} seconds.` : "";
      throw new VideoLensApiError(`${await this.reason(response, action)}${wait}`);
    }
    return (await response.json()) as T;
  }

  /** The API's own sentence, which is written for a person, without the JSON around it. */
  private async reason(response: Response, action: string): Promise<string> {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
    const detail = body?.detail;
    if (response.status === 401 && this.config.videolensApiKey) {
      return (
        "VideoLens didn't accept the API key in VIDEOLENS_API_KEY. Create a new one in the VideoLens web app's " +
        "account settings, put it in this server's \"env\" block, then restart the server."
      );
    }
    if (typeof detail === "string" && detail.trim()) return detail.trim();
    return `VideoLens couldn't ${action} (error ${response.status}).`;
  }
}
