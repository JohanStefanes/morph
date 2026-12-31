"use client";

import { Shuffle } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { spring, tween } from "@/lib/motion";
import { describeRandom, type RandomData, rollRandom } from "@/lib/parse/random";
import { Field, Meta, useHero } from "./shared";
import type { CardProps } from "./types";

export function RandomCard({ data, interactive }: CardProps<RandomData>) {
  const reduce = useReducedMotion();
  const key = JSON.stringify(data);
  // A new question rolls fresh; the same question keeps its result until you roll again.
  const [state, setState] = useState(() => ({ key, rolls: 0, result: rollRandom(data) }));
  if (state.key !== key) setState({ key, rolls: 0, result: rollRandom(data) });
  const roll = () => setState((s) => ({ ...s, rolls: s.rolls + 1, result: rollRandom(data) }));
  const total = data.kind === "dice" && data.count > 1 ? state.result.reduce((a, b) => a + Number(b), 0) : null;
  const answer = total === null ? state.result.join(", ") : String(total);
  useHero({ text: answer, size: "value", round: state.rolls });

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Field index={0} className="flex min-w-0 flex-col gap-2">
        <Meta>{describeRandom(data)}</Meta>
        <span className="sr-only" aria-live="polite">
          {answer}
        </span>
        {/* Several dice: each one, with their sum as the main value. */}
        {total !== null && (
          <div className="flex flex-wrap items-center gap-2">
            <AnimatePresence mode="popLayout" initial={false}>
              {state.result.map((r, i) => (
                <motion.span
                  key={`${state.rolls}-${i}`}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(4px)" }}
                  animate={{ opacity: 1, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(4px)", transition: tween.exit }}
                  transition={reduce ? tween.fade : { ...spring.snappy, delay: i * 0.04 }}
                  className="bg-secondary grid size-10 place-items-center rounded-md text-[20px] font-[550] tabular-nums"
                >
                  {r}
                </motion.span>
              ))}
            </AnimatePresence>
          </div>
        )}
      </Field>
      <Field index={1}>
        <Button size="sm" onClick={roll} disabled={!interactive} className="gap-1.5 px-3.5">
          <Shuffle />
          {data.kind === "coin" ? "Flip again" : data.kind === "pick" ? "Pick again" : "Roll again"}
        </Button>
      </Field>
    </div>
  );
}
