import { SIGNAL_THRESHOLDS } from "@/lib/signals";
import type { SignalKey, Signals } from "./types";

/** The keyword classifier's "nothing matched" value per choice signal. */
export const ESCAPE = {
  tone: "neutral",
  eventMode: "unspecified",
  transport: "unspecified",
  tripType: "unspecified",
  expenseCategory: "other",
  colorMood: "neutral",
  timerKind: "countdown",
} as const satisfies Partial<Record<SignalKey, string>>;

/**
 * Of the signals a card shows, the ones the keywords left open. A specific keyword hit
 * always wins over Laya, so asking about it can't change the card.
 */
export function openSignals(used: readonly SignalKey[], keywords: Signals): SignalKey[] {
  return used.filter((k) => {
    if (k === "urgency") return keywords.urgency.score <= SIGNAL_THRESHOLDS.urgentOn;
    const v = keywords[k];
    if (typeof v === "number") return v < SIGNAL_THRESHOLDS.noulOn;
    return "value" in v && v.value === ESCAPE[k as keyof typeof ESCAPE];
  });
}
