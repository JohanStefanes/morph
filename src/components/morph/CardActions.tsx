"use client";

import { CalendarPlus, Check, Copy, NotebookPen, UserPlus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { registry } from "@/components/intents/registry";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { calendarEventFor, contactFor, copyTextFor } from "@/lib/actions";
import { copyText, downloadText, fileName } from "@/lib/actions/download";
import { buildIcs } from "@/lib/actions/ics";
import { hasNativeCalendar, saveToCalendar } from "@/lib/actions/nativeCalendar";
import { buildVcf } from "@/lib/actions/vcf";
import type { CardIntent } from "@/lib/laya/types";
import { notify } from "@/lib/notify";
import type { ParsedMap } from "@/lib/parse";
import { sendToObsidian, useObsidian } from "@/lib/obsidianClient";
import type { SavedItem } from "@/lib/savedItems";
import { cn } from "@/lib/utils";

type Props<K extends CardIntent> = {
  intent: K;
  data: ParsedMap[K];
  summary: string;
  /** Stable per card, so re-importing a calendar file updates instead of duplicating. */
  uid: string;
  /** A saved card: also offers "Send to Obsidian" when it hasn't been sent yet. */
  item?: SavedItem;
  className?: string;
};

/** What a card can do outside Morph: Calendar / Contacts files, the clipboard, Obsidian. */
export function CardActions<K extends CardIntent>({ intent, data, summary, uid, item, className }: Props<K>) {
  const [copied, setCopied] = useState(false);
  const obsidian = useObsidian();
  const event = calendarEventFor(intent, data, `${uid}@morph`);
  const contact = contactFor(intent, data);

  const copy = async () => {
    const ok = await copyText(copyTextFor(intent, data, summary));
    if (!ok) return notify("Couldn't copy. The browser blocked the clipboard.");
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {event && (
        <Action
          label={intent === "reminder" ? "Add to Calendar with an alert" : "Add to Calendar"}
          onClick={() =>
            hasNativeCalendar()
              ? saveToCalendar(event).then(
                  (calendar) => notify(calendar, { lead: "Added to" }),
                  (e: Error) => notify(e.message, { lead: "Calendar" }),
                )
              : downloadText(fileName(event.title, "ics"), "text/calendar", buildIcs(event))
          }
        >
          <CalendarPlus />
        </Action>
      )}
      {contact && (
        <Action label="Add to Contacts" onClick={() => downloadText(fileName(contact.name, "vcf"), "text/vcard", buildVcf(contact))}>
          <UserPlus />
        </Action>
      )}
      <Action label={copied ? "Copied" : "Copy"} onClick={copy}>
        {copied ? <Check /> : <Copy />}
      </Action>
      {item && obsidian.enabled && !item.obsidianAt && (
        <Action
          label="Send to Obsidian"
          onClick={() =>
            sendToObsidian(item, registry[item.intent].label).then(
              (file) => notify(file, { lead: "Added to" }),
              (e: Error) => notify(e.message, { lead: "Obsidian" }),
            )
          }
        >
          <NotebookPen />
        </Action>
      )}
    </div>
  );
}

function Action({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          className="text-muted-foreground hover:text-foreground"
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
