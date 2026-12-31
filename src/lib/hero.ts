import type { CardIntent } from "@/lib/laya/types";

/**
 * The card's main value. The card draws it in one fixed place above the details, so it can turn
 * into the next card's value: numbers roll over, text crossfades.
 */
export type Hero =
  | { value: number; format: (n: number) => string }
  | {
      text: string;
      /** "value" is as large as a number, "note" smaller than a title. Default: title. */
      size?: "value" | "title" | "note";
      /** Stands in for something not typed yet. */
      muted?: boolean;
      lang?: string;
      role?: "timer";
      /** Changes when the same text is a new result (rolling again), to show it. */
      round?: number;
    };

/** The value on show, and the one before it while that fades out. `n` counts them. */
export type HeroState = { now: { hero: Hero; intent: CardIntent; n: number } | null; was: HeroState["now"]; n: number };

/** Whether `b` can simply take `a`'s place: the same value moving on, not another one to fade to. */
function continues(a: NonNullable<HeroState["now"]>, b: Hero, intent: CardIntent) {
  if ("value" in a.hero || "value" in b) return "value" in a.hero && "value" in b;
  const sameLook = a.hero.size === b.size && a.hero.muted === b.muted && a.hero.round === b.round;
  return sameLook && (a.intent === intent || a.hero.text === b.text);
}

/** `next` rolls on from the value on show where it can; otherwise the two crossfade. Never more than one fades out. */
export function turnInto(s: HeroState, next: Hero | null, intent: CardIntent): HeroState {
  if (next && s.now && continues(s.now, next, intent)) return { ...s, now: { hero: next, intent, n: s.now.n } };
  const n = s.n + 1;
  return { now: next && { hero: next, intent, n }, was: s.now ?? s.was, n };
}
