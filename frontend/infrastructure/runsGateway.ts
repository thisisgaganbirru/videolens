import type { MediaSource, RunCreateResponse, RunListResponse, RunStatusResponse } from "@/domain/entities";
import { ApiError, NetworkError } from "@/domain/errors";
import type { ApiKeyStore, AsOwner, CreatedRun, RunsGateway } from "@/domain/ports";
import type { ApiClient } from "./apiClient";
import { FetchFailedError, retryAfterSeconds, SignInUnconfirmedError, UNREADABLE } from "./apiClient";

/* Transport failures (no response at all) are classified in `ApiClient`,
   the one place that calls `fetch` for the caller's own requests. */

/* An error body's `code` and a 402's `limit`/`used`, carried onto the
   `ApiError` so the hook can branch on `code` (`free_runs_used`,
   `device_token_invalid`) instead of matching the sentence. */
function errorExtras(body: unknown): { code?: string; limit?: number; used?: number; scope?: string } {
  if (typeof body !== "object" || body === null) return {};
  const b = body as Record<string, unknown>;
  return {
    code: typeof b.code === "string" ? b.code : undefined,
    limit: typeof b.limit === "number" ? b.limit : undefined,
    used: typeof b.used === "number" ? b.used : undefined,
    /* `device` or `account` (2026-11-13); absent from older servers. */
    scope: typeof b.scope === "string" ? b.scope : undefined,
  };
}

/* ---- Refinement 6 (RUN-16): what a refused POST /api/runs says ----------

   The backend's 4xx `detail` strings are written for people (terms, invalid
   link, media validation, 401/402 codes, and the 429 sentence in
   interface/api/app.py), so they are shown as sent. A 5xx is different: the
   API's own 503s (RunSchedulingError, QuotaExceededError,
   AnalysisUnavailableError) are curated sentences too, but a 500/502/504 is
   an unhandled exception, a proxy page or a gateway timeout, and its body is
   whatever that layer emitted. So a 5xx keeps its detail only when it is a
   503 carrying a short, one-line string; everything else gets one calm line. */
const CREATE_SERVER_TROUBLE = "The server had a problem starting this run. Try again in a moment.";
const CREATE_UNREADABLE_REFUSAL = "The server could not accept this run. Check the link or file and try again.";
const RATE_LIMITED = "You're going a bit fast.";
/* An upload that got no answer at all. The server may refuse an oversize
   body (413) before it has read it, and a browser then sees the connection
   close, not the 413, so the size is the likely cause worth naming. */
const UPLOAD_CUT_OFF =
  "The upload was cut off before the server answered. The file may be over the size limit; otherwise check your connection and try again.";
/* A session is stored here but the request could not go out signed in, so
   it was not sent at all (2026-11-20): sending it anonymous would file the
   run under nobody and keep it past sign-out. Nothing retries a create on
   its own, so the sentence asks for the press. */
const CREATE_SIGN_IN_UNCONFIRMED =
  "Your sign-in could not be confirmed just now, so the run was not sent. Check your connection and try again.";
const DETAIL_MAX = 240;

/** `detail` when it is a plain sentence fit to show, else null. FastAPI's
 *  422 sends an array of objects here; a proxy may send HTML or JSON text. */
