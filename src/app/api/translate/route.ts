import { LRU, normalizeKey } from "@/lib/lru";
import { LANGUAGES, type Translation } from "@/lib/parse/translate";

export const runtime = "nodejs";

// MyMemory: free, no key, detects the source language itself. Requests are capped at 500 bytes.
// A translation doesn't change, so cache it for the life of the process.
const MAX_BYTES = 500;
const cache = new LRU<string, Translation>(500);

type Reply = { responseStatus: number | string; responseDetails?: string; responseData?: { translatedText?: string; detectedLanguage?: string | null } };

/** MyMemory refuses to translate into the language the text is already in. */
class SameLanguage extends Error {}

async function ask(text: string, to: string, signal: AbortSignal): Promise<Translation> {
  const q = new URLSearchParams({ q: text, langpair: `autodetect|${to}` });
  const res = await fetch(`https://api.mymemory.translated.net/get?${q}`, { signal });
  if (!res.ok) throw new Error(`mymemory ${res.status}`);
  const r = (await res.json()) as Reply;
  const out = r.responseData?.translatedText;
  if (/two distinct languages/i.test(r.responseDetails ?? "")) throw new SameLanguage(to);
  if (Number(r.responseStatus) !== 200 || !out) throw new Error(`mymemory ${r.responseStatus}: ${r.responseDetails ?? "no text"}`);
  const from = r.responseData?.detectedLanguage?.slice(0, 2).toLowerCase() || null;
  return { text: out, from, to };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const text = (params.get("text") ?? "").replace(/\s+/g, " ").trim();
  const to = params.get("to");
  if (!text) return Response.json({ error: "Expected ?text=" }, { status: 400 });
  if (new TextEncoder().encode(text).length > MAX_BYTES) return Response.json({ error: "That's too long to translate here" }, { status: 413 });
  if (to && !(to in LANGUAGES)) return Response.json({ error: `Unknown language ${to}` }, { status: 400 });

  const key = `${to ?? "auto"}|${normalizeKey(text)}`;
  const hit = cache.get(key);
  if (hit) return Response.json({ translation: hit });

  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(6000)]);
    // No language named: German, unless the text already is German, then English.
    let t: Translation;
    try {
      t = await ask(text, to ?? "de", signal);
    } catch (err) {
      if (!(err instanceof SameLanguage)) throw err;
      if (to) return Response.json({ error: `That’s already ${LANGUAGES[to]}. Pick another language.` }, { status: 422 });
      t = await ask(text, "en", signal);
    }
    cache.set(key, t);
    return Response.json({ translation: t });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.warn(`[translate] ${key}: ${err instanceof Error ? err.message : String(err)}`);
    return Response.json({ error: "Translation is unavailable right now" }, { status: 502 });
  }
}
