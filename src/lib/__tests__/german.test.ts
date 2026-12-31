import { describe, expect, test } from "bun:test";
import { mockClassify } from "@/lib/laya/mock";
import type { IntentKey } from "@/lib/laya/types";
import { findDate } from "@/lib/parse/common";
import { parseCalc } from "@/lib/parse/calc";
import { parseCountdown } from "@/lib/parse/countdown";
import { parseEvent } from "@/lib/parse/event";
import { parseExpense } from "@/lib/parse/expense";
import { parseHabit } from "@/lib/parse/habit";
import { parsePoll } from "@/lib/parse/poll";
import { parseReminder } from "@/lib/parse/reminder";
import { parseSplit } from "@/lib/parse/split";
import { parseTimer } from "@/lib/parse/timer";
import { parseTodo } from "@/lib/parse/todo";
import { parseTravel } from "@/lib/parse/travel";
import { parseRandom } from "@/lib/parse/random";
import { parseGoal } from "@/lib/parse/goal";

// Wednesday 23 September 2026, noon.
const REF = new Date(2026, 8, 23, 12, 0);

const INTENTS: [string, IntentKey][] = [
  ["morgen um 10 Zahnarzt", "event"],
  ["Termin beim Coiffeur am Freitag um 14 Uhr", "event"],
  ["Abendessen mit Lena am Samstag", "event"],
  ["Zmittag mit Marco morgen", "event"],
  ["fahrschule freitag mittag", "event"],
  ["Meeting mit dem Team übermorgen um 9", "event"],
  ["erinnere mich morgen um 9 die Miete zu zahlen", "reminder"],
  ["nicht vergessen: Steuererklärung bis Freitag", "reminder"],
  ["Milch, Eier, Brot und Kaffee kaufen", "todo"],
  ["einkaufen: Äpfel, Käse und Butter", "todo"],
  ["25 Minuten Fokus", "timer"],
  ["Timer 10 Minuten", "timer"],
  ["jeden Tag 20 Minuten lesen", "habit"],
  ["3x pro Woche ins Gym", "habit"],
  ["120 Franken durch 4 teilen", "split"],
  ["teile 90 CHF unter 3 Personen", "split"],
  ["45 Franken für Pizza ausgegeben", "expense"],
  ["CHF 12.50 Kaffee bezahlt", "expense"],
  ["5 Meilen in km", "convert"],
  ["18% von 3450", "calc"],
  ["Flug nach Lissabon nächstes Wochenende", "travel"],
  ["Zug nach Genf am Montag", "travel"],
  ["Pizza oder Burger am Freitag?", "poll"],
  ["Tage bis Weihnachten", "countdown"],
  ["wie spät ist es in Tokio", "timezone"],
  ["wie ist das Wetter morgen in Zürich", "weather"],
  ["was heisst Bahnhof auf Englisch", "translate"],
  ["übersetze guten Morgen ins Französische", "translate"],
  ["würfle 2d6", "random"],
  ["Münze werfen", "random"],
  ["12 Bücher lesen dieses Jahr, 4 geschafft", "goal"],
  ["ich glaube das neue Design wirkt ruhiger", "note"],
];

describe("German: which card", () => {
  for (const [text, intent] of INTENTS) {
    test(`${text} → ${intent}`, () => expect(mockClassify(text).intent.value).toBe(intent));
  }
});

describe("German: English still works", () => {
  // Words that exist in both languages must not flip English inputs.
  const EN: [string, IntentKey][] = [
    ["dinner with priya friday 8pm on zoom", "event"],
    ["buy milk, eggs, bread and coffee", "todo"],
    ["remind me to pay rent tomorrow", "reminder"],
    ["split 2400 between 3", "split"],
  ];
  for (const [text, intent] of EN) test(`${text} → ${intent}`, () => expect(mockClassify(text).intent.value).toBe(intent));
});

