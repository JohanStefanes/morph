#!/bin/zsh
set -euo pipefail

cd "$(dirname "$0")"

APP_NAME="Morph"
BUNDLE_ID="ch.johanstefanes.morph"
VERSION="0.1.0"

echo "==> swift build -c release"
swift build -c release

BUILD_DIR="build"
APP_DIR="$BUILD_DIR/$APP_NAME.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"

echo "==> assembling $APP_DIR"
rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"

BINARY_PATH="$(swift build -c release --show-bin-path)/$APP_NAME"
cp "$BINARY_PATH" "$MACOS_DIR/$APP_NAME"
cp Icon/AppIcon.icns "$RESOURCES_DIR/AppIcon.icns"   # regenerate with Icon/make-icon.sh

cat > "$CONTENTS_DIR/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key>
    <string>$APP_NAME</string>
    <key>CFBundleDisplayName</key>
    <string>$APP_NAME</string>
    <key>CFBundleIdentifier</key>
    <string>$BUNDLE_ID</string>
    <key>CFBundleVersion</key>
    <string>$VERSION</string>
    <key>CFBundleShortVersionString</key>
    <string>$VERSION</string>
    <key>CFBundleExecutable</key>
    <string>$APP_NAME</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>LSMinimumSystemVersion</key>
    <string>14.0</string>
    <key>LSUIElement</key>
    <true/>
    <key>NSCalendarsFullAccessUsageDescription</key>
    <string>Morph adds the events you type to your calendar, so they sync to Outlook.</string>
    <key>NSCalendarsUsageDescription</key>
    <string>Morph adds the events you type to your calendar, so they sync to Outlook.</string>
    <key>NSLocalNetworkUsageDescription</key>
    <string>Morph takes what you send from your iPhone Shortcut over the local network or Tailscale.</string>
    <key>NSRemindersFullAccessUsageDescription</key>
    <string>Morph adds your reminders and checklists to Reminders, so they reach your iPhone.</string>
    <key>NSRemindersUsageDescription</key>
    <string>Morph adds your reminders and checklists to Reminders, so they reach your iPhone.</string>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSPrincipalClass</key>
    <string>NSApplication</string>
</dict>
</plist>
PLIST

# A real identity keeps macOS permissions (Calendars) across rebuilds; ad-hoc resets them each time.
IDENTITY="$(security find-identity -v -p codesigning | awk -F'"' '/Apple Development|Developer ID Application/ {print $2; exit}')"
echo "==> codesigning (${IDENTITY:-ad-hoc})"
codesign -s "${IDENTITY:--}" --force --deep "$APP_DIR"

echo "==> linting Info.plist"
plutil -lint "$CONTENTS_DIR/Info.plist"

echo "==> done: $APP_DIR"
