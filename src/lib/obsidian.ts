import { copyTextFor, formatDateTime } from "@/lib/actions";
import type { CardIntent } from "@/lib/laya/types";
import type { ParsedMap } from "@/lib/parse";
import { formatAmount } from "@/lib/parse/common";

/**
 * One append to a note in the vault, relative to the Morph folder (e.g. "Daily/2026-09-23.md").
 * `header` is written only when the file doesn't exist yet.
 */
export type ObsidianEntry = { file: string; header: string; content: string };

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** Table cells can't contain pipes or newlines. */
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
/** File names can't contain these on macOS / Obsidian. */
const safeName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

function dailyNote(savedAt: Date, content: string): ObsidianEntry {
  const title = savedAt.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return { file: `Daily/${isoDay(savedAt)}.md`, header: `# ${title}\n\n`, content };
}

/**
 * Where a saved card goes in the vault and what it looks like there.
 * Expenses → a monthly table; contacts → one note each; everything else → the day's note.
 */
export function obsidianEntryFor<K extends CardIntent>(
  intent: K,
  data: ParsedMap[K],
  meta: { summary: string; label: string; text: string; savedAt: Date; category?: string | null },
): ObsidianEntry {
  const { savedAt, summary, label } = meta;
  const time = clock(savedAt);

  switch (intent) {
    case "expense": {
      const d = data as ParsedMap["expense"];
      const month = savedAt.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      return {
        file: `Finance/${savedAt.getFullYear()}-${pad(savedAt.getMonth() + 1)}.md`,
        header: `# Expenses ${month}\n\n| Date | Item | Category | Amount |\n| --- | --- | --- | ---: |\n`,
        content: `| ${isoDay(savedAt)} | ${cell(d.item || "–")} | ${cell(meta.category ?? "other")} | ${d.amount !== null ? formatAmount(d.amount, d.currency) : "–"} |\n`,
      };
    }
    case "contact": {
      const d = data as ParsedMap["contact"];
      const name = d.name || d.phone || d.email || "Contact";
      const props = [d.phone && `phone: "${d.phone}"`, d.email && `email: ${d.email}`].filter(Boolean).join("\n");
      return {
        file: `Contacts/${safeName(name)}.md`,
        header: `---\ntags: [contact]\n${props ? `${props}\n` : ""}---\n# ${name}\n\n`,
        content: [d.phone && `- Phone: ${d.phone}`, d.email && `- Email: ${d.email}`, `- Saved ${isoDay(savedAt)} with Morph`].filter(Boolean).join("\n") + "\n",
      };
    }
    case "todo": {
      const d = data as ParsedMap["todo"];
      const heading = d.verb && /buy|get|kaufen|einkaufen|besorgen/i.test(d.verb) ? "Shopping" : "To do";
      return dailyNote(savedAt, `**${heading}** · ${time}\n${d.items.map((x) => `- [ ] ${x}`).join("\n")}\n\n`);
    }
    case "reminder": {
      const d = data as ParsedMap["reminder"];
      // Obsidian Tasks format: the 📅 due date makes it show up in task queries.
      const due = d.when ? ` ${d.hasTime ? `(${clock(d.when)}) ` : ""}📅 ${isoDay(d.when)}` : "";
      return dailyNote(savedAt, `- [ ] ${d.task || summary}${due}\n\n`);
    }
    case "event": {
      const d = data as ParsedMap["event"];
      const bits = [d.date && formatDateTime(d.date, d.hasTime), d.location ?? d.link, d.people.length ? `with ${d.people.join(", ")}` : null];
      return dailyNote(savedAt, `- ${time} · **${d.title || "Event"}** · ${bits.filter(Boolean).join(" · ")}\n\n`);
    }
    case "note": {
      const d = data as ParsedMap["note"];
      return dailyNote(savedAt, `${time} · ${[d.title, d.body].filter(Boolean).join("\n\n") || meta.text}\n\n`);
    }
    default: {
      const value = copyTextFor(intent, data, summary);
      return dailyNote(savedAt, value.includes("\n") ? `**${label}** · ${time}\n${value}\n\n` : `- ${time} · **${label}** · ${value}\n\n`);
    }
  }
}
