/** 2D affine transform [a, b, c, d, e, f]: x' = a*x + c*y + e, y' = b*x + d*y + f */
export type Matrix = [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function translate(x: number, y: number): Matrix {
  return [1, 0, 0, 1, x, y];
}

export function scale(x: number, y: number): Matrix {
  return [x, 0, 0, y, 0, 0];
}

export function rotate(radians: number): Matrix {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return [c, s, -s, c, 0, 0];
}

export function apply(m: Matrix, points: number[]): number[] {
  const out = new Array<number>(points.length);
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    out[i] = m[0] * x + m[2] * y + m[4];
    out[i + 1] = m[1] * x + m[3] * y + m[5];
  }
  return out;
}

/** Average length scaling of a transform (for dash patterns and widths). */
export function scaleOf(m: Matrix): number {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
}

/**
 * Object Coordinate System -> world XY (top view), using AutoCAD's
 * "arbitrary axis algorithm" for the extrusion direction.
 */
export function ocsMatrix(
  nx: number,
  ny: number,
  nz: number,
  elevation: number,
): Matrix {
  const length = Math.hypot(nx, ny, nz) || 1;
  nx /= length;
  ny /= length;
  nz /= length;
  if (nx === 0 && ny === 0 && nz > 0) return IDENTITY;

  const nearZ = Math.abs(nx) < 1 / 64 && Math.abs(ny) < 1 / 64;
  let ax = nearZ ? nz : -ny;
  let ay = nearZ ? 0 : nx;
  let az = nearZ ? -nx : 0;
  const al = Math.hypot(ax, ay, az) || 1;
  ax /= al;
  ay /= al;
  az /= al;
  const bx = ny * az - nz * ay;
  const by = nz * ax - nx * az;
  return [ax, ay, bx, by, nx * elevation, ny * elevation];
}

export function segmentsFor(sweep: number): number {
  return Math.max(2, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * 96));
}

/** Points on an elliptical arc given centre and the two axis vectors. */
export function ellipsePoints(
  cx: number,
  cy: number,
  ux: number,
  uy: number,
  vx: number,
  vy: number,
  start: number,
  sweep: number,
): number[] {
  const n = segmentsFor(sweep);
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = start + (sweep * i) / n;
    const c = Math.cos(t);
    const s = Math.sin(t);
    out.push(cx + ux * c + vx * s, cy + uy * c + vy * s);
  }
  return out;
}

export function arcPoints(
  cx: number,
  cy: number,
  radius: number,
  start: number,
  sweep: number,
): number[] {
  return ellipsePoints(cx, cy, radius, 0, 0, radius, start, sweep);
}

