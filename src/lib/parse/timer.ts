import { capitalize, collapse, tidy } from "./common";

export type TimerData = { seconds: number | null; label: string };

/** Seconds per unit word, English or German ("std" and "stunde" start with s, so match whole words). */
function unitSeconds(u: string) {
  if (/^(h|hr|hrs|hours?|std|stunden?)$/i.test(u)) return 3600;
  if (/^(m|min|mins|minutes?|minuten?)$/i.test(u)) return 60;
  return 1;
}

export function parseTimer(text: string): TimerData {
  let rest = ` ${collapse(text).toLowerCase()} `;
  let seconds = 0;
  let found = false;

  const special: [RegExp, number][] = [
    [/\bpomodoro\b/, 25 * 60],
    [/\bhalf an? hour\b/, 30 * 60],
    [/\ban? hour\b/, 60 * 60],
    [/\ba minute\b/, 60],
  ];
  for (const [re, s] of special) {
    if (re.test(rest)) {
      seconds += s;
      found = true;
      if (re.source !== "\\bpomodoro\\b") rest = rest.replace(re, " ");
    }
  }

  const re = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s|stunden?|std|minuten?|sekunden?|sek)\b/g;
  // "in 2 hours take the pizza out": the "in" goes with the duration.
  rest = rest.replace(/(?<![\p{L}])in(?=\s+\d)/gu, " ").replace(re, (_, n: string, u: string) => {
    seconds += Number(n) * unitSeconds(u);
    found = true;
    return " ";
  });

  // "1:30" style
  rest = rest.replace(/\b(\d{1,2}):(\d{2})\b/, (_, m: string, s: string) => {
    seconds += Number(m) * 60 + Number(s);
    found = true;
    return " ";
  });

  const label = tidy(rest.replace(/(?<![\p{L}])(?:timer|set|start|a|for|countdown|of|stelle|starte|einen|eine|für|von|und)(?![\p{L}])/gu, " "));
  return { seconds: found ? Math.round(seconds) : null, label: capitalize(label) };
}

export function completeTimer(d: TimerData) {
  return (d.seconds ? 0.8 : 0) + (d.label ? 0.2 : 0);
}

export function formatClock(total: number) {
  const s = Math.max(0, Math.round(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
