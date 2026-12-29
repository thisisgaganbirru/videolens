"use client";

import { useSyncExternalStore } from "react";
import { apiKeyStore } from "@/infrastructure/container";
import type { ApiKeyInfo } from "@/domain/ports";

/* The stored key, read through the store's own subscription (2026-11-20), so
   a key saved or removed in another tab, or by anything else in this one, is
   what the page shows. The server snapshots are empty: nothing is read from
   localStorage during the prerender or hydration, and the client value
   follows right after, which keeps the static export's HTML and the first
   client render identical. */
const subscribeKey = (onChange: () => void) => apiKeyStore.subscribe(onChange);
const readKey = () => apiKeyStore.get();
const noKey = () => "";
const NO_INFO: ApiKeyInfo = { name: "", refused: false };
const readInfo = () => apiKeyStore.info();
const noInfo = () => NO_INFO;

/** Both writes report whether they stuck: a browser may refuse storage. */
function save(key: string, name?: string): boolean {
  apiKeyStore.set(key, name);
  return apiKeyStore.get() === key.trim();
}

function rename(name: string): boolean {
  apiKeyStore.rename(name);
  return apiKeyStore.info().name === name.trim();
}

function remove(): void {
  apiKeyStore.set("");
}

/** The bring-your-own-key page's state: what is in localStorage right now
 *  (`stored` is "" when there is no key) and the ways to change it. What is
 *  being typed belongs to the page. */
export function useGeminiApiKey() {
  const stored = useSyncExternalStore(subscribeKey, readKey, noKey);
  const info = useSyncExternalStore(subscribeKey, readInfo, noInfo);
  return { stored, name: info.name, refused: info.refused, save, rename, remove };
}
