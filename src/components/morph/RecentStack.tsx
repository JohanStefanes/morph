"use client";

import { Bell, Download, Search, Upload, Wallet, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { registry } from "@/components/intents/registry";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateTime } from "@/lib/actions";
import { downloadText } from "@/lib/actions/download";
import { spring, tween } from "@/lib/motion";
import { notify } from "@/lib/notify";
import { parseFor } from "@/lib/parse";
import { exportItems, mergeImported, parseImport, type SavedItem, savedItems } from "@/lib/savedItems";
import { toneFor } from "@/lib/stage/tones";
import { cn } from "@/lib/utils";
import { CardActions } from "./CardActions";
import { ExpenseSummary } from "./ExpenseSummary";

/** The search box appears once the list is long enough to need it. */
const SEARCH_FROM = 5;

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/** Saved cards. They stay until deleted; each row reopens its card for editing. */
export function RecentStack({
  items,
  idle,
  flyingId,
  onOpen,
  onDelete,
}: {
  items: SavedItem[];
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

  const q = fold(query.trim());
  const shown = useMemo(
    () => (q ? items.filter((x) => fold(`${x.summary} ${x.text} ${registry[x.intent].label}`).includes(q)) : items),
    [items, q],
  );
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
            className="order-2 flex max-h-[min(46dvh,420px)] flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-shell bg-card px-2 shadow-[var(--shadow-rest)]"
          >
            <div className="sticky top-0 z-10 -mx-2 flex items-center gap-1 bg-card px-3 pt-2 pb-1">
              {items.length >= SEARCH_FROM ? (
                <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-muted-foreground focus-within:bg-secondary">
                  <Search className="size-4 shrink-0" aria-hidden />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                    placeholder={`Search ${items.length} cards`}
                    aria-label="Search saved cards"
                    className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
                  />
                </label>
              ) : (
                <span className="flex-1 px-2 text-[15px] font-semibold tracking-[-0.02em] text-foreground">Saved</span>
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

            {shown.length === 0 && <p className="px-3 py-4 text-[14px] text-muted-foreground">No cards match “{query.trim()}”.</p>}

            <AnimatePresence initial={false}>
              {shown.map((item, i) => (
                <Row key={item.id} item={item} index={i} flying={item.id === flyingId} onOpen={onOpen} onDelete={onDelete} />
              ))}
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
}

function Row({
  item,
  index,
  flying,
  onOpen,
  onDelete,
}: {
  item: SavedItem;
  index: number;
  flying: boolean;
  onOpen: (item: SavedItem) => void;
  onDelete: (item: SavedItem) => void;
}) {
  const reduce = useReducedMotion();
  // Actions re-parse the card, so they only mount while the row is hovered or focused.
  const [active, setActive] = useState(false);
  const def = registry[item.intent];
  const Icon = def.icon;
  const tone = useMemo(() => toneFor(item.intent, parseFor(item.intent, item.text, { ref: new Date(item.createdAt) })), [item]);
  const pending = item.dueAt && !item.firedAt ? new Date(item.dueAt) : null;
  const data = useMemo(() => (active ? parseFor(item.intent, item.text, { ref: new Date(item.createdAt) }) : null), [active, item]);

  return (
    <motion.div
      layoutId={reduce ? undefined : `item-${item.id}`}
      layout="position"
      // Rows restored by Undo fade in where they were; the completed card flies in instead.
      initial={reduce ? { opacity: 0 } : flying ? false : { opacity: 0, y: -4, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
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
        aria-label={`Edit ${def.label.toLowerCase()}: ${item.summary}`}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl py-2 ps-2 pe-11 text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {/* The tile wears the card's colours. */}
        <span
          className="grid size-10 shrink-0 place-items-center rounded-md shadow-[inset_0_0_0_1px_var(--swatch-outline)]"
          style={{ backgroundColor: tone.bg, color: tone.dot }}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <span className={cn("min-w-0 flex-1 text-[15px] leading-[22px] text-pretty break-words", index === 0 ? "text-foreground" : "text-ink-2")}>
          {item.summary}
        </span>
        <span className={cn("shrink-0 text-[13px] font-medium text-muted-foreground transition-opacity", active && "opacity-0")}>
          {pending ? (
            <span className="flex items-center gap-1 text-brand" title="Will alert">
              <Bell className="size-3.5" aria-hidden />
              {item.intent === "timer" ? pending.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : formatDateTime(pending)}
            </span>
          ) : (
            def.label
          )}
        </span>
      </motion.button>
      {active && data && (
        <div className="absolute end-11 flex items-center rounded-lg bg-secondary ps-1">
          <CardActions intent={item.intent} data={data} summary={item.summary} uid={String(item.id)} item={item} />
        </div>
      )}
      <button
        type="button"
        onClick={() => onDelete(item)}
        aria-label={`Delete ${def.label.toLowerCase()}: ${item.summary}`}
        className="absolute end-1 grid size-10 place-items-center rounded-md text-muted-foreground transition-[opacity,color,scale] duration-150 ease-out hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.96] [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100"
      >
        <X className="size-4" aria-hidden />
      </button>
    </motion.div>
  );
}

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
