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

/** "15.11.", "15.11.2026", "30.11.–2.12.", "19.–22.11.": the trailing dot keeps prices like 64.50 out. */
const DOTTED_RANGE = /(?<![\d.])(\d{1,2})\.(?:(\d{1,2})\.?)?\s*[–—-]\s*(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/;
const DOTTED = /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?/;

function dayOf(year: number, month: number, day: number): Date | null {
  const d = new Date(year, month - 1, day);
  return d.getMonth() === month - 1 && d.getDate() === day ? d : null;
}

/** Swiss numeric dates, which chrono doesn't read. Without a year it's the next one to come. */
function findDotted(text: string, ref: Date): DateHit | null {
  const today = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const yearOf = (raw: string | undefined) => (raw ? (raw.length === 2 ? 2000 + Number(raw) : Number(raw)) : null);

  let start: Date | null = null;
  let end: Date | null = null;
  let m = text.match(DOTTED_RANGE);
  if (m && m.index !== undefined) {
    const year = yearOf(m[5]);
    const [d1, m2, d2] = [Number(m[1]), Number(m[4]), Number(m[3])];
    const m1 = m[2] ? Number(m[2]) : m2;
    const y = year ?? ref.getFullYear();
    end = dayOf(y, m2, d2);
    start = dayOf(m1 > m2 ? y - 1 : y, m1, d1);
    if (start && end && year === null && end < today) {
      start = dayOf(start.getFullYear() + 1, m1, d1);
      end = dayOf(y + 1, m2, d2);
    }
  }
  if (!start || !end) {
    m = text.match(DOTTED);
    if (!m || m.index === undefined) return null;
    const year = yearOf(m[3]);
    start = dayOf(year ?? ref.getFullYear(), Number(m[2]), Number(m[1]));
    if (start && year === null && start < today) start = dayOf(ref.getFullYear() + 1, Number(m[2]), Number(m[1]));
    end = null;
  }
  if (!start || m?.index === undefined) return null;

  // A clock time right after the date belongs to it: "15.11. 18:00", "15.11. um 19 Uhr".
  let length = m[0].length;
  let hasTime = false;
  const after = text.slice(m.index + length);
  const gap = after.length - after.trimStart().length;
  const time = [chrono.parse(after, ref)[0], chrono.de.parse(after, ref)[0]].find(
    (r) => r && r.index === gap && r.start.isCertain("hour") && !r.start.isCertain("day"),
  );
  if (time) {
    start.setHours(time.start.get("hour") ?? 0, time.start.get("minute") ?? 0);
    length += gap + time.text.length;
    hasTime = true;
  }
  return { start, end, hasTime, text: text.slice(m.index, m.index + length), index: m.index };
}

/** English and German: the match that starts first wins, the longer one on a tie. */
/** "morgen früh um 9": chrono stops at "früh", losing the time and leaving the word in the title. */
const EARLY = /(?<=\p{L})\s+früh(?![\p{L}])/iu;

export function findDate(text: string, ref: Date = new Date()): DateHit | null {
  const early = EARLY.exec(text);
  if (early) {
    const cut = early[0].length;
    const hit = findDate(text.slice(0, early.index) + text.slice(early.index + cut), ref);
    if (!hit) return null;
    if (hit.index > early.index) return { ...hit, index: hit.index + cut };
    if (hit.index + hit.text.length < early.index) return hit;
    // The date runs into "früh": it belongs to it, and without a clock time means 08:00.
    const start = hit.hasTime ? hit.start : new Date(hit.start.getFullYear(), hit.start.getMonth(), hit.start.getDate(), 8);
    return { ...hit, start, hasTime: true, text: text.slice(hit.index, hit.index + hit.text.length + cut) };
  }
  // chrono is happy to read a bare number as a date, or the "Fr" of "Frühstück" as Friday: require
  // something date-like that isn't part of a longer word.
  const real = (r: chrono.ParsedResult) =>
    !/^\d+$/.test(r.text.trim()) && !/\p{L}/u.test(text[r.index - 1] ?? "") && !/\p{L}/u.test(text[r.index + r.text.length] ?? "");
  const parsed: DateHit[] = [chrono.parse(text, ref, { forwardDate: true }).find(real), chrono.de.parse(text, ref, { forwardDate: true }).find(real)]
    .filter((r) => r !== undefined)
    .map((r) => ({
      start: r.start.date(),
      end: r.end ? r.end.date() : null,
      hasTime: r.start.isCertain("hour") || PART_OF_DAY.test(r.text),
      text: r.text,
      index: r.index,
    }));
  const dotted = findDotted(text, ref);
  const candidates = (dotted ? [dotted, ...parsed] : parsed).sort((a, b) => a.index - b.index || b.text.length - a.text.length);
  return candidates[0] ?? null;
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
