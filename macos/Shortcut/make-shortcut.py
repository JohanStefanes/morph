#!/usr/bin/env python3
"""Builds "Morph.shortcut" for the iPhone: ask for text (prefilled with whatever was shared),
drop it into the "Morph Inbox" Reminders list (works offline; the Mac files it once it syncs),
then send it straight to the Mac app's ShortcutServer and show what Morph made of it.

    python3 macos/Shortcut/make-shortcut.py                  # this Mac's name on the local network
    python3 macos/Shortcut/make-shortcut.py --host macjko    # e.g. its Tailscale name, from anywhere

Without --host it uses the Tailscale name when Tailscale is running, otherwise <name>.local.
The key comes from the Mac app (menu → iPhone Shortcut…), so run the app once first.
The file contains the key: don't commit it or share it.
"""
import argparse
import json
import plistlib
import subprocess
import sys
import uuid
from pathlib import Path


def defaults(key: str) -> str:
    out = subprocess.run(["defaults", "read", "ch.johanstefanes.morph", key], capture_output=True, text=True)
    return out.stdout.strip()


def text(string: str, attachments: dict | None = None) -> dict:
    return {"Value": {"string": string, "attachmentsByRange": attachments or {}}, "WFSerializationType": "WFTextTokenString"}


def output(action_uuid: str, name: str) -> dict:
    return {"OutputUUID": action_uuid, "Type": "ActionOutput", "OutputName": name}


key = defaults("ShortcutKey")
if not key:
    sys.exit("No key yet. Open Morph's menu → iPhone Shortcut… once, then run this again.")


def tailscale_name() -> str | None:
    for cli in ("tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"):
        try:
            out = subprocess.run([cli, "status", "--json"], capture_output=True, text=True, timeout=5)
            name = json.loads(out.stdout)["Self"]["DNSName"].rstrip(".")
            return name or None
        except (OSError, ValueError, KeyError, subprocess.TimeoutExpired):
            continue
    return None


parser = argparse.ArgumentParser(description="Build the Morph iPhone Shortcut.")
parser.add_argument("--host", help="How the iPhone reaches this Mac (default: Tailscale name, else <name>.local)")
host = parser.parse_args().host or tailscale_name()
if not host:
    host = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True).stdout.strip() + ".local"
port = defaults("ShortcutPort") or "3939"
inbox = defaults("InboxList") or "Morph Inbox"
url = f"http://{host}:{port}/add"

ask, post, value = (str(uuid.uuid4()).upper() for _ in range(3))
said = text("\ufffc", {"{0, 1}": output(ask, "Provided Input")})
actions = [
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.ask",
        "WFWorkflowActionParameters": {
            "UUID": ask,
            "WFAskActionPrompt": "What should Morph add?",
            "WFInputType": "Text",
            # From the share sheet the box starts with the shared text; from Siri it's empty.
            "WFAskActionDefaultAnswer": text("￼", {"{0, 1}": {"Type": "ExtensionInput"}}),
        },
    },
    {
        # Safe first: this works with no signal, and the Mac files it once it syncs. If the Mac
        # also gets the text directly below, it skips this copy.
        "WFWorkflowActionIdentifier": "is.workflow.actions.addnewreminder",
        "WFWorkflowActionParameters": {"WFCalendarItemTitle": said, "WFCalendarItemCalendar": inbox},
    },
    {
        # Shortcuts has no error handling: if the Mac can't be reached this stops with an
        # error, but the text is already in the inbox.
        "WFWorkflowActionIdentifier": "is.workflow.actions.downloadurl",
        "WFWorkflowActionParameters": {
            "UUID": post,
            "WFURL": url,
            "WFHTTPMethod": "POST",
            "ShowHeaders": True,
            "WFHTTPHeaders": {
                "Value": {"WFDictionaryFieldValueItems": [{"WFItemType": 0, "WFKey": text("Authorization"), "WFValue": text(f"Bearer {key}")}]},
                "WFSerializationType": "WFDictionaryFieldValue",
            },
            "WFHTTPBodyType": "JSON",
            "WFJSONValues": {
                "Value": {
                    "WFDictionaryFieldValueItems": [
                        {"WFItemType": 0, "WFKey": text("text"), "WFValue": text("￼", {"{0, 1}": output(ask, "Provided Input")})}
                    ]
                },
                "WFSerializationType": "WFDictionaryFieldValue",
            },
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.getvalueforkey",
        "WFWorkflowActionParameters": {
            "UUID": value,
            "WFDictionaryKey": "message",
            "WFInput": {"Value": output(post, "Contents of URL"), "WFSerializationType": "WFTextTokenAttachment"},
        },
    },
    {
        "WFWorkflowActionIdentifier": "is.workflow.actions.showresult",
        "WFWorkflowActionParameters": {"Text": text("￼", {"{0, 1}": output(value, "Dictionary Value")})},
    },
]

shortcut = {
    "WFWorkflowClientVersion": "2605.0.5",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4292093695, "WFWorkflowIconGlyphNumber": 59511},
    "WFWorkflowTypes": ["ActionExtension"],
    "WFWorkflowInputContentItemClasses": ["WFStringContentItem", "WFRichTextContentItem", "WFURLContentItem"],
    "WFWorkflowImportQuestions": [],
    "WFWorkflowActions": actions,
}

build = Path(__file__).resolve().parent.parent / "build"
build.mkdir(exist_ok=True)
unsigned = build / "Morph-unsigned.shortcut"
signed = build / "Morph.shortcut"
unsigned.write_bytes(plistlib.dumps(shortcut, fmt=plistlib.FMT_BINARY))
subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", str(unsigned), "--output", str(signed)], check=True)
unsigned.unlink()
print(f"{signed}  →  {url}")
