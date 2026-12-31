"use client";

import { CalendarDays } from "lucide-react";
import type { CountdownData } from "@/lib/parse/countdown";
import { Chip, Field, Meta, Missing, useHero } from "./shared";
import type { CardProps } from "./types";

const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const long = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

export function CountdownCard({ data }: CardProps<CountdownData>) {
  useHero(
    data.days === null || !data.date ? { text: "—", size: "value", muted: true } : data.days === 0 ? { text: "Today", size: "value" } : { value: Math.abs(data.days), format: whole },
  );

  if (data.days === null || !data.date) {
    return (
      <Field index={0}>
        <Missing>Type a date or a holiday, like “days until christmas”</Missing>
      </Field>
    );
  }
  const past = data.days < 0;
  const n = Math.abs(data.days);
  const weeks = Math.floor(n / 7);

  return (
    <div className="flex flex-col gap-3">
      {data.days !== 0 && (
        <Field index={0} className="text-[17px] leading-6 font-[550] text-ink-2">
          {n === 1 ? "day" : "days"} {past ? "since" : "until"} {data.title || "then"}
        </Field>
      )}
      <Field index={1} className="flex flex-wrap items-center gap-2">
        <Chip icon={CalendarDays}>{long(data.date)}</Chip>
        {weeks >= 2 && (
          <Meta>
            {weeks} weeks{n % 7 ? `, ${n % 7} ${n % 7 === 1 ? "day" : "days"}` : ""}
          </Meta>
        )}
      </Field>
    </div>
  );
}
