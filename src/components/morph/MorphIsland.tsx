"use client";

import {
  animate,
  type AnimationPlaybackControls,
  motion,
  type MotionValue,
  useMotionValueEvent,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
} from "motion/react";
import { createContext, type CSSProperties, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { islandPath } from "@/lib/islandShape";
import {
  CLOSES,
  DROP,
  INSET_BOTTOM,
  INSET_TOP,
  ISLAND_WIDTH,
  type IslandValues,
  type MoveContext,
  nextMove,
  OPEN_RADIUS,
  OPENS,
} from "./islandMoves";

/**
 * In the macOS menu bar app, Morph is a liquid island in the middle of the screen. It opens
 * and closes with a different morph each time (islandMoves.ts): a drop that pours open, a
 * blooming flower, a curtain, a twist, two drops merging, a ripple; and closes by imploding,
 * splitting, dripping away and more.
 *
 * The island is one SVG path (lib/islandShape.ts) rebuilt every frame from motion values,
 * plus the speed they change at: moving fast, its edges bulge and bow, and they wobble back
 * as the shape settles. The content is clipped to the same path, so it is poured in rather
 * than faded in. Nothing re-lays out while it morphs; only the path repaints.
 *
 * The native window (PanelController.swift) only hugs the island; it calls
 * `window.morphPanel.open({maxHeight})` / `.close()` and the page answers with its height and
 * "closed". In a normal browser this renders its children as they are.
 */

declare global {
  interface Window {
    /** `move` picks a specific morph (islandMoves.ts) instead of a random one, for trying them out. */
    morphPanel?: { open: (options?: { maxHeight?: number; move?: string }) => void; close: (options?: { move?: string }) => void };
  }
}

type Native = { webkit?: { messageHandlers?: { morph?: { postMessage: (m: unknown) => void } } } };
const native = () => (window as unknown as Native).webkit?.messageHandlers?.morph;
const post = (message: unknown) => native()?.postMessage(message);

const subscribeNoop = () => () => {};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** True inside the macOS panel. */
export function useInPanel() {
  return useSyncExternalStore(subscribeNoop, () => Boolean(native()), () => false);
}

const LagContext = createContext<MotionValue<number> | null>(null);

/**
 * Counts the panel's openings, from the moment content starts pouring in; 0 while it's closed.
 * Drawings gather anew each time, and rest while nobody sees them. Always 1 in a browser.
 */
const OpeningContext = createContext(1);
export const useOpening = () => useContext(OpeningContext);

/** How far the island's lower edge still is above its content's (px, ≤ 0), for what sits at the bottom. */
export function useIslandLag() {
  const rest = useMotionValue(0);
  return useContext(LagContext) ?? rest;
}

export function MorphIsland({ children }: { children: ReactNode }) {
  const inPanel = useInPanel();
  if (!inPanel) return children;
  return <Island>{children}</Island>;
}

/** Speed → deformation, through a loose spring so the shape wobbles as it settles. */
function useJelly(value: MotionValue<number>, gain: number, limit: number) {
  const velocity = useVelocity(value);
  const raw = useTransform(velocity, (v) => clamp(v * gain, -limit, limit));
  return useSpring(raw, { stiffness: 380, damping: 10.5, mass: 0.6 });
}

function Island({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [maxHeight, setMaxHeight] = useState(640);
  const [cx, setCx] = useState(350);
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(0);
  const posted = useRef(0);

  const openHeight = Math.min(contentHeight, maxHeight - INSET_TOP - INSET_BOTTOM);

  const center = useMotionValue(cx);
  const m: IslandValues = {
    top: useMotionValue(INSET_TOP),
    w: useMotionValue(0),
    h: useMotionValue(0),
    r: useMotionValue(DROP / 2),
    rot: useMotionValue(0),
    wave: useMotionValue(0),
    lobes: useMotionValue(6),
    phase: useMotionValue(0),
    twin: useMotionValue(0),
    reveal: useMotionValue(0),
  };
  const { top, w, h, r, reveal } = m;
  const bottom = useTransform(() => top.get() + h.get());
  // Each edge flexes with its own speed: the top bulges up as it rises, the bottom down as it falls.
  const topBulge = useJelly(top, -0.02, 28);
  const bottomBulge = useJelly(bottom, 0.02, 34);
  const bow = useJelly(w, 0.009, 18);

  useEffect(() => center.set(cx), [center, cx]);
  const d = useTransform(() =>
    islandPath({
      cx: center.get(),
      top: top.get(),
      w: w.get(),
      h: h.get(),
      r: r.get(),
      topBulge: topBulge.get(),
      bottomBulge: bottomBulge.get(),
      bow: bow.get(),
      rot: m.rot.get(),
      wave: m.wave.get(),
      lobes: m.lobes.get(),
      phase: m.phase.get(),
      twin: m.twin.get(),
    }),
  );
  const clip = useTransform(d, (p) => `path("${p}")`);

  // The target as a motion value, so the lag is right in the same frame the content grows.
  const goal = useMotionValue(0);
  useLayoutEffect(() => goal.set(openHeight), [goal, openHeight]);
  const lag = useTransform(() => Math.min(0, h.get() - goal.get()));

  const opens = useRef(0);
  const [opening, setOpening] = useState(0);
  const poured = useRef(false);
  useMotionValueEvent(reveal, "change", (p) => {
    if (p > 0.01 === poured.current) return;
    poured.current = !poured.current;
    if (poured.current) setOpening(++opens.current);
  });
  // Reduce Motion: the whole island fades in and out in place, instead of morphing.
  const fade = useMotionValue(1);

  const contentOpacity = useTransform(reveal, [0, 0.6, 1], [0, 0.85, 1]);
  // No filter at all once revealed: even blur(0px) keeps the whole content in an offscreen pass.
  const contentBlur = useTransform(reveal, (p) => (p >= 0.98 ? "none" : `blur(${(1 - p) * 10}px)`));
  // reveal springs past 1, so the content pops a little larger and settles back.
  const contentScale = useTransform(reveal, (p) => 0.9 + 0.1 * p);

  // Latest values for the imperative open/close sequences.
  const live = useRef({ reduce });
  useLayoutEffect(() => {
    live.current = { reduce };
  });
  const running = useRef<AnimationPlaybackControls[]>([]);
  const run = (...controls: AnimationPlaybackControls[]) => {
    running.current.push(...controls);
    return Promise.all(controls.map((c) => c.finished));
  };
  const stopAll = () => {
    running.current.forEach((c) => c.stop());
    running.current = [];
  };
  const generation = useRef(0);

  const lastOpen = useRef<keyof typeof OPENS | null>(null);
  const lastClose = useRef<keyof typeof CLOSES | null>(null);
  const context = (gen: number, final: number): MoveContext => ({
    m,
    run,
    alive: () => gen === generation.current,
    final,
    middle: INSET_TOP + final / 2,
    viewHeight: window.innerHeight,
  });

  const playOpen = async (max: number, forced?: string) => {
    const gen = ++generation.current;
    stopAll();
    // Measured against this opening's room: `openHeight` still knows the last one's.
    const final = Math.min(contentRef.current?.offsetHeight ?? 0, max - INSET_TOP - INSET_BOTTOM) || 120;
    if (live.current.reduce) {
      top.set(INSET_TOP);
      w.set(ISLAND_WIDTH);
      h.set(final);
      r.set(OPEN_RADIUS);
      m.rot.set(0);
      m.wave.set(0);
      m.twin.set(0);
      if (reveal.get() !== 1) fade.jump(0);
      reveal.set(1);
      await run(animate(fade, 1, { duration: 0.18 }));
      return;
    }
    fade.jump(1);
    const move = forced && forced in OPENS ? (forced as keyof typeof OPENS) : nextMove(OPENS, lastOpen.current);
    lastOpen.current = move;
    document.documentElement.dataset.islandMove = `open:${move}`; // for debugging and tests
    await OPENS[move](context(gen, final));
  };

  const playClose = async (forced?: string) => {
    const gen = ++generation.current;
    stopAll();
    if (live.current.reduce) await run(animate(fade, 0, { duration: 0.14 }));
    else {
      const move = forced && forced in CLOSES ? (forced as keyof typeof CLOSES) : nextMove(CLOSES, lastClose.current);
      lastClose.current = move;
      document.documentElement.dataset.islandMove = `close:${move}`;
      await CLOSES[move](context(gen, h.get()));
    }
    if (gen !== generation.current) return;
    w.jump(0);
    h.jump(0);
    reveal.jump(0);
    setOpening(0);
    post("closed");
  };

  // Imperative hooks for the native side; refs keep them current without re-registering.
  const handlers = useRef({ playOpen, playClose });
  useLayoutEffect(() => {
    handlers.current = { playOpen, playClose };
  });
  useEffect(() => {
    document.documentElement.dataset.shell = "panel";
    window.morphPanel = {
      open: (g) => {
        const max = g?.maxHeight ?? 640;
        setMaxHeight(max);
        setOpen(true);
        void handlers.current.playOpen(max, g?.move);
      },
      close: (o) => {
        setOpen(false);
        void handlers.current.playClose(o?.move);
      },
    };
    return () => {
      delete window.morphPanel;
      delete document.documentElement.dataset.shell;
    };
  }, []);

  useEffect(() => {
    const onResize = () => setCx(window.innerWidth / 2);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setContentHeight(entry.borderBoxSize[0].blockSize));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // While open, the island follows its content: a card appearing makes it swell, with a wobble.
  const settledOnce = useRef(false);
  useEffect(() => {
    if (!open) {
      settledOnce.current = false;
      return;
    }
    if (contentHeight === 0) return;
    if (!settledOnce.current) {
      settledOnce.current = true;
      return; // the open sequence picks up the first height itself
    }
    if (reduce) h.set(openHeight);
    // A card arriving or leaving makes the island boing.
    else running.current.push(animate(h, openHeight, { type: "spring", stiffness: 300, damping: 18 }));
  }, [open, openHeight, contentHeight, reduce, h]);

  // Keep the native window snug: grow it before the island grows, shrink it after it has shrunk.
  useEffect(() => {
    if (!open) {
      posted.current = 0; // reopening starts from the full window Swift sets on show
      return;
    }
    if (contentHeight === 0) return;
    const height = INSET_TOP + openHeight + INSET_BOTTOM;
    if (height >= posted.current) {
      posted.current = height;
      post({ type: "island", height });
      return;
    }
    const t = setTimeout(() => {
      posted.current = height;
      post({ type: "island", height });
    }, 600);
    return () => clearTimeout(t);
  }, [open, openHeight, contentHeight]);

  return (
    <motion.div style={{ opacity: fade }}>
      {/*
        Each layer is its own composited SVG, so a repaint of one never redraws another. The
        shadow is a dark copy of the shape blurred by the GPU (a CSS blur on a composited layer)
        rather than an SVG drop-shadow, which WebKit re-renders on the CPU every frame.
      */}
      <svg aria-hidden className="island-layer island-shadow-far">
        <motion.path d={d} />
      </svg>
      <svg aria-hidden className="island-layer island-shadow-near">
        <motion.path d={d} />
      </svg>
      <svg aria-hidden className="island-layer">
        <motion.path d={d} className="island-fill" />
        <motion.path d={d} fill="none" stroke="rgb(26 26 25 / 0.08)" strokeWidth={1} />
      </svg>
      {/* The drifting rim repaints every frame, so it gets a layer of its own and only runs while open. */}
      <svg aria-hidden className="island-layer">
        <defs>
          {/* A faint highlight that drifts along the rim, so the island never looks frozen. */}
          <linearGradient id="island-rim" gradientUnits="userSpaceOnUse" x1={cx - 420} x2={cx + 420} y1="0" y2="0">
            <stop offset="0" stopColor="#1a1a19" stopOpacity="0" />
            <stop offset="0.45" stopColor="#1a1a19" stopOpacity="0.03" />
            <stop offset="0.5" stopColor="#1a1a19" stopOpacity="0.12" />
            <stop offset="0.55" stopColor="#1a1a19" stopOpacity="0.03" />
            <stop offset="1" stopColor="#1a1a19" stopOpacity="0" />
            {!reduce && open && (
              <animateTransform
                attributeName="gradientTransform"
                type="translate"
                values="-420 0; 420 0; -420 0"
                dur="9s"
                repeatCount="indefinite"
                calcMode="spline"
                keySplines="0.45 0 0.55 1; 0.45 0 0.55 1"
              />
            )}
          </linearGradient>
        </defs>
        <motion.path d={d} fill="none" stroke="url(#island-rim)" strokeWidth={1} style={{ opacity: reveal }} />
      </svg>

      {/* Composited, so WebKit clips with a GPU shape mask instead of repainting the content each frame. */}
      <motion.div className="fixed inset-0 will-change-transform" style={{ clipPath: clip, WebkitClipPath: clip }}>
        <div
          className="island-scroll absolute overflow-y-auto"
          style={
            {
              left: cx - ISLAND_WIDTH / 2,
              width: ISLAND_WIDTH,
              top: INSET_TOP,
              height: openHeight,
              // The tallest the island gets, for content that sizes itself to fit (Morph.tsx).
              "--island-room": `${maxHeight - INSET_TOP - INSET_BOTTOM}px`,
            } as CSSProperties
          }
        >
          <motion.div
            ref={contentRef}
            style={{ opacity: contentOpacity, filter: contentBlur, scale: contentScale, transformOrigin: "50% 30%" }}
          >
            <OpeningContext value={opening}>
              <LagContext value={lag}>{children}</LagContext>
            </OpeningContext>
          </motion.div>
        </div>
      </motion.div>
    </motion.div>
  );
}
