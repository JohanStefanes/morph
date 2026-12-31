"use client";

import { AnimatePresence, motion, type MotionValue, useReducedMotion, useTransform } from "motion/react";
import { registry } from "@/components/intents/registry";
import { AnimatedNumber, HeroContext, IconSwap, StageContext } from "@/components/intents/shared";
import { type ComponentType, useCallback, useState } from "react";
import type { BadgeSpec, CardProps } from "@/components/intents/types";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import type { CardIntent } from "@/lib/laya/types";
import { type Hero, type HeroState, turnInto } from "@/lib/hero";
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

type BodyProps = { intent: CardIntent; data: ParsedMap[CardIntent]; signals: GatedSignals };
const ignore = () => {};

const TEXT_SIZE = {
  value: "text-[44px] leading-[48px] tracking-[-0.04em] tabular-nums",
  title: "text-[28px] leading-8 tracking-[-0.03em]",
  note: "text-[22px] leading-7 tracking-[-0.03em]",
};

function HeroValue({ hero }: { hero: Hero }) {
  if ("value" in hero) {
    return (
      <h2 className={cn("font-semibold", TEXT_SIZE.value)}>
        <AnimatedNumber value={hero.value} format={hero.format} />
      </h2>
    );
  }
  return (
    <h2 className={cn("font-semibold text-pretty [overflow-wrap:anywhere]", TEXT_SIZE[hero.size ?? "title"], hero.muted && "text-muted-foreground")}>
      <span lang={hero.lang} role={hero.role} aria-live={hero.role && "off"}>
        {hero.text}
      </span>
    </h2>
  );
}

/** A card's details. They come in with the crossfade around them, so their own entrances only play for fields added later. */
function Details({ intent, data, signals, interactive }: BodyProps & { interactive: boolean }) {
  const Body = registry[intent].Component as ComponentType<CardProps<ParsedMap[CardIntent]>>;
  return (
    <AnimatePresence initial={false}>
      <Body key="details" data={data} signals={signals} interactive={interactive} />
    </AnimatePresence>
  );
}

export function CardView<K extends CardIntent>({ intent, data, signals, readiness, ghost, editing, uid, edge }: Props<K>) {
  const def = registry[intent];
  const reduce = useReducedMotion();
  const Icon = def.headerIcon?.(signals, data) ?? def.icon;
  const label = def.headerLabel?.(signals, data) ?? def.label;
  const badges = def.badges?.(signals, data) ?? [];

  // What the card's own controls hold, for the drawing. Tagged so a new card never starts from the old one's values.
  const [stage, setStage] = useState<{ intent: CardIntent; extra: StageExtra }>({ intent, extra: {} });
  const report = useCallback((extra: StageExtra) => setStage({ intent, extra }), [intent]);
  const extra = stage.intent === intent ? stage.extra : undefined;
  const tone = toneFor(intent, data, extra);
  const shape = shapeFor(intent, data, extra);
  const floatOpacity = useTransform(readiness, [0, 1], [0, 1]);

  // The main value stays put and turns into the next one, whatever card that belongs to.
  const [hero, setHero] = useState<HeroState>({ now: null, was: null, n: 0 });
  const reportHero = useCallback((next: Hero | null) => setHero((s) => turnInto(s, next, intent)), [intent, setHero]);

  // The details crossfade: at most one set is on its way out, however fast the type changes.
  const [body, setBody] = useState<{ now: BodyProps; was: BodyProps | null }>({ now: { intent, data, signals }, was: null });
  if (body.now.intent !== intent || body.now.data !== data || body.now.signals !== signals) {
    setBody({ now: { intent, data, signals }, was: body.now.intent === intent ? body.was : body.now });
  }
  const crossfade = reduce ? tween.fade : tween.swap;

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

        <motion.div layout="position" className="flex flex-col gap-2">
          {(hero.now || hero.was) && (
            <div className={cn("relative", !hero.now && "-mb-2")}>
              {[hero.was, hero.now].map(
                (h) =>
                  h && (
                    <motion.div
                      key={h.n}
                      data-hero={h === hero.now ? "now" : "was"}
                      aria-hidden={h !== hero.now || undefined}
                      // The first one arrives with the card.
                      initial={h.n > 1 && { opacity: 0 }}
                      animate={{ opacity: h === hero.now ? 1 : 0 }}
                      transition={crossfade}
                      onAnimationComplete={() => {
                        if (h !== hero.now) setHero((s) => (s.was?.n === h.n ? { ...s, was: null } : s));
                      }}
                      className={h === hero.now ? undefined : "pointer-events-none absolute inset-x-0 top-0"}
                    >
                      <HeroValue hero={h.hero} />
                    </motion.div>
                  ),
              )}
            </div>
          )}
          <div className="relative">
            {[body.was, body.now].map(
              (b) =>
                b && (
                  <motion.div
                    key={b.intent}
                    data-body={b === body.now ? "now" : "was"}
                    aria-hidden={b !== body.now || undefined}
                    inert={b !== body.now || undefined}
                    initial={body.was !== null && { opacity: 0 }}
                    animate={{ opacity: b === body.now ? 1 : 0 }}
                    transition={crossfade}
                    onAnimationComplete={() => {
                      if (b !== body.now) setBody((s) => (s.was === b ? { ...s, was: null } : s));
                    }}
                    className={b === body.now ? undefined : "pointer-events-none absolute inset-0 overflow-hidden"}
                  >
                    <StageContext value={b === body.now ? report : ignore}>
                      <HeroContext value={b === body.now ? reportHero : ignore}>
                        <Details {...b} interactive={!ghost && b === body.now} />
                      </HeroContext>
                    </StageContext>
                  </motion.div>
                ),
            )}
          </div>
        </motion.div>

        {/* Taller details are laid out at once while this row is still on its way down: it covers them, and all below it, until it arrives. */}
        <motion.div
          layout="position"
          data-footer
          className="relative z-10 flex min-h-8 flex-wrap items-center justify-between gap-2 bg-inherit before:absolute before:-inset-x-6 before:top-0 before:-z-10 before:h-[100vh] before:bg-inherit"
        >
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
