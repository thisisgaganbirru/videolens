import type { ApiKeyInfo, ApiKeyStore } from "@/domain/ports";

const GEMINI_API_KEY_STORAGE_KEY = "videolens-gemini-api-key";
/* Beside the key, never instead of it: a key saved before 2026-12-27 has no
   entry here and reads as unnamed and not refused. Holds no part of the key. */
const GEMINI_API_KEY_INFO_STORAGE_KEY = "videolens-gemini-api-key-info";

type StoredInfo = ApiKeyInfo & { savedAt: number };
const NO_INFO: StoredInfo = { name: "", refused: false, savedAt: 0 };

function parseInfo(raw: string | null): StoredInfo {
  if (!raw) return NO_INFO;
  try {
    const read = JSON.parse(raw) as Partial<StoredInfo> | null;
    return {
      name: typeof read?.name === "string" ? read.name : "",
      refused: read?.refused === true,
      savedAt: typeof read?.savedAt === "number" ? read.savedAt : 0,
    };
  } catch {
    return NO_INFO;
  }
}

/** `<html>` carries this attribute, empty, while a key is saved (2026-11-14,
 *  Android QA run 22). Stamped pre-paint by `BYOK_INIT_SCRIPT` and kept in
 *  step by `useFreeRuns`; CSS reads it to drop the free-runs strip's
 *  reserved space before hydration, since a saved key never shows the strip.
 *  Only presence is read: the key itself never leaves storage. */
export const BYOK_ATTRIBUTE = "data-byok";

/* Blocking, pre-paint (app/layout.tsx): the prerendered /app reserves the
   free-runs strip's height, and the hook only learns about a saved key after
   hydration. Without this a key holder would see that space collapse. */
export const BYOK_INIT_SCRIPT = `(function(){try{if(localStorage.getItem(${JSON.stringify(
  GEMINI_API_KEY_STORAGE_KEY
)}))document.documentElement.setAttribute(${JSON.stringify(BYOK_ATTRIBUTE)},"");}catch(e){}})();`;

// Bring-your-own-key: kept only on-device. Sent with run creation so the
// user's own quota is spent instead of the shared one - never written
// anywhere else, never logged.
export class LocalStorageApiKeyStore implements ApiKeyStore {
  private readonly listeners = new Set<() => void>();
  private infoRaw: string | null = null;
  private infoRead: StoredInfo = NO_INFO;

  get(): string {
    try {
      return window.localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  }

  info(): StoredInfo {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(GEMINI_API_KEY_INFO_STORAGE_KEY);
    } catch {
      /* unreadable: nothing known */
    }
    if (raw !== this.infoRaw) {
      this.infoRaw = raw;
      this.infoRead = parseInfo(raw);
    }
    return this.infoRead;
  }

  set(apiKey: string, name?: string): void {
    const trimmed = apiKey.trim();
    const info: StoredInfo = { name: (name ?? this.info().name).trim(), refused: false, savedAt: Date.now() };
    /* Storage can throw (private mode, blocked site data). Refinement 1 (#5):
       the key is then simply not saved; `get()` keeps reading "" and the
       panel shows no saved key, which is the truth. */
    try {
      if (trimmed) {
        window.localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, trimmed);
        window.localStorage.setItem(GEMINI_API_KEY_INFO_STORAGE_KEY, JSON.stringify(info));
      } else {
        window.localStorage.removeItem(GEMINI_API_KEY_INFO_STORAGE_KEY);
        window.localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
      }
    } catch {
      /* not saved */
    }
    this.notify();
  }

  rename(name: string): void {
    this.writeInfo({ ...this.info(), name: name.trim() });
  }

  noteOutcome({ startedAt, refused }: { startedAt: string; refused: boolean }): void {
    const info = this.info();
    if (info.refused === refused || !(Date.parse(startedAt) >= info.savedAt)) return;
    this.writeInfo({ ...info, refused });
  }

  private writeInfo(info: StoredInfo): void {
    if (!this.get()) return;
    try {
      window.localStorage.setItem(GEMINI_API_KEY_INFO_STORAGE_KEY, JSON.stringify(info));
    } catch {
      /* not saved */
    }
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  /* Same-tab writes notify directly (above); another tab's arrive as a
     `storage` event. The window listener exists only while subscribed. Added
     in Phase 5b so the free-run banner disappears the moment a key is saved. */
  subscribe(listener: () => void): () => void {
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === GEMINI_API_KEY_STORAGE_KEY ||
        event.key === GEMINI_API_KEY_INFO_STORAGE_KEY
      )
        listener();
    };
    this.listeners.add(listener);
    window.addEventListener("storage", onStorage);
    return () => {
      this.listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }
}
