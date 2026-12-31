import { afterEach, describe, expect, mock, test } from "bun:test";
import { activeIntent, type DecideMemory, force, initialMemory, observe } from "@/lib/decide";
import { openSignals } from "@/lib/laya/ask";
import { mockClassify } from "@/lib/laya/mock";
import type { SignalKey } from "@/lib/laya/types";
import { result } from "./helpers";

mock.module("server-only", () => ({}));
const { classifyWithLaya } = await import("@/lib/laya/client");

/** Type `text` one key at a time without pausing; returns the card after each key. */
function type(text: string) {
  let mem: DecideMemory = initialMemory;
  const shown: (string | null)[] = [];
  for (let i = 1; i <= text.length; i++) {
    const t = text.slice(0, i);
    mem = observe(mem, mockClassify(t), t, false);
    shown.push(activeIntent(mem.ui));
  }
  return { mem, shown };
}

describe("card while typing", () => {
  test("shows before the text is finished", () => {
    expect(type("split 120 between 4").shown.slice(0, -1)).toContain("split");
  });

  test("turns into another card on the keystroke that changes the meaning", () => {
    const { shown } = type("dinner was 240, divide by 3");
    expect(shown["dinner".length - 1]).toBe("event");
    expect(shown.at(-1)).toBe("split");
    const start = observe(initialMemory, result({ event: 0.8 }), "call mom", true);
    expect(activeIntent(observe(start, result({ reminder: 0.75, event: 0.2 }), "call mom a", false).ui)).toBe("reminder");
  });

  test("never vanishes mid-word, only after a pause", () => {
    const { shown } = type("25 Grad Celsius in Fahrenheit");
    const first = shown.findIndex(Boolean);
    expect(shown.slice(first)).not.toContain(null);
    expect(shown.slice(first)).not.toContain("note");
    const start = observe(initialMemory, result({ event: 0.8 }), "call mom", true);
    expect(activeIntent(observe(start, result({ none: 0.9 }), "call mo", false).ui)).toBe("event");
    expect(activeIntent(observe(start, result({ none: 0.9 }), "call mo", true).ui)).toBeNull();
  });

  test("a card you picked yourself stays", () => {
    const start = force("note", "call mom");
    expect(activeIntent(observe(start, result({ event: 0.9 }), "call mom", true).ui)).toBe("note");
  });

  test("typing then pausing ends on the same card as pasting", async () => {
    const lines = (await Bun.file(new URL("../../../eval/intent_labelled.jsonl", import.meta.url)).text()).trim().split("\n");
    const different = lines
      .map((l) => (JSON.parse(l) as { text: string }).text)
      .filter((text) => {
        const pasted = activeIntent(observe(initialMemory, mockClassify(text), text, true).ui);
        const typed = activeIntent(observe(type(text).mem, mockClassify(text), text, true).ui);
        return pasted !== null && typed !== pasted;
      });
    expect(different).toEqual([]);
  });
});

describe("what Laya is asked", () => {
  const open = (used: SignalKey[], text: string) => openSignals(used, mockClassify(text).signals);

  test("only signals no keyword settled", () => {
    expect(open(["expenseCategory"], "paid hetzner 15")).toEqual(["expenseCategory"]);
    expect(open(["expenseCategory"], "spent 24 on pizza")).toEqual([]);
    expect(open(["eventMode", "recurring"], "standup every monday on zoom")).toEqual([]);
    expect(open(["urgency", "recurring"], "remind me to pay rent urgent")).toEqual(["recurring"]);
  });

  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  test("sends just those questions and keeps keyword answers for the rest", async () => {
    let sent: string[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      sent = Object.keys(JSON.parse(String(init.body)).questions);
      return Response.json({
        answers: { expenseCategory: { decision: "bills", p_top: 0.9, probabilities: { bills: 0.9 } } },
        checkpoint: "test",
        truncated: false,
      });
    }) as unknown as typeof fetch;

    const r = await classifyWithLaya("paid hetzner 15", { ask: ["expenseCategory"] });
    expect(sent).toEqual(["expenseCategory"]);
    expect(r.questionCount).toBe(1);
    expect(r.signals.expenseCategory.value).toBe("bills");
    expect(r.signals.tone).toEqual(mockClassify("paid hetzner 15").signals.tone);
  });
});
