import { expect, test } from "bun:test";
import { type HeroState, turnInto } from "@/lib/hero";

const format = String;
const start: HeroState = { now: null, was: null, n: 0 };

test("numbers roll on, also into another card type", () => {
  const a = turnInto(start, { value: 240, format }, "expense");
  const b = turnInto(a, { value: 80, format }, "split");
  expect(b.now?.n).toBe(a.now!.n);
  expect(b.was).toBeNull();
});

test("typing on in one card doesn't fade its title; another type or a new roll does", () => {
  const a = turnInto(start, { text: "Dinn" }, "event");
  const b = turnInto(a, { text: "Dinner" }, "event");
  expect(b.was).toBeNull();
  expect(turnInto(b, { text: "Dinner" }, "reminder").was).toBeNull();
  expect(turnInto(b, { text: "Dinner was" }, "reminder").was).toEqual(b.now);
  const roll = turnInto(start, { text: "Heads", round: 0 }, "random");
  expect(turnInto(roll, { text: "Heads", round: 1 }, "random").was).toEqual(roll.now);
});

test("however fast it changes, only the last value fades out", () => {
  const a = turnInto(start, { text: "05:00", size: "value" }, "timer");
  const b = turnInto(a, { value: 8.05, format }, "convert");
  const c = turnInto(b, null, "todo");
  expect(c).toEqual({ now: null, was: b.now, n: 3 });
});
