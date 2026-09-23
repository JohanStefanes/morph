import { capitalize, collapse } from "./common";

export type TodoData = { items: string[]; verb: string | null };

export function parseTodo(text: string): TodoData {
  let rest = collapse(text.replace(/\n/g, ", "));
  rest = rest.replace(/^(?:to ?do|todo list|list|shopping list|groceries|einkaufen|einkaufsliste|einkauf|zu erledigen|liste)\s*:?\s*/i, "");
  let verb: string | null = null;
  const vm = rest.match(/^(buy|get|pick up|grab|order|kaufen|besorgen|holen)\s+/i);
  if (vm) {
    verb = vm[1].toLowerCase();
    rest = rest.slice(vm[0].length);
  }
  // German puts the verb last: "Milch, Eier und Brot kaufen"
  const tail = rest.match(/\s+(kaufen|einkaufen|besorgen|holen|posten|erledigen)[.!]?$/i);
  if (tail && tail.index !== undefined) {
    verb ??= tail[1].toLowerCase();
    rest = rest.slice(0, tail.index);
  }
  const items = rest
    .split(/\s*(?:,|;|\s&\s|\band\b|\bund\b|\n)\s*/i)
    .map((s) => s.trim().replace(/^(?:buy|get|also)\s+/i, "").replace(/[.!]+$/, ""))
    .filter(Boolean)
    .map(capitalize);
  return { items, verb };
}

export function completeTodo(d: TodoData) {
  return Math.min(1, d.items.length / 3);
}
