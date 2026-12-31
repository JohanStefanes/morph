import type { CardIntent } from "@/lib/laya/types";
import type { ParsedMap } from "@/lib/parse";
import type { Sky } from "@/lib/parse/weather";
import { isLand } from "./land";

/** Colour channel of a dot: the tone's dot colour, its accent, or 2–3 for a cool-to-hot ramp. */
export const DOT = 0;
export const ACCENT = 1;
export const RAMP = 2;

/** Adds a dot. The stage is centred on 0,0 and ±1 tall; x may run past ±1. `r` is in px. */
export type Push = (x: number, y: number, r?: number, c?: number) => void;

export type Shape = {
  /** Same key, same shape: dots only re-target when it changes. */
  key: string;
  /** Redrawn every frame (turning globe, clock hands) rather than settling. */
  moving?: boolean;
  /** `t` is seconds since the stage mounted. */
  draw: (push: Push, t: number) => void;
};

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/* ---------- building blocks ---------- */

/** Sunflower-packed disc. Dots past `rim` (0–1 of the radius) take the accent. */
function disc(push: Push, cx: number, cy: number, radius: number, n: number, { r = 1.3, rim = 2, c = DOT as number } = {}) {
  for (let i = 0; i < n; i++) {
    const d = Math.sqrt((i + 0.5) / n);
    const a = i * GOLDEN;
    push(cx + Math.cos(a) * d * radius, cy + Math.sin(a) * d * radius, r, d > rim ? ACCENT : c);
  }
}

function ring(push: Push, cx: number, cy: number, radius: number, n: number, r = 1.2, color: (f: number) => number = () => DOT) {
  for (let i = 0; i < n; i++) {
    const f = i / n;
    const a = f * TAU - Math.PI / 2;
    push(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, r, color(f));
  }
}

function line(push: Push, x1: number, y1: number, x2: number, y2: number, n: number, r = 1.3, c: number = DOT) {
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : i / (n - 1);
    push(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, r, c);
  }
}

/** Every grid point inside a silhouette. */
function fill(push: Push, inside: (x: number, y: number) => number | null, { step = 0.065, w = 1, r = 1.4 } = {}) {
  let row = 0;
  for (let y = -1; y <= 1; y += step * 0.87, row++) {
    for (let x = -w + (row % 2) * (step / 2); x <= w; x += step) {
      const c = inside(x, y);
      if (c !== null) push(x, y, r, c);
    }
  }
}

/* ---------- idle orb ---------- */

export const orb: Shape = {
  key: "orb",
  moving: true,
  draw(push, t) {
    const n = 1500;
    const spin = t * 0.25;
    for (let i = 0; i < n; i++) {
      const y = 1 - ((i + 0.5) / n) * 2;
      const s = Math.sqrt(1 - y * y);
      const a = i * GOLDEN;
      const x = Math.cos(a) * s;
      const z = Math.sin(a) * s;
      const bump = 1 + 0.13 * Math.sin(3 * x + t * 0.9) * Math.cos(2.6 * y - t * 0.7) + 0.09 * Math.sin(4 * z + 2 * y + t * 0.6);
      const xr = x * Math.cos(spin) + z * Math.sin(spin);
      const zr = z * Math.cos(spin) - x * Math.sin(spin);
      const depth = (zr + 1) / 2;
      push(xr * bump * 0.8, y * bump * 0.8, 0.45 + depth * 0.95, DOT);
    }
  },
};

/* ---------- one drawing per card ---------- */

/** Sphere points on land as [longitude, sin(latitude)], built on first use. */
let landPoints: [number, number][] | null = null;
function land() {
  if (landPoints) return landPoints;
  landPoints = [];
  const n = 6400;
  for (let i = 0; i < n; i++) {
    const sy = 1 - ((i + 0.5) / n) * 2;
    const lon = ((i * GOLDEN) % TAU) - Math.PI;
    if (isLand((lon * 180) / Math.PI, (Math.asin(sy) * 180) / Math.PI)) landPoints.push([lon, sy]);
  }
  return landPoints;
}

