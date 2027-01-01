"use client";

import { Bell, Check, ChevronRight, CircleCheck, Download, Search, Upload, Wallet, X } from "lucide-react";
import { AnimatePresence, motion, type MotionStyle, useReducedMotion } from "motion/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { registry, summaryOf } from "@/components/intents/registry";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateTime } from "@/lib/actions";
import { downloadText } from "@/lib/actions/download";
import { markDone } from "@/lib/actions/markDone";
import { spring, tween } from "@/lib/motion";
import { notify } from "@/lib/notify";
import { parseFor } from "@/lib/parse";
import { exportItems, mergeImported, parseImport, refOf, type SavedItem, savedItems } from "@/lib/savedItems";
import { toneFor } from "@/lib/stage/tones";
import { type TimelineEntry, type TimelineGroup, timeline } from "@/lib/timeline";
import { cn } from "@/lib/utils";
import { CardActions } from "./CardActions";
import { ExpenseSummary } from "./ExpenseSummary";

/** The search box appears once the list is long enough to need it. */
const SEARCH_FROM = 5;

const GROUP_LABEL: Record<TimelineGroup, string> = { overdue: "Overdue", next: "Next", anytime: "No date", past: "Past & done" };

/** Whether "Overdue" is expanded, remembered on this device. Folded by default. */
const OVERDUE_OPEN_KEY = "morph:overdue-open";

