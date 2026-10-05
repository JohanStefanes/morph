"use client";

import { AnimatePresence, motion, type MotionValue, useReducedMotion, useTransform } from "motion/react";
import type { ReactNode } from "react";
import { spring, tween } from "@/lib/motion";

/**
 * The shell. Never unmounted, so its size and radius animate between states.
 * Readiness (0..1 spring) lifts it and fades in a float shadow — both on
 * transform/opacity only; the shadow lives on its own layer.
 *
 * The edges don't stop at a hard line: a blurred aura behind the shell bleeds
 * into the page, and the accent edge washes in from the side instead of a stripe.
 * Both take the card's edge color, so the screen itself shifts as the card morphs.
 */
export function MorphContainer({
  readiness,
  edge,
  children,
}: {
  readiness: MotionValue<number>;
  edge: string | null;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const lift = useTransform(readiness, [0, 1], [0, reduce ? 0 : -2]);
  const floatOpacity = useTransform(readiness, [0, 1], [0, 1]);
  const auraOpacity = useTransform(readiness, [0, 1], [0.55, 1]);
  const auraScale = useTransform(readiness, [0, 1], [0.96, reduce ? 0.96 : 1.04]);
  const transition = reduce ? tween.fade : spring.morph;

  return (
    <motion.div style={{ y: lift }} className="relative isolate">
      {/* Aura: a soft, tinted haze the shell melts into. Follows the shell's layout. */}
      <motion.div
        aria-hidden
        layout
        transition={transition}
        style={{ opacity: auraOpacity, scale: auraScale, "--aura": edge ?? "var(--aura-rest)" } as never}
        className="morph-aura pointer-events-none absolute -inset-x-10 -inset-y-8 -z-10"
      />
      {/* Float shadow sits outside the shell: inside, overflow-hidden would clip it. */}
      <motion.div
        aria-hidden
        layout
        transition={transition}
        style={{ opacity: floatOpacity, borderRadius: 28 }}
        className="pointer-events-none absolute inset-0 -z-10 shadow-[var(--shadow-float)]"
      />
      <motion.div
        layout
        layoutId="shell"
        transition={transition}
        style={{ borderRadius: 28 }}
        className="morph-shell group/shell relative isolate overflow-hidden bg-card shadow-[var(--shadow-rest)]"
      >
        <AnimatePresence initial={false}>
          {edge && (
            <motion.div
              key="edge"
              aria-hidden
              className="pointer-events-none absolute inset-0 -z-10 origin-left"
              style={{
                background: `linear-gradient(90deg, color-mix(in oklab, ${edge} 16%, transparent), color-mix(in oklab, ${edge} 5%, transparent) 28%, transparent 60%)`,
                boxShadow: `inset 2px 0 0 color-mix(in oklab, ${edge} 70%, transparent)`,
              }}
              initial={reduce ? { opacity: 0 } : { opacity: 0, scaleX: 0.3 }}
              animate={{ opacity: 1, scaleX: 1 }}
              exit={reduce ? { opacity: 0, transition: tween.exit } : { opacity: 0, scaleX: 0.3, transition: tween.exit }}
              transition={reduce ? tween.fade : spring.settle}
            />
          )}
        </AnimatePresence>
        {children}
      </motion.div>
    </motion.div>
  );
}
