import { animate, type AnimationPlaybackControls, type MotionValue, type Transition } from "motion/react";

/**
 * The island's opening and closing choreography (MorphIsland.tsx). Each open and each close
 * picks a different move than last time, and every move jitters its springs and details, so
 * no two morphs look quite the same.
 *
 * Opens end the same way, with `pour`: the shape springs out into the panel and the content
 * pours in. Closes end with the shape at zero size; the caller then tells the window.
 */

export const ISLAND_WIDTH = 620;
/** Room around the island for its shadow and overshoot: the island's top sits this far down. */
export const INSET_TOP = 36;
export const INSET_BOTTOM = 84; // the bottom bounces past its resting place, so it needs the most room
export const OPEN_RADIUS = 34;
export const DROP = 52;

export type IslandValues = {
  top: MotionValue<number>;
  w: MotionValue<number>;
  h: MotionValue<number>;
  r: MotionValue<number>;
  rot: MotionValue<number>;
  wave: MotionValue<number>;
  lobes: MotionValue<number>;
  phase: MotionValue<number>;
  twin: MotionValue<number>;
  reveal: MotionValue<number>;
};

export type MoveContext = {
  m: IslandValues;
  /** Starts animations and resolves when they have all finished (or been stopped). */
  run: (...controls: AnimationPlaybackControls[]) => Promise<unknown>;
  /** False once a newer open or close has taken over; a move should stop there. */
  alive: () => boolean;
  /** Height of the open panel. */
  final: number;
  /** The panel's vertical centre when open. */
  middle: number;
  /** Height of the window the island is drawn in. */
  viewHeight: number;
};

type Move = (c: MoveContext) => Promise<void>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const jitter = (base: number, spread: number) => base + (Math.random() * 2 - 1) * spread;
const sign = () => (Math.random() < 0.5 ? -1 : 1);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
/** Extra damping on every move's spring: the tuned values below bounced a little too much. */
const CALM = 1.3;
const spring = (stiffness: number, damping: number, extra?: Transition): Transition => ({
  type: "spring",
  stiffness: jitter(stiffness, stiffness * 0.08),
  damping: jitter(damping, 1) * CALM,
  ...extra,
});
const easeIn = [0.5, 0, 1, 1] as const;
const easeInOut = [0.5, 0, 0.2, 1] as const;

/** Size the shape around a vertical centre line, so it squashes and stretches about it. */
const blob = (c: MoveContext, middle: number, w: number, h: number, t: Transition) => [
  animate(c.m.w, w, t),
  animate(c.m.h, h, t),
  animate(c.m.top, middle - h / 2, t),
];

/** Wait for the animations, but no longer than `ms`: the next beat overlaps the tail. */
const beat = (c: MoveContext, ms: number, ...controls: AnimationPlaybackControls[]) =>
  Promise.race([c.run(...controls), sleep(ms)]);

/** Keeps the ripple travelling round the edge for a while. */
const travel = (c: MoveContext) =>
  c.run(animate(c.m.phase, c.m.phase.get() + sign() * Math.PI * 8, { duration: 4, ease: "linear" }));

/**
 * Puts the shape in a move's starting state. `jump` rather than `set`: a set reads as a huge
 * speed, and the next spring would launch with it (the ripple once shot to 944px wide).
 */
function reset(c: MoveContext, middle: number) {
  const { m } = c;
  m.top.jump(middle);
  m.w.jump(0);
  m.h.jump(0);
  m.r.jump(DROP / 2);
  m.rot.jump(0);
  m.wave.jump(0);
  m.twin.jump(0);
  m.reveal.jump(0);
}

/** The springy finish every open shares: out to the panel, with its own wobble each time. */
async function pour(c: MoveContext) {
  const { m } = c;
  const feel = pick([
    { ws: 300, wd: 13, hs: 230, hd: 15 }, // bouncy
    { ws: 260, wd: 12.5, hs: 200, hd: 14 }, // jelly
    { ws: 380, wd: 16, hs: 300, hd: 16 }, // snappy with a kick
    { ws: 220, wd: 14, hs: 260, hd: 15 }, // height leads, width lags
  ]);
  const lag = jitter(0.04, 0.03);
  await c.run(
    animate(m.w, ISLAND_WIDTH, spring(feel.ws, feel.wd, { mass: 0.9 })),
    animate(m.top, INSET_TOP, spring(260, 24, { delay: lag })),
    animate(m.h, c.final, spring(feel.hs, feel.hd, { delay: lag })),
    animate(m.r, OPEN_RADIUS, spring(260, 18)),
    animate(m.rot, 0, spring(300, 20)),
    animate(m.wave, 0, { duration: 0.45, ease: "easeOut" }),
    animate(m.twin, 0, spring(300, 20)),
    animate(m.reveal, 1, spring(240, 15, { delay: 0.12 })),
  );
}

// ─── Opens ──────────────────────────────────────────────────────────────────────────────

