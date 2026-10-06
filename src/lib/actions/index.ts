import type { CardIntent } from "@/lib/laya/types";
import type { ParsedMap } from "@/lib/parse";
import { formatAmount } from "@/lib/parse/common";
import { UNIT_LABELS } from "@/lib/parse/convert";
import { translationKey, translations } from "@/lib/parse/translate";
import type { IcsEvent } from "./ics";
import type { VCardContact } from "./vcf";

/** "Thu 24 Sep, 10:00" (24-hour, as in Switzerland); date only when there's no time. */
export function formatDateTime(d: Date, hasTime = true) {
  const date = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return hasTime ? `${date}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : date;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const BYDAY = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/**
 * The calendar entry a card stands for, or null when it has none (or lacks a date).
 * `uid` should be stable per saved card so re-importing updates instead of duplicating.
 */
export function calendarEventFor<K extends CardIntent>(intent: K, data: ParsedMap[K], uid: string, now = new Date()): IcsEvent | null {
  switch (intent) {
    case "event": {
      const d = data as ParsedMap["event"];
      if (!d.date) return null;
      const where = [d.location, d.link].filter(Boolean).join(" · ") || null;
      return {
        uid,
        title: d.title || "Event",
        start: d.hasTime ? d.date : startOfDay(d.date),
        allDay: !d.hasTime,
        location: where,
        description: d.people.length ? `With ${d.people.join(", ")}` : null,
        alarmMinutes: d.hasTime ? 15 : null,
      };
    }
    case "reminder": {
      const d = data as ParsedMap["reminder"];
      if (!d.when) return null;
      // An all-day alert would fire at midnight; a dated reminder without a time alerts at 09:00.
      const start = d.hasTime ? d.when : new Date(d.when.getFullYear(), d.when.getMonth(), d.when.getDate(), 9);
      return { uid, title: d.task || "Reminder", start, end: new Date(start.getTime() + 15 * 60_000), allDay: false, alarmMinutes: 0 };
    }
    case "travel": {
      const d = data as ParsedMap["travel"];
      if (!d.start) return null;
      const title = d.destination ? `Trip to ${d.destination}` : "Trip";
      return {
        uid,
        title,
        start: startOfDay(d.start),
        end: addDays(d.end ?? d.start, 1),
        allDay: true,
        location: d.destination,
        description: d.origin ? `From ${d.origin}` : null,
      };
    }
    case "countdown": {
      const d = data as ParsedMap["countdown"];
      if (!d.date) return null;
      return { uid, title: d.title || "Countdown", start: startOfDay(d.date), allDay: true };
    }
    case "habit": {
      const d = data as ParsedMap["habit"];
      if (!d.days.length || !d.title) return null;
      // Starts on the next matching day, repeats weekly on those days.
      const today = startOfDay(now);
      let first = today;
      for (let i = 0; i < 7; i++) {
        const day = addDays(today, i);
        if (d.days.includes(day.getDay())) {
          first = day;
          break;
        }
      }
      return {
        uid,
        title: d.title,
        start: first,
        allDay: true,
        rrule: `FREQ=WEEKLY;BYDAY=${d.days.map((i) => BYDAY[i]).join(",")}`,
      };
    }
    default:
      return null;
  }
}

export function contactFor<K extends CardIntent>(intent: K, data: ParsedMap[K]): VCardContact | null {
  if (intent !== "contact") return null;
  const d = data as ParsedMap["contact"];
  return d.name || d.phone || d.email ? { name: d.name || d.phone || d.email || "Contact", phone: d.phone, email: d.email } : null;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** What "Copy" puts on the clipboard: the useful value, not the card's decoration. */
export function copyTextFor<K extends CardIntent>(intent: K, data: ParsedMap[K], summary: string): string {
  switch (intent) {
    case "todo":
      return (data as ParsedMap["todo"]).items.map((x) => `- [ ] ${x}`).join("\n") || summary;
    case "color":
      return (data as ParsedMap["color"]).hex?.toUpperCase() ?? summary;
    case "convert": {
      const d = data as ParsedMap["convert"];
      if (d.value === null || d.result === null || !d.from || !d.to) return summary;
      return `${d.value} ${UNIT_LABELS[d.from] ?? d.from} = ${round(d.result)} ${UNIT_LABELS[d.to] ?? d.to}`;
    }
    case "calc": {
      const d = data as ParsedMap["calc"];
      return d.result !== null ? String(round(d.result)) : summary;
    }
    case "split": {
      const d = data as ParsedMap["split"];
      if (!d.total || !d.people) return summary;
      return `${formatAmount(d.total / d.people, d.currency)} each (${formatAmount(d.total, d.currency)} ÷ ${d.people})`;
    }
    case "link":
      return (data as ParsedMap["link"]).url ?? summary;
    case "translate": {
      const d = data as ParsedMap["translate"];
      return translations.get(translationKey(d.text, d.to))?.text ?? d.text ?? summary;
    }
    case "contact": {
      const d = data as ParsedMap["contact"];
      return [d.name, d.phone, d.email].filter(Boolean).join("\n") || summary;
    }
    case "poll": {
      const d = data as ParsedMap["poll"];
      return d.options.length ? [d.title, ...d.options.map((o) => `- ${o}`)].filter(Boolean).join("\n") : summary;
    }
    case "event": {
      const d = data as ParsedMap["event"];
      const bits = [d.title || "Event", d.date && formatDateTime(d.date, d.hasTime), d.location ?? d.link, d.people.length ? `with ${d.people.join(", ")}` : null];
      return bits.filter(Boolean).join(" · ");
    }
    case "reminder": {
      const d = data as ParsedMap["reminder"];
      return [d.task, d.when && formatDateTime(d.when, d.hasTime)].filter(Boolean).join(" · ") || summary;
    }
    case "note": {
      const d = data as ParsedMap["note"];
      return [d.title, d.body].filter(Boolean).join("\n\n") || summary;
    }
    default:
      return summary;
  }
}
