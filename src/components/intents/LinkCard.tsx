"use client";

import type { LinkData } from "@/lib/parse/link";
import { Field, Meta, useHero } from "./shared";
import type { CardProps } from "./types";

export function LinkCard({ data }: CardProps<LinkData>) {
  useHero({ text: data.domain || "Paste a link", muted: !data.domain });

  return (
    <div className="flex flex-col gap-1">
      {data.url && (
        <Field index={0}>
          <Meta className="font-mono text-[12px] break-all">{data.url.replace(/^https?:\/\//, "")}</Meta>
        </Field>
      )}
      <Field index={1} className="text-ink-2 pt-1 text-[15px] leading-[22px]">
        {data.note || <span className="text-muted-foreground">No note</span>}
      </Field>
    </div>
  );
}
