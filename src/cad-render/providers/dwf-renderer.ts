import { Scene } from '../interfaces/scene.interface';
import { PlotOptions } from './pdf-renderer';

/** Logical units across the longer side of the drawing (31 bit space). */
const EXTENT = 10_000_000;
/** Nominal plot width used to turn millimetre line weights into units. */
const NOMINAL_MM = 400;
const MAX_VERTICES = 250;

/**
 * Writes a classic single stream DWF (WHIP! ASCII opcodes):
 *   (DWF V00.30) header, (Color), (LineWeight), F/f fill mode,
 *   P polyline / polygon, (EndOfDWF) trailer. Y axis points up, as in CAD.
 */
export function renderDwf(scene: Scene, options: PlotOptions = {}): Buffer {
  const { minX, minY, maxX, maxY } = scene.bounds;
  const k = EXTENT / (Math.max(maxX - minX, maxY - minY) || 1);
  const margin = EXTENT / 50;
  const px = (v: number) => Math.round((v - minX) * k + margin);
  const py = (v: number) => Math.round((v - minY) * k + margin);
  const right = px(maxX) + margin;
  const top = py(maxY) + margin;

  const chunks: string[] = [
    '(DWF V00.30)\n',
    '(DrawingInfo\n',
    `(Bounds 0,0 ${right},${top})\n`,
    '(Background 255,255,255,255)\n',
    `(View 0,0 ${right},${top})\n`,
    ')\n',
  ];

  let color = -1;
  let weight = -1;
  let filling = false;

  const setColor = (value: number) => {
    const next = options.monochrome ? 0 : value;
    if (next === color) return;
    color = next;
    chunks.push(
      `(Color ${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},255)\n`,
    );
  };
  const setFill = (value: boolean) => {
    if (value === filling) return;
    filling = value;
    chunks.push(value ? 'F\n' : 'f\n');
  };

  /** Grid vertices of a path, without consecutive repeats. */
  const grid = (points: number[], close = false): string[] => {
    const out: string[] = [];
    for (let i = 0; i < points.length; i += 2) {
      const vertex = `${px(points[i])},${py(points[i + 1])}`;
      if (vertex !== out[out.length - 1]) out.push(vertex);
    }
    if (close) out.push(out[0]);
    return out;
  };
  const polyline = (vertices: string[]) =>
    chunks.push(`P ${vertices.length} ${vertices.join(' ')}\n`);

  for (const p of scene.primitives) {
    setColor(p.color);
    if (p.kind === 'stroke') {
      setFill(false);
      const w = Math.round(
        p.worldWidth ? p.worldWidth * k : (p.lineweight * EXTENT) / NOMINAL_MM,
      );
      if (w !== weight) chunks.push(`(LineWeight ${(weight = w)})\n`);
      const vertices = grid(p.points);
      if (vertices.length === 1) vertices.push(vertices[0]);
      // Long paths are split; neighbouring pieces share one vertex.
      for (let at = 0; at < vertices.length - 1; at += MAX_VERTICES - 1) {
        polyline(vertices.slice(at, at + MAX_VERTICES));
      }
    } else {
      setFill(true);
      // DWF fills use the even-odd rule, so loops joined by a path that is
      // walked there and back give one polygon with correct holes.
      const [first, ...rest] = p.rings.map((ring) => grid(ring, true));
      const polygon = first;
      const anchor = first[0];
      for (const ring of rest) polygon.push(...ring, anchor);
      if (polygon.length >= 3) polyline(polygon);
    }
  }

  chunks.push('(EndOfDWF)');
  return Buffer.from(chunks.join(''), 'latin1');
}
