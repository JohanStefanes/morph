"use client";

import { ArrowLeftRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type ConvertData, convertValue, UNIT_LABELS, unitOptions } from "@/lib/parse/convert";
import { AnimatedNumber, Field, HeroNumber, Meta, Missing } from "./shared";
import type { CardProps } from "./types";

const fmt = (n: number) => {
  const abs = Math.abs(n);
  const digits = abs >= 1000 ? 0 : abs >= 100 ? 1 : abs >= 1 ? 2 : 4;
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
};

export function ConvertCard({ data, interactive }: CardProps<ConvertData>) {
  const [units, setUnits] = useState<{ from: string; to: string } | null>(null);
  const key = `${data.value}|${data.from}|${data.to}`;
  const [prev, setPrev] = useState(key);
  if (prev !== key) {
    setPrev(key);
    setUnits(null);
  }

  if (data.value === null || !data.from) {
    return (
      <Field index={0} className="flex items-center gap-2">
        <Missing>Type a value with a unit, like 5 miles in km</Missing>
      </Field>
    );
  }

  const from = units?.from ?? data.from;
  const to = units?.to ?? data.to ?? data.from;
  const result = convertValue(data.value, from, to);
  const options = unitOptions(from);

  const unitSelect = (value: string, onChange: (v: string) => void, label: string) => (
    <Select value={value} onValueChange={onChange} disabled={!interactive}>
      <SelectTrigger
        size="sm"
        aria-label={label}
        className="bg-secondary text-ink-2 h-7 w-fit gap-1 rounded-full border-none px-2.5 text-[13px] font-medium shadow-none"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((u) => (
          <SelectItem key={u} value={u}>
            {UNIT_LABELS[u] ?? u}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="flex flex-col gap-3">
      <Field index={0} className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <HeroNumber>{result === null ? "—" : <AnimatedNumber value={result} format={fmt} />}</HeroNumber>
        {unitSelect(to, (v) => setUnits({ from, to: v }), "To unit")}
      </Field>
      <Field index={1} className="flex items-center gap-2">
        <Meta className="tabular-nums">{fmt(data.value)}</Meta>
        {unitSelect(from, (v) => setUnits({ from: v, to }), "From unit")}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Swap units"
          disabled={!interactive}
          onClick={() => setUnits({ from: to, to: from })}
        >
          <ArrowLeftRight />
        </Button>
      </Field>
      <Meta className="sr-only">
        {data.value} {from} is {result} {to}
      </Meta>
    </div>
  );
}
