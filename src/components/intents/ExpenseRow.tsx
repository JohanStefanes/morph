"use client";

import { useContext, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/laya/types";
import { formatAmount } from "@/lib/parse/common";
import type { ExpenseData } from "@/lib/parse/expense";
import { CATEGORY_ICON, CATEGORY_LABEL } from "./icons";
import { DraftContext, Field, IconSwap, Meta, Placeholder, useHero } from "./shared";
import type { CardProps } from "./types";

export function ExpenseRow({ data, signals, interactive }: CardProps<ExpenseData>) {
  const [picked, setPicked] = useState<ExpenseCategory | null>(null);
  const draft = useContext(DraftContext);
  const category = picked ?? signals.expenseCategory ?? "other";

  useHero(data.amount !== null ? { value: data.amount, format: (v) => formatAmount(v, data.currency) } : { text: "No amount yet", muted: true });

  return (
    <div>
      <Field className="flex min-w-0 flex-wrap items-center gap-2">
        {data.item ? (
          <Meta className="text-pretty break-words">{data.item}</Meta>
        ) : (
          <Placeholder insert=" on ">Add what it was for</Placeholder>
        )}
        <Select
          value={category}
          onValueChange={(v) => {
            setPicked(v as ExpenseCategory);
            draft?.setCategory?.(v);
          }}
          disabled={!interactive}
        >
          <SelectTrigger
            size="sm"
            className="bg-secondary text-ink-2 h-7 w-fit gap-1 rounded-full border-none px-2.5 text-[13px] font-medium shadow-none"
            aria-label="Category"
          >
            <IconSwap icon={CATEGORY_ICON[category]} iconClassName="size-3.5" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EXPENSE_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
