import { capitalize, type Currency, detectCurrency, findAmount, removeRange, tidy } from "./common";

export type ExpenseData = { amount: number | null; item: string; currency: Currency };

export function parseExpense(text: string): ExpenseData {
  const amount = findAmount(text);
  const rest = amount ? removeRange(text, amount.index, amount.length) : text;
  const on = rest.match(/(?<![\p{L}])(?:on|for|at|in|für|bei|im)\s+(.+)$/iu);
  let item = on ? on[1] : rest;
  item = item.replace(
    /(?<![\p{L}])(?:spent|paid|pay|bought|cost|costs|chf|fr|franken|stutz|bucks|dollars|today|yesterday|ausgegeben|bezahlt|gezahlt|gekauft|kostet|kosten|heute|gestern)(?![\p{L}])/giu,
    " ",
  );
  return { amount: amount?.value ?? null, item: capitalize(tidy(item)), currency: detectCurrency(text) };
}

export function completeExpense(d: ExpenseData) {
  return (d.amount ? 0.6 : 0) + (d.item ? 0.4 : 0);
}