/** Appends the arc of a polyline segment with bulge (excluding the start). */
export function pushBulge(
  out: number[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bulge: number,
): void {
  const chord = Math.hypot(x1 - x0, y1 - y0);
  if (!bulge || !chord) {
    out.push(x1, y1);
    return;
  }
  const sweep = 4 * Math.atan(bulge);
  const offset = (1 - bulge * bulge) / (4 * bulge);
  const cx = (x0 + x1) / 2 - (y1 - y0) * offset;
  const cy = (y0 + y1) / 2 + (x1 - x0) * offset;
  const start = Math.atan2(y0 - cy, x0 - cx);
  const points = arcPoints(cx, cy, Math.hypot(x0 - cx, y0 - cy), start, sweep);
  for (let i = 2; i < points.length - 2; i++) out.push(points[i]);
  out.push(x1, y1);
}

/** Samples a (rational) B-spline with De Boor's algorithm. */
export function splinePoints(
  degree: number,
  knots: number[],
  controls: number[],
  weights: number[],
): number[] {
  const count = controls.length / 2;
  if (count < 2) return controls;
  if (degree < 1 || knots.length < count + degree + 1) return controls;

  const low = knots[degree];
  const high = knots[count];
  const samples = Math.min(2000, Math.max(16, count * 12));
  const out: number[] = [];
  let span = degree;

  for (let s = 0; s <= samples; s++) {
    const u = low + ((high - low) * s) / samples;
    while (span < count - 1 && u >= knots[span + 1]) span++;

    const d: number[][] = [];
    for (let j = 0; j <= degree; j++) {
      const i = span - degree + j;
      const w = weights[i] ?? 1;
      d.push([controls[i * 2] * w, controls[i * 2 + 1] * w, w]);
    }
    for (let r = 1; r <= degree; r++) {
      for (let j = degree; j >= r; j--) {
        const i = span - degree + j;
        const denominator = knots[i + degree - r + 1] - knots[i];
        const a = denominator ? (u - knots[i]) / denominator : 0;
        for (let k = 0; k < 3; k++)
          d[j][k] = (1 - a) * d[j - 1][k] + a * d[j][k];
      }
    }
    const [x, y, w] = d[degree];
    out.push(x / (w || 1), y / (w || 1));
  }
  return out;
}

/** Smooth curve through fit points (used when a spline has no control points). */
export function fitCurvePoints(fit: number[], closed: boolean): number[] {
  const count = fit.length / 2;
  if (count < 3) return fit;
  const at = (i: number): [number, number] => {
    const k = closed
      ? (i + count) % count
      : Math.max(0, Math.min(count - 1, i));
    return [fit[k * 2], fit[k * 2 + 1]];
  };
  const out: number[] = [fit[0], fit[1]];
  const segments = closed ? count : count - 1;
  for (let i = 0; i < segments; i++) {
    const p = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 1; s <= 16; s++) {
      const t = s / 16;
      for (let k = 0; k < 2; k++) {
        const [a, b, c, d] = [p[0][k], p[1][k], p[2][k], p[3][k]];
        out.push(
          0.5 *
            (2 * b +
              (c - a) * t +
              (2 * a - 5 * b + 4 * c - d) * t * t +
              (3 * b - a - 3 * c + d) * t * t * t),
        );
      }
    }
  }
  return out;
}

/**
 * Splits a path into its visible dashes. Pattern: positive = dash,
 * negative = gap, 0 = dot. `phase` is the distance into the pattern at the start.
 */
export function dashPath(
  points: number[],
  pattern: number[],
  phase = 0,
): number[][] {
  const period = pattern.reduce((sum, v) => sum + Math.abs(v), 0);
  let total = 0;
  for (let i = 2; i < points.length; i += 2) {
    total += Math.hypot(
      points[i] - points[i - 2],
      points[i + 1] - points[i - 1],
    );
  }
  // Very fine patterns would read as a solid line and explode the output.
  if (!period || total / period > 1500) return [points];

  const dot = period / 200;
  const lengths = pattern.map((v) => (v === 0 ? dot : Math.abs(v)));
  const visible = pattern.map((v) => v >= 0);

  let index = 0;
  let used = ((phase % period) + period) % period;
  while (used >= lengths[index]) {
    used -= lengths[index];
    index = (index + 1) % lengths.length;
  }
  let remaining = lengths[index] - used;

  const dashes: number[][] = [];
  let current: number[] = visible[index] ? [points[0], points[1]] : null;

  for (let i = 2; i < points.length; i += 2) {
    let x = points[i - 2];
    let y = points[i - 1];
    let left = Math.hypot(points[i] - x, points[i + 1] - y);
    if (!left) continue;
    const dx = (points[i] - x) / left;
    const dy = (points[i + 1] - y) / left;

    while (left > remaining) {
      x += dx * remaining;
      y += dy * remaining;
      left -= remaining;
      if (current) {
        current.push(x, y);
        dashes.push(current);
      }
      index = (index + 1) % lengths.length;
      remaining = lengths[index];
      current = visible[index] ? [x, y] : null;
    }
    remaining -= left;
    if (current) current.push(points[i], points[i + 1]);
  }
  if (current && current.length >= 4) dashes.push(current);
  return dashes;
}
