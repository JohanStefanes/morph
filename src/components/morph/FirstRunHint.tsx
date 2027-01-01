"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Kbd } from "@/components/ui/kbd";
import { CARD_INTENTS } from "@/components/intents/registry";
import { spring, tween } from "@/lib/motion";

const TRY = ["what time is it in tokyo", "split 184 between 4", "a warm sunset orange", "days until christmas"];

/** An empty page: a few things to tap, and the one shortcut worth knowing. Gone once you've saved something. */
export function FirstRunHint({ show, onTry }: { show: boolean; onTry: (example: string) => void }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {show && (
        <motion.div
          key="hint"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: tween.exit }}
          transition={reduce ? tween.fade : spring.settle}
          className="order-4 flex flex-col items-center gap-3"
        >
          <p className="text-muted-foreground flex items-center gap-1.5 text-center text-[13px] leading-[18px]">
            Try one, or press <Kbd className="bg-popover">/</Kbd> for all {CARD_INTENTS.length} card types.
          </p>
          <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Examples">
            {TRY.map((example) => (
              <button
                key={example}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onTry(example)}
                className="bg-popover text-foreground focus-visible:outline-ring h-9 rounded-full px-4 text-[14px] tracking-[-0.01em] shadow-[var(--shadow-rest)] transition-[scale,box-shadow] duration-150 ease-out hover:shadow-[var(--shadow-lift)] focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.96]"
              >
                {example}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
