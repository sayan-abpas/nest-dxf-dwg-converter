import { DxfDocument, DxfEntity } from '../interfaces/dxf.interface';
import { Primitive, Scene } from '../interfaces/scene.interface';
import { aciToRgb } from '../utils/aci-color.util';
import {
  apply,
  arcPoints,
  dashPath,
  ellipsePoints,
  fitCurvePoints,
  IDENTITY,
  Matrix,
  multiply,
  ocsMatrix,
  pushBulge,
  rotate,
  scale,
  scaleOf,
  splinePoints,
  translate,
} from '../utils/geometry.util';
import { decodeText, mtextLines } from '../utils/text.util';
import { acisEdges } from './acis-wireframe';
import { allNums, num, str } from './dxf-parser';
import { FontLibrary } from './font-library';
import { hatchRings } from './hatch-builder';

/** Drawing attributes an entity inherits from the INSERT that places it. */
interface Context {
  matrix: Matrix;
  depth: number;
  layer: string;
  color: number;
  linetype: string;
  lineweight: number;
}

interface Style {
  color: number;
  lineweight: number;
  dashes: number[] | null;
}

interface TextOptions {
  matrix: Matrix;
  height: number;
  widthFactor: number;
  oblique: number;
  /** 0 left, 1 centre, 2 right */
  halign: number;
  /** 0 baseline, 1 bottom, 2 middle, 3 top */
  valign: number;
  color: number;
  lineSpacing?: number;
}

interface PolyVertex {
  x: number;
  y: number;
  bulge: number;
}

const MAX_DEPTH = 16;
const MAX_POINTS = 12_000_000;
const DEG = Math.PI / 180;

export class SceneBuilder {
  private readonly primitives: Primitive[] = [];
  private readonly skipped: Record<string, number> = {};
  private readonly bounds = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  private points = 0;
  private truncated = false;
  private readonly ltScale: number;

  constructor(
    private readonly doc: DxfDocument,
    private readonly fonts: FontLibrary,
  ) {
    this.ltScale = parseFloat(doc.header.get('$LTSCALE')?.[0]) || 1;
  }

  build(): Scene {
    const root: Context = {
      matrix: IDENTITY,
      depth: 0,
      layer: '0',
      color: 0x000000,
      linetype: 'CONTINUOUS',
      lineweight: 0,
    };
    // Model space; a drawing with an empty model space shows paper space.
    const model = this.doc.entities.filter((e) => num(e, 67) !== 1);
    for (const e of model.length ? model : this.doc.entities) {
      this.entity(e, root);
    }

    if (!Number.isFinite(this.bounds.minX)) {
      Object.assign(this.bounds, { minX: 0, minY: 0, maxX: 100, maxY: 100 });
    }
    return {
      primitives: this.primitives,
      bounds: this.bounds,
      skipped: this.skipped,
      truncated: this.truncated,
    };
  }

  private entity(e: DxfEntity, ctx: Context): void {
    if (this.points > MAX_POINTS) {
      this.truncated = true;
      return;
    }
    if (num(e, 60) === 1) return;

    let layerName = str(e, 8, '0');
    // Layer 0 inside a block takes the layer of the INSERT.
    if (layerName === '0' && ctx.depth > 0) layerName = ctx.layer;
    const layer = this.doc.layers.get(layerName);
    if (layer && (layer.off || layer.frozen)) return;

    try {
      this.draw(e, ctx, layerName);
    } catch {
      // One malformed entity must not blank the whole preview.
      this.skip(e.type);
    }
  }