describe("German: dates", () => {
  test("morgen um 10", () => {
    const d = findDate("morgen um 10 Zahnarzt", REF)!;
    expect(d.start).toEqual(new Date(2026, 8, 24, 10, 0));
    expect(d.hasTime).toBe(true);
  });
  test("übermorgen", () => expect(findDate("übermorgen Meeting", REF)!.start.getDate()).toBe(25));
  test("am Freitag um 14 Uhr", () => expect(findDate("Termin am Freitag um 14 Uhr", REF)!.start).toEqual(new Date(2026, 8, 25, 14, 0)));
  test("English still wins for English", () => expect(findDate("tomorrow 8pm", REF)!.start).toEqual(new Date(2026, 8, 24, 20, 0)));
  test("15.11. is this year's 15 November", () => {
    const d = findDate("15.11. Schuler online catalogue goes live", REF)!;
    expect(d.start).toEqual(new Date(2026, 10, 15));
    expect(d.hasTime).toBe(false);
    expect(d.text).toBe("15.11.");
  });
  test("a past day without a year is next year's", () => expect(findDate("01.02. Ski", REF)!.start).toEqual(new Date(2027, 1, 1)));
  test("full year", () => expect(findDate("Termin 3.1.2027", REF)!.start).toEqual(new Date(2027, 0, 3)));
  test("ranges", () => {
    const a = findDate("30.11–2.12. Germann auction", REF)!;
    expect([a.start, a.end]).toEqual([new Date(2026, 10, 30), new Date(2026, 11, 2)]);
    const b = findDate("19.–22.11. viewing", REF)!;
    expect([b.start, b.end]).toEqual([new Date(2026, 10, 19), new Date(2026, 10, 22)]);
  });
  test("a time right after the date", () => {
    expect(findDate("15.11. 18:00 Apéro", REF)!.start).toEqual(new Date(2026, 10, 15, 18, 0));
    expect(findDate("Zahnarzt 15.11. um 9 Uhr", REF)!.start).toEqual(new Date(2026, 10, 15, 9, 0));
  });
  test("not a date", () => {
    expect(findDate("31.02. bad", REF)).toBeNull();
    expect(findDate("Migros 64.50", REF)).toBeNull();
  });
});

describe("German: written-out dates are events", () => {
  const CASES: [string, IntentKey][] = [
    ["15.11. Schuler online catalogue goes live", "event"],
    ["30.11–2.12. Germann auction", "event"],
    ["03.12. Koller Prints & Multiples", "event"],
    ["15.11. Zahnarzt", "event"],
    ["Migros 64.50", "expense"],
  ];
  for (const [text, intent] of CASES) {
    test(`${text} → ${intent}`, () => {
      const r = mockClassify(text).intent;
      expect(r.value).toBe(intent);
      expect(r.confidence).toBeGreaterThan(0.7);
    });
  }
  test("title drops the date", () => expect(parseEvent("15.11. Schuler online catalogue goes live", REF).title).toBe("Schuler online catalogue goes live"));
});

