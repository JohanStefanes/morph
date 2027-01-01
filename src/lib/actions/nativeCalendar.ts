import { useEffect, useState } from "react";
import { calendarEventFor } from "@/lib/actions";
import { parseFor } from "@/lib/parse";
import { refOf, type SavedItem } from "@/lib/savedItems";
import type { IcsEvent } from "./ics";

/**
 * The Morph menu bar app (macos/) writes events straight into the Mac's calendar, which
 * syncs them to Outlook, and reminders and checklists into TickTick or Apple Reminders (the Mac
 * app picks, see macos/TickTickSync.swift), which sync to the iPhone. In a normal browser there's
 * no bridge and the .ics download is used.
 */
type Bridge = { postMessage: (message: unknown) => Promise<unknown> };

function bridge(): Bridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { webkit?: { messageHandlers?: { morphCalendar?: Bridge } } };
  return w.webkit?.messageHandlers?.morphCalendar ?? null;
}

export const hasNativeCalendar = () => bridge() !== null;

/**
 * Adds or updates the event (matched by uid); resolves to the calendar's name. With
 * `onlyIfAdded`, only an event that's already in the calendar is updated (null otherwise).
 */
export async function saveToCalendar(event: IcsEvent, { onlyIfAdded = false } = {}): Promise<string | null> {
  const b = bridge();
  if (!b) throw new Error("No calendar bridge");
  const reply = (await b.postMessage({
    action: "save",
    onlyIfAdded,
    event: { ...event, start: event.start.toISOString(), end: event.end?.toISOString() ?? null },
  })) as { calendar: string | null };
  return reply.calendar;
}

export async function removeFromCalendar(uid: string): Promise<void> {
  await bridge()?.postMessage({ action: "remove", uid });
}

export const uidFor = (item: SavedItem) => `${item.id}@morph`;

/**
 * Keeps a saved card's calendar entry in step: one you added ("Add to Outlook") is updated,
 * or added again after an undo; one you never added stays out. A card that no longer has a date
 * leaves the calendar.
 */
export async function syncItemToCalendar(item: SavedItem): Promise<string | null> {
  if (!hasNativeCalendar()) return null;
  // Every card with "Add to Outlook": events, and reminders, trips, countdowns and habits too.
  const event = calendarEventFor(item.intent, parseFor(item.intent, item.text, { ref: refOf(item) }), uidFor(item));
  if (!event) {
    await removeFromCalendar(uidFor(item));
    return null;
  }
  return saveToCalendar(event, { onlyIfAdded: !item.calendarAt });
}

export const removeItemFromCalendar = (item: SavedItem) => removeFromCalendar(uidFor(item));

type ReminderItem = { title: string; due: string | null; hasTime: boolean; alertMinutes?: number };

/**
 * What a card puts in TickTick or Apple Reminders (which sync to the iPhone): a reminder card is
 * one task, a checklist is one per item, and an event is one task at its time that alerts 15
 * minutes before (TickTick only). Null for cards that don't belong there.
 */
export function remindersFor(item: SavedItem): { kind: "reminder" | "checklist" | "event"; items: ReminderItem[] } | null {
  // A task from TickTick is what TickTick says, whatever words its title happens to contain.
  if (item.tickTick) {
    const { title, due, hasTime } = item.tickTick;
    return { kind: "reminder", items: [{ title, due: due === null ? null : new Date(due).toISOString(), hasTime }] };
  }
  if (item.intent === "reminder") {
    const d = parseFor("reminder", item.text, { ref: refOf(item) });
    return { kind: "reminder", items: [{ title: d.task || "Reminder", due: d.when?.toISOString() ?? null, hasTime: d.hasTime }] };
  }
  if (item.intent === "event") {
    const d = parseFor("event", item.text, { ref: refOf(item) });
    return {
      kind: "event",
      items: [{ title: d.title || "Event", due: d.date?.toISOString() ?? null, hasTime: d.hasTime, alertMinutes: d.hasTime ? 15 : undefined }],
    };
  }
  if (item.intent === "todo") {
    const d = parseFor("todo", item.text);
    return d.items.length ? { kind: "checklist", items: d.items.map((title) => ({ title, due: null, hasTime: false })) } : null;
  }
  return null;
}

/**
 * Saved reminders and checklists go to TickTick or Reminders; an item that stopped being one leaves it.
 * `reopen`: the card was checked off and has been rewritten, so its tasks are open again.
 */
export async function syncItemToReminders(item: SavedItem, reopen = false): Promise<string | null> {
  const b = bridge();
  if (!b) return null;
  const reminders = remindersFor(item);
  if (!reminders) {
    await b.postMessage({ action: "removeReminders", uid: uidFor(item) });
    return null;
  }
  const reply = (await b.postMessage({ action: "saveReminders", uid: uidFor(item), ...reminders, list: item.tickTick?.projectId, reopen })) as {
    list: string;
  };
  return reply.list;
}

/** Where a card's tasks live outside Morph, so checking it off here checks it off there too. */
export function tasksAppFor(item: SavedItem): "TickTick" | "Reminders" | null {
  if (!hasNativeCalendar()) return null;
  return item.tickTick || item.tickTickAt ? "TickTick" : item.remindersAt ? "Reminders" : null;
}

/** Checks the card's tasks off in TickTick and Apple Reminders (through the Mac app). */
export async function completeTasks(item: SavedItem): Promise<void> {
  const b = bridge();
  if (!b) throw new Error("Only in the Mac app");
  await b.postMessage({ action: "completeTasks", uid: uidFor(item) });
}

export const removeItemFromReminders = async (item: SavedItem) => {
  await bridge()?.postMessage({ action: "removeReminders", uid: uidFor(item) });
};

export type BusyEvent = { title: string; start: Date; end: Date };

/** Timed events in the Mac's calendars that overlap [start, end). */
export async function busyBetween(start: Date, end: Date): Promise<BusyEvent[]> {
  const b = bridge();
  if (!b) return [];
  const reply = (await b.postMessage({ action: "busy", start: start.toISOString(), end: end.toISOString() })) as {
    events: { title: string; start: string; end: string }[];
  };
  return reply.events.map((e) => ({ title: e.title, start: new Date(e.start), end: new Date(e.end) }));
}

/**
 * What a timed event would clash with, looked up as you type (debounced). The event Morph
 * already saved for this card (same title and start) isn't a clash with itself.
 */
export function useClashes(title: string, start: Date | null, hasTime: boolean, minutes = 60): BusyEvent[] {
  const at = hasTime && start ? start.getTime() : null;
  const key = at === null ? null : `${title}|${at}|${minutes}`;
  const [result, setResult] = useState<{ key: string; events: BusyEvent[] } | null>(null);
  useEffect(() => {
    if (key === null || at === null || !hasNativeCalendar()) return;
    let live = true;
    const t = setTimeout(() => {
      busyBetween(new Date(at), new Date(at + minutes * 60_000)).then(
        (events) => live && setResult({ key, events: events.filter((e) => !(e.title === title && e.start.getTime() === at)) }),
        () => live && setResult({ key, events: [] }),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key, title, at, minutes]);
  // A result for an earlier time or title is stale: show nothing until the new one arrives.
  return result && result.key === key ? result.events : [];
}