  private draw(e: DxfEntity, ctx: Context, layerName: string): void {
    const style = this.style(e, ctx, layerName);
    const world = ctx.matrix;
    const ocs = () =>
      multiply(
        world,
        ocsMatrix(num(e, 210), num(e, 220), num(e, 230, 1), num(e, 30)),
      );

    switch (e.type) {
      case 'LINE':
        this.path(
          world,
          [num(e, 10), num(e, 20), num(e, 11), num(e, 21)],
          style,
        );
        break;
      case 'CIRCLE':
        this.path(
          ocs(),
          arcPoints(num(e, 10), num(e, 20), num(e, 40), 0, Math.PI * 2),
          style,
        );
        break;
      case 'ARC': {
        const start = num(e, 50) * DEG;
        let sweep = num(e, 51) * DEG - start;
        while (sweep <= 0) sweep += Math.PI * 2;
        this.path(
          ocs(),
          arcPoints(num(e, 10), num(e, 20), num(e, 40), start, sweep),
          style,
        );
        break;
      }
      case 'ELLIPSE':
        this.ellipse(e, world, style);
        break;
      case 'LWPOLYLINE':
        this.lwPolyline(e, ocs(), style);
        break;
      case 'POLYLINE':
        this.polyline(e, world, ocs(), style);
        break;
      case 'SPLINE':
        this.spline(e, world, style);
        break;
      case 'POINT': {
        const [x, y] = apply(world, [num(e, 10), num(e, 20)]);
        this.stroke([x, y, x, y], style.color, style.lineweight);
        break;
      }
      case 'SOLID':
      case 'TRACE':
        this.solid(e, ocs(), style);
        break;
      case '3DFACE': {
        const face = [10, 11, 12, 13, 10].flatMap((c) => [
          num(e, c),
          num(e, c + 10),
        ]);
        this.path(world, face, style);
        break;
      }
      case 'LEADER':
        this.leader(e, world, style);
        break;
      case 'MLINE':
        this.mline(e, world, style);
        break;
      case 'MULTILEADER':
      case 'MLEADER':
        this.multiLeader(e, world, style);
        break;
      case 'WIPEOUT':
        break;
      case 'TEXT':
      case 'ATTRIB':
        this.text(e, ocs(), style.color);
        break;
      case 'ATTDEF':
        // Inside a block it is only a template; its value comes from ATTRIB.
        if (ctx.depth === 0) this.text(e, ocs(), style.color, str(e, 2));
        else if (num(e, 70) & 2) this.text(e, ocs(), style.color);
        break;
      case 'MTEXT':
        this.mtext(e, world, style.color);
        break;
      case 'INSERT':
        this.insert(e, ctx, layerName, style, ocs());
        break;
      case 'DIMENSION':
      case 'ACAD_TABLE':
        this.anonymousBlock(e, ctx, layerName, style);
        break;
      case 'HATCH':
      case 'MPOLYGON':
        this.hatch(e, ocs(), style);
        break;
      case 'REGION':
      case '3DSOLID':
      case 'BODY': {
        const edges = acisEdges(e);
        if (!edges.length) this.skip(e.type);
        for (const edge of edges) this.path(world, edge, style);
        break;
      }
      case 'VIEWPORT':
      case 'SEQEND':
        break;
      default:
        this.skip(e.type);
    }
  }

  // ---------------------------------------------------------------- shapes

  private solid(e: DxfEntity, matrix: Matrix, style: Style) {
    // Corner order in DXF is 1, 2, 4, 3; a triangle may omit the fourth.
    const corner = (c: number) => [num(e, c), num(e, c + 10)];
    const third = corner(12);
    const fourth = e.codes.includes(13) ? corner(13) : third;
    const ring = [...corner(10), ...corner(11), ...fourth, ...third];
    this.fill([apply(matrix, ring)], style.color, 'nonzero');
  }

  private ellipse(e: DxfEntity, matrix: Matrix, style: Style) {
    const ux = num(e, 11);
    const uy = num(e, 21);
    const uz = num(e, 31);
    const ratio = num(e, 40, 1);
    const nx = num(e, 210);
    const ny = num(e, 220);
    const nz = num(e, 230, 1);
    const length = Math.hypot(nx, ny, nz) || 1;
    // Minor axis = normal x major axis.
    const vx = ((ny * uz - nz * uy) / length) * ratio;
    const vy = ((nz * ux - nx * uz) / length) * ratio;
    const start = num(e, 41);
    let sweep = num(e, 42, Math.PI * 2) - start;
    while (sweep <= 1e-9) sweep += Math.PI * 2;
    this.path(
      matrix,
      ellipsePoints(num(e, 10), num(e, 20), ux, uy, vx, vy, start, sweep),
      style,
    );
  }

