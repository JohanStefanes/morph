"use client";

import type { LinkData } from "@/lib/parse/link";
import { Field, Meta, Missing } from "./shared";
import type { CardProps } from "./types";

export function LinkCard({ data }: CardProps<LinkData>) {
  return (
    <div className="flex items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Field index={1}>
          {data.domain ? (
            <h2 className="text-[28px] leading-8 font-semibold tracking-[-0.03em] break-all">{data.domain}</h2>
          ) : (
            <Missing>Paste a link</Missing>
          )}
        </Field>
        {data.url && (
          <Field index={2}>
            <Meta className="font-mono text-[12px] break-all">{data.url.replace(/^https?:\/\//, "")}</Meta>
          </Field>
        )}
        <Field index={3} className="text-ink-2 pt-1 text-[15px] leading-[22px]">
          {data.note || <span className="text-muted-foreground">No note</span>}
        </Field>
      </div>
    </div>
  );
}
