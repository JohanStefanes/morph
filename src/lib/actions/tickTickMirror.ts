import { registry } from "@/components/intents/registry";
import { remindersFor, uidFor } from "@/lib/actions/nativeCalendar";
import { dueAtFor } from "@/lib/alerts";
import type { SavedItem } from "@/lib/savedItems";

/** An open task in TickTick, as the Mac app mirrors it (TickTickSync.refresh). */
export type MirroredTask = { uid: string; title: string; due: string | null; hasTime: boolean; list: string; projectId: string };

/**
 * Card text for a TickTick task, date first ("27 September 2026 at 17:00: Call mom"), which
 * reads back the same even when the title mentions a day.
 */
export function textForTask(title: string, due: Date | null, hasTime: boolean): string {
  if (!due) return title;
  const day = due.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const time = hasTime ? ` at ${due.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "";
  return `${day}${time}: ${title}`;
}

/**
 * Keeps the cards for TickTick's open tasks in step with it: new tasks become reminder cards
 * (soonest first, on top), changed ones update, and ones finished or deleted there leave.
 * `editingId` is the card open for editing, which is left alone. Only mirrored cards are touched;
 * removing one here never deletes anything in TickTick. Returns the same list when nothing changed.
 */
export function applyTickTickMirror(
  items: SavedItem[],
  mirror: { tasks: MirroredTask[]; gone: string[] },
  now = Date.now(),
  editingId: number | null = null,
): SavedItem[] {
  const tasks = new Map(mirror.tasks.map((t) => [t.uid, t]));
  const gone = new Set(mirror.gone);
  let changed = false;
  const card = (task: MirroredTask, prev?: SavedItem): SavedItem => {
    const due = task.due ? new Date(task.due) : null;
    const dueAt = dueAtFor("reminder", { task: task.title, when: due, hasTime: task.hasTime }, now);
    return {
      ...prev,
      id: prev?.id ?? Number(task.uid.replace(/@morph$/, "")),
      createdAt: prev?.createdAt ?? now,
      intent: "reminder",
      text: textForTask(task.title, due, task.hasTime),
      summary: registry.reminder.summary({ task: task.title, when: due, hasTime: task.hasTime }),
      dueAt,
      firedAt: prev?.dueAt === dueAt ? prev.firedAt : null,
      remindersAt: prev?.remindersAt ?? now,
      tickTickAt: prev?.tickTickAt ?? now,
      tickTick: { title: task.title, due: due?.getTime() ?? null, hasTime: task.hasTime, list: task.list, projectId: task.projectId },
    };
  };
  const seen = new Set<string>();
  const kept = items.flatMap((item) => {
    const uid = uidFor(item);
    seen.add(uid);
    if (item.id === editingId) return [item];
    if (gone.has(uid)) {
      changed = true;
      return [];
    }
    const task = tasks.get(uid);
    if (!task) return [item];
    const next = card(task, item);
    const same = item.text === next.text && JSON.stringify(item.tickTick) === JSON.stringify(next.tickTick);
    if (same) return [item];
    changed = true;
    return [next];
  });
  const fresh = mirror.tasks
    .filter((t) => !seen.has(t.uid))
    .sort((a, b) => (a.due ?? "~").localeCompare(b.due ?? "~"))
    .map((t) => card(t));
  if (fresh.length) changed = true;
  return changed ? [...fresh, ...kept] : items;
}

/**
 * Folds in what's checked off in TickTick (the Mac app sends Morph uid → titles of done tasks):
 * a checklist remembers its done items, and a card is done once all of them are. Cards TickTick
 * doesn't know about stay as they are. Returns the same list when nothing changed.
 */
export function applyTasksDone(items: SavedItem[], done: Record<string, string[]>, now = Date.now()): SavedItem[] {
  let changed = false;
  const next = items.map((item) => {
    const titles = done[uidFor(item)];
    const all = titles && remindersFor(item)?.items.map((x) => x.title);
    if (!titles || !all?.length) return item;
    const doneItems = all.filter((t) => titles.includes(t));
    const doneAt = doneItems.length === all.length ? (item.doneAt ?? now) : null;
    const same = (item.doneAt ?? null) === doneAt && (item.doneItems ?? []).join("\n") === doneItems.join("\n");
    if (same) return item;
    changed = true;
    return { ...item, doneAt, doneItems };
  });
  return changed ? next : items;
}
