import { describe, expect, test } from "bun:test";
import { parseGoal } from "@/lib/parse/goal";
import { prefixResult } from "@/lib/prefix";

describe("goal: prefix", () => {
  test("makes a goal with or without a number", () => {
    expect(prefixResult("goal: start art dealing")?.intent.value).toBe("goal");
    expect(prefixResult("Ziel: Spanisch lernen")?.intent.value).toBe("goal");
    expect(prefixResult("  Goal:read 12 books, 4 done")?.intent.value).toBe("goal");
  });
  test("leaves other text to the classifier", () => {
    expect(prefixResult("start art dealing")).toBeNull();
    expect(prefixResult("my goal: run more")).toBeNull();
  });
  test("the prefix isn't part of the title", () => {
    expect(parseGoal("goal: start Arts dealing")).toEqual({ title: "Start Arts dealing", current: 0, target: null, unit: null });
    expect(parseGoal("ziel: Spanisch lernen").title).toBe("Spanisch lernen");
    expect(parseGoal("goal: read 12 books, 4 done")).toMatchObject({ current: 4, target: 12, unit: "books" });
  });
});
