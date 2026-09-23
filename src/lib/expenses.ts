import type { Currency } from "@/lib/parse/common";
import { parseExpense } from "@/lib/parse/expense";
import type { SavedItem } from "@/lib/savedItems";

export type MonthSummary = {
  /** "2026-09" */
  key: string;
  label: string;
  /** Totals per currency; most people only ever see CHF here. */
  totals: { currency: Currency; amount: number }[];
  /** Per category, in the month's main currency, largest first. */
  categories: { category: string; amount: number }[];
  count: number;
  currency: Currency;
};

/** Saved expenses added up per month (newest first) and per category. */
export function summarizeExpenses(items: SavedItem[]): MonthSummary[] {
  const months = new Map<string, { date: Date; entries: { amount: number; currency: Currency; category: string }[] }>();
  for (const item of items) {
    if (item.intent !== "expense") continue;
    const e = parseExpense(item.text);
    if (e.amount === null) continue;
    const d = new Date(item.createdAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const month = months.get(key) ?? { date: d, entries: [] };
    month.entries.push({ amount: e.amount, currency: e.currency, category: item.category ?? "other" });
    months.set(key, month);
  }

  return [...months.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, { date, entries }]) => {
      const byCurrency = new Map<Currency, number>();
      for (const e of entries) byCurrency.set(e.currency, (byCurrency.get(e.currency) ?? 0) + e.amount);
      const totals = [...byCurrency.entries()].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => b.amount - a.amount);
      const currency = totals[0].currency;
      const byCategory = new Map<string, number>();
      for (const e of entries) if (e.currency === currency) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amount);
      return {
        key,
        label: date.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
        totals,
        categories: [...byCategory.entries()].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount),
        count: entries.length,
        currency,
      };
    });
}
