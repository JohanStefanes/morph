"use client";

import { Mail, Phone } from "lucide-react";
import type { ContactData } from "@/lib/parse/contact";
import { Field, useHero } from "./shared";
import type { CardProps } from "./types";

export function ContactCard({ data }: CardProps<ContactData>) {
  useHero({ text: data.name || "No name yet", muted: !data.name });

  return (
    <Field className="divide-border/70 flex flex-col divide-y">
      <Row icon={Phone} value={data.phone} placeholder="No phone yet" />
      <Row icon={Mail} value={data.email} placeholder="No email yet" mono />
    </Field>
  );
}

function Row({ icon: Icon, value, placeholder, mono }: { icon: typeof Phone; value: string | null; placeholder: string; mono?: boolean }) {
  return (
    <div className="flex min-h-9 items-center gap-2.5 py-1.5 text-[15px]">
      <Icon className="text-muted-foreground size-4" aria-hidden />
      {value ? (
        <span className={mono ? "min-w-0 break-all" : "tabular-nums"}>{value}</span>
      ) : (
        <span className="text-muted-foreground">{placeholder}</span>
      )}
    </div>
  );
}
