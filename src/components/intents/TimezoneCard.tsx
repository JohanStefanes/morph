"use client";

import { useEffect, useState } from "react";
import { dayShift, formatIn, type TimezoneData } from "@/lib/parse/timezone";
import { Chip, Field, HeroNumber, Meta, Missing, useStage } from "./shared";
import type { CardProps } from "./types";

export function TimezoneCard({ data }: CardProps<TimezoneData>) {
  // "What time is it in Tokyo" keeps ticking; a specific time stays put.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!data.isNow) return;
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, [data.isNow]);

  useStage(data.isNow ? { at: now } : {});

  if (!data.to || !data.instant) {
    return (
      <Field index={0}>
        <Missing>Add a place or zone, like “3pm pst in ist” or “time in tokyo”</Missing>
      </Field>
    );
  }
  const at = data.isNow ? now : data.instant;
  const shift = dayShift(data.from.tz, data.to.tz, at);

  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <Field index={0} className="flex flex-col gap-1">
        <HeroNumber>{formatIn(data.to.tz, at)}</HeroNumber>
        <Meta>
          {shift !== 0 && (shift > 0 ? "next day, " : "previous day, ")}in {data.to.label}
        </Meta>
      </Field>
      <Field index={1}>
        <Chip>
          <span className="tabular-nums">{formatIn(data.from.tz, at)}</span> {data.from.label}
        </Chip>
      </Field>
    </div>
  );
}
