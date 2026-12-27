import { setTimeout as sleep } from "node:timers/promises";
import { VideoLensApiError, VideoLensClient, type RunStatusResponse } from "./client.js";

const POLL_INTERVAL_MS = 5_000;

/** The run goes on; only the waiting stopped. */
export class StillRunningError extends VideoLensApiError {}

export async function pollUntilFinished(
  client: VideoLensClient,
  runId: string,
  waitSeconds: number,
  signal: AbortSignal,
): Promise<RunStatusResponse> {
  const deadline = Date.now() + waitSeconds * 1_000;

  // Aborted: nobody is waiting for this answer any more.
  while (Date.now() < deadline && !signal.aborted) {
    const run = await client.getRun(runId);
    if (run.status === "complete" || run.status === "failed") {
      return run;
    }
    await sleep(POLL_INTERVAL_MS, undefined, { signal }).catch(() => {});
  }

  throw new StillRunningError(
    `Run ${runId} did not finish within ${waitSeconds}s. It may still complete — check with list_recent_runs.`,
  );
}
