"use client";

import { useEffect, useRef, useState } from "react";
import { registry } from "@/components/intents/registry";
import { notify } from "@/lib/notify";
import { openSignals } from "@/lib/laya/ask";
import { mockClassify, mockClassifyAsync } from "@/lib/laya/mock";
import {
  type CardIntent,
  type IntentResult,
  intentResultSchema,
  noneResult,
  SIGNAL_KEYS,
  type SignalKey,
  type Signals,
} from "@/lib/laya/types";
import { LRU, normalizeKey } from "@/lib/lru";
import { prefixResult } from "@/lib/prefix";

export type IntentStatus = "idle" | "thinking" | "ready";

export type IntentState = {
  result: IntentResult;
  /** The text `result` was computed for. */
  resultText: string;
  /**
   * typing: keyword rules, mid-word. settled: keyword rules, after a pause or a paste.
   * refined: same card, with Laya's answers filled in.
   */
  step: "typing" | "settled" | "refined";
  /** The text Laya last answered for. */
  answeredText: string | null;
  status: IntentStatus;
  /** Last classification, for the latency HUD. */
  hud: { latency: number | null; questions: number; model: string; cached: boolean };
};

const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";
/** A pause this long means the text is final for now. */
const SETTLE_MS = 200;
const clientCache = new LRU<string, IntentResult>(300);
let toasted = false;

/** The card and signals the text alone gives: "goal: …" always wins, then the keyword rules. */
const keywords = (text: string) => prefixResult(text) ?? mockClassify(text);

function fallback(text: string): IntentResult {
  if (!toasted) {
    toasted = true;
    notify("Laya isn't running. Using offline mode for now.", { id: "offline" });
  }
  return keywords(text);
}

/** What the card shows that the keyword rules couldn't tell. */
function questionsFor(text: string, card: CardIntent, askAll = false): SignalKey[] {
  if (USE_MOCK) return [];
  return askAll ? SIGNAL_KEYS : openSignals(registry[card].signals, keywords(text).signals);
}

async function fetchAnswers(text: string, signals: SignalKey[], signal?: AbortSignal): Promise<IntentResult> {
  let res: Response;
  try {
    res = await fetch("/api/intent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, signals }),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return fallback(text);
  }
  if (!res.ok) return fallback(text);
  const parsed = intentResultSchema.safeParse(await res.json());
  if (!parsed.success || parsed.data.error) return fallback(text);
  return parsed.data;
}

/** Everything about `text` in one go, for cards saved without the UI. */
export async function classify(text: string, signal: AbortSignal): Promise<IntentResult> {
  const prefixed = prefixResult(text);
  if (prefixed) return prefixed;
  if (USE_MOCK) return mockClassifyAsync(text, signal);
  return fetchAnswers(text, SIGNAL_KEYS, signal);
}

const cacheKey = (text: string, ask: SignalKey[]) => `${normalizeKey(text)}|${ask.join()}`;

/** The signals `card` shows for `text`. Rejects only when aborted. */
export async function askLaya(text: string, card: CardIntent, { askAll, signal }: { askAll?: boolean; signal?: AbortSignal } = {}) {
  const ask = questionsFor(text, card, askAll);
  if (!ask.length) return keywords(text);
  const key = cacheKey(text, ask);
  const hit = clientCache.get(key);
  if (hit) return { ...hit, cached: true };
  const result = await fetchAnswers(text, ask, signal);
  if (result.source === "laya") clientCache.set(key, result);
  return result;
}

/**
 * The keyword rules pick the card on every keystroke, in the browser. Laya is then asked, debounced
 * and abortable, for whatever `card` (the one on screen) shows that the rules left open.
 */
export function useIntent(
  text: string,
  card: CardIntent | null,
  { debounceMs = 120, askAll = false }: { debounceMs?: number; askAll?: boolean } = {},
): IntentState {
  const [state, setState] = useState<IntentState & { answers: Partial<Signals> }>({
    result: noneResult(),
    resultText: "",
    step: "settled",
    answeredText: null,
    status: "idle",
    hud: { latency: null, questions: 0, model: "", cached: false },
    answers: {},
  });
  const prevText = useRef("");

  // Which card: at once.
  useEffect(() => {
    // More than one character at a time is a paste, an example or a reopened card: nothing half-typed.
    const jumped = Math.abs(text.length - prevText.current.length) > 1;
    prevText.current = text;
    const empty = normalizeKey(text).length < 2;
    const local = empty ? noneResult() : keywords(text);

    // A timer, so it always runs before the (later) timer below that adds Laya's answers.
    const show = setTimeout(() =>
      setState((s) => {
        // Keep Laya's last answers while the next ones load, so badges don't blink on every key.
        const answers = empty || jumped ? {} : s.answers;
        const open = openSignals(Object.keys(answers) as SignalKey[], local.signals);
        const kept = Object.fromEntries(open.map((k) => [k, answers[k]]));
        return {
          ...s,
          result: { ...local, signals: { ...local.signals, ...kept } },
          resultText: text,
          step: empty || jumped ? "settled" : "typing",
          status: empty ? "idle" : "ready",
          answers,
        };
      }),
    );
    const settle = setTimeout(
      () => setState((s) => (s.resultText === text && !empty && !jumped ? { ...s, step: "settled", result: { ...s.result } } : s)),
      SETTLE_MS,
    );
    return () => {
      clearTimeout(show);
      clearTimeout(settle);
    };
  }, [text]);

  // The details: from Laya, only if this card has open questions.
  useEffect(() => {
    if (!card || normalizeKey(text).length < 2) return;
    const ask = questionsFor(text, card, askAll);
    const ctrl = new AbortController();
    const wait = !ask.length || clientCache.get(cacheKey(text, ask)) ? 0 : debounceMs;

    const timer = setTimeout(async () => {
      if (!ask.length) {
        const model = USE_MOCK ? keywords(text).model : "keywords";
        setState((s) => ({ ...s, answeredText: text, hud: { latency: 0, questions: 0, model, cached: false } }));
        return;
      }
      setState((s) => ({ ...s, status: "thinking" }));
      try {
        const r = await askLaya(text, card, { askAll, signal: ctrl.signal });
        if (ctrl.signal.aborted) return; // stale
        setState((s) => ({
          ...s,
          result: { ...r, intent: s.result.intent, readiness: s.result.readiness },
          resultText: text,
          step: "refined",
          answeredText: text,
          status: "ready",
          answers: r.source === "laya" ? Object.fromEntries(ask.map((k) => [k, r.signals[k]])) : {},
          hud: { latency: r.cached ? 0 : r.latencyMs, questions: r.questionCount, model: r.model, cached: Boolean(r.cached) },
        }));
      } catch {
        // aborted: a newer request owns the state
      }
    }, wait);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [text, card, debounceMs, askAll]);

  return state;
}