/** Goals live on their own tab, apart from everything else; the open tab is remembered on this device. */
type Tab = "tasks" | "goals";
const TAB_KEY = "morph:saved-tab";
const tabOf = (item: SavedItem): Tab => (item.intent === "goal" ? "goals" : "tasks");

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/** Saved cards. They stay until deleted; each row reopens its card for editing. */
export const RecentStack = memo(function RecentStack({
  items,
  room,
  idle,
  flyingId,
  onOpen,
  onDelete,
}: {
  items: SavedItem[];
  /** The height left above the card being typed (px); 0 hides the list, null means no card. */
  room: number | null;
  /** Nothing is being typed: the empty list may offer Import. */
  idle: boolean;
  /** The row arriving from the shell via the shared layoutId; it flies instead of fading. */
  flyingId: number | null;
  onOpen: (item: SavedItem) => void;
  onDelete: (item: SavedItem) => void;
}) {
  const reduce = useReducedMotion();
  const [query, setQuery] = useState("");
  const [expensesOpen, setExpensesOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTabState] = useState<Tab>(() => {
    try {
      return localStorage.getItem(TAB_KEY) === "goals" ? "goals" : "tasks";
    } catch {
      return "tasks";
    }
  });
  const setTab = (next: Tab) => {
    setTabState(next);
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Blocked storage: it just won't be remembered.
    }
  };
  // A card just completed lands on its own tab, so it's never saved out of sight.
  const flyingTab = items.find((x) => x.id === flyingId);
  const [seenFlying, setSeenFlying] = useState(flyingId);
  if (seenFlying !== flyingId) {
    setSeenFlying(flyingId);
    if (flyingTab && tabOf(flyingTab) !== tab) setTab(tabOf(flyingTab));
  }
  const counts = { tasks: items.filter((x) => tabOf(x) === "tasks").length, goals: items.filter((x) => tabOf(x) === "goals").length };

  const q = fold(query.trim());
  const shown = useMemo(
    () =>
      items.filter((x) => tabOf(x) === tab && (!q || fold(`${summaryOf(x)} ${x.text} ${registry[x.intent].label}`).includes(q))),
    [items, q, tab],
  );
  // Re-sort every minute so cards move to "Past" once they're over.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const entries = useMemo(() => timeline(shown, now), [shown, now]);
  const grouped = new Set(entries.map((e) => e.group)).size > 1;
  const overdue = entries.filter((e) => e.group === "overdue").map((e) => e.item);
  const [overdueOpen, setOverdueOpen] = useState(() => {
    try {
      return localStorage.getItem(OVERDUE_OPEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggleOverdue = () => {
    setOverdueOpen(!overdueOpen);
    try {
      localStorage.setItem(OVERDUE_OPEN_KEY, overdueOpen ? "0" : "1");
    } catch {
      // Blocked storage: it just won't be remembered.
    }
  };
  // A search shows every match, folded or not.
  const showOverdue = overdueOpen || q !== "";
  // "All done" checks tasks off in TickTick too and can't be undone, so the first click only arms it.
  const [confirmAll, setConfirmAll] = useState(false);
  useEffect(() => {
    if (!confirmAll) return;
    const t = setTimeout(() => setConfirmAll(false), 4000);
    return () => clearTimeout(t);
  }, [confirmAll]);
  const allDone = () => {
    if (!confirmAll) return setConfirmAll(true);
    setConfirmAll(false);
    void markDone(overdue);
  };
  const hasExpenses = items.some((x) => x.intent === "expense");

  const exportAll = () => {
    const all = savedItems.getSnapshot();
    downloadText(`morph-${new Date().toISOString().slice(0, 10)}.json`, "application/json", exportItems(all));
    notify(`${all.length} ${all.length === 1 ? "card" : "cards"}`, { lead: "Exported" });
  };

  const importFile = async (file: File) => {
    try {
      const { items: incoming, skipped } = parseImport(await file.text());
      let added = 0;
      savedItems.update((list) => {
        const merged = mergeImported(list, incoming);
        added = merged.added;
        return merged.list;
      });
      const extra = [incoming.length - added > 0 && `${incoming.length - added} already here`, skipped > 0 && `${skipped} unreadable`].filter(Boolean).join(", ");
      notify(`${added} ${added === 1 ? "card" : "cards"}${extra ? ` (${extra})` : ""}`, { lead: "Imported" });
    } catch (e) {
      notify(e instanceof Error ? e.message : "Couldn't read that file", { lead: "Import failed" });
    }
  };

  return (
    <>
      <AnimatePresence initial={false}>
        {items.length > 0 && (
          <motion.section
            key="saved"
            aria-label="Saved"
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: tween.exit }}
            transition={reduce ? tween.fade : spring.settle}
            // Same surface as the input shell; rows inside sit 8px in, so their radius is 28 − 8 = 20.
            layoutScroll
            style={{ "--list-room": room === null ? "100dvh" : `${room}px` } as MotionStyle}
            // Hidden, it keeps its scroll position and gives back its gap.
            className={cn(
              "order-2 flex max-h-[min(46dvh,420px,var(--list-room))] in-[[data-shell=panel]]:max-h-[min(300px,var(--list-room))] flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-shell bg-card px-2 shadow-[var(--shadow-rest)]",
              room === 0 && "invisible -mb-3",
            )}
          >
            <div className="sticky top-0 z-10 -mx-2 flex items-center gap-1 bg-card px-3 pt-2 pb-1">
              <div role="tablist" aria-label="Saved cards" className="flex shrink-0 items-center gap-0.5 rounded-lg bg-secondary p-0.5">
                {(["tasks", "goals"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={cn(
                      "flex h-8 items-center gap-1 rounded-md px-2.5 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-ring",
                      tab === t ? "bg-card text-foreground shadow-[var(--shadow-rest)]" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t === "tasks" ? "Tasks" : "Goals"}
                    <span className="tabular-nums opacity-60">{counts[t]}</span>
                  </button>
                ))}
              </div>
              {counts[tab] >= SEARCH_FROM ? (
                <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-muted-foreground focus-within:bg-secondary">
                  <Search className="size-4 shrink-0" aria-hidden />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                    placeholder={`Search ${counts[tab]} ${tab}`}
                    aria-label="Search saved cards"
                    className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
                  />
                </label>
              ) : (
                <span className="flex-1" />
              )}
              {hasExpenses && (
                <ToolbarButton label="Expense summary" onClick={() => setExpensesOpen(true)}>
                  <Wallet />
                </ToolbarButton>
              )}
              <ToolbarButton label="Export all cards (JSON)" onClick={exportAll}>
                <Download />
              </ToolbarButton>
              <ToolbarButton label="Import cards" onClick={() => fileRef.current?.click()}>
                <Upload />
              </ToolbarButton>
            </div>

            {shown.length === 0 && (
              <p className="px-3 py-4 text-[14px] text-muted-foreground">
                {q
                  ? `No ${tab} match “${query.trim()}”.`
                  : tab === "goals"
                    ? "Nothing you're pursuing yet. Type “goal:” and what you're after, like “goal: start art dealing”. Add numbers to track progress: “goal: read 12 books, 4 done”."
                    : "No tasks yet."}
              </p>
            )}

            <AnimatePresence initial={false}>
              {entries.flatMap((entry, i) => [
                entry.group !== entries[i - 1]?.group &&
                  (entry.group === "overdue" ? (
                    <motion.div
                      key="group-overdue"
                      layout="position"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0, transition: tween.exit }}
                      className="flex items-center gap-1 pe-1"
                    >
                      <button
                        type="button"
                        onClick={toggleOverdue}
                        aria-expanded={showOverdue}
                        className="flex h-8 min-w-0 flex-1 items-center gap-1 rounded-lg ps-2 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <ChevronRight className={cn("size-3.5 transition-transform duration-150", showOverdue && "rotate-90")} aria-hidden />
                        {GROUP_LABEL.overdue}
                        <span className="tabular-nums">· {overdue.length}</span>
                      </button>
                      <Button type="button" size="xs" variant="ghost" className="text-muted-foreground hover:text-foreground" onClick={allDone}>
                        <CircleCheck /> {confirmAll ? `Check off all ${overdue.length}?` : "All done"}
                      </Button>
                    </motion.div>
                  ) : (
                    grouped && (
                      <motion.h3
                        key={`group-${entry.group}`}
                        layout="position"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0, transition: tween.exit }}
                        className={cn("px-3 pb-1 text-[12px] font-medium text-muted-foreground", i > 0 && "pt-3")}
                      >
                        {GROUP_LABEL[entry.group]}
                      </motion.h3>
                    )
                  )),
                (entry.group !== "overdue" || showOverdue) && (
                  <Row key={entry.item.id} entry={entry} flying={entry.item.id === flyingId} onOpen={onOpen} onDelete={onDelete} />
                ),
              ])}
            </AnimatePresence>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Import stays available even with an empty list (e.g. on a new machine). */}
      {items.length === 0 && idle && (
        <div className="order-6 flex justify-center">
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => fileRef.current?.click()}>
            <Upload /> Import cards
          </Button>
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = "";
        }}
      />
      <ExpenseSummary items={items} open={expensesOpen} onOpenChange={setExpensesOpen} />
    </>
  );
});

