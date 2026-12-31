import { describe, expect, test } from "bun:test";
import type { SavedItem } from "@/lib/savedItems";
import { timeline } from "@/lib/timeline";

const SAVED = new Date(2026, 8, 20, 12).getTime(); // Sunday 20 September 2026
const NOW = new Date(2026, 8, 23, 12).getTime(); // Wednesday
let id = 0;
const card = (intent: SavedItem["intent"], text: string, extra: Partial<SavedItem> = {}): SavedItem => ({
  id: ++id,
  intent,
  text,
  summary: text,
  createdAt: SAVED + id,
  ...extra,
});

describe("timeline", () => {
  test("upcoming soonest first, then undated newest first, then past", () => {
    const later = card("event", "dinner with lena 30 september at 8pm");
    const note = card("note", "idea: morph widget");
    const soon = card("event", "dentist 24 september at 10am");
    const over = card("event", "lunch 21 september at 12pm");
    const todo = card("todo", "buy milk, eggs and bread");
    const order = timeline([later, note, soon, over, todo], NOW).map((e) => [e.item.id, e.group]);
    expect(order).toEqual([
      [soon.id, "next"],
      [later.id, "next"],
      [todo.id, "anytime"],
      [note.id, "anytime"],
      [over.id, "past"],
    ]);
  });
  test("an overdue reminder goes to overdue, latest first; a done one goes to past", () => {
    const overdue = card("reminder", "remind me 22 september at 9am to pay rent");
    const older = card("reminder", "remind me 21 september at 9am to water plants");
    const done = card("reminder", "remind me 25 september at 9am to call mom", { doneAt: NOW });
    const event = card("event", "meeting 25 september at 3pm");
    const order = timeline([event, done, older, overdue], NOW).map((e) => [e.item.id, e.group]);
    expect(order).toEqual([
      [overdue.id, "overdue"],
      [older.id, "overdue"],
      [event.id, "next"],
      [done.id, "past"],
    ]);
  });
  test("an all-day event today is still next; TickTick's date wins", () => {
    const today = card("event", "team offsite 23 september");
    const mirrored = card("reminder", "call bank", { tickTick: { title: "call bank", due: NOW - 3_600_000, hasTime: true, list: "Inbox", projectId: "p" } });
    const groups = timeline([today, mirrored], NOW).map((e) => [e.item.id, e.group]);
    expect(groups).toEqual([
      [mirrored.id, "overdue"],
      [today.id, "next"],
    ]);
  });
});
