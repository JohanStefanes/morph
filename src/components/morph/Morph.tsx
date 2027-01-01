"use client";

import { ArrowUp } from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useReducedMotion, useSpring } from "motion/react";
import { type ReactNode, type Ref, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { registry } from "@/components/intents/registry";
import { useDemoScript } from "@/hooks/useDemoScript";
import { askLaya, classify, useIntent } from "@/hooks/useIntent";
import { activeIntent, type DecideMemory, force, initialMemory, observe, promote, rawState } from "@/lib/decide";
import type { CardIntent, IntentResult } from "@/lib/laya/types";
import { spring, tween } from "@/lib/motion";
import { parseFor, parsers } from "@/lib/parse";
import { type GatedSignals, gateSignals, neutralGated } from "@/lib/signals";
import { orb } from "@/lib/stage/shapes";
import { toneFor } from "@/lib/stage/tones";
import { cn } from "@/lib/utils";
import { DraftContext } from "@/components/intents/shared";
import { CardView } from "./CardView";
import { CyclingPlaceholder } from "./CyclingPlaceholder";
import { DebugPanel } from "./DebugPanel";
import { GhostPreview } from "./GhostPreview";
import { FirstRunHint } from "./FirstRunHint";
import { IntentChips } from "./IntentChips";
import { IntentPalette } from "./IntentPalette";
import { LatencyHud } from "./LatencyHud";
import { MorphIsland, useInPanel, useIslandLag } from "./MorphIsland";
import { ParticleStage } from "./ParticleStage";
import { RecentStack } from "./RecentStack";
import { newId, refOf, type SavedItem, savedItems } from "@/lib/savedItems";
import { notify } from "@/lib/notify";
import { dueAtFor, ensurePermission, useAlerts } from "@/lib/alerts";
import { sendToObsidian, useObsidian } from "@/lib/obsidianClient";
import {
  hasNativeCalendar,
  remindersFor,
  removeFromCalendar,
  removeItemFromCalendar,
  removeItemFromReminders,
  syncItemToCalendar,
  syncItemToReminders,
} from "@/lib/actions/nativeCalendar";
import { applyTasksDone, applyTickTickMirror, type MirroredTask } from "@/lib/actions/tickTickMirror";
import { markDone } from "@/lib/actions/markDone";
import { describeItem, listFilterSchema, listItems } from "@/lib/agentApi";
import { summarizeExpenses } from "@/lib/expenses";
import { z } from "zod";

const subscribeNoop = () => () => {};

/** Asks the Morph menu bar app (macos/) to hide its panel; a no-op in a normal browser. */
function hideNativePanel() {
  const w = window as unknown as { webkit?: { messageHandlers?: { morph?: { postMessage: (m: string) => void } } } };
  w.webkit?.messageHandlers?.morph?.postMessage("hide");
}

function useSearchFlags() {
  const search = useSyncExternalStore(
    subscribeNoop,
    () => window.location.search,
    () => "",
  );
  return useMemo(() => {
    const p = new URLSearchParams(search);
    return { debug: p.get("debug") === "1", demo: p.get("demo") === "1", loop: p.get("loop") === "1" };
  }, [search]);
}

/** A function with a stable identity that always calls the latest `fn`, so memoized children skip re-rendering. */
function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R) {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}

/** The card's parsed data, plus everything about it that isn't the typed data itself. */
function derive<K extends CardIntent>(intent: K, text: string, signals: GatedSignals, ref?: Date) {
  const data = parseFor(intent, text, { colorMood: signals.colorMood, ref });
  const def = registry[intent];
  return {
    data,
    edge: def.edge?.(signals, data) ?? null,
    summary: def.summary(data),
    completeness: parsers[intent].complete(data),
    tone: toneFor(intent, data),
  };
}

/**
 * Where a saved card goes besides the list: the Obsidian vault (when autosaving), and in the
 * Mac app TickTick or Reminders (reminders and checklists, on to the iPhone). Events go to the
 * calendar (Outlook) only with "Add to Outlook"; after that, saving an edit updates them. Resolves to where it went, e.g. ["Calendar (Outlook)"].
 */
