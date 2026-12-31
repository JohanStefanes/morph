import { describe, expect, test } from "bun:test";
import { type IslandShape, islandPath } from "@/lib/islandShape";

const base: IslandShape = {
  cx: 390,
  top: 36,
  w: 620,
  h: 300,
  r: 34,
  topBulge: 0,
  bottomBulge: 0,
  bow: 0,
  rot: 0,
  wave: 0,
  lobes: 6,
  phase: 0,
  twin: 0,
};

const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?(e-?\d+)?|NaN|Infinity/g) ?? []).map(Number);

/** Bounding box of every coordinate in the path (control points included). */
function bounds(d: string) {
  const n = numbers(d);
  const xs = n.filter((_, i) => i % 2 === 0);
  const ys = n.filter((_, i) => i % 2 === 1);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

describe("islandPath", () => {
  test("an empty shape draws nothing", () => {
    expect(islandPath({ ...base, w: 0, h: 0 })).toBe("M 0 0 Z");
  });

  test("the resting shape spans exactly its box", () => {
    const b = bounds(islandPath(base));
    expect(b.minX).toBeCloseTo(80);
    expect(b.maxX).toBeCloseTo(700);
    expect(b.minY).toBeCloseTo(36);
    expect(b.maxY).toBeCloseTo(336);
  });

  test("every mode yields finite coordinates", () => {
    const shapes: IslandShape[] = [
      base,
      { ...base, topBulge: 20, bottomBulge: -30, bow: 12 },
      { ...base, wave: 8, phase: 1.3, lobes: 7 },
      { ...base, rot: 45, w: 66, h: 66, r: 16 },
      { ...base, twin: 120, w: 46, h: 46, r: 23 },
      { ...base, twin: 10, w: 50, h: 50, r: 25 },
      { ...base, w: 8, h: 300, r: 4 },
      { ...base, w: 0.6, h: 0.6, wave: 5, rot: 10 },
    ];
    for (const s of shapes) {
      const n = numbers(islandPath(s));
      expect(n.length).toBeGreaterThan(8);
      expect(n.every(Number.isFinite)).toBe(true);
    }
  });

  test("a rotated square turns about its centre", () => {
    const b = bounds(islandPath({ ...base, w: 100, h: 100, r: 0, rot: 45, top: 0, cx: 0 }));
    // A 100px square at 45° reaches ~70.7px from its centre (0, 50).
    expect(b.maxX).toBeGreaterThan(65);
    expect(b.maxX).toBeLessThan(76);
    expect((b.minY + b.maxY) / 2).toBeCloseTo(50, 0);
  });

  test("two drops sit either side of the centre", () => {
    const b = bounds(islandPath({ ...base, twin: 100, w: 40, h: 40, r: 20 }));
    expect(b.minX).toBeCloseTo(390 - 100 - 20);
    expect(b.maxX).toBeCloseTo(390 + 100 + 20);
  });
});
