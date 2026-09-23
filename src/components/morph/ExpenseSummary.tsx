"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { summarizeExpenses } from "@/lib/expenses";
import { formatAmount } from "@/lib/parse/common";
import type { SavedItem } from "@/lib/savedItems";

const LABELS: Record<string, string> = {
  food: "Food",
  transport: "Transport",
  shopping: "Shopping",
  bills: "Bills",
  entertainment: "Entertainment",
  health: "Health",
  other: "Other",
};

/** Saved expenses per month and category. */
export function ExpenseSummary({ items, open, onOpenChange }: { items: SavedItem[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const months = open ? summarizeExpenses(items) : [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Expenses</DialogTitle>
          <DialogDescription>Totals of your saved expense cards, per month and category.</DialogDescription>
        </DialogHeader>
        {months.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">No expenses with an amount yet. Try “spent 24 on pizza”.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {months.map((m) => {
              const max = m.categories[0]?.amount ?? 1;
              return (
                <section key={m.key} className="flex flex-col gap-3" aria-label={m.label}>
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-[15px] font-[550]">{m.label}</h3>
                    <span className="text-[13px] text-muted-foreground">
                      {m.count} {m.count === 1 ? "expense" : "expenses"}
                    </span>
                  </div>
                  <p className="text-[28px] leading-8 font-[550] tracking-[-0.02em] tabular-nums">
                    {m.totals.map((t) => formatAmount(t.amount, t.currency)).join(" + ")}
                  </p>
                  <ul className="flex flex-col gap-2">
                    {m.categories.map((c) => (
                      <li key={c.category} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-[14px]">
                        <span className="text-ink-2">{LABELS[c.category] ?? c.category}</span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
                          <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.max(4, (c.amount / max) * 100)}%` }} />
                        </span>
                        <span className="tabular-nums">{formatAmount(c.amount, m.currency)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