/** Dotted Earth, turning, with an orbiting accent dot and its trail. Hidden dots get size 0 so every dot keeps its place in the order. */
const globe: Shape = {
  key: "globe",
  moving: true,
  draw(push, t) {
    const spin = t * 0.22 - 0.2;
    const tilt = 0.45;
    for (const [lon, sy] of land()) {
      const a = lon + spin;
      const s = Math.sqrt(1 - sy * sy);
      const z = Math.cos(a) * s;
      const depth = z * Math.cos(tilt) + sy * Math.sin(tilt);
      push(Math.sin(a) * s * 0.96, -(sy * Math.cos(tilt) - z * Math.sin(tilt)) * 0.96, depth > 0.02 ? 0.6 + depth * 0.6 : 0);
    }
    for (let i = 0; i < 46; i++) {
      const a = t * 0.7 - i * 0.035;
      const x = Math.cos(a) * 1.12;
      const y = Math.sin(a) * 0.3;
      // Behind the planet for half of the orbit.
      const hidden = Math.sin(a) < 0 && Math.hypot(x, y) < 0.97;
      push(x, y + x * -0.35, hidden ? 0 : i === 0 ? 4 : 1.7 - i * 0.025, ACCENT);
    }
  },
};

/** A clock face showing `h`:`m`, with a live second hand. */
function clock(h: number, m: number): Shape {
  return {
    key: `clock-${h}:${m}`,
    moving: true,
    draw(push) {
      ring(push, 0, 0, 0.94, 200, 0.9);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        line(push, Math.cos(a) * 0.76, Math.sin(a) * 0.76, Math.cos(a) * 0.84, Math.sin(a) * 0.84, 6, 1.2);
      }
      const hand = (turn: number, from: number, to: number, n: number, r: number, c: number) => {
        const a = turn * TAU - Math.PI / 2;
        line(push, Math.cos(a) * from, Math.sin(a) * from, Math.cos(a) * to, Math.sin(a) * to, n, r, c);
      };
      hand(((h % 12) + m / 60) / 12, -0.06, 0.46, 60, 2.6, DOT);
      hand(m / 60, -0.06, 0.7, 90, 2.1, DOT);
      const s = new Date();
      hand((s.getSeconds() + s.getMilliseconds() / 1000) / 60, -0.14, 0.8, 100, 1, ACCENT);
      push(0, 0, 3.4, ACCENT);
    },
  };
}

/** The bill as one disc, cut into a disc per person. */
function shares(people: number): Shape {
  const n = Math.min(Math.max(1, Math.round(people)), 24);
  return {
    key: `shares-${n}`,
    draw(push) {
      const rows = n <= 3 ? 1 : n <= 10 ? 2 : 3;
      const cols = Math.ceil(n / rows);
      const cell = Math.min(2 / rows, 5 / cols);
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / cols);
        const inRow = row === rows - 1 ? n - cols * row : cols;
        const x = ((i % cols) - (inRow - 1) / 2) * cell;
        disc(push, x, (row - (rows - 1) / 2) * cell, cell * 0.46, Math.floor(1500 / Math.max(2, n)), { r: 1.2, rim: 0.93 });
      }
    },
  };
}

/** A month of tiles with the event's day lit. */
function month(date: Date | null): Shape {
  const y = date?.getFullYear() ?? 0;
  const m = date?.getMonth() ?? 0;
  const day = date?.getDate() ?? 0;
  return {
    key: `month-${y}-${m}-${day}`,
    draw(push) {
      const lead = date ? (new Date(y, m, 1).getDay() + 6) % 7 : 0; // Monday first
      const days = date ? new Date(y, m + 1, 0).getDate() : 30;
      const rows = Math.ceil((lead + days) / 7);
      const ch = 1.9 / rows;
      for (let d = 1; d <= days; d++) {
        const i = lead + d - 1;
        const x = ((i % 7) - 3) * 0.44;
        const cy = (Math.floor(i / 7) - (rows - 1) / 2) * ch;
        const on = d === day;
        if (on) disc(push, x, cy, ch * 0.47, 150, { r: 1.5, c: ACCENT });
        else disc(push, x, cy, ch * 0.3, 32, { r: 1.2 });
      }
    },
  };
}

