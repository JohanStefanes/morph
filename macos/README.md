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
- Saved event cards go into the Mac's calendar (the Outlook/Exchange one by default), so they
  sync to Outlook and to any phone with that account.
- Saved reminder cards go into Apple Reminders, and checklists go into a Reminders list named
  "Morph", one reminder per item. With Reminders on in iCloud, they show up on your iPhone and
  it alerts you there, even when the Mac is asleep. Editing a card updates its reminders (items
  you already checked off stay checked); deleting it removes them. A reminder in Reminders
  alerts from there, so Morph doesn't post a second notification for it.
- Global hotkey **⌥Space** toggles a floating panel with a `WKWebView` loading
  `MORPH_URL` (default `http://localhost:3000`). If ⌥Space can't be
  registered (rare conflict), it falls back to **⌃⌥Space** — the menu shows
  whichever combo is active.
- The panel shows a native "Starting Morph…" message and retries every second
  until the page responds, so you never see a WebKit error page.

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

For example: `defaults write ch.johanstefanes.morph ChecklistList "Einkaufen"`.

## Logs

`~/Library/Logs/Morph/laya.log` and `morph.log` (also reachable via the menu's
"Open Logs Folder").