  private lwPolyline(e: DxfEntity, matrix: Matrix, style: Style) {
    const vertices: PolyVertex[] = [];
    let width = num(e, 43);
    for (let i = 0; i < e.codes.length; i++) {
      const code = e.codes[i];
      const value = parseFloat(e.values[i]);
      if (code === 10) vertices.push({ x: value, y: 0, bulge: 0 });
      else if (vertices.length) {
        const last = vertices[vertices.length - 1];
        if (code === 20) last.y = value;
        else if (code === 42) last.bulge = value;
        else if ((code === 40 || code === 41) && value > width) width = value;
      }
    }
    this.vertexPath(vertices, (num(e, 70) & 1) === 1, matrix, style, width);
  }

  private polyline(e: DxfEntity, world: Matrix, ocs: Matrix, style: Style) {
    const flags = num(e, 70);
    const children = e.children ?? [];

    if (flags & 64) {
      // Polyface mesh: coordinate vertices followed by face records.
      const coords = children.filter((v) => num(v, 70) & 64);
      for (const face of children) {
        if (!(num(face, 70) & 128) || num(face, 70) & 64) continue;
        const ring: number[] = [];
        for (const code of [71, 72, 73, 74]) {
          const vertex = coords[Math.abs(num(face, code)) - 1];
          if (vertex) ring.push(num(vertex, 10), num(vertex, 20));
        }
        if (ring.length >= 4) {
          this.path(world, [...ring, ring[0], ring[1]], style);
        }
      }
      return;
    }

    if (flags & 16) {
      // Polygon mesh of M x N vertices.
      const m = num(e, 71);
      const n = num(e, 72);
      const at = (i: number, j: number) => {
        const v = children[i * n + j];
        return v ? [num(v, 10), num(v, 20)] : [];
      };
      for (let i = 0; i < m; i++) {
        const row = Array.from({ length: n }, (_, j) => at(i, j)).flat();
        this.path(world, row, style);
      }
      for (let j = 0; j < n; j++) {
        const column = Array.from({ length: m }, (_, i) => at(i, j)).flat();
        this.path(world, column, style);
      }
      return;
    }

    const is3d = (flags & 8) !== 0;
    const vertices = children
      .filter((v) => !(num(v, 70) & 16)) // skip spline frame control points
      .map((v) => ({ x: num(v, 10), y: num(v, 20), bulge: num(v, 42) }));
    const width = Math.max(num(e, 40), num(e, 41));
    this.vertexPath(
      vertices,
      (flags & 1) === 1,
      is3d ? world : ocs,
      style,
      width,
    );
  }

  private vertexPath(
    vertices: PolyVertex[],
    closed: boolean,
    matrix: Matrix,
    style: Style,
    width: number,
  ) {
    if (!vertices.length) return;
    const points = [vertices[0].x, vertices[0].y];
    const last = closed ? vertices.length : vertices.length - 1;
    for (let i = 0; i < last; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      pushBulge(points, a.x, a.y, b.x, b.y, a.bulge);
    }
    this.path(matrix, points, style, width);
  }

  private spline(e: DxfEntity, matrix: Matrix, style: Style) {
    const zip = (x: number, y: number) => {
      const ys = allNums(e, y);
      return allNums(e, x).flatMap((v, i) => [v, ys[i] ?? 0]);
    };
    const controls = zip(10, 20);
    const points = controls.length
      ? splinePoints(num(e, 71, 3), allNums(e, 40), controls, allNums(e, 41))
      : fitCurvePoints(zip(11, 21), (num(e, 70) & 1) === 1);
    this.path(matrix, points, style);
  }

  // ---------------------------------------------------------- annotations

