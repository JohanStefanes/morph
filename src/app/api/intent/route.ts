import { classifierMode, classifyWithLaya, LayaError, warnMockOnce } from "@/lib/laya/client";
import { mockClassify } from "@/lib/laya/mock";
import { type IntentResult, intentRequestSchema, noneResult } from "@/lib/laya/types";
import { LRU, normalizeKey } from "@/lib/lru";

export const runtime = "nodejs";

const cache = new LRU<string, IntentResult>(500);

export async function POST(request: Request) {
  const body = intentRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Expected { text: string }" }, { status: 400 });

  const text = body.data.text;
  const key = normalizeKey(text);
  if (key.length < 2) return Response.json(noneResult({ model: "none" }));

  const hit = cache.get(key);
  if (hit) return Response.json({ ...hit, latencyMs: 0, cached: true } satisfies IntentResult);

  const { mode, reason } = classifierMode();
  if (mode === "offline") {
    warnMockOnce(reason);
    return Response.json(mockClassify(text));
  }

  try {
    const result = await classifyWithLaya(text, request.signal);
    console.info(`[laya] ${result.model} ${result.latencyMs}ms ${result.questionCount}q "${key.slice(0, 40)}" → ${result.intent.value}`);
    cache.set(key, result);
    return Response.json(result);
  } catch (err) {
    if (request.signal.aborted) {
      return new Response(null, { status: 499 });
    }
    const status = err instanceof LayaError ? err.status : undefined;
    console.warn(`[laya] call failed${status ? ` (${status})` : ""}: ${err instanceof Error ? err.message : String(err)}`);
    // The client falls back to the mock for this keystroke; the UI never flashes.
    return Response.json(noneResult({ error: true, model: "error" }));
  }
}
