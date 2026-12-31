"use client";

import { AnimatePresence, motion, type MotionValue, useReducedMotion, useTransform } from "motion/react";
import { registry } from "@/components/intents/registry";
import { IconSwap, StageContext } from "@/components/intents/shared";
import { useCallback, useState } from "react";
import type { BadgeSpec } from "@/components/intents/types";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import type { CardIntent } from "@/lib/laya/types";
import { spring, tween } from "@/lib/motion";
import type { ParsedMap } from "@/lib/parse";
import type { GatedSignals } from "@/lib/signals";
import { shapeFor, type StageExtra } from "@/lib/stage/shapes";
import { toneFor, toneVars } from "@/lib/stage/tones";
import { cn } from "@/lib/utils";
import { CardActions } from "./CardActions";
import { ParticleStage } from "./ParticleStage";

/** Cards with a lot underneath get a shorter drawing, so the whole card fits the menu bar panel. */
const STAGE_HEIGHT: Partial<Record<CardIntent, string>> = { todo: "h-[132px]", event: "h-[168px]", color: "h-[168px]", poll: "h-[168px]" };

type Props<K extends CardIntent> = {
  intent: K;
  data: ParsedMap[K];
  signals: GatedSignals;
  readiness: MotionValue<number>;
  ghost: boolean;
  /** Reopened from the saved list: Enter saves, Esc cancels. */
  editing?: boolean;
  /** The card's id, shared with its saved row (calendar UID). */
  uid: string;
  /** A signal colour down the left side, e.g. for an urgent reminder. */
  edge: string | null;
};

export function CardView<K extends CardIntent>({ intent, data, signals, readiness, ghost, editing, uid, edge }: Props<K>) {
  const def = registry[intent];
  const reduce = useReducedMotion();
  const Icon = def.headerIcon?.(signals, data) ?? def.icon;
  const label = def.headerLabel?.(signals, data) ?? def.label;
  const badges = def.badges?.(signals, data) ?? [];
  const Body = def.Component;

  // What the card's own controls hold, for the drawing. Tagged so a new card never starts from the old one's values.
  const [stage, setStage] = useState<{ intent: CardIntent; extra: StageExtra }>({ intent, extra: {} });
  const report = useCallback((extra: StageExtra) => setStage({ intent, extra }), [intent]);
  const extra = stage.intent === intent ? stage.extra : undefined;
  const tone = toneFor(intent, data, extra);
  const shape = shapeFor(intent, data, extra);
  const floatOpacity = useTransform(readiness, [0, 1], [0, 1]);

  return (
    <StageContext value={report}>
      <motion.div
        layout
        transition={reduce ? tween.fade : spring.morph}
        style={{ ...toneVars(intent, tone), borderRadius: 32 }}
        data-card={intent}
        className="relative flex flex-col gap-4 overflow-hidden px-6 pt-5 pb-5 shadow-[var(--shadow-rest)] transition-[background-color,color] duration-500 ease-out"
      >
        <motion.div
          aria-hidden
          style={{ opacity: floatOpacity, borderRadius: 32 }}
          className="pointer-events-none absolute inset-0 shadow-[var(--shadow-float)]"
        />
        <AnimatePresence initial={false}>
          {edge && (
            <motion.div
              key="edge"
              aria-hidden
              className="absolute top-0 bottom-0 left-0 z-10 w-1 origin-top"
              style={{ backgroundColor: edge }}
              initial={reduce ? { opacity: 0 } : { scaleY: 0 }}
              animate={reduce ? { opacity: 1 } : { scaleY: 1 }}
              exit={reduce ? { opacity: 0 } : { scaleY: 0, transition: tween.exit }}
              transition={reduce ? tween.fade : spring.settle}
            />
          )}
        </AnimatePresence>

        {/* The drawing. The label and badges sit over its corners. */}
        <motion.div layout="position" className="relative -mx-6 -mt-5">
          <ParticleStage
            shape={shape}
            dot={tone.dot}
            accent={tone.accent}
            stars={tone.stars}
            className={STAGE_HEIGHT[intent] ?? "h-[196px]"}
          />
          <div className="absolute inset-x-6 top-5 flex items-start gap-2">
            <span className="text-muted-foreground flex items-center gap-1.5 text-[13px] leading-6 font-medium">
              <IconSwap icon={Icon} iconClassName="size-4" />
              {label}
            </span>
            <div className="ms-auto flex items-center gap-1.5">
              <AnimatePresence initial={false} mode="popLayout">
                {badges.map((b) => (
                  <SignalBadge key={b.id} badge={b} />
                ))}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>

        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={intent}
            layout="position"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
            exit={
              reduce ? { opacity: 0, transition: tween.exit } : { opacity: 0, scale: 0.98, filter: "blur(4px)", transition: tween.exit }
            }
            transition={reduce ? tween.fade : { ...spring.settle, delay: 0.04 }}
          >
            <Body data={data} signals={signals} interactive={!ghost} />
          </motion.div>
        </AnimatePresence>

        <motion.div layout="position" className="flex min-h-8 flex-wrap items-center justify-between gap-2">
          {ghost ? (
            <span className="text-muted-foreground flex items-center gap-1.5 text-[13px] font-medium">
              <Kbd>Tab</Kbd> to keep as {def.label.toLowerCase()}
            </span>
          ) : (
            <>
              <span className="text-muted-foreground flex items-center gap-1.5 text-[13px] font-medium">
                <Kbd>Esc</Kbd> {editing ? "to cancel" : "to clear"}
              </span>
              <CardActions intent={intent} data={data} summary={def.summary(data)} uid={uid} className="-me-2" />
            </>
          )}
        </motion.div>
      </motion.div>
    </StageContext>
  );
}

function SignalBadge({ badge }: { badge: BadgeSpec }) {
  const reduce = useReducedMotion();
  const Icon = badge.icon;
  return (
    <motion.span
      layout="position"
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(2px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(2px)" }}
      transition={reduce ? tween.fade : spring.snappy}
    >
      <Badge
        variant="outline"
        className={cn(
          "text-ink-2 h-6 gap-1 rounded-full px-2 text-[12px] font-medium [&>svg]:size-3.5!",
          badge.tone === "caution" && "border-caution/40 bg-caution/15 text-caution-text",
          badge.tone === "brand" && "border-brand/30 bg-brand-soft text-brand",
        )}
      >
        {Icon && <Icon aria-hidden />}
        {badge.label}
      </Badge>
    </motion.span>
  );
}
