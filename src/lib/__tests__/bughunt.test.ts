import { describe, expect, test } from "bun:test";
import { summaryOf } from "@/components/intents/registry";
import { remindersFor } from "@/lib/actions/nativeCalendar";
import { rawState } from "@/lib/decide";
import { mockClassify } from "@/lib/laya/mock";
import { parseFor } from "@/lib/parse";
import { readStored, type SavedItem } from "@/lib/savedItems";
import { whenOf } from "@/lib/timeline";

const card = (text: string) => {
  const ui = rawState(mockClassify(text));
  return "intent" in ui ? ui.intent : ui.kind;
};

describe("saved list", () => {
  test("one unreadable card doesn't cost the others", () => {
    const ok = { id: 1, intent: "note", summary: "a", text: "a", createdAt: 1 };
    const { items, unreadable } = readStored(JSON.stringify([ok, { ...ok, id: 2, intent: "bogus" }, { ...ok, id: 3 }]));
    expect(items.map((x) => x.id)).toEqual([1, 3]);
    expect(unreadable).toBe(true);
    expect(readStored("not json")).toEqual({ items: [], unreadable: true });
    expect(readStored(null)).toEqual({ items: [], unreadable: false });
  });

  test("an edited card's dates count from the edit, not from when it was first saved", () => {
    const created = new Date(2026, 11, 24, 10).getTime(); // a Thursday
    const edited = new Date(2026, 11, 31, 18).getTime(); // the Thursday after
    const item: SavedItem = { id: 1, intent: "reminder", summary: "", text: "remind me monday at 9 to call the bank", createdAt: created, textAt: edited };
    const monday = new Date(2027, 0, 4, 9);
    expect(whenOf(item).when).toEqual(monday);
    expect(remindersFor(item)?.items[0].due).toBe(monday.toISOString());
    expect(whenOf({ ...item, textAt: null }).when).toEqual(new Date(2026, 11, 28, 9));
  });

  test("the summary names the day as it is today, not as it was when saved", () => {
    const at = new Date();
    at.setDate(at.getDate() - 3);
    const item: SavedItem = { id: 1, intent: "event", summary: "Dentist · Tomorrow, 10:00", text: "dentist tomorrow 10am", createdAt: at.getTime() };
    expect(summaryOf(item)).not.toContain("Tomorrow");
    expect(summaryOf({ ...item, intent: "note", summary: "kept" })).toBe("kept");
  });
});

describe("reading", () => {
  test("a meeting at a Swiss clock time is an event, a price stays a price", () => {
    expect(card("meeting 14.30")).toBe("event");
    expect(card("zahnarzt 9.15")).toBe("event");
    expect(card("coffee 4.50")).toBe("expense");
    expect(card("Migros 64.50")).toBe("expense");
    const d = parseFor("event", "meeting 14.30", { ref: new Date(2026, 11, 31, 8) });
    expect(d.title).toBe("Meeting");
    expect([d.date?.getHours(), d.date?.getMinutes(), d.hasTime]).toEqual([14, 30, true]);
  });

  test("erinnere mich … an: the verb's 'an' isn't part of the task", () => {
    expect(parseFor("reminder", "erinnere mich übermorgen um 8 an müll").task).toBe("Müll");
    expect(parseFor("reminder", "erinnere mich an den zahnarzt morgen").task).toBe("Zahnarzt");
  });
});

describe("second bug hunt", () => {
  const monday7 = new Date("2027-01-04T07:00:00");
  test('"Erinnere mich morgen um 15 Uhr" is tomorrow, also while 15:00 is still ahead today', () => {
    const d = parseFor("reminder", "Erinnere mich morgen um 15 Uhr an die Bank", { ref: monday7 });
    expect(d.when?.getDate()).toBe(5);
    expect(d.when?.getHours()).toBe(15);
    expect(d.task).toBe("Bank");
  });
  test('"morgen früh um 9" keeps its time and leaves no "früh" in the title', () => {
    const d = parseFor("reminder", "erinnere mich morgen früh um 9 an die bank", { ref: monday7 });
    expect([d.when?.getDate(), d.when?.getHours(), d.task]).toEqual([5, 9, "Bank"]);
  });
  test('the "Fr" of "Frühstück" is not Friday', () => {
    const e = parseFor("event", "frühstück morgen um 9", { ref: monday7 });
    expect([e.title, e.date?.getDate(), e.date?.getHours()]).toEqual(["Frühstück", 5, 9]);
  });
  test("something you buy and a bare number is an expense; a time is not", () => {
    for (const t of ["coffee 5", "pizza 24", "taxi 30", "kaffee 5"]) expect(mockClassify(t).intent.value).toBe("expense");
    for (const t of ["coffee at 5", "coffee 5pm", "lunch 12:30", "meeting 10"]) expect(mockClassify(t).intent.value).toBe("event");
  });
});
