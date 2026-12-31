"use client";

import { ArrowRight, CalendarRange } from "lucide-react";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TravelData } from "@/lib/parse/travel";
import { Chip, Field, Meta, Placeholder } from "./shared";
import type { CardProps } from "./types";

const short = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function TravelCard({ data, signals, interactive }: CardProps<TravelData>) {
  const [range, setRange] = useState<DateRange | undefined>(undefined);
  const from = range?.from ?? data.start ?? undefined;
  const to = range ? range.to : (data.end ?? undefined);

  return (
    <div className="flex flex-col gap-3">
      <Field index={0} className="flex items-center gap-3">
        <div className="flex min-w-0 flex-col">
          {data.destination ? (
            <h2 className="flex flex-wrap items-center gap-x-2 text-[28px] leading-8 font-semibold tracking-[-0.03em]">
              {data.origin && (
                <>
                  <span className="text-ink-2">{data.origin}</span>
                  <ArrowRight className="text-muted-foreground size-4" aria-hidden />
                </>
              )}
              {data.destination}
            </h2>
          ) : (
            <Placeholder insert=" to ">Add destination</Placeholder>
          )}
          {signals.transport && <Meta className="capitalize">{signals.transport === "car" ? "Road trip" : signals.transport}</Meta>}
        </div>
      </Field>
      <Field index={1}>
        <Popover>
          <PopoverTrigger asChild disabled={!interactive}>
            <button
              type="button"
              aria-label={from ? "Change dates" : "Add dates"}
              className="focus-visible:outline-ring rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {from ? (
                <Chip icon={CalendarRange}>
                  {short(from)}
                  {to && to.getTime() !== from.getTime() ? ` – ${short(to)}` : ""}
                </Chip>
              ) : (
                <Placeholder>Add dates</Placeholder>
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="range" selected={{ from, to }} onSelect={setRange} numberOfMonths={1} />
          </PopoverContent>
        </Popover>
      </Field>
    </div>
  );
}
