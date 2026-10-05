import { parseFor } from "@/lib/parse";
import type { SavedItem } from "@/lib/savedItems";

export type TimelineGroup = "overdue" | "next" | "anytime" | "past";
export type TimelineEntry = { item: SavedItem; group: TimelineGroup; when: Date | null; hasTime: boolean };

const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();

/**
 * When a saved card happens: TickTick's date wins, then a pending alert, then the date in its
 * text (read against the day it was saved, so "tomorrow" stays that day).
 */
export function whenOf(item: SavedItem): { when: Date | null; hasTime: boolean } {
  if (item.tickTick) return { when: item.tickTick.due ? new Date(item.tickTick.due) : null, hasTime: item.tickTick.hasTime };
  const ref = { ref: new Date(item.createdAt) };
  switch (item.intent) {
    case "event": {
      const d = parseFor("event", item.text, ref);
      return { when: d.date, hasTime: d.hasTime };
    }
    case "reminder": {
      const d = parseFor("reminder", item.text, ref);
      return { when: d.when, hasTime: d.hasTime };
    }
    case "travel":
      return { when: parseFor("travel", item.text, ref).start, hasTime: false };
    case "countdown":
      return { when: parseFor("countdown", item.text, ref).date, hasTime: false };
    case "timer":
      return { when: item.dueAt ? new Date(item.dueAt) : null, hasTime: true };
    default:
      return { when: null, hasTime: false };
  }
}

/**
 * Saved cards in the order they matter: open reminders whose time has passed (latest first),
 * what's coming up (soonest first), cards without a date (newest first), then what's over or done.
 */
export function timeline(items: SavedItem[], now = Date.now()): TimelineEntry[] {
  const entries = items.map((item): TimelineEntry => {
    const { when, hasTime } = whenOf(item);
    if (item.doneAt) return { item, group: "past", when, hasTime };
    if (!when) return { item, group: "anytime", when, hasTime };
    // A reminder is still to do once its time has passed; an event or trip is simply over.
    const over = (hasTime ? when.getTime() : endOfDay(when)) < now;
    const open = item.intent === "reminder" || (item.intent === "timer" && !item.firedAt);
    return { item, group: !over ? "next" : open ? "overdue" : "past", when, hasTime };
  });
  const rank: Record<TimelineGroup, number> = { overdue: 0, next: 1, anytime: 2, past: 3 };
  const time = (e: TimelineEntry) => e.when?.getTime() ?? e.item.doneAt ?? e.item.createdAt;
  return entries.sort(
    (a, b) =>
      rank[a.group] - rank[b.group] ||
      (a.group === "next" ? time(a) - time(b) : a.group === "anytime" ? b.item.createdAt - a.item.createdAt : time(b) - time(a)),
  );
}
