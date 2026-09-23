import { escapeText, fold } from "./ics";

export type VCardContact = { name: string; phone?: string | null; email?: string | null; note?: string | null };

/** vCard 3.0, the version Apple Contacts imports most reliably. */
export function buildVcf(c: VCardContact): string {
  const parts = c.name.trim().split(/\s+/);
  const family = parts.length > 1 ? parts[parts.length - 1] : "";
  const given = parts.length > 1 ? parts.slice(0, -1).join(" ") : (parts[0] ?? "");
  const lines = ["BEGIN:VCARD", "VERSION:3.0", `N:${escapeText(family)};${escapeText(given)};;;`, `FN:${escapeText(c.name.trim() || "Contact")}`];
  if (c.phone) lines.push(`TEL;TYPE=CELL:${c.phone.replace(/[^\d+]/g, "")}`);
  if (c.email) lines.push(`EMAIL;TYPE=INTERNET:${c.email}`);
  if (c.note) lines.push(`NOTE:${escapeText(c.note)}`);
  lines.push("END:VCARD");
  return lines.map(fold).join("\r\n") + "\r\n";
}