  private leader(e: DxfEntity, matrix: Matrix, style: Style) {
    const ys = allNums(e, 20);
    const points = allNums(e, 10).flatMap((x, i) => [x, ys[i]]);
    this.path(matrix, points, style);
    if (num(e, 71, 1) && points.length >= 4) {
      const size =
        this.headerNumber('$DIMASZ', 2.5) * this.headerNumber('$DIMSCALE', 1);
      this.arrow(matrix, points, size, style.color);
    }
  }

  private arrow(matrix: Matrix, points: number[], size: number, color: number) {
    const [x0, y0, x1, y1] = points;
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (!length || !size) return;
    const dx = (x1 - x0) / length;
    const dy = (y1 - y0) / length;
    const bx = x0 + dx * size;
    const by = y0 + dy * size;
    const h = size / 6;
    const head = [x0, y0, bx - dy * h, by + dx * h, bx + dy * h, by - dx * h];
    this.fill([apply(matrix, head)], color, 'nonzero');
  }

  private multiLeader(e: DxfEntity, matrix: Matrix, style: Style) {
    // Context data is nested with "{" markers; walk it in order.
    let line: number[] = null;
    let landing: number[] = null;
    let textAt: number[] = null;
    let textHeight = 0;
    let content = '';
    let context = false;
    let inLeader = false;
    let direction: number[] = null;
    let dogleg = 0;

    for (let i = 0; i < e.codes.length; i++) {
      const code = e.codes[i];
      const value = e.values[i];
      const next = () => parseFloat(e.values[i + 1]) || 0;

      if (value === 'CONTEXT_DATA{') context = true;
      else if (value === 'LEADER{') {
        landing = null;
        direction = null;
        dogleg = 0;
        inLeader = true;
      } else if (code === 303 && value === '}') {
        // The short horizontal landing segment next to the content.
        if (landing && direction && dogleg) {
          const [x, y] = landing;
          const end = [x + direction[0] * dogleg, y + direction[1] * dogleg];
          this.path(matrix, [x, y, ...end], style);
        }
        inLeader = false;
      } else if (value === 'LEADER_LINE{') line = [];
      else if (code === 305 && value === '}') {
        if (line?.length) {
          const all = landing ? [...line, ...landing] : line;
          this.path(matrix, all, style);
          if (all.length >= 4) {
            this.arrow(matrix, all, textHeight, style.color);
          }
        }
        line = null;
      } else if (line) {
        if (code === 10) line.push(parseFloat(value), next());
      } else if (context) {
        if (code === 10 && !landing) landing = [parseFloat(value), next()];
        else if (inLeader && code === 11) direction = [Number(value), next()];
        else if (inLeader && code === 40) dogleg = Number(value);
        else if (code === 41 && !textHeight) textHeight = parseFloat(value);
        else if (code === 304) content = value;
        else if (code === 12) textAt = [parseFloat(value), next()];
      }
    }

    if (content && textAt && textHeight) {
      this.lines(mtextLines(content), {
        matrix: multiply(matrix, translate(textAt[0], textAt[1])),
        height: textHeight,
        widthFactor: 1,
        oblique: 0,
        halign: 0,
        valign: 3,
        color: style.color,
      });
    }
  }

  private mline(e: DxfEntity, matrix: Matrix, style: Style) {
    const vertices: {
      x: number;
      y: number;
      mx: number;
      my: number;
      offsets: number[];
    }[] = [];
    let expectOffset = false;
    for (let i = 0; i < e.codes.length; i++) {
      const code = e.codes[i];
      const value = parseFloat(e.values[i]);
      if (code === 11) {
        vertices.push({ x: value, y: 0, mx: 0, my: 0, offsets: [] });
        continue;
      }
      const current = vertices[vertices.length - 1];
      if (!current) continue;
      if (code === 21) current.y = value;
      else if (code === 13) current.mx = value;
      else if (code === 23) current.my = value;
      else if (code === 74) expectOffset = true;
      else if (code === 41 && expectOffset) {
        current.offsets.push(value);
        expectOffset = false;
      }
    }
    const elements = num(e, 73);
    for (let k = 0; k < elements; k++) {
      const points = vertices.flatMap((v) => [
        v.x + v.mx * (v.offsets[k] ?? 0),
        v.y + v.my * (v.offsets[k] ?? 0),
      ]);
      if (num(e, 71) & 2) points.push(points[0], points[1]);
      this.path(matrix, points, style);
    }
  }

