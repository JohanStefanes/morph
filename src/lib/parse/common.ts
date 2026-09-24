import * as chrono from "chrono-node";

export const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export const titleCase = (s: string) =>
  s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => capitalize(w))
    .join(" ");

export const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

/** Strip dangling connector words left behind after removing a phrase. */
export function tidy(s: string) {
  let out = collapse(s.replace(/[,;]+\s*$/g, "").replace(/^\s*[,;:-]+/g, ""));
  // English and German connectors ("am", "um", "bis", "mit" …) and articles.
  const dangling = /\s+(on|at|by|for|with|to|in|and|the|this|next|from|every|am|um|bis|mit|für|nach|von|im|und|der|die|das|den|dem|zu|beim|ab)$/i;
  const leading = /^(on|at|by|for|and|the|to|am|um|bis|für|und|der|die|das|den|dem|zu|beim|ins|zum|zur|im)\s+/i;
  for (let i = 0; i < 4; i++) {
    const next = out.replace(dangling, "").replace(leading, "");
    if (next === out) break;
    out = next;
  }
  return out.trim();
}

export type Currency = "CHF" | "$" | "€" | "£";
export const DEFAULT_CURRENCY: Currency = "CHF";

export function detectCurrency(text: string): Currency {
  if (/\$|\busd\b|dollars?\b/i.test(text)) return "$";
  if (/€|\beur(os?)?\b/i.test(text)) return "€";
  if (/£|\bgbp\b|pounds? sterling/i.test(text)) return "£";
  return DEFAULT_CURRENCY;
}

// Swiss grouping uses apostrophes (1'200), so strip those like commas.
export const AMOUNT_RE = /(?:chf|fr\.|\$|€|£)?\s?(\d[\d,'’]*(?:\.\d+)?)\s?(k\b)?/i;

export function toNumber(raw: string): number {
  return Number(raw.replace(/[,'’]/g, ""));
}

/** Find the first money-like amount in the text. */
export function findAmount(text: string): { value: number; index: number; length: number } | null {
  const re = new RegExp(AMOUNT_RE.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const n = toNumber(m[1]);
    if (!Number.isFinite(n)) continue;
    return { value: m[2] ? n * 1000 : n, index: m.index, length: m[0].length };
  }
  return null;
}

export type DateHit = {
  start: Date;
  end: Date | null;
  hasTime: boolean;
  text: string;
  index: number;
};

/**
 * Parts of the day chrono reads as a clock time (mittag → 12:00) without marking the hour
 * certain. Bare German "morgen" means tomorrow, so only "morgens" counts.
 */
const PART_OF_DAY = /(?<![\p{L}])(?:vor|nach)?(?:mittags?|abends?)(?![\p{L}])|(?<![\p{L}])(?:morgens|noon|morning|afternoon|evening)(?![\p{L}])/iu;

/** English and German: the match that starts first wins, the longer one on a tie. */
export function findDate(text: string, ref: Date = new Date()): DateHit | null {
  const candidates = [chrono.parse(text, ref, { forwardDate: true })[0], chrono.de.parse(text, ref, { forwardDate: true })[0]]
    .filter((r) => r !== undefined)
    .sort((a, b) => a.index - b.index || b.text.length - a.text.length);
  const r = candidates[0];
  if (!r) return null;
  // chrono is happy to read a bare number as a date; require something date-like.
  if (/^\d+$/.test(r.text.trim())) return null;
  return {
    start: r.start.date(),
    end: r.end ? r.end.date() : null,
    hasTime: r.start.isCertain("hour") || PART_OF_DAY.test(r.text),
    text: r.text,
    index: r.index,
  };
}

export function removeRange(text: string, index: number, length: number) {
  return text.slice(0, index) + " " + text.slice(index + length);
}

export function formatAmount(n: number, currency: Currency = DEFAULT_CURRENCY) {
  const rounded = Math.round(n * 100) / 100;
  const digits = { minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2, maximumFractionDigits: 2 };
  // Swiss style: "CHF 1’200.50"; symbol currencies stay glued: "$1,200.50".
  if (currency === "CHF") return `CHF ${rounded.toLocaleString("de-CH", digits)}`;
  return currency + rounded.toLocaleString("en-US", digits);
}
