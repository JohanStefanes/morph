"use client";

import { useEffect, useState } from "react";
import { dayShift, formatIn, type TimezoneData } from "@/lib/parse/timezone";
import { Chip, Field, Meta, Missing, useHero, useStage } from "./shared";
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

  const at = data.isNow ? now : data.instant;
  useHero(data.to && at ? { text: formatIn(data.to.tz, at), size: "value" } : { text: "—", size: "value", muted: true });

  if (!data.to || !data.instant || !at) {
    return (
      <Field index={0}>
        <Missing>Add a place or zone, like “3pm pst in ist” or “time in tokyo”</Missing>
      </Field>
    );
  }
  const shift = dayShift(data.from.tz, data.to.tz, at);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Field index={0}>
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
