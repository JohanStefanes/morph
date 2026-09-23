import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mockClassify } from "@/lib/laya/mock";

/** The labelled eval sets double as a regression guard for the keyword rules (see eval/README.md). */
function load(file: string) {
  return readFileSync(new URL(`../../../eval/${file}`, import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { text: string; labels: { intent: string } });
}

describe("keyword rules on the eval sets", () => {
  for (const file of ["intent_labelled.jsonl", "intent_holdout.jsonl"]) {
    test(`${file}: at least 97% right`, () => {
      const rows = load(file);
      const misses = rows.filter((r) => mockClassify(r.text).intent.value !== r.labels.intent).map((r) => r.text);
      expect(1 - misses.length / rows.length).toBeGreaterThanOrEqual(0.97);
    });
  }
});
