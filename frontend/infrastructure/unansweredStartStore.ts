import type { UnansweredStartStore } from "@/domain/ports";

/* localStorage, not memory: what this is for is the app closing mid-request.
   Only ids and times; never the link or the file name. Every access is
   wrapped: with storage blocked nothing is remembered, as before. */
const KEY = "videolens-unanswered-starts";

export class LocalStorageUnansweredStartStore implements UnansweredStartStore {
  list(): Record<string, number> {
    try {
      const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "{}");
      if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
      return Object.fromEntries(
        Object.entries(stored).filter((entry): entry is [string, number] => typeof entry[1] === "number")
      );
    } catch {
      return {};
    }
  }

  add(): string {
    const id = crypto.randomUUID();
    this.write({ ...this.list(), [id]: Date.now() });
    return id;
  }

  remove(ids: string[]): void {
    const starts = this.list();
    for (const id of ids) delete starts[id];
    this.write(starts);
  }

  private write(starts: Record<string, number>): void {
    try {
      if (Object.keys(starts).length === 0) window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, JSON.stringify(starts));
    } catch {
      /* not remembered */
    }
  }
}
