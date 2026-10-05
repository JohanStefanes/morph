/**
 * The outline of the Morph island (MorphIsland.tsx) as an SVG path, rebuilt every frame.
 *
 * At rest it is a rounded rectangle whose edges flex with speed (bulges and bows). For the
 * showier moves it can also be rotated, rippled by a wave running around its edge, or split
 * into two drops joined by a thinning neck.
 */

export type IslandShape = {
  /** Horizontal centre. */
  cx: number;
  top: number;
  w: number;
  h: number;
  /** Corner radius. */
  r: number;
  /** Middle of the top edge pushed up (down when negative). */
  topBulge: number;
  /** Middle of the bottom edge pushed down (up when negative). */
  bottomBulge: number;
  /** Middle of each side pushed out. */
  bow: number;
  /** Rotation about the centre, in degrees. */
  rot: number;
  /** Amplitude of a wave running around the edge, in px. */
  wave: number;
  /** How many crests the wave has. */
  lobes: number;
  /** Where the wave is, in radians; animate it to make the ripple travel. */
  phase: number;
  /** Half the distance between two drops; 0 is one shape. */
  twin: number;
};

const K = 0.5523; // cubic control distance for a quarter circle

/** Flexing only as much as the shape has room for: a small drop barely deforms. */
const flexOf = (w: number, h: number) => Math.min(1, w / 160, h / 80);

export function islandPath(s: IslandShape): string {
  if (s.w < 0.5 || s.h < 0.5) return "M 0 0 Z";
  if (s.twin > 0.5) return twinPath(s);
  if (s.wave < 0.3 && Math.abs(s.rot) < 0.2) return flexRect(s);
  return sampledPath(s);
}

/** The resting shape: exact cubic corners, edges flexed by the bulges and bow. */
function flexRect({ cx, top, w, h, r, topBulge, bottomBulge, bow }: IslandShape) {
  const a = w / 2;
  const rr = Math.max(0, Math.min(r, a, h / 2));
  const L = cx - a;
  const R = cx + a;
  const T = top;
  const B = top + h;
  const yMid = (T + B) / 2;
  const third = Math.max(0, a - rr) / 1.5;
  const flex = flexOf(w, h);
  const tb = topBulge * flex;
  const bb = bottomBulge * flex;
  const bw = bow * flex;
  return [
    `M ${L + rr} ${T}`,
    `C ${cx - third} ${T - tb} ${cx + third} ${T - tb} ${R - rr} ${T}`,
    `C ${R - rr + rr * K} ${T} ${R} ${T + rr - rr * K} ${R} ${T + rr}`,
    `C ${R + bw} ${yMid} ${R + bw} ${yMid} ${R} ${B - rr}`,
    `C ${R} ${B - rr + rr * K} ${R - rr + rr * K} ${B} ${R - rr} ${B}`,
    `C ${cx + third} ${B + bb} ${cx - third} ${B + bb} ${L + rr} ${B}`,
    `C ${L + rr - rr * K} ${B} ${L} ${B - rr + rr * K} ${L} ${B - rr}`,
    `C ${L - bw} ${yMid} ${L - bw} ${yMid} ${L} ${T + rr}`,
    `C ${L} ${T + rr - rr * K} ${L + rr - rr * K} ${T} ${L + rr} ${T}`,
    "Z",
  ].join(" ");
}

type Pt = { x: number; y: number; nx: number; ny: number };

