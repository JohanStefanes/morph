# Morph (menu bar app)

A tiny native macOS menu bar app that wraps Morph. It starts the two local
services Morph needs (the Laya classifier and the Next.js web app) and gives
you a Spotlight-style panel to use it from anywhere, without a browser tab or
terminal windows.

## What it does

- Adds a menu bar icon (no Dock icon) with status for both services and quick
  actions (restart, open in browser, open logs, launch at login, quit).
- On launch, starts (or reuses if already running):
  - Laya: `uv run laya-run serve` in `LAYA_MCP_DIR` (default
    `~/Documents/dev/Johan/laya-mcp`), port 8766.
  - Morph: `bun run start` (if already built) or `bun dev` in `MORPH_DIR`
    (default `~/Documents/dev/Johan/morph`), port 3000. `bun run build` once
    for the faster production server; delete `.next` to go back to `bun dev`
    (a stale build would otherwise keep serving old code).
- Quitting stops every process it started, including their children.
- In the panel, <kbd>Esc</kbd> on an empty input closes it.
- Reminders and timers from Morph arrive as native macOS notifications (the page keeps running
  while the panel is hidden). macOS asks for permission the first time.
- **Add to Outlook** (the calendar button on a card) puts it in the Mac's calendar (the
  Outlook/Exchange one by default), so it syncs to Outlook and to any phone with that account.
  Nothing goes there unless you click it. Once it's there, editing the card updates the event and
  deleting the card removes it.
- Saved reminder cards go into Apple Reminders, and checklists go into a Reminders list named
  "Morph", one reminder per item. With Reminders on in iCloud, they show up on your iPhone and
  it alerts you there, even when the Mac is asleep. Editing a card updates its reminders (items
  you already checked off stay checked); deleting it removes them. A reminder in Reminders
  alerts from there, so Morph doesn't post a second notification for it.
