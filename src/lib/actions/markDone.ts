import { completeTasks, remindersFor, tasksAppFor } from "@/lib/actions/nativeCalendar";
import { notify } from "@/lib/notify";
import { type SavedItem, savedItems } from "@/lib/savedItems";

/**
 * Checks cards off here and in TickTick or Reminders, wherever their tasks went. A card that
 * came from TickTick then leaves (like it would once done there); one typed in Morph stays,
 * crossed out. A card TickTick couldn't check off stays open.
 */
export async function markDone(items: SavedItem[]): Promise<void> {
  const results = await Promise.allSettled(items.map((item) => (tasksAppFor(item) ? completeTasks(item) : Promise.resolve())));
  const done = items.filter((_, i) => results[i].status === "fulfilled");
  const now = Date.now();
  const byId = new Map(done.map((item) => [item.id, item]));
  savedItems.update((list) =>
    list.flatMap((x) => {
      const item = byId.get(x.id);
      if (!item) return [x];
      if (item.tickTick) return [];
      return [{ ...x, doneAt: now, doneItems: remindersFor(item)?.items.map((t) => t.title) ?? [] }];
    }),
  );
  if (done.length) notify(done.length === 1 ? done[0].summary : `${done.length} cards`, { lead: "Done" });
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) notify(failed.reason instanceof Error ? failed.reason.message : "Couldn't check it off", { lead: tasksAppFor(items[0]) ?? "Done" });
}
