"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatAmount } from "@/lib/parse/common";
import type { SplitData } from "@/lib/parse/split";
import { AnimatedNumber, Field, HeroNumber, Meta, useStage } from "./shared";
import type { CardProps } from "./types";

export function SplitCard({ data, interactive }: CardProps<SplitData>) {
  const [people, setPeople] = useState<number | null>(null);
  const [total, setTotal] = useState<string | null>(null);

  const [prev, setPrev] = useState(data);
  if (prev.total !== data.total || prev.people !== data.people) {
    setPrev(data);
    setPeople(null);
    setTotal(null);
  }

  const n = people ?? data.people ?? 2;
  const amount = total !== null ? Number(total.replace(/,/g, "")) || 0 : (data.total ?? 0);
  const each = n > 0 ? amount / n : 0;

  useStage({ people: n });

  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <Field index={0} className="flex min-w-0 flex-col gap-1">
        <HeroNumber>
          <AnimatedNumber value={each} format={(v) => formatAmount(v, data.currency)} />
        </HeroNumber>
        <Meta>each</Meta>
      </Field>
      <div className="flex items-center gap-3">
        <Field index={1} className="relative w-32">
          <span aria-hidden className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[15px]">
            {data.currency}
          </span>
          <Input
            inputMode="decimal"
            disabled={!interactive}
            aria-label="Total"
            placeholder="0"
            className={`h-9 rounded-full ${data.currency.length > 1 ? "ps-13" : "ps-7"} text-base tabular-nums sm:text-[15px]`}
            value={total ?? (data.total !== null ? String(data.total) : "")}
            onChange={(e) => setTotal(e.target.value)}
          />
        </Field>
        <Field index={2} className="bg-secondary flex items-center rounded-full p-0.5">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Fewer people"
            disabled={!interactive || n <= 1}
            onClick={() => setPeople(Math.max(1, n - 1))}
          >
            <Minus />
          </Button>
          <span className="min-w-8 text-center text-[15px] font-semibold tabular-nums" aria-label={`${n} people`} role="img">
            {n}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="More people"
            disabled={!interactive || n >= 99}
            onClick={() => setPeople(n + 1)}
          >
            <Plus />
          </Button>
        </Field>
      </div>
    </div>
  );
}
