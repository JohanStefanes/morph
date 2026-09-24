import { calendarEventFor } from "@/lib/actions";
import { parseFor } from "@/lib/parse";
import type { SavedItem } from "@/lib/savedItems";
import type { IcsEvent } from "./ics";

/**
 * The Morph menu bar app (macos/) writes events straight into the Mac's calendar, which
 * syncs them to Outlook. In a normal browser there's no bridge and the .ics download is used.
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
