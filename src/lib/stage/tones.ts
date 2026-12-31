import { contrastInk } from "@/lib/color";
import type { CardIntent } from "@/lib/laya/types";
import type { ParsedMap } from "@/lib/parse";
import type { StageExtra } from "./shapes";

/** One card's colours: a flat background, its text, and the two colours its dots are drawn in. */
export type Tone = { bg: string; ink: string; dot: string; accent: string; stars?: boolean };

const INK = "#0d0d0c";
const ORANGE = "#ff4a1c";
const tone = (bg: string, dot: string, accent = ORANGE): Tone => ({ bg, ink: INK, dot, accent });
const night: Tone = { bg: "#04091c", ink: "#ffffff", dot: "#ffffff", accent: ORANGE, stars: true };
const black: Tone = { bg: "#0b0b0c", ink: "#ffffff", dot: "#ffffff", accent: ORANGE };

export const TONES: Record<CardIntent, Tone> = {
  event: tone("#e4eefd", "#2356ee"),
  reminder: tone("#ece7fd", "#6a3fdc"),
  todo: tone("#d7f4e3", "#1d6a4b"),
  timer: black,
  habit: tone("#f5f1c6", "#6d6411"),
  color: tone("#ffffff", "#8a8983"),
  split: tone("#d7f4e3", "#1d6a4b"),
  expense: tone("#fbe8cb", "#8d5a12"),
  convert: tone("#e2ebee", "#2c5563"),
  calc: black,
  travel: tone("#e4eefd", "#2356ee"),
  poll: tone("#fde0d5", "#a63a12"),
  contact: tone("#fce2ea", "#ad2c57"),
  link: tone("#e3e6fe", "#4040d8"),
  countdown: night,
  timezone: tone("#fde2cd", "#2b1a10"),
  weather: tone("#dcf0fb", "#1b6a96"),
  translate: tone("#e9f1d3", "#4d6716"),
  random: tone("#ffffff", "#141413"),
  goal: tone("#d8f1ef", "#106a69"),
  note: tone("#ffffff", "#141413"),
};

/** Hour of the day (0–23) in a zone. */
function hourIn(tz: string, at: Date) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(at));
}

/** The card's tone; a colour card wears its colour, and a clock is dark when it's night there. */
export function toneFor<K extends CardIntent>(intent: K, data: ParsedMap[K], extra: StageExtra = {}): Tone {
  if (intent === "color") {
    const hex = extra.hex ?? (data as ParsedMap["color"]).hex;
    if (!hex) return TONES.color;
    const ink = contrastInk(hex);
    return { bg: hex, ink, dot: ink, accent: ink };
  }
  if (intent === "weather" && extra.night) return night;
  if (intent === "timezone") {
    const d = data as ParsedMap["timezone"];
    if (d.to && d.instant) {
      const h = hourIn(d.to.tz, extra.at ?? d.instant);
      if (h < 6 || h >= 20) return night;
    }
  }
  return TONES[intent];
}

const mix = (tone: Tone, pct: number) => `color-mix(in oklab, ${tone.ink} ${pct}%, ${tone.bg})`;

/**
 * Re-points the theme tokens inside a card, so every control in it (chips, inputs, buttons,
 * progress) takes the card's colours without knowing about them. Popovers portal out and keep the page theme.
 */
export function toneVars(intent: CardIntent, tone: Tone): React.CSSProperties {
  // An arbitrary background (colour cards) can sit mid-lightness, so its secondary text stays closer to full ink.
  const soft = intent === "color" ? 94 : 70;
  return {
    "--card": tone.bg,
    "--card-foreground": tone.ink,
    "--background": tone.bg,
    "--foreground": tone.ink,
    "--ink-2": mix(tone, intent === "color" ? 96 : 84),
    "--muted-foreground": mix(tone, soft),
    "--secondary": mix(tone, 9),
    "--muted": mix(tone, 9),
    "--accent": mix(tone, 12),
    "--accent-foreground": tone.ink,
    "--border": mix(tone, 16),
    "--input": mix(tone, 22),
    "--line-strong": mix(tone, 36),
    "--primary": tone.ink,
    "--primary-foreground": tone.bg,
    "--ring": tone.ink,
    "--brand": tone.ink,
    "--brand-soft": mix(tone, 12),
    "--caution-text": tone.ink,
    "--positive": tone.ink,
    color: tone.ink,
    backgroundColor: tone.bg,
  } as React.CSSProperties;
}
