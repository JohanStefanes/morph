"use client";

import type { NoteData } from "@/lib/parse/note";
import { Chip, Field, useHero } from "./shared";
import type { CardProps } from "./types";

export function NoteCard({ data, signals }: CardProps<NoteData>) {
  useHero({ text: data.title, size: "note" });

  return (
    <div className="flex flex-col items-start gap-2">
      {signals.isQuestion && !data.title.endsWith("?") && (
        <Field index={0}>
          <Chip>Question</Chip>
        </Field>
      )}
      {data.body && (
        <Field index={1}>
          <p className="text-[15px] leading-[22px] text-pretty text-ink-2">{data.body}</p>
        </Field>
      )}
    </div>
  );
}
