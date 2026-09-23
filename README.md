# Morph

**An input that becomes what you mean.** One text box that turns into the right card as you type: an event, a checklist, a timer, a color, a bill split, a poll, a converter and more. Runs fully on this Mac.

```
dinner with priya friday 8pm on zoom   →  Event card · Friday · 8 PM · Priya · Video call
buy milk, eggs, bread and coffee       →  Shopping checklist
split 2400 between 3                   →  CHF 800 each
minecraft diamond                      →  #4AEDD9
```

Morph is a fork of [Shapeshift](https://github.com/anishfn/shapeshift) (MIT) that swaps TypeSafe AI's hosted Jev model for **[Laya](https://huggingface.co/convaiinnovations/laya)** running locally through [`laya-mcp`](../laya-mcp).

## Who decides what

| Part | Decided by | Why |
| --- | --- | --- |
| Which card, how complete | Keyword rules (`src/lib/laya/mock.ts`) | Laya picked the right card 7 of 28 times on a 20-way choice; the rules got 23 of 28 |
| Signals: call type, transport, trip type, expense category, tone, color mood, timer kind, is-question, recurring, options, shopping list, urgency | Laya, unless a keyword matched something specific | Laya got 20 of 26 signal checks right, and fills in where no keyword fires (e.g. `paid netflix 15` → bills) |
| Dates, amounts, units, math | Deterministic parsers (`src/lib/parse/`) | Models never extract values |

One Laya call answers all 12 signal questions (~130 ms warm on Apple Silicon). If Laya isn't running, Morph falls back to the keyword rules alone.

## Quick start

Requires [Bun](https://bun.sh) 1.2+ and [`laya-mcp`](../laya-mcp) with its model downloaded.

```bash
# terminal 1: the local model (first load ~30 s)
cd ../laya-mcp && uv run laya-run serve

# terminal 2: the app
bun install
bun dev
```

Open http://localhost:3000 and start typing. Press <kbd>/</kbd> to see every card type. The readout in the bottom-right shows `keywords+laya-multilingual` when Laya is answering and `laya-offline` when it isn't.

| Variable | Default | What it does |
| --- | --- | --- |
| `LAYA_URL` | `http://127.0.0.1:8766` | Where `laya-run serve` listens. `off` uses the keyword rules only. |
| `NEXT_PUBLIC_USE_MOCK` | `false` | `true` forces offline in the browser too. |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Used for Open Graph metadata. |

## Card types

| Card | Try |
| --- | --- |
| Event | `lunch with rahul and anna tomorrow` |
| Reminder | `remind me to pay rent tomorrow urgent` |
| Checklist | `buy milk, eggs, bread and coffee` |
| Timer | `25 min focus` |
| Habit | `gym 3x a week` |
| Color | `#ff6b35`, `tiffany blue`, `minecraft diamond` |
| Split | `split 2400 between 3` |
| Expense | `spent 450 on uber` |
| Convert | `5 miles in km`, `72f to c` |
| Calculate | `18% of 3450` |
| Trip | `flight to goa next weekend` |
| Poll | `pizza or burgers for friday?` |
| Contact | `rahul 98200 12345 rahul@mail.com` |
| Bookmark | `https://vercel.com/blog check later` |
| Countdown | `days until christmas` |
| Time zone | `3pm pst in ist`, `what time is it in tokyo` |
| Random | `roll 2d6`, `flip a coin`, `pick one: tacos, sushi or pizza` |
| Goal | `read 12 books this year, 4 done` |
| Note | anything else |

Saved cards live in your browser (`localStorage`) until you delete them. Click one to edit it.

### Keyboard

| Key | Action |
| --- | --- |
| <kbd>Enter</kbd> | Save the card |
| <kbd>Esc</kbd> | Clear (or cancel an edit) |
| <kbd>Tab</kbd> | Keep a faint preview |
| <kbd>←</kbd> <kbd>→</kbd> | Choose between "Did you mean" chips |
| <kbd>/</kbd> | Open every card type |

URL flags: `?debug=1` shows every probability; `?demo=1&loop=1` plays a scripted demo.

## How it works

<p align="center"><img src="docs/diagrams/architecture.svg" alt="Keystroke, debounced hook, server route, classifier, decide, gate signals, parse, card" width="820"></p>

The diagrams are from Shapeshift and still say "Jev"; read it as "keywords + Laya".

Raw model output flickers as you type, so a small state machine turns confidence into calm UI states. A card only changes when a challenger wins twice in a row (or is very sure), and signal badges use an on/off hysteresis band.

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
| `src/components/morph/` | Shell, chips, palette, saved list, HUD |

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
bun test         # parser, decision, signal and classifier tests
bun run build
```

Stack: Next.js (App Router) · React 19 · TypeScript (strict) · Tailwind CSS v4 · shadcn/ui · Motion · chrono-node · zod.

## License

[MIT](LICENSE). Based on Shapeshift by its contributors.
