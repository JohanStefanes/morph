import { capitalize, collapse, findDate, removeRange, tidy } from "./common";

export type ReminderData = { task: string; when: Date | null; hasTime: boolean };

export function parseReminder(text: string, ref?: Date): ReminderData {
  let rest = ` ${collapse(text)} `;
  rest = rest.replace(/\s(?:please\s+)?(?:remind me(?:\s+to)?|reminder:?|don'?t forget(?:\s+to)?|remember to)\s/i, " ");
  rest = rest.replace(/\s(?:bitte\s+)?(?:erinnere?\s+mich(?:\s+daran)?(?:\s+an)?|nicht vergessen:?|vergiss nicht(?:\s+zu)?|denk (?:daran|dran)(?:\s+zu)?|erinnerung:?)(?=\s)/iu, " ");
  rest = rest.replace(/\s(?:urgent(?:ly)?|asap|important|dringend|wichtig|sofort|!+)(?=\s|$)/giu, " ");
  // Two spaces in a row (where "erinnere mich" was) make the date reader miss "morgen".
  rest = rest.replace(/\s+/g, " ");
  const date = findDate(rest, ref);
  if (date) rest = removeRange(rest, date.index, date.text.length);
  // "erinnere mich morgen an den Müll": with the date gone, the verb's "an" is left in front.
  if (/erinner/i.test(text)) rest = rest.replace(/^\s*an\s+(?=\S)/i, " ");
  // German infinitive: "die Miete zu zahlen" → "die Miete zahlen"
  rest = rest.replace(/\s+zu\s+(\p{L}+)\s*$/u, " $1");
  return { task: capitalize(tidy(rest)), when: date?.start ?? null, hasTime: date?.hasTime ?? false };
}

export function completeReminder(d: ReminderData) {
  return (d.task ? 0.55 : 0) + (d.when ? 0.3 : 0) + (d.hasTime ? 0.15 : 0);
}
