import { DxfEntity } from '../interfaces/dxf.interface';
import { segmentsFor } from '../utils/geometry.util';

/** Logical SAT lines of a REGION / 3DSOLID / BODY record, deciphered. */
export function satLines(e: DxfEntity): string[] {
  const lines: string[] = [];
  // Group 1 starts a line, group 3 continues it.
  e.codes.forEach((code, i) => {
    if (code === 1) lines.push(e.values[i]);
    else if (code === 3) lines[lines.length - 1] += e.values[i];
  });
  // "^ " is an escaped caret, which deciphers to "A".
  return lines.map((line) =>
    line
      .replace(/\^ /g, '^')
      .replace(/[!-~]/g, (c) => String.fromCharCode(159 - c.charCodeAt(0))),
  );
}

type Vector = [number, number, number];

/**
 * Edges of the embedded ACIS model as top view polylines (flat x, y). Straight
 * and elliptical edges are exact; other curve types become their chord.
 * Returns nothing for binary (R2013+) solid data.
 */
export function acisEdges(e: DxfEntity): number[][] {
  const lines = satLines(e);
  if (lines.length < 4) return [];
  const records = lines
    .slice(3) // header
    .join(' ')
    .split('#')
    .map((record) => record.trim().split(/\s+/));

  const at = (pointer: string) => records[Number(pointer.slice(1))];
  const isPointer = (token: string) => /^\$\d+$/.test(token);
  /** Numbers following the last pointer of a geometry record. */
  const data = (record: string[]) => {
    let last = 0;
    record.forEach((token, i) => token.startsWith('$') && (last = i));
    return record.slice(last + 1).map(Number);
  };

  const transform = records.find((r) => r[0] === 'transform');
  const m = transform ? data(transform) : null;
  const place = ([x, y, z]: Vector): number[] =>
    m
      ? [
          (x * m[0] + y * m[3] + z * m[6]) * m[12] + m[9],
          (x * m[1] + y * m[4] + z * m[7]) * m[12] + m[10],
        ]
      : [x, y];

  const out: number[][] = [];
  for (const edge of records) {
    if (edge[0] !== 'edge') continue;
    const ends: { point: Vector; t: number }[] = [];
    let curve: string[];
    edge.forEach((token, i) => {
      if (!isPointer(token)) return;
      const target = at(token);
      if (target?.[0] === 'vertex') {
        const point = target.filter(isPointer).map(at);
        const found = point.find((r) => r?.[0] === 'point');
        if (found) {
          ends.push({
            point: data(found).slice(0, 3) as Vector,
            t: Number(edge[i + 1]),
          });
        }
      } else if (target?.[0].endsWith('-curve')) curve = target;
    });
    if (ends.length < 2) continue;

    if (curve?.[0] === 'ellipse-curve') {
      const [cx, cy, cz, nx, ny, nz, ux, uy, uz, ratio] = data(curve);
      const vx = (ny * uz - nz * uy) * ratio;
      const vy = (nz * ux - nx * uz) * ratio;
      const vz = (nx * uy - ny * ux) * ratio;
      // A reversed edge runs against its curve: parameters are negated.
      const sign = edge.includes('reversed') ? -1 : 1;
      const [from, to] = [ends[0].t, ends[1].t];
      const steps = segmentsFor(to - from);
      const points: number[] = [];
      for (let i = 0; i <= steps; i++) {
        const t = sign * (from + ((to - from) * i) / steps);
        const c = Math.cos(t);
        const s = Math.sin(t);
        points.push(
          ...place([
            cx + ux * c + vx * s,
            cy + uy * c + vy * s,
            cz + uz * c + vz * s,
          ]),
        );
      }
      out.push(points);
    } else {
      out.push([...place(ends[0].point), ...place(ends[1].point)]);
    }
  }
  return out;
}
