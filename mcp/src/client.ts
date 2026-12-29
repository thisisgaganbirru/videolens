import { createHash, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { readMediaFile } from "./mediaFile.js";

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

export const SAVED_RUN_SOURCES = ["all", "instagram", "tiktok", "youtube", "files"] as const;

export interface SavedRunSummary {
  run_id: string;
  title: string;
  summary_snippet: string | null;
  created_at: string;
  platform: string | null;
  source_url: string | null;
  uploader: string | null;
  duration_seconds: number | null;
}

export interface SavedRunPage {
  items: SavedRunSummary[];
  next_cursor: string | null;
}

export interface SavedRun extends SavedRunSummary {
  result: VideoAnalysis;
}

type SavedRunSource = Pick<SavedRunSummary, "platform" | "source_url" | "uploader" | "duration_seconds">;
type SavedRunRow = Omit<SavedRunSummary, keyof SavedRunSource> & { source: SavedRunSource };

/** Picked field by field: the API also sends the poster, up to 20 KB of base64 a run. */
function savedRunSummary({ run_id, title, summary_snippet, created_at, source }: SavedRunRow): SavedRunSummary {
  const { platform, source_url, uploader, duration_seconds } = source;
  return { run_id, title, summary_snippet, created_at, platform, source_url, uploader, duration_seconds };
}

export interface StartedRun extends RunCreateResponse {
  /** Call once the outcome has reached the assistant: the next start of the same source is then a new run. */
  delivered(): void;
}

export class VideoLensApiError extends Error {}

/** Asking again may work: no answer arrived, or the same start is still being accepted. */
class RetryableError extends VideoLensApiError {}

const START_RETRY_DELAYS_MS = [1_000, 3_000];

/**
 * Idempotency keys of starts whose outcome never reached the assistant (the
 * connection dropped, or its client gave up waiting), by what was asked for.
 * The API answers a repeated key with the run it already started, so an
 * assistant that simply calls again does not use up a second run. Bounded:
 * the oldest is forgotten, which at worst costs one more run.
 */
export class UndeliveredStarts {
  private static readonly MAX = 100;
  private readonly keys = new Map<string, string>();

  keyFor(asked: string): string {
    const key = this.keys.get(asked) ?? randomUUID();
    this.keys.delete(asked);
    this.keys.set(asked, key);
    if (this.keys.size > UndeliveredStarts.MAX) this.keys.delete(this.keys.keys().next().value!);
    return key;
  }

  delivered(asked: string, key: string): void {
    if (this.keys.get(asked) === key) this.keys.delete(asked);
  }
}

export interface ClientOptions {
  baseUrl: string;
  /** The credential headers, asked for again on every request. */
  headers: () => Record<string, string>;
  /** What to say when the API does not accept them. */
  refusedMessage: string;
}

export class VideoLensClient {
  constructor(
    private readonly options: ClientOptions,
    private readonly undelivered = new UndeliveredStarts(),
  ) {}

  async createRun(input: { filePath?: string; url?: string; includeMedia?: boolean }): Promise<StartedRun> {
    const form = new FormData();
    form.set("accept_terms", "true");
    if (input.includeMedia) form.set("include_media", "true");

    let source: string[];
    if (input.filePath) {
      const { name, bytes } = await readMediaFile(input.filePath);
      source = [name, createHash("sha256").update(bytes).digest("hex")];
      form.set("file", new Blob([bytes]), name);
    } else if (input.url) {
      source = [input.url];
      form.set("url", input.url);
    } else {
      throw new VideoLensApiError("Either file_path or url is required.");
    }

    const asked = createHash("sha256").update(JSON.stringify([source, !!input.includeMedia])).digest("hex");
    const key = this.undelivered.keyFor(asked);
    form.set("idempotency_key", key);

    const run = await this.startWithRetries(form);
    return { ...run, delivered: () => this.undelivered.delivered(asked, key) };
  }

  /** Safe to repeat only because `form` carries an idempotency key. */
  private async startWithRetries(form: FormData): Promise<RunCreateResponse> {
    for (const delay of START_RETRY_DELAYS_MS) {
      try {
        return await this.request<RunCreateResponse>("create run", "/api/runs", { method: "POST", body: form });
      } catch (err) {
        if (!(err instanceof RetryableError)) throw err;
        await sleep(delay);
      }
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

  async searchSavedRuns(input: {
    query?: string;
    source: (typeof SAVED_RUN_SOURCES)[number];
    cursor?: string;
  }): Promise<SavedRunPage> {
    const query = new URLSearchParams({ source: input.source });
    if (input.query) query.set("q", input.query);
    if (input.cursor) query.set("cursor", input.cursor);
    const page = await this.request<{ items: SavedRunRow[]; next_cursor: string | null }>(
      "search the saved runs",
      `/api/history?${query}`,
    );
    return { items: page.items.map(savedRunSummary), next_cursor: page.next_cursor };
  }

  async getSavedRun(runId: string): Promise<SavedRun> {
    const run = await this.request<SavedRunRow & { result: VideoAnalysis }>(
      "open the saved run",
      `/api/history/${encodeURIComponent(runId)}`,
    );
    return { ...savedRunSummary(run), result: run.result };
  }

  async listAccountReels(input: { username: string; posts: number; cursor?: string }): Promise<InstagramReelPage> {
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
    const headers = this.options.headers();

    // Redirects are refused: fetch would repeat the key header to wherever
    // the redirect points.
    const response = await fetch(`${this.options.baseUrl}${path}`, { ...init, headers, redirect: "manual" }).catch(() => {
      throw new RetryableError(`Couldn't ${action}: VideoLens didn't answer. Check the connection, then try again.`);
    });
    if (response.status >= 300 && response.status < 400) {
      throw new VideoLensApiError(
        `Failed to ${action}: the server redirected. Set VIDEOLENS_API_BASE_URL to the API's final address.`,
      );
    }
    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after");
      const wait = retryAfter && /^\d+$/.test(retryAfter) ? ` Try again in ${retryAfter} seconds.` : "";
      const Refusal = response.status === 409 ? RetryableError : VideoLensApiError;
      throw new Refusal(`${await this.reason(response, action)}${wait}`);
    }
    return (await response.json()) as T;
  }

  /** The API's own sentence, which is written for a person, without the JSON around it. */
  private async reason(response: Response, action: string): Promise<string> {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
    const detail = body?.detail;
    if (response.status === 401) return this.options.refusedMessage;
    if (typeof detail === "string" && detail.trim()) return detail.trim();
    return `VideoLens couldn't ${action} (error ${response.status}).`;
  }
}
