"use client";

import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { TimerData } from "@/lib/parse/timer";
import { formatClock } from "@/lib/parse/timer";
import { sendAlert } from "@/lib/alerts";
import { Field, HeroNumber, Meta, Placeholder, useStage } from "./shared";
import type { CardProps } from "./types";

export function TimerRing({ data, signals, interactive }: CardProps<TimerData>) {
  const kind = signals.timerKind ?? (data.seconds ? "countdown" : "stopwatch");
  const stopwatch = kind === "stopwatch" || !data.seconds;
  const total = data.seconds ?? 0;

  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef<number | null>(null);
  const base = useRef(0);

  // A new duration resets the clock.
  const [prevTotal, setPrevTotal] = useState(total);
  if (prevTotal !== total) {
    setPrevTotal(total);
    setElapsed(0);
    setRunning(false);
  }

  useEffect(() => {
    if (!running) return;
    startedAt.current = performance.now();
    base.current = elapsed;
    const id = setInterval(() => {
      const e = base.current + (performance.now() - (startedAt.current ?? 0)) / 1000;
      setElapsed(stopwatch ? e : Math.min(total, e));
      if (!stopwatch && e >= total) {
        setRunning(false);
        sendAlert("Timer done", data.label || describe(total));
      }
    }, 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only (re)start on toggle
  }, [running]);

  const shown = stopwatch ? elapsed : total - elapsed;
  const progress = stopwatch ? (elapsed % 60) / 60 : total ? 1 - elapsed / total : 0;

  useStage({ progress });

  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <Field index={0} className="flex min-w-0 flex-col gap-1">
        <HeroNumber>
          <span role="timer" aria-live="off">
            {formatClock(shown)}
          </span>
        </HeroNumber>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-muted-foreground text-[15px] leading-5">{data.label || (stopwatch ? "Stopwatch" : "Timer")}</h2>
          {data.seconds ? data.label && <Meta>· {describe(data.seconds)}</Meta> : <Placeholder insert=" 10 min">Add duration</Placeholder>}
        </div>
      </Field>
      <Field index={1} className="flex gap-2">
        <Button size="sm" disabled={!interactive || (!stopwatch && elapsed >= total)} onClick={() => setRunning((r) => !r)}>
          {running ? <Pause /> : <Play />}
          {running ? "Pause" : elapsed > 0 ? "Resume" : "Start"}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Reset"
          disabled={!interactive || elapsed === 0}
          onClick={() => {
            setRunning(false);
            setElapsed(0);
          }}
        >
          <RotateCcw />
        </Button>
      </Field>
    </div>
  );
}

function describe(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h && `${h} hr`, m && `${m} min`, sec && `${sec} sec`].filter(Boolean).join(" ");
}
