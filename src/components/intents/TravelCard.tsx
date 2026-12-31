"use client";

import { CalendarRange } from "lucide-react";
import { useState } from "react";
import type { DateRange } from "react-day-picker";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TravelData } from "@/lib/parse/travel";
import { Chip, Field, Meta, Placeholder, useHero } from "./shared";
import type { CardProps } from "./types";

const short = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function TravelCard({ data, signals, interactive }: CardProps<TravelData>) {
  const [range, setRange] = useState<DateRange | undefined>(undefined);
  const from = range?.from ?? data.start ?? undefined;
  const to = range ? range.to : (data.end ?? undefined);

  useHero(data.destination ? { text: data.origin ? `${data.origin} → ${data.destination}` : data.destination } : { text: "No destination yet", muted: true });

  return (
    <div className="flex flex-col gap-3">
      {(!data.destination || signals.transport) && (
        <Field index={0} className="flex flex-col items-start gap-1">
          {!data.destination && <Placeholder insert=" to ">Add destination</Placeholder>}
          {signals.transport && <Meta className="capitalize">{signals.transport === "car" ? "Road trip" : signals.transport}</Meta>}
        </Field>
      )}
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
