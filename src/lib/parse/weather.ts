export type WeatherDay = "now" | "today" | "tomorrow";
export type WeatherData = {
  /** The place as typed ("Zurich"), or null to fall back to the device's time zone city. */
  place: string | null;
  day: WeatherDay;
  /** How many days to forecast from `day` on: 1 is a single day, "next 3 days" is 3. */
  span: number;
};

/** The forecast never reaches further than this. */
export const MAX_SPAN = 7;

/** Words that make a text about the weather (EN + DE). The mock classifier reuses this. */
export const WEATHER_RE =
  /(?<![\p{L}\d])(weather|forecast|temperature|temp|how (hot|cold|warm) is it|will it (rain|snow)|is it (raining|snowing|sunny|cold|hot|warm)|wetter|wettervorhersage|temperatur|wie (warm|kalt) ist es|regnet es|schneit es|wird es regnen)(?![\p{L}\d])/u;

const COUNT: Record<string, number> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, couple: 2, few: 3,
  zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, paar: 3,
};
const COUNT_WORD = `\\d+|${Object.keys(COUNT).join("|")}`;
// "next 3 days", "the coming three days", "3-day forecast", "nächsten 3 Tage", "this week", "diese Woche"
const SPAN_RE = new RegExp(
  `(?<![\\p{L}\\d])(?:(?:(?:the|die)\\s+)?(?:next|coming|following|upcoming|nächsten|kommenden)\\s+(?:a\\s+)?(${COUNT_WORD})(?:\\s+of)?\\s*-?\\s*(?:days?|tage?n?)|(${COUNT_WORD})\\s*-?\\s*(?:days?|tage?s?)(?:\\s*-?\\s*(?:forecast|vorhersage))?|(?:this|next|the|diese|nächste|die)\\s+(?:week|woche))(?![\\p{L}\\d])`,
  "u",
);

function parseSpan(t: string): { span: number; rest: string } {
  const m = SPAN_RE.exec(t);
  if (!m) return { span: 1, rest: t };
  const word = m[1] ?? m[2];
  const n = word ? (COUNT[word] ?? Number(word)) : MAX_SPAN;
  return { span: Math.max(1, Math.min(MAX_SPAN, n || 1)), rest: t.replace(m[0], " ") };
}

// Everything that isn't the place: weather words, time words, fillers. Longest first.
const FILLER =
  /(?<![\p{L}\d])(what'?s|what is|how'?s|how is|what will|will it be|is it|the|like|be|weather|forecast|temperature|temp|how hot|how cold|how warm|will it rain|will it snow|raining|snowing|sunny|cold|hot|warm|rain|snow|right now|rn|now|currently|today|tonight|tomorrow|tmrw|wie ist das|wie wird das|wie ist|wie wird|das|wetter|wettervorhersage|temperatur|wie warm ist es|wie kalt ist es|regnet es|schneit es|wird es regnen|es|jetzt|gerade|heute|morgen|in|im|for|at|für|von|bei|over|während|über)(?![\p{L}\d])/gu;

export function parseWeather(text: string): WeatherData {
  const { span, rest: t } = parseSpan(text.toLowerCase());
  const day: WeatherDay = /(?<![\p{L}])(tomorrow|tmrw|morgen)(?![\p{L}])/u.test(t) ? "tomorrow" : /(?<![\p{L}])(today|tonight|heute)(?![\p{L}])/u.test(t) ? "today" : "now";
  const rest = t.replace(/[?!.,]/g, " ").replace(FILLER, " ").replace(/\s+/g, " ").trim();
  const place = rest ? rest.replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase()) : null;
  return { place, day, span };
}

/** The city in the device's time zone ("Europe/Zurich" → "Zurich"), used when no place is typed. */
export function localPlace(): string | null {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const city = tz?.includes("/") ? tz.split("/").pop() : null;
  return city ? city.replace(/_/g, " ") : null;
}

export function completeWeather(d: WeatherData) {
  return d.place ? 1 : 0.6;
}

/** WMO weather codes as Open-Meteo reports them, grouped into what the card shows. */
export type Sky = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";

export function skyFor(code: number): { sky: Sky; label: string } {
  if (code === 0) return { sky: "clear", label: "Clear" };
  if (code <= 2) return { sky: "partly", label: code === 1 ? "Mostly clear" : "Partly cloudy" };
  if (code === 3) return { sky: "cloudy", label: "Overcast" };
  if (code <= 48) return { sky: "fog", label: "Fog" };
  if (code <= 57) return { sky: "drizzle", label: "Drizzle" };
  if (code <= 67 || (code >= 80 && code <= 82)) return { sky: "rain", label: code >= 80 ? "Showers" : code >= 65 ? "Heavy rain" : "Rain" };
  if (code <= 77 || code === 85 || code === 86) return { sky: "snow", label: "Snow" };
  return { sky: "storm", label: "Thunderstorm" };
}

/** What /api/weather returns. */
export type WeatherReport = {
  place: string;
  region: string | null;
  current: { temp: number; feels: number; code: number; wind: number; isDay: boolean };
  days: { date: string; max: number; min: number; code: number; rain: number }[];
};
