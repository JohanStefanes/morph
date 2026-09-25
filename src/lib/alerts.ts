"use client";

import { useEffect } from "react";
import type { CardIntent } from "@/lib/laya/types";
import { notify } from "@/lib/notify";
import type { ParsedMap } from "@/lib/parse";
import { type SavedItem, savedItems } from "@/lib/savedItems";

/** Past-due alerts older than this are marked done silently instead of popping up late. */
const STALE_MS = 12 * 3_600_000;
/** setTimeout overflows above ~24.8 days; later alerts are re-armed when they come closer. */
const MAX_DELAY = 2 ** 31 - 1;

/**
 * When a saved card should alert: a reminder at its time (09:00 if it only has a date),
 * a timer when its duration has run out from the moment it was saved.
 */
export function dueAtFor<K extends CardIntent>(intent: K, data: ParsedMap[K], savedAt: number): number | null {
  if (intent === "reminder") {
    const d = data as ParsedMap["reminder"];
    if (!d.when) return null;
    const at = d.hasTime ? d.when : new Date(d.when.getFullYear(), d.when.getMonth(), d.when.getDate(), 9);
    return at.getTime() > savedAt ? at.getTime() : null;
  }
  if (intent === "timer") {
    const d = data as ParsedMap["timer"];
    return d.seconds ? savedAt + d.seconds * 1000 : null;
  }
  return null;
}

export function notificationsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

/** Ask once, from a user gesture (saving a card). Returns whether system alerts will show. */
export async function ensurePermission(): Promise<boolean> {
  if (!notificationsSupported()) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  return (await Notification.requestPermission()) === "granted";
}

type NativeBridge = { webkit?: { messageHandlers?: { morph?: { postMessage: (m: unknown) => void } } } };

/**
 * A system notification when allowed and the tab is hidden, and always an in-page toast.
 * Inside the macOS menu bar app (macos/) the page asks the app to post a native notification.
 */
export function sendAlert(title: string, body: string) {
  const native = (window as unknown as NativeBridge).webkit?.messageHandlers?.morph;
  if (native) native.postMessage({ type: "notify", title, body });
  else if (notificationsSupported() && Notification.permission === "granted" && document.visibilityState !== "visible") {
    try {
      const n = new Notification(title, { body, tag: `morph-${title}-${body}` });
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch {
      // Some browsers only allow notifications from a service worker; the toast still shows.
    }
  }
  notify(body, { lead: title, duration: 15_000 });
}

function fire(item: SavedItem, now: number) {
  const late = now - (item.dueAt ?? now);
  // A reminder that's in Apple Reminders alerts from there (Mac and iPhone), not twice.
  if (late < STALE_MS && !item.remindersAt) sendAlert(item.intent === "timer" ? "Timer done" : "Reminder", item.summary);
  savedItems.update((list) => list.map((x) => (x.id === item.id ? { ...x, firedAt: now } : x)));
}

/** Fires due alerts for saved cards while the page is open, including ones that came due while it was closed. */
export function useAlerts(items: SavedItem[], enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const pending = items.filter((x) => x.dueAt && !x.firedAt && !x.doneAt);
    if (!pending.length) return;
    const now = Date.now();
    const due = pending.filter((x) => (x.dueAt ?? 0) <= now);
    if (due.length) {
      due.forEach((x) => fire(x, now));
      return; // the list update re-runs this effect for whatever is still pending
    }
    const next = pending.reduce((a, b) => ((a.dueAt ?? 0) <= (b.dueAt ?? 0) ? a : b));
    const dueAt = next.dueAt ?? now;
    let id: ReturnType<typeof setTimeout>;
    const arm = () => {
      const left = dueAt - Date.now();
      if (left <= 0) fire(next, Date.now());
      else id = setTimeout(arm, Math.min(MAX_DELAY, left));
    };
    arm();
    return () => clearTimeout(id);
  }, [items, enabled]);
}
