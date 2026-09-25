import { z } from "zod";
import { INTENT_KEYS } from "@/lib/laya/types";

/** Completed cards, persisted in localStorage until the user deletes them. */
export const savedItemSchema = z.object({
  id: z.number(),
  intent: z.enum(INTENT_KEYS).exclude(["none"]),
  summary: z.string(),
  text: z.string(),
  createdAt: z.number(),
  /** When a reminder or timer should alert (ms since epoch), and when it did. */
  dueAt: z.number().nullish(),
  firedAt: z.number().nullish(),
  /** Expense category as classified when saved; the text alone doesn't carry it. */
  category: z.string().nullish(),
  /** When the card was written to Apple Reminders or TickTick, which then does the alerting. */
  remindersAt: z.number().nullish(),
  /** When the card was checked off in TickTick (every item, for a checklist); null once reopened. */
  doneAt: z.number().nullish(),
  /** Checklist items checked off in TickTick, by title. */
  doneItems: z.array(z.string()).nullish(),
  /** When the card's tasks were last written to TickTick (so it can be checked off from here). */
  tickTickAt: z.number().nullish(),
  /**
   * A task mirrored from TickTick (the Mac app keeps these in step): its title and date there,
   * which win over reading the text, and the list it's in. Cleared when the card is edited in
   * Morph, until TickTick has the edit.
   */
  tickTick: z
    .object({ title: z.string(), due: z.number().nullable(), hasTime: z.boolean(), list: z.string(), projectId: z.string() })
    .nullish(),
  /** When the card was added to the calendar (Outlook) with "Add to Outlook"; edits then update it. */
  calendarAt: z.number().nullish(),
  /** When the card was written to the Obsidian vault. */
  obsidianAt: z.number().nullish(),
});
export type SavedItem = z.infer<typeof savedItemSchema>;

const KEY = "morph:saved:v1";
const EMPTY: SavedItem[] = [];
let items: SavedItem[] | null = null;
/** Demo mode records into memory only, so it never touches the user's saved list. */
let ephemeral = false;
const listeners = new Set<() => void>();

function load(): SavedItem[] {
  try {
    const parsed = z.array(savedItemSchema).safeParse(JSON.parse(localStorage.getItem(KEY) ?? "[]"));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export const savedItems = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    // Keep tabs in sync.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || ephemeral) return;
      items = load();
      listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },
  getSnapshot(): SavedItem[] {
    if (items === null) items = load();
    return items;
  },
  getServerSnapshot(): SavedItem[] {
    return EMPTY;
  },
  update(fn: (prev: SavedItem[]) => SavedItem[]) {
    items = fn(savedItems.getSnapshot());
    if (!ephemeral) {
      try {
        localStorage.setItem(KEY, JSON.stringify(items));
      } catch {
        // Storage full or blocked: keep the in-memory list for this session.
      }
    }
    listeners.forEach((l) => l());
  },
  setEphemeral(on: boolean) {
    if (ephemeral === on) return;
    ephemeral = on;
    items = on ? [] : load();
    listeners.forEach((l) => l());
  },
};

const EXPORT_VERSION = 1;

/** Everything saved, as a JSON file the user keeps (or imports on another machine). */
export function exportItems(items: SavedItem[]): string {
  return JSON.stringify({ app: "morph", version: EXPORT_VERSION, exportedAt: new Date().toISOString(), items }, null, 2);
}

/**
 * Parse an export (or a bare array of items). Returns the valid items; items whose id
 * already exists are skipped by `mergeImported`, so importing twice is harmless.
 */
export function parseImport(json: string): { items: SavedItem[]; skipped: number } {
  const raw: unknown = JSON.parse(json);
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" && "items" in raw && Array.isArray(raw.items) ? raw.items : null;
  if (!list) throw new Error("Not a Morph export");
  const items: SavedItem[] = [];
  let skipped = 0;
  for (const entry of list) {
    const parsed = savedItemSchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
    else skipped++;
  }
  return { items, skipped };
}

export function mergeImported(current: SavedItem[], incoming: SavedItem[]): { list: SavedItem[]; added: number } {
  const ids = new Set(current.map((x) => x.id));
  const fresh = incoming.filter((x) => !ids.has(x.id));
  const list = [...current, ...fresh].sort((a, b) => b.createdAt - a.createdAt);
  return { list, added: fresh.length };
}

let last = 0;
/** Unique, increasing ids that never collide with ones already saved. */
export function newId() {
  last = Math.max(Date.now(), last + 1);
  return last;
}