async function sendOut(saved: SavedItem, toObsidian: boolean, reopen = false): Promise<string[]> {
  const obsidian =
    toObsidian && !saved.obsidianAt
      ? sendToObsidian(saved, registry[saved.intent].label).then(
          () => "Obsidian",
          (e: Error) => void notify(e.message, { lead: "Obsidian" }),
        )
      : null;
  const calendar = syncItemToCalendar(saved).then(
    (name) => {
      if (!name) return null;
      notify(name, { lead: "Updated in" });
      // Added from the composer, before the card was saved: remember it's in the calendar.
      const now = Date.now();
      savedItems.update((items) => items.map((x) => (x.id === saved.id && !x.calendarAt ? { ...x, calendarAt: now } : x)));
      return name;
    },
    (e: Error) => void notify(e.message, { lead: "Calendar" }),
  );
  const reminders = syncItemToReminders(saved, reopen).then(
    (list) => {
      if (!list) return null;
      notify(list, { lead: "Added to" });
      // TickTick or Reminders alerts from now on, so the page doesn't alert a second time.
      const now = Date.now();
      const tickTickAt = list.includes("TickTick") ? now : null;
      savedItems.update((items) => items.map((x) => (x.id === saved.id ? { ...x, remindersAt: now, tickTickAt: tickTickAt ?? x.tickTickAt } : x)));
      return list;
    },
    (e: Error) => void notify(e.message, { lead: "Tasks" }),
  );
  const places = await Promise.all([obsidian, calendar, reminders]);
  return places.filter((x): x is string => typeof x === "string");
}

/** The card Morph would pick for `text` with nobody to choose: the leading guess, or a note. */
async function pickCard(text: string, ref?: Date) {
  const result = await classify(text, new AbortController().signal);
  const ui = rawState(result);
  const intent: CardIntent = ui.kind === "committed" || ui.kind === "ghost" ? ui.intent : ui.kind === "choose" ? ui.options[0] : "note";
  const gated = gateSignals(neutralGated, result, registry[intent].signals);
  const { summary } = derive(intent, text, gated, ref);
  return { intent, gated, summary };
}

/**
 * Saves `text` as the card Morph would pick for it, without the UI: what the iPhone Shortcut
 * sends through the Mac app (macos/ShortcutServer), directly or via the Reminders inbox. An
 * unclear text becomes a note. `writtenAt` is when it was written (ms), so "in 2 hours" typed
 * offline counts from then, not from when the Mac got it.
 */
async function ingest(text: string, toObsidian: boolean, writtenAt = Date.now()) {
  const { intent, gated, summary } = await pickCard(text, new Date(writtenAt));
  const saved: SavedItem = {
    id: newId(),
    intent,
    summary,
    text,
    createdAt: writtenAt,
    dueAt: dueAtFor(intent, parseFor(intent, text, { ref: new Date(writtenAt) }), writtenAt),
    firedAt: null,
    category: intent === "expense" ? (gated.expenseCategory ?? "other") : null,
  };
  savedItems.update((list) => [saved, ...list]);
  const savedTo = await sendOut(saved, toObsidian);
  return { card: registry[intent].label, summary, savedTo };
}

/** Rewrites a saved card from new text, like editing it in the shell: same card id, read again, sent out again. */
async function reingest(item: SavedItem, text: string, toObsidian: boolean) {
  const { intent, gated, summary } = await pickCard(text);
  const now = Date.now();
  const saved: SavedItem = {
    ...item,
    intent,
    summary,
    text,
    textAt: now,
    dueAt: dueAtFor(intent, parseFor(intent, text), now),
    firedAt: null,
    category: intent === "expense" ? (gated.expenseCategory ?? item.category ?? "other") : null,
    tickTick: null,
    // New text is a new task: a card that was checked off is open again.
    doneAt: null,
    doneItems: null,
  };
  savedItems.update((list) => list.map((x) => (x.id === item.id ? saved : x)));
  const savedTo = await sendOut(saved, toObsidian && !item.obsidianAt, Boolean(item.doneAt));
  return { card: registry[intent].label, summary, savedTo };
}

/** The page's top padding plus the gaps around the card (px). */
const LIST_SPACING = 24 + 2 * 12;
/**
 * The least height at which the saved list is worth showing above a card: its tabs, a heading and a
 * couple of rows. The Mac panel never has that much left, so it keeps one height while cards change.
 */
