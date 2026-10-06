export type TranslateData = {
  /** What to translate, without the "translate … to french" around it. */
  text: string;
  /** ISO 639-1 code ("fr"), or null to let /api/translate pick: German, or English when the text already is German. */
  to: string | null;
};

/** The languages Morph knows by name, in English and German. Code → display name. */
export const LANGUAGES: Record<string, string> = {
  de: "German",
  en: "English",
  fr: "French",
  it: "Italian",
  es: "Spanish",
  pt: "Portuguese",
  nl: "Dutch",
  sv: "Swedish",
  no: "Norwegian",
  da: "Danish",
  fi: "Finnish",
  pl: "Polish",
  cs: "Czech",
  hu: "Hungarian",
  ro: "Romanian",
  hr: "Croatian",
  sr: "Serbian",
  el: "Greek",
  tr: "Turkish",
  ru: "Russian",
  uk: "Ukrainian",
  ar: "Arabic",
  he: "Hebrew",
  hi: "Hindi",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  th: "Thai",
  vi: "Vietnamese",
  id: "Indonesian",
};

const NAMES: Record<string, string> = {
  german: "de", deutsch: "de", deutsche: "de",
  english: "en", englisch: "en",
  french: "fr", französisch: "fr", franzoesisch: "fr",
  italian: "it", italienisch: "it",
  spanish: "es", spanisch: "es",
  portuguese: "pt", portugiesisch: "pt",
  dutch: "nl", niederländisch: "nl", holländisch: "nl",
  swedish: "sv", schwedisch: "sv",
  norwegian: "no", norwegisch: "no",
  danish: "da", dänisch: "da",
  finnish: "fi", finnisch: "fi",
  polish: "pl", polnisch: "pl",
  czech: "cs", tschechisch: "cs",
  hungarian: "hu", ungarisch: "hu",
  romanian: "ro", rumänisch: "ro",
  croatian: "hr", kroatisch: "hr",
  serbian: "sr", serbisch: "sr",
  greek: "el", griechisch: "el",
  turkish: "tr", türkisch: "tr",
  russian: "ru", russisch: "ru",
  ukrainian: "uk", ukrainisch: "uk",
  arabic: "ar", arabisch: "ar",
  hebrew: "he", hebräisch: "he",
  hindi: "hi",
  japanese: "ja", japanisch: "ja",
  korean: "ko", koreanisch: "ko",
  chinese: "zh", mandarin: "zh", chinesisch: "zh",
  thai: "th", thailändisch: "th",
  vietnamese: "vi", vietnamesisch: "vi",
  indonesian: "id", indonesisch: "id",
};
const LANG = Object.keys(NAMES).sort((a, b) => b.length - a.length).join("|");

/** Words that make a text a translation request (EN + DE). The mock classifier reuses this. */
export const TRANSLATE_RE =
  /(?<![\p{L}\d])(translate|translation|übersetze?n?|übersetz|übersetzung|how (do|would) (you|i) say|what does .+ mean in|wie sagt man|was (heisst|heißt|bedeutet) .+ auf)(?![\p{L}\d])/u;
/** A weaker hint: the text ends in a language ("bonjour in english", "danke auf Französisch?"). */
export const LANGUAGE_TAIL_RE = new RegExp(`(?<![\\p{L}\\d])(?:in|into|to|auf|ins) (?:${LANG})(?:e|en)?\\s*[?.!]*$`, "u");

// "… to french", "… in french", "… auf Französisch", "… ins Englische"
const TARGET_RE = new RegExp(`(?<![\\p{L}\\d])(?:in|into|to|auf|ins|nach)\\s+(${LANG})(?:e|en)?(?![\\p{L}\\d])`, "u");
// Leading words, longest first so "how do you say" beats "how".
const LEAD =
  /^(?:please\s+|bitte\s+|can you\s+|could you\s+|kannst du\s+)?(?:translate|übersetze?n?|übersetz|what does|what's|whats|what is|how do you say|how would you say|how do i say|how would i say|wie sagt man|was heisst|was heißt|was bedeutet|translation of|übersetzung von|übersetzung)(?:\s*:)?\s+/iu;
const TAIL = /\s+(?:mean|bedeuten|heissen|heißen|sagen|übersetzen)?\s*$/u;
// "translate X", "translate: X", quotes around X
const QUOTES = /^["'“”„‚‘’«»]+|["'“”„‚‘’«»]+$/gu;

/** "translate good morning to french" → { text: "good morning", to: "fr" }. */
export function parseTranslate(text: string): TranslateData {
  let t = text.trim();
  let to: string | null = null;
  // The last "to <language>" wins: "translate 'go to bed' to french".
  const lower = t.toLowerCase();
  let match: RegExpExecArray | null = null;
  for (const m of lower.matchAll(new RegExp(TARGET_RE.source, "gu"))) match = m;
  if (match) {
    to = NAMES[match[1]] ?? null;
    t = (t.slice(0, match.index) + t.slice(match.index + match[0].length)).trim();
  }
  t = t.replace(/[?!]+$/u, "").trim();
  t = t.replace(LEAD, "");
  t = t.replace(TAIL, "").replace(/\s*:\s*$/u, "");
  t = t.replace(QUOTES, "").trim();
  return { text: t, to };
}

export function completeTranslate(d: TranslateData) {
  return d.text ? (d.to ? 1 : 0.8) : 0.3;
}

export const languageName = (code: string | null | undefined) => (code ? (LANGUAGES[code] ?? code.toUpperCase()) : null);

/** What /api/translate returns. */
export type Translation = { text: string; from: string | null; to: string };

/**
 * Translations the cards have fetched, keyed by `translationKey`. Shared so the ghost preview,
 * the committed card and Copy don't ask twice.
 */
export const translations = new Map<string, Translation | null>();
export const translationKey = (text: string, to: string | null) => `${to ?? "auto"}|${text.toLowerCase().replace(/\s+/g, " ").trim()}`;
