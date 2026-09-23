/**
 * Minimal iCalendar (RFC 5545) writer for one event. Opening the .ics file adds it to
 * Apple Calendar (or Outlook / Google Calendar) after a confirmation; no account or API.
 */
export type IcsEvent = {
  uid: string;
  title: string;
  start: Date;
  /** Exclusive end. Defaults to 1 hour after start, or the next day for all-day events. */
  end?: Date | null;
  allDay: boolean;
  location?: string | null;
  description?: string | null;
  url?: string | null;
  /** Minutes before start for an alert; 0 alerts at the start time. */
  alarmMinutes?: number | null;
  /** Recurrence, e.g. "FREQ=WEEKLY;BYDAY=MO,WE,FR". */
  rrule?: string | null;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** UTC timestamp, e.g. 20260924T080000Z: an exact instant, whatever the viewer's time zone. */
function utc(d: Date) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Local calendar date, e.g. 20260924, for all-day events. */
function day(d: Date) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/** Escape TEXT values: backslash, semicolon, comma and newlines. */
export function escapeText(s: string) {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold lines longer than 75 octets (continuation lines start with a space). */
export function fold(line: string) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join("\r\n ");
}

export function buildIcs(ev: IcsEvent, now: Date = new Date()): string {
  const end = ev.end ?? (ev.allDay ? new Date(ev.start.getFullYear(), ev.start.getMonth(), ev.start.getDate() + 1) : new Date(ev.start.getTime() + 3_600_000));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Morph//Morph//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${ev.uid}`,
    `DTSTAMP:${utc(now)}`,
    ev.allDay ? `DTSTART;VALUE=DATE:${day(ev.start)}` : `DTSTART:${utc(ev.start)}`,
    ev.allDay ? `DTEND;VALUE=DATE:${day(end)}` : `DTEND:${utc(end)}`,
    `SUMMARY:${escapeText(ev.title)}`,
  ];
  if (ev.location) lines.push(`LOCATION:${escapeText(ev.location)}`);
  if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`);
  if (ev.url) lines.push(`URL:${ev.url}`);
  if (ev.rrule) lines.push(`RRULE:${ev.rrule}`);
  if (ev.alarmMinutes !== null && ev.alarmMinutes !== undefined) {
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(ev.title)}`, `TRIGGER:-PT${Math.max(0, Math.round(ev.alarmMinutes))}M`, "END:VALARM");
  }
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