const LIST_MIN = 180;

/** The input's place at the bottom. In the panel it rides the island's lower edge while that catches up with a taller card. */
function Dock({ inPanel, children, ref }: { inPanel: boolean; children: ReactNode; ref: Ref<HTMLDivElement> }) {
  const lag = useIslandLag();
  return (
    <motion.div
      ref={ref}
      style={{ backgroundImage: "linear-gradient(to top, var(--page) 60%, transparent)", y: lag }}
      className={cn("sticky bottom-0 z-20 order-last -mx-4 px-4 pt-3", inPanel ? "pb-6" : "pb-[max(1.25rem,env(safe-area-inset-bottom))]")}
    >
      {children}
    </motion.div>
  );
}

export function Morph() {
  const flags = useSearchFlags();
  const inPanel = useInPanel();
  const reduce = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // How tall the saved list may be above the current card.
  const [listRoom, setListRoom] = useState(0);

  const [text, setText] = useState("");
  const [mem, setMem] = useState<DecideMemory>(initialMemory);
  const { result, resultText, step, answeredText, status, hud } = useIntent(text, activeIntent(mem.ui), { askAll: flags.debug });

  const [gated, setGated] = useState<GatedSignals>(neutralGated);
  const [seen, setSeen] = useState<IntentResult>(result);
  const [chip, setChip] = useState(0);
  const saved = useSyncExternalStore(savedItems.subscribe, savedItems.getSnapshot, savedItems.getServerSnapshot);
  // The saved item currently reopened in the shell; its row is hidden while you edit.
  const [editingId, setEditingId] = useState<number | null>(null);
  // The saved row currently flying out of the shell (shared layoutId), so it skips its fade-in.
  const [flyingId, setFlyingId] = useState<number | null>(null);
  // Not rendered until a card exists, so a client-only id is hydration-safe.
  const [draftId, setDraftId] = useState(newId);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const obsidian = useObsidian();
  // A category picked on the expense card (the text doesn't carry it); cleared with the draft.
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  useAlerts(saved, !flags.demo);

  // The Mac app calls this for text from the iPhone Shortcut.
  const toObsidian = Boolean(obsidian.enabled && obsidian.autosave);
  useEffect(() => {
    if (flags.demo) return;
    const w = window as unknown as { morphIngest?: (text: string, writtenAt?: number) => ReturnType<typeof ingest> };
    w.morphIngest = (t: string, writtenAt?: number) => ingest(t, toObsidian, writtenAt);
    return () => {
      delete w.morphIngest;
    };
  }, [flags.demo, toObsidian]);

  // Events saved before they went to TickTick: send the upcoming ones across once.
  useEffect(() => {
    if (flags.demo || !hasNativeCalendar()) return;
    const today = new Date().setHours(0, 0, 0, 0);
    for (const item of savedItems.getSnapshot()) {
      const due = item.intent === "event" && !item.tickTickAt ? remindersFor(item)?.items[0]?.due : null;
      if (!due || new Date(due).getTime() < today) continue;
      syncItemToReminders(item).then(
        (list) => {
          if (!list) return;
          const now = Date.now();
          savedItems.update((items) => items.map((x) => (x.id === item.id ? { ...x, remindersAt: now, tickTickAt: now } : x)));
        },
        () => {},
      );
    }
  }, [flags.demo]);

  // The Mac app calls these after reading TickTick (TickTickSync.refresh): what's checked off
  // there, and its open tasks, which it mirrors into the list as cards.
  const editingRef = useRef<number | null>(null);
  /** Cards deleted moments ago, whose tasks outside Morph go once Undo has had its chance. */
  const pendingDeletes = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  /** Cards whose tasks outside Morph are being deleted right now. */
  const leaving = useRef(new Set<number>());
  useEffect(() => {
    editingRef.current = editingId;
  }, [editingId]);
  useEffect(() => {
    if (flags.demo) return;
    const w = window as unknown as {
      morphTasksDone?: (done: Record<string, string[]>) => void;
      morphTickTickMirror?: (mirror: { tasks: MirroredTask[]; gone: string[] }) => void;
    };
    w.morphTasksDone = (done) => savedItems.update((items) => applyTasksDone(items, done));
    w.morphTickTickMirror = (mirror) => {
      // A card just deleted here is still in TickTick for a few seconds: don't bring it back.
      const deleted = (id: number) => pendingDeletes.current.has(id) || leaving.current.has(id);
      const tasks = mirror.tasks.filter((t) => !deleted(Number(t.uid.replace(/@morph$/, ""))));
      savedItems.update((items) => applyTickTickMirror(items, { ...mirror, tasks }, Date.now(), editingRef.current));
    };
    return () => {
      delete w.morphTasksDone;
      delete w.morphTickTickMirror;
    };
  }, [flags.demo]);

  // Fold each new result into the calm UI state (decide + signal gating).
  if (seen !== result) {
    setSeen(result);
    // Laya's answers only fill in signals; the keyword rules already picked the card for this text.
    const next = step === "refined" ? mem : observe(mem, result, resultText, step === "settled");
    const nextIntent = activeIntent(next.ui);
    const prevIntent = activeIntent(mem.ui);
    setMem(next);
    setGated(
      nextIntent ? gateSignals(prevIntent === nextIntent ? gated : neutralGated, result, registry[nextIntent].signals) : neutralGated,
    );
    if (next.ui.kind === "choose" && mem.ui.kind !== "choose") setChip(0);
  }

  // Memoized with stable callbacks, so typing doesn't re-render (and re-measure) every saved row.
  const listed = useMemo(() => saved.filter((x) => x.id !== editingId), [saved, editingId]);

  const ui = mem.ui;
  const intent = activeIntent(ui);
  const ghost = ui.kind === "ghost";
  // A reopened card whose text is untouched still means the day it was written for.
  const editing = editingId === null ? undefined : saved.find((x) => x.id === editingId);
  const editRefMs = editing && editing.text === text ? refOf(editing).getTime() : null;
  const meta = useMemo(
    () => (intent ? derive(intent, text, gated, editRefMs === null ? undefined : new Date(editRefMs)) : null),
    [intent, text, gated, editRefMs],
  );

  // Readiness: Laya's continuous score when it agrees with the card, otherwise how filled-in the card is.
  const target = !intent
    ? 0
    : result.intent.value === intent && resultText === text && result.source === "laya"
      ? result.readiness / 2
      : (meta?.completeness ?? 0);
  const readiness = useSpring(0, spring.number);
  useEffect(() => {
    readiness.set(ghost ? target * 0.4 : target);
  }, [target, ghost, readiness]);

  // Announce commits (and completions) for screen readers, once the type has stopped changing.
  const committedIntent = ui.kind === "committed" ? ui.intent : null;
  const [steadyIntent, setSteadyIntent] = useState<CardIntent | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setSteadyIntent(committedIntent), committedIntent ? 1000 : 0);
    return () => clearTimeout(id);
  }, [committedIntent]);
  const steadyMessage = steadyIntent === committedIntent ? `Showing ${committedIntent && registry[committedIntent].label.toLowerCase()} card` : "";
  const liveMessage = committedIntent ? steadyMessage : announcement;

  // The page picks up a breath of the card's colour.
  const glow = meta && !ghost ? meta.tone : null;
  const page = glow && `color-mix(in oklab, ${glow.bg} ${glow.ink === "#ffffff" ? 6 : 16}%, var(--background))`;
  useEffect(() => {
    // Not for a card that's only passing through while you type.
    const id = setTimeout(() => document.body.style.setProperty("--page", page ?? ""), 150);
    return () => clearTimeout(id);
  }, [page]);

  const idle = !intent && ui.kind !== "choose";
  /** What the send button does right now; null while there's nothing to add. */
  const sendLabel =
    ui.kind === "choose"
      ? `Use ${registry[ui.options[chip]].label.toLowerCase()}`
      : text.trim()
        ? `${editingId !== null ? "Save" : "Add"} ${registry[intent ?? "note"].label.toLowerCase()}`
        : null;

  /** Clear the input. When editing a saved item, it returns to the list unchanged. */
  const reset = () => {
    setPickedCategory(null);
    setText("");
    setMem(initialMemory);
    setGated(neutralGated);
    if (editingId !== null) {
      setFlyingId(editingId);
      setEditingId(null);
      setDraftId(newId());
    } else if (!flags.demo) {
      // "Add to Outlook" on a draft that's now thrown away: don't leave its event behind.
      removeFromCalendar(`${draftId}@morph`).catch(() => {});
    }
  };

  const complete = (): boolean => {
    if (!text.trim()) return false;
    // Text no card fits is still worth keeping: a note, like the iPhone Shortcut files it.
    const target: CardIntent = ui.kind === "committed" || ui.kind === "ghost" ? ui.intent : ui.kind === "choose" ? ui.options[chip] : "note";
    const now = Date.now();
    // The card being edited; gone if it was deleted meanwhile (by Claude, say), and then this is a new card.
    const prev = editingId === null ? undefined : savedItems.getSnapshot().find((x) => x.id === editingId);
    const id = prev ? prev.id : editingId === null ? draftId : newId();
    // An edit is read from today; saving a card unchanged keeps the day it was written for.
    const rewritten = !prev || prev.text !== text;
    const ref = rewritten ? new Date(now) : refOf(prev);
    const { summary } = derive(target, text, gated, ref);
    // Reminders and timers alert when due; the expense category isn't in the text, so keep it.
    const extras = {
      dueAt: dueAtFor(target, parseFor(target, text, { ref }), now),
      firedAt: null,
      category: target === "expense" ? (pickedCategory ?? gated.expenseCategory ?? "other") : null,
    };
    // Opened and closed without a change: nothing to save or send anywhere again.
    const untouched = prev && !rewritten && prev.intent === target && (target !== "expense" || extras.category === (prev.category ?? "other"));
    if (extras.dueAt && !flags.demo && !untouched) void ensurePermission();
    let saved: SavedItem;
    if (untouched) {
      saved = prev;
    } else if (prev) {
      // Save edits in place, keeping the item's position in the list.
      // An edited TickTick task is read from its text again; TickTick hands back the result.
      saved = { ...prev, intent: target, summary, text, ...extras, tickTick: null };
      // New text is a new task: a card that was checked off is open again.
      if (rewritten) Object.assign(saved, { textAt: now, doneAt: null, doneItems: null });
      savedItems.update((list) => list.map((x) => (x.id === id ? saved : x)));
      setAnnouncement(`Updated ${registry[target].label.toLowerCase()}: ${summary}`);
    } else {
      saved = { id, intent: target, summary, text, createdAt: now, ...extras };
      savedItems.update((list) => (flags.demo ? [saved, ...list].slice(0, 9) : [saved, ...list])); // demo list is in-memory
      setAnnouncement(`Added ${registry[target].label.toLowerCase()}: ${summary}`);
    }
    // Saved before Laya named the category: file it now, fill the category in when the answer comes.
    let category = Promise.resolve(saved.category);
    if (!untouched && target === "expense" && !pickedCategory && answeredText !== text) {
      const { id } = saved;
      category = askLaya(text, "expense").then((r) => {
        const c = gateSignals(neutralGated, r, ["expenseCategory"]).expenseCategory ?? "other";
        savedItems.update((list) => list.map((x) => (x.id === id && x.text === text ? { ...x, category: c } : x)));
        return c;
      });
    }
    if (!flags.demo && !untouched) void category.then((c) => sendOut({ ...saved, category: c }, toObsidian, Boolean(rewritten && prev?.doneAt)));
    setFlyingId(id);
    // Saving with the button (or a card control) keeps you in flow: focus returns to the input.
    requestAnimationFrame(() => inputRef.current?.focus());
    setEditingId(null);
    setText("");
    setMem(initialMemory);
    setGated(neutralGated);
    setDraftId(newId());
    setPickedCategory(null);
    return true;
  };

  // Reopen a completed card: it flies back into the shell (shared layoutId) with its text.
  const reopen = useStableCallback((item: SavedItem) => {
    complete(); // file away whatever is being drafted instead of discarding it
    setEditingId(item.id);
    setDraftId(item.id);
    setPickedCategory(item.category ?? null);
    setText(item.text);
    setMem(force(item.intent, item.text));
    setGated(neutralGated);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      el?.focus();
      el?.setSelectionRange(item.text.length, item.text.length);
    });
  });

  // The only way an item leaves the list. Undo is offered for 6s (hover pauses it).
  const remove = useStableCallback((item: SavedItem) => {
    const index = savedItems.getSnapshot().findIndex((x) => x.id === item.id);
    savedItems.update((list) => list.filter((x) => x.id !== item.id));
    // TickTick, Reminders and the calendar lose it only once Undo has had its chance: a task
    // deleted there and made again would come back without its notes, subtasks and repeats.
    // shortcut: if the page is closed within these seconds the outside copy stays; move the delete to the Mac app if that bites.
    if (!flags.demo) {
      pendingDeletes.current.set(
        item.id,
        setTimeout(() => {
          pendingDeletes.current.delete(item.id);
          removeItemFromCalendar(item).catch(() => {});
          // Until TickTick has let go, a sync in flight would bring the card back for good.
          leaving.current.add(item.id);
          const forget = () => void leaving.current.delete(item.id);
          removeItemFromReminders(item).then(forget, forget);
        }, 8000),
      );
    }
    setAnnouncement(`Deleted ${registry[item.intent].label.toLowerCase()}: ${item.summary}`);
    notify(item.summary, {
      lead: "Deleted",
      id: `deleted-${item.id}`,
      action: {
        label: "Undo",
        onClick: () =>
          savedItems.update((list) => {
            if (list.some((x) => x.id === item.id)) return list;
            const next = [...list];
            next.splice(Math.min(index, next.length), 0, item);
            const waiting = pendingDeletes.current.get(item.id);
            pendingDeletes.current.delete(item.id);
            // Still everywhere it was: nothing to send. Otherwise it's made again.
            if (waiting) clearTimeout(waiting);
            else if (!flags.demo) void sendOut(item, false);
            return next;
          }),
      },
    });
  });

  // The Mac app calls this for the Morph MCP server (mcp/), through ShortcutServer's `POST /api`.
  useEffect(() => {
    if (flags.demo) return;
    const label = (type: CardIntent) => registry[type].label;
    const find = (ids: unknown) => {
      const wanted = z.array(z.number()).min(1).parse(Array.isArray(ids) ? ids : [ids]);
      const items = savedItems.getSnapshot();
      const found = wanted.map((id) => items.find((x) => x.id === id));
      const missing = wanted.filter((_, i) => !found[i]);
      if (missing.length) throw new Error(`No saved card with id ${missing.join(", ")}`);
      return found as SavedItem[];
    };
    const api = async (action: string, args: Record<string, unknown> = {}): Promise<unknown> => {
      switch (action) {
        case "add":
          return ingest(z.string().trim().min(1).parse(args.text), toObsidian);
        case "preview": {
          // The card `add` would save, without saving it.
          const text = z.string().trim().min(1).parse(args.text);
          const { intent, gated, summary } = await pickCard(text);
          const now = Date.now();
          const draft: SavedItem = { id: 0, intent, summary, text, createdAt: now, dueAt: dueAtFor(intent, parseFor(intent, text), now), category: intent === "expense" ? (gated.expenseCategory ?? "other") : null };
          const card = describeItem(draft, label);
          return { type: card.type, label: card.label, summary: card.summary, when: card.when, allDay: card.allDay, category: card.category };
        }
        case "list":
          return listItems(savedItems.getSnapshot(), listFilterSchema.parse(args), label);
        case "update": {
          const [item] = find(args.id);
          return reingest(item, z.string().trim().min(1).parse(args.text), toObsidian);
        }
        case "done": {
          const items = find(args.ids);
          await markDone(items);
          const now = savedItems.getSnapshot();
          return items.map((x) => ({ id: x.id, summary: x.summary, done: Boolean(now.find((y) => y.id === x.id)?.doneAt) || !now.some((y) => y.id === x.id) }));
        }
        case "delete": {
          const items = find(args.ids);
          items.forEach((x) => remove(x));
          return items.map((x) => ({ id: x.id, summary: x.summary, deleted: true }));
        }
        case "expenses":
          return summarizeExpenses(savedItems.getSnapshot());
        default:
          throw new Error(`Unknown action: ${action}`);
      }
    };
    const w = window as unknown as { morphApi?: typeof api };
    // Plain messages for the agent: "id: expected number", not Zod's JSON.
    w.morphApi = (action, args) =>
      api(action, args).catch((e: unknown) => {
        throw e instanceof z.ZodError ? new Error(z.prettifyError(e)) : e;
      });
    return () => {
      delete w.morphApi;
    };
  }, [flags.demo, toObsidian, remove]);

  const pick = (picked: CardIntent) => {
    let t = text;
    if (!t.trim()) {
      t = registry[picked].example;
      setText(t);
    }
    setMem(force(picked, t));
    setGated((g) => (intent === picked ? g : neutralGated));
    setPaletteOpen(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  // Dashed "Add …" chips type their connecting word into the input.
  const draft = useMemo(
    () => ({
      append: (snippet: string) => {
        setText((t) => {
          const base = t.trimEnd();
          // Keep a trailing question mark at the end: "pizza or burgers?" + " or " → "pizza or burgers or ?"
          return base.endsWith("?") ? `${base.slice(0, -1).trimEnd()}${snippet}?` : `${base}${snippet}`;
        });
        requestAnimationFrame(() => {
          const el = inputRef.current;
          if (!el) return;
          el.focus();
          const end = el.value.endsWith("?") ? el.value.length - 1 : el.value.length;
          el.setSelectionRange(end, end);
        });
      },
      setCategory: setPickedCategory,
    }),
    [],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const atEnd = e.currentTarget.selectionStart === text.length;
    if (e.key === "/" && text === "") {
      e.preventDefault();
      setPaletteOpen(true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (ui.kind === "choose") pick(ui.options[chip]);
      else complete();
    } else if (e.key === "Escape") {
      e.preventDefault();
      // In the macOS menu bar app, Esc on an empty input closes the panel (like Spotlight).
      if (text === "" && editingId === null) hideNativePanel();
      reset();
    } else if (e.key === "Tab" && ghost) {
      e.preventDefault();
      setMem(promote(mem));
    } else if (ui.kind === "choose" && atEnd && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      setChip(e.key === "ArrowLeft" ? 0 : 1);
    }
  };

  useEffect(() => {
    savedItems.setEphemeral(flags.demo);
  }, [flags.demo]);

  useDemoScript(flags.demo, flags.loop, {
    getText: () => inputRef.current?.value ?? "",
    setText: (t) => setText(t),
    complete,
    clear: reset,
  });

  // Keep the card in view above the input as it appears and grows, and give the saved list what's left.
  useEffect(() => {
    const card = cardRef.current;
    if (!intent || !card) return;
    // In the Mac panel the island scrolls, not the page.
    const scroller = card.closest(".island-scroll") ?? document.documentElement;
    const reveal = () => scroller.scrollTo({ top: scroller.scrollHeight });
    const fit = () => {
      const height = parseFloat(getComputedStyle(scroller).getPropertyValue("--island-room")) || window.innerHeight;
      const room = height - card.offsetHeight - (dockRef.current?.offsetHeight ?? 0) - LIST_SPACING;
      // Too little for a couple of rows: step aside rather than show a sliver.
      setListRoom(room < LIST_MIN ? 0 : room);
    };
    // Observing reports the first size too, before anything is painted.
    const grow = new ResizeObserver(() => {
      fit();
      requestAnimationFrame(reveal);
    });
    grow.observe(card);
    window.addEventListener("resize", fit);
    return () => {
      grow.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [intent, draftId]);

  // Focus the input on load, and whenever "/" is pressed elsewhere on the page.
  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === "/" && el && !el.closest("input, textarea, [contenteditable], [role=dialog]")) {
        e.preventDefault();
        inputRef.current?.focus();
        if (!inputRef.current?.value) setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <MorphIsland>
      {/*
        The input is first in the DOM (focus order, and the menu bar app focuses the first input)
        but sits at the bottom; the card grows above it, and saved cards above that. In the panel
        the island is tall enough for most cards, so the input stays put as they come and go.
      */}
      <main
        id="main"
        className={cn(
          "mx-auto flex w-full flex-col justify-end gap-3",
          inPanel ? "min-h-[560px] max-w-[572px] pt-6" : "min-h-dvh max-w-[560px] px-4 pt-6 sm:px-0",
        )}
      >
        <h1 className="sr-only">Morph</h1>

        <Dock inPanel={inPanel} ref={dockRef}>
          <div className="bg-popover relative flex h-16 items-center rounded-full ps-6 pe-3 shadow-[var(--shadow-dock)]">
            <div className="relative min-w-0 flex-1">
              <input
                ref={inputRef}
                value={text}
                onChange={(e) => {
                  const v = e.target.value;
                  setText(v);
                  if (!v.trim()) {
                    setMem(initialMemory);
                    setGated(neutralGated);
                  }
                }}
                onKeyDown={onKeyDown}
                aria-label="Type anything"
                aria-describedby="morph-hint"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                className="text-foreground caret-signal relative z-[1] block h-10 w-full bg-transparent pe-3 text-[18px] leading-6 tracking-[-0.015em] outline-none"
              />
              {text === "" && <CyclingPlaceholder />}
            </div>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => (ui.kind === "choose" ? pick(ui.options[chip]) : complete())}
              disabled={!sendLabel}
              aria-label={sendLabel ?? "Add card"}
              className={cn(
                "focus-visible:outline-ring grid size-10 shrink-0 place-items-center rounded-full text-white transition-[background-color,scale] duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 enabled:active:scale-[0.94]",
                sendLabel ? "bg-signal" : "bg-line-strong",
                status === "thinking" && sendLabel && "animate-pulse motion-reduce:animate-none",
              )}
            >
              <ArrowUp className="size-5" strokeWidth={2.5} aria-hidden />
            </button>
          </div>
        </Dock>

        <IntentChips
          options={ui.kind === "choose" ? ui.options : null}
          probabilities={result.intent.probabilities}
          active={chip}
          onPick={pick}
        />

        <FirstRunHint
          show={idle && saved.length === 0 && !flags.demo}
          onTry={(example) => {
            setText(example);
            inputRef.current?.focus();
          }}
        />

        <AnimatePresence initial={false} mode="popLayout">
          {intent && (
            <motion.div
              key={`card-${draftId}`}
              ref={cardRef}
              layoutId={reduce ? undefined : `item-${draftId}`}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 48, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, transition: tween.exit }}
              transition={reduce ? tween.fade : spring.settle}
              className="order-3"
            >
              <GhostPreview ghost={ghost}>
                <DraftContext value={draft}>
                  {meta && (
                    <CardView
                      intent={intent}
                      data={meta.data}
                      signals={gated}
                      readiness={readiness}
                      ghost={ghost}
                      editing={editingId !== null}
                      uid={String(draftId)}
                      edge={ghost ? null : meta.edge}
                    />
                  )}
                </DraftContext>
              </GhostPreview>
            </motion.div>
          )}
        </AnimatePresence>

        <RecentStack room={intent ? listRoom : null} idle={idle} items={listed} flyingId={flyingId} onOpen={reopen} onDelete={remove} />

        {/* Popped out as it fades: still taking up room, it would push the first card's island too tall. */}
        <AnimatePresence initial={false} mode="popLayout">
          {!intent && (
            <motion.div
              key="orb"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: tween.exit }}
              transition={tween.crossfade}
              className="order-1 grid flex-1 place-items-center"
            >
              <ParticleStage shape={orb} dot="#141413" accent="#ff4a1c" className={saved.length ? "h-[150px]" : "h-[280px]"} />
            </motion.div>
          )}
        </AnimatePresence>

        <p id="morph-hint" className="sr-only">
          Type anything. Enter adds the card, Escape clears, Tab keeps a preview, slash opens every card type.
        </p>
        <div role="status" aria-live="polite" className="sr-only">
          {liveMessage}
        </div>
      </main>
      </MorphIsland>

      <IntentPalette open={paletteOpen} onOpenChange={setPaletteOpen} onPick={pick} />
      {(flags.debug || flags.demo) && <LatencyHud {...hud} large={flags.demo} />}
      {flags.debug && <DebugPanel result={result} mem={mem} gated={gated} />}
    </MotionConfig>
  );
}
