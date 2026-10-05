import { type IntentResult, noneResult } from "@/lib/laya/types";

/** "goal: …" or "ziel: …" always makes a goal, number or not. */
const GOAL_PREFIX = /^\s*(?:goal|ziel)\s*:/i;

/** A result decided by the text's prefix alone, skipping the classifier; null when there's none. */
export function prefixResult(text: string): IntentResult | null {
  if (!GOAL_PREFIX.test(text)) return null;
  return noneResult({ intent: { value: "goal", confidence: 1, probabilities: { goal: 1 } }, readiness: 1, model: "prefix" });
}