const bell: Shape = {
  key: "bell",
  moving: true,
  draw(push, t) {
    // A short ring every few seconds.
    const beat = t % 4;
    const swing = beat < 1.2 ? Math.sin(beat * 18) * 0.16 * (1 - beat / 1.2) : 0;
    const cos = Math.cos(swing);
    const sin = Math.sin(swing);
    const put: Push = (x, y, r, c) => push(x * cos - (y + 0.9) * sin, x * sin + (y + 0.9) * cos - 0.9, r, c);
    fill(
      put,
      (x, y) => {
        const ax = Math.abs(x);
        if (Math.hypot(x, y + 0.84) < 0.1) return DOT;
        if (y > -0.74 && y < 0.5) {
          const f = (y + 0.74) / 1.24;
          const half = f < 0.35 ? 0.52 * Math.sqrt(1 - (1 - f / 0.35) ** 2) : 0.52 + 0.24 * ((f - 0.35) / 0.65) ** 2.4;
          return ax < half ? DOT : null;
        }
        if (y >= 0.5 && y < 0.62) return ax < 0.84 ? DOT : null;
        return Math.hypot(x, y - 0.74) < 0.17 && y > 0.68 ? ACCENT : null;
      },
      { step: 0.058 },
    );
  },
};

/** One row per item: a circle and a line about as long as its name. */
function rows(items: string[]): Shape {
  const list = (items.length ? items : ["", "", ""]).slice(0, 6);
  return {
    key: `rows-${list.map((s) => s.length).join()}`,
    draw(push) {
      const gap = Math.min(0.46, 1.8 / list.length);
      list.forEach((s, i) => {
        const y = (i - (list.length - 1) / 2) * gap;
        disc(push, -1.05, y, gap * 0.32, 90, { r: 1.2, rim: 0.86 });
        const len = Math.min(2, 0.7 + s.length * 0.09);
        for (let k = -1; k <= 1; k++) line(push, -0.72, y + k * 0.05, -0.72 + len, y + k * 0.05, Math.round(len * 34), 1.2);
      });
    },
  };
}

/** A dial of ticks that fills with the accent as time runs. */
function dial(progress: number, seconds: number): Shape {
  const p = Math.round(progress * 240) / 240;
  return {
    key: `dial-${p}-${seconds}`,
    draw(push) {
      for (let k = 0; k < 5; k++) ring(push, 0, 0, 0.95 - k * 0.055, 240, k === 0 ? 1.4 : 1.1, (f) => (f < p ? ACCENT : DOT));
      const mins = Math.min(60, Math.max(1, Math.round(seconds / 60)));
      if (seconds) disc(push, 0, 0, 0.5, mins * 6, { r: 1.2 });
    },
  };
}

/** The week as seven discs; the days you do it are full. */
function week(days: number[]): Shape {
  return {
    key: `week-${days.join()}`,
    draw(push) {
      [1, 2, 3, 4, 5, 6, 0].forEach((d, i) => {
        const x = (i - 3) * 0.56;
        if (days.includes(d)) disc(push, x, 0, 0.25, 190, { r: 1.4, rim: 0.92 });
        else ring(push, x, 0, 0.23, 34, 1.1);
      });
    },
  };
}

/** A sun over water. */
const sunset: Shape = {
  key: "sunset",
  moving: true,
  draw(push, t) {
    const n = 900;
    for (let i = 0; i < n; i++) {
      const d = Math.sqrt((i + 0.5) / n);
      const a = i * GOLDEN;
      const y = Math.sin(a) * d * 0.72 - 0.2;
      if (y < 0.22) push(Math.cos(a) * d * 0.72, y, 1.25);
    }
    for (let row = 0; row < 9; row++) {
      const f = row / 8;
      const half = 0.6 + f * 0.75;
      for (let i = 0; i < 44; i++) {
        const x = (i / 43 - 0.5) * 2;
        // Broken glints drifting sideways.
        const lit = Math.sin(x * 13 + row * 2.3 + t * (0.7 + f * 0.6)) > -0.15;
        push(x * half, 0.36 + f * 0.56, lit ? 1.3 : 0);
      }
    }
  },
};

/** Stacks of coins, taller for larger amounts. */
function coins(amount: number | null): Shape {
  const total = Math.min(21, Math.max(1, Math.round(Math.log2((amount ?? 1) + 1) * 2)));
  return {
    key: `coins-${total}`,
    draw(push) {
      const stacks = Math.ceil(total / 7);
      for (let s = 0; s < stacks; s++) {
        const high = Math.min(7, total - s * 7);
        const x = (s - (stacks - 1) / 2) * 1.05;
        for (let k = 0; k < high; k++) {
          const y = 0.72 - k * 0.22;
          const top = k === high - 1;
          for (let i = 0; i < 50; i++) {
            const a = (i / 50) * TAU;
            if (top || Math.sin(a) > -0.1) push(x + Math.cos(a) * 0.44, y + Math.sin(a) * 0.16, 1.2);
          }
          if (top) {
            for (let i = 0; i < 90; i++) {
              const d = Math.sqrt((i + 0.5) / 90) * 0.8;
              push(x + Math.cos(i * GOLDEN) * d * 0.44, y + Math.sin(i * GOLDEN) * d * 0.16, 1.2, ACCENT);
            }
          }
        }
      }
    },
  };
}

