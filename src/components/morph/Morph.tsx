"use client";

import { ArrowUp } from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useReducedMotion, useSpring } from "motion/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { registry } from "@/components/intents/registry";
import { useDemoScript } from "@/hooks/useDemoScript";
import { useIntent } from "@/hooks/useIntent";
import { activeIntent, type DecideMemory, decide, force, initialMemory, promote } from "@/lib/decide";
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
import { ParticleStage } from "./ParticleStage";
import { RecentStack } from "./RecentStack";
import { newId, type SavedItem, savedItems } from "@/lib/savedItems";
import { notify } from "@/lib/notify";
import { dueAtFor, ensurePermission, useAlerts } from "@/lib/alerts";
import { sendToObsidian, useObsidian } from "@/lib/obsidianClient";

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

/** Everything about the current card that isn't the typed data itself. */
function derive<K extends CardIntent>(intent: K, text: string, signals: GatedSignals) {
  const data = parseFor(intent, text, { colorMood: signals.colorMood });
  const def = registry[intent];
  return {
    edge: def.edge?.(signals, data) ?? null,
    summary: def.summary(data),
    completeness: parsers[intent].complete(data),
    tone: toneFor(intent, data),
  };
}

function IntentCard<K extends CardIntent>(props: {
  intent: K;
  text: string;
  signals: GatedSignals;
  readiness: ReturnType<typeof useSpring>;
  ghost: boolean;
  editing: boolean;
  uid: string;
  edge: string | null;
}) {
  const { intent, text, signals } = props;
  const data = useMemo(() => parseFor(intent, text, { colorMood: signals.colorMood }), [intent, text, signals.colorMood]);
  return <CardView {...props} data={data} />;
}

