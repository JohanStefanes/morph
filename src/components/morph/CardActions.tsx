"use client";

import { CalendarCheck, CalendarPlus, Check, CircleCheck, Copy, NotebookPen, UserPlus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { registry } from "@/components/intents/registry";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { calendarEventFor, contactFor, copyTextFor } from "@/lib/actions";
import { copyText, downloadText, fileName } from "@/lib/actions/download";
import { buildIcs } from "@/lib/actions/ics";
import { markDone } from "@/lib/actions/markDone";
import { hasNativeCalendar, saveToCalendar, tasksAppFor } from "@/lib/actions/nativeCalendar";
import { buildVcf } from "@/lib/actions/vcf";
import type { CardIntent } from "@/lib/laya/types";
import { notify } from "@/lib/notify";
import type { ParsedMap } from "@/lib/parse";
import { sendToObsidian, useObsidian } from "@/lib/obsidianClient";
import { type SavedItem, savedItems } from "@/lib/savedItems";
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

  // Any saved card can be checked off; in the Mac app that checks it off in TickTick or Reminders too.
  const canComplete = item && !item.doneAt;
  const doneIn = item && tasksAppFor(item);

  // In the Mac app this writes to the Outlook calendar (and remembers it on a saved card, so
  // edits update it); in a browser it downloads an .ics file.
  const native = hasNativeCalendar();
  const withAlert = intent === "reminder" ? " with an alert" : "";
  const calendarLabel = !native ? `Add to Calendar${withAlert}` : item?.calendarAt ? "In Outlook (click to update)" : `Add to Outlook${withAlert}`;
  const addToCalendar = () => {
    if (!event) return;
    if (!native) return downloadText(fileName(event.title, "ics"), "text/calendar", buildIcs(event));
    saveToCalendar(event).then(
      (calendar) => {
        const now = Date.now();
        // The card may not be saved yet (the composer); its uid matches the item it becomes.
        savedItems.update((list) => list.map((x) => (`${x.id}` === uid ? { ...x, calendarAt: now } : x)));
        notify(calendar ?? "Calendar", { lead: "Added to" });
      },
      (e: Error) => notify(e.message, { lead: "Calendar" }),
    );
  };

  const copy = async () => {
    const ok = await copyText(copyTextFor(intent, data, summary));
    if (!ok) return notify("Couldn't copy. The browser blocked the clipboard.");
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {event && (
        <Action label={calendarLabel} onClick={addToCalendar}>
          {item?.calendarAt ? <CalendarCheck /> : <CalendarPlus />}
        </Action>
      )}
      {contact && (
        <Action label="Add to Contacts" onClick={() => downloadText(fileName(contact.name, "vcf"), "text/vcard", buildVcf(contact))}>
          <UserPlus />
        </Action>
      )}
      {canComplete && (
        <Action label={doneIn ? `Mark done (also in ${doneIn})` : "Mark done"} onClick={() => void markDone([item])}>
          <CircleCheck />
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