/** A ruler, with a marker resting on it. */
const ruler: Shape = {
  key: "ruler",
  moving: true,
  draw(push, t) {
    const w = 2.1;
    for (const y of [-0.42, 0.42]) line(push, -w, y, w, y, 150, 1.1);
    for (const x of [-w, w]) line(push, x, -0.42, x, 0.42, 26, 1.1);
    for (let i = 1; i < 40; i++) {
      const x = -w + (i / 40) * w * 2;
      const len = i % 10 === 0 ? 0.42 : i % 5 === 0 ? 0.3 : 0.18;
      line(push, x, -0.42, x, -0.42 + len, Math.round(len * 34), 1.1);
    }
    const x = Math.sin(t * 0.5) * 0.9;
    line(push, x, -0.72, x, 0.72, 60, 1.6, ACCENT);
    disc(push, x, -0.8, 0.09, 26, { r: 1.4, c: ACCENT });
  },
};

/** A rippling surface, coloured by height. */
const surface: Shape = {
  key: "surface",
  moving: true,
  draw(push, t) {
    const n = 44;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const u = (i / (n - 1) - 0.5) * 2;
        const v = (j / (n - 1) - 0.5) * 2;
        const h = Math.sin(u * 5 + t * 0.6) * Math.cos(v * 5);
        push((u - v) * 0.95, (u + v) * 0.42 - h * 0.3, 0.8 + (j + i) / (n * 2.2), RAMP + (h + 1) / 2);
      }
    }
  },
};

/** Two overlapping crowds, one per side of the question. */
function crowds(options: number): Shape {
  const n = Math.min(6, Math.max(2, options));
  return {
    key: `crowds-${n}`,
    draw(push) {
      const radius = n === 2 ? 0.72 : Math.min(0.62, 2.2 / n);
      for (let k = 0; k < n; k++) {
        disc(push, (k - (n - 1) / 2) * radius * 1.55, 0, radius, Math.floor(1300 / n), { r: 1.5, c: k % 2 ? ACCENT : DOT });
      }
    },
  };
}

const person: Shape = {
  key: "person",
  draw(push) {
    fill(
      push,
      (x, y) => {
        if (Math.hypot(x, y + 0.46) < 0.4) return DOT;
        if (y > 0.08 && y < 0.95) return Math.hypot(x / 0.86, (y - 0.95) / 0.85) < 1 ? DOT : null;
        return null;
      },
      { step: 0.056 },
    );
    ring(push, 0, -0.46, 0.48, 80, 1.3, () => ACCENT);
  },
};

const chain: Shape = {
  key: "chain",
  draw(push) {
    const link = (cx: number, c: number) => {
      for (let k = 0; k < 4; k++) {
        const r = 0.42 - k * 0.05;
        for (let i = 0; i < 150; i++) {
          // A stadium outline: two half circles joined by straights.
          const a = (i / 150) * TAU;
          const x = Math.cos(a);
          push(cx + x * r + Math.sign(x) * 0.34, Math.sin(a) * r, 1.3, c);
        }
        for (const s of [-1, 1]) line(push, cx - 0.34, s * r, cx + 0.34, s * r, 26, 1.3, c);
      }
    };
    link(-0.55, DOT);
    link(0.55, ACCENT);
  },
};

/** One dot per day left, up to a year. */
function days(count: number | null): Shape {
  const n = Math.min(366, Math.abs(count ?? 0)) || 1;
  return {
    key: `days-${n}`,
    draw(push) {
      const size = n > 150 ? 1.9 : n > 40 ? 3 : 5;
      for (let i = 0; i < n; i++) {
        const d = Math.sqrt((i + 0.5) / n) * Math.min(0.94, 0.3 + n / 60);
        push(Math.cos(i * GOLDEN) * d, Math.sin(i * GOLDEN) * d, i === 0 ? size + 0.8 : size, i === 0 ? ACCENT : DOT);
      }
    },
  };
}

