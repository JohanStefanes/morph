import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { calendarEventFor, contactFor, copyTextFor } from "@/lib/actions";
import { buildIcs, fold } from "@/lib/actions/ics";
import { buildVcf } from "@/lib/actions/vcf";
import { remindersFor } from "@/lib/actions/nativeCalendar";
import { dueAtFor } from "@/lib/alerts";
import { obsidianEntryFor } from "@/lib/obsidian";
import { parseFor } from "@/lib/parse";
import { exportItems, mergeImported, parseImport, type SavedItem } from "@/lib/savedItems";

const REF = new Date(2026, 8, 23, 12, 0); // Wed 23 Sep 2026, noon

describe("ics", () => {
  test("timed event with alarm, exact UTC instant", () => {
    const ev = calendarEventFor("event", parseFor("event", "morgen um 10 Zahnarzt", { ref: REF }), "u1")!;
    const ics = buildIcs(ev, REF);
    expect(ics).toContain("SUMMARY:Zahnarzt");
    expect(ics).toContain(`DTSTART:${new Date(2026, 8, 24, 10).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`);
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics.split("\r\n")[0]).toBe("BEGIN:VCALENDAR");
  });
  test("all-day event has date values and no alarm", () => {
    const ics = buildIcs(calendarEventFor("event", parseFor("event", "Abendessen mit Lena am Samstag", { ref: REF }), "u2")!, REF);
    expect(ics).toContain("DTSTART;VALUE=DATE:20260926");
    expect(ics).toContain("DTEND;VALUE=DATE:20260927");
    expect(ics).toContain("DESCRIPTION:With Lena");
    expect(ics).not.toContain("VALARM");
  });
  test("reminder without time alerts at 09:00", () => {
    const ev = calendarEventFor("reminder", parseFor("reminder", "nicht vergessen: Steuererklärung bis Freitag", { ref: REF }), "u3")!;
    expect(ev.start).toEqual(new Date(2026, 8, 25, 9));
    expect(ev.alarmMinutes).toBe(0);
  });
  test("trip spans start to end inclusive", () => {
    const ev = calendarEventFor("travel", parseFor("travel", "Flug nach Lissabon nächstes Wochenende", { ref: REF }), "u4")!;
    expect(ev).toMatchObject({ title: "Trip to Lissabon", allDay: true, start: new Date(2026, 8, 26), end: new Date(2026, 8, 28) });
  });
  test("habit repeats weekly on its days", () => {
    const ev = calendarEventFor("habit", parseFor("habit", "3x pro Woche ins Gym"), "u5", REF)!;
    expect(ev.rrule).toBe("FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(ev.start).toEqual(new Date(2026, 8, 23));
  });
  test("no date → no calendar entry", () => expect(calendarEventFor("reminder", parseFor("reminder", "remind me to call mom"), "u6")).toBeNull());
  test("text is escaped and long lines folded", () => {
    const ics = buildIcs({ uid: "x", title: "A, B; C\\D", start: REF, allDay: false }, REF);
    expect(ics).toContain("SUMMARY:A\\, B\\; C\\\\D");
    const long = fold("DESCRIPTION:" + "ä".repeat(80));
    expect(long.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
});

describe("vcf", () => {
  test("Swiss contact", () => {
    const c = contactFor("contact", parseFor("contact", "Lena Meier 079 123 45 67 lena@mail.ch"))!;
    const vcf = buildVcf(c);
    expect(vcf).toContain("N:Meier;Lena;;;");
    expect(vcf).toContain("FN:Lena Meier");
    expect(vcf).toContain("TEL;TYPE=CELL:0791234567");
    expect(vcf).toContain("EMAIL;TYPE=INTERNET:lena@mail.ch");
  });
});

describe("copy", () => {
  test("checklist as Markdown", () => expect(copyTextFor("todo", parseFor("todo", "buy milk, eggs and bread"), "")).toBe("- [ ] Milk\n- [ ] Eggs\n- [ ] Bread"));
  test("color as hex", () => expect(copyTextFor("color", parseFor("color", "#ff6b35"), "")).toBe("#FF6B35"));
  test("calc result", () => expect(copyTextFor("calc", parseFor("calc", "18% of 3450"), "")).toBe("621"));
  test("split", () => expect(copyTextFor("split", parseFor("split", "split 1250 between 3"), "")).toMatch(/^CHF 416\.67 each \(CHF 1['’]250 ÷ 3\)$/));
  test("convert", () => expect(copyTextFor("convert", parseFor("convert", "5 miles in km"), "")).toBe("5 mi = 8.05 km"));
  test("fallback to summary", () => expect(copyTextFor("habit", parseFor("habit", "gym 3x a week"), "Gym · 3× a week")).toBe("Gym · 3× a week"));
});

describe("alerts", () => {
  const now = REF.getTime();
  test("timer is due after its duration", () => expect(dueAtFor("timer", parseFor("timer", "25 min focus"), now)).toBe(now + 25 * 60_000));
  test("reminder at its time", () =>
    expect(dueAtFor("reminder", parseFor("reminder", "remind me tomorrow at 3pm to call the bank", { ref: REF }), now)).toBe(new Date(2026, 8, 24, 15).getTime()));
  test("past reminder never alerts", () => expect(dueAtFor("reminder", parseFor("reminder", "remind me at 9am to call", { ref: new Date(2026, 8, 22) }), now)).toBeNull());
  test("other cards don't alert", () => expect(dueAtFor("event", parseFor("event", "lunch tomorrow", { ref: REF }), now)).toBeNull());
});

describe("obsidian entries", () => {
  const meta = (text: string, label: string, extra: object = {}) => ({ summary: text, label, text, savedAt: new Date(2026, 8, 23, 14, 5), ...extra });
  test("expense → monthly table row", () => {
    const e = obsidianEntryFor("expense", parseFor("expense", "45 Franken für Pizza ausgegeben"), meta("", "Expense", { category: "food" }));
    expect(e.file).toBe("Finance/2026-09.md");
    expect(e.header).toContain("# Expenses September 2026");
    expect(e.content).toBe("| 2026-09-23 | Pizza | food | CHF 45 |\n");
  });
  test("reminder → Tasks checkbox in the daily note", () => {
    const e = obsidianEntryFor("reminder", parseFor("reminder", "erinnere mich morgen um 9 die Miete zu zahlen", { ref: REF }), meta("", "Reminder"));
    expect(e.file).toBe("Daily/2026-09-23.md");
    expect(e.content).toBe("- [ ] Miete zahlen (09:00) 📅 2026-09-24\n\n");
  });
  test("shopping list", () => {
    const e = obsidianEntryFor("todo", parseFor("todo", "Milch, Eier und Brot kaufen"), meta("", "Checklist"));
    expect(e.content).toBe("**Shopping** · 14:05\n- [ ] Milch\n- [ ] Eier\n- [ ] Brot\n\n");
  });
  test("contact → its own note with properties", () => {
    const e = obsidianEntryFor("contact", parseFor("contact", "Lena 079 123 45 67"), meta("", "Contact"));
    expect(e.file).toBe("Contacts/Lena.md");
    expect(e.header).toContain('phone: "079 123 45 67"');
  });
});

describe("export / import", () => {
  const item = (id: number): SavedItem => ({ id, intent: "note", summary: `n${id}`, text: `n${id}`, createdAt: id });
  test("round trip, duplicates skipped, junk counted", () => {
    const json = exportItems([item(1), item(2)]);
    const { items } = parseImport(json);
    expect(items.map((x) => x.id)).toEqual([1, 2]);
    const { list, added } = mergeImported([item(2)], items);
    expect(added).toBe(1);
    expect(list.map((x) => x.id)).toEqual([2, 1]);
    expect(parseImport(JSON.stringify([item(3), { nope: true }])).skipped).toBe(1);
    expect(() => parseImport('{"foo":1}')).toThrow();
  });
});

describe("obsidian route", () => {
  let vault = "";
  beforeAll(async () => {
    vault = await mkdtemp(path.join(tmpdir(), "morph-vault-"));
    process.env.OBSIDIAN_VAULT = vault;
  });
  afterAll(async () => {
    delete process.env.OBSIDIAN_VAULT;
    await rm(vault, { recursive: true, force: true });
  });
  const post = async (body: object) => {
    const { POST } = await import("@/app/api/obsidian/route");
    return POST(new Request("http://x/api/obsidian", { method: "POST", body: JSON.stringify(body) }));
  };
  test("writes header once, then appends", async () => {
    expect((await post({ file: "Daily/2026-09-23.md", header: "# Day\n\n", content: "- one\n" })).status).toBe(200);
    await post({ file: "Daily/2026-09-23.md", header: "# Day\n\n", content: "- two\n" });
    expect(await readFile(path.join(vault, "Morph/Daily/2026-09-23.md"), "utf8")).toBe("# Day\n\n- one\n- two\n");
  });
  test("refuses to leave the Morph folder or write non-Markdown", async () => {
    expect((await post({ file: "../escape.md", header: "", content: "x" })).status).toBe(400);
    expect((await post({ file: "/etc/passwd.md", header: "", content: "x" })).status).toBe(400);
    expect((await post({ file: "Daily/x.sh", header: "", content: "x" })).status).toBe(400);
  });
});

describe("remindersFor", () => {
  const item = (intent: SavedItem["intent"], text: string): SavedItem => ({
    id: 1,
    intent,
    text,
    summary: text,
    createdAt: new Date(2026, 8, 24, 12).getTime(),
  });

  test("a reminder with a time is one timed reminder", () => {
    const r = remindersFor(item("reminder", "remind me tomorrow at 5pm to call the bank"));
    expect(r?.kind).toBe("reminder");
    expect(r?.items).toHaveLength(1);
    expect(r?.items[0].hasTime).toBe(true);
    expect(new Date(r!.items[0].due!).getHours()).toBe(17);
  });

  test("a reminder without a date is still added, undated", () => {
    const r = remindersFor(item("reminder", "remind me to water the plants"));
    expect(r?.items[0].due).toBeNull();
  });

  test("a checklist is one reminder per item", () => {
    const r = remindersFor(item("todo", "Milch, Eier, Brot und Kaffee kaufen"));
    expect(r?.kind).toBe("checklist");
    expect(r?.items.map((x) => x.title)).toHaveLength(4);
  });

  test("other cards don't go to Reminders", () => {
    expect(remindersFor(item("event", "dinner friday 8pm"))).toBeNull();
  });
});