function userFacingDetail(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const detail = (body as Record<string, unknown>).detail;
  if (typeof detail !== "string") return null;
  const text = detail.trim();
  if (!text || text.length > DETAIL_MAX || /[\r\n]/.test(text)) return null;
  if (/^[[{<]/.test(text) || /traceback|exception|error:/i.test(text)) return null;
  return text;
}

/** "Try again in about a minute." / "… about 5 minutes." Never "0 minutes". */
function tryAgainIn(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes === 1 ? "Try again in about a minute." : `Try again in about ${minutes} minutes.`;
}

/** The sentence for a refused run creation. */
function createRunFailureMessage(status: number, body: unknown, retryAfter: string | null): string {
  const detail = userFacingDetail(body);
  /* 2026-11-13: a signed-in BYOK person may run one long video at a time;
     a second one is refused with this code. That is not "going too fast",
     and any Retry-After is beside the point: the server's sentence says
     what to wait for. */
  if (status === 429 && errorExtras(body).code === "long_run_in_progress") {
    return detail ?? "You already have a long video processing. Wait for it to finish.";
  }
  /* 2026-11-13, paid plan: a paid account past its monthly cap on extra
     runs. Its own quiet sentence and no upgrade offer (it is already paid);
     the cap comes from the body's `limit`. Since 2026-11-14 the included
     runs count a day, so they come back at the daily reset even though the
     extra-run cap holds until next month. Never "tomorrow" (UX fix spec,
     2026-11-14): the reset is a fixed UTC time, which is today for many
     readers. */
  const extras = errorExtras(body);
  if (status === 402 && extras.code === "extra_runs_cap") {
    return extras.limit !== undefined
      ? `You’ve reached this month’s limit of ${extras.limit} extra runs. Your included runs still reset every day.`
      : "You’ve reached this month’s limit of extra runs. Your included runs still reset every day.";
  }
  /* 2026-11-20: the 429 for too many failed credentials from one network has
     no code and its own sentence (wait a few minutes). Only the per-IP rate
     limit's sentence opens with RATE_LIMITED, so any other detail is shown as
     sent rather than turned into "going a bit fast". */
  if (status === 429 && detail && !detail.startsWith(RATE_LIMITED)) return detail;
  if (status === 429) {
    const wait = retryAfterSeconds(retryAfter);
    if (wait !== null) return `${RATE_LIMITED} ${tryAgainIn(wait)}`;
    return detail ?? `${RATE_LIMITED} Wait a minute and try again.`;
  }
  if (status >= 500) return status === 503 && detail ? detail : CREATE_SERVER_TROUBLE;
  return detail ?? CREATE_UNREADABLE_REFUSAL;
}

/** What makes two starts "the same one" when the first got no answer. */
function startSignature(source: MediaSource, byok: boolean): string {
  const { file, url } = source;
  return JSON.stringify([url, file && [file.name, file.size, file.lastModified], byok]);
}

export class FetchRunsGateway implements RunsGateway {
  /* Idempotency keys of starts whose run id never arrived, by
     `startSignature`. If the connection drops after the server accepted a
     start, pressing Analyze again sends the same key and gets that run back
     instead of a second one. A key is dropped once its run id is here, so
     analyzing the same thing again on purpose is a new run. Keeping it after
     a refusal is safe: the server frees the key of a start it refused. */
  private readonly unansweredStarts = new Map<string, string>();

  constructor(
    private readonly client: ApiClient,
    private readonly apiKeyStore: ApiKeyStore
  ) {}

  /* BYOK: the Gemini key travels ONLY on run creation (POST /api/runs), the
     one endpoint that reads it (backend interface/api/routes.py create_run).
     Polling a run and listing history never needed it, and before 2026-11-01
     it rode along on every one of those requests too — dozens per run, each a
     fresh copy of the secret on the wire for no reason.

     Everything else about who is calling (`X-Client-ID`, `X-Device-Token`,
     and since auth phase 2 the bearer token when someone is signed in) comes
     from `ApiClient`, on every request. */
  private send(path: string, init: RequestInit = {}, { withGeminiKey = false }: { withGeminiKey?: boolean } = {}) {
    const { extra } = this.keyHeaders(withGeminiKey);
    return this.client.sendAs(path, init, extra);
  }

  /* The key header, and whether it is being sent. Read once per request, so
     `createRun` reports exactly what went out (2026-11-27: a run made on the
     person's own key is the only kind whose token counts are shown). */
  private keyHeaders(withGeminiKey: boolean): { extra: Record<string, string>; byok: boolean } {
    const extra: Record<string, string> = {};
    if (withGeminiKey) {
      const geminiApiKey = this.apiKeyStore.get();
      if (geminiApiKey) extra["X-Gemini-Api-Key"] = geminiApiKey;
    }
    return { extra, byok: "X-Gemini-Api-Key" in extra };
  }

  /** A 2xx whose body will not parse is still a server-side problem — we
   *  reached it, it answered, the answer was unusable — so it stays an
   *  `ApiError`, just with its own specific message instead of a `detail`. */
  private async parse<T>(res: Response): Promise<T> {
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError(UNREADABLE);
    }
  }

  async createRun(source: MediaSource, signal?: AbortSignal): Promise<CreatedRun> {
    const formData = new FormData();
    if (source.file) formData.append("file", source.file);
    if (source.url) formData.append("url", source.url);
    formData.append("accept_terms", "true");

    let res: Response;
    let owner: string | null;
    const { extra, byok } = this.keyHeaders(true);
    const signature = startSignature(source, byok);
    const startKey = this.unansweredStarts.get(signature) ?? crypto.randomUUID();
    this.unansweredStarts.set(signature, startKey);
    formData.append("idempotency_key", startKey);
    try {
      ({ res, owner } = await this.client.sendAs("/api/runs", { method: "POST", body: formData, signal }, extra));
    } catch (error) {
      /* Only a failure of the fetch itself says anything about the upload.
         The sign-in check fails before a byte is sent. */
      if (error instanceof SignInUnconfirmedError) throw new NetworkError(CREATE_SIGN_IN_UNCONFIRMED);
      if (source.file && error instanceof FetchFailedError) throw new NetworkError(UPLOAD_CUT_OFF);
      throw error;
    }

    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(
        createRunFailureMessage(res.status, body, res.headers.get("Retry-After")),
        res.status,
        errorExtras(body)
      );
    }

    const run = await this.parse<RunCreateResponse>(res);
    this.unansweredStarts.delete(signature);
    return { ...run, owner, byok };
  }

  async getRun(runId: string): Promise<RunStatusResponse> {
    const { res } = await this.send(`/api/runs/${runId}`);
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      /* The code rides along so a poll can tell the deletion hold's 410
         (`account_pending_deletion`) from any other refusal. */
      throw new ApiError(body?.detail || `Could not fetch run status (${res.status})`, res.status, {
        code: errorExtras(body).code,
      });
    }
    return this.parse<RunStatusResponse>(res);
  }

  async listRuns(): Promise<AsOwner<RunListResponse>> {
    const { res, owner } = await this.send("/api/runs");
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(body?.detail || `Could not fetch run history (${res.status})`, res.status);
    }
    return { ...(await this.parse<RunListResponse>(res)), owner };
  }
}