- Or they go into **TickTick** instead, once you connect it (see [TickTick](#ticktick)).
- Global hotkey **⌥Space** toggles a floating panel with a `WKWebView` loading
  `MORPH_URL` (default `http://localhost:3000`). If ⌥Space can't be
  registered (rare conflict), it falls back to **⌃⌥Space** — the menu shows
  whichever combo is active.
- The panel shows a native "Starting Morph…" message and retries every second
  until the page responds, so you never see a WebKit error page.

## iPhone Shortcut

Add things to Morph from your iPhone: say "Hey Siri, Morph", or share text or a link to the
**Morph** shortcut. Morph on the Mac saves it like something you typed, so reminders and
checklists land in TickTick or Reminders. Events stay in Morph until you click Add to Outlook.

The shortcut does two things with what you say:

1. **Drops it into the "Morph Inbox" Reminders list.** This works with no signal at all. When the
   iPhone is back online, iCloud syncs it, and Morph on the Mac files each inbox item as its card
   and deletes it from the inbox. Relative times count from when you said it: "in 2 hours" said
   offline at 10:00 means 12:00. A reminder captured offline only alerts once the Mac has filed it.
2. **Sends it straight to the Mac** and shows what Morph made of it: "Reminder: Call the bank ·
   Tomorrow 09:00 → Reminders (iCloud)". If the Mac can't be reached, Shortcuts shows an error
   here (it has no way to catch one), but the text is already safe in the inbox. When the Mac gets
   it both ways, it's filed only once.

Setup:

1. Open Morph once. It creates the inbox list, listens on port 3939 (`MORPH_SHORTCUT_PORT`), and
   makes a secret key (menu → **iPhone Shortcut…** shows the address and key).
2. Run `python3 macos/Shortcut/make-shortcut.py`. It writes a signed `build/Morph.shortcut` with
   the Mac's address and the key built in. (It holds the key, so don't share it.)
3. Open the file and click **Add Shortcut**. iCloud syncs it to your iPhone.

**Away from home:** with [Tailscale](https://tailscale.com) (free for personal use) on the Mac and
the iPhone, the direct step works from anywhere with internet. Run the script again after
installing it: it picks up the Tailscale name, or pass `--host <name>`. Without Tailscale, the
direct step only works on the same Wi-Fi, and the inbox covers everything else.

The same server, with the same key, answers the [MCP server](../README.md#claude-mcp) on `POST /api`.

It stays between your own devices: no servers, no costs. The Mac has to be awake for either step
to be filed. Requests without the key are refused, and `~/Library/Logs/Morph/shortcut.log` records
what came in. The first time, iOS asks whether Shortcuts may use the local network; allow it.

## TickTick

Once TickTick is connected, reminders and checklists go there instead of Apple Reminders, and
reach the TickTick app on your iPhone. A reminder card becomes a task in your Inbox that alerts at
its time (a date without a time is an all-day task). A checklist becomes one task per item in a
TickTick list named "Morph" (created if missing). Editing a card updates its tasks (ones you've
checked off stay checked), and deleting it deletes them. Without internet, the change waits and
goes out within two minutes of TickTick being reachable again.

Connect it once:

1. Morph's menu → **Connect TickTick…**.
2. Follow the steps shown: at [developer.ticktick.com](https://developer.ticktick.com/manage),
   make an app (e.g. "Morph") and set its OAuth redirect URL to
   `http://localhost:3939/ticktick/callback`.
3. Paste its Client ID and Client Secret, click **Connect**, and allow Morph in the browser.

**Both ways.** Morph also mirrors TickTick: every open task in every list shows up in Morph's
saved list as a reminder card, labeled with its list. New tasks appear on top (soonest first),
tasks you change in TickTick update their card, and tasks you finish or delete there leave Morph.
Morph checks every two minutes and whenever you open the panel. Cards you typed in Morph that you
check off in TickTick stay, crossed out, with "Done".

What you do in Morph goes back: editing a card changes the task (its title and date; notes,
subtasks and its list stay), **Mark done** (hover a card) checks it off, and deleting a card
deletes the task in TickTick. Notes aren't tasks, so they don't come across, and a task with
subtasks comes in as its title.

The client secret and the sign-in token stay in your login keychain. **Disconnect TickTick** in
the menu signs Morph out, and cards go back to Apple Reminders. To send them to both, set
`TasksTo` to `both`. Tasks go straight from the Mac to TickTick, with no server in between.

## Build & install

```sh
cd macos
./build.sh
cp -R build/Morph.app /Applications/
open /Applications/Morph.app
```

`build.sh` runs `swift build -c release`, assembles `build/Morph.app`
(bundle id `ch.johanstefanes.morph`, `LSUIElement` set so it's menu-bar-only),
and ad-hoc codesigns it.

## Icon

`Icon/AppIcon.svg` is the source: a text input turning into a card, in Morph's blue.
`Icon/make-icon.sh` renders it into `Icon/AppIcon.icns` (needs `brew install librsvg`),
which `build.sh` copies into the app. The web favicon (`src/app/icon.svg`) is the same design,
simplified for tab size.

## Settings

Configurable via environment variables (or `UserDefaults`, same keys without
the underscores, e.g. `MorphURL`):

| Variable | Default |
| --- | --- |
| `MORPH_URL` | `http://localhost:3000` |
| `MORPH_DIR` | `~/Documents/dev/Johan/morph` |
| `LAYA_MCP_DIR` | `~/Documents/dev/Johan/laya-mcp` |
| `MORPH_PORT` | `3000` |
| `LAYA_PORT` | `8766` (passed to Morph as `LAYA_URL`) |
| `MORPH_CALENDAR` (`CalendarName`) | first Outlook (Exchange) calendar |
| `MORPH_REMINDERS_LIST` (`RemindersList`) | the default Reminders list |
| `MORPH_CHECKLIST_LIST` (`ChecklistList`) | `Morph` (created if missing) |
| `MORPH_TASKS_TO` (`TasksTo`) | `auto`: TickTick once connected, else Reminders (or `reminders`, `ticktick`, `both`) |
| `MORPH_TICKTICK_LIST` (`TickTickList`) | the TickTick Inbox (checklists use `ChecklistList`) |
| `TICKTICK_CLIENT_ID` (`TickTickClientID`) | set by **Connect TickTick…** |
| `MORPH_SHORTCUT_PORT` (`ShortcutPort`) | `3939` |
| `MORPH_INBOX_LIST` (`InboxList`) | `Morph Inbox` (created if missing) |

For example: `defaults write ch.johanstefanes.morph ChecklistList "Einkaufen"`.

## Logs

`~/Library/Logs/Morph/laya.log` and `morph.log` (also reachable via the menu's
"Open Logs Folder").
