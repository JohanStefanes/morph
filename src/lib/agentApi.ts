import { z } from "zod";
import { summaryOf } from "@/components/intents/registry";
import { calendarEventFor } from "@/lib/actions";
import { INTENT_KEYS } from "@/lib/laya/types";
import { parseFor } from "@/lib/parse";
import { refOf, type SavedItem } from "@/lib/savedItems";

/**
 * What the Morph MCP server (mcp/) sees of the saved list, through the Mac app's `POST /api`
 * (macos/ShortcutServer). Pure, so it's tested without a browser; Morph.tsx wires it to the page.
 */

/** A saved card as an agent reads it: plain JSON, dates as local ISO strings. */
export type AgentItem = {
  id: number;
  type: SavedItem["intent"];
  label: string;
  summary: string;
  text: string;
  createdAt: string;
  /** When it happens or is due: an event's start, a reminder's alert, a trip's first day. */
  when: string | null;
  allDay: boolean;
  done: boolean;
  /** Checklist items already checked off. */
  doneItems: string[];
  category: string | null;
  /** Where the card went besides Morph. */
  savedTo: string[];
};

/** "2026-10-05T14:30:00+02:00": local time with its offset, so the agent reads the user's clock. */
export function localIso(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`
  );
}

/** When the card happens: TickTick's date wins for a mirrored task, then the calendar reading of the text, then its alert. */
function whenOf(item: SavedItem): { at: number; allDay: boolean } | null {
  if (item.tickTick) return item.tickTick.due === null ? null : { at: item.tickTick.due, allDay: !item.tickTick.hasTime };
  const ref = refOf(item);
  const ev = calendarEventFor(item.intent, parseFor(item.intent, item.text, { ref }), String(item.id), ref);
  if (ev) return { at: ev.start.getTime(), allDay: ev.allDay };
  return item.dueAt ? { at: item.dueAt, allDay: false } : null;
}

export function describeItem(item: SavedItem, label: (type: SavedItem["intent"]) => string): AgentItem {
  const when = whenOf(item);
  const savedTo = [
    item.tickTick || item.tickTickAt ? "TickTick" : item.remindersAt ? "Reminders" : null,
    item.calendarAt ? "Calendar (Outlook)" : null,
    item.obsidianAt ? "Obsidian" : null,
  ].filter((x): x is string => x !== null);
  return {
    id: item.id,
    type: item.intent,
    label: label(item.intent),
    summary: summaryOf(item),
    text: item.text,
    createdAt: localIso(item.createdAt),
    when: when ? localIso(when.at) : null,
    allDay: when?.allDay ?? false,
    done: Boolean(item.doneAt),
    doneItems: item.doneItems ?? [],
    category: item.category ?? null,
    savedTo,
  };
}

export const listFilterSchema = z
  .object({
    type: z.enum(INTENT_KEYS).exclude(["none"]).optional(),
    /** Case-insensitive, matched against the text and the summary. */
    query: z.string().optional(),
    /** Only cards that happen in [from, to] (ISO dates or date-times); cards without a date are left out. */
    from: z.string().optional(),
    to: z.string().optional(),
    includeDone: z.boolean().optional(),
    limit: z.number().int().positive().max(500).optional(),
  })
  .strict();
export type ListFilter = z.infer<typeof listFilterSchema>;

/** A bare date ("2026-10-05") as `to` means the whole day. */
function bound(value: string, end: boolean): number {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = dateOnly ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Not a date: ${value}`);
  if (dateOnly && end) d.setDate(d.getDate() + 1);
  return dateOnly && end ? d.getTime() - 1 : d.getTime();
}

/**
 * The saved cards that match, as agents see them. With a date range they're sorted by when they
 * happen (soonest first); otherwise newest first, like the list in Morph.
 */
export function listItems(items: SavedItem[], filter: ListFilter, label: (type: SavedItem["intent"]) => string): AgentItem[] {
  const from = filter.from ? bound(filter.from, false) : null;
  const to = filter.to ? bound(filter.to, true) : null;
  const q = filter.query?.trim().toLowerCase();
  const ranged = from !== null || to !== null;
  const matched = items
    .filter((x) => !filter.type || x.intent === filter.type)
    .filter((x) => filter.includeDone || !x.doneAt)
    .filter((x) => !q || x.text.toLowerCase().includes(q) || summaryOf(x).toLowerCase().includes(q))
    .map((x) => ({ item: x, when: whenOf(x)?.at ?? null }))
    .filter(({ when }) => !ranged || (when !== null && (from === null || when >= from) && (to === null || when <= to)));
  if (ranged) matched.sort((a, b) => a.when! - b.when!);
  else matched.sort((a, b) => b.item.createdAt - a.item.createdAt);
  return matched.slice(0, filter.limit ?? 100).map(({ item }) => describeItem(item, label));
}

