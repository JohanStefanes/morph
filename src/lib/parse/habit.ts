import { capitalize, collapse, tidy } from "./common";

export type HabitData = { title: string; days: number[]; perWeek: number | null; label: string | null };

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_RE = /\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?s?\b/gi;
const DE_DAYS = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];
const DE_DAY_RE = /(?<![\p{L}])(?:jeden\s+)?(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag)s?(?![\p{L}])/giu;
const DE_TIMES: Record<string, number> = { einmal: 1, zweimal: 2, dreimal: 3, viermal: 4, fünfmal: 5 };

export function parseHabit(text: string): HabitData {
  let rest = ` ${collapse(text)} `;
  let days: number[] = [];
  let perWeek: number | null = null;
  let label: string | null = null;

  const nx = rest.match(/\b(\d|once|twice|thrice)\s*(?:x|times?)?\s*(?:a|per|each|every)\s+week\b/i);
  if (nx) {
    const word = nx[1].toLowerCase();
    perWeek = word === "once" ? 1 : word === "twice" ? 2 : word === "thrice" ? 3 : Number(word);
    rest = rest.replace(nx[0], " ");
    label = `${perWeek}× a week`;
  }

  const dx = rest.match(/(?<![\p{L}])(\d|einmal|zweimal|dreimal|viermal|fünfmal)\s*(?:x|mal)?\s*(?:pro|die|in der|jede)\s+woche(?![\p{L}])/iu);
  if (!nx && dx) {
    const word = dx[1].toLowerCase();
    perWeek = DE_TIMES[word] ?? Number(word);
    rest = rest.replace(dx[0], " ");
    label = `${perWeek}× a week`;
  }
  const deDaily = /(?<![\p{L}])(?:jeden\s+(tag|morgen|abend|mittag)|täglich)(?![\p{L}])/iu;

  if (deDaily.test(rest)) {
    days = [0, 1, 2, 3, 4, 5, 6];
    const part = rest.match(deDaily)?.[1]?.toLowerCase();
    label = part === "morgen" ? "Every morning" : part === "abend" ? "Every evening" : "Daily";
    rest = rest.replace(new RegExp(deDaily.source, "giu"), " ");
  } else if (/(?<![\p{L}])(?:werktags|unter der woche)(?![\p{L}])/iu.test(rest)) {
    days = [1, 2, 3, 4, 5];
    label = "Weekdays";
    rest = rest.replace(/(?<![\p{L}])(?:werktags|unter der woche)(?![\p{L}])/giu, " ");
  } else if (/\b(?:every\s*day|daily|every (?:morning|night|evening|afternoon)|each (?:day|morning|night))\b/i.test(rest)) {
    days = [0, 1, 2, 3, 4, 5, 6];
    const part = rest.match(/\b(?:every|each)\s+(morning|night|evening|afternoon)\b/i);
    label = part ? `Every ${part[1].toLowerCase()}` : "Daily";
    rest = rest.replace(/\b(?:every\s*day|daily|every (?:morning|night|evening|afternoon)|each (?:day|morning|night))\b/gi, " ");
  } else if (/\b(?:weekdays|every weekday)\b/i.test(rest)) {
    days = [1, 2, 3, 4, 5];
    label = "Weekdays";
    rest = rest.replace(/\b(?:every\s+)?weekdays?\b/gi, " ");
  } else if (/\b(?:weekends|every weekend)\b/i.test(rest)) {
    days = [0, 6];
    label = "Weekends";
    rest = rest.replace(/\b(?:every\s+)?weekends?\b/gi, " ");
  } else {
    const found = new Set<number>();
    rest = rest.replace(DE_DAY_RE, (m: string, d: string) => {
      found.add(DE_DAYS.indexOf(d.toLowerCase()));
      return " ";
    });
    rest = rest.replace(DAY_RE, (m: string, d: string) => {
      const i = DAYS.indexOf(d.slice(0, 3).toLowerCase());
      if (i >= 0) found.add(i);
      return " ";
    });
    if (found.size) {
      days = [...found].sort();
      if (!label) label = days.length === 1 ? `Every ${fullDay(days[0])}` : `${days.length}× a week`;
    }
  }

  if (!label && /(?<![\p{L}])(?:weekly|wöchentlich|jede woche)(?![\p{L}])/iu.test(rest)) {
    perWeek = 1;
    label = "Weekly";
  }

  rest = rest.replace(/\b(?:every|each|weekly|habit|routine|start|i want to|i will|i'll|and)\b/gi, " ");
  rest = rest.replace(/(?<![\p{L}])(?:jeden|jede|jedes|wöchentlich|gewohnheit|routine|ich will|ich möchte|und)(?![\p{L}])/giu, " ");
  rest = rest.replace(/\b(?:in the )?(?:morning|night|evening)s?\b/gi, " ");
  if (!days.length && perWeek) days = spread(perWeek);
  return { title: capitalize(tidy(rest)), days, perWeek, label };
}

function fullDay(i: number) {
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i];
}

/** Evenly spread N sessions across Mon–Sun so the week strip has a sensible default. */
function spread(n: number): number[] {
  const order = [1, 3, 5, 0, 2, 4, 6];
  const presets: Record<number, number[]> = { 1: [1], 2: [2, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 4, 5] };
  return (presets[n] ?? order.slice(0, Math.min(7, n))).sort();
}

export function completeHabit(d: HabitData) {
  return (d.title ? 0.5 : 0) + (d.label ? 0.5 : 0);
}
