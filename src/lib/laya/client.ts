import "server-only";
import { mockClassify } from "./mock";
import { SIGNAL_QUESTION_COUNT, signalQuestions } from "./questions";
import type { Answer, IntentResult, Signals } from "./types";

let warned = false;

/** Where `laya-run serve` listens. Local only: the model runs on this machine. */
export function layaUrl(): string {
  return (process.env.LAYA_URL || "http://127.0.0.1:8766").replace(/\/+$/, "");
}

/**
 * Laya by default. NEXT_PUBLIC_USE_MOCK=true forces the offline keyword classifier
 * for UI work and demos; LAYA_URL=off does the same on the server only.
 */
export function classifierMode(): { mode: "online" | "offline"; reason: string } {
  if (process.env.NEXT_PUBLIC_USE_MOCK === "true") return { mode: "offline", reason: "NEXT_PUBLIC_USE_MOCK=true" };
  if (process.env.LAYA_URL === "off") return { mode: "offline", reason: "LAYA_URL=off" };
  return { mode: "online", reason: `using Laya at ${layaUrl()}` };
}

export function warnMockOnce(reason: string) {
  if (warned) return;
  warned = true;
  console.info(`[morph] Offline classifier (laya-offline): ${reason}.`);
}

export class LayaError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

type ChoiceAnswer = { decision: string; p_top: number; probabilities: Record<string, number> };
type ScoreAnswer = { decision: number; p_top: number; expected: number };
type NoulAnswer = { noul: number };
type LayaResponse = { answers: Record<string, ChoiceAnswer & ScoreAnswer & NoulAnswer>; checkpoint: string; truncated: boolean };

function answer<T extends string>(r: ChoiceAnswer): Answer<T> {
  return { value: r.decision as T, confidence: r.p_top, probabilities: { ...r.probabilities } as Partial<Record<T, number>> };
}

/** The keyword classifier's "nothing matched" value per choice signal. */
const ESCAPE = {
  tone: "neutral",
  eventMode: "unspecified",
  transport: "unspecified",
  tripType: "unspecified",
  expenseCategory: "other",
  colorMood: "neutral",
  timerKind: "countdown",
} as const satisfies Partial<Record<keyof Signals, string>>;

const LAYA_URGENT = 1.5;

/** A specific keyword hit ("zoom", "uber") beats the model; otherwise the model decides. */
function merge<T extends string>(keyword: Answer<T>, laya: Answer<T>, escape: string): Answer<T> {
  return keyword.value !== escape ? keyword : laya;
}

async function askLaya(text: string, signal?: AbortSignal): Promise<LayaResponse> {
  // One fast attempt: a stale answer is worse than falling back to the mock.
  const timeout = AbortSignal.timeout(2500);
  let res: Response;
  try {
    res = await fetch(`${layaUrl()}/decide`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: text, questions: signalQuestions }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new LayaError(`Laya unreachable at ${layaUrl()} (run \`laya-run serve\`): ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) throw new LayaError(`Laya returned ${res.status}: ${await res.text().catch(() => "")}`, res.status);
  return (await res.json()) as LayaResponse;
}

/**
 * Keywords pick the card, Laya reads the signals. One Laya call answers every signal question;
 * a specific keyword hit still wins, and yes/no signals take the stronger of the two.
 * Throws on network / API errors.
 */
export async function classifyWithLaya(text: string, signal?: AbortSignal): Promise<IntentResult> {
  const started = performance.now();
  const kw = mockClassify(text);
  const body = await askLaya(text, signal);
  const latencyMs = Math.round(performance.now() - started);
  const a = body.answers;
  const k = kw.signals;

  return {
    intent: kw.intent,
    readiness: kw.readiness,
    signals: {
      isQuestion: Math.max(k.isQuestion, a.isQuestion.noul),
      recurring: Math.max(k.recurring, a.recurring.noul),
      // Laya's expected level (0 … 2) ranks urgency well but sits ~1.0 for plain text,
      // so it only overrides the keywords when clearly urgent.
      urgency:
        a.urgency.expected >= LAYA_URGENT && a.urgency.expected > k.urgency.score
          ? { score: a.urgency.expected, confidence: a.urgency.p_top }
          : k.urgency,
      tone: merge(k.tone, answer(a.tone), ESCAPE.tone),
      eventMode: merge(k.eventMode, answer(a.eventMode), ESCAPE.eventMode),
      transport: merge(k.transport, answer(a.transport), ESCAPE.transport),
      tripType: merge(k.tripType, answer(a.tripType), ESCAPE.tripType),
      expenseCategory: merge(k.expenseCategory, answer(a.expenseCategory), ESCAPE.expenseCategory),
      colorMood: merge(k.colorMood, answer(a.colorMood), ESCAPE.colorMood),
      timerKind: merge(k.timerKind, answer(a.timerKind), ESCAPE.timerKind),
      hasExplicitOptions: Math.max(k.hasExplicitOptions, a.hasExplicitOptions.noul),
      isShoppingList: Math.max(k.isShoppingList, a.isShoppingList.noul),
    },
    latencyMs,
    questionCount: SIGNAL_QUESTION_COUNT,
    model: `keywords+laya-${body.checkpoint}`,
    source: "laya",
  };
}