/** A drop pops up, squashes like a ball about to jump, springs into a pill and pours open. */
const dropOpen: Move = async (c) => {
  const mid = c.middle;
  reset(c, mid);
  await beat(c, 200, ...blob(c, mid, DROP, DROP, spring(600, 11)));
  if (!c.alive()) return;
  await c.run(...blob(c, mid, DROP * 1.38, DROP * 0.6, { duration: 0.1, ease: [0.3, 0, 0.6, 1] }));
  if (!c.alive()) return;
  await beat(c, 130, ...blob(c, mid, ISLAND_WIDTH * jitter(0.52, 0.08), DROP * 0.9, spring(520, 20)));
  if (c.alive()) await pour(c);
};

/** A wobbling flower of a drop blooms open, spinning as it grows, then smooths into the panel. */
const bloomOpen: Move = async (c) => {
  const { m } = c;
  const mid = c.middle;
  reset(c, mid);
  m.lobes.jump(pick([5, 6, 7]));
  m.rot.jump(sign() * jitter(50, 15));
  m.r.jump(50);
  void travel(c);
  await beat(
    c,
    340,
    ...blob(c, mid, 100, 100, spring(380, 12)),
    animate(m.wave, jitter(9, 2), { duration: 0.35, ease: "easeOut" }),
    animate(m.rot, 0, spring(170, 13)),
  );
  if (c.alive()) await pour(c);
};

/** A thin line shoots up and down from the centre, then snaps open sideways like a curtain. */
const curtainOpen: Move = async (c) => {
  const { m } = c;
  const mid = c.middle;
  reset(c, mid);
  m.w.jump(8);
  m.r.jump(4);
  await beat(c, 250, ...blob(c, mid, 8, c.final, spring(420, 18)));
  if (c.alive()) await pour(c);
};

/** A rounded square spins in as it grows, unwinding into the panel. */
const twistOpen: Move = async (c) => {
  const { m } = c;
  const mid = c.middle;
  reset(c, mid);
  m.r.jump(16);
  m.rot.jump(sign() * jitter(200, 40));
  await beat(c, 380, ...blob(c, mid, 66, 66, spring(420, 14)), animate(m.rot, sign() * 2, spring(170, 14)));
  if (c.alive()) await pour(c);
};

/** Two drops fly in from the sides, meet and merge with a gooey neck, then pour open. */
const mergeOpen: Move = async (c) => {
  const { m } = c;
  const mid = c.middle;
  reset(c, mid);
  m.twin.jump(jitter(210, 30));
  await beat(c, 110, ...blob(c, mid, DROP * 0.9, DROP * 0.9, spring(500, 14)));
  if (!c.alive()) return;
  await beat(c, 330, animate(m.twin, 0, spring(260, 17)));
  if (!c.alive()) return;
  await c.run(...blob(c, mid, DROP * 1.5, DROP * 0.66, { duration: 0.1, ease: [0.3, 0, 0.6, 1] }));
  if (c.alive()) await pour(c);
};

/** A drop rises from below, stretched by its speed, lands with a squash and spreads open. */
const riseOpen: Move = async (c) => {
  const { m } = c;
  const mid = c.middle;
  const from = Math.min(mid + jitter(120, 20), c.viewHeight - 40);
  reset(c, from);
  await beat(
    c,
    270,
    animate(m.w, 30, spring(300, 16)),
    animate(m.h, 84, spring(300, 16)),
    animate(m.top, mid - 42, spring(300, 16)),
  );
  if (!c.alive()) return;
  await c.run(...blob(c, mid, DROP * 1.55, DROP * 0.55, { duration: 0.1, ease: [0.3, 0, 0.6, 1] }));
  if (c.alive()) await pour(c);
};

/** A flat line ripples up into a wavy band, like a disturbed surface, then calms into the panel. */
const rippleOpen: Move = async (c) => {
  const { m } = c;
  const mid = c.middle;
  reset(c, mid);
  m.w.jump(ISLAND_WIDTH * 0.7);
  m.r.jump(2);
  m.lobes.jump(pick([9, 10, 12]));
  void travel(c);
  await beat(
    c,
    300,
    ...blob(c, mid, ISLAND_WIDTH * 0.72, 44, spring(380, 10)),
    animate(m.wave, jitter(6, 1.5), { duration: 0.25, ease: "easeOut" }),
    animate(m.r, 22, spring(300, 20)),
  );
  if (c.alive()) await pour(c);
};

export const OPENS = { drop: dropOpen, bloom: bloomOpen, curtain: curtainOpen, twist: twistOpen, merge: mergeOpen, rise: riseOpen, ripple: rippleOpen };

// ─── Closes ─────────────────────────────────────────────────────────────────────────────

const middleNow = (c: MoveContext) => c.m.top.get() + c.m.h.get() / 2;
const hideContent = (c: MoveContext) => animate(c.m.reveal, 0, { duration: 0.13, ease: "easeIn" });

