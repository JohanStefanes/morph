"use client";

import type { CalcData } from "@/lib/parse/calc";
import { Field, Meta, useHero } from "./shared";
import type { CardProps } from "./types";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: Math.abs(n) < 1 ? 6 : 4 });

export function CalcCard({ data }: CardProps<CalcData>) {
  useHero(data.result === null ? { text: "=", size: "value", muted: true } : { value: data.result, format: fmt });

  return (
    <Field>
      <Meta className="tabular-nums break-all">{data.expression || "…"}</Meta>
    </Field>
  );
}