/** Isometric die. */
const die: Shape = {
  key: "die",
  draw(push) {
    const C = 0.866;
    const n = 20;
    const face = (ax: number, ay: number, bx: number, by: number, pips: [number, number][], r: number) => {
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const u = (i + 0.5) / n;
          const v = (j + 0.5) / n;
          const pip = pips.some(([pu, pv]) => Math.hypot(u - pu, v - pv) < 0.115);
          push((ax * u + bx * v) * 0.95, (ay * u + by * v) * 0.95, pip ? 2.2 : r, pip ? ACCENT : DOT);
        }
      }
    };
    face(-C, -0.5, C, -0.5, [[0.5, 0.5]], 0.8);
    face(
      -C,
      -0.5,
      0,
      1,
      [
        [0.28, 0.28],
        [0.5, 0.5],
        [0.72, 0.72],
      ],
      1.2,
    );
    face(
      C,
      -0.5,
      0,
      1,
      [
        [0.28, 0.28],
        [0.72, 0.72],
        [0.28, 0.72],
        [0.72, 0.28],
        [0.5, 0.5],
      ],
      1.6,
    );
  },
};

/** A target that fills from the centre as the goal does. */
function target(progress: number): Shape {
  const p = Math.round(Math.min(1, Math.max(0, progress)) * 100) / 100;
  return {
    key: `target-${p}`,
    draw(push) {
      const n = 1300;
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const d = Math.sqrt(f);
        const band = Math.floor(d * 5);
        const a = i * GOLDEN;
        if (f < p) push(Math.cos(a) * d * 0.95, Math.sin(a) * d * 0.95, 1.6, ACCENT);
        else if (band % 2 === 0) push(Math.cos(a) * d * 0.95, Math.sin(a) * d * 0.95, 1.2);
      }
    },
  };
}

/** Handwriting: a few wavering lines, longer notes write more of them. */
function script(length: number): Shape {
  const lines = Math.min(5, Math.max(2, Math.ceil(length / 22)));
  return {
    key: `script-${lines}`,
    moving: true,
    draw(push, t) {
      for (let k = 0; k < lines; k++) {
        const y = (k - (lines - 1) / 2) * 0.4;
        const last = k === lines - 1;
        const len = last ? 1.9 : 3.6;
        const n = Math.round(len * 70);
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * len;
          const amp = 0.09 * (0.6 + 0.4 * Math.sin(x * 2.1 + k));
          push(x - 1.8, y + Math.sin(x * 15 + k * 2 + t * 0.8) * amp, 1.4, last && i > n - 8 ? ACCENT : DOT);
        }
      }
    },
  };
}

/** The sky over the place: a sun (or a moon at night), a cloud, and what falls from it. */
function weather(sky: Sky, dark: boolean): Shape {
  const cloudy = sky !== "clear";
  const cloud = (x: number, y: number) =>
    y < 0.3 && (Math.hypot(x + 0.5, y - 0.02) < 0.3 || Math.hypot(x + 0.08, y + 0.2) < 0.44 || Math.hypot(x - 0.46, y - 0.0) < 0.34 || (Math.abs(x) < 0.6 && y > 0));
  return {
    key: `weather-${sky}-${dark}`,
    moving: true,
    draw(push, t) {
      if (sky === "clear" || sky === "partly") {
        const [cx, cy, r] = cloudy ? [0.52, -0.42, 0.36] : [0, 0, 0.5];
        for (let i = 0; i < (cloudy ? 320 : 700); i++) {
          const d = Math.sqrt((i + 0.5) / (cloudy ? 320 : 700));
          const x = cx + Math.cos(i * GOLDEN) * d * r;
          const y = cy + Math.sin(i * GOLDEN) * d * r;
          // A crescent is the disc with a second one bitten out of it.
          const hidden = (cloudy && cloud(x, y)) || (dark && Math.hypot(x - cx - r * 0.45, y - cy + r * 0.25) < r * 0.85);
          push(x, y, hidden ? 0 : 1.4, ACCENT);
        }
        if (!dark) {
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * TAU + t * 0.12;
            for (let i = 0; i < 9; i++) {
              const d = r * (1.28 + i * 0.05);
              const x = cx + Math.cos(a) * d;
              const y = cy + Math.sin(a) * d;
              push(x, y, cloudy && cloud(x, y) ? 0 : 1.3, ACCENT);
            }
          }
        }
      }
      if (cloudy) fill(push, (x, y) => (cloud(x, y) ? DOT : null), { step: 0.052, r: 1.35 });
      if (sky === "fog") for (let k = 0; k < 3; k++) line(push, -0.8 + Math.sin(t * 0.5 + k * 2) * 0.12, 0.48 + k * 0.17, 0.8 + Math.sin(t * 0.5 + k * 2) * 0.12, 0.48 + k * 0.17, 70, 1.3);
      if (sky === "drizzle" || sky === "rain" || sky === "snow" || sky === "storm") {
        const snow = sky === "snow";
        for (let i = 0; i < (sky === "drizzle" ? 10 : 22); i++) {
          const f = (((i * 0.618) % 1) + t * (snow ? 0.18 : 0.7)) % 1;
          const x = -0.68 + ((i * 0.377) % 1) * 1.36 + (snow ? Math.sin(t + i) * 0.05 : -f * 0.1);
          const y = 0.4 + f * 0.55;
          if (snow) push(x, y, 2.3);
          else for (let k = 0; k < 4; k++) push(x + k * 0.006, y - k * 0.03, 1.3);
        }
      }
      if (sky === "storm") {
        line(push, 0.1, 0.34, -0.1, 0.64, 22, 2, ACCENT);
        line(push, -0.1, 0.64, 0.1, 0.62, 12, 2, ACCENT);
        line(push, 0.1, 0.62, -0.08, 0.95, 24, 2, ACCENT);
      }
    },
  };
}

