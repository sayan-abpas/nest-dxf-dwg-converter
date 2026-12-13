import { Scene } from '../interfaces/scene.interface';

/** Grid units across the longer side of the drawing. */
const EXTENT = 200_000;

/**
 * Compact preview: integer grid with relative path commands (survey
 * coordinates are huge, drawings have millions of points). Only numbers and
 * colours reach the markup.
 */
export function renderSvg(scene: Scene): string {
  const { minX, minY, maxX, maxY } = scene.bounds;
  const k = EXTENT / (Math.max(maxX - minX, maxY - minY) || 1);
  const margin = EXTENT / 50;
  const x = (v: number) => Math.round((v - minX) * k + margin);
  const y = (v: number) => Math.round((maxY - v) * k + margin);

  const path = (points: number[], close: boolean) => {
    let lastX = x(points[0]);
    let lastY = y(points[1]);
    let d = `M${lastX} ${lastY}l`;
    let moved = false;
    for (let i = 2; i < points.length; i += 2) {
      const nextX = x(points[i]);
      const nextY = y(points[i + 1]);
      if (nextX === lastX && nextY === lastY) continue;
      d += `${nextX - lastX} ${nextY - lastY} `;
      lastX = nextX;
      lastY = nextY;
      moved = true;
    }
    // A zero length segment still draws a dot (POINT entities).
    if (!moved) d += '0 0';
    return close ? `${d}z` : d;
  };

  const out: string[] = [];
  let attributes = '';
  let data: string[] = [];
  const flush = () => {
    if (data.length) out.push(`<path ${attributes} d="${data.join('')}"/>`);
    data = [];
  };

  for (const p of scene.primitives) {
    let next: string;
    let d: string;
    if (p.kind === 'stroke') {
      const width = p.worldWidth
        ? `stroke-width="${Math.max(1, Math.round(p.worldWidth * k))}" stroke-linecap="butt"`
        : `stroke-width="${p.lineweight > 0.3 ? 2 : 1}" vector-effect="non-scaling-stroke"`;
      next = `fill="none" stroke="${hex(p.color)}" ${width}`;
      d = path(p.points, false);
    } else {
      next = `fill="${hex(p.color)}" fill-rule="${p.rule}"`;
      d = p.rings.map((r) => path(r, true)).join('');
    }
    // Keep drawing order: only neighbours with the same style are merged.
    // Even-odd fills are not merged, overlapping shapes would cancel out.
    if (
      next !== attributes ||
      data.length >= 2000 ||
      (p.kind === 'fill' && p.rule === 'evenodd')
    ) {
      flush();
      attributes = next;
    }
    data.push(d);
  }
  flush();

  const width = Math.round((maxX - minX) * k + margin * 2);
  const height = Math.round((maxY - minY) * k + margin * 2);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" ` +
    `stroke-linecap="round" stroke-linejoin="round">${out.join('')}</svg>`
  );
}

export function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
