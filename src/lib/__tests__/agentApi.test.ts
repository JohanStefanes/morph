import { describe, expect, test } from "bun:test";
import { describeItem, listItems, localIso } from "@/lib/agentApi";
import type { SavedItem } from "@/lib/savedItems";

const REF = new Date(2026, 8, 23, 12, 0).getTime(); // Wed 23 Sep 2026, noon
const label = (t: string) => t.toUpperCase();

let id = 0;
const item = (intent: SavedItem["intent"], text: string, extra: Partial<SavedItem> = {}): SavedItem => ({
  id: ++id,
  intent,
  summary: text,
  text,
  createdAt: REF + id,
  ...extra,
});

describe("agent api", () => {
  const dentist = item("event", "morgen um 10 Zahnarzt");
  const bank = item("reminder", "remind me friday at 5pm to call the bank");
  const milk = item("todo", "buy milk, eggs and bread", { doneAt: REF + 100, doneItems: ["milk"], remindersAt: REF });
  const pizza = item("expense", "spent 24 on pizza", { category: "food" });
  const all = [dentist, bank, milk, pizza];

  test("describes when a card happens, in local time", () => {
    const d = describeItem(dentist, label);
    expect(d.when).toBe(localIso(new Date(2026, 8, 24, 10).getTime()));
    expect(d.allDay).toBe(false);
    expect(d.label).toBe("EVENT");
    expect(describeItem(milk, label)).toMatchObject({ done: true, doneItems: ["milk"], savedTo: ["Reminders"], when: null });
  });

  test("a TickTick task's own date wins", () => {
    const due = new Date(2026, 9, 1).getTime();
    const t = item("reminder", "whatever", { tickTick: { title: "x", due, hasTime: false, list: "Inbox", projectId: "p" } });
    expect(describeItem(t, label)).toMatchObject({ when: localIso(due), allDay: true, savedTo: ["TickTick"] });
  });

  test("leaves done cards out unless asked, newest first", () => {
    expect(listItems(all, {}, label).map((x) => x.id)).toEqual([pizza.id, bank.id, dentist.id]);
    expect(listItems(all, { includeDone: true }, label)).toHaveLength(4);
  });

  test("filters by type and text", () => {
    expect(listItems(all, { type: "expense" }, label).map((x) => x.id)).toEqual([pizza.id]);
    expect(listItems(all, { query: "BANK" }, label).map((x) => x.id)).toEqual([bank.id]);
  });

  test("a date range keeps dated cards in it, soonest first; a bare `to` date covers the day", () => {
    expect(listItems(all, { from: "2026-09-23", to: "2026-09-30" }, label).map((x) => x.id)).toEqual([dentist.id, bank.id]);
    expect(listItems(all, { from: "2026-09-24", to: "2026-09-24" }, label).map((x) => x.id)).toEqual([dentist.id]);
    expect(() => listItems(all, { from: "soon" }, label)).toThrow("Not a date");
  });
});
