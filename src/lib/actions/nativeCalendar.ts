import { useEffect, useState } from "react";
import { calendarEventFor } from "@/lib/actions";
import { parseFor } from "@/lib/parse";
import type { SavedItem } from "@/lib/savedItems";
import type { IcsEvent } from "./ics";

/**
 * The Morph menu bar app (macos/) writes events straight into the Mac's calendar, which
 * syncs them to Outlook, and reminders and checklists into Reminders, which syncs to the iPhone. In a normal browser there's no bridge and the .ics download is used.
 */
type Bridge = { postMessage: (message: unknown) => Promise<unknown> };

function bridge(): Bridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { webkit?: { messageHandlers?: { morphCalendar?: Bridge } } };
  return w.webkit?.messageHandlers?.morphCalendar ?? null;
}

export const hasNativeCalendar = () => bridge() !== null;

/** Adds or updates the event (matched by uid); resolves to the calendar's name. */
export async function saveToCalendar(event: IcsEvent): Promise<string> {
  const b = bridge();
  if (!b) throw new Error("No calendar bridge");
  const reply = (await b.postMessage({
    action: "save",
    event: { ...event, start: event.start.toISOString(), end: event.end?.toISOString() ?? null },
  })) as { calendar: string };
  return reply.calendar;
}

export async function removeFromCalendar(uid: string): Promise<void> {
  await bridge()?.postMessage({ action: "remove", uid });
}

const uidFor = (item: SavedItem) => `${item.id}@morph`;

/** Saved events go to the calendar; an item that stopped being a dated event leaves it. */
export async function syncItemToCalendar(item: SavedItem): Promise<string | null> {
  if (!hasNativeCalendar()) return null;
  const event =
    item.intent === "event" ? calendarEventFor(item.intent, parseFor(item.intent, item.text, { ref: new Date(item.createdAt) }), uidFor(item)) : null;
  if (!event) {
    await removeFromCalendar(uidFor(item));
    return null;
  }
  return saveToCalendar(event);
}

export const removeItemFromCalendar = (item: SavedItem) => removeFromCalendar(uidFor(item));

type ReminderItem = { title: string; due: string | null; hasTime: boolean };

/**
 * What a card puts in Apple Reminders (which syncs to the iPhone): a reminder card is one
 * reminder, a checklist is one per item. Null for cards that don't belong there.
 */
export function remindersFor(item: SavedItem): { kind: "reminder" | "checklist"; items: ReminderItem[] } | null {
  if (item.intent === "reminder") {
    const d = parseFor("reminder", item.text, { ref: new Date(item.createdAt) });
    return { kind: "reminder", items: [{ title: d.task || "Reminder", due: d.when?.toISOString() ?? null, hasTime: d.hasTime }] };
  }
  if (item.intent === "todo") {
    const d = parseFor("todo", item.text);
    return d.items.length ? { kind: "checklist", items: d.items.map((title) => ({ title, due: null, hasTime: false })) } : null;
  }
  return null;
}

/** Saved reminders and checklists go to Reminders; an item that stopped being one leaves it. */
export async function syncItemToReminders(item: SavedItem): Promise<string | null> {
  const b = bridge();
  if (!b) return null;
  const reminders = remindersFor(item);
  if (!reminders) {
    await b.postMessage({ action: "removeReminders", uid: uidFor(item) });
    return null;
  }
  const reply = (await b.postMessage({ action: "saveReminders", uid: uidFor(item), ...reminders })) as { list: string };
  return reply.list;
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
