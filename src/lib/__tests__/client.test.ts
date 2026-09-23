import { afterEach, describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
const { classifierMode, layaUrl } = await import("@/lib/laya/client");

const saved = { ...process.env };
afterEach(() => {
  process.env.LAYA_URL = saved.LAYA_URL;
  process.env.NEXT_PUBLIC_USE_MOCK = saved.NEXT_PUBLIC_USE_MOCK;
});

describe("Laya client config", () => {
  test("defaults to the local laya-run serve port", () => {
    delete process.env.LAYA_URL;
    expect(layaUrl()).toBe("http://127.0.0.1:8766");
  });
  test("trailing slashes are trimmed", () => {
    process.env.LAYA_URL = "http://127.0.0.1:9000/";
    expect(layaUrl()).toBe("http://127.0.0.1:9000");
  });
  test("online unless forced offline", () => {
    delete process.env.LAYA_URL;
    delete process.env.NEXT_PUBLIC_USE_MOCK;
    expect(classifierMode().mode).toBe("online");
    process.env.LAYA_URL = "off";
    expect(classifierMode().mode).toBe("offline");
    delete process.env.LAYA_URL;
    process.env.NEXT_PUBLIC_USE_MOCK = "true";
    expect(classifierMode().mode).toBe("offline");
  });
});
