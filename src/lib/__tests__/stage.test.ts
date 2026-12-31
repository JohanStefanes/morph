import { expect, test } from "bun:test";
import { INTENT_KEYS, type CardIntent } from "@/lib/laya/types";
import { parseFor } from "@/lib/parse";
import { registry } from "@/components/intents/registry";
import { type Shape, shapeFor } from "@/lib/stage/shapes";
import { TONES, toneFor } from "@/lib/stage/tones";

/** ParticleStage draws at most this many dots; the rest would be cut off. */
const MAX = 2400;

function count(shape: Shape) {
  let n = 0;
  shape.draw((x, y, r = 1) => {
    if (![x, y, r].every(Number.isFinite)) throw new Error(`${shape.key}: not a number`);
    n++;
  }, 1.5);
  return n;
}

const cards = INTENT_KEYS.filter((k) => k in registry) as CardIntent[];

test.each(cards)("%s has a colour and a drawing", (intent) => {
  expect(TONES[intent]).toBeDefined();
  const n = count(shapeFor(intent, parseFor(intent, registry[intent].example)));
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThanOrEqual(MAX);
});

test("weather draws every sky, by day and night", () => {
  const data = parseFor("weather", "weather in zurich");
  for (const sky of ["clear", "partly", "cloudy", "fog", "drizzle", "rain", "snow", "storm"] as const) {
    for (const night of [false, true]) {
      const n = count(shapeFor("weather", data, { sky, night }));
      expect(n).toBeGreaterThan(200);
      expect(n).toBeLessThanOrEqual(MAX);
    }
  }
  expect(toneFor("weather", data, { night: true }).bg).not.toBe(toneFor("weather", data).bg);
});