/** Takes a breath, snaps into a pill, rounds into a drop with a blip and pops away. */
const inhaleClose: Move = async (c) => {
  const { m } = c;
  const mid = middleNow(c);
  await c.run(
    hideContent(c),
    animate(m.w, m.w.get() + 26, { duration: 0.12, ease: "easeOut" }),
    animate(m.h, m.h.get() + 12, { duration: 0.12, ease: "easeOut" }),
    animate(m.top, m.top.get() - 6, { duration: 0.12, ease: "easeOut" }),
  );
  if (!c.alive()) return;
  const collapse = spring(520, 34);
  await beat(
    c,
    270,
    animate(m.h, DROP * 0.72, collapse),
    animate(m.top, mid - (DROP * 0.72) / 2, collapse),
    animate(m.w, DROP * 1.5, { ...collapse, delay: 0.04 }),
    animate(m.r, DROP / 2, collapse),
  );
  if (!c.alive()) return;
  await c.run(...blob(c, mid, DROP * 1.08, DROP * 1.08, { duration: 0.09, ease: "easeOut" }));
  if (!c.alive()) return;
  await c.run(...blob(c, mid, 0, 0, { duration: 0.13, ease: easeIn }));
};

/** Crumples into a wobbling, spinning blob that implodes. */
const implodeClose: Move = async (c) => {
  const { m } = c;
  const mid = middleNow(c);
  const dir = sign();
  m.lobes.jump(pick([5, 6, 7, 8]));
  void travel(c);
  await beat(
    c,
    300,
    hideContent(c),
    ...blob(c, mid, 92, 92, spring(420, 22)),
    animate(m.r, 46, spring(420, 22)),
    animate(m.wave, jitter(10, 2), { duration: 0.3, ease: "easeOut" }),
    animate(m.rot, dir * 60, { duration: 0.3, ease: "easeOut" }),
  );
  if (!c.alive()) return;
  await c.run(...blob(c, mid, 0, 0, { duration: 0.17, ease: easeIn }), animate(m.rot, dir * 200, { duration: 0.17, ease: easeIn }));
};

/** Closes like a curtain into a thin line, which retracts into the centre. */
const curtainClose: Move = async (c) => {
  const { m } = c;
  const mid = middleNow(c);
  await beat(c, 280, hideContent(c), animate(m.w, 8, spring(500, 24)), animate(m.r, 4, spring(500, 30)));
  if (!c.alive()) return;
  await c.run(...blob(c, mid, 8, 0, { duration: 0.2, ease: easeInOut }));
};

/** Squeezes into a pill that splits in two; the drops fly apart, the neck snaps, they vanish. */
const splitClose: Move = async (c) => {
  const { m } = c;
  const mid = middleNow(c);
  await beat(c, 260, hideContent(c), ...blob(c, mid, 130, 50, spring(480, 30)), animate(m.r, 25, spring(480, 30)));
  if (!c.alive()) return;
  // Hand the pill over to two overlapping drops, then pull them apart.
  m.twin.jump(Math.max(0, (m.w.get() - 50) / 2));
  m.w.jump(50);
  await c.run(
    animate(m.twin, jitter(130, 25), { duration: 0.3, ease: [0.3, 0, 0.2, 1] }),
    ...blob(c, mid, 42, 42, { duration: 0.3, ease: easeInOut }),
  );
  if (!c.alive()) return;
  await c.run(...blob(c, mid, 0, 0, { duration: 0.13, ease: easeIn }));
};

/** Gathers into a drop that falls away, stretching as it goes. */
const dripClose: Move = async (c) => {
  const { m } = c;
  const mid = middleNow(c);
  await beat(c, 260, hideContent(c), ...blob(c, mid, DROP, DROP, spring(480, 26)), animate(m.r, DROP / 2, spring(480, 26)));
  if (!c.alive()) return;
  const fall = Math.max(40, Math.min(jitter(140, 20), c.viewHeight - mid - 60));
  await c.run(
    animate(m.top, mid - DROP / 2 + fall, { duration: 0.3, ease: [0.55, 0, 0.9, 0.5] }),
    animate(m.w, 18, { duration: 0.3, ease: easeIn }),
    animate(m.h, 64, { duration: 0.3, ease: easeIn }),
  );
  if (!c.alive()) return;
  await c.run(animate(m.w, 0, { duration: 0.08 }), animate(m.h, 0, { duration: 0.08 }), animate(m.top, m.top.get() + 40, { duration: 0.08 }));
};

/** Folds into a rounded square and spins away into nothing. */
const twistClose: Move = async (c) => {
  const { m } = c;
  const mid = middleNow(c);
  const dir = sign();
  await beat(
    c,
    270,
    hideContent(c),
    ...blob(c, mid, 84, 84, spring(440, 24)),
    animate(m.r, 22, spring(440, 24)),
    animate(m.rot, dir * 90, { duration: 0.3, ease: easeInOut }),
  );
  if (!c.alive()) return;
  await c.run(...blob(c, mid, 0, 0, { duration: 0.2, ease: easeIn }), animate(m.rot, dir * 300, { duration: 0.2, ease: easeIn }));
};

export const CLOSES = { inhale: inhaleClose, implode: implodeClose, curtain: curtainClose, split: splitClose, drip: dripClose, twist: twistClose };

/** A random key, never the one used last time. */
export function nextMove<K extends string>(moves: Record<K, Move>, last: K | null): K {
  const keys = (Object.keys(moves) as K[]).filter((k) => k !== last);
  return pick(keys);
}
