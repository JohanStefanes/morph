import { collapse, titleCase } from "./common";

export type ContactData = { name: string; phone: string | null; email: string | null; initials: string };

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const SWISS_PHONE_RE = /(?:\+41|0041|0)[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?!\d)/;
const PHONE_RE = /(?:\+?\d{1,3}[\s-]?)?\(?\d{3,5}\)?[\s-]?\d{3,5}[\s-]?\d{0,5}/;

export function formatPhone(raw: string) {
  const digits = raw.replace(/\D/g, "");
  // Swiss: 079 123 45 67 and +41 79 123 45 67 (also 0041 …)
  const ch = (rest: string) => `${rest.slice(0, 2)} ${rest.slice(2, 5)} ${rest.slice(5, 7)} ${rest.slice(7)}`;
  if (digits.length === 10 && digits.startsWith("0")) return `0${ch(digits.slice(1))}`;
  if (digits.length === 11 && digits.startsWith("41")) return `+41 ${ch(digits.slice(2))}`;
  if (digits.length === 13 && digits.startsWith("0041")) return `+41 ${ch(digits.slice(4))}`;
  return raw.trim();
}

export function parseContact(text: string): ContactData {
  let rest = collapse(text);
  const em = rest.match(EMAIL_RE);
  const email = em ? em[0].toLowerCase() : null;
  if (em) rest = rest.replace(em[0], " ");

  let phone: string | null = null;
  const pm = rest.match(SWISS_PHONE_RE) ?? rest.match(PHONE_RE);
  if (pm && pm[0].replace(/\D/g, "").length >= 7) {
    phone = formatPhone(pm[0]);
    rest = rest.replace(pm[0], " ");
  }

  const name = titleCase(
    rest
      .replace(/(?<![\p{L}])(?:save|add|contact|number|phone|email|mail|is|his|her|their|new|speichern|kontakt|nummer|telefon|handy|natel|neuer?|von|:)(?![\p{L}])/giu, " ")
      .replace(/[^\p{L}\s'.-]/giu, " ")
      .trim(),
  );
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
  return { name, phone, email, initials };
}

export function completeContact(d: ContactData) {
  return (d.name ? 0.4 : 0) + (d.phone || d.email ? 0.4 : 0) + (d.phone && d.email ? 0.2 : 0);
}
