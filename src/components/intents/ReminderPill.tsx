"use client";

import { Clock } from "lucide-react";
import type { ReminderData } from "@/lib/parse/reminder";
import { Chip, Field, formatWhen, useHero } from "./shared";
import type { CardProps } from "./types";

export function ReminderPill({ data }: CardProps<ReminderData>) {
  const when = data.when ? formatWhen(data.when, data.hasTime) : null;
  useHero({ text: data.task || "No task yet", muted: !data.task });

  return (
    <Field>
      {when ? (
        <Chip icon={Clock} className="shrink-0">
          {when.time ? `${when.day}, ${when.time}` : when.day}
        </Chip>
      ) : (
        <Chip icon={Clock} className="shrink-0 text-muted-foreground">
          Anytime
        </Chip>
      )}
    </Field>
  );
}
