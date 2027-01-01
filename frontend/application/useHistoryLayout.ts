"use client";

import { useSyncExternalStore } from "react";
import type { HistoryLayout } from "@/domain/ports";
import { historyLayoutStore } from "@/infrastructure/container";

/* Grid or list (owner, 2026-12-27: the person's choice). Per device, like the
   theme: a phone and a desktop want different answers. */

let chosen: HistoryLayout | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const current = (): HistoryLayout => (chosen ??= historyLayoutStore.read());
const onServer = (): HistoryLayout => "grid";

export function chooseHistoryLayout(layout: HistoryLayout): void {
  chosen = layout;
  historyLayoutStore.write(layout);
  listeners.forEach((listener) => listener());
}

export function useHistoryLayout(): HistoryLayout {
  return useSyncExternalStore(subscribe, current, onServer);
}