/** Two speech bubbles: what was said, and the same in another language. */
const bubbles: Shape = {
  key: "bubbles",
  draw(push) {
    const bubble = (cx: number, cy: number, side: number, c: number) =>
      fill(
        push,
        (x, y) => {
          const dx = Math.max(0, Math.abs(x - cx) - 0.4);
          const dy = Math.max(0, Math.abs(y - cy) - 0.12);
          const tail = y > cy + 0.3 && y < cy + 0.56 && (x - cx) * side > 0.3 && (x - cx) * side < 0.3 + (cy + 0.6 - y) * 0.8;
          if (Math.hypot(dx, dy) >= 0.27 && !tail) return null;
          // Two lines of writing, left open.
          const row = Math.abs(y - cy + 0.1) < 0.035 ? 0.42 : Math.abs(y - cy - 0.1) < 0.035 ? 0.2 : 0;
          return row && x - cx > -0.42 && x - cx < row ? null : c;
        },
        { step: 0.05, w: 1.6, r: 1.35 },
      );
    bubble(-0.72, -0.38, -1, DOT);
    bubble(0.72, 0.3, 1, ACCENT);
  },
};

type Drawings = { [K in CardIntent]: (d: ParsedMap[K], extra: StageExtra) => Shape };

/** Values a card's own controls hold that its text doesn't (people stepper, running timer…). */
export type StageExtra = {
  people?: number;
  date?: Date | null;
  days?: number[];
  current?: number;
  progress?: number;
  hex?: string;
  /** The forecast, once it has loaded. */
  sky?: Sky;
  night?: boolean;
  /** The instant a live clock is showing. */
  at?: Date;
};

const DRAWINGS: Drawings = {
  event: (d, x) => month(x.date ?? d.date),
  reminder: () => bell,
  todo: (d) => rows(d.items),
  timer: (d, x) => dial(x.progress ?? 0, d.seconds ?? 0),
  habit: (d, x) => week(x.days ?? d.days),
  color: () => sunset,
  split: (d, x) => shares(x.people ?? d.people ?? 2),
  expense: (d) => coins(d.amount),
  convert: () => ruler,
  calc: () => surface,
  travel: () => globe,
  poll: (d) => crowds(d.options.length),
  contact: () => person,
  link: () => chain,
  countdown: (d) => days(d.days),
  timezone: (d, x) => {
    const tz = d.to?.tz ?? d.from.tz;
    const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .format(x.at ?? d.instant ?? new Date())
      .split(":")
      .map(Number);
    return clock(h, m);
  },
  weather: (_, x) => weather(x.sky ?? "partly", x.night ?? false),
  translate: () => bubbles,
  random: () => die,
  goal: (d, x) => target(d.target ? (x.current ?? d.current) / d.target : 0),
  note: (d) => script(d.title.length + d.body.length),
};

export function shapeFor<K extends CardIntent>(intent: K, data: ParsedMap[K], extra: StageExtra = {}): Shape {
  return DRAWINGS[intent](data, extra);
}