  private text(e: DxfEntity, matrix: Matrix, color: number, override?: string) {
    const content = decodeText(override ?? str(e, 1));
    if (!content.trim()) return;

    const height = num(e, 40, 1);
    const halign = num(e, 72);
    // ATTRIB / ATTDEF use group 74 for vertical alignment, TEXT uses 73.
    const valign = num(e, e.type === 'TEXT' ? 73 : 74);
    const flags = num(e, 71);
    const textStyle = this.doc.textStyles.get(
      str(e, 7, 'STANDARD').toUpperCase(),
    );

    let x = num(e, 10);
    let y = num(e, 20);
    let rotation = num(e, 50) * DEG;
    let widthFactor = num(e, 41, textStyle?.widthFactor || 1);
    let size = height;
    let align = halign === 4 ? 1 : halign;

    if ((halign || valign) && e.codes.includes(11)) {
      const ax = num(e, 11);
      const ay = num(e, 21);
      if (halign === 3 || halign === 5) {
        // Aligned / Fit: stretch between the two points.
        const span = Math.hypot(ax - x, ay - y);
        const natural = this.fonts.shape(content).width * height * widthFactor;
        if (span && natural) {
          rotation = Math.atan2(ay - y, ax - x);
          if (halign === 3) size = (height * span) / natural;
          else widthFactor *= span / natural;
        }
        align = 0;
      } else {
        x = ax;
        y = ay;
      }
    }

    let placed = multiply(multiply(matrix, translate(x, y)), rotate(rotation));
    if (flags & 6) {
      // Text generation flags: backwards / upside down.
      placed = multiply(placed, scale(flags & 2 ? -1 : 1, flags & 4 ? -1 : 1));
    }

    this.lines([content], {
      matrix: placed,
      height: size,
      widthFactor,
      oblique: num(e, 51) * DEG,
      halign: align,
      valign: halign === 4 ? 2 : valign,
      color,
    });
  }

  private mtext(e: DxfEntity, world: Matrix, color: number) {
    let raw = '';
    for (let i = 0; i < e.codes.length; i++) {
      if (e.codes[i] === 3 || e.codes[i] === 1) raw += e.values[i];
    }
    const height = num(e, 40, 1);
    const textStyle = this.doc.textStyles.get(
      str(e, 7, 'STANDARD').toUpperCase(),
    );
    const widthFactor = textStyle?.widthFactor || 1;
    const boxWidth = num(e, 41);

    let lines = mtextLines(raw);
    if (boxWidth > height) {
      const limit = boxWidth / (height * widthFactor);
      lines = lines.flatMap((line) => this.wrap(line, limit));
    }

    // Direction vector (11/21) wins over the rotation angle (50).
    const rotation = e.codes.includes(11)
      ? Math.atan2(num(e, 21), num(e, 11))
      : num(e, 50) * DEG;
    const attach = num(e, 71, 1) - 1;
    this.lines(lines, {
      matrix: multiply(
        multiply(world, translate(num(e, 10), num(e, 20))),
        rotate(rotation),
      ),
      height,
      widthFactor,
      oblique: 0,
      halign: attach % 3,
      valign: 3 - Math.floor(attach / 3),
      color,
      lineSpacing: (5 / 3) * height * num(e, 44, 1),
    });
  }

