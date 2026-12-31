# Morph

**An input that becomes what you mean.** One text box that turns into the right card as you type: an event, a checklist, a timer, a color, a bill split, a poll, a converter and more. English and German, CHF by default, and it runs fully on this Mac.

```
dinner with lena friday 8pm on zoom    →  Event card · Friday · 20:00 · Lena · Video call
morgen um 10 Zahnarzt                  →  Event card · Tomorrow · 10:00
Milch, Eier, Brot und Kaffee kaufen    →  Shopping checklist
120 Franken durch 4 teilen             →  CHF 30 each
remind me at 5pm to call the bank      →  Reminder that alerts at 17:00
```

Cards do something once saved: events, reminders and trips go to **Apple Calendar** (.ics), reminders and checklists go to **Apple Reminders** or **TickTick** and your iPhone (in the Mac app), contacts to **Contacts** (.vcf), reminders and timers **alert** when due, every card has **Copy**, and saved cards can land in your **Obsidian** vault.

Morph is a fork of [Shapeshift](https://github.com/anishfn/shapeshift) (MIT) that swaps TypeSafe AI's hosted Jev model for **[Laya](https://huggingface.co/convaiinnovations/laya)** running locally through [`laya-mcp`](https://github.com/JohanStefanes/laya-mcp).

## Who decides what

| Part | Decided by | Why |
| --- | --- | --- |
| Which card, how complete | Keyword rules (`src/lib/laya/mock.ts`) | On unseen phrasing the rules pick the right card ~88% of the time, Laya ~35% ([eval/](eval/README.md)) |
| Signals: call type, transport, trip type, expense category, tone, color mood, timer kind, is-question, recurring, options, shopping list, urgency | Laya, unless a keyword matched something specific | Laya got 20 of 26 signal checks right, and fills in where no keyword fires (e.g. `paid netflix 15` → bills) |
| Dates, amounts, units, math | Deterministic parsers (`src/lib/parse/`) | Models never extract values |

The card shows as you type, straight from the keyword rules in the browser. Laya is then asked only about signals that card shows and no keyword settled (at most 2 of the 12), and its answers fill in when they arrive. 10 of the 19 card types never need it (the readout then says just `keywords`). If Laya isn't running, Morph falls back to the keyword rules alone.

## Quick start

Requires [Bun](https://bun.sh) 1.2+ and [`laya-mcp`](https://github.com/JohanStefanes/laya-mcp) next to this folder, with its model downloaded.

```bash
bun install
bun run start:all      # Laya + Morph together; Ctrl-C stops both
```

Or run them separately: `uv run laya-run serve` in `../laya-mcp`, then `bun dev` here. For a Spotlight-style window on <kbd>⌥ Space</kbd> that starts both for you, build the menu bar app in [`macos/`](macos/README.md). It also takes text from your iPhone through a Shortcut ([setup](macos/README.md#iphone-shortcut)).

Open http://localhost:3000 and start typing. Press <kbd>/</kbd> to see every card type. The readout in the bottom-right (in windows at least 960px wide) shows `keywords+laya-multilingual` when Laya is answering and `laya-offline` when it isn't.

| Variable | Default | What it does |
| --- | --- | --- |
| `LAYA_URL` | `http://127.0.0.1:8766` | Where `laya-run serve` listens. `off` uses the keyword rules only. |
| `NEXT_PUBLIC_USE_MOCK` | `false` | `true` forces offline in the browser too. |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Used for Open Graph metadata. |
| `OBSIDIAN_VAULT` | _(empty)_ | Path to an Obsidian vault. Saved cards are appended to notes in its `Morph/` folder. |
| `OBSIDIAN_FOLDER` | `Morph` | The folder inside the vault that Morph writes to (it never writes anywhere else). |
| `OBSIDIAN_AUTOSAVE` | `true` | `false` sends a card only when you click its Obsidian button. |

Put these in `.env.local` (git-ignored).

## Card types

| Card | Try |
| --- | --- |
| Event | `lunch with lena and tom tomorrow`, `Termin beim Coiffeur am Freitag um 14 Uhr` |
| Reminder | `remind me to pay rent tomorrow urgent`, `erinnere mich morgen um 9 die Miete zu zahlen` |
| Checklist | `buy milk, eggs, bread and coffee` |
| Timer | `25 min focus` |
| Habit | `gym 3x a week` |
| Color | `#ff6b35`, `tiffany blue`, `minecraft diamond` |
| Split | `split 120 between 4`, `Pizza 64 Franken zu viert teilen` |
| Expense | `spent 24 on pizza`, `Migros 64.50` |
| Convert | `5 miles in km`, `72f to c` |
| Calculate | `18% of 3450` |
| Trip | `train to geneva next weekend`, `Flug nach Lissabon nächstes Wochenende` |
| Poll | `pizza or burgers for friday?` |
| Contact | `lena 079 123 45 67 lena@mail.ch` |
| Bookmark | `https://vercel.com/blog check later` |
| Countdown | `days until christmas` |
| Time zone | `3pm zurich in tokyo`, `wie spät ist es in Sydney` |
| Random | `roll 2d6`, `flip a coin`, `pick one: tacos, sushi or pizza` |
| Goal | `read 12 books this year, 4 done` |
| Note | anything else |

## What cards do

| Action | Cards | How |
| --- | --- | --- |
| Add to Calendar | Event, Reminder (with an alert), Trip, Countdown, Habit (repeats weekly) | Downloads an `.ics` file that Apple Calendar opens. In the Mac app it's **Add to Outlook**: straight into the Outlook calendar, and kept up to date when you edit the card. |
| Reminders (Mac app) | Reminder, Checklist (one reminder per item) | Saved straight into Apple Reminders, which syncs to your iPhone through iCloud. See [macos/](macos/README.md#settings) for which lists. |
| TickTick (Mac app) | Reminder, Checklist (one task per item) | Once connected, saved into TickTick instead of Reminders, through TickTick's API. Your open TickTick tasks also show up in Morph and stay in step both ways. See [macos/](macos/README.md#ticktick). |
| Add to Contacts | Contact | Downloads a `.vcf` file that Contacts opens |
| Alert when due | Reminder (at its time, 09:00 if only a date), Timer (when it runs out) | Toast in the page, plus a system notification when the tab is in the background. In the menu bar app, a native macOS notification, even with the panel hidden. Only while Morph runs; alerts that came due while it was closed show when you reopen it. |
| Copy | Every card | Checklist as Markdown, colour as hex, the result, the link … |
| Obsidian | Every saved card, with `OBSIDIAN_VAULT` set | Expenses → `Morph/Finance/2026-09.md` (a table), contacts → `Morph/Contacts/<name>.md`, everything else → `Morph/Daily/2026-09-23.md` (reminders as Tasks-plugin checkboxes with a 📅 due date) |

The actions sit in the card's footer and appear on a saved row when you hover it. Saved cards live in your browser (`localStorage`) until you delete them; click one to edit it. The saved list has search, an **expense summary** (per month and category), and **export/import** as JSON.

### Keyboard

| Key | Action |
| --- | --- |
| <kbd>Enter</kbd> | Save the card |
| <kbd>Esc</kbd> | Clear (or cancel an edit); in the menu bar app, Esc on an empty box closes the window |
| <kbd>Tab</kbd> | Keep a faint preview |
| <kbd>←</kbd> <kbd>→</kbd> | Choose between "Did you mean" chips |
| <kbd>/</kbd> | Open every card type |

URL flags: `?debug=1` shows every probability (and asks Laya all 12 questions); `?demo=1&loop=1` plays a scripted demo.

## Claude (MCP)

Claude can use Morph too: add cards, find them, change them, check them off and delete them. The MCP server in [`mcp/`](mcp/server.ts) talks to the menu bar app (through the same local server as the iPhone Shortcut, with its key), so the Mac app has to be running.

```bash
claude mcp add --scope user morph -- bun run /path/to/morph/mcp/server.ts
```

For Claude Desktop, add the same command to `claude_desktop_config.json` (`"command": "bun", "args": ["run", "/path/to/morph/mcp/server.ts"]`).

| Tool | Does |
| --- | --- |
| `morph_add` | Saves a line of text as the card Morph picks, as if you typed it (on to TickTick or Reminders) |
| `morph_preview` | Shows which card some text would become, without saving |
| `morph_list` | Saved cards with their ids; filter by type, text, or a date range |
| `morph_update` | Replaces a card's text; its tasks and Outlook event follow |
| `morph_done` | Checks cards off here and in TickTick or Reminders |
| `morph_delete` | Deletes cards and their tasks and Outlook event (Morph shows Undo for a few seconds) |
| `morph_expenses` | Expenses per month and category |

`MORPH_KEY` and `MORPH_URL` (default `http://127.0.0.1:3939`) override the key and address, e.g. to reach the Mac over Tailscale.

## How it works

<p align="center"><img src="docs/diagrams/architecture.svg" alt="Keystroke, debounced hook, server route, classifier, decide, gate signals, parse, card" width="820"></p>

Raw model output flickers as you type, so a small state machine turns confidence into calm UI states. While you type, the card turns into another type on the keystroke that changes the meaning, but it only disappears, or falls back to a note, after a pause of 200 ms, and signal badges use an on/off hysteresis band.

<p align="center"><img src="docs/diagrams/states.svg" alt="States: input, ghost preview, choose between two chips, committed card, with the thresholds between them" width="820"></p>

The diagrams are Excalidraw files — open any `docs/diagrams/*.excalidraw` at [excalidraw.com](https://excalidraw.com) to edit them.

| Path | What lives there |
| --- | --- |
| `src/components/intents/registry.ts` | **The extension point.** One entry per card type. |
| `src/lib/laya/questions.ts` | The question schema (`signalQuestions` is what Laya is asked) |
| `src/lib/laya/client.ts` | Calls `laya-run serve` and merges its answers with the keyword rules |
| `src/lib/laya/mock.ts` | Keyword classifier: picks the card, and is the offline fallback |
| `src/lib/parse/` | One deterministic parser per card type |
| `src/lib/decide.ts`, `src/lib/signals.ts` | The calm-UI state machine |
| `src/components/morph/` | Shell, chips, palette, saved list, card actions, expense summary, HUD |
| `src/lib/actions/` | `.ics` / `.vcf` builders and what Copy puts on the clipboard |
| `src/lib/alerts.ts` | When reminders and timers are due, and the notifications |
| `src/lib/obsidian.ts`, `src/app/api/obsidian/` | Where a saved card goes in the vault, and the route that appends it |
| `eval/` | Labelled inputs and the script that measures the keyword rules against Laya |
| `macos/` | The menu bar app: ⌥ Space panel, starts Laya and Morph |

### Adding a card type

1. Add the key to `INTENT_KEYS` in `src/lib/laya/types.ts`.
2. Add a non-overlapping criterion to `intent` in `src/lib/laya/questions.ts` (it is at Laya's 20-option limit, so split it first if you ever ask Laya for the card).
3. Write a parser in `src/lib/parse/` and register it in `src/lib/parse/index.ts`.
4. Write a card component in `src/components/intents/` and add a registry entry.
5. Teach the keyword classifier in `src/lib/laya/mock.ts` (it picks the card), and add tests.

TypeScript will point at anything you missed.

## Development

```bash
bun run check    # typecheck + lint + tests
bun test         # parsers (English + German), actions, alerts, Obsidian route, classifier
bun eval/laya-intent.ts   # keyword rules vs Laya on the labelled sets (needs laya-run serve)
bun run build
```

Stack: Next.js (App Router) · React 19 · TypeScript (strict) · Tailwind CSS v4 · shadcn/ui · Motion · chrono-node · zod.

## License

[MIT](LICENSE). Based on Shapeshift by its contributors.
