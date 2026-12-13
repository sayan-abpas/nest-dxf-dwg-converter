import { readFileSync } from 'fs';
import {
  DxfBlock,
  DxfDocument,
  DxfEntity,
  DxfLayer,
} from '../interfaces/dxf.interface';

/** Sections that are needed; CLASSES, OBJECTS, thumbnails etc. are skipped. */
const WANTED = new Set(['HEADER', 'TABLES', 'BLOCKS', 'ENTITIES']);

export function str(e: DxfEntity, code: number, fallback = ''): string {
  const i = e.codes.indexOf(code);
  return i < 0 ? fallback : e.values[i];
}

export function num(e: DxfEntity, code: number, fallback = 0): number {
  const i = e.codes.indexOf(code);
  if (i < 0) return fallback;
  const value = parseFloat(e.values[i]);
  return Number.isFinite(value) ? value : fallback;
}

export function allNums(e: DxfEntity, code: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < e.codes.length; i++) {
    if (e.codes[i] === code) out.push(parseFloat(e.values[i]) || 0);
  }
  return out;
}

export function loadDxf(filePath: string): DxfDocument {
  return parseDxf(decodeDxf(readFileSync(filePath)));
}

/** R2007+ files are UTF-8; older ones use the code page named in the header. */
export function decodeDxf(buffer: Buffer): string {
  const head = buffer.toString('latin1', 0, Math.min(buffer.length, 65536));
  const release = /\$ACADVER[^A]{1,12}AC(\d{4})/.exec(head)?.[1];
  if (!release || Number(release) < 1021) {
    const page = /\$DWGCODEPAGE[^A]{1,12}ANSI_(\d+)/.exec(head)?.[1];
    const label =
      {
        '874': 'windows-874',
        '932': 'shift_jis',
        '936': 'gbk',
        '949': 'euc-kr',
        '950': 'big5',
      }[page] ?? `windows-${page ?? '1252'}`;
    try {
      return new TextDecoder(label).decode(buffer);
    } catch {
      return new TextDecoder('windows-1252').decode(buffer);
    }
  }
  return buffer.toString('utf8');
}

export function parseDxf(text: string): DxfDocument {
  const doc: DxfDocument = {
    version: '',
    header: new Map(),
    layers: new Map(),
    linetypes: new Map(),
    textStyles: new Map(),
    blocks: new Map(),
    entities: [],
  };

  let position = 0;
  const length = text.length;

  const nextLine = (): string => {
    let end = text.indexOf('\n', position);
    if (end < 0) end = length;
    const stop = text.charCodeAt(end - 1) === 13 ? end - 1 : end;
    const line = text.slice(position, stop);
    position = end + 1;
    return line;
  };

  let section = '';
  let record: DxfEntity | null = null;
  let block: DxfBlock | null = null;
  let parent: DxfEntity | null = null;
  let headerKey = '';
  let expectSectionName = false;

  const addEntity = (e: DxfEntity) => {
    const list = section === 'BLOCKS' ? block?.entities : doc.entities;
    if (!list) return;
    if (parent) {
      if (e.type === 'VERTEX' || e.type === 'ATTRIB') {
        parent.children.push(e);
        return;
      }
      parent = null;
      if (e.type === 'SEQEND') return;
    }
    list.push(e);
    if (e.type === 'POLYLINE' || (e.type === 'INSERT' && num(e, 66) === 1)) {
      e.children = [];
      parent = e;
    }
  };

  const flush = () => {
    const e = record;
    record = null;
    if (!e) return;

    if (section === 'TABLES') {
      const name = str(e, 2);
      if (e.type === 'LAYER') doc.layers.set(name, toLayer(e));
      else if (e.type === 'LTYPE')
        doc.linetypes.set(name.toUpperCase(), allNums(e, 49));
      else if (e.type === 'STYLE') {
        doc.textStyles.set(name.toUpperCase(), { widthFactor: num(e, 41, 1) });
      }
    } else if (section === 'BLOCKS') {
      if (e.type === 'BLOCK') {
        block = {
          name: str(e, 2),
          base: [num(e, 10), num(e, 20), num(e, 30)],
          entities: [],
        };
        doc.blocks.set(block.name.toUpperCase(), block);
        parent = null;
      } else if (e.type === 'ENDBLK') {
        block = null;
        parent = null;
      } else addEntity(e);
    } else if (section === 'ENTITIES') addEntity(e);
  };

  while (position < length) {
    const code = parseInt(nextLine(), 10);
    if (position >= length) break;
    let value = nextLine();
    if (Number.isNaN(code)) continue;
    // Keep leading blanks of text values, trim everything else.
    if (code !== 1 && code !== 3) value = value.trim();

    if (code === 0) {
      flush();
      if (value === 'SECTION') {
        expectSectionName = true;
        continue;
      }
      if (value === 'ENDSEC') {
        section = '';
        parent = null;
        continue;
      }
      if (value === 'EOF') break;
      if (WANTED.has(section)) record = { type: value, codes: [], values: [] };
      continue;
    }

    if (expectSectionName && code === 2) {
      section = value;
      expectSectionName = false;
      continue;
    }

    if (section === 'HEADER') {
      if (code === 9) {
        headerKey = value;
        doc.header.set(headerKey, []);
      } else doc.header.get(headerKey)?.push(value);
      continue;
    }

    if (record) {
      record.codes.push(code);
      record.values.push(value);
    }
  }
  flush();

  doc.version = doc.header.get('$ACADVER')?.[0] ?? 'AC1009';
  return doc;
}

function toLayer(e: DxfEntity): DxfLayer {
  const color = num(e, 62, 7);
  const trueColor = e.codes.includes(420) ? num(e, 420) : undefined;
  return {
    name: str(e, 2),
    color: Math.abs(color),
    trueColor,
    off: color < 0,
    frozen: (num(e, 70) & 1) === 1,
    linetype: str(e, 6, 'CONTINUOUS'),
    lineweight: num(e, 370, -3),
  };
}