  private wrap(line: string, limit: number): string[] {
    if (this.fonts.shape(line).width <= limit) return [line];
    const out: string[] = [];
    let current = '';
    for (const word of line.split(' ')) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && this.fonts.shape(candidate).width > limit) {
        out.push(current);
        current = word;
      } else current = candidate;
    }
    out.push(current);
    return out;
  }

  private lines(lines: string[], o: TextOptions) {
    const spacing = o.lineSpacing ?? (5 / 3) * o.height;
    const block = o.height + spacing * (lines.length - 1);
    // Distance from the anchor point up to the top of the first line.
    const top =
      o.valign === 3
        ? 0
        : o.valign === 2
          ? block / 2
          : o.valign === 1
            ? block + o.height * 0.33
            : o.height;
    const firstBaseline = top - o.height;

    lines.forEach((line, i) => {
      const shape = this.fonts.shape(line);
      if (!shape.rings.length) return;
      const width = shape.width * o.height * o.widthFactor;
      const x = o.halign === 1 ? -width / 2 : o.halign === 2 ? -width : 0;
      const local: Matrix = [
        o.height * o.widthFactor,
        0,
        o.height * Math.tan(o.oblique),
        o.height,
        x,
        firstBaseline - spacing * i,
      ];
      const m = multiply(o.matrix, local);
      this.fill(
        shape.rings.map((r) => apply(m, r)),
        o.color,
        'nonzero',
      );
    });
  }

  // ---------------------------------------------------------------- blocks

  private insert(
    e: DxfEntity,
    ctx: Context,
    layerName: string,
    style: Style,
    ocs: Matrix,
  ) {
    const block = this.doc.blocks.get(str(e, 2).toUpperCase());
    if (block && ctx.depth < MAX_DEPTH) {
      const columns = Math.min(500, Math.max(1, num(e, 70, 1)));
      const rows = Math.min(500, Math.max(1, num(e, 71, 1)));
      const base = multiply(
        multiply(ocs, translate(num(e, 10), num(e, 20))),
        rotate(num(e, 50) * DEG),
      );
      const size = scale(num(e, 41, 1), num(e, 42, 1));
      const child = this.childContext(e, ctx, layerName, style);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < columns; c++) {
          const cell = translate(c * num(e, 44), r * num(e, 45));
          child.matrix = multiply(
            multiply(multiply(base, cell), size),
            translate(-block.base[0], -block.base[1]),
          );
          for (const item of block.entities) this.entity(item, child);
        }
      }
    } else if (!block) this.skip('INSERT');

    for (const attribute of e.children ?? []) {
      // Bit 1 of group 70 marks an invisible attribute.
      if (!(num(attribute, 70) & 1)) this.entity(attribute, ctx);
    }
  }

  /** DIMENSION and TABLE carry their picture in a generated block. */
  private anonymousBlock(
    e: DxfEntity,
    ctx: Context,
    layerName: string,
    style: Style,
  ) {
    const block = this.doc.blocks.get(str(e, 2).toUpperCase());
    if (!block || ctx.depth >= MAX_DEPTH) {
      this.skip(e.type);
      return;
    }
    const child = this.childContext(e, ctx, layerName, style);
    const offset =
      e.type === 'ACAD_TABLE'
        ? translate(num(e, 10), num(e, 20))
        : translate(num(e, 12) - block.base[0], num(e, 22) - block.base[1]);
    child.matrix = multiply(ctx.matrix, offset);
    for (const item of block.entities) this.entity(item, child);
  }

  private childContext(
    e: DxfEntity,
    ctx: Context,
    layer: string,
    style: Style,
  ): Context {
    const own = str(e, 6, 'BYLAYER').toUpperCase();
    return {
      matrix: ctx.matrix,
      depth: ctx.depth + 1,
      layer,
      color: style.color,
      linetype:
        own === 'BYBLOCK'
          ? ctx.linetype
          : own === 'BYLAYER'
            ? (this.doc.layers.get(layer)?.linetype ?? 'CONTINUOUS')
            : own,
      lineweight: style.lineweight,
    };
  }

  private hatch(e: DxfEntity, matrix: Matrix, style: Style) {
    const hatch = hatchRings(e);
    if (!hatch.rings.length) return;
    const rings = hatch.rings.map((r) => apply(matrix, r));

    if (hatch.solid) {
      this.fill(rings, style.color, 'evenodd');
      return;
    }
    const lines = hatch.lines();
    if (lines === null) {
      // Pattern too dense to draw line by line: show a light tint instead.
      this.fill(rings, tint(style.color), 'evenodd');
      return;
    }
    for (const line of lines) {
      this.stroke(apply(matrix, line), style.color, style.lineweight);
    }
  }

  // ------------------------------------------------------------ attributes

  private style(e: DxfEntity, ctx: Context, layerName: string): Style {
    const layer = this.doc.layers.get(layerName);

    let color: number;
    const aci = num(e, 62, 256);
    if (e.codes.includes(420)) color = paper(num(e, 420));
    else if (aci === 0) color = ctx.depth ? ctx.color : 0x000000;
    else if (aci === 256) {
      color =
        layer?.trueColor !== undefined
          ? paper(layer.trueColor)
          : aciToRgb(layer?.color ?? 7);
    } else color = aciToRgb(Math.abs(aci));

    let weight = num(e, 370, -1);
    if (weight === -1) weight = layer?.lineweight ?? -3;
    else if (weight === -2) weight = ctx.lineweight * 100;
    const lineweight = weight > 0 ? weight / 100 : 0;

    let name = str(e, 6, 'BYLAYER').toUpperCase();
    if (name === 'BYLAYER') {
      name = (layer?.linetype ?? 'CONTINUOUS').toUpperCase();
    } else if (name === 'BYBLOCK') name = ctx.linetype.toUpperCase();

    let dashes: number[] | null = null;
    const pattern = this.doc.linetypes.get(name);
    if (pattern && pattern.length > 1) {
      const factor = this.ltScale * num(e, 48, 1) * scaleOf(ctx.matrix);
      dashes = pattern.map((v) => v * factor);
    }
    return { color, lineweight, dashes };
  }

  private headerNumber(name: string, fallback: number): number {
    return parseFloat(this.doc.header.get(name)?.[0]) || fallback;
  }

  // --------------------------------------------------------------- output

  private path(matrix: Matrix, local: number[], style: Style, width = 0) {
    if (local.length < 4) return;
    const points = apply(matrix, local);
    const worldWidth = width ? width * scaleOf(matrix) : 0;
    const parts = style.dashes ? dashPath(points, style.dashes) : [points];
    for (const part of parts) {
      this.stroke(part, style.color, style.lineweight, worldWidth);
    }
  }

  private stroke(
    points: number[],
    color: number,
    lineweight: number,
    worldWidth = 0,
  ) {
    if (!this.measure(points)) return;
    this.primitives.push({
      kind: 'stroke',
      points,
      color,
      lineweight,
      worldWidth,
    });
  }

  private fill(rings: number[][], color: number, rule: 'evenodd' | 'nonzero') {
    const valid = rings.filter((r) => r.length >= 6 && this.measure(r));
    if (valid.length) {
      this.primitives.push({ kind: 'fill', rings: valid, color, rule });
    }
  }

  /** Grows the extents; rejects non-finite or absurd coordinates. */
  private measure(points: number[]): boolean {
    for (let i = 0; i < points.length; i++) {
      if (!Number.isFinite(points[i]) || Math.abs(points[i]) > 1e15) {
        return false;
      }
    }
    const b = this.bounds;
    for (let i = 0; i < points.length; i += 2) {
      if (points[i] < b.minX) b.minX = points[i];
      if (points[i] > b.maxX) b.maxX = points[i];
      if (points[i + 1] < b.minY) b.minY = points[i + 1];
      if (points[i + 1] > b.maxY) b.maxY = points[i + 1];
    }
    this.points += points.length / 2;
    return true;
  }

  private skip(type: string) {
    this.skipped[type] = (this.skipped[type] ?? 0) + 1;
  }
}

/** Pure white would be invisible on white paper. */
function paper(rgb: number): number {
  return (rgb & 0xffffff) === 0xffffff ? 0x000000 : rgb & 0xffffff;
}

function tint(rgb: number): number {
  const light = (v: number) => Math.round(255 - (255 - v) * 0.25);
  return (
    (light((rgb >> 16) & 255) << 16) |
    (light((rgb >> 8) & 255) << 8) |
    light(rgb & 255)
  );
}