export function Morph() {
  const flags = useSearchFlags();
  const reduce = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const [text, setText] = useState("");
  const { result, resultText, status, hud } = useIntent(text);

  const [mem, setMem] = useState<DecideMemory>(initialMemory);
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

  // Fold each new result into the calm UI state (decide + signal gating).
  if (seen !== result) {
    setSeen(result);
    const next = decide(mem, result, resultText);
    const nextIntent = activeIntent(next.ui);
    const prevIntent = activeIntent(mem.ui);
    setMem(next);
    setGated(
      nextIntent ? gateSignals(prevIntent === nextIntent ? gated : neutralGated, result, registry[nextIntent].signals) : neutralGated,
    );
    if (next.ui.kind === "choose" && mem.ui.kind !== "choose") setChip(0);
  }

  const ui = mem.ui;
  const intent = activeIntent(ui);
  const ghost = ui.kind === "ghost";
  const meta = useMemo(() => (intent ? derive(intent, text, gated) : null), [intent, text, gated]);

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

  // Announce commits (and completions) for screen readers.
  const committedIntent = ui.kind === "committed" ? ui.intent : null;
  const liveMessage = committedIntent ? `Showing ${registry[committedIntent].label.toLowerCase()} card` : announcement;

  // The page picks up a breath of the card's colour.
  const glow = meta && !ghost ? meta.tone : null;
  useEffect(() => {
    const page = document.body.style;
    if (glow) page.setProperty("--page", `color-mix(in oklab, ${glow.bg} ${glow.ink === "#ffffff" ? 6 : 16}%, var(--background))`);
    else page.removeProperty("--page");
  }, [glow]);

  const idle = !intent && ui.kind !== "choose";
  /** What the send button does right now; null while there's nothing to add. */
  const sendLabel =
    ui.kind === "choose"
      ? `Use ${registry[ui.options[chip]].label.toLowerCase()}`
      : intent && text.trim()
        ? `${editingId !== null ? "Save" : "Add"} ${registry[intent].label.toLowerCase()}`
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
    }
  };

  const complete = (): boolean => {
    const target: CardIntent | null =
      ui.kind === "committed" || ui.kind === "ghost" ? ui.intent : ui.kind === "choose" ? ui.options[chip] : null;
    if (!target || !text.trim()) return false;
    const { summary } = derive(target, text, gated);
    const now = Date.now();
    // Reminders and timers alert when due; the expense category isn't in the text, so keep it.
    const extras = {
      dueAt: dueAtFor(target, parseFor(target, text), now),
      firedAt: null,
      category: target === "expense" ? (pickedCategory ?? gated.expenseCategory ?? "other") : null,
    };
    if (extras.dueAt && !flags.demo) void ensurePermission();
    let saved: SavedItem;
    if (editingId !== null) {
      // Save edits in place, keeping the item's position in the list.
      const prev = savedItems.getSnapshot().find((x) => x.id === editingId);
      saved = { ...(prev ?? { id: editingId, createdAt: now }), intent: target, summary, text, ...extras };
      savedItems.update((list) => list.map((x) => (x.id === editingId ? saved : x)));
      setAnnouncement(`Updated ${registry[target].label.toLowerCase()}: ${summary}`);
    } else {
      saved = { id: draftId, intent: target, summary, text, createdAt: now, ...extras };
      savedItems.update((list) => (flags.demo ? [saved, ...list].slice(0, 9) : [saved, ...list])); // demo list is in-memory
      setAnnouncement(`Added ${registry[target].label.toLowerCase()}: ${summary}`);
    }
    if (obsidian.enabled && obsidian.autosave && !flags.demo && !saved.obsidianAt) {
      sendToObsidian(saved, registry[target].label).catch((e: Error) => notify(e.message, { lead: "Obsidian" }));
    }
    setFlyingId(editingId ?? draftId);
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
  const reopen = (item: SavedItem) => {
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
  };

  // The only way an item leaves the list. Undo is offered for 6s (hover pauses it).
  const remove = (item: SavedItem) => {
    const index = savedItems.getSnapshot().findIndex((x) => x.id === item.id);
    savedItems.update((list) => list.filter((x) => x.id !== item.id));
    setAnnouncement(`Deleted ${registry[item.intent].label.toLowerCase()}: ${item.summary}`);
    notify(item.summary, {
      lead: "Deleted",
      id: "deleted",
      action: {
        label: "Undo",
        onClick: () =>
          savedItems.update((list) => {
            if (list.some((x) => x.id === item.id)) return list;
            const next = [...list];
            next.splice(Math.min(index, next.length), 0, item);
            return next;
          }),
      },
    });
  };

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

  // Keep the card in view above the input as it appears and grows.
  useEffect(() => {
    const card = cardRef.current;
    if (!intent || !card) return;
    const reveal = () => window.scrollTo({ top: document.documentElement.scrollHeight });
    reveal();
    const grow = new ResizeObserver(reveal);
    grow.observe(card);
    return () => grow.disconnect();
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
      {/*
        The input is first in the DOM (focus order, and the menu bar app focuses the first input)
        but sits at the bottom; the card grows above it, and saved cards above that.
      */}
      <main id="main" className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col justify-end gap-3 px-4 pt-6 sm:px-0">
        <h1 className="sr-only">Morph</h1>

        <div
          style={{ backgroundImage: "linear-gradient(to top, var(--page) 60%, transparent)" }}
          className="sticky bottom-0 z-20 order-last -mx-4 px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        >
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
        </div>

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
                  <IntentCard
                    intent={intent}
                    text={text}
                    signals={gated}
                    readiness={readiness}
                    ghost={ghost}
                    editing={editingId !== null}
                    uid={String(draftId)}
                    edge={ghost ? null : (meta?.edge ?? null)}
                  />
                </DraftContext>
              </GhostPreview>
            </motion.div>
          )}
        </AnimatePresence>

        <RecentStack idle={idle} items={saved.filter((x) => x.id !== editingId)} flyingId={flyingId} onOpen={reopen} onDelete={remove} />

        <AnimatePresence initial={false}>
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

      <IntentPalette open={paletteOpen} onOpenChange={setPaletteOpen} onPick={pick} />
      <LatencyHud {...hud} large={flags.demo} />
      {flags.debug && <DebugPanel result={result} mem={mem} gated={gated} />}
    </MotionConfig>
  );
}
