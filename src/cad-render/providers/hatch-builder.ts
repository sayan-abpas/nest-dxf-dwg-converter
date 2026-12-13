import { DxfEntity } from '../interfaces/dxf.interface';
import {
  arcPoints,
  dashPath,
  ellipsePoints,
  pushBulge,
  splinePoints,
} from '../utils/geometry.util';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const MAX_LINES = 6000;

export interface HatchShape {
  solid: boolean;
  /** Boundary loops in the hatch's own (OCS) coordinates. */
  rings: number[][];
  /** Pattern segments clipped to the boundary; null when far too dense. */
  lines(): number[][] | null;
}

interface PatternLine {
  angle: number;
  baseX: number;
  baseY: number;
  offsetX: number;
  offsetY: number;
  dashes: number[];
}

/** HATCH group codes are positional, so they are read with a cursor. */
export function hatchRings(e: DxfEntity): HatchShape {
  let at = 0;
  const read = (code: number, fallback = 0): number => {
    while (at < e.codes.length && e.codes[at] !== code) at++;
    return at < e.codes.length ? parseFloat(e.values[at++]) || 0 : fallback;
  };
  const optional = (code: number, fallback = 0): number =>
    e.codes[at] === code ? parseFloat(e.values[at++]) || 0 : fallback;

  const solid = read(70) === 1;
  const rings: number[][] = [];
  const paths = read(91);

  for (let p = 0; p < paths && at < e.codes.length; p++) {
    const flags = read(92);
    const ring: number[] = [];

    if (flags & 2) {
      const hasBulge = read(72);
      read(73);
      const count = read(93);
      const vertices: number[][] = [];
      for (let i = 0; i < count && at < e.codes.length; i++) {
        const x = read(10);
        const y = read(20);
        vertices.push([x, y, hasBulge ? optional(42) : 0]);
      }
      if (vertices.length) {
        ring.push(vertices[0][0], vertices[0][1]);
        vertices.forEach(([x, y, bulge], i) => {
          const [nx, ny] = vertices[(i + 1) % vertices.length];
          pushBulge(ring, x, y, nx, ny, bulge);
        });
      }
    } else {
      const edges = read(93);
      for (let i = 0; i < edges && at < e.codes.length; i++) {
        const type = read(72);
        if (type === 1) {
          ring.push(read(10), read(20), read(11), read(21));
        } else if (type === 2) {
          const [cx, cy, radius] = [read(10), read(20), read(40)];
          const [start, end, ccw] = [read(50) * DEG, read(51) * DEG, read(73)];
          const sweep = (((end - start) % TAU) + TAU) % TAU || TAU;
          // Clockwise edges store mirrored angles.
          ring.push(
            ...arcPoints(
              cx,
              cy,
              radius,
              ccw ? start : -start,
              ccw ? sweep : -sweep,
            ),
          );
        } else if (type === 3) {
          const [cx, cy, ux, uy] = [read(10), read(20), read(11), read(21)];
          const ratio = read(40);
          const [start, end, ccw] = [read(50) * DEG, read(51) * DEG, read(73)];
          const sweep = (((end - start) % TAU) + TAU) % TAU || TAU;
          ring.push(
            ...ellipsePoints(
              cx,
              cy,
              ux,
              uy,
              -uy * ratio,
              ux * ratio,
              ccw ? start : -start,
              ccw ? sweep : -sweep,
            ),
          );
        } else if (type === 4) {
          const degree = read(94);
          read(73);
          read(74);
          const knotCount = read(95);
          const controlCount = read(96);
          const knots: number[] = [];
          const controls: number[] = [];
          const weights: number[] = [];
          for (let k = 0; k < knotCount; k++) knots.push(read(40));
          for (let k = 0; k < controlCount; k++) {
            controls.push(read(10), read(20));
            if (e.codes[at] === 42) weights.push(optional(42));
          }
          if (e.codes[at] === 97) {
            const fit = optional(97);
            for (let k = 0; k < fit; k++) {
              read(11);
              read(21);
            }
            optional(12);
            optional(22);
            optional(13);
            optional(23);
          }
          ring.push(...splinePoints(degree, knots, controls, weights));
        }
      }
    }
    if (ring.length >= 6) rings.push(ring);

    // Skip the handles of the boundary source objects.
    const sources = read(97);
    for (let i = 0; i < sources; i++) read(330);
  }

  const lines = (): number[][] | null => {
    const count = read(78);
    const patterns: PatternLine[] = [];
    for (let i = 0; i < count && at < e.codes.length; i++) {
      const line: PatternLine = {
        angle: read(53) * DEG,
        baseX: read(43),
        baseY: read(44),
        offsetX: read(45),
        offsetY: read(46),
        dashes: [],
      };
      const dashCount = read(79);
      for (let k = 0; k < dashCount; k++) line.dashes.push(read(49));
      patterns.push(line);
    }
    const out: number[][] = [];
    for (const pattern of patterns) {
      if (!clip(rings, pattern, out)) return null;
    }
    return out;
  };

  return { solid, rings, lines };
}

/** Even-odd scanline clipping of one pattern line family. */
function clip(rings: number[][], p: PatternLine, out: number[][]): boolean {
  const cos = Math.cos(p.angle);
  const sin = Math.sin(p.angle);
  // Rotate into a frame where the family is horizontal.
  const u = (x: number, y: number) => x * cos + y * sin;
  const v = (x: number, y: number) => -x * sin + y * cos;

  const step = v(p.offsetX, p.offsetY);
  const shift = u(p.offsetX, p.offsetY);
  if (!step) return true;

  const baseU = u(p.baseX, p.baseY);
  const baseV = v(p.baseX, p.baseY);

  let low = Infinity;
  let high = -Infinity;
  const edges: number[][] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const edge = [
        u(ring[i], ring[i + 1]),
        v(ring[i], ring[i + 1]),
        u(ring[j], ring[j + 1]),
        v(ring[j], ring[j + 1]),
      ];
      edges.push(edge);
      low = Math.min(low, edge[1]);
      high = Math.max(high, edge[1]);
    }
  }

  const from = Math.ceil((step > 0 ? low - baseV : high - baseV) / step);
  const to = Math.floor((step > 0 ? high - baseV : low - baseV) / step);
  if (to - from > MAX_LINES || out.length > MAX_LINES * 4) return false;

  for (let k = from; k <= to; k++) {
    const y = baseV + k * step;
    const hits: number[] = [];
    for (const [x0, y0, x1, y1] of edges) {
      if (y0 <= y !== y1 <= y) {
        hits.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    hits.sort((a, b) => a - b);
    const origin = baseU + k * shift;
    for (let i = 0; i + 1 < hits.length; i += 2) {
      const a = hits[i];
      const b = hits[i + 1];
      const segment = [
        a * cos - y * sin,
        a * sin + y * cos,
        b * cos - y * sin,
        b * sin + y * cos,
      ];
      if (p.dashes.length) {
        out.push(...dashPath(segment, p.dashes, a - origin));
      } else out.push(segment);
    }
  }
  return true;
}
