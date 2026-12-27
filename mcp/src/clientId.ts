import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const STATE_DIR = join(homedir(), ".videolens");
const CLIENT_ID_FILE = join(STATE_DIR, "client_id");

/**
 * Stable per-machine identifier, persisted locally. Without a VideoLens key it
 * is all it takes to read this machine's runs from the last hour, so only the
 * user's own account may read the file (Windows ignores the modes; a profile
 * folder is private there already). Created once, reused after.
 */
export function getOrCreateClientId(): string {
  try {
    const existing = readFileSync(CLIENT_ID_FILE, "utf-8").trim();
    if (existing) {
      makePrivate();
      return existing;
    }
  } catch {
    // File doesn't exist yet — fall through to create it.
  }

  const id = `mcp:${randomUUID()}`;
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(CLIENT_ID_FILE, id, { encoding: "utf-8", mode: 0o600 });
  makePrivate();
  return id;
}

/** The modes above only count on creation; versions before 2026-12-27 set none. */
function makePrivate(): void {
  try {
    chmodSync(STATE_DIR, 0o700);
    chmodSync(CLIENT_ID_FILE, 0o600);
  } catch {
    // Not ours to change (a read-only or shared home): the id still works.
  }
}
