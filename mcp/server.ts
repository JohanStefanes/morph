#!/usr/bin/env bun
/**
 * Morph as an MCP server: lets Claude add, find, change, check off and delete cards in Morph.
 *
 * It talks to the Morph menu bar app (macos/) through the same local server the iPhone Shortcut
 * uses (`POST /api` on port 3939, with the Shortcut key), so the Mac app has to be running. Cards
 * land exactly as if they'd been typed: reminders and checklists go on to TickTick or Reminders.
 *
 *   claude mcp add morph -- bun run /path/to/morph/mcp/server.ts
 */
import { execFileSync } from "node:child_process";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { INTENT_KEYS } from "@/lib/laya/types";

const BASE = (process.env.MORPH_URL || `http://127.0.0.1:${process.env.MORPH_SHORTCUT_PORT || 3939}`).replace(/\/$/, "");

/** The Shortcut key: `MORPH_KEY`, or the one the Mac app made (kept in its defaults). */
function key(): string {
  if (process.env.MORPH_KEY) return process.env.MORPH_KEY;
  try {
    return execFileSync("defaults", ["read", "ch.johanstefanes.morph", "ShortcutKey"], { encoding: "utf8" }).trim();
  } catch {
    throw new Error("No key: open the Morph Mac app once (it makes one), or set MORPH_KEY.");
  }
}

async function call(action: string, args: Record<string, unknown> = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key()}` },
      body: JSON.stringify({ action, args }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new Error(`Morph isn't reachable at ${BASE}. Is the Morph Mac app running?`);
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; result?: unknown; message?: string } | null;
  if (!res.ok || !body?.ok) {
    if (res.status === 404) throw new Error("This Morph Mac app is too old for the MCP server. Rebuild it with macos/build.sh.");
    throw new Error((body?.message || `Morph answered ${res.status}`).replace(/^Error: /, ""));
  }
  return body.result;
}

/** Tool results as JSON text, and errors as tool errors the model can read and act on. */
function tool<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      return { content: [{ type: "text" as const, text: JSON.stringify(await fn(args), null, 2) }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] };
    }
  };
}

const CARD_TYPES = INTENT_KEYS.filter((k) => k !== "none");
const ids = z.array(z.number().int()).min(1).describe("Card ids, from morph_list");
const now = () => new Date().toString();

const server = new McpServer(
  { name: "morph", version: "0.1.0" },
  {
    instructions: `Morph is the user's capture box: one line of text becomes a card (event, reminder, checklist, expense, note, …).
Write text the way the user would type it, in English or German, e.g. "dentist friday 10am", "remind me tomorrow at 9 to call the bank", "buy milk, eggs and bread", "spent 24 on pizza", "Migros 64.50". Morph reads dates, times and amounts itself (CHF by default), so don't reformat them.
Reminders and checklists go on to TickTick or Apple Reminders; events go to Outlook only when the user adds them there. Use morph_preview when unsure which card some text becomes, and morph_list to find card ids before changing them. Dates in results are the user's local time.`,
  },
);

server.registerTool(
  "morph_add",
  {
    title: "Add to Morph",
    description:
      "Save one line of text as a Morph card, exactly as if the user typed it. Morph picks the card type and reads the date, time and amount. Reminders and checklists also go to TickTick or Apple Reminders. Add one thing per call. Returns the card type, its summary and where it went.",
    inputSchema: { text: z.string().min(1).max(2000).describe('What to add, as the user would type it, e.g. "remind me friday at 5pm to call the bank"') },
  },
  tool(({ text }: { text: string }) => call("add", { text })),
);

server.registerTool(
  "morph_preview",
  {
    title: "Preview a Morph card",
    description: "Show which card Morph would make of some text (type, summary, date) without saving anything.",
    inputSchema: { text: z.string().min(1).max(2000) },
    annotations: { readOnlyHint: true },
  },
  tool(({ text }: { text: string }) => call("preview", { text })),
);

server.registerTool(
  "morph_list",
  {
    title: "List Morph cards",
    description:
      "List saved Morph cards with their ids. Open cards only unless includeDone. Without a date range: newest first. With from/to: only cards that happen in that range (events, reminders, trips …), soonest first.",
    inputSchema: {
      type: z.enum(CARD_TYPES as [string, ...string[]]).optional().describe("Only this card type, e.g. event, reminder, todo (checklist), expense, note"),
      query: z.string().optional().describe("Text to search for (case-insensitive)"),
      from: z.string().optional().describe('Start of a date range, e.g. "2026-10-05" or "2026-10-05T14:00"'),
      to: z.string().optional().describe('End of a date range; a bare date like "2026-10-11" includes that whole day'),
      includeDone: z.boolean().optional().describe("Include cards already checked off"),
      limit: z.number().int().min(1).max(500).optional().describe("At most this many (default 100)"),
    },
    annotations: { readOnlyHint: true },
  },
  tool(async (args: Record<string, unknown>) => ({ now: now(), items: await call("list", args) })),
);

server.registerTool(
  "morph_update",
  {
    title: "Change a Morph card",
    description:
      "Replace a card's text and let Morph read it again, like editing it in Morph: the card keeps its id, and its TickTick/Reminders tasks and Outlook event are updated. Give the full new text, not just the change (morph_list shows the current text).",
    inputSchema: { id: z.number().int(), text: z.string().min(1).max(2000).describe("The card's complete new text") },
    annotations: { idempotentHint: true },
  },
  tool(({ id, text }: { id: number; text: string }) => call("update", { id, text })),
);

server.registerTool(
  "morph_done",
  {
    title: "Check off Morph cards",
    description: "Mark cards done in Morph, and their tasks in TickTick or Apple Reminders. A checklist is checked off as a whole.",
    inputSchema: { ids },
    annotations: { idempotentHint: true },
  },
  tool(({ ids }: { ids: number[] }) => call("done", { ids })),
);

server.registerTool(
  "morph_delete",
  {
    title: "Delete Morph cards",
    description:
      "Delete cards from Morph, together with their tasks in TickTick or Apple Reminders and their Outlook event. Morph shows an Undo for a few seconds. Use morph_done instead for things that were finished.",
    inputSchema: { ids },
    annotations: { destructiveHint: true },
  },
  tool(({ ids }: { ids: number[] }) => call("delete", { ids })),
);

server.registerTool(
  "morph_expenses",
  {
    title: "Morph expense summary",
    description: "Saved expenses added up per month (newest first): totals per currency and per category.",
    annotations: { readOnlyHint: true },
  },
  tool(() => call("expenses")),
);

await server.connect(new StdioServerTransport());
