import { PaperSize } from '../../common/enums/cad.enum';
import { parseDxf } from './dxf-parser';
import { renderDwf } from './dwf-renderer';
import { compare } from './fidelity-checker';
import { FontLibrary } from './font-library';
import { renderPdf } from './pdf-renderer';
import { SceneBuilder } from './scene-builder';
import { renderSvg } from './svg-renderer';

/** Builds DXF text from "code, value" pairs. */
const dxf = (...pairs: (string | number)[]) => pairs.join('\n') + '\n';

const drawing = (radius = 5) =>
  parseDxf(
    dxf(
      0,
      'SECTION',
      2,
      'TABLES',
      0,
      'LAYER',
      2,
      'WALLS',
      62,
      1,
      0,
      'LAYER',
      2,
      'HIDDEN',
      62,
      -2,
      0,
      'ENDSEC',
      0,
      'SECTION',
      2,
      'BLOCKS',
      0,
      'BLOCK',
      2,
      'MARK',
      10,
      0,
      20,
      0,
      0,
      'LINE',
      5,
      'B1',
      8,
      '0',
      10,
      0,
      20,
      0,
      11,
      1,
      21,
      0,
      0,
      'ENDBLK',
      0,
      'ENDSEC',
      0,
      'SECTION',
      2,
      'ENTITIES',
      0,
      'LINE',
      5,
      'A1',
      8,
      'WALLS',
      10,
      0,
      20,
      0,
      11,
      100,
      21,
      50,
      0,
      'CIRCLE',
      5,
      'A2',
      8,
      'WALLS',
      10,
      10,
      20,
      10,
      40,
      radius,
      0,
      'INSERT',
      5,
      'A3',
      8,
      'WALLS',
      2,
      'MARK',
      10,
      20,
      20,
      20,
      41,
      10,
      50,
      90,
      0,
      'TEXT',
      5,
      'A4',
      8,
      'WALLS',
      10,
      1,
      20,
      1,
      40,
      4,
      1,
      'O %%d',
      0,
      'LINE',
      5,
      'A5',
      8,
      'HIDDEN',
      10,
      900,
      20,
      900,
      11,
      901,
      21,
      901,
      0,
      'ENDSEC',
      0,
      'EOF',
    ),
  );

const scene = () => new SceneBuilder(drawing(), new FontLibrary()).build();

describe('scene builder', () => {
  it('expands blocks with scale and rotation', () => {
    const inserted = scene().primitives.find(
      (p) => p.kind === 'stroke' && Math.abs(p.points[0] - 20) < 1e-9,
    );
    expect(
      inserted.kind === 'stroke' && inserted.points.map(Math.round),
    ).toEqual([20, 20, 20, 30]);
    // Layer 0 inside the block takes the colour of the insert's layer.
    expect(inserted.color).toBe(0xff0000);
  });

  it('leaves out layers that are switched off', () => {
    expect(scene().bounds.maxX).toBeLessThan(200);
  });
});

describe('renderers', () => {
  it('writes an SVG without any markup from the drawing', () => {
    const svg = renderSvg(scene());
    expect(svg.startsWith('<svg xmlns=')).toBe(true);
    expect(svg).not.toContain('<text');
  });

  it('writes a PDF on the requested paper', () => {
    const pdf = renderPdf(scene(), { paper: PaperSize.A4 }).toString('latin1');
    expect(pdf.startsWith('%PDF-1.7')).toBe(true);
    // A4 landscape in points.
    expect(pdf).toContain('/MediaBox [0 0 841.89 595.276]');
    const xref = Number(/startxref\n(\d+)/.exec(pdf)[1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
  });

  it('writes only documented WHIP ASCII opcodes to DWF', () => {
    const lines = renderDwf(scene()).toString('latin1').split('\n');
    expect(lines[0]).toBe('(DWF V00.30)');
    expect(lines[lines.length - 1]).toBe('(EndOfDWF)');

    const allowed =
      /^(\(DrawingInfo|\(Bounds \d+,\d+ \d+,\d+\)|\(Background (\d+,){3}\d+\)|\(View \d+,\d+ \d+,\d+\)|\)|\(Color (\d+,){3}\d+\)|\(LineWeight \d+\)|F|f|P \d+( \d+,\d+)+)$/;
    for (const line of lines.slice(1, -1)) {
      expect(line).toMatch(allowed);
      if (line.startsWith('P ')) {
        const [, count, ...points] = line.split(' ');
        expect(points).toHaveLength(Number(count));
      }
    }
  });
});

describe('fidelity check', () => {
  it('passes identical drawings', () => {
    const report = compare(drawing(), drawing());
    expect(report).toMatchObject({ verdict: 'PASSED', changed: 0, missing: 0 });
    expect(report.identical).toBe(report.checked);
  });

  it('reports a changed object', () => {
    const report = compare(drawing(5), drawing(6));
    expect(report.verdict).toBe('REVIEW');
    expect(report.differences).toEqual([
      { handle: 'A2', type: 'CIRCLE', reason: 'geometry changed (group 40)' },
    ]);
  });
});
