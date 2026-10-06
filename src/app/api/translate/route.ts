import { LRU, normalizeKey } from "@/lib/lru";
import { LANGUAGES, type Translation } from "@/lib/parse/translate";

export const runtime = "nodejs";

// DeepL when DEEPL_API_KEY is set (the free plan is 500k characters a month); otherwise MyMemory: free, no key,
// but weak on single words. Both detect the source language. Requests are capped at 500 bytes.
// A translation doesn't change, so cache it for the life of the process.
const MAX_BYTES = 500;
const cache = new LRU<string, Translation>(500);

/** The text is already in the language asked for. */
class SameLanguage extends Error {}
/** The service handed the text back unchanged: it doesn't know a translation. */
class NoTranslation extends Error {}

const same = (a: string, b: string) => normalizeKey(a) === normalizeKey(b);

type MyMemoryReply = { responseStatus: number | string; responseDetails?: string; responseData?: { translatedText?: string; detectedLanguage?: string | null } };

async function myMemory(text: string, to: string, signal: AbortSignal): Promise<Translation> {
  const q = new URLSearchParams({ q: text, langpair: `autodetect|${to}` });
  const res = await fetch(`https://api.mymemory.translated.net/get?${q}`, { signal });
  if (!res.ok) throw new Error(`mymemory ${res.status}`);
  const r = (await res.json()) as MyMemoryReply;
  const out = r.responseData?.translatedText;
  if (/two distinct languages/i.test(r.responseDetails ?? "")) throw new SameLanguage(to);
  if (Number(r.responseStatus) !== 200 || !out) throw new Error(`mymemory ${r.responseStatus}: ${r.responseDetails ?? "no text"}`);
  const from = r.responseData?.detectedLanguage?.slice(0, 2).toLowerCase() || null;
  if (from === to) throw new SameLanguage(to);
  // "value" → "value": its machine translation gives up on many single words.
  if (same(out, text)) throw new NoTranslation(to);
  return { text: out, from, to };
}

// DeepL wants a variant for these targets.
const DEEPL_TARGET: Record<string, string> = { en: "EN-GB", pt: "PT-PT" };

async function deepL(key: string, text: string, to: string, signal: AbortSignal): Promise<Translation> {
  // Free-plan keys end in ":fx" and live on their own host.
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const res = await fetch(`https://${host}/v2/translate`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: [text], target_lang: DEEPL_TARGET[to] ?? to.toUpperCase() }),
    signal,
  });
  if (!res.ok) throw new Error(`deepl ${res.status}`);
  const r = (await res.json()) as { translations?: { text: string; detected_source_language?: string }[] };
  const hit = r.translations?.[0];
  if (!hit?.text) throw new Error("deepl: no text");
  const from = hit.detected_source_language?.slice(0, 2).toLowerCase() || null;
  if (from === to) throw new SameLanguage(to);
  return { text: hit.text, from, to };
}

async function translate(text: string, to: string, signal: AbortSignal): Promise<Translation> {
  const key = process.env.DEEPL_API_KEY;
  if (!key) return myMemory(text, to, signal);
  try {
    return await deepL(key, text, to, signal);
  } catch (err) {
    // A language DeepL doesn't offer (or a spent quota) still gets an answer.
    if (err instanceof SameLanguage || signal.aborted) throw err;
    console.warn(`[translate] ${err instanceof Error ? err.message : String(err)}, falling back to MyMemory`);
    return myMemory(text, to, signal);
  }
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
      t = await translate(text, to ?? "de", signal);
    } catch (err) {
      if (!(err instanceof SameLanguage)) throw err;
      if (to) return Response.json({ error: `That’s already ${LANGUAGES[to]}. Pick another language.` }, { status: 422 });
      t = await translate(text, "en", signal);
    }
    cache.set(key, t);
    return Response.json({ translation: t });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    if (err instanceof NoTranslation) {
      return Response.json({ error: `No ${LANGUAGES[err.message] ?? "good"} translation found. Try a longer phrase.` }, { status: 422 });
    }
    console.warn(`[translate] ${key}: ${err instanceof Error ? err.message : String(err)}`);
    return Response.json({ error: "Translation is unavailable right now" }, { status: 502 });
  }
}
