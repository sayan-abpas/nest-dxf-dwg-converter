import { deflateSync } from 'zlib';
import { PaperSize } from '../../common/enums/cad.enum';
import { Scene } from '../interfaces/scene.interface';

export interface PlotOptions {
  paper?: PaperSize;
  monochrome?: boolean;
}

/** Short and long edge in millimetres. */
const PAPERS: Record<PaperSize, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
};

const POINTS_PER_MM = 72 / 25.4;
const MARGIN_MM = 10;
const HAIRLINE_MM = 0.13;

/** Single page vector PDF, drawing fitted to the chosen paper. */
export function renderPdf(scene: Scene, options: PlotOptions = {}): Buffer {
  const { minX, minY, maxX, maxY } = scene.bounds;
  const drawingW = maxX - minX || 1;
  const drawingH = maxY - minY || 1;

  const [short, long] = PAPERS[options.paper ?? PaperSize.A3];
  const landscape = drawingW >= drawingH;
  const pageW = (landscape ? long : short) * POINTS_PER_MM;
  const pageH = (landscape ? short : long) * POINTS_PER_MM;
  const margin = MARGIN_MM * POINTS_PER_MM;

  const k = Math.min(
    (pageW - margin * 2) / drawingW,
    (pageH - margin * 2) / drawingH,
  );
  const offsetX = (pageW - drawingW * k) / 2;
  const offsetY = (pageH - drawingH * k) / 2;

  const n = (v: number) => Number(v.toFixed(3));
  const path = (points: number[]) => {
    let out = '';
    for (let i = 0; i < points.length; i += 2) {
      const px = n(offsetX + (points[i] - minX) * k);
      const py = n(offsetY + (points[i + 1] - minY) * k);
      out += `${px} ${py} ${i ? 'l' : 'm'}\n`;
    }
    return out;
  };
  const rgb = (color: number) => {
    if (options.monochrome) return '0 0 0';
    const c = (shift: number) => n(((color >> shift) & 255) / 255);
    return `${c(16)} ${c(8)} ${c(0)}`;
  };

  // Round caps and joins (also makes zero length "point" strokes visible).
  const chunks: string[] = ['1 J 1 j\n'];
  let stroke = '';
  let fill = '';
  let width = -1;

  for (const p of scene.primitives) {
    if (p.kind === 'stroke') {
      const color = rgb(p.color);
      const w = n(
        p.worldWidth
          ? p.worldWidth * k
          : (p.lineweight || HAIRLINE_MM) * POINTS_PER_MM,
      );
      if (color !== stroke) chunks.push(`${(stroke = color)} RG\n`);
      if (w !== width) chunks.push(`${(width = w)} w\n`);
      chunks.push(path(p.points), 'S\n');
    } else {
      const color = rgb(p.color);
      if (color !== fill) chunks.push(`${(fill = color)} rg\n`);
      for (const ring of p.rings) chunks.push(path(ring), 'h\n');
      chunks.push(p.rule === 'evenodd' ? 'f*\n' : 'f\n');
    }
  }

  return assemble(chunks, n(pageW), n(pageH));
}

/** Writes the PDF file structure around one compressed content stream. */
function assemble(chunks: string[], width: number, height: number): Buffer {
  const content = deflateSync(Buffer.from(chunks.join(''), 'latin1'));
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << >> >>`,
    ),
    Buffer.concat([
      Buffer.from(
        `<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`,
      ),
      content,
      Buffer.from('\nendstream'),
    ]),
  ];

  const parts: Buffer[] = [
    Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1'),
  ];
  let offset = parts[0].length;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    const object = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      body,
      Buffer.from('\nendobj\n'),
    ]);
    offsets.push(offset);
    offset += object.length;
    parts.push(object);
  });

  const table = offsets
    .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('');
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}` +
        `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}