describe("German: parsers", () => {
  test("event: Zahnarzt tomorrow 10:00", () => {
    const e = parseEvent("morgen um 10 Zahnarzt", REF);
    expect(e.title).toBe("Zahnarzt");
    expect(e.date).toEqual(new Date(2026, 8, 24, 10, 0));
    expect(e.hasTime).toBe(true);
  });
  test("event: people with mit/und", () => {
    const e = parseEvent("Abendessen mit Lena und Tom am Samstag um 19 Uhr", REF);
    expect(e.title).toBe("Abendessen");
    expect(e.people).toEqual(["Lena", "Tom"]);
    expect(e.date).toEqual(new Date(2026, 8, 26, 19, 0));
  });
  test("event: a part of the day is a time", () => {
    const e = parseEvent("fahrschule freitag mittag", REF);
    expect(e.title).toBe("Fahrschule");
    expect(e.date).toEqual(new Date(2026, 8, 25, 12, 0));
    expect(e.hasTime).toBe(true);
  });
  test("event: über Zoom", () => expect(parseEvent("Call mit Anna über Zoom morgen", REF).link).toBe("Zoom"));
  test("reminder: erinnere mich … zu zahlen", () => {
    const r = parseReminder("erinnere mich morgen um 9 die Miete zu zahlen", REF);
    expect(r.task).toBe("Miete zahlen");
    expect(r.when).toEqual(new Date(2026, 8, 24, 9, 0));
  });
  test("reminder: nicht vergessen", () => expect(parseReminder("nicht vergessen: Steuererklärung bis Freitag", REF).task).toBe("Steuererklärung"));
  test("todo: … kaufen", () => expect(parseTodo("Milch, Eier, Brot und Kaffee kaufen").items).toEqual(["Milch", "Eier", "Brot", "Kaffee"]));
  test("todo: einkaufen:", () => expect(parseTodo("einkaufen: Äpfel, Käse und Butter").items).toEqual(["Äpfel", "Käse", "Butter"]));
  test("split: durch 4", () => expect(parseSplit("120 Franken durch 4 teilen")).toMatchObject({ total: 120, people: 4, currency: "CHF" }));
  test("split: unter 3 Personen", () => expect(parseSplit("teile 90 CHF unter 3 Personen")).toMatchObject({ total: 90, people: 3 }));
  test("expense: für Pizza ausgegeben", () => expect(parseExpense("45 Franken für Pizza ausgegeben")).toMatchObject({ amount: 45, item: "Pizza" }));
  test("timer: 25 Minuten Fokus", () => expect(parseTimer("25 Minuten Fokus")).toEqual({ seconds: 1500, label: "Fokus" }));
  test("timer: 1 Stunde 30 Minuten", () => expect(parseTimer("1 Stunde 30 Minuten").seconds).toBe(5400));
  test("habit: 3x pro Woche", () => expect(parseHabit("3x pro Woche ins Gym")).toMatchObject({ perWeek: 3, title: "Gym" }));
  test("habit: jeden Tag", () => expect(parseHabit("jeden Tag 20 Minuten lesen").days).toEqual([0, 1, 2, 3, 4, 5, 6]));
  test("travel: nach Lissabon nächstes Wochenende", () => {
    const t = parseTravel("Flug nach Lissabon nächstes Wochenende", REF);
    expect(t.destination).toBe("Lissabon");
    expect(t.start).toEqual(new Date(2026, 8, 26));
  });
  test("travel: von Zürich nach Genf", () => expect(parseTravel("Zug von Zürich nach Genf am Montag", REF)).toMatchObject({ origin: "Zürich", destination: "Genf" }));
  test("poll: oder", () => expect(parsePoll("Pizza oder Burger am Freitag?").options).toEqual(["Pizza", "Burger"]));
  test("countdown: Weihnachten", () => expect(parseCountdown("Tage bis Weihnachten", REF).date).toEqual(new Date(2026, 11, 25)));
  test("convert: 5 Meilen in km", async () => {
    const { parseConvert } = await import("@/lib/parse/convert");
    expect(parseConvert("5 Meilen in km")).toMatchObject({ from: "mi", to: "km" });
    expect(parseConvert("20 Grad Celsius in Fahrenheit").result).toBeCloseTo(68);
  });
  test("calc: 18% von 3450", () => expect(parseCalc("18% von 3450").result).toBeCloseTo(621));
  test("random: Münze", () => expect(parseRandom("Münze werfen").kind).toBe("coin"));
  test("random: würfeln", () => expect(parseRandom("zwei Würfel würfeln")).toEqual({ kind: "dice", count: 2, sides: 6 }));
  test("goal: 4 geschafft", () => expect(parseGoal("12 Bücher lesen dieses Jahr, 4 geschafft")).toMatchObject({ current: 4, target: 12 }));
});

describe("Swiss phone numbers", () => {
  test("mobile", async () => {
    const { parseContact } = await import("@/lib/parse/contact");
    expect(parseContact("Lena 079 123 45 67 lena@mail.ch")).toMatchObject({ name: "Lena", phone: "079 123 45 67", email: "lena@mail.ch" });
    expect(parseContact("Kontakt Jürg +41791234567").phone).toBe("+41 79 123 45 67");
    expect(parseContact("Kontakt Jürg +41791234567").name).toBe("Jürg");
    expect(mockClassify("Lena 079 123 45 67").intent.value).toBe("contact");
  });
});
