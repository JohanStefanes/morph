"use client";

import { useSyncExternalStore } from "react";
import { obsidianEntryFor } from "@/lib/obsidian";
import { parseFor } from "@/lib/parse";
import { refOf, type SavedItem, savedItems } from "@/lib/savedItems";

export type ObsidianStatus = { enabled: boolean; autosave?: boolean; vault?: string; folder?: string };

let status: ObsidianStatus = { enabled: false };
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded) return;
  loaded = true;
  fetch("/api/obsidian")
    .then((r) => (r.ok ? r.json() : { enabled: false }))
    .then((s: ObsidianStatus) => {
      status = s;
      listeners.forEach((l) => l());
    })
    .catch(() => {});
}

/** Whether the server has a vault configured (OBSIDIAN_VAULT), fetched once per page load. */
export function useObsidian(): ObsidianStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      load();
      return () => listeners.delete(l);
    },
    () => status,
    () => status,
  );
}

/** Append a saved card to the vault and remember that it was sent. Returns the note's path. */
export async function sendToObsidian(item: SavedItem, label: string): Promise<string> {
  const savedAt = new Date(item.createdAt);
  const data = parseFor(item.intent, item.text, { ref: refOf(item) });
  const entry = obsidianEntryFor(item.intent, data, { summary: item.summary, label, text: item.text, savedAt, category: item.category });
  const res = await fetch("/api/obsidian", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entry) });
  const body = (await res.json().catch(() => ({}))) as { file?: string; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Obsidian write failed (${res.status})`);
  savedItems.update((list) => list.map((x) => (x.id === item.id ? { ...x, obsidianAt: Date.now() } : x)));
  return body.file ?? entry.file;
}