/** Evenly spaced points (with outward normals) around a rounded rectangle, clockwise from the top-left. */
function roundedRectPoints(cx: number, cy: number, a: number, b: number, rr: number, n: number): Pt[] {
  const sx = 2 * (a - rr);
  const sy = 2 * (b - rr);
  const arc = (Math.PI * rr) / 2;
  const corner = (ox: number, oy: number, from: number) => (t: number) => {
    const ang = from + (rr > 0 ? t / rr : 0);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return { x: ox + rr * c, y: oy + rr * s, nx: c, ny: s };
  };
  const segments: [number, (t: number) => Pt][] = [
    [sx, (t) => ({ x: cx - a + rr + t, y: cy - b, nx: 0, ny: -1 })],
    [arc, corner(cx + a - rr, cy - b + rr, -Math.PI / 2)],
    [sy, (t) => ({ x: cx + a, y: cy - b + rr + t, nx: 1, ny: 0 })],
    [arc, corner(cx + a - rr, cy + b - rr, 0)],
    [sx, (t) => ({ x: cx + a - rr - t, y: cy + b, nx: 0, ny: 1 })],
    [arc, corner(cx - a + rr, cy + b - rr, Math.PI / 2)],
    [sy, (t) => ({ x: cx - a, y: cy + b - rr - t, nx: -1, ny: 0 })],
    [arc, corner(cx - a + rr, cy - b + rr, Math.PI)],
  ];
  const perimeter = segments.reduce((sum, [len]) => sum + len, 0);
  const points: Pt[] = [];
  for (let i = 0; i < n; i++) {
    let d = (i / n) * perimeter;
    for (let k = 0; k < segments.length; k++) {
      const [len, at] = segments[k];
      if (d <= len || k === segments.length - 1) {
        points.push(at(Math.min(d, len)));
        break;
      }
      d -= len;
    }
  }
  return points;
}

/** The rotated / rippling shape: sampled points, displaced, joined by a smooth closed curve. */
function sampledPath(s: IslandShape) {
  const a = s.w / 2;
  const b = s.h / 2;
  const cx = s.cx;
  const cy = s.top + b;
  const rr = Math.max(0, Math.min(s.r, a, b));
  const flex = flexOf(s.w, s.h);
  const rad = (s.rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pts = roundedRectPoints(cx, cy, a, b, rr, 96).map((p) => {
    let x = p.x;
    let y = p.y;
    // The same edge flex as the resting shape, so switching between the two doesn't jump.
    const u = (x - cx) / a;
    const v = (y - cy) / b;
    if (p.ny < 0) y -= 0.75 * s.topBulge * flex * Math.max(0, 1 - u * u);
    if (p.ny > 0) y += 0.75 * s.bottomBulge * flex * Math.max(0, 1 - u * u);
    if (p.nx !== 0) x += Math.sign(p.nx) * 0.75 * s.bow * flex * Math.max(0, 1 - v * v);
    // The ripple: push each point along its normal by a wave travelling around the centre.
    const theta = Math.atan2(y - cy, x - cx);
    const push = s.wave * Math.sin(s.lobes * theta + s.phase);
    x += p.nx * push;
    y += p.ny * push;
    // Spin about the centre.
    const dx = x - cx;
    const dy = y - cy;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  });
  return smoothClosed(pts);
}

/** A closed Catmull-Rom spline through the points, as cubic Béziers. */
function smoothClosed(pts: { x: number; y: number }[]) {
  const n = pts.length;
  const f = (v: number) => v.toFixed(2);
  let d = `M ${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    d += ` C ${f(p1.x + (p2.x - p0.x) / 6)} ${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)} ${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return `${d} Z`;
}

/** Two drops either side of the centre, joined by a neck that thins and snaps as they part. */
function twinPath(s: IslandShape) {
  const drop = (cx: number) =>
    flexRect({ ...s, cx, topBulge: 0, bottomBulge: 0, bow: 0 });
  const cy = s.top + s.h / 2;
  const reach = s.w * 0.95;
  let neck = "";
  if (s.twin < reach) {
    const nh = s.h * 0.62 * Math.pow(1 - s.twin / reach, 1.4);
    const pinch = nh * 0.12; // how far the waist pinches in at the middle
    const L = s.cx - s.twin;
    const R = s.cx + s.twin;
    neck = ` M ${L} ${cy - nh / 2} Q ${s.cx} ${cy - pinch} ${R} ${cy - nh / 2} L ${R} ${cy + nh / 2} Q ${s.cx} ${cy + pinch} ${L} ${cy + nh / 2} Z`;
  }
  return `${drop(s.cx - s.twin)} ${drop(s.cx + s.twin)}${neck}`;
}