const Row = memo(function Row({
  entry,
  flying,
  onOpen,
  onDelete,
}: {
  entry: TimelineEntry;
  flying: boolean;
  onOpen: (item: SavedItem) => void;
  onDelete: (item: SavedItem) => void;
}) {
  const { item, group, when, hasTime } = entry;
  const past = group === "past";
  const reduce = useReducedMotion();
  // Actions re-parse the card, so they only mount while the row is hovered or focused.
  const [active, setActive] = useState(false);
  const def = registry[item.intent];
  const Icon = def.icon;
  const tone = useMemo(() => toneFor(item.intent, parseFor(item.intent, item.text, { ref: refOf(item) })), [item]);
  const pending = item.dueAt && !item.firedAt && !item.doneAt ? new Date(item.dueAt) : null;
  // Checked off in TickTick: the whole card, or some of a checklist's items.
  const done = Boolean(item.doneAt);
  const partlyDone = !done && item.doneItems?.length ? `${item.doneItems.length} done` : null;
  const summary = useMemo(() => summaryOf(item), [item]);
  const data = useMemo(() => (active ? parseFor(item.intent, item.text, { ref: refOf(item) }) : null), [active, item]);

  return (
    <motion.div
      layoutId={reduce ? undefined : `item-${item.id}`}
      layout="position"
      // Rows restored by Undo fade in where they were; the completed card flies in instead.
      initial={reduce ? { opacity: 0 } : flying ? false : { opacity: 0, y: -4, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, filter: "blur(4px)", transition: tween.exit }}
      transition={reduce ? tween.fade : spring.morph}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setActive(false);
      }}
      className="group relative flex items-center rounded-xl transition-[background-color] duration-150 ease-out hover:bg-secondary focus-within:bg-secondary"
    >
      <motion.button
        type="button"
        whileTap={reduce ? undefined : { scale: 0.96 }}
        onClick={() => onOpen(item)}
        aria-label={`Edit ${def.label.toLowerCase()}: ${summary}${done ? " (done)" : ""}`}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl py-2 ps-2 pe-11 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {/* The tile wears the card's colours. What's over reads through the tile fading, never through the text. */}
        <span
          className="grid size-10 shrink-0 place-items-center rounded-md shadow-[inset_0_0_0_1px_var(--swatch-outline)] transition-opacity duration-150 group-hover:opacity-100"
          style={{ backgroundColor: tone.bg, color: tone.dot, opacity: past ? 0.45 : undefined }}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 text-[15px] leading-[22px] text-pretty break-words",
            done ? "text-muted-foreground line-through" : past ? "text-ink-2" : "text-foreground",
          )}
        >
          {summary}
        </span>
        <span className={cn("shrink-0 text-[13px] font-medium text-muted-foreground transition-opacity", active && "opacity-0")}>
          {done ? (
            <span className="flex items-center gap-1" title="Checked off">
              <Check className="size-3.5" aria-hidden />
              Done
            </span>
          ) : partlyDone ? (
            <span title="Checked off in TickTick">{partlyDone}</span>
          ) : pending ? (
            <span className="flex items-center gap-1 text-brand" title="Will alert">
              <Bell className="size-3.5" aria-hidden />
              {item.intent === "timer" ? pending.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : formatDateTime(pending)}
            </span>
          ) : when && !past ? (
            <span title={item.tickTick?.list ?? def.label}>{formatDateTime(when, hasTime)}</span>
          ) : (
            (item.tickTick?.list ?? def.label)
          )}
        </span>
      </motion.button>
      {active && data && (
        <div className="absolute end-11 flex items-center rounded-lg bg-secondary ps-1">
          <CardActions intent={item.intent} data={data} summary={summary} uid={String(item.id)} item={item} />
        </div>
      )}
      <button
        type="button"
        onClick={() => onDelete(item)}
        aria-label={`Delete ${def.label.toLowerCase()}: ${summary}`}
        className="absolute end-1 grid size-10 place-items-center rounded-md text-muted-foreground transition-[opacity,color,scale] duration-150 ease-out hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.96] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100"
      >
        <X className="size-4" aria-hidden />
      </button>
    </motion.div>
  );
});

function ToolbarButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={label} className="text-muted-foreground hover:text-foreground" onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
