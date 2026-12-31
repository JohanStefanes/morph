"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import { ACCENT, RAMP, type Shape } from "@/lib/stage/shapes";
import { cn } from "@/lib/utils";
import { useOpening } from "./MorphIsland";

const MAX = 2400;
/** Cool to hot, for height-coloured surfaces. */
const RAMP_COLORS = Array.from({ length: 16 }, (_, i) => `hsl(${Math.round(225 - (i / 15) * 212)} 95% 58%)`);

type Dots = { x: Float32Array; y: Float32Array; tx: Float32Array; ty: Float32Array; r: Float32Array; c: Float32Array; k: Float32Array };

/**
 * Draws a shape out of dots. When the shape changes the same dots fly to their new places,
 * and a first shape gathers from the input below, again each time the Mac panel opens. Settled
 * shapes stop the frame loop, and so does closing the panel.
 */
export function ParticleStage({
  shape,
  dot,
  accent,
  stars = false,
  className,
}: {
  shape: Shape;
  dot: string;
  accent: string;
  stars?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  const opening = useOpening();
  // The loop reads the latest props without restarting, so dots keep their momentum between shapes.
  const props = useRef({ shape, dot, accent, stars });
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    props.current = { shape, dot, accent, stars };
    wake.current();
  }, [shape, dot, accent, stars]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !opening) return;

    const f = () => new Float32Array(MAX);
    const p: Dots = { x: f(), y: f(), tx: f(), ty: f(), r: f(), c: f(), k: f() };
    for (let i = 0; i < MAX; i++) p.k[i] = 5 + Math.random() * 8; // each dot has its own pace
    let count = 0;
    let w = 0;
    let h = 0;
    let frame = 0;
    let last = 0;
    let drawnKey = "";
    let changedAt = 0;
    const born = performance.now();

    const target = (t: number) => {
      const unit = (h / 2) * 0.9;
      let n = 0;
      props.current.shape.draw((x, y, r = 1.3, c = 0) => {
        if (n >= MAX) return;
        p.tx[n] = w / 2 + x * unit;
        p.ty[n] = h / 2 + y * unit;
        p.r[n] = r;
        p.c[n] = c;
        n++;
      }, t);
      // New dots split off from existing ones, or gather from the input under the card.
      for (let i = count; i < n; i++) {
        const from = count ? i % count : -1;
        p.x[i] = from >= 0 ? p.x[from] : w / 2 + (Math.random() - 0.5) * w * 0.5;
        p.y[i] = from >= 0 ? p.y[from] : h * (1.1 + Math.random() * 0.5);
      }
      count = n;
    };

    const paint = () => {
      const { dot, accent, stars } = props.current;
      ctx.clearRect(0, 0, w, h);
      if (stars) {
        ctx.fillStyle = dot;
        ctx.globalAlpha = 0.5;
        // Fixed scatter from a cheap hash, so stars don't move between frames.
        for (let i = 0; i < 90; i++) {
          const a = Math.abs(Math.sin(i * 127.1) * 43758.5) % 1;
          const b = Math.abs(Math.sin(i * 311.7) * 24634.6) % 1;
          ctx.fillRect(a * w, b * h, i % 7 ? 1 : 1.6, i % 7 ? 1 : 1.6);
        }
        ctx.globalAlpha = 1;
      }
      let style = "";
      for (let i = 0; i < count; i++) {
        if (!p.r[i]) continue;
        const c = p.c[i];
        const next = c >= RAMP ? RAMP_COLORS[Math.min(15, Math.floor((c - RAMP) * 16))] : c === ACCENT ? accent : dot;
        if (next !== style) ctx.fillStyle = style = next;
        ctx.beginPath();
        ctx.arc(p.x[i], p.y[i], p.r[i], 0, 7);
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      const { shape } = props.current;
      if (shape.moving || shape.key !== drawnKey) {
        if (shape.key !== drawnKey) changedAt = now;
        target((now - born) / 1000);
        drawnKey = shape.key;
      }
      let travel = 0;
      // Once a moving shape has formed, its dots lock on so hands and edges stay crisp.
      const lock = shape.moving ? Math.max(0, (now - changedAt) / 1000 - 0.9) * 40 : 0;
      for (let i = 0; i < count; i++) {
        const e = 1 - Math.exp(-(p.k[i] + lock) * dt);
        const dx = p.tx[i] - p.x[i];
        const dy = p.ty[i] - p.y[i];
        p.x[i] += dx * e;
        p.y[i] += dy * e;
        travel = Math.max(travel, Math.abs(dx), Math.abs(dy));
      }
      paint();
      frame = shape.moving || travel > 0.1 ? requestAnimationFrame(tick) : 0;
    };

    wake.current = () => {
      if (!w || !h) return;
      if (reduce) {
        // No flight and no idle motion: just the finished drawing.
        target(1);
        p.x.set(p.tx);
        p.y.set(p.ty);
        paint();
      } else if (!frame) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    };

    const size = new ResizeObserver(() => {
      const scale = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * scale;
      canvas.height = h * scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawnKey = "";
      wake.current();
    });
    size.observe(canvas);
    return () => {
      size.disconnect();
      cancelAnimationFrame(frame);
      wake.current = () => {};
    };
  }, [reduce, opening]);

  return <canvas ref={ref} aria-hidden className={cn("pointer-events-none block w-full", className)} />;
}
